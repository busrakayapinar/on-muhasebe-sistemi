import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  AcceptInvitationInput,
  CompanyRole,
  Invitation,
  InvitationPreview,
  TenantRole,
} from '@on-muhasebe/shared';
import { and, countDistinct, desc, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import type { TenantContext } from '../../common/access/access.decorator';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { createToken, sha256 } from '../../common/crypto/tokens';
import { AppException, forbidden, notFound } from '../../common/errors/app.exception';
import type { Env } from '../../config/env';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  companies,
  companyPermissions,
  invitations,
  roles,
  tenantMemberships,
  tenants,
  users,
} from '../../infrastructure/database/schema';
import { setContext, type Transaction } from '../../infrastructure/database/tenant-context';
import { MailService } from '../../infrastructure/mail/mail.service';
import { RateLimiter } from '../../infrastructure/redis/rate-limiter.service';
import { AuthService, type Client, PasswordService } from '../auth';
import { QuotaService } from '../billing';
import { canAssign } from './member.service';

const TTL_MS = 7 * 24 * 60 * 60 * 1000;
type InvitationRow = typeof invitations.$inferSelect;

const invalidLink = () =>
  new AppException(400, 'LINK_INVALID', 'Bağlantı geçersiz, kullanılmış veya süresi dolmuş.');
const memberDisabled = () =>
  new AppException(
    409,
    'MEMBER_DISABLED',
    'Bu kullanıcının üyeliği hesap sahibi tarafından kapatılmış.',
  );

const isPending = () =>
  and(
    isNull(invitations.acceptedAt),
    isNull(invitations.revokedAt),
    gt(invitations.expiresAt, new Date()),
  );

@Injectable()
export class InvitationService {
  private readonly origin: string;

  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly limiter: RateLimiter,
    private readonly auth: AuthService,
    private readonly passwords: PasswordService,
    private readonly quota: QuotaService,
    config: ConfigService<Env, true>,
  ) {
    this.origin = config.get('WEB_ORIGIN', { infer: true });
  }

  /** Token yalnızca e-postayla gider; daveti oluşturan kişiye ve tekrar kaydına verilmez. */
  async create(
    tx: Transaction,
    scope: TenantContext,
    email: string,
    role: TenantRole,
  ): Promise<{ invitation: Invitation; token: string }> {
    const allowed =
      role === 'TENANT_OWNER'
        ? scope.role === 'TENANT_OWNER' && !scope.companyId
        : Boolean(scope.companyId) && canAssign(scope, role);
    if (!allowed) throw forbidden();
    await this.limiter.consume({
      name: 'invitation',
      subject: scope.userId,
      max: 30,
      windowSeconds: 60 * 60,
    });
    const isMember = await this.assertInvitable(tx, scope, email, role);
    if (!isMember) await this.reserveSeat(tx, scope, email);

    // Aynı adrese yeni davet, bekleyen eskisinin yerine geçer.
    await tx
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(
        and(
          this.inScope(scope),
          eq(invitations.email, email),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
        ),
      );
    const { token, hash } = createToken();
    const [row] = await tx
      .insert(invitations)
      .values({
        tenantId: scope.tenantId,
        companyId: scope.companyId,
        email,
        roleCode: role,
        tokenHash: hash,
        invitedBy: scope.userId,
        expiresAt: new Date(Date.now() + TTL_MS),
      })
      .returning();
    if (!row) throw new Error('Davet oluşturulamadı');
    await this.audit.record(tx, {
      action: 'invitation.created',
      entityType: 'invitation',
      entityId: row.id,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      after: { email, role },
    });
    return { invitation: toInvitation(row), token };
  }

  /** Transaction tamamlandıktan sonra çağrılır; geri alınan davetin e-postası gitmez. */
  sendMail(email: string, token: string): void {
    this.mail.send({
      to: email,
      subject: 'Ön Muhasebe daveti',
      text: `Bir hesaba katılmaya davet edildiniz. Ayrıntıları görmek ve daveti kabul etmek için 7 gün içinde bu bağlantıyı kullanın:\n\n${this.origin}/invite#${token}\n\nBu daveti beklemiyorsanız dikkate almayın.`,
    });
  }

  async list(scope: TenantContext): Promise<Invitation[]> {
    const rows = await this.database.withTenantContext(scope, (tx) =>
      tx
        .select()
        .from(invitations)
        .where(and(this.inScope(scope), isPending()))
        .orderBy(desc(invitations.createdAt)),
    );
    return rows.map(toInvitation);
  }

  async revoke(tx: Transaction, scope: CompanyScope, invitationId: string): Promise<void> {
    const [row] = await tx
      .select()
      .from(invitations)
      .where(and(this.inScope(scope), eq(invitations.id, invitationId), isPending()));
    if (!row) throw notFound();
    if (!canAssign(scope, row.roleCode as CompanyRole)) throw forbidden();
    await tx
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(and(this.inScope(scope), eq(invitations.id, invitationId)));
    await this.audit.record(tx, {
      action: 'invitation.revoked',
      entityType: 'invitation',
      entityId: invitationId,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
    });
  }

  preview(token: string): Promise<InvitationPreview> {
    return this.database.withContext({ lookupTokenHash: sha256(token) }, async (tx) => {
      const { row, user } = await this.open(tx, sha256(token));
      const [tenant] = await tx
        .select({ name: tenants.name })
        .from(tenants)
        .where(eq(tenants.id, row.tenantId));
      const [company] = row.companyId
        ? await tx
            .select({ name: companies.legalName })
            .from(companies)
            .where(and(eq(companies.tenantId, row.tenantId), eq(companies.id, row.companyId)))
        : [];
      return {
        tenantName: tenant?.name ?? '',
        companyName: company?.name ?? null,
        email: row.email,
        role: row.roleCode as TenantRole,
        accountExists: Boolean(user?.emailVerifiedAt),
      };
    });
  }

  /**
   * Davet bağlantısı posta kutusunun kanıtıdır, bu yüzden yeni hesap doğrulanmış açılır.
   * Var olan hesapta ayrıca o hesabın parolası istenir.
   */
  async accept(input: AcceptInvitationInput, client: Client): Promise<void> {
    const lookupTokenHash = sha256(input.token);
    const { user } = await this.database.withContext({ lookupTokenHash }, (tx) =>
      this.open(tx, lookupTokenHash),
    );
    const verified = user?.emailVerifiedAt ? user : null;
    if (verified) await this.auth.checkPassword(verified, verified.email, input.password, client);
    const { fullName } = input;
    if (!verified && !fullName) {
      throw new AppException(400, 'VALIDATION_FAILED', 'Adınızı yazın.', [
        { field: 'fullName', issue: 'REQUIRED' },
      ]);
    }
    if (!verified && !input.legalVersion) {
      throw new AppException(400, 'VALIDATION_FAILED', 'Kullanım koşullarını kabul edin.', [
        { field: 'legalVersion', issue: 'REQUIRED' },
      ]);
    }
    const passwordHash = verified ? null : await this.passwords.hash(input.password);

    await this.database.withContext({ lookupTokenHash }, async (tx) => {
      const { row, user: current } = await this.open(tx, lookupTokenHash);
      // Parola kontrolünden sonra hesap değiştiyse kullanıcı işlemi yinelemeli.
      if (Boolean(current?.emailVerifiedAt) !== Boolean(verified)) throw invalidLink();
      const accepted = await tx
        .update(invitations)
        .set({ acceptedAt: new Date() })
        .where(and(eq(invitations.id, row.id), isPending()))
        .returning({ id: invitations.id });
      if (accepted.length === 0) throw invalidLink();

      let userId = current?.id;
      if (!userId) {
        const [created] = await tx
          .insert(users)
          .values({
            email: row.email,
            fullName: fullName ?? '',
            passwordHash: passwordHash ?? '',
            emailVerifiedAt: new Date(),
          })
          .returning({ id: users.id });
        if (!created) throw new Error('Kullanıcı oluşturulamadı');
        userId = created.id;
      }
      await setContext(tx, {
        userId,
        tenantId: row.tenantId,
        companyId: row.companyId ?? undefined,
      });
      if (current && passwordHash) {
        await tx
          .update(users)
          .set({ passwordHash, fullName, emailVerifiedAt: new Date() })
          .where(eq(users.id, userId));
      }
      if (!verified) await this.auth.acceptLegal(tx, userId);
      await this.grant(tx, row, userId);
      await this.audit.record(tx, {
        action: 'invitation.accepted',
        entityType: 'invitation',
        entityId: row.id,
        actorUserId: userId,
        tenantId: row.tenantId,
        companyId: row.companyId ?? undefined,
        after: { role: row.roleCode },
      });
    });
  }

  private async grant(tx: Transaction, row: InvitationRow, userId: string): Promise<void> {
    const { tenantId, companyId, roleCode } = row;
    const member = and(
      eq(tenantMemberships.tenantId, tenantId),
      eq(tenantMemberships.userId, userId),
    );
    const [existing] = await tx
      .select({ id: tenantMemberships.id })
      .from(tenantMemberships)
      .where(member);
    if (!existing) await this.quota.reserve(tx, tenantId, { user: 1 });
    const ownerRole = sql`(SELECT ${roles.id} FROM ${roles} WHERE ${roles.code} = 'TENANT_OWNER')`;
    await tx
      .insert(tenantMemberships)
      .values({ tenantId, userId, ...(companyId ? {} : { roleId: ownerRole }) })
      .onConflictDoNothing();
    const [membership] = await tx.select().from(tenantMemberships).where(member).for('update');
    if (membership?.status !== 'ACTIVE') throw memberDisabled();
    if (companyId) {
      // Var olan rol davetle değiştirilemez; bunun yolu rol değiştirme ucudur.
      await tx
        .insert(companyPermissions)
        .values({ tenantId, companyId, userId, permissionSet: roleCode })
        .onConflictDoNothing();
    } else {
      await tx.update(tenantMemberships).set({ roleId: ownerRole }).where(member);
    }
  }

  /** Daveti bulur, bağlamı onun kapsamına ve davet edilen adrese geçirir. */
  private async open(tx: Transaction, tokenHash: string) {
    const [row] = await tx
      .select()
      .from(invitations)
      .where(and(eq(invitations.tokenHash, tokenHash), isPending()));
    if (!row) throw invalidLink();
    await setContext(tx, {
      tenantId: row.tenantId,
      companyId: row.companyId ?? undefined,
      lookupEmail: row.email,
    });
    const [user] = await tx.select().from(users).where(eq(users.email, row.email));
    return { row, user };
  }

  /** Bekleyen davetler de yer tutar; aksi hâlde davetli, kabul ederken sınıra takılırdı. */
  private async reserveSeat(tx: Transaction, scope: TenantContext, email: string): Promise<void> {
    const { tenantId, userId } = scope;
    // Diğer şirketlerin davetleri şirket bağlamında görünmez.
    await setContext(tx, { userId, tenantId });
    await this.quota.lock(tx, tenantId);
    const [pending] = await tx
      .select({ total: countDistinct(invitations.email) })
      .from(invitations)
      .leftJoin(users, eq(users.email, invitations.email))
      .leftJoin(
        tenantMemberships,
        and(eq(tenantMemberships.tenantId, tenantId), eq(tenantMemberships.userId, users.id)),
      )
      .where(
        and(
          eq(invitations.tenantId, tenantId),
          ne(invitations.email, email),
          isPending(),
          isNull(tenantMemberships.id),
        ),
      );
    await this.quota.reserve(tx, tenantId, { user: 1 + (pending?.total ?? 0) });
    await setContext(tx, scope);
  }

  /** Kişi hesabın zaten üyesiyse `true`. */
  private async assertInvitable(
    tx: Transaction,
    scope: TenantContext,
    email: string,
    role: TenantRole,
  ): Promise<boolean> {
    const [member] = await tx
      .select({
        status: tenantMemberships.status,
        tenantRole: roles.code,
        companyRole: companyPermissions.permissionSet,
      })
      .from(tenantMemberships)
      .innerJoin(users, eq(users.id, tenantMemberships.userId))
      .leftJoin(roles, eq(roles.id, tenantMemberships.roleId))
      .leftJoin(
        companyPermissions,
        and(
          eq(companyPermissions.tenantId, tenantMemberships.tenantId),
          eq(companyPermissions.userId, tenantMemberships.userId),
          scope.companyId ? eq(companyPermissions.companyId, scope.companyId) : sql`false`,
        ),
      )
      .where(and(eq(tenantMemberships.tenantId, scope.tenantId), eq(users.email, email)));
    if (!member) return false;
    if (member.status !== 'ACTIVE') throw memberDisabled();
    if (member.tenantRole === 'TENANT_OWNER' || (role !== 'TENANT_OWNER' && member.companyRole)) {
      throw new AppException(409, 'ALREADY_MEMBER', 'Bu kişi zaten üye.');
    }
    return true;
  }

  private inScope(scope: TenantContext) {
    return and(
      eq(invitations.tenantId, scope.tenantId),
      scope.companyId ? eq(invitations.companyId, scope.companyId) : isNull(invitations.companyId),
    );
  }
}

function toInvitation(row: InvitationRow): Invitation {
  return {
    id: row.id,
    email: row.email,
    role: row.roleCode as TenantRole,
    expiresAt: row.expiresAt.toISOString(),
  };
}
