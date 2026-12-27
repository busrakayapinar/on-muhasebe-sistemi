import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  changeCompanyRoleSchema,
  type Company,
  type CompanyMember,
  type CompanyRole,
  type CreateCompanyInput,
  createCompanySchema,
  type Invitation,
  type InviteCompanyMemberInput,
  inviteCompanyMemberSchema,
  type UpdateCompanyInput,
  updateCompanySchema,
} from '@on-muhasebe/shared';
import {
  type AppRequest,
  RequirePermission,
  Tenant,
  type TenantContext,
  TenantMember,
} from '../../common/access/access.decorator';
import { companyScope } from '../../common/access/company-scope';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { UuidParamPipe } from '../../common/validation/uuid-param.pipe';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { CompanyService } from './company.service';
import { InvitationService } from './invitation.service';
import { MemberService } from './member.service';

const IdempotencyHeader = () => ApiHeader({ name: 'Idempotency-Key', required: true });

@ApiTags('companies')
@Controller('companies')
export class CompanyController {
  constructor(
    private readonly companies: CompanyService,
    private readonly members: MemberService,
    private readonly invitations: InvitationService,
    private readonly idempotency: IdempotencyService,
  ) {}

  /** Şirket değiştirici tüm listeyi gösterir; bu yüzden sayfalanmaz. */
  @Get()
  @TenantMember()
  async list(@Tenant() scope: TenantContext): Promise<{ data: Company[] }> {
    return { data: await this.companies.list(scope) };
  }

  @Post()
  @RequirePermission('company.create')
  @IdempotencyHeader()
  create(
    @Req() request: AppRequest,
    @Tenant() scope: TenantContext,
    @Body(new ZodPipe(createCompanySchema)) body: CreateCompanyInput,
  ): Promise<Company> {
    return this.idempotency.execute(request, scope, (tx) => this.companies.create(tx, scope, body));
  }

  @Get(':companyId')
  @RequirePermission('company.read')
  get(@Tenant() scope: TenantContext): Promise<Company> {
    return this.companies.get(scope);
  }

  @Patch(':companyId')
  @RequirePermission('company.manage')
  @IdempotencyHeader()
  update(
    @Req() request: AppRequest,
    @Tenant() scope: TenantContext,
    @Body(new ZodPipe(updateCompanySchema)) body: UpdateCompanyInput,
  ): Promise<Company> {
    return this.idempotency.execute(request, scope, (tx) => this.companies.update(tx, scope, body));
  }

  @Get(':companyId/members')
  @RequirePermission('member.manage')
  async listMembers(@Tenant() scope: TenantContext): Promise<{ data: CompanyMember[] }> {
    return { data: await this.members.listCompany(companyScope(scope)) };
  }

  @Patch(':companyId/members/:userId')
  @RequirePermission('member.manage')
  @HttpCode(204)
  @IdempotencyHeader()
  changeRole(
    @Req() request: AppRequest,
    @Tenant() scope: TenantContext,
    @Param('userId', UuidParamPipe) userId: string,
    @Body(new ZodPipe(changeCompanyRoleSchema)) body: { role: CompanyRole },
  ): Promise<void> {
    return this.idempotency.execute(request, scope, (tx) =>
      this.members.changeRole(tx, companyScope(scope), userId, body.role),
    );
  }

  @Delete(':companyId/members/:userId')
  @RequirePermission('member.manage')
  @HttpCode(204)
  @IdempotencyHeader()
  removeMember(
    @Req() request: AppRequest,
    @Tenant() scope: TenantContext,
    @Param('userId', UuidParamPipe) userId: string,
  ): Promise<void> {
    return this.idempotency.execute(request, scope, (tx) =>
      this.members.removeFromCompany(tx, companyScope(scope), userId),
    );
  }

  @Get(':companyId/invitations')
  @RequirePermission('member.manage')
  async listInvitations(@Tenant() scope: TenantContext): Promise<{ data: Invitation[] }> {
    return { data: await this.invitations.list(companyScope(scope)) };
  }

  @Post(':companyId/invitations')
  @RequirePermission('member.manage')
  @IdempotencyHeader()
  async invite(
    @Req() request: AppRequest,
    @Tenant() scope: TenantContext,
    @Body(new ZodPipe(inviteCompanyMemberSchema)) body: InviteCompanyMemberInput,
  ): Promise<Invitation> {
    let token: string | undefined;
    const result = await this.idempotency.execute(request, scope, async (tx) => {
      const created = await this.invitations.create(tx, scope, body.email, body.role);
      token = created.token;
      return created.invitation;
    });
    if (token) this.invitations.sendMail(body.email, token);
    return result;
  }

  @Delete(':companyId/invitations/:invitationId')
  @RequirePermission('member.manage')
  @HttpCode(204)
  @IdempotencyHeader()
  revokeInvitation(
    @Req() request: AppRequest,
    @Tenant() scope: TenantContext,
    @Param('invitationId', UuidParamPipe) invitationId: string,
  ): Promise<void> {
    return this.idempotency.execute(request, scope, (tx) =>
      this.invitations.revoke(tx, companyScope(scope), invitationId),
    );
  }
}
