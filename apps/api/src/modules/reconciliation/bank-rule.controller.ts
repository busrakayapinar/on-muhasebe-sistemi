import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type ApplyBankRuleInput,
  applyBankRuleSchema,
  type BankRule,
  type BankRulePreview,
  type BankRuleRun,
  type CreateBankRuleInput,
  createBankRuleSchema,
  type PreviewBankRuleInput,
  previewBankRuleSchema,
  type UndoResult,
  type UpdateBankRuleInput,
  updateBankRuleSchema,
} from '@on-muhasebe/shared';
import {
  type AppRequest,
  RequireFeature,
  RequirePermission,
} from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { AuditExempt } from '../../common/audit/audit-log.interceptor';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { UuidParamPipe } from '../../common/validation/uuid-param.pipe';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { BankRuleService } from './bank-rule.service';

const IdempotencyHeader = () => ApiHeader({ name: 'Idempotency-Key', required: true });

@ApiTags('bank-rules')
@Controller('companies/:companyId')
@RequireFeature('reconciliation')
export class BankRuleController {
  constructor(
    private readonly rules: BankRuleService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get('bank-rules')
  @RequirePermission('company.read')
  list(@CurrentCompany() scope: CompanyScope): Promise<{ data: BankRule[] }> {
    return this.rules.list(scope);
  }

  @Post('bank-rules')
  @RequirePermission('bank_rule.manage')
  @IdempotencyHeader()
  create(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(createBankRuleSchema)) body: CreateBankRuleInput,
  ): Promise<BankRule> {
    return this.idempotency.execute(request, scope, (tx) => this.rules.create(tx, scope, body));
  }

  @Patch('bank-rules/:id')
  @RequirePermission('bank_rule.manage')
  @IdempotencyHeader()
  update(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(updateBankRuleSchema)) body: UpdateBankRuleInput,
  ): Promise<BankRule> {
    return this.idempotency.execute(request, scope, (tx) => this.rules.update(tx, scope, id, body));
  }

  /** Simülasyon: hiçbir şey yazmaz, etkilenecek hareketleri döner. */
  @Post('bank-rules/preview')
  @RequirePermission('reconciliation.manage')
  @AuditExempt()
  @HttpCode(200)
  preview(
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(previewBankRuleSchema)) body: PreviewBankRuleInput,
  ): Promise<BankRulePreview> {
    return this.rules.preview(scope, body);
  }

  @Post('bank-rules/:id/apply')
  @RequirePermission('reconciliation.manage')
  @IdempotencyHeader()
  apply(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(applyBankRuleSchema)) body: ApplyBankRuleInput,
  ): Promise<BankRuleRun> {
    return this.idempotency.execute(request, scope, (tx, key) =>
      this.rules.apply(tx, scope, key, id, body),
    );
  }

  @Get('bank-rule-runs')
  @RequirePermission('company.read')
  runs(@CurrentCompany() scope: CompanyScope): Promise<{ data: BankRuleRun[] }> {
    return this.rules.runs(scope);
  }

  @Post('bank-rule-runs/:id/undo')
  @RequirePermission('reconciliation.manage')
  @HttpCode(200)
  @IdempotencyHeader()
  undo(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<UndoResult> {
    return this.idempotency.execute(request, scope, (tx) => this.rules.undo(tx, scope, id));
  }
}
