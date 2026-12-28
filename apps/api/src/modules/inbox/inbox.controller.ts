import { Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import type { InboxAddress, InboxOverview } from '@on-muhasebe/shared';
import type { Request } from 'express';
import {
  type AppRequest,
  Public,
  RequireFeature,
  RequirePermission,
} from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { AnyOrigin } from '../../common/access/origin.guard';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { InboxService } from './inbox.service';

@ApiTags('inbox')
@Controller()
export class InboxController {
  constructor(
    private readonly inbox: InboxService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get('companies/:companyId/inbox')
  @RequirePermission('document.read')
  @RequireFeature('inbox')
  overview(@CurrentCompany() scope: CompanyScope): Promise<InboxOverview> {
    return this.inbox.overview(scope);
  }

  @Post('companies/:companyId/inbox/address')
  @RequirePermission('inbox.manage')
  @RequireFeature('inbox')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  renew(@Req() request: AppRequest, @CurrentCompany() scope: CompanyScope): Promise<InboxAddress> {
    return this.idempotency.execute(request, scope, (tx) => this.inbox.renewAddress(tx, scope));
  }

  /** Oturum yerine posta sağlayıcısının imzasıyla doğrulanır. */
  @Post('inbox/webhook')
  @Public()
  @AnyOrigin()
  @HttpCode(200)
  webhook(@Req() request: Request): Promise<void> {
    return this.inbox.receive(request.body, request.headers);
  }
}
