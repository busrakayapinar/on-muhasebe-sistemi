import { Injectable } from '@nestjs/common';
import {
  MATCH_DAY_TOLERANCE,
  money,
  type Suggestion,
  type SuggestionReason,
  toMoneyString,
} from '@on-muhasebe/shared';
import { and, asc, eq, gt, inArray, or, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import {
  bankStatementLines,
  counterparties,
  documentStates,
  financialDocuments,
} from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { BankRuleReader } from './bank-rule.reader';
import {
  cardEvidence,
  dayDistance,
  directionOf,
  matchesKeyword,
  RULE_SCORE,
  scoreDocument,
  scoreEntry,
} from './matching';

type LineRow = typeof bankStatementLines.$inferSelect & { currency: string };
const MAX_SUGGESTIONS = 5;
const MAX_DOCUMENTS = 1000;

/** Açık hareketler için aday fiş, fatura ve kuralları bulur. Yalnızca okur. */
@Injectable()
export class SuggestionService {
  constructor(private readonly rules: BankRuleReader) {}

  async forLines(
    tx: Transaction,
    scope: CompanyScope,
    lines: LineRow[],
  ): Promise<Map<string, Suggestion[]>> {
    if (lines.length === 0) return new Map();
    const entries = await this.entries(tx, scope, lines);
    const documents = await this.documents(tx, scope, lines);
    const rules = (await this.rules.all(tx, scope)).filter(({ isActive }) => isActive);
    return new Map(
      lines.map((line) => {
        const receipts = rules
          .filter(
            ({ direction, keyword }) =>
              direction === directionOf(line.amount) && matchesKeyword(line.description, keyword),
          )
          .map((rule): Suggestion => ({
            kind: 'RECEIPT',
            score: RULE_SCORE,
            reasons: ['RULE'],
            ruleId: rule.id,
            ruleName: rule.name,
            accountId: rule.accountId,
            accountCode: rule.accountCode,
            accountName: rule.accountName,
            taxCode: rule.taxCode,
            vatExemptionReason: rule.vatExemptionReason,
          }));
        const found = [...(entries.get(line.id) ?? []), ...documents(line), ...receipts];
        // Puan eşitse sıra değişmez: önce var olan fiş, sonra fatura, sonra kural.
        return [line.id, found.sort((a, b) => b.score - a.score).slice(0, MAX_SUGGESTIONS)];
      }),
    );
  }

  /** Aynı tutarı bu hesaba yazmış, başka harekete bağlanmamış fişler: çift kaydı önler. */
  private async entries(tx: Transaction, scope: CompanyScope, lines: LineRow[]) {
    const { rows } = await tx.execute<{
      line_id: string;
      id: string;
      transaction_date: string;
      description: string;
      status: 'DRAFT' | 'POSTED';
    }>(sql`
      SELECT b.id AS line_id, e.id, e.transaction_date::text, e.description, e.status
      FROM bank_statement_lines b
      JOIN journal_entries e ON e.tenant_id = b.tenant_id AND e.company_id = b.company_id
        AND e.transaction_date BETWEEN b.transaction_date - ${MATCH_DAY_TOLERANCE}::int
          AND b.transaction_date + ${MATCH_DAY_TOLERANCE}::int
      WHERE b.tenant_id = ${scope.tenantId} AND b.company_id = ${scope.companyId}
        AND ${inArray(
          sql`b.id`,
          lines.map(({ id }) => id),
        )}
        AND e.reversal_of_id IS NULL AND (e.status = 'POSTED' OR e.source_type <> 'MANUAL')
        AND NOT EXISTS (SELECT 1 FROM journal_entries r
                        WHERE r.tenant_id = e.tenant_id AND r.company_id = e.company_id
                          AND r.reversal_of_id = e.id AND r.status = 'POSTED')
        AND NOT EXISTS (SELECT 1 FROM bank_matches m
                        WHERE m.tenant_id = e.tenant_id AND m.company_id = e.company_id
                          AND m.journal_entry_id = e.id AND m.treasury_account_id = b.treasury_account_id)
        AND treasury_entry_amount(e.id, b.treasury_account_id) = b.amount
      ORDER BY e.transaction_date, e.id`);
    const byLine = new Map(lines.map((line) => [line.id, line]));
    const result = new Map<string, Suggestion[]>();
    for (const row of rows) {
      const line = byLine.get(row.line_id);
      if (!line) continue;
      const reasons: SuggestionReason[] =
        dayDistance(line.transactionDate, row.transaction_date) === 0
          ? ['AMOUNT', 'DATE']
          : ['AMOUNT'];
      result.set(line.id, [
        ...(result.get(line.id) ?? []),
        {
          kind: 'ENTRY',
          score: scoreEntry(line, row.transaction_date),
          reasons,
          journalEntryId: row.id,
          transactionDate: row.transaction_date,
          description: row.description,
          status: row.status,
        },
      ]);
    }
    return result;
  }

  /** Tutarı aynı olan veya carisi açıklamadan anlaşılan açık faturalar. */
  private async documents(tx: Transaction, scope: CompanyScope, lines: LineRow[]) {
    const cards = await tx
      .select({
        id: counterparties.id,
        name: counterparties.name,
        taxNumber: counterparties.taxNumber,
        iban: counterparties.iban,
      })
      .from(counterparties)
      .where(
        and(
          eq(counterparties.tenantId, scope.tenantId),
          eq(counterparties.companyId, scope.companyId),
        ),
      );
    const evidence = new Map(
      lines.map((line) => [
        line.id,
        new Map(
          cards.flatMap((card) => {
            const reason = cardEvidence(line, card);
            return reason ? [[card.id, reason] as const] : [];
          }),
        ),
      ]),
    );
    const known = [...new Set([...evidence.values()].flatMap((found) => [...found.keys()]))];
    const amounts = [...new Set(lines.map(({ amount }) => toMoneyString(money(amount).abs())))];
    const rows = await tx
      .select({
        document: financialDocuments,
        openAmount: documentStates.openAmount,
        name: counterparties.name,
      })
      .from(financialDocuments)
      .innerJoin(
        documentStates,
        and(
          eq(documentStates.tenantId, financialDocuments.tenantId),
          eq(documentStates.companyId, financialDocuments.companyId),
          eq(documentStates.documentId, financialDocuments.id),
        ),
      )
      .innerJoin(
        counterparties,
        and(
          eq(counterparties.tenantId, financialDocuments.tenantId),
          eq(counterparties.companyId, financialDocuments.companyId),
          eq(counterparties.id, financialDocuments.counterpartyId),
        ),
      )
      .where(
        and(
          eq(financialDocuments.tenantId, scope.tenantId),
          eq(financialDocuments.companyId, scope.companyId),
          eq(documentStates.status, 'POSTED'),
          gt(documentStates.openAmount, '0'),
          or(
            inArray(documentStates.openAmount, amounts),
            known.length > 0 ? inArray(financialDocuments.counterpartyId, known) : undefined,
          ),
        ),
      )
      .orderBy(asc(financialDocuments.dueDate), asc(financialDocuments.id))
      .limit(MAX_DOCUMENTS);
    return (line: LineRow): Suggestion[] =>
      rows.flatMap(({ document, openAmount, name }): Suggestion[] => {
        const { counterpartyId } = document;
        if (
          !counterpartyId ||
          document.direction !== directionOf(line.amount) ||
          document.currency !== line.currency
        ) {
          return [];
        }
        const scored = scoreDocument(
          line,
          { ...document, openAmount },
          evidence.get(line.id)?.get(counterpartyId) ?? null,
        );
        if (!scored) return [];
        return [
          {
            kind: 'PAYMENT',
            ...scored,
            documentId: document.id,
            documentNo: document.documentNo,
            dueDate: document.dueDate,
            counterpartyId,
            counterpartyName: name,
            openAmount,
          },
        ];
      });
  }
}
