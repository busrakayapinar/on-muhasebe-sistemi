import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting';
import { ChequeController } from './cheque.controller';
import { ChequeService } from './cheque.service';
import { TreasuryController } from './treasury.controller';
import { TreasuryService } from './treasury.service';

@Module({
  imports: [AccountingModule],
  controllers: [ChequeController, TreasuryController],
  providers: [ChequeService, TreasuryService],
  exports: [TreasuryService],
})
export class TreasuryModule {}
