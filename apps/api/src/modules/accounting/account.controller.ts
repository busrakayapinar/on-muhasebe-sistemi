import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type Account,
  createSubAccountSchema,
  type CreateSubAccountInput,
} from '@on-muhasebe/shared';
import { type AppRequest, RequirePermission } from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { AccountService } from './account.service';

@ApiTags('accounts')
@Controller('companies/:companyId/accounts')
export class AccountController {
  constructor(
    private readonly accounts: AccountService,
    private readonly idempotency: IdempotencyService,
  ) {}

  /** Ağaç ancak bütün hâliyle kurulabildiği için sayfalanmaz. */
  @Get()
  @RequirePermission('company.read')
  async list(@CurrentCompany() scope: CompanyScope): Promise<{ data: Account[] }> {
    return { data: await this.accounts.list(scope) };
  }

  @Post()
  @RequirePermission('account.manage')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  create(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(createSubAccountSchema)) body: CreateSubAccountInput,
  ): Promise<Account> {
    return this.idempotency.execute(request, scope, (tx) => this.accounts.split(tx, scope, body));
  }

  @Post('load-defaults')
  @RequirePermission('account.manage')
  @HttpCode(200)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  loadDefaults(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
  ): Promise<{ data: Account[] }> {
    return this.idempotency.execute(request, scope, (tx) => this.accounts.loadDefaults(tx, scope));
  }
}
