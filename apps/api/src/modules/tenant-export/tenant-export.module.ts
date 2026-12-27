import { Module } from '@nestjs/common';
import { TenantExportConsumer } from './tenant-export.consumer';
import { TenantExportController } from './tenant-export.controller';
import { TenantExportQueue } from './tenant-export.queue';
import { TenantExportService } from './tenant-export.service';

@Module({
  controllers: [TenantExportController],
  providers: [TenantExportConsumer, TenantExportQueue, TenantExportService],
})
export class TenantExportModule {}
