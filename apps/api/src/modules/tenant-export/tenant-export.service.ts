import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type ContentUrl, TENANT_EXPORT_DAYS, type TenantExportList } from '@on-muhasebe/shared';
import { and, asc, desc, eq, getTableColumns, getTableName, isNotNull, sql } from 'drizzle-orm';
import type { TenantContext } from '../../common/access/access.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { AppException, notFound } from '../../common/errors/app.exception';
import { onConstraint } from '../../common/errors/constraint-error';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  companies,
  documentFiles,
  roles,
  tenantExports,
  tenantMemberships,
  tenants,
  users,
} from '../../infrastructure/database/schema';
import type { TenantScope, Transaction } from '../../infrastructure/database/tenant-context';
import { RateLimiter } from '../../infrastructure/redis/rate-limiter.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { exportJobSchema, TenantExportQueue } from './tenant-export.queue';
import {
  COMPANY_TABLES,
  type ExportTable,
  HIDDEN_COLUMNS,
  TENANT_TABLES,
} from './tenant-export.tables';
import { type Column, type DataRow, ExportZip, safeName } from './tenant-export.zip';

const LIST_LIMIT = 10;
const BATCH = 1000;
/** Bu sürede bitmeyen iş kaybolmuş sayılır ve yeni pakete engel olmaz. */
const TIMEOUT_MINUTES = 120;
const README = `Bu paket hesabınızdaki bütün kayıtları içerir.

hesap/          Kullanıcılar, abonelik ve denetim izi
sirketler/      Her şirket için ayrı klasör
  json/         Tam hassasiyetli veri
  excel/        Aynı verinin Excel karşılığı (uzun tablolar birkaç dosyaya bölünür)
  belgeler/     Yüklediğiniz özgün belgeler
eksik-belgeler.json varsa, depoda bulunamayan belgelerin listesidir.

Paket kişisel ve finansal veri taşır; güvenli bir yerde saklayın.
`;

/** Bir hesabın bütün verisi tek ZIP olarak (ADR-012). Her tablo RLS kapsamında okunur. */
@Injectable()
export class TenantExportService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly limiter: RateLimiter,
    private readonly queue: TenantExportQueue,
  ) {}

  list(scope: TenantContext): Promise<TenantExportList> {
    return this.database.withTenantContext(scope, async (tx) => {
      const rows = await tx
        .select()
        .from(tenantExports)
        .where(eq(tenantExports.tenantId, scope.tenantId))
        .orderBy(desc(tenantExports.createdAt))
        .limit(LIST_LIMIT);
      const now = Date.now();
      return {
        data: rows.map((row) => {
          const expired = row.expiresAt !== null && row.expiresAt.getTime() <= now;
          const lost =
            row.status === 'QUEUED' && now - row.createdAt.getTime() > TIMEOUT_MINUTES * 60_000;
          return {
            id: row.id,
            status: expired ? ('EXPIRED' as const) : lost ? ('FAILED' as const) : row.status,
            sizeBytes: row.sizeBytes,
            createdAt: row.createdAt.toISOString(),
            expiresAt: row.expiresAt?.toISOString() ?? null,
          };
        }),
      };
    });
  }

  assertAllowed(scope: TenantContext): Promise<void> {
    return this.limiter.consume({
      name: 'tenant-export',
      subject: scope.tenantId,
      max: 5,
      windowSeconds: 24 * 60 * 60,
    });
  }

  async register(tx: Transaction, scope: TenantContext): Promise<{ id: string }> {
    await tx
      .update(tenantExports)
      .set({ status: 'FAILED' })
      .where(
        and(
          eq(tenantExports.tenantId, scope.tenantId),
          eq(tenantExports.status, 'QUEUED'),
          sql`${tenantExports.createdAt} < now() - make_interval(mins => ${TIMEOUT_MINUTES}::int)`,
        ),
      );
    const [row] = await onConstraint(
      tx
        .insert(tenantExports)
        .values({ tenantId: scope.tenantId, requestedBy: scope.userId })
        .returning({ id: tenantExports.id })
        .execute(),
      (constraint) => constraint === 'tenant_exports_single',
      () => new AppException(409, 'EXPORT_IN_PROGRESS', 'Veri paketiniz zaten hazırlanıyor.'),
    );
    if (!row) throw new Error('Veri paketi kaydı oluşturulamadı');
    await this.record(tx, scope, 'tenant_export.requested', row.id);
    return row;
  }

  /** Transaction bittikten sonra çağrılır; worker kaydı mutlaka bulur. */
  async enqueue({ tenantId, userId }: TenantContext, exportId: string): Promise<void> {
    if (await this.queue.generate({ tenantId, userId, exportId })) return;
    await this.fail({ tenantId, userId }, exportId);
  }

  /** Adres ancak denetim kaydı yazıldıktan sonra verilir. */
  async download(scope: TenantContext, id: string): Promise<ContentUrl> {
    const { key, day } = await this.database.withTenantContext(scope, async (tx) => {
      const [row] = await tx.select().from(tenantExports).where(this.own(scope, id));
      if (!row?.fileS3Key || !row.expiresAt || row.expiresAt <= new Date()) throw notFound();
      await this.record(tx, scope, 'tenant_export.downloaded', id);
      return { key: row.fileS3Key, day: row.createdAt.toISOString().slice(0, 10) };
    });
    return { url: await this.storage.downloadUrl(key, `veri-paketi_${day}.zip`) };
  }

  async generate(data: unknown, lastAttempt: boolean): Promise<void> {
    const { exportId, ...scope } = exportJobSchema.parse(data);
    const [row] = await this.database.withTenantContext(scope, (tx) =>
      tx.select().from(tenantExports).where(this.own(scope, exportId)),
    );
    if (row?.status !== 'QUEUED') return;
    const key = `tenants/${scope.tenantId}/exports/${exportId}/${randomBytes(16).toString('hex')}.zip`;
    try {
      const zip = new ExportZip();
      const upload = this.storage.writeStream(key, 'application/zip', zip.output);
      const filled = this.fill(zip, scope).then(() => zip.end());
      try {
        await Promise.all([filled, upload.done]);
      } catch (error) {
        // Biri düşünce diğeri de durdurulur; açık transaction ve yarım yükleme kalmaz.
        zip.abort(error instanceof Error ? error : new Error('Veri paketi yarıda kaldı'));
        await filled.catch(() => undefined);
        await upload.abort();
        throw error;
      }
      const sizeBytes = await upload.done;
      const updated = await this.database.withTenantContext(scope, async (tx) => {
        const rows = await tx
          .update(tenantExports)
          .set({
            status: 'READY',
            fileS3Key: key,
            sizeBytes,
            expiresAt: sql`now() + make_interval(days => ${TENANT_EXPORT_DAYS}::int)`,
          })
          .where(and(this.own(scope, exportId), eq(tenantExports.status, 'QUEUED')))
          .returning({ id: tenantExports.id });
        if (rows.length > 0) {
          await this.record(tx, scope, 'tenant_export.generated', exportId, { sizeBytes });
        }
        return rows.length > 0;
      });
      // Silme işi kurulamazsa tüm veriyi taşıyan dosya depoda kalmamalı.
      if (!updated) await this.storage.discard(key);
      else await this.queue.purge({ ...scope, exportId });
    } catch (error) {
      if (lastAttempt) await this.fail(scope, exportId);
      throw error;
    }
  }

  async purge(data: unknown): Promise<void> {
    const { exportId, ...scope } = exportJobSchema.parse(data);
    const [row] = await this.database.withTenantContext(scope, (tx) =>
      tx.select().from(tenantExports).where(this.own(scope, exportId)),
    );
    if (row?.fileS3Key) await this.storage.remove(row.fileS3Key);
  }

  private async fill(zip: ExportZip, scope: TenantScope): Promise<void> {
    zip.text('OKUBENI.txt', README);
    const { tenant, companyRows } = await this.database.withReadSnapshot(scope, async (tx) => {
      const [row] = await tx
        .select({ id: tenants.id, name: tenants.name, createdAt: tenants.createdAt })
        .from(tenants)
        .where(eq(tenants.id, scope.tenantId));
      const members = await tx
        .select({
          full_name: users.fullName,
          email: users.email,
          tenant_role: roles.code,
          status: tenantMemberships.status,
          created_at: tenantMemberships.createdAt,
        })
        .from(tenantMemberships)
        .innerJoin(users, eq(users.id, tenantMemberships.userId))
        .leftJoin(roles, eq(roles.id, tenantMemberships.roleId))
        .where(eq(tenantMemberships.tenantId, scope.tenantId))
        .orderBy(asc(users.email));
      const columns = ['full_name', 'email', 'tenant_role', 'status', 'created_at'];
      await zip.table(
        'hesap',
        'users',
        columns.map((name) => ({ name, numeric: false })),
        batchOf(members),
      );
      for (const table of TENANT_TABLES) await this.table(tx, zip, 'hesap', table, scope);
      const list = await tx
        .select()
        .from(companies)
        .where(eq(companies.tenantId, scope.tenantId))
        .orderBy(asc(companies.createdAt));
      return { tenant: row, companyRows: list };
    });
    zip.text('hesap/hesap.json', JSON.stringify(tenant, null, 2));
    const missing: string[] = [];
    for (const company of companyRows) {
      const folder = `sirketler/${safeName(company.legalName)}_${company.id.slice(0, 8)}`;
      const owner = { ...scope, companyId: company.id };
      zip.text(`${folder}/sirket.json`, JSON.stringify(company, null, 2));
      const files = await this.database.withReadSnapshot(owner, async (tx) => {
        for (const table of COMPANY_TABLES) await this.table(tx, zip, folder, table, owner);
        return tx
          .select({
            id: documentFiles.id,
            key: documentFiles.s3Key,
            name: documentFiles.originalName,
          })
          .from(documentFiles)
          .where(
            and(
              eq(documentFiles.tenantId, owner.tenantId),
              eq(documentFiles.companyId, owner.companyId),
              isNotNull(documentFiles.s3Key),
            ),
          )
          .orderBy(asc(documentFiles.id));
      });
      for (const { id, key, name } of files) {
        const content = key ? await this.storage.read(key) : null;
        if (content) await zip.file(`${folder}/belgeler/${id}_${safeName(name)}`, content);
        else missing.push(id);
      }
    }
    if (missing.length > 0) zip.text('eksik-belgeler.json', JSON.stringify(missing, null, 2));
  }

  private async table(
    tx: Transaction,
    zip: ExportZip,
    folder: string,
    table: ExportTable,
    scope: TenantScope,
  ): Promise<void> {
    const visible = Object.values(getTableColumns(table)).filter(
      ({ name }) => !HIDDEN_COLUMNS.has(name),
    );
    const columns: Column[] = visible.map(({ name, columnType }) => ({
      name,
      numeric: ['PgNumeric', 'PgInteger', 'PgBigInt53', 'PgSmallInt'].includes(columnType),
    }));
    const fields = sql.join(
      visible.map(({ name }) => sql.identifier(name)),
      sql`, `,
    );
    const company = scope.companyId ? sql` AND company_id = ${scope.companyId}` : sql``;
    const query = sql`SELECT ${fields} FROM ${table} WHERE tenant_id = ${scope.tenantId}${company}`;
    await zip.table(folder, getTableName(table), columns, cursor(tx, query));
  }

  private async fail(scope: TenantScope, id: string): Promise<void> {
    await this.database.withTenantContext(scope, async (tx) => {
      const updated = await tx
        .update(tenantExports)
        .set({ status: 'FAILED' })
        .where(and(this.own(scope, id), eq(tenantExports.status, 'QUEUED')))
        .returning({ id: tenantExports.id });
      if (updated.length > 0) await this.record(tx, scope, 'tenant_export.failed', id);
    });
  }

  private own(scope: TenantScope, id: string) {
    return and(eq(tenantExports.tenantId, scope.tenantId), eq(tenantExports.id, id));
  }

  private record(
    tx: Transaction,
    scope: TenantScope,
    action: string,
    entityId: string,
    after: Record<string, unknown> = {},
  ): Promise<void> {
    return this.audit.record(tx, {
      action,
      entityType: 'tenant_export',
      entityId,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      after,
    });
  }
}

async function* batchOf(rows: DataRow[]): AsyncGenerator<DataRow[]> {
  yield await Promise.resolve(rows);
}

/** Tabloyu belleğe almadan parça parça okur. */
async function* cursor(tx: Transaction, query: ReturnType<typeof sql>): AsyncGenerator<DataRow[]> {
  await tx.execute(sql`DECLARE export_rows NO SCROLL CURSOR FOR ${query}`);
  for (;;) {
    const { rows } = await tx.execute<DataRow>(
      sql`FETCH ${sql.raw(String(BATCH))} FROM export_rows`,
    );
    if (rows.length === 0) break;
    yield rows;
  }
  await tx.execute(sql`CLOSE export_rows`);
}
