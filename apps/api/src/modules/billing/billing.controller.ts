import { Body, Controller, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type BillingOverview,
  type CheckoutInput,
  checkoutSchema,
  type CheckoutTicket,
  type TestPaymentInput,
  testPaymentSchema,
} from '@on-muhasebe/shared';
import type { Request, Response } from 'express';
import {
  type AppRequest,
  Public,
  RequirePermission,
  Tenant,
  type TenantContext,
} from '../../common/access/access.decorator';
import { AnyOrigin } from '../../common/access/origin.guard';
import { AuditExempt } from '../../common/audit/audit-log.interceptor';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { UuidParamPipe } from '../../common/validation/uuid-param.pipe';
import { ZodPipe } from '../../common/validation/zod.pipe';
import type { Env } from '../../config/env';
import { BillingService } from './billing.service';
import { WebhookService } from './webhook.service';

@ApiTags('billing')
@Controller('billing')
export class BillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly webhooks: WebhookService,
    private readonly idempotency: IdempotencyService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Get()
  @RequirePermission('billing.read')
  overview(@Tenant() scope: TenantContext): Promise<BillingOverview> {
    return this.billing.overview(scope);
  }

  @Post('checkouts')
  @RequirePermission('billing.manage')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async checkout(
    @Req() request: AppRequest,
    @Tenant() scope: TenantContext,
    @Body(new ZodPipe(checkoutSchema)) body: CheckoutInput,
  ): Promise<CheckoutTicket> {
    await this.billing.assertCheckoutAllowed(scope);
    const { id } = await this.idempotency.execute(request, scope, (tx) =>
      this.billing.register(tx, scope, body),
    );
    return this.billing.start(scope, id, body);
  }

  /** Doğal olarak tekrarlanabilir: bağlanmış abonelik ikinci çağrıda değişmez. */
  @Post('checkouts/:id/complete')
  @RequirePermission('billing.manage')
  @HttpCode(204)
  complete(@Tenant() scope: TenantContext, @Param('id', UuidParamPipe) id: string): Promise<void> {
    return this.billing.complete(scope, id);
  }

  /** Yalnızca `BILLING_PROVIDER=fake` iken vardır; diğer ayarlarda 404 döner. */
  @Post('checkouts/:id/test-payment')
  @RequirePermission('billing.manage')
  @HttpCode(204)
  testPayment(
    @Tenant() scope: TenantContext,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(testPaymentSchema)) body: TestPaymentInput,
  ): Promise<void> {
    return this.billing.testPayment(scope, id, body);
  }

  @Post('cancel')
  @RequirePermission('billing.manage')
  @HttpCode(204)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  cancel(@Req() request: AppRequest, @Tenant() scope: TenantContext): Promise<void> {
    return this.idempotency.execute(request, scope, (tx) => this.billing.cancel(tx, scope));
  }

  /** Oturum yerine sağlayıcının imzasıyla doğrulanır. */
  @Post('webhooks/:provider')
  @Public()
  @AnyOrigin()
  @HttpCode(200)
  webhook(@Param('provider') provider: string, @Req() request: Request): Promise<void> {
    return this.webhooks.receive(provider, request.body, request.headers);
  }

  /** Ödeme formu tarayıcıyı buraya POST eder; hiçbir veriye güvenmeden sayfaya geri yollar. */
  @Post('callbacks/:id')
  @Public()
  @AnyOrigin()
  @AuditExempt()
  callback(@Param('id', UuidParamPipe) id: string, @Res() response: Response): void {
    const origin = this.config.get('WEB_ORIGIN', { infer: true });
    response.redirect(303, `${origin}/billing?checkout=${id}`);
  }
}
