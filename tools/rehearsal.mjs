/**
 * Yayın provası: production kurulumunu bu bilgisayarda geçici olarak ayağa kaldırır.
 *   node tools/rehearsal.mjs up      kurar ve başlatır (https://localhost:8443)
 *   node tools/rehearsal.mjs seed    yük testi verisini yazar
 *   node tools/rehearsal.mjs load    100 eş zamanlı kullanıcıyla ölçer
 *   node tools/rehearsal.mjs drill   yedekten geri yükler, defteri doğrular, RPO/RTO ölçer
 *   node tools/rehearsal.mjs down    provanın kapsayıcı ve verilerini siler
 * Geliştirme veritabanına, kuyruğuna ve deposuna dokunmaz; bütün kaynaklar ayrı projededir.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';

const root = join(import.meta.dirname, '..');
const envFile = join(root, '.env.rehearsal');
const project = 'on-muhasebe-prova';
const drillName = `${project}-geri-yukleme`;
const print = (text) => process.stdout.write(`${text}\n`);

const env = { ...process.env };
if (process.platform === 'win32') {
  const pathKey = Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
  env[pathKey] += `${delimiter}C:\\Program Files\\Docker\\Docker\\resources\\bin`;
}

function docker(args, { input, capture = false, tolerate = false } = {}) {
  const result = spawnSync('docker', args, {
    cwd: root,
    env,
    input,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: [input === undefined ? 'ignore' : 'pipe', capture ? 'pipe' : 'inherit', 'inherit'],
  });
  if (result.status !== 0 && !tolerate) {
    throw new Error(`docker ${args.slice(0, 6).join(' ')} başarısız (${result.status})`);
  }
  return result.stdout?.trim() ?? '';
}
const compose = (args, options) =>
  docker(
    [
      'compose',
      '--env-file',
      envFile,
      '-f',
      'docker-compose.prod.yml',
      '-f',
      'docker-compose.rehearsal.yml',
      ...args,
    ],
    options,
  );
const sql = (query, container) =>
  container
    ? docker(
        [
          'exec',
          '-i',
          container,
          'psql',
          '-U',
          'postgres',
          '-d',
          'on_muhasebe',
          '-qAtX',
          '-v',
          'ON_ERROR_STOP=1',
        ],
        { input: query, capture: true },
      )
    : compose(
        [
          'exec',
          '-T',
          'postgres',
          'psql',
          '-U',
          'postgres',
          '-d',
          'on_muhasebe',
          '-qAtX',
          '-v',
          'ON_ERROR_STOP=1',
        ],
        { input: query, capture: true },
      );

function prepareEnv() {
  if (existsSync(envFile)) return;
  const secret = () => randomBytes(24).toString('hex');
  // Yerel depoda tek anahtar vardır; yayında yedek ve belge anahtarları ayrıdır.
  const storage = { key: secret(), secret: secret() };
  const values = {
    SITE_ADDRESS: 'localhost, prova.internal',
    WEB_ORIGIN: 'https://localhost:8443',
    HTTP_PORT: '127.0.0.1:8480',
    HTTPS_PORT: '127.0.0.1:8443',
    POSTGRES_PASSWORD: secret(),
    APP_MIGRATOR_PASSWORD: secret(),
    APP_USER_PASSWORD: secret(),
    REDIS_PASSWORD: secret(),
    APP_SECRET_KEY: secret(),
    S3_ENDPOINT: 'http://s3:8333',
    S3_BUCKET: 'prova-belgeler',
    S3_ACCESS_KEY_ID: storage.key,
    S3_SECRET_ACCESS_KEY: storage.secret,
    SMTP_URL: 'smtp://mailpit:1025',
    MAIL_FROM: 'prova@example.test',
    // Bütün sanal kullanıcılar tek adresten gelir; kullanıcı başına sınır yayındaki gibidir.
    API_RATE_LIMIT_IP: '100000',
    BACKUP_S3_ENDPOINT: 'yedek.internal',
    BACKUP_S3_REGION: 'us-east-1',
    BACKUP_S3_BUCKET: 'prova-yedek',
    BACKUP_S3_KEY: storage.key,
    BACKUP_S3_KEY_SECRET: storage.secret,
    BACKUP_CIPHER_PASS: secret(),
    OCR_REPLICAS: process.env.OCR_REPLICAS ?? '2',
  };
  writeFileSync(
    envFile,
    Object.entries(values)
      .map(([key, value]) => `${key}=${value}\n`)
      .join(''),
  );
}

const commands = {
  up() {
    prepareEnv();
    compose(['up', '-d', '--build', '--wait', 's3']);
    compose(
      ['exec', '-T', 's3', 'sh', '-c', 'echo "s3.bucket.create -name prova-yedek" | weed shell'],
      {
        capture: true,
        tolerate: true,
      },
    );
    compose(['up', '-d', '--build', '--wait', '--wait-timeout', '300']);
  },

  seed() {
    const read = (name) => readFileSync(join(root, 'load', name), 'utf8');
    sql(read('seed-users.sql'));
    // Şirket ve hesap planı, gerçek kurulumla aynı olsun diye API üzerinden açılır.
    compose(['exec', '-T', 'api', 'node', '--input-type=module', '-'], {
      input: read('seed-companies.mjs'),
    });
    sql(read('seed-ledger.sql'));
    print(sql("SELECT count(*) || ' fiş satırı' FROM journal_lines"));
  },

  load() {
    const sample = compose(['exec', '-T', 'ocr-worker', 'python', '-'], {
      input: readFileSync(join(root, 'load/invoice.py'), 'utf8'),
      capture: true,
    });
    const file = join(root, 'load/.invoice.b64');
    writeFileSync(file, sample);
    const targets = sql(
      `SELECT json_agg(t) FROM (SELECT u.email, c.id AS company, (SELECT id FROM accounts a WHERE a.company_id = c.id AND a.code = '600') AS income, (SELECT json_agg(id) FROM (SELECT id FROM counterparties p WHERE p.company_id = c.id LIMIT 20) x) AS cards
       FROM users u JOIN tenant_memberships m ON m.user_id = u.id JOIN companies c ON c.tenant_id = m.tenant_id
       WHERE u.email LIKE 'yuk-%' ORDER BY u.email) t`,
    );
    writeFileSync(join(root, 'load/.targets.json'), targets);
    docker([
      'run',
      '--rm',
      '--network',
      `${project}_edge`,
      '-v',
      `${join(root, 'load')}:/load:ro`,
      '-e',
      `ORIGIN=https://localhost:8443`,
      'grafana/k6:2.4.0',
      'run',
      '--quiet',
      '/load/scenario.js',
    ]);
  },

  drill() {
    const image = `on-muhasebe-postgres:latest`;
    const checks = `
      SET app.x = '';
      SELECT 'satır', count(*) FROM journal_lines
      UNION ALL SELECT 'fiş', count(*) FROM journal_entries
      UNION ALL SELECT 'belge', count(*) FROM financial_documents
      UNION ALL SELECT 'kullanıcı', count(*) FROM users
      UNION ALL SELECT 'denetim', count(*) FROM audit_logs
      UNION ALL SELECT 'kuruş', sum(base_debit * 10000)::bigint FROM journal_lines ORDER BY 1`;
    const backup = (args) => compose(['exec', '-T', 'backup', ...args]);
    backup(['pgbackrest', 'backup', '--type=diff']);
    // Yedekten SONRA yazılan kayıt: yalnızca WAL arşivinden geri gelebilir.
    sql(`INSERT INTO audit_logs (action, entity_type) VALUES ('tatbikat.once', 'drill')`);
    const expected = sql(checks);
    const target = sql(`SELECT clock_timestamp()`);
    spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 1500)']);
    // Hedef andan sonraki "kaza": geri yüklenen veride bulunmamalı.
    sql(`INSERT INTO audit_logs (action, entity_type) VALUES ('tatbikat.sonra', 'drill')`);
    sql('SELECT pg_switch_wal()');
    compose(['exec', '-T', 'backup', 'pgbackrest', 'check']);

    docker(['rm', '-f', drillName], { tolerate: true, capture: true });
    docker(['volume', 'rm', '-f', drillName], { capture: true });
    const started = Date.now();
    const config = JSON.parse(compose(['config', '--format', 'json'], { capture: true }));
    const settings = Object.entries(config.services.backup.environment)
      .filter(([key, value]) => key.startsWith('PGBACKREST_') && value !== '')
      .flatMap(([key]) => ['-e', key]);
    // Parolalar komut satırında görünmesin: değerler ortamdan okunur.
    Object.assign(env, config.services.backup.environment);
    const mounts = [
      '--network',
      `${project}_egress`,
      '-v',
      `${drillName}:/var/lib/postgresql/data`,
    ];
    docker([
      'run',
      '--rm',
      '--user',
      'postgres',
      ...settings,
      ...mounts,
      image,
      'restore.sh',
      target,
    ]);
    // Arşivleme kapalı: tatbikat sunucusu asıl yedek deposuna yazamaz.
    docker(
      [
        'run',
        '-d',
        '--name',
        drillName,
        ...settings,
        ...mounts,
        image,
        'postgres',
        '-c',
        'archive_mode=off',
      ],
      { capture: true },
    );
    for (let attempt = 0; ; attempt += 1) {
      const state = docker(
        [
          'exec',
          drillName,
          'psql',
          '-U',
          'postgres',
          '-d',
          'on_muhasebe',
          '-Atc',
          'SELECT pg_is_in_recovery()',
        ],
        { capture: true, tolerate: true },
      );
      if (state === 'f') break;
      if (attempt > 240) throw new Error('Geri yüklenen veritabanı açılmadı');
      spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 1000)']);
    }
    const rto = (Date.now() - started) / 1000;
    const restored = sql(checks, drillName);
    const markers = sql(
      `SELECT string_agg(action, ',') FROM audit_logs WHERE action LIKE 'tatbikat.%' AND created_at > '${target}'::timestamptz - interval '1 minute'`,
      drillName,
    );
    const unbalanced = sql(
      `SELECT count(*) FROM (SELECT 1 FROM journal_lines GROUP BY journal_entry_id HAVING sum(base_debit) <> sum(base_credit)) x`,
      drillName,
    );
    const rls = sql(
      `SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relforcerowsecurity`,
      drillName,
    );
    const archive = sql(
      `SELECT round(extract(epoch FROM now() - last_archived_time)) || ' sn, başarısız: ' || failed_count FROM pg_stat_archiver`,
    );
    print(`Kaynak:\n${expected}\nGeri yüklenen:\n${restored}`);
    print(`Dengesiz fiş: ${unbalanced} | RLS zorunlu tablo: ${rls} | İşaretler: ${markers}`);
    print(`Geri yükleme süresi (RTO): ${rto.toFixed(1)} sn | Son WAL arşivi: ${archive}`);
    docker(['rm', '-f', drillName], { capture: true });
    docker(['volume', 'rm', '-f', drillName], { capture: true });
    if (restored !== expected || unbalanced !== '0' || markers !== 'tatbikat.once') {
      throw new Error('TATBİKAT BAŞARISIZ: geri yüklenen veri kaynakla aynı değil');
    }
    print('TATBİKAT BAŞARILI');
  },

  down() {
    // Proje adıyla: ayar dosyası değişmiş veya silinmiş olsa da temizler.
    docker(['compose', '-p', project, 'down', '--volumes', '--remove-orphans']);
    rmSync(envFile, { force: true });
  },
};

const command = commands[process.argv[2] ?? ''];
if (!command) {
  process.stderr.write(`Kullanım: node tools/rehearsal.mjs ${Object.keys(commands).join('|')}\n`);
  process.exit(1);
}
command();
