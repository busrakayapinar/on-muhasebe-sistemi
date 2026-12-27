import { Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Account } from '@on-muhasebe/shared';
import { type AppRequest, RequirePermission } from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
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
