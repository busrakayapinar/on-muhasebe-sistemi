import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { MfaDisableInput, MfaSetup, MfaVerifyInput } from '@on-muhasebe/shared';
import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { toDataURL } from 'qrcode';
import type { AuthContext } from '../../common/access/access.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { SecretsService } from '../../common/crypto/secrets.service';
import { sha256 } from '../../common/crypto/tokens';
import { AppException, forbidden, unauthenticated } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { mfaRecoveryCodes, users } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { type RateLimit, RateLimiter } from '../../infrastructure/redis/rate-limiter.service';
import { AuthMails } from './auth.mails';
import { AuthService, type Client } from './auth.service';
import { type IssuedSession, SessionService } from './session.service';
import { base32Encode, createTotpSecret, findTotpStep, totpUri } from './totp';

const ISSUER = 'Ön Muhasebe';
const RECOVERY_CODE_COUNT = 10;

const invalidCode = () =>
  new AppException(401, 'MFA_CODE_INVALID', 'Kod hatalı, kullanılmış veya süresi dolmuş.');
const alreadyEnabled = () =>
  new AppException(409, 'MFA_ALREADY_ENABLED', 'İki adımlı doğrulama zaten açık.');

@Injectable()
export class MfaService {
  constructor(
    private readonly database: DatabaseService,
    private readonly secrets: SecretsService,
    private readonly limiter: RateLimiter,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly mails: AuthMails,
    private readonly auth: AuthService,
  ) {}

  /** Anahtar üretir ama MFA'yı açmaz; açmak için uygulamadan gelen ilk kod gerekir. */
  async setup(auth: AuthContext): Promise<MfaSetup> {
    const secret = createTotpSecret();
    const email = await this.database.withContext({ userId: auth.userId }, async (tx) => {
      const [user] = await tx
        .update(users)
        .set({ mfaSecretEnc: this.secrets.encrypt(secret, auth.userId), mfaLastStep: null })
        .where(and(eq(users.id, auth.userId), eq(users.mfaEnabled, false)))
        .returning({ email: users.email });
      if (!user) throw alreadyEnabled();
      await this.record(tx, auth, 'mfa.setup_started');
      return user.email;
    });
    return { secret, qrDataUrl: await toDataURL(totpUri(secret, email, ISSUER), { width: 224 }) };
  }

  async enable(
    auth: AuthContext,
    code: string,
  ): Promise<{ session: IssuedSession; recoveryCodes: string[] }> {
    const limit = await this.countAttempt(auth);
    const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => base32Encode(randomBytes(10)));
    const { session, email } = await this.database.withContext(
      { userId: auth.userId },
      async (tx) => {
        const user = await this.lockUser(tx, auth);
        if (user.mfaEnabled) throw alreadyEnabled();
        await this.acceptTotp(tx, auth, user.mfaSecretEnc, code);
        await tx.update(users).set({ mfaEnabled: true }).where(eq(users.id, auth.userId));
        await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, auth.userId));
        await tx
          .insert(mfaRecoveryCodes)
          .values(codes.map((value) => ({ userId: auth.userId, codeHash: sha256(value) })));
        await this.sessions.revokeOthers(tx, auth.userId, auth.sessionId);
        await this.record(tx, auth, 'mfa.enabled');
        return { session: await this.sessions.rotate(tx, auth, new Date()), email: user.email };
      },
    );
    await this.limiter.reset(limit);
    this.mails.securityNotice(email, 'Hesabınızda iki adımlı doğrulama açıldı.');
    const recoveryCodes = codes.map((value) => value.match(/.{4}/g)?.join('-') ?? value);
    return { session, recoveryCodes };
  }

  async verify(auth: AuthContext, input: MfaVerifyInput): Promise<IssuedSession> {
    const limit = await this.countAttempt(auth);
    const session = await this.database.withContext({ userId: auth.userId }, async (tx) => {
      const user = await this.lockUser(tx, auth);
      if (!user.mfaEnabled) throw invalidCode();
      if ('code' in input) {
        await this.acceptTotp(tx, auth, user.mfaSecretEnc, input.code);
      } else {
        const used = await tx
          .update(mfaRecoveryCodes)
          .set({ usedAt: new Date() })
          .where(
            and(
              eq(mfaRecoveryCodes.userId, auth.userId),
              eq(mfaRecoveryCodes.codeHash, sha256(input.recoveryCode)),
              isNull(mfaRecoveryCodes.usedAt),
            ),
          )
          .returning({ id: mfaRecoveryCodes.id });
        if (used.length === 0) throw invalidCode();
      }
      await this.record(tx, auth, 'code' in input ? 'mfa.verified' : 'mfa.recovery_code_used');
      return this.sessions.rotate(tx, auth, new Date());
    });
    await this.limiter.reset(limit);
    return session;
  }

  /** Platform paneli için ikinci doğrulama. Kurtarma kodu burada geçmez. */
  async openPlatform(auth: AuthContext, code: string): Promise<IssuedSession> {
    if (!auth.isPlatformAdmin) throw forbidden();
    const limit = await this.countAttempt(auth);
    const session = await this.database.withContext({ userId: auth.userId }, async (tx) => {
      const user = await this.lockUser(tx, auth);
      if (!user.mfaEnabled) throw invalidCode();
      await this.acceptTotp(tx, auth, user.mfaSecretEnc, code);
      await this.record(tx, auth, 'platform.session_opened');
      const now = new Date();
      return this.sessions.rotate(tx, auth, now, now);
    });
    await this.limiter.reset(limit);
    return session;
  }

  /** Telefon değiştirme yolu. MFA zorunlu rolde kullanıcı hemen yeniden kuruluma yönlenir. */
  async disable(auth: AuthContext, input: MfaDisableInput, client: Client): Promise<IssuedSession> {
    const user = await this.database.withContext({ userId: auth.userId }, (tx) =>
      this.lockUser(tx, auth),
    );
    await this.auth.checkPassword(user, user.email, input.password, client);
    const limit = await this.countAttempt(auth);
    const session = await this.database.withContext({ userId: auth.userId }, async (tx) => {
      const { mfaSecretEnc } = await this.lockUser(tx, auth);
      await this.acceptTotp(tx, auth, mfaSecretEnc, input.code);
      await tx
        .update(users)
        .set({ mfaEnabled: false, mfaSecretEnc: null, mfaLastStep: null })
        .where(eq(users.id, auth.userId));
      await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, auth.userId));
      await this.sessions.revokeOthers(tx, auth.userId, auth.sessionId);
      await this.record(tx, auth, 'mfa.disabled');
      return this.sessions.rotate(tx, auth, null);
    });
    await this.limiter.reset(limit);
    this.mails.securityNotice(user.email, 'Hesabınızda iki adımlı doğrulama kapatıldı.');
    return session;
  }

  private async countAttempt(auth: AuthContext): Promise<RateLimit> {
    const limit = { name: 'mfa', subject: auth.userId, max: 5, windowSeconds: 15 * 60 };
    await this.limiter.consume(limit);
    return limit;
  }

  private async lockUser(tx: Transaction, auth: AuthContext) {
    const [user] = await tx.select().from(users).where(eq(users.id, auth.userId)).for('update');
    if (!user) throw unauthenticated();
    return user;
  }

  /** Aynı zaman diliminin kodu ikinci kez kabul edilmez. */
  private async acceptTotp(
    tx: Transaction,
    auth: AuthContext,
    secretEnc: string | null,
    code: string,
  ): Promise<void> {
    if (!secretEnc) throw invalidCode();
    const step = findTotpStep(this.secrets.decrypt(secretEnc, auth.userId), code);
    if (step === null) throw invalidCode();
    const accepted = await tx
      .update(users)
      .set({ mfaLastStep: step })
      .where(
        and(eq(users.id, auth.userId), or(isNull(users.mfaLastStep), lt(users.mfaLastStep, step))),
      )
      .returning({ id: users.id });
    if (accepted.length === 0) throw invalidCode();
  }

  private record(tx: Transaction, auth: AuthContext, action: string): Promise<void> {
    return this.audit.record(tx, {
      action,
      entityType: 'user',
      entityId: auth.userId,
      actorUserId: auth.userId,
    });
  }
}
