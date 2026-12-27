import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  ApproveAccessInput,
  CreateSupportRequestInput,
  EnteredSupport,
  PlatformSupportList,
  SupportEventList,
  SupportRequestList,
  SupportStatus,
} from '@on-muhasebe/shared';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { AuthContext, TenantContext } from '../../common/access/access.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { AppException, forbidden, notFound } from '../../common/errors/app.exception';
import type { Env } from '../../config/env';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  auditLogs,
  breakGlassSessions,
  companies,
  roles,
  tenantMemberships,
  tenants,
  users,
} from '../../infrastructure/database/schema';
import { setContext, type Transaction } from '../../infrastructure/database/tenant-context';
import { MailService } from '../../infrastructure/mail/mail.service';
import { RateLimiter } from '../../infrastructure/redis/rate-limiter.service';
import { SessionService } from '../auth';

const LIST_LIMIT = 50;
const EVENT_LIMIT = 200;
type Row = typeof breakGlassSessions.$inferSelect;

function statusOf(row: Row, now = new Date()): SupportStatus {
  if (row.endedAt || (row.expiresAt && row.expiresAt <= now)) return 'ENDED';
  if (row.approvedAt) return 'ACTIVE';
  return row.adminUserId ? 'ACCESS_REQUESTED' : 'OPEN';
}
const view = (row: Row) => ({
  id: row.id,
  status: statusOf(row),
  reason: row.reason,
  adminReason: row.adminReason,
  createdAt: row.createdAt.toISOString(),
  approvedAt: row.approvedAt?.toISOString() ?? null,
  expiresAt: row.expiresAt?.toISOString() ?? null,
  endedAt: row.endedAt?.toISOString() ?? null,
});
const invalidState = () =>
  new AppException(
    409,
    'SUPPORT_STATE_INVALID',
    'Destek talebinin durumu değişmiş. Sayfayı yenileyip tekrar bakın.',
  );

/**
 * Break-glass (ADR-012): hesap sahibi talep açar → yönetici gerekçesiyle erişim ister → sahip onaylar.
 * Onaysız yol yoktur; aynı kurallar veritabanı tetikleyicisinde de vardır.
 */
@Injectable()
export class SupportService {
  private readonly origin: string;

  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly limiter: RateLimiter,
    private readonly mail: MailService,
    private readonly sessions: SessionService,
    config: ConfigService<Env, true>,
  ) {
    this.origin = config.get('WEB_ORIGIN', { infer: true });
  }

  list(scope: TenantContext): Promise<SupportRequestList> {
    return this.database.withTenantContext(scope, async (tx) => {
      const rows = await tx
        .select({ row: breakGlassSessions, companyName: companies.legalName })
        .from(breakGlassSessions)
        .innerJoin(companies, eq(companies.id, breakGlassSessions.companyId))
        .where(eq(breakGlassSessions.tenantId, scope.tenantId))
        .orderBy(desc(breakGlassSessions.createdAt))
        .limit(LIST_LIMIT);
      return { data: rows.map(({ row, companyName }) => ({ ...view(row), companyName })) };
    });
  }

  async create(
    tx: Transaction,
    scope: TenantContext,
    { companyId, reason }: CreateSupportRequestInput,
  ): Promise<{ id: string }> {
    await this.limiter.consume({
      name: 'support-request',
      subject: scope.tenantId,
      max: 10,
      windowSeconds: 60 * 60,
    });
    const [company] = await tx
      .select({ id: companies.id })
      .from(companies)
      .where(and(eq(companies.tenantId, scope.tenantId), eq(companies.id, companyId)));
    if (!company) throw notFound();
    const [row] = await tx
      .insert(breakGlassSessions)
      .values({ tenantId: scope.tenantId, companyId, requestedBy: scope.userId, reason })
      .returning();
    if (!row) throw new Error('Destek talebi oluşturulamadı');
    await this.record(tx, row, scope.userId, 'support.requested');
    return { id: row.id };
  }

  async approve(
    tx: Transaction,
    scope: TenantContext,
    id: string,
    { adminReason, minutes }: ApproveAccessInput,
  ): Promise<void> {
    const row = await this.lock(tx, scope, id);
    if (statusOf(row) !== 'ACCESS_REQUESTED' || row.adminReason !== adminReason) {
      throw invalidState();
    }
    // Yönetici kendi hesabının sahibi olsa da kendi erişimini onaylayamaz.
    if (row.adminUserId === scope.userId) throw forbidden();
    await tx
      .update(breakGlassSessions)
      .set({
        approvedBy: scope.userId,
        approvedAt: sql`now()`,
        expiresAt: sql`now() + make_interval(mins => ${minutes}::int)`,
      })
      .where(this.own(scope, id));
    await this.record(tx, row, scope.userId, 'support.approved', { minutes });
  }

  /** Her aşamada kapatılabilir; süren erişim bir sonraki istekte kesilir. */
  async end(tx: Transaction, scope: TenantContext, id: string): Promise<void> {
    const row = await this.lock(tx, scope, id);
    if (statusOf(row) === 'ENDED') throw invalidState();
    await tx
      .update(breakGlassSessions)
      .set({ endedAt: sql`now()` })
      .where(this.own(scope, id));
    await this.record(tx, row, scope.userId, 'support.ended');
  }

  /** Hesap sahibi, destek ekibinin açtığı her kaydı görür. */
  events(scope: TenantContext, id: string): Promise<SupportEventList> {
    return this.database.withTenantContext(scope, async (tx) => {
      const [row] = await tx
        .select({ id: breakGlassSessions.id })
        .from(breakGlassSessions)
        .where(this.own(scope, id));
      if (!row) throw notFound();
      const rows = await tx
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          path: sql<string | null>`${auditLogs.afterJson} ->> 'path'`,
          at: auditLogs.createdAt,
        })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.tenantId, scope.tenantId),
            eq(auditLogs.entityType, 'break_glass'),
            eq(auditLogs.entityId, id),
          ),
        )
        .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
        .limit(EVENT_LIMIT);
      return { data: rows.map((event) => ({ ...event, at: event.at.toISOString() })) };
    });
  }

  listForPlatform(auth: AuthContext): Promise<PlatformSupportList> {
    return this.asPlatform(auth, async (tx) => {
      const rows = await tx
        .select({ row: breakGlassSessions, tenantName: tenants.name })
        .from(breakGlassSessions)
        .innerJoin(tenants, eq(tenants.id, breakGlassSessions.tenantId))
        .orderBy(desc(breakGlassSessions.createdAt))
        .limit(LIST_LIMIT);
      return {
        data: rows.map(({ row, tenantName }) => ({
          ...view(row),
          tenantName,
          mine: row.adminUserId === auth.userId,
        })),
      };
    });
  }

  async requestAccess(auth: AuthContext, id: string, adminReason: string): Promise<void> {
    const emails = await this.asPlatform(auth, async (tx) => {
      const row = await this.find(tx, id);
      await setContext(tx, { userId: auth.userId, tenantId: row.tenantId, platform: true });
      const updated = await tx
        .update(breakGlassSessions)
        .set({ adminUserId: auth.userId, adminReason })
        .where(
          and(
            eq(breakGlassSessions.id, id),
            sql`${breakGlassSessions.adminUserId} IS NULL AND ${breakGlassSessions.endedAt} IS NULL`,
          ),
        )
        .returning({ id: breakGlassSessions.id });
      if (updated.length === 0) throw invalidState();
      await this.record(tx, row, auth.userId, 'support.access_requested');
      const owners = await tx
        .select({ email: users.email })
        .from(tenantMemberships)
        .innerJoin(users, eq(users.id, tenantMemberships.userId))
        .innerJoin(roles, eq(roles.id, tenantMemberships.roleId))
        .where(
          and(
            eq(tenantMemberships.tenantId, row.tenantId),
            eq(tenantMemberships.status, 'ACTIVE'),
            eq(roles.code, 'TENANT_OWNER'),
          ),
        )
        .orderBy(asc(users.email));
      return owners.map(({ email }) => email);
    });
    for (const to of emails) {
      this.mail.send({
        to,
        subject: 'Destek erişimi onayınızı bekliyor',
        text: `Destek ekibi, açtığınız talep için verilerinizi süreli ve salt okunur görmek istiyor. Siz onaylamadan erişim açılmaz. Gerekçeyi görmek ve karar vermek için:\n\n${this.origin}/support`,
      });
    }
  }

  /** Onaylı erişimi yöneticinin oturumuna bağlar. Yetki yine de her istekte yeniden doğrulanır. */
  async enter(auth: AuthContext, id: string): Promise<EnteredSupport> {
    const support = await this.sessions.support({ ...auth, breakGlassId: id });
    if (!support) {
      throw new AppException(
        403,
        'SUPPORT_NOT_APPROVED',
        'Bu hesabın verisi, sahibi onaylamadan açılamaz.',
      );
    }
    const { tenantId, companyId } = support;
    await this.database.withContext({ userId: auth.userId, tenantId }, async (tx) => {
      await this.sessions.bindSupport(tx, auth, id);
      await this.record(tx, { id, tenantId, companyId }, auth.userId, 'support.access_started');
    });
    return { companyId };
  }

  async leave(auth: AuthContext): Promise<void> {
    await this.database.withContext({ userId: auth.userId }, async (tx) => {
      await this.sessions.bindSupport(tx, auth, null);
      await this.audit.record(tx, {
        action: 'support.access_left',
        entityType: 'session',
        entityId: auth.sessionId,
        actorUserId: auth.userId,
      });
    });
  }

  private asPlatform<T>(auth: AuthContext, run: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.database.withContext({ userId: auth.userId, platform: true }, run);
  }

  private async find(tx: Transaction, id: string): Promise<Row> {
    const [row] = await tx.select().from(breakGlassSessions).where(eq(breakGlassSessions.id, id));
    if (!row) throw notFound();
    return row;
  }

  private async lock(tx: Transaction, scope: TenantContext, id: string): Promise<Row> {
    const [row] = await tx
      .select()
      .from(breakGlassSessions)
      .where(this.own(scope, id))
      .for('update');
    if (!row) throw notFound();
    return row;
  }

  private own(scope: TenantContext, id: string) {
    return and(eq(breakGlassSessions.tenantId, scope.tenantId), eq(breakGlassSessions.id, id));
  }

  private record(
    tx: Transaction,
    row: Pick<Row, 'id' | 'tenantId' | 'companyId'>,
    actorUserId: string,
    action: string,
    after: Record<string, unknown> = {},
  ): Promise<void> {
    return this.audit.record(tx, {
      action,
      entityType: 'break_glass',
      entityId: row.id,
      actorUserId,
      tenantId: row.tenantId,
      companyId: row.companyId,
      after,
    });
  }
}
