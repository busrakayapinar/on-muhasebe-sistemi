import { Controller, Get, Param, Query, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type Dashboard,
  dashboardQuerySchema,
  type Due,
  type Statement,
  type StatementExportQuery,
  statementExportQuerySchema,
  type StatementQuery,
  statementQuerySchema,
} from '@on-muhasebe/shared';
import { RequirePermission } from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { UuidParamPipe } from '../../common/validation/uuid-param.pipe';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { DashboardService } from './dashboard.service';
import { DueService } from './due.service';
import { StatementService } from './statement.service';

@ApiTags('reports')
@Controller('companies/:companyId')
export class ReportingController {
  constructor(
    private readonly statements: StatementService,
    private readonly due: DueService,
    private readonly dashboards: DashboardService,
  ) {}

  @Get('dashboard')
  @RequirePermission('report.read')
  dashboard(
    @CurrentCompany() scope: CompanyScope,
    @Query(new ZodPipe(dashboardQuerySchema)) query: { month?: string },
  ): Promise<Dashboard> {
    return this.dashboards.get(scope, query.month);
  }

  @Get('due')
  @RequirePermission('report.read')
  dueList(@CurrentCompany() scope: CompanyScope): Promise<Due> {
    return this.due.get(scope);
  }

  @Get('counterparties/:id/statement')
  @RequirePermission('report.read')
  statement(
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Query(new ZodPipe(statementQuerySchema)) query: StatementQuery,
  ): Promise<Statement> {
    return this.statements.get(scope, id, query);
  }

  @Get('counterparties/:id/statement/export')
  @RequirePermission('report.export')
  async export(
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Query(new ZodPipe(statementExportQuerySchema)) query: StatementExportQuery,
  ): Promise<StreamableFile> {
    const { body, contentType, fileName } = await this.statements.export(scope, id, query);
    return new StreamableFile(body, {
      type: contentType,
      disposition: `attachment; filename="${fileName}"`,
    });
  }
}
