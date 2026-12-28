import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type BankLine,
  type BankLineList,
  type BankLineQuery,
  bankLineQuerySchema,
  type BankStatement,
  type IgnoreBankLineInput,
  ignoreBankLineSchema,
  type MatchBankLineInput,
  matchBankLineSchema,
  MAX_IMPORT_BYTES,
  type ParsedStatement,
  type StatementRequest,
  statementRequestSchema,
  type StatementResult,
  type UnmatchBankLineInput,
  unmatchBankLineSchema,
} from '@on-muhasebe/shared';
import {
  type AppRequest,
  RequireFeature,
  RequirePermission,
} from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { AuditExempt } from '../../common/audit/audit-log.interceptor';
import { AppException } from '../../common/errors/app.exception';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { UuidParamPipe } from '../../common/validation/uuid-param.pipe';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { ReconciliationService } from './reconciliation.service';
import { parseStatementFile } from './statement.file';
import { StatementService } from './statement.service';

const IdempotencyHeader = () => ApiHeader({ name: 'Idempotency-Key', required: true });

@ApiTags('reconciliation')
@Controller('companies/:companyId')
@RequireFeature('reconciliation')
export class ReconciliationController {
  constructor(
    private readonly statements: StatementService,
    private readonly reconciliation: ReconciliationService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get('bank-statements')
  @RequirePermission('company.read')
  listStatements(@CurrentCompany() scope: CompanyScope): Promise<{ data: BankStatement[] }> {
    return this.statements.list(scope);
  }

  /** Yalnızca okur; dosya saklanmaz. */
  @Post('bank-statements/parse')
  @RequirePermission('reconciliation.manage')
  @AuditExempt()
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_IMPORT_BYTES, files: 1, fields: 0 } }),
  )
  async parse(@UploadedFile() file: { buffer: Buffer } | undefined): Promise<ParsedStatement> {
    if (!file) {
      throw new AppException(400, 'VALIDATION_FAILED', 'Bir dosya seçin.', [
        { field: 'file', issue: 'REQUIRED' },
      ]);
    }
    return parseStatementFile(file.buffer);
  }

  /** Yalnızca okur; hataları ve zaten kayıtlı hareket sayısını döner. */
  @Post('bank-statements/preview')
  @RequirePermission('reconciliation.manage')
  @AuditExempt()
  @HttpCode(200)
  preview(
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(statementRequestSchema)) body: StatementRequest,
  ): Promise<StatementResult> {
    return this.statements.preview(scope, body);
  }

  @Post('bank-statements/commit')
  @RequirePermission('reconciliation.manage')
  @IdempotencyHeader()
  commit(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(statementRequestSchema)) body: StatementRequest,
  ): Promise<StatementResult> {
    return this.idempotency.execute(request, scope, (tx) =>
      this.statements.commit(tx, scope, body),
    );
  }

  @Delete('bank-statements/:id')
  @RequirePermission('reconciliation.manage')
  @HttpCode(204)
  @IdempotencyHeader()
  remove(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<void> {
    return this.idempotency.execute(request, scope, (tx) => this.statements.remove(tx, scope, id));
  }

  /** Açık hareketler önerileriyle birlikte döner. */
  @Get('bank-lines')
  @RequirePermission('company.read')
  list(
    @CurrentCompany() scope: CompanyScope,
    @Query(new ZodPipe(bankLineQuerySchema)) query: BankLineQuery,
  ): Promise<BankLineList> {
    return this.reconciliation.list(scope, query);
  }

  @Post('bank-lines/:id/match')
  @RequirePermission('reconciliation.manage')
  @HttpCode(200)
  @IdempotencyHeader()
  match(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(matchBankLineSchema)) body: MatchBankLineInput,
  ): Promise<BankLine> {
    return this.idempotency.execute(request, scope, (tx, key) =>
      this.reconciliation.match(tx, scope, key, id, body),
    );
  }

  @Post('bank-lines/:id/unmatch')
  @RequirePermission('reconciliation.manage')
  @HttpCode(200)
  @IdempotencyHeader()
  unmatch(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(unmatchBankLineSchema)) body: UnmatchBankLineInput,
  ): Promise<BankLine> {
    return this.idempotency.execute(request, scope, (tx, key) =>
      this.reconciliation.unmatch(tx, scope, key, id, body),
    );
  }

  @Post('bank-lines/:id/ignore')
  @RequirePermission('reconciliation.manage')
  @HttpCode(200)
  @IdempotencyHeader()
  ignore(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(ignoreBankLineSchema)) body: IgnoreBankLineInput,
  ): Promise<BankLine> {
    return this.idempotency.execute(request, scope, (tx) =>
      this.reconciliation.ignore(tx, scope, id, body),
    );
  }
}
