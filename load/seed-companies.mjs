/** Prova API'sinin içinde çalışır: her hesaba bir şirket ve bir banka hesabı açar. */
const base = 'http://127.0.0.1:3001/api/v1';
const post = async (user, path, body) => {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: process.env.WEB_ORIGIN,
      Cookie: `om_session=${`yuk-${String(user).padStart(3, '0')}`.padEnd(43, 'x')}`,
      'Idempotency-Key': crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path} ${response.status} ${await response.text()}`);
  return response.json();
};
for (let tenant = 0; tenant < 25; tenant += 1) {
  const company = await post(tenant, '/companies', {
    legalName: `Yük Ltd ${tenant}`,
    taxOffice: null,
    taxNumber: null,
  });
  await post(tenant, `/companies/${company.id}/treasury-accounts`, {
    type: 'BANK',
    currency: 'TRY',
    name: 'Banka',
    bankName: null,
    iban: null,
  });
}
