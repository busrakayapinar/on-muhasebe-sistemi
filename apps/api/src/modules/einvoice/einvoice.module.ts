import { Module } from '@nestjs/common';
import { DocumentModule } from '../document';
import { EInvoiceController } from './einvoice.controller';
import { EInvoiceProviders } from './einvoice.providers';
import { EInvoiceService } from './einvoice.service';

@Module({
  imports: [DocumentModule],
  controllers: [EInvoiceController],
  providers: [EInvoiceProviders, EInvoiceService],
})
export class EInvoiceModule {}
