import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type EInvoiceSubmission,
  type SendEInvoiceInput,
  sendEInvoiceSchema,
} from '@on-muhasebe/shared';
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
import { ZodPipe } from '../../common/validation/zod.pipe';
import { EInvoiceService } from './einvoice.service';

@ApiTags('einvoice')
@Controller()
export class EInvoiceController {
  constructor(
    private readonly einvoices: EInvoiceService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get('companies/:companyId/einvoices')
  @RequirePermission('company.read')
  @RequireFeature('einvoice')
  list(@CurrentCompany() scope: CompanyScope): Promise<{ data: EInvoiceSubmission[] }> {
    return this.einvoices.list(scope);
  }

  @Post('companies/:companyId/einvoices')
  @RequirePermission('einvoice.send')
  @RequireFeature('einvoice')
  @HttpCode(202)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async send(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(sendEInvoiceSchema)) body: SendEInvoiceInput,
  ): Promise<EInvoiceSubmission> {
    const { id } = await this.idempotency.execute(request, scope, (tx) =>
      this.einvoices.register(tx, scope, body),
    );
    return this.einvoices.deliver(scope, id);
  }

  /** Oturum yerine entegratörün imzasıyla doğrulanır. */
  @Post('einvoice/webhooks/:provider')
  @Public()
  @AnyOrigin()
  @HttpCode(200)
  webhook(@Param('provider') provider: string, @Req() request: Request): Promise<void> {
    return this.einvoices.receive(provider, request.body, request.headers);
  }
}
