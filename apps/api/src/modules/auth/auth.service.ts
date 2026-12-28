import { randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  isMfaSatisfied,
  LEGAL_VERSION,
  type LoginInput,
  type Me,
  type RegisterInput,
  type ResetPasswordInput,
  TRIAL_DAYS,
  type VerifyEmailInput,
} from '@on-muhasebe/shared';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { AuthContext } from '../../common/access/access.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { createToken, sha256 } from '../../common/crypto/tokens';
import { AppException, unauthenticated } from '../../common/errors/app.exception';
import type { Env } from '../../config/env';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  legalAcceptances,
  roles,
  subscriptions,
  tenantMemberships,
  tenants,
  users,
  userTokens,
} from '../../infrastructure/database/schema';
import { setContext, type Transaction } from '../../infrastructure/database/tenant-context';
import { type RateLimit, RateLimiter } from '../../infrastructure/redis/rate-limiter.service';
import { AuthMails } from './auth.mails';
import { PasswordService } from './password.service';
import { type IssuedSession, SessionService } from './session.service';

export interface Client {
  ip: string;
  userAgent?: string | undefined;
}

type TokenPurpose = (typeof userTokens.purpose.enumValues)[number];
const TOKEN_TTL_MS: Record<TokenPurpose, number> = {
  EMAIL_VERIFICATION: 24 * 60 * 60 * 1000,
  PASSWORD_RESET: 30 * 60 * 1000,
};

const MINUTES_15 = 15 * 60;
const HOUR = 60 * 60;

const invalidCredentials = () =>
  new AppException(401, 'INVALID_CREDENTIALS', 'E-posta veya parola hatalı.');
const invalidLink = () =>
  new AppException(400, 'LINK_INVALID', 'Bağlantı geçersiz, kullanılmış veya süresi dolmuş.');

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly limiter: RateLimiter,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly mails: AuthMails,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Adres kayıtlı olsa da olmasa da yanıt aynıdır; farkı yalnızca posta kutusunun sahibi görür. */
  async register(input: RegisterInput, client: Client): Promise<void> {
    await this.limitMail(input.email, client);
    const passwordHash = await this.passwords.hash(input.password);
    const allowed = this.config.get('REGISTRATION_ALLOWLIST', { infer: true });
    if (allowed.length > 0 && !allowed.some((email) => email.toLowerCase() === input.email)) {
      // Yanıt aynıdır: listede kimlerin olduğu dışarıdan anlaşılmaz.
      await this.database.withContext({ lookupEmail: input.email }, (tx) =>
        this.audit.record(tx, { action: 'auth.register_waitlisted', entityType: 'user' }),
      );
      this.mails.registrationClosed(input.email);
      return;
    }
    const token = await this.database.withContext({ lookupEmail: input.email }, async (tx) => {
      const [existing] = await tx
        .select({ id: users.id, verifiedAt: users.emailVerifiedAt })
        .from(users)
        .where(eq(users.email, input.email));
      if (existing?.verifiedAt) {
        await this.audit.record(tx, { action: 'auth.register_existing', entityType: 'user' });
        return null;
      }
      const userId = existing
        ? await this.replaceUnverified(tx, existing.id, input, passwordHash)
        : await this.createOwner(tx, input, passwordHash);
      await this.acceptLegal(tx, userId);
      return this.issueToken(tx, userId, 'EMAIL_VERIFICATION');
    });
    if (token) this.mails.verifyEmail(input.email, token);
    else this.mails.accountExists(input.email);
  }

  /** Kabul edilen metin sürümü; aynı sürüm ikinci kez yazılmaz. Bağlamda kullanıcı olmalıdır. */
  async acceptLegal(tx: Transaction, userId: string): Promise<void> {
    await tx
      .insert(legalAcceptances)
      .values({ userId, version: LEGAL_VERSION })
      .onConflictDoNothing();
  }

  private async createOwner(tx: Transaction, input: RegisterInput, passwordHash: string) {
    const [user] = await tx
      .insert(users)
      .values({ email: input.email, fullName: input.fullName, passwordHash })
      .returning({ id: users.id });
    if (!user) throw new Error('Kullanıcı oluşturulamadı');
    const tenantId = randomUUID();
    await setContext(tx, { userId: user.id, tenantId });
    await tx.insert(tenants).values({
      id: tenantId,
      name: input.tenantName,
      slug: createSlug(input.tenantName),
      disabledFeatures: this.config.get('NEW_TENANT_DISABLED_FEATURES', { infer: true }),
    });
    await tx.insert(subscriptions).values({
      tenantId,
      planCode: 'PRO',
      status: 'TRIAL',
      periodEnd: sql`now() + make_interval(days => ${TRIAL_DAYS}::int)`,
    });
    await tx.insert(tenantMemberships).values({
      tenantId,
      userId: user.id,
      roleId: sql`(SELECT ${roles.id} FROM ${roles} WHERE ${roles.code} = 'TENANT_OWNER')`,
    });
    await this.audit.record(tx, {
      action: 'auth.registered',
      entityType: 'user',
      entityId: user.id,
      actorUserId: user.id,
      tenantId,
    });
    return user.id;
  }

  /** Doğrulanmamış hesapta son kayıt geçerlidir; eski bağlantılar iptal edilir. */
  private async replaceUnverified(
    tx: Transaction,
    userId: string,
    input: RegisterInput,
    passwordHash: string,
  ) {
    await setContext(tx, { userId });
    await tx
      .update(users)
      .set({ passwordHash, fullName: input.fullName })
      .where(eq(users.id, userId));
    const owned = await this.sessions.activeTenants(tx, userId);
    for (const tenant of owned.filter(({ isOwner }) => isOwner)) {
      await setContext(tx, { userId, tenantId: tenant.id });
      await tx.update(tenants).set({ name: input.tenantName }).where(eq(tenants.id, tenant.id));
    }
    await setContext(tx, { userId });
    await this.audit.record(tx, {
      action: 'auth.registration_repeated',
      entityType: 'user',
      entityId: userId,
      actorUserId: userId,
    });
    return userId;
  }

  /**
   * Bağlantı posta kutusunun, parola ise kaydı yapan kişinin kanıtıdır. İkisi birlikte
   * istenmezse başkasının adresiyle açılmış hesabı adresin sahibi farkında olmadan onaylayabilir.
   */
  async verifyEmail(input: VerifyEmailInput, client: Client): Promise<IssuedSession> {
    const lookupTokenHash = sha256(input.token);
    const user = await this.database.withContext({ lookupTokenHash }, (tx) =>
      this.findByToken(tx, lookupTokenHash, 'EMAIL_VERIFICATION'),
    );
    await this.checkPassword(user, user.email, input.password, client);
    return this.database.withContext({ userId: user.id }, async (tx) => {
      await this.consumeToken(tx, lookupTokenHash, 'EMAIL_VERIFICATION');
      const updated = await tx
        .update(users)
        .set({ emailVerifiedAt: new Date() })
        .where(and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash)))
        .returning({ id: users.id });
      if (updated.length === 0) throw invalidCredentials();
      await this.audit.record(tx, {
        action: 'auth.email_verified',
        entityType: 'user',
        entityId: user.id,
        actorUserId: user.id,
      });
      return this.sessions.create(tx, user.id, client.userAgent);
    });
  }

  async login(input: LoginInput, client: Client): Promise<IssuedSession> {
    const user = await this.database.withContext({ lookupEmail: input.email }, (tx) =>
      this.selectUser(tx, eq(users.email, input.email)),
    );
    await this.checkPassword(user, input.email, input.password, client);
    if (!user) throw invalidCredentials();
    if (!user.emailVerifiedAt) {
      await this.limitMail(user.email, client);
      const token = await this.database.withContext({ userId: user.id }, (tx) =>
        this.issueToken(tx, user.id, 'EMAIL_VERIFICATION'),
      );
      this.mails.verifyEmail(user.email, token);
      throw new AppException(
        403,
        'EMAIL_NOT_VERIFIED',
        'Önce e-posta adresinizi doğrulayın. Yeni bir bağlantı gönderdik.',
      );
    }
    return this.database.withContext({ userId: user.id }, async (tx) => {
      // Parola bu arada sıfırlandıysa eski parolayla oturum açılmamalı.
      const [unchanged] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash)))
        .for('update');
      if (!unchanged) throw invalidCredentials();
      await this.audit.record(tx, {
        action: 'auth.login',
        entityType: 'user',
        entityId: user.id,
        actorUserId: user.id,
      });
      return this.sessions.create(tx, user.id, client.userAgent);
    });
  }

  /** Yanlış parolayı sayar ve kaydeder. Aynı hesap + IP için 5 hatadan sonra 15 dakika kilitlenir. */
  async checkPassword(
    user: { id: string; passwordHash: string } | undefined,
    email: string,
    password: string,
    client: Client,
  ): Promise<void> {
    const pair: RateLimit = {
      name: 'login',
      subject: `${email}|${client.ip}`,
      max: 5,
      windowSeconds: MINUTES_15,
    };
    await this.limiter.consume(
      pair,
      { name: 'login-ip', subject: client.ip, max: 100, windowSeconds: MINUTES_15 },
      { name: 'login-account', subject: email, max: 50, windowSeconds: HOUR },
    );
    if (await this.passwords.verify(user?.passwordHash, password)) {
      await this.limiter.reset(pair);
      return;
    }
    await this.database.withContext({ userId: user?.id }, (tx) =>
      this.audit.record(tx, {
        action: 'auth.login_failed',
        entityType: 'user',
        entityId: user?.id,
        actorUserId: user?.id,
      }),
    );
    throw invalidCredentials();
  }

  async forgotPassword(email: string, client: Client): Promise<void> {
    await this.limitMail(email, client);
    const token = await this.database.withContext({ lookupEmail: email }, async (tx) => {
      const user = await this.selectUser(tx, eq(users.email, email));
      if (user) await setContext(tx, { userId: user.id });
      await this.audit.record(tx, {
        action: 'auth.password_reset_requested',
        entityType: 'user',
        entityId: user?.id,
        actorUserId: user?.id,
      });
      return user ? this.issueToken(tx, user.id, 'PASSWORD_RESET') : null;
    });
    if (token) this.mails.resetPassword(email, token);
  }

  /** Tüm oturumları kapatır. MFA açık kalır: sıfırlama ikinci adımı atlatmaz. */
  async resetPassword(input: ResetPasswordInput, client: Client): Promise<void> {
    await this.limiter.consume({
      name: 'reset-ip',
      subject: client.ip,
      max: 20,
      windowSeconds: HOUR,
    });
    const passwordHash = await this.passwords.hash(input.password);
    const lookupTokenHash = sha256(input.token);
    const email = await this.database.withContext({ lookupTokenHash }, async (tx) => {
      const user = await this.findByToken(tx, lookupTokenHash, 'PASSWORD_RESET');
      await this.consumeToken(tx, lookupTokenHash, 'PASSWORD_RESET');
      await tx
        .update(users)
        .set({ passwordHash, emailVerifiedAt: user.emailVerifiedAt ?? new Date() })
        .where(eq(users.id, user.id));
      await this.invalidateTokens(tx, user.id);
      await this.sessions.revokeOthers(tx, user.id);
      await this.audit.record(tx, {
        action: 'auth.password_reset',
        entityType: 'user',
        entityId: user.id,
        actorUserId: user.id,
      });
      return user.email;
    });
    await this.limiter.reset(
      { name: 'login', subject: `${email}|${client.ip}`, max: 0, windowSeconds: 0 },
      { name: 'login-account', subject: email, max: 0, windowSeconds: 0 },
    );
    this.mails.securityNotice(email, 'Hesabınızın parolası değiştirildi.');
  }

  async me(auth: AuthContext): Promise<Me> {
    const support = await this.sessions.support(auth);
    return this.database.withContext({ userId: auth.userId }, async (tx) => {
      const user = await this.selectUser(tx, eq(users.id, auth.userId));
      if (!user) throw unauthenticated();
      const complete = isMfaSatisfied(auth.mfaState);
      const available = complete ? await this.sessions.activeTenants(tx, auth.userId) : [];
      const active = available.find((tenant) => tenant.id === auth.activeTenantId);
      return {
        user: { id: user.id, email: user.email, fullName: user.fullName },
        mfa: { state: auth.mfaState, enabled: auth.mfaEnabled },
        // Destek erişimi sürerken yöneticinin kendi hesapları gösterilmez; iki veri karışmaz.
        activeTenantId: support?.tenantId ?? active?.id ?? null,
        isPlatformAdmin: complete && auth.isPlatformAdmin,
        support: support && {
          companyId: support.companyId,
          expiresAt: support.expiresAt.toISOString(),
        },
        tenants: support ? [] : available,
      };
    });
  }

  private async selectUser(tx: Transaction, where: ReturnType<typeof eq>) {
    const [user] = await tx
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        passwordHash: users.passwordHash,
        emailVerifiedAt: users.emailVerifiedAt,
      })
      .from(users)
      .where(where);
    return user;
  }

  private limitMail(email: string, client: Client): Promise<void> {
    return this.limiter.consume(
      { name: 'mail', subject: email, max: 5, windowSeconds: HOUR },
      { name: 'mail-ip', subject: client.ip, max: 30, windowSeconds: HOUR },
    );
  }

  private async issueToken(tx: Transaction, userId: string, purpose: TokenPurpose) {
    await setContext(tx, { userId });
    await this.invalidateTokens(tx, userId, purpose);
    const { token, hash } = createToken();
    await tx.insert(userTokens).values({
      userId,
      purpose,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + TOKEN_TTL_MS[purpose]),
    });
    return token;
  }

  private async invalidateTokens(tx: Transaction, userId: string, purpose?: TokenPurpose) {
    await tx
      .update(userTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(userTokens.userId, userId),
          isNull(userTokens.usedAt),
          purpose ? eq(userTokens.purpose, purpose) : undefined,
        ),
      );
  }

  private usable(tokenHash: string, purpose: TokenPurpose) {
    return and(
      eq(userTokens.tokenHash, tokenHash),
      eq(userTokens.purpose, purpose),
      isNull(userTokens.usedAt),
      gt(userTokens.expiresAt, new Date()),
    );
  }

  /** Bağlamı token'ın sahibine geçirir. */
  private async findByToken(tx: Transaction, tokenHash: string, purpose: TokenPurpose) {
    const [row] = await tx
      .select({ userId: userTokens.userId })
      .from(userTokens)
      .where(this.usable(tokenHash, purpose));
    if (!row) throw invalidLink();
    await setContext(tx, { userId: row.userId });
    const user = await this.selectUser(tx, eq(users.id, row.userId));
    if (!user) throw invalidLink();
    return user;
  }

  /** Bağlam: token'ın sahibi. Eşzamanlı iki istekten yalnızca biri başarılı olur. */
  private async consumeToken(tx: Transaction, tokenHash: string, purpose: TokenPurpose) {
    const consumed = await tx
      .update(userTokens)
      .set({ usedAt: new Date() })
      .where(this.usable(tokenHash, purpose))
      .returning({ id: userTokens.id });
    if (consumed.length === 0) throw invalidLink();
  }
}

function createSlug(name: string): string {
  const base = name
    .toLocaleLowerCase('tr')
    .replaceAll('ı', 'i')
    .normalize('NFD')
    .replace(/[^a-z0-9]+/g, (match) => (/^\p{M}+$/u.test(match) ? '' : '-'))
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${base || 'hesap'}-${randomBytes(4).toString('hex')}`;
}
