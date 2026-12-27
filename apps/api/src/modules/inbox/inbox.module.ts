import { Module } from '@nestjs/common';
import { DocumentModule } from '../document';
import { InboxController } from './inbox.controller';
import { InboxService } from './inbox.service';

@Module({
  imports: [DocumentModule],
  controllers: [InboxController],
  providers: [InboxService],
})
export class InboxModule {}
