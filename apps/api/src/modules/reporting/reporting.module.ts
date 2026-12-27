import { Module } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import { DueService } from './due.service';
import { ReportingController } from './reporting.controller';
import { StatementService } from './statement.service';

/** Yalnızca okur; hiçbir finansal kaydı değiştirmez. */
@Module({
  controllers: [ReportingController],
  providers: [DashboardService, DueService, StatementService],
})
export class ReportingModule {}
