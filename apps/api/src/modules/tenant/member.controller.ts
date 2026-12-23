import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  changeMemberStatusSchema,
  type Invitation,
  inviteOwnerSchema,
  type TenantMemberList,
} from '@on-muhasebe/shared';
import {
  type AppRequest,
  RequirePermission,
  Tenant,
  type TenantContext,
} from '../../common/access/access.decorator';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { UuidParamPipe } from '../../common/validation/uuid-param.pipe';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { InvitationService } from './invitation.service';
import { MemberService } from './member.service';

/** Tenant geneli üyelik; yalnızca TENANT_OWNER. */
@ApiTags('members')
@Controller('members')
@RequirePermission('tenant.manage')
export class MemberController {
  constructor(
    private readonly members: MemberService,
    private readonly invitations: InvitationService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  async list(@Tenant() scope: TenantContext): Promise<TenantMemberList> {
    return { data: await this.members.listTenant(scope) };
  }

  @Post('owner-invitations')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async inviteOwner(
    @Req() request: AppRequest,
    @Tenant() scope: TenantContext,
    @Body(new ZodPipe(inviteOwnerSchema)) body: { email: string },
  ): Promise<Invitation> {
    let token: string | undefined;
    const result = await this.idempotency.execute(request, scope, async (tx) => {
      const created = await this.invitations.create(tx, scope, body.email, 'TENANT_OWNER');
      token = created.token;
      return created.invitation;
    });
    if (token) this.invitations.sendMail(body.email, token);
    return result;
  }

  @Patch(':userId')
  @HttpCode(204)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  changeStatus(
    @Req() request: AppRequest,
    @Tenant() scope: TenantContext,
    @Param('userId', UuidParamPipe) userId: string,
    @Body(new ZodPipe(changeMemberStatusSchema)) body: { status: 'ACTIVE' | 'DISABLED' },
  ): Promise<void> {
    return this.idempotency.execute(request, scope, (tx) =>
      this.members.changeStatus(tx, scope, userId, body.status),
    );
  }
}
