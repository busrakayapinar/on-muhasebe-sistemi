import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type * as schema from './schema';

export type Transaction = Parameters<
  Parameters<NodePgDatabase<typeof schema>['transaction']>[0]
>[0];

/** RLS politikalarının okuduğu değerler. Verilmeyen alan boş sayılır ve satır göstermez. */
export interface DbContext {
  userId?: string | undefined;
  tenantId?: string | undefined;
  companyId?: string | undefined;
  /** Kimlik bilinmeden önce (giriş, kayıt) tek kullanıcı satırını açar. */
  lookupEmail?: string | undefined;
  /** Oturum, bağlantı veya davet token'ının özeti; yalnızca o satırı açar. */
  lookupTokenHash?: string | undefined;
  /** İmzası doğrulanmış ödeme bildirimindeki abonelik kodu; yalnızca o satırı açar. */
  lookupBillingRef?: string | undefined;
  /** İmzası doğrulanmış gelen e-posta adresinin anahtarı; yalnızca o adresi açar. */
  lookupInboxKey?: string | undefined;
  /** İmzası doğrulanmış entegratör bildirimindeki gönderim; yalnızca o satırı açar. */
  lookupEinvoiceId?: string | undefined;
  /** Platform paneli. Veritabanı ayrıca kullanıcının yönetici olduğunu denetler. */
  platform?: boolean | undefined;
}

export interface TenantScope {
  userId: string;
  tenantId: string;
  companyId?: string | undefined;
}

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function uuidOrEmpty(value: string | undefined): string {
  if (value === undefined) return '';
  if (!UUID.test(value)) throw new Error('Veritabanı bağlamı geçersiz kimlik içeriyor');
  return value;
}

/** Bağlamın tamamını değiştirir; `true` değeri etkisini bu transaction ile sınırlar. */
export async function setContext(tx: Transaction, context: DbContext): Promise<void> {
  await tx.execute(sql`SELECT
    set_config('app.current_user_id', ${uuidOrEmpty(context.userId)}, true),
    set_config('app.current_tenant_id', ${uuidOrEmpty(context.tenantId)}, true),
    set_config('app.current_company_id', ${uuidOrEmpty(context.companyId)}, true),
    set_config('app.lookup_email', ${context.lookupEmail ?? ''}, true),
    set_config('app.lookup_token_hash', ${context.lookupTokenHash ?? ''}, true),
    set_config('app.lookup_billing_ref', ${context.lookupBillingRef ?? ''}, true),
    set_config('app.lookup_inbox_key', ${context.lookupInboxKey ?? ''}, true),
    set_config('app.lookup_einvoice_id', ${uuidOrEmpty(context.lookupEinvoiceId)}, true),
    set_config('app.platform_scope', ${context.platform ? 'on' : ''}, true)`);
}
