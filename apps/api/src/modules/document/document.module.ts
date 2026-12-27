import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting';
import { BillingModule } from '../billing';
import { CounterpartyModule } from '../counterparty';
import { TreasuryModule } from '../treasury';
import { DocumentFileController } from './document-file.controller';
import { DocumentFileService } from './document-file.service';
import { DocumentReviewService } from './document-review.service';
import { DocumentController } from './document.controller';
import { DocumentService } from './document.service';
import { ImportController } from './import.controller';
import { ImportService } from './import.service';
import { OcrResultConsumer } from './ocr-result.consumer';
import { OcrResultService } from './ocr-result.service';
import { OcrQueue } from './ocr.queue';
import { PaymentService } from './payment.service';

@Module({
  imports: [AccountingModule, BillingModule, CounterpartyModule, TreasuryModule],
  controllers: [DocumentController, DocumentFileController, ImportController],
  providers: [
    DocumentService,
    DocumentFileService,
    DocumentReviewService,
    ImportService,
    OcrQueue,
    OcrResultConsumer,
    OcrResultService,
    PaymentService,
  ],
  exports: [DocumentFileService, DocumentService, PaymentService],
})
export class DocumentModule {}
