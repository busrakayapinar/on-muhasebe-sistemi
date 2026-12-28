-- Yalnızca geçici prova veritabanı içindir (tools/rehearsal.mjs). 25 hesap × 4 kullanıcı.
-- Metinden hep aynı, geçerli sürümde (v4) UUID.
CREATE FUNCTION pg_temp.kimlik(metin text) RETURNS uuid IMMUTABLE LANGUAGE sql AS
$$SELECT overlay(overlay(md5(metin) PLACING '4' FROM 13) PLACING '8' FROM 17)::uuid$$;
SET session_replication_role = replica;
INSERT INTO tenants (id, name, slug)
SELECT pg_temp.kimlik('yuk-tenant-' || t), 'Yük Ofisi ' || t, 'yuk-' || t FROM generate_series(0, 24) t;
INSERT INTO subscriptions (tenant_id, plan_code, status, period_end)
SELECT pg_temp.kimlik('yuk-tenant-' || t), 'PRO', 'TRIAL', now() + interval '10 days' FROM generate_series(0, 24) t;
INSERT INTO users (id, email, password_hash, full_name, email_verified_at, mfa_enabled, mfa_secret_enc)
SELECT pg_temp.kimlik('yuk-user-' || u), 'yuk-' || lpad(u::text, 3, '0') || '@example.test', '!', 'Yük ' || u, now(), true, '!'
FROM generate_series(0, 99) u;
INSERT INTO tenant_memberships (tenant_id, user_id, role_id)
SELECT pg_temp.kimlik('yuk-tenant-' || (u % 25)), pg_temp.kimlik('yuk-user-' || u), (SELECT id FROM roles WHERE code = 'TENANT_OWNER')
FROM generate_series(0, 99) u;
INSERT INTO sessions (user_id, active_tenant_id, token_hash, mfa_verified_at, expires_at)
SELECT pg_temp.kimlik('yuk-user-' || u), pg_temp.kimlik('yuk-tenant-' || (u % 25)),
  encode(sha256(convert_to(rpad('yuk-' || lpad(u::text, 3, '0'), 43, 'x'), 'UTF8')), 'hex'), now(), now() + interval '12 hours'
FROM generate_series(0, 99) u;
