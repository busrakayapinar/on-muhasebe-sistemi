import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting';
import { DocumentModule } from '../document';
import { TreasuryModule } from '../treasury';
import { BankRuleController } from './bank-rule.controller';
import { BankRuleReader } from './bank-rule.reader';
import { BankRuleService } from './bank-rule.service';
import { ReconciliationController } from './reconciliation.controller';
import { ReconciliationService } from './reconciliation.service';
import { StatementService } from './statement.service';
import { SuggestionService } from './suggestion.service';

@Module({
  imports: [AccountingModule, DocumentModule, TreasuryModule],
  controllers: [ReconciliationController, BankRuleController],
  providers: [
    BankRuleReader,
    BankRuleService,
    ReconciliationService,
    StatementService,
    SuggestionService,
  ],
})
export class ReconciliationModule {}
