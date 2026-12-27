import { Module } from '@nestjs/common';
import { TenantModule } from '../tenant';
import { AnswerService } from './answers/answer.service';
import { SourceReader } from './answers/source.reader';
import { DashboardService } from './dashboard.service';
import { DueService } from './due.service';
import { ReportingController } from './reporting.controller';
import { ReportExportConsumer } from './reports/report-export.consumer';
import { ReportExportQueue } from './reports/report-export.queue';
import { ReportExportService } from './reports/report-export.service';
import { ReportController } from './reports/report.controller';
import { ReportService } from './reports/report.service';
import { StatementService } from './statement.service';

/** Finansal kayıtları yalnızca okur; kendi yazdığı tek tablo `report_snapshots`. */
@Module({
  imports: [TenantModule],
  controllers: [ReportingController, ReportController],
  providers: [
    AnswerService,
    DashboardService,
    DueService,
    ReportExportConsumer,
    ReportExportQueue,
    ReportExportService,
    ReportService,
    SourceReader,
    StatementService,
  ],
  exports: [AnswerService],
})
export class ReportingModule {}
