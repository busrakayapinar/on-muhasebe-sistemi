import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type ChangeChequeStatusInput,
  changeChequeStatusSchema,
  type Cheque,
  type ChequeList,
  type ChequeQuery,
  chequeQuerySchema,
  type CreateChequeInput,
  createChequeSchema,
} from '@on-muhasebe/shared';
import { type AppRequest, RequirePermission } from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { UuidParamPipe } from '../../common/validation/uuid-param.pipe';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { ChequeService } from './cheque.service';

@ApiTags('cheques')
@Controller('companies/:companyId/cheques')
export class ChequeController {
  constructor(
    private readonly cheques: ChequeService,
    private readonly idempotency: IdempotencyService,
  ) {}

  /** Vadesi en yakın olan önce gelir. */
  @Get()
  @RequirePermission('company.read')
  list(
    @CurrentCompany() scope: CompanyScope,
    @Query(new ZodPipe(chequeQuerySchema)) query: ChequeQuery,
  ): Promise<ChequeList> {
    return this.cheques.list(scope, query);
  }

  @Post()
  @RequirePermission('cheque.manage')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  create(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(createChequeSchema)) body: CreateChequeInput,
  ): Promise<Cheque> {
    return this.idempotency.execute(request, scope, (tx, key) =>
      this.cheques.register(tx, scope, key, body),
    );
  }

  @Post(':id/status')
  @RequirePermission('cheque.manage')
  @HttpCode(200)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  change(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(changeChequeStatusSchema)) body: ChangeChequeStatusInput,
  ): Promise<Cheque> {
    return this.idempotency.execute(request, scope, (tx, key) =>
      this.cheques.changeStatus(tx, scope, key, id, body),
    );
  }
}
