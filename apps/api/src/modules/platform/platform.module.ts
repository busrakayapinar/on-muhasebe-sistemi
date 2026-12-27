import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { PlatformController } from './platform.controller';
import { PlatformService } from './platform.service';
import { QueueHealthService } from './queue-health.service';
import { SupportController } from './support.controller';
import { SupportService } from './support.service';

@Module({
  imports: [AuthModule],
  controllers: [PlatformController, SupportController],
  providers: [PlatformService, QueueHealthService, SupportService],
})
export class PlatformModule {}
