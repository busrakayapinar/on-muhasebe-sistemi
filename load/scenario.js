/**
 * PRD Bölüm 9 hedefleri, 100 eş zamanlı kullanıcı. Yaklaşık bir dakika sürer.
 * Her sanal kullanıcı ayrı oturumdur; istekler arasında insan gibi beklenir.
 */
import crypto from 'k6/crypto';
import encoding from 'k6/encoding';
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const users = JSON.parse(open('./.targets.json'));
const invoice = new Uint8Array(encoding.b64decode(open('./.invoice.b64')));
const base = 'https://prova.internal/api/v1';
const ocrSeconds = new Trend('ocr_seconds');
const ocrFast = new Rate('ocr_under_60s');

export const options = {
  insecureSkipTLSVerify: true,
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
  scenarios: {
    kullanim: {
      executor: 'ramping-vus',
      exec: 'browse',
      startVUs: 0,
      stages: [
        { duration: '5s', target: 100 },
        { duration: '50s', target: 100 },
      ],
      gracefulRampDown: '5s',
    },
    // 10 saniye içinde yüklenen 100 belge, kullanım sürerken okunur.
    belge: {
      executor: 'per-vu-iterations',
      exec: 'upload',
      vus: 100,
      iterations: 1,
      startTime: '5s',
      maxDuration: '3m',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:list}': ['p(95)<500'],
    'http_req_duration{kind:statement}': ['p(95)<500'],
    'http_req_duration{kind:dashboard}': ['p(95)<300'],
    'http_req_duration{kind:dashboard_first}': ['p(95)<1000'],
    'http_req_duration{kind:report}': ['p(95)<3000'],
    'http_req_duration{kind:write}': ['p(95)<1000'],
    ocr_under_60s: ['rate>0.95'],
    checks: ['rate>0.99'],
  },
};

const pick = (items) => items[Math.floor(Math.random() * items.length)];
const key = () => {
  const hex = crypto.hexEncode(crypto.randomBytes(16));
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
};
const session = (user) => ({
  Cookie: `om_session=${user.email.split('@')[0].padEnd(43, 'x')}`,
  Origin: __ENV.ORIGIN,
  'Content-Type': 'application/json',
});
const year = new Date().getFullYear();

export function browse() {
  const user = users[(__VU - 1) % users.length];
  const at = `${base}/companies/${user.company}`;
  const get = (path, kind) =>
    check(http.get(`${at}${path}`, { headers: session(user), tags: { kind, name: kind } }), {
      'okuma 200': ({ status }) => status === 200,
    });
  const steps = [
    // İlki, son kayıttan sonra özeti yeniden hesaplayabilir; ikincisi önbellekten okur (PRD hedefi).
    () => {
      get('/dashboard', 'dashboard_first');
      get('/dashboard', 'dashboard');
    },
    () => get('/documents?limit=50', 'list'),
    () => get('/journal-entries', 'list'),
    () =>
      get(
        `/counterparties/${pick(user.cards)}/statement?dateFrom=${year}-01-01&dateTo=${year}-12-31`,
        'statement',
      ),
    () => get('/due', 'due'),
    () => get(`/reports?type=AGING&dateFrom=${year}-01-01&dateTo=${year}-12-31`, 'report'),
    () => get(`/reports?type=INCOME_EXPENSE&dateFrom=${year}-01-01&dateTo=${year}-12-31`, 'report'),
    () =>
      check(
        http.post(
          `${at}/documents`,
          JSON.stringify({
            direction: 'OUTGOING',
            documentType: 'INVOICE',
            documentNo: key().slice(0, 20),
            documentDate: `${year}-03-10`,
            counterpartyId: pick(user.cards),
            currency: 'TRY',
            pricesIncludeVat: false,
            lines: [
              {
                description: 'Hizmet',
                accountId: user.income,
                quantity: '1',
                unitPrice: '100',
                taxCode: 'KDV_GENEL',
                vatExemptionReason: null,
              },
            ],
            overrideReason: null,
          }),
          {
            headers: { ...session(user), 'Idempotency-Key': key() },
            tags: { kind: 'write', name: 'write' },
          },
        ),
        { 'yazma 201': ({ status }) => status === 201 },
      ),
  ];
  // Özet ve liste ekranları rapordan çok daha sık açılır.
  pick([
    steps[0],
    steps[0],
    steps[0],
    steps[1],
    steps[1],
    steps[1],
    steps[2],
    steps[2],
    steps[3],
    steps[3],
    steps[4],
    steps[5],
    steps[6],
    steps[7],
  ])();
  sleep(0.5 + Math.random());
}

export function upload() {
  // UPLOAD_SPREAD=0: hepsi aynı anda (en kötü durum).
  sleep(Math.random() * Number(__ENV.UPLOAD_SPREAD ?? 10));
  const user = users[(__VU - 1) % users.length];
  const at = `${base}/companies/${user.company}/document-files`;
  const headers = session(user);
  // Sondaki rastgele baytlar her belgeyi farklı yapar; görüntüyü değiştirmez.
  const salt = new Uint8Array(crypto.randomBytes(16));
  const content = new Uint8Array(invoice.length + salt.length);
  content.set(invoice);
  content.set(salt, invoice.length);
  const tags = { kind: 'upload', name: 'upload' };
  const created = http.post(
    at,
    JSON.stringify({ fileName: 'fatura.png', mimeType: 'image/png', sizeBytes: content.length }),
    { headers: { ...headers, 'Idempotency-Key': key() }, tags },
  );
  if (!check(created, { 'yükleme 201': ({ status }) => status === 201 })) return;
  const { id, uploadUrl } = created.json();
  http.put(uploadUrl, content.buffer, { headers: { 'Content-Type': 'image/png' }, tags });
  const done = http.post(`${at}/${id}/complete`, null, {
    headers: { ...headers, 'Idempotency-Key': key() },
    tags,
  });
  check(done, { 'tamamlama 202': ({ status }) => status === 202 });
  const started = Date.now();
  let status = '';
  while (Date.now() - started < 120000) {
    sleep(2);
    status = http
      .get(`${at}/${id}`, { headers, tags: { kind: 'poll', name: 'poll' } })
      .json('status');
    if (status !== 'QUEUED') break;
  }
  const seconds = (Date.now() - started) / 1000;
  ocrSeconds.add(seconds);
  ocrFast.add(seconds < 60 && ['READY', 'NEEDS_REVIEW'].includes(status));
}
