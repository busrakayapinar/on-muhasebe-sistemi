import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { LEGAL_VERSION, meSchema } from '@on-muhasebe/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { currentStep, totpAt } from '../../src/modules/auth/totp';
import {
  addMember,
  Browser,
  createApp,
  createCompany,
  createOwner,
  enrollMfa,
  expectStatus,
  lastToken,
  newEmail,
  PASSWORD,
  query,
  registerOwner,
  sent,
} from './harness';

let app: NestExpressApplication;
beforeAll(async () => {
  app = await createApp();
});
afterAll(() => app.close());

const registration = (email: string, password = PASSWORD) => ({
  email,
  password,
  fullName: 'Deneme Kişi',
  tenantName: 'Deneme Ofis',
  legalVersion: LEGAL_VERSION,
});

describe('kayıt ve e-posta doğrulama', () => {
  it('kayıtlı adres için aynı yanıtı verir, var olan hesaba dokunmaz', async () => {
    const { email } = await registerOwner(app);
    const stranger = new Browser(app);
    const known = await stranger.post('/auth/register', registration(email, 'saldirgan-parolasi'));
    const unknown = await stranger.post('/auth/register', registration(newEmail()));
    expect([known.status, known.text]).toEqual([unknown.status, unknown.text]);
    expect(sent.filter(({ to }) => to === email).at(-1)?.subject).toBe('Zaten bir hesabınız var');
    await new Browser(app)
      .post('/auth/login', { email, password: PASSWORD })
      .then(expectStatus(200));
  });

  it('doğrulanmamış hesapla giriş yapılamaz', async () => {
    const email = newEmail();
    const browser = new Browser(app);
    await browser.post('/auth/register', registration(email)).then(expectStatus(202));
    const login = await browser.post('/auth/login', { email, password: PASSWORD });
    expect([login.status, login.body.code]).toEqual([403, 'EMAIL_NOT_VERIFIED']);
    expect(browser.cookie).toBe('');
  });

  it('bağlantı parolasız işe yaramaz ve ikinci kez kullanılamaz', async () => {
    const email = newEmail();
    const browser = new Browser(app);
    await browser.post('/auth/register', registration(email)).then(expectStatus(202));
    const token = lastToken(email);
    const wrong = await browser.post('/auth/verify-email', { token, password: 'yanlis-parola' });
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    await browser.post('/auth/verify-email', { token, password: PASSWORD }).then(expectStatus(200));
    const again = await browser.post('/auth/verify-email', { token, password: PASSWORD });
    expect([again.status, again.body.code]).toEqual([400, 'LINK_INVALID']);
  });

  it('süresi dolmuş bağlantı reddedilir', async () => {
    const email = newEmail();
    const browser = new Browser(app);
    await browser.post('/auth/register', registration(email)).then(expectStatus(202));
    const token = lastToken(email);
    const realNow = Date.now;
    Date.now = () => realNow() + 25 * 60 * 60 * 1000;
    const RealDate = Date;
    globalThis.Date = class extends RealDate {
      constructor(...args: [] | [number]) {
        super(args.length ? args[0] : RealDate.now());
      }
    } as DateConstructor;
    try {
      const response = await browser.post('/auth/verify-email', { token, password: PASSWORD });
      expect(response.body.code).toBe('LINK_INVALID');
    } finally {
      globalThis.Date = RealDate;
      Date.now = realNow;
    }
  });

  it('kısa parolayı ve bilinmeyen alanı reddeder, gönderilen değeri geri yansıtmaz', async () => {
    const response = await new Browser(app).post('/auth/register', {
      ...registration(newEmail(), 'kisa'),
      isPlatformAdmin: true,
    });
    expect([response.status, response.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(response.text).not.toContain('kisa');
  });
});

describe('giriş ve oturum', () => {
  it('cookie HttpOnly, Secure ve SameSite=Lax taşır; token veritabanında açık durmaz', async () => {
    const { browser, email } = await registerOwner(app);
    const response = await browser.post('/auth/login', { email, password: PASSWORD });
    const cookie = String(response.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(response.headers['cache-control']).toBe('no-store');
    const me = await browser.get('/auth/me');
    const rows = await query<{ token_hash: string }>(
      { user: me.body.user.id },
      'SELECT token_hash FROM sessions',
    );
    const token = browser.cookie.split('=')[1];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((row) => row.token_hash)).not.toContain(token);
  });

  it('yanlış parola ile bilinmeyen adres aynı yanıtı alır', async () => {
    const { email } = await registerOwner(app);
    const browser = new Browser(app);
    const wrong = await browser.post('/auth/login', { email, password: 'yanlis-parola' });
    const unknown = await browser.post('/auth/login', { email: newEmail(), password: PASSWORD });
    const strip = ({ status, body }: typeof wrong) => [status, body.code, body.message];
    expect(strip(wrong)).toEqual(strip(unknown));
    expect(wrong.status).toBe(401);
  });

  it('5 hatadan sonra doğru parola da geçici olarak reddedilir', async () => {
    const { email } = await registerOwner(app);
    const attacker = new Browser(app);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await attacker.post('/auth/login', { email, password: 'yanlis-parola' });
      expect(response.status).toBe(401);
    }
    const locked = await attacker.post('/auth/login', { email, password: PASSWORD });
    expect([locked.status, locked.body.code]).toEqual([429, 'RATE_LIMITED']);
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
    // Saldırgan, hesabın gerçek sahibini kendi IP'sinden kilitleyemez.
    await new Browser(app)
      .post('/auth/login', { email, password: PASSWORD })
      .then(expectStatus(200));
  });

  it('eşzamanlı denemeler sınırı aşamaz', async () => {
    const { email } = await registerOwner(app);
    const attacker = new Browser(app);
    const responses = await Promise.all(
      Array.from({ length: 12 }, () =>
        attacker.post('/auth/login', { email, password: 'yanlis-parola' }),
      ),
    );
    expect(responses.filter(({ status }) => status === 401)).toHaveLength(5);
  });

  it('başka siteden veya Origin olmadan gelen değişiklik isteği reddedilir', async () => {
    const { browser, email } = await registerOwner(app);
    const foreign = await browser.post('/auth/logout', undefined, { Origin: 'https://kotu.test' });
    expect(foreign.status).toBe(403);
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD })
      .expect(403);
  });

  it('oturum listelenir; kapatılan oturum anında geçersizdir', async () => {
    const owner = await createOwner(app);
    const second = new Browser(app);
    await second.post('/auth/login', { email: owner.email, password: PASSWORD });
    await second
      .post('/auth/mfa/verify', { code: totpAt(owner.secret, currentStep()) })
      .then(expectStatus(200));
    const list = await owner.browser.get('/auth/sessions').then(expectStatus(200));
    const other = list.body.data.find((row: { current: boolean }) => !row.current);
    await owner.browser.send('delete', `/auth/sessions/${other.id}`).then(expectStatus(204));
    await second.get('/auth/me').then(expectStatus(401));
    await owner.browser.get('/auth/me').then(expectStatus(200));
  });

  it('başkasının oturumu kapatılamaz', async () => {
    const [a, b] = [await createOwner(app), await createOwner(app)];
    const list = await b.browser.get('/auth/sessions');
    await a.browser
      .send('delete', `/auth/sessions/${list.body.data[0].id}`)
      .then(expectStatus(404));
    await b.browser.get('/auth/me').then(expectStatus(200));
  });

  it('çıkıştan sonra eski cookie çalışmaz', async () => {
    const { browser } = await registerOwner(app);
    const { cookie } = browser;
    await browser.post('/auth/logout').then(expectStatus(204));
    browser.cookie = cookie;
    await browser.get('/auth/me').then(expectStatus(401));
  });
});

describe('parola sıfırlama', () => {
  it('kayıtsız adres için aynı yanıtı verir, e-posta göndermez', async () => {
    const { email } = await registerOwner(app);
    const browser = new Browser(app);
    const unknownEmail = newEmail();
    const known = await browser.post('/auth/forgot-password', { email });
    const unknown = await browser.post('/auth/forgot-password', { email: unknownEmail });
    expect([known.status, known.text]).toEqual([unknown.status, unknown.text]);
    expect(sent.filter(({ to }) => to === unknownEmail)).toEqual([]);
  });

  it('parolayı değiştirir, tüm oturumları kapatır, bağlantı tek kullanımlıktır', async () => {
    const owner = await createOwner(app);
    const browser = new Browser(app);
    await browser.post('/auth/forgot-password', { email: owner.email }).then(expectStatus(202));
    const token = lastToken(owner.email);
    const password = 'yepyeni-parola-2';
    await browser.post('/auth/reset-password', { token, password }).then(expectStatus(204));
    await owner.browser.get('/auth/me').then(expectStatus(401));
    const again = await browser.post('/auth/reset-password', { token, password });
    expect(again.body.code).toBe('LINK_INVALID');
    await browser
      .post('/auth/login', { email: owner.email, password: PASSWORD })
      .then(expectStatus(401));
    // MFA sıfırlamayla atlatılamaz.
    const login = await browser.post('/auth/login', { email: owner.email, password });
    expect(login.body).toEqual({ mfaState: 'VERIFY_REQUIRED' });
  });

  it('doğrulama bağlantısı parola sıfırlamada kullanılamaz', async () => {
    const email = newEmail();
    const browser = new Browser(app);
    await browser.post('/auth/register', registration(email)).then(expectStatus(202));
    const response = await browser.post('/auth/reset-password', {
      token: lastToken(email),
      password: PASSWORD,
    });
    expect(response.body.code).toBe('LINK_INVALID');
  });
});

describe('MFA', () => {
  it('sahip, MFA kurmadan şirket alanına giremez', async () => {
    const { browser } = await registerOwner(app);
    const denied = await browser.get('/companies');
    expect([denied.status, denied.body.code]).toEqual([401, 'MFA_REQUIRED']);
    expect(denied.body.details).toEqual([{ field: 'mfa', issue: 'SETUP_REQUIRED' }]);
    const me = meSchema.parse((await browser.get('/auth/me')).body);
    expect(me.tenants).toEqual([]);
    await browser.get('/auth/sessions').then(expectStatus(401));

    const before = browser.cookie;
    await enrollMfa(browser);
    expect(browser.cookie).not.toBe(before);
    await browser.get('/companies').then(expectStatus(200));
    browser.cookie = before;
    await browser.get('/auth/me').then(expectStatus(401));
  });

  it('platform yöneticisi yapılan üye, MFA kurana kadar durur', async () => {
    const owner = await createOwner(app);
    const company = await createCompany(owner.browser);
    const member = await addMember(app, owner.browser, company.id, 'ACCOUNTANT');
    await member.browser.get('/companies').then(expectStatus(200));
    const script = resolve(__dirname, '../../scripts/grant-platform-admin.mjs');
    execFileSync(process.execPath, [script, member.email]);
    const denied = await member.browser.get('/companies');
    expect(denied.body.details).toEqual([{ field: 'mfa', issue: 'SETUP_REQUIRED' }]);
    // Platform yöneticiliği hiçbir şirkette ek yetki vermez.
    await enrollMfa(member.browser);
    await member.browser.get(`/companies/${company.id}/members`).then(expectStatus(403));
  });

  it('MFA sıfırlama iki ayrı kişi ister; oturumları kapatır ve iz bırakır', async () => {
    const owner = await createOwner(app);
    const script = resolve(__dirname, '../../scripts/reset-mfa.mjs');
    const reset = (approver: string) =>
      execFileSync(
        process.execPath,
        [script, owner.email, '--talep', 'D-1', '--dogrulayan', 'Ayşe', '--onaylayan', approver],
        { stdio: 'pipe' },
      );
    expect(() => reset('AYŞE')).toThrow('farklı kişiler');
    await owner.browser.get('/companies').then(expectStatus(200));

    reset('Mehmet');
    await owner.browser.get('/companies').then(expectStatus(401));
    const again = new Browser(app);
    const login = await again.post('/auth/login', { email: owner.email, password: PASSWORD });
    expect(login.body).toEqual({ mfaState: 'SETUP_REQUIRED' });
    const codes = await query({ user: owner.id }, 'SELECT 1 FROM mfa_recovery_codes');
    expect(codes).toEqual([]);
  });

  it('aynı kod ikinci kez kullanılamaz', async () => {
    const owner = await createOwner(app);
    const code = totpAt(owner.secret, currentStep());
    const login = async () => {
      const browser = new Browser(app);
      await browser
        .post('/auth/login', { email: owner.email, password: PASSWORD })
        .then(expectStatus(200));
      return browser;
    };
    const first = await login();
    await first.get('/companies').then(expectStatus(401));
    await first.post('/auth/mfa/verify', { code }).then(expectStatus(200));
    await first.get('/companies').then(expectStatus(200));
    const replay = await (await login()).post('/auth/mfa/verify', { code });
    expect([replay.status, replay.body.code]).toEqual([401, 'MFA_CODE_INVALID']);
  });

  it('kurtarma kodu bir kez çalışır ve veritabanında açık durmaz', async () => {
    const owner = await createOwner(app);
    const [recoveryCode] = owner.recoveryCodes;
    expect(owner.recoveryCodes).toHaveLength(10);
    const attempt = async () => {
      const browser = new Browser(app);
      await browser.post('/auth/login', { email: owner.email, password: PASSWORD });
      return browser.post('/auth/mfa/verify', { recoveryCode });
    };
    expect((await attempt()).status).toBe(200);
    expect((await attempt()).status).toBe(401);
    const rows = await query<{ code_hash: string; mfa_secret_enc: string }>(
      { user: owner.id },
      'SELECT code_hash, mfa_secret_enc FROM mfa_recovery_codes, users',
    );
    const stored = JSON.stringify(rows);
    expect(stored).not.toContain(owner.secret);
    expect(stored).not.toContain(recoveryCode?.replaceAll('-', ''));
  });

  it('5 hatalı koddan sonra kilitlenir; yarım oturum MFA ayarını değiştiremez', async () => {
    const owner = await createOwner(app);
    const browser = new Browser(app);
    await browser.post('/auth/login', { email: owner.email, password: PASSWORD });
    await browser.post('/auth/mfa/setup').then(expectStatus(409));
    const wrong = totpAt(owner.secret, currentStep() + 100);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await browser.post('/auth/mfa/verify', { code: wrong }).then(expectStatus(401));
    }
    await browser
      .post('/auth/mfa/verify', { code: totpAt(owner.secret, currentStep()) })
      .then(expectStatus(429));
  });

  it('kapatmak parola ve kod ister; zorunlu rol hemen yeniden kuruluma düşer', async () => {
    const owner = await createOwner(app);
    const code = totpAt(owner.secret, currentStep());
    await owner.browser
      .post('/auth/mfa/disable', { password: 'yanlis-parola', code })
      .then(expectStatus(401));
    const disabled = await owner.browser
      .post('/auth/mfa/disable', { password: PASSWORD, code })
      .then(expectStatus(200));
    expect(disabled.body).toEqual({ mfaState: 'SETUP_REQUIRED' });
    await owner.browser.get('/companies').then(expectStatus(401));
  });
});

it('güvenlik olayları denetim izine maskeli yazılır', async () => {
  const owner = await createOwner(app);
  await new Browser(app).post('/auth/login', { email: owner.email, password: 'yanlis-parola' });
  const rows = await query<{ action: string; ip_hash: string }>(
    { user: owner.id },
    'SELECT * FROM audit_logs',
  );
  const actions = rows.map((row) => row.action);
  expect(actions).toEqual(
    expect.arrayContaining(['auth.email_verified', 'mfa.enabled', 'auth.login_failed']),
  );
  expect(rows.every((row) => /^[0-9a-f]{64}$/.test(row.ip_hash))).toBe(true);
  expect(JSON.stringify(rows)).not.toContain(owner.email);
});
