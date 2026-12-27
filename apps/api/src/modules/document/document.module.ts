import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting';
import { CounterpartyModule } from '../counterparty';
import { TreasuryModule } from '../treasury';
import { DocumentController } from './document.controller';
import { DocumentService } from './document.service';
import { ImportController } from './import.controller';
import { ImportService } from './import.service';
import { PaymentService } from './payment.service';

@Module({
  imports: [AccountingModule, CounterpartyModule, TreasuryModule],
  controllers: [DocumentController, ImportController],
  providers: [DocumentService, ImportService, PaymentService],
})
export class DocumentModule {}
