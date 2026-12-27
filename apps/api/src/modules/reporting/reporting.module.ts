import { Module } from '@nestjs/common';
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
  controllers: [ReportingController, ReportController],
  providers: [
    DashboardService,
    DueService,
    ReportExportConsumer,
    ReportExportQueue,
    ReportExportService,
    ReportService,
    StatementService,
  ],
})
export class ReportingModule {}
