import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting';
import { CounterpartyModule } from '../counterparty';
import { ReportingModule } from '../reporting';
import { AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';
import { SpeechClient } from './speech.client';

/** Doğal dili izinli rapor niyetine çevirir; veritabanına kendisi erişmez (ADR-011). */
@Module({
  imports: [AccountingModule, CounterpartyModule, ReportingModule],
  controllers: [AssistantController],
  providers: [AssistantService, SpeechClient],
})
export class AssistantModule {}
