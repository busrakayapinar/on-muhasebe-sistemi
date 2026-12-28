import { Injectable } from '@nestjs/common';
import { isMfaSatisfied, type MfaState, PLATFORM_IDLE_MINUTES } from '@on-muhasebe/shared';
import { and, desc, eq, gt, isNotNull, isNull, ne } from 'drizzle-orm';
import type { CookieOptions, Response } from 'express';
import type { AuthContext } from '../../common/access/access.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { createToken, sha256 } from '../../common/crypto/tokens';
import {
  AppException,
  forbidden,
  notFound,
  unauthenticated,
} from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  breakGlassSessions,
  roles,
  sessions,
  tenantMemberships,
  tenants,
  users,
} from '../../infrastructure/database/schema';
import { setContext, type Transaction } from '../../infrastructure/database/tenant-context';

export const SESSION_COOKIE = 'om_session';
const FULL_TTL_MS = 12 * 60 * 60 * 1000;
/** MFA adımı bitmemiş oturum kısa ömürlüdür. */
const PARTIAL_TTL_MS = 15 * 60 * 1000;

const COOKIE: CookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' };

export interface IssuedSession {
  token: string;
  expiresAt: Date;
  mfaState: MfaState;
}

const isLive = () => and(isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date()));

@Injectable()
export class SessionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  writeCookie(response: Response, session: IssuedSession): void {
    response.cookie(SESSION_COOKIE, session.token, { ...COOKIE, expires: session.expiresAt });
  }

  clearCookie(response: Response): void {
    response.clearCookie(SESSION_COOKIE, COOKIE);
  }

  /** Her istekte veritabanından okunur; kapatılan oturum anında geçersizdir. */
  async authenticate(token: unknown): Promise<AuthContext> {
    if (typeof token !== 'string' || token.length !== 43) throw unauthenticated();
    const lookupTokenHash = sha256(token);
    return this.database.withContext({ lookupTokenHash }, async (tx) => {
      const [session] = await tx
        .select()
        .from(sessions)
        .where(and(eq(sessions.tokenHash, lookupTokenHash), isLive()));
      if (!session) throw unauthenticated();
      await setContext(tx, { userId: session.userId });
      const { state, enabled, isPlatformAdmin } = await this.mfaState(
        tx,
        session.userId,
        session.mfaVerifiedAt,
      );
      return {
        sessionId: session.id,
        userId: session.userId,
        activeTenantId: session.activeTenantId,
        mfaState: state,
        mfaEnabled: enabled,
        isPlatformAdmin,
        platformSeenAt: session.platformSeenAt,
        breakGlassId: session.breakGlassId,
      };
    });
  }

  /** Tenant sahibi veya platform yöneticisi MFA kurmadan devam edemez. Bağlam: yalnızca kullanıcı. */
  private async mfaState(tx: Transaction, userId: string, verifiedAt: Date | null) {
    const [user] = await tx
      .select({ enabled: users.mfaEnabled, isPlatformAdmin: users.isPlatformAdmin })
      .from(users)
      .where(eq(users.id, userId));
    if (!user) throw unauthenticated();
    const { isPlatformAdmin } = user;
    if (user.enabled) {
      const state: MfaState = verifiedAt ? 'VERIFIED' : 'VERIFY_REQUIRED';
      return { enabled: true, isPlatformAdmin, state };
    }
    const owned = await tx
      .select({ id: tenantMemberships.id })
      .from(tenantMemberships)
      .innerJoin(roles, eq(roles.id, tenantMemberships.roleId))
      .where(
        and(
          eq(tenantMemberships.userId, userId),
          eq(tenantMemberships.status, 'ACTIVE'),
          eq(roles.code, 'TENANT_OWNER'),
        ),
      )
      .limit(1);
    const required = isPlatformAdmin || owned.length > 0;
    const state: MfaState = required ? 'SETUP_REQUIRED' : 'NOT_REQUIRED';
    return { enabled: false, isPlatformAdmin, state };
  }

  /** Bağlam: yalnızca kullanıcı. */
  async create(tx: Transaction, userId: string, userAgent?: string): Promise<IssuedSession> {
    const { state } = await this.mfaState(tx, userId, null);
    const memberships = await this.activeTenants(tx, userId);
    const { token, hash } = createToken();
    const expiresAt = this.expiry(state);
    await tx.insert(sessions).values({
      userId,
      tokenHash: hash,
      expiresAt,
      userAgent: userAgent?.slice(0, 200),
      activeTenantId: memberships.length === 1 ? memberships[0]?.id : undefined,
    });
    return { token, expiresAt, mfaState: state };
  }

  /** Yetki seviyesi değişince token yenilenir (oturum sabitleme saldırısına karşı). */
  async rotate(
    tx: Transaction,
    auth: AuthContext,
    mfaVerifiedAt: Date | null,
    platformSeenAt: Date | null = null,
  ): Promise<IssuedSession> {
    const { state } = await this.mfaState(tx, auth.userId, mfaVerifiedAt);
    const { token, hash } = createToken();
    const expiresAt = this.expiry(state);
    const updated = await tx
      .update(sessions)
      .set({ tokenHash: hash, mfaVerifiedAt, platformSeenAt, expiresAt })
      .where(and(eq(sessions.id, auth.sessionId), isLive()))
      .returning({ id: sessions.id });
    if (updated.length === 0) throw unauthenticated();
    return { token, expiresAt, mfaState: state };
  }

  private expiry(state: MfaState): Date {
    return new Date(Date.now() + (isMfaSatisfied(state) ? FULL_TTL_MS : PARTIAL_TTL_MS));
  }

  /** Kullanıcının aktif üyesi olduğu, askıya alınmamış tenant'lar. Bağlam: yalnızca kullanıcı. */
  async activeTenants(tx: Transaction, userId: string) {
    const rows = await tx
      .select({
        id: tenants.id,
        name: tenants.name,
        disabledFeatures: tenants.disabledFeatures,
        role: roles.code,
      })
      .from(tenantMemberships)
      .innerJoin(tenants, eq(tenants.id, tenantMemberships.tenantId))
      .leftJoin(roles, eq(roles.id, tenantMemberships.roleId))
      .where(
        and(
          eq(tenantMemberships.userId, userId),
          eq(tenantMemberships.status, 'ACTIVE'),
          eq(tenants.status, 'ACTIVE'),
        ),
      )
      .orderBy(tenants.name);
    return rows.map(({ role, ...tenant }) => ({ ...tenant, isOwner: role === 'TENANT_OWNER' }));
  }

  async selectTenant(auth: AuthContext, tenantId: string): Promise<void> {
    await this.database.withContext({ userId: auth.userId }, async (tx) => {
      const allowed = await this.activeTenants(tx, auth.userId);
      if (!allowed.some((tenant) => tenant.id === tenantId)) throw notFound();
      await tx
        .update(sessions)
        .set({ activeTenantId: tenantId, breakGlassId: null })
        .where(eq(sessions.id, auth.sessionId));
      await this.audit.record(tx, {
        action: 'auth.tenant_selected',
        entityType: 'session',
        entityId: auth.sessionId,
        actorUserId: auth.userId,
        after: { tenantId },
      });
    });
  }

  async list(auth: AuthContext) {
    const rows = await this.database.withContext({ userId: auth.userId }, (tx) =>
      tx
        .select()
        .from(sessions)
        .where(and(eq(sessions.userId, auth.userId), isLive()))
        .orderBy(desc(sessions.createdAt))
        .limit(100),
    );
    return rows.map((row) => ({
      id: row.id,
      userAgent: row.userAgent,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      current: row.id === auth.sessionId,
    }));
  }

  async revoke(auth: AuthContext, sessionId: string): Promise<void> {
    await this.database.withContext({ userId: auth.userId }, async (tx) => {
      const revoked = await tx
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.id, sessionId), eq(sessions.userId, auth.userId), isLive()))
        .returning({ id: sessions.id });
      if (revoked.length === 0) throw notFound();
      await this.audit.record(tx, {
        action: sessionId === auth.sessionId ? 'auth.logout' : 'auth.session_revoked',
        entityType: 'session',
        entityId: sessionId,
        actorUserId: auth.userId,
      });
    });
  }

  async revokeOthers(tx: Transaction, userId: string, keepSessionId?: string): Promise<void> {
    await tx
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(sessions.userId, userId),
          isNull(sessions.revokedAt),
          keepSessionId ? ne(sessions.id, keepSessionId) : undefined,
        ),
      );
  }

  /** Panel oturumu: yönetici, ayrıca doğrulanmış ve boşta kalmamış. Her istek süreyi yeniler. */
  async assertPlatform(auth: AuthContext): Promise<void> {
    if (!auth.isPlatformAdmin) throw forbidden();
    if (!this.platformOpen(auth)) {
      throw new AppException(
        401,
        'PLATFORM_LOCKED',
        'Yönetim paneli kilitli. Doğrulama kodunu girin.',
      );
    }
    await this.touchPlatform(auth);
  }

  /**
   * Oturuma bağlı destek erişimi hâlâ geçerliyse kapsamını döner. Onay, süre, sahiplik ve panel
   * oturumu her istekte veritabanından okunur; biri düşünce erişim o anda biter.
   */
  async support(auth: AuthContext) {
    const { breakGlassId } = auth;
    if (!breakGlassId || !auth.isPlatformAdmin || !this.platformOpen(auth)) return null;
    const [row] = await this.database.withContext({ userId: auth.userId, platform: true }, (tx) =>
      tx
        .select({
          id: breakGlassSessions.id,
          tenantId: breakGlassSessions.tenantId,
          companyId: breakGlassSessions.companyId,
          expiresAt: breakGlassSessions.expiresAt,
        })
        .from(breakGlassSessions)
        .innerJoin(tenants, eq(tenants.id, breakGlassSessions.tenantId))
        .where(
          and(
            eq(breakGlassSessions.id, breakGlassId),
            eq(breakGlassSessions.adminUserId, auth.userId),
            isNotNull(breakGlassSessions.approvedBy),
            isNull(breakGlassSessions.endedAt),
            // Askıdaki hesabın sahibi erişimi sonlandıramaz; destek de sürmez.
            eq(tenants.status, 'ACTIVE'),
            gt(breakGlassSessions.expiresAt, new Date()),
          ),
        ),
    );
    return row?.expiresAt ? { ...row, expiresAt: row.expiresAt } : null;
  }

  async bindSupport(tx: Transaction, auth: AuthContext, breakGlassId: string | null) {
    await tx.update(sessions).set({ breakGlassId }).where(eq(sessions.id, auth.sessionId));
  }

  async touchPlatform(auth: AuthContext): Promise<void> {
    await this.database.withContext({ userId: auth.userId }, (tx) =>
      tx
        .update(sessions)
        .set({ platformSeenAt: new Date() })
        .where(and(eq(sessions.id, auth.sessionId), isNotNull(sessions.platformSeenAt))),
    );
  }

  private platformOpen({ mfaState, platformSeenAt }: AuthContext): boolean {
    if (mfaState !== 'VERIFIED' || !platformSeenAt) return false;
    return Date.now() - platformSeenAt.getTime() < PLATFORM_IDLE_MINUTES * 60 * 1000;
  }

  assertMfa(auth: AuthContext): void {
    if (isMfaSatisfied(auth.mfaState)) return;
    throw new AppException(401, 'MFA_REQUIRED', 'İki adımlı doğrulamayı tamamlayın.', [
      { field: 'mfa', issue: auth.mfaState },
    ]);
  }
}
