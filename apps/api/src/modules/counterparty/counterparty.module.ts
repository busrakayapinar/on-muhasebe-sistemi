import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting';
import { CounterpartyController } from './counterparty.controller';
import { CounterpartyService } from './counterparty.service';

@Module({
  imports: [AccountingModule],
  controllers: [CounterpartyController],
  providers: [CounterpartyService],
  exports: [CounterpartyService],
})
export class CounterpartyModule {}
