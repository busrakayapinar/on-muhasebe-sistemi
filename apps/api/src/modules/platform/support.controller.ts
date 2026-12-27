import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type ApproveAccessInput,
  approveAccessSchema,
  type CreateSupportRequestInput,
  createSupportRequestSchema,
  type SupportEventList,
  type SupportRequestList,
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
import { SupportService } from './support.service';

const IdempotencyHeader = () => ApiHeader({ name: 'Idempotency-Key', required: true });

/** Hesap sahibinin tarafı: talep açma, onaylama, sonlandırma ve izleme. */
@ApiTags('support')
@Controller('support-requests')
@RequirePermission('break_glass.approve')
export class SupportController {
  constructor(
    private readonly support: SupportService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  list(@Tenant() scope: TenantContext): Promise<SupportRequestList> {
    return this.support.list(scope);
  }

  @Get(':id/events')
  events(
    @Tenant() scope: TenantContext,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<SupportEventList> {
    return this.support.events(scope, id);
  }

  @Post()
  @IdempotencyHeader()
  create(
    @Req() request: AppRequest,
    @Tenant() scope: TenantContext,
    @Body(new ZodPipe(createSupportRequestSchema)) body: CreateSupportRequestInput,
  ): Promise<{ id: string }> {
    return this.idempotency.execute(request, scope, (tx) => this.support.create(tx, scope, body));
  }

  @Post(':id/approve')
  @HttpCode(204)
  @IdempotencyHeader()
  approve(
    @Req() request: AppRequest,
    @Tenant() scope: TenantContext,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(approveAccessSchema)) body: ApproveAccessInput,
  ): Promise<void> {
    return this.idempotency.execute(request, scope, (tx) =>
      this.support.approve(tx, scope, id, body),
    );
  }

  @Post(':id/end')
  @HttpCode(204)
  @IdempotencyHeader()
  end(
    @Req() request: AppRequest,
    @Tenant() scope: TenantContext,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<void> {
    return this.idempotency.execute(request, scope, (tx) => this.support.end(tx, scope, id));
  }
}
