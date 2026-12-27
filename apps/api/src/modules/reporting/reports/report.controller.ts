import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type ContentUrl,
  type Report,
  type ReportExportInput,
  reportExportInputSchema,
  type ReportExportList,
  type ReportQuery,
  reportQuerySchema,
} from '@on-muhasebe/shared';
import { type AppRequest, RequirePermission } from '../../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../../common/access/company-scope';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { UuidParamPipe } from '../../../common/validation/uuid-param.pipe';
import { ZodPipe } from '../../../common/validation/zod.pipe';
import { ReportExportService } from './report-export.service';
import { ReportService } from './report.service';

/** Gelir-gider toplamı veren türler ayrıca `report.performance` ister; servis denetler. */
@ApiTags('reports')
@Controller('companies/:companyId')
export class ReportController {
  constructor(
    private readonly reports: ReportService,
    private readonly exports: ReportExportService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get('reports')
  @RequirePermission('report.read')
  get(
    @CurrentCompany() scope: CompanyScope,
    @Query(new ZodPipe(reportQuerySchema)) query: ReportQuery,
  ): Promise<Report> {
    return this.reports.preview(scope, query);
  }

  @Get('report-exports')
  @RequirePermission('report.export')
  list(@CurrentCompany() scope: CompanyScope): Promise<ReportExportList> {
    return this.exports.list(scope);
  }

  @Post('report-exports')
  @RequirePermission('report.export')
  @HttpCode(202)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async request(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(reportExportInputSchema)) body: ReportExportInput,
  ): Promise<{ id: string }> {
    await this.exports.assertAllowed(scope, body);
    const { id } = await this.idempotency.execute(request, scope, (tx) =>
      this.exports.register(tx, scope, body),
    );
    await this.exports.enqueue(scope, id);
    return { id };
  }

  /**
   * 5 dakikalık indirme adresi. Idempotency bilerek yoktur: her çağrı ayrı bir indirmedir ve
   * denetim izine ayrı yazılır.
   */
  @Post('report-exports/:id/download')
  @RequirePermission('report.export')
  @HttpCode(200)
  download(
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<ContentUrl> {
    return this.exports.download(scope, id);
  }
}
