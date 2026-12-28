import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** API'yi atlayıp uygulamanın gerçek veritabanı rolüyle doğrudan SQL çalıştırır. */
const db = new Client({ connectionString: process.env.DATABASE_URL });

interface Context {
  user?: string;
  tenant?: string;
  company?: string;
  email?: string;
  token?: string;
}

async function as<T>(context: Context, run: () => Promise<T>): Promise<T> {
  await db.query('BEGIN');
  try {
    await db.query(
      `SELECT set_config('app.current_user_id', $1, true), set_config('app.current_tenant_id', $2, true),
              set_config('app.current_company_id', $3, true), set_config('app.lookup_email', $4, true),
              set_config('app.lookup_token_hash', $5, true)`,
      [
        context.user ?? '',
        context.tenant ?? '',
        context.company ?? '',
        context.email ?? '',
        context.token ?? '',
      ],
    );
    const result = await run();
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

const count = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rowCount;

async function createTenant() {
  const email = `${randomUUID()}@example.test`;
  const tenant = randomUUID();
  const inserted = await as({ email }, () =>
    db.query(
      `INSERT INTO users (email, password_hash, full_name) VALUES ($1, 'x', 'Deneme') RETURNING id`,
      [email],
    ),
  );
  const user: string = inserted.rows[0].id;
  const session = randomUUID();
  const companies = await as({ user, tenant }, async () => {
    await db.query(`INSERT INTO tenants (id, name, slug) VALUES ($1, 'T', $2)`, [tenant, tenant]);
    await db.query(
      `INSERT INTO tenant_memberships (tenant_id, user_id, role_id)
       SELECT $1, $2, id FROM roles WHERE code = 'TENANT_OWNER'`,
      [tenant, user],
    );
    const ids: string[] = [];
    for (const name of ['Birinci', 'İkinci']) {
      const { rows } = await db.query(
        `INSERT INTO companies (tenant_id, legal_name) VALUES ($1, $2) RETURNING id`,
        [tenant, name],
      );
      const company: string = rows[0].id;
      ids.push(company);
      await db.query(
        `INSERT INTO company_permissions (tenant_id, user_id, company_id, permission_set)
         VALUES ($1, $2, $3, 'ACCOUNTANT')`,
        [tenant, user, company],
      );
      await db.query(
        `INSERT INTO invitations (tenant_id, company_id, email, role_code, token_hash, invited_by, expires_at)
         VALUES ($1, $2, 'x@example.test', 'ACCOUNTANT', $3, $4, now() + interval '1 day')`,
        [tenant, company, randomUUID(), user],
      );
      await db.query(
        `INSERT INTO audit_logs (tenant_id, company_id, actor_user_id, action, entity_type)
         VALUES ($1, $2, $3, 'test', 'company')`,
        [tenant, company, user],
      );
      await db.query(
        `INSERT INTO break_glass_sessions (tenant_id, company_id, requested_by, reason)
         VALUES ($1, $2, $3, 'deneme')`,
        [tenant, company, user],
      );
    }
    await db.query(
      `INSERT INTO subscriptions (tenant_id, plan_code, status, period_end)
       VALUES ($1, 'PRO', 'TRIAL', now() + interval '1 day')`,
      [tenant],
    );
    await db.query(
      `INSERT INTO usage_counters (tenant_id, month, ocr_count) VALUES ($1, '2026-01-01', 1)`,
      [tenant],
    );
    const agreement = await db.query(
      `INSERT INTO billing_agreements (tenant_id, provider, plan_code, amount, currency, subscription_ref, created_by)
       VALUES ($1, 'fake', 'PRO', 1, 'TRY', $3, $2) RETURNING id`,
      [tenant, user, tenant],
    );
    await db.query(
      `INSERT INTO billing_events (tenant_id, agreement_id, provider, type, order_ref)
       VALUES ($1, $2, 'fake', 'PAYMENT_SUCCEEDED', $3)`,
      [tenant, agreement.rows[0].id, tenant],
    );
    await db.query(
      `INSERT INTO subscription_payments (tenant_id, agreement_id, provider, order_ref, plan_code, amount, currency)
       VALUES ($1, $2, 'fake', $3, 'PRO', 1, 'TRY')`,
      [tenant, agreement.rows[0].id, tenant],
    );
    await db.query('INSERT INTO tenant_exports (tenant_id, requested_by) VALUES ($1, $2)', [
      tenant,
      user,
    ]);
    await db.query(
      `INSERT INTO idempotency_records (tenant_id, user_id, key, request_hash, status, response_code, expires_at)
       VALUES ($1, $2, gen_random_uuid(), 'x', 'COMPLETED', 200, now())`,
      [tenant, user],
    );
    return ids as [string, string];
  });
  await as({ user }, async () => {
    await db.query(
      `INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`,
      [user, session],
    );
    await db.query(
      `INSERT INTO user_tokens (user_id, purpose, token_hash, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, now() + interval '1 day')`,
      [user, randomUUID()],
    );
    await db.query(`INSERT INTO legal_acceptances (user_id, version) VALUES ($1, 'x')`, [user]);
    await db.query(`INSERT INTO mfa_recovery_codes (user_id, code_hash) VALUES ($1, 'x')`, [user]);
  });
  return { user, email, tenant, companies, session };
}

type Fixture = Awaited<ReturnType<typeof createTenant>>;
let a: Fixture;
let b: Fixture;

const TENANT_TABLES = [
  'tenant_memberships',
  'companies',
  'company_permissions',
  'invitations',
  'audit_logs',
  'idempotency_records',
  'subscriptions',
  'usage_counters',
  'billing_agreements',
  'billing_events',
  'subscription_payments',
  'break_glass_sessions',
  'tenant_exports',
];
const COMPANY_TABLES = ['company_permissions', 'invitations', 'audit_logs', 'break_glass_sessions'];
const USER_TABLES = ['sessions', 'user_tokens', 'mfa_recovery_codes', 'legal_acceptances'];
const DENIED = /row-level security|permission denied/;

beforeAll(async () => {
  await db.connect();
});
beforeEach(async () => {
  a = await createTenant();
  b = await createTenant();
});
afterAll(() => db.end());

describe('veritabanı rolü ve şema', () => {
  it('uygulama rolü RLS aşamaz ve hiçbir tablonun sahibi değildir', async () => {
    const { rows } = await db.query(
      `SELECT rolname, rolsuper, rolbypassrls,
              (SELECT count(*)::int FROM pg_class WHERE relowner = pg_roles.oid) AS owned
       FROM pg_roles WHERE rolname = current_user`,
    );
    expect(rows).toEqual([{ rolname: 'app_user', rolsuper: false, rolbypassrls: false, owned: 0 }]);
  });

  it('salt okunur sistem listeleri dışındaki her tabloda RLS açık ve zorunludur', async () => {
    const { rows } = await db.query(
      `SELECT relname FROM pg_class
       WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')
         AND NOT (relrowsecurity AND relforcerowsecurity) ORDER BY relname`,
    );
    expect(rows.map((row) => row.relname)).toEqual(['currencies', 'roles']);
  });
});

describe('bağlamsız sorgu', () => {
  it.each(['users', 'tenants', ...TENANT_TABLES, ...USER_TABLES])(
    '%s hiçbir satır döndürmez',
    async (table) => {
      expect(await count(`SELECT 1 FROM ${table}`)).toBe(0);
    },
  );

  it('bağlam bir sonraki transaction’a taşınmaz', async () => {
    expect(await as({ tenant: a.tenant }, () => count('SELECT 1 FROM companies'))).toBe(2);
    expect(await count('SELECT 1 FROM companies')).toBe(0);
  });
});

describe('tenant A → B', () => {
  const inA = <T>(run: () => Promise<T>) => as({ user: a.user, tenant: a.tenant }, run);

  it.each(TENANT_TABLES)('%s: B satırları okunamaz', async (table) => {
    await inA(async () => {
      expect(
        await count(`SELECT 1 FROM ${table} WHERE tenant_id = $1`, [a.tenant]),
      ).toBeGreaterThan(0);
      expect(await count(`SELECT 1 FROM ${table} WHERE tenant_id <> $1`, [a.tenant])).toBe(0);
    });
  });

  it('B tenant kaydı ve kullanıcısı okunamaz', async () => {
    await inA(async () => {
      expect(await count('SELECT 1 FROM tenants WHERE id = $1', [b.tenant])).toBe(0);
      expect(await count('SELECT 1 FROM users WHERE id = $1', [b.user])).toBe(0);
    });
  });

  it('B şirketi güncellenemez', async () => {
    const update = `UPDATE companies SET legal_name = 'ele geçirildi' WHERE id = $1`;
    expect(await inA(() => count(update, [b.companies[0]]))).toBe(0);
    expect(await inA(() => count(update, [a.companies[0]]))).toBe(1);
  });

  it('B üyeliği güncellenemez, B şirket yetkisi silinemez', async () => {
    await inA(async () => {
      expect(
        await count(`UPDATE tenant_memberships SET status = 'DISABLED' WHERE tenant_id = $1`, [
          b.tenant,
        ]),
      ).toBe(0);
      expect(await count('DELETE FROM company_permissions WHERE tenant_id = $1', [b.tenant])).toBe(
        0,
      );
    });
  });

  it('B adına şirket, üyelik ve yetki eklenemez', async () => {
    await expect(
      inA(() =>
        db.query(`INSERT INTO companies (tenant_id, legal_name) VALUES ($1, 'x')`, [b.tenant]),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      inA(() =>
        db.query('INSERT INTO tenant_memberships (tenant_id, user_id) VALUES ($1, $2)', [
          b.tenant,
          a.user,
        ]),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      inA(() =>
        db.query(
          `INSERT INTO company_permissions (tenant_id, user_id, company_id, permission_set)
           VALUES ($1, $2, $3, 'ACCOUNTANT')`,
          [b.tenant, a.user, b.companies[0]],
        ),
      ),
    ).rejects.toThrow(DENIED);
  });

  it('A satırı B şirketine bağlanamaz (bileşik yabancı anahtar)', async () => {
    await expect(
      inA(() =>
        db.query(
          `INSERT INTO company_permissions (tenant_id, user_id, company_id, permission_set)
           VALUES ($1, $2, $3, 'ACCOUNTANT')`,
          [a.tenant, a.user, b.companies[0]],
        ),
      ),
    ).rejects.toThrow('company_permissions_company_fk');
  });
});

describe('şirket A → B (aynı tenant)', () => {
  const inFirst = <T>(run: () => Promise<T>) =>
    as({ user: a.user, tenant: a.tenant, company: a.companies[0] }, run);

  it.each(COMPANY_TABLES)('%s: diğer şirketin satırları okunamaz', async (table) => {
    await inFirst(async () => {
      const { rows } = await db.query(`SELECT DISTINCT company_id FROM ${table}`);
      expect(rows).toEqual([{ company_id: a.companies[0] }]);
    });
  });

  it('diğer şirket okunamaz ve güncellenemez', async () => {
    await inFirst(async () => {
      expect(await count('SELECT 1 FROM companies')).toBe(1);
      expect(
        await count(`UPDATE companies SET legal_name = 'x' WHERE id = $1`, [a.companies[1]]),
      ).toBe(0);
      expect(
        await count('DELETE FROM company_permissions WHERE company_id = $1', [a.companies[1]]),
      ).toBe(0);
    });
  });

  it('diğer şirket adına yetki veya denetim kaydı eklenemez', async () => {
    await expect(
      inFirst(() =>
        db.query(
          `INSERT INTO company_permissions (tenant_id, user_id, company_id, permission_set)
           VALUES ($1, $2, $3, 'COMPANY_ADMIN')`,
          [a.tenant, a.user, a.companies[1]],
        ),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      inFirst(() =>
        db.query(
          `INSERT INTO audit_logs (tenant_id, company_id, action, entity_type) VALUES ($1, $2, 'x', 'x')`,
          [a.tenant, a.companies[1]],
        ),
      ),
    ).rejects.toThrow(DENIED);
  });
});

describe('kimlik tabloları', () => {
  it.each(USER_TABLES)('%s: başka kullanıcının satırı görünmez', async (table) => {
    const { rows } = await as({ user: a.user }, () =>
      db.query(`SELECT DISTINCT user_id FROM ${table}`),
    );
    expect(rows).toEqual([{ user_id: a.user }]);
  });

  it('arama değerleri yalnızca tek satırı açar', async () => {
    expect(await as({ email: a.email }, () => count('SELECT 1 FROM users'))).toBe(1);
    expect(await as({ token: a.session }, () => count('SELECT 1 FROM sessions'))).toBe(1);
  });

  it('başkasının oturumu kapatılamaz, parolası değiştirilemez', async () => {
    await as({ user: a.user, email: b.email, token: b.session }, async () => {
      expect(
        await count('UPDATE sessions SET revoked_at = now() WHERE user_id = $1', [b.user]),
      ).toBe(0);
      expect(await count(`UPDATE users SET password_hash = 'y' WHERE id = $1`, [b.user])).toBe(0);
    });
  });

  it('kullanıcı kendini platform yöneticisi yapamaz', async () => {
    await expect(
      as({ user: a.user }, () => db.query('UPDATE users SET is_platform_admin = true')),
    ).rejects.toThrow(DENIED);
  });
});

it('platform yöneticisi olarak kayıt açılamaz', async () => {
  const email = `${randomUUID()}@example.test`;
  await expect(
    as({ email }, () =>
      db.query(
        `INSERT INTO users (email, password_hash, full_name, is_platform_admin) VALUES ($1, 'x', 'x', true)`,
        [email],
      ),
    ),
  ).rejects.toThrow(DENIED);
});

describe('audit_logs', () => {
  it.each([`UPDATE audit_logs SET action = 'x'`, 'DELETE FROM audit_logs', 'TRUNCATE audit_logs'])(
    'değiştirilemez: %s',
    async (statement) => {
      await expect(
        as({ user: a.user, tenant: a.tenant }, () => db.query(statement)),
      ).rejects.toThrow(DENIED);
    },
  );

  it('başka kullanıcı adına kayıt yazılamaz', async () => {
    await expect(
      as({ user: a.user }, () =>
        db.query(
          `INSERT INTO audit_logs (actor_user_id, action, entity_type) VALUES ($1, 'x', 'x')`,
          [b.user],
        ),
      ),
    ).rejects.toThrow(DENIED);
  });
});

describe('abonelik ve platform', () => {
  const inA = <T>(run: () => Promise<T>) => as({ user: a.user, tenant: a.tenant }, run);

  it('yönetici olmayan kullanıcı platform bağlamıyla hiçbir şey göremez', async () => {
    await as({ user: a.user }, async () => {
      await db.query(`SELECT set_config('app.platform_scope', 'on', true)`);
      // Kendi hesabını üyeliğiyle zaten görür.
      expect(await count('SELECT 1 FROM tenants WHERE id <> $1', [a.tenant])).toBe(0);
      for (const table of ['subscriptions', 'usage_counters', 'break_glass_sessions']) {
        expect(await count(`SELECT 1 FROM ${table}`), table).toBe(0);
      }
      expect(await count('UPDATE plans SET company_limit = 999')).toBe(0);
    });
  });

  it('hesap kendi durumunu değiştiremez, ödeme ve bildirim kaydını düzeltemez', async () => {
    await expect(inA(() => db.query(`UPDATE tenants SET status = 'SUSPENDED'`))).rejects.toThrow(
      'platform yöneticisi',
    );
    for (const statement of [
      'UPDATE subscription_payments SET amount = 0',
      'DELETE FROM billing_events',
      'DELETE FROM break_glass_sessions',
    ]) {
      await expect(
        inA(() => db.query(statement)),
        statement,
      ).rejects.toThrow(DENIED);
    }
  });

  it('abonelik kodu yalnızca tek sözleşmeyi açar', async () => {
    await as({}, async () => {
      await db.query(`SELECT set_config('app.lookup_billing_ref', $1, true)`, [b.tenant]);
      const { rows } = await db.query('SELECT tenant_id FROM billing_agreements');
      expect(rows).toEqual([{ tenant_id: b.tenant }]);
      expect(await count('SELECT 1 FROM subscriptions')).toBe(0);
    });
  });
});
