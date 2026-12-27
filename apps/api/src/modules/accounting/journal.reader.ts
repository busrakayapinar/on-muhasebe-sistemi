import { Injectable } from '@nestjs/common';
import {
  type JournalEntry,
  type JournalEntryList,
  type JournalEntryQuery,
  type JournalEntrySummary,
  type JournalLine,
  toMoneyString,
} from '@on-muhasebe/shared';
import { and, asc, desc, eq, gte, inArray, lt, lte, or, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { SecretsService } from '../../common/crypto/secrets.service';
import { notFound } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  accounts,
  counterparties,
  journalEntries,
  journalLines,
} from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { invalidField } from './journal.errors';

type EntryRow = typeof journalEntries.$inferSelect;
interface Position {
  date: string;
  id: string;
}

/** Yevmiyeyi okur; hiçbir şey yazmaz. Bakiyeler yalnızca onaylı fişlerden hesaplanır. */
@Injectable()
export class JournalReader {
  constructor(
    private readonly database: DatabaseService,
    private readonly secrets: SecretsService,
  ) {}

  async list(scope: CompanyScope, query: JournalEntryQuery): Promise<JournalEntryList> {
    const filter = JSON.stringify([scope.companyId, query.status, query.dateFrom, query.dateTo]);
    const after = query.cursor === undefined ? null : this.decode(query.cursor, filter);
    return this.database.withTenantContext(scope, async (tx) => {
      const rows = await tx
        .select()
        .from(journalEntries)
        .where(
          and(
            this.own(scope),
            query.status ? eq(journalEntries.status, query.status) : undefined,
            query.dateFrom ? gte(journalEntries.transactionDate, query.dateFrom) : undefined,
            query.dateTo ? lte(journalEntries.transactionDate, query.dateTo) : undefined,
            after
              ? or(
                  lt(journalEntries.transactionDate, after.date),
                  and(
                    eq(journalEntries.transactionDate, after.date),
                    lt(journalEntries.id, after.id),
                  ),
                )
              : undefined,
          ),
        )
        .orderBy(desc(journalEntries.transactionDate), desc(journalEntries.id))
        .limit(query.limit + 1);
      const page = rows.slice(0, query.limit);
      const last = page.at(-1);
      const hasMore = rows.length > page.length;
      return {
        data: await this.summaries(tx, scope, page),
        page: {
          limit: query.limit,
          hasMore,
          nextCursor:
            hasMore && last
              ? this.encode({ date: last.transactionDate, id: last.id }, filter)
              : null,
        },
      };
    });
  }

  async get(scope: CompanyScope, id: string): Promise<JournalEntry> {
    return this.database.withTenantContext(scope, (tx) => this.find(tx, scope, id));
  }

  async find(tx: Transaction, scope: CompanyScope, id: string): Promise<JournalEntry> {
    const [row] = await tx
      .select()
      .from(journalEntries)
      .where(and(this.own(scope), eq(journalEntries.id, id)));
    if (!row) throw notFound();
    const [summary] = await this.summaries(tx, scope, [row]);
    return {
      ...(summary as JournalEntrySummary),
      postedAt: row.postedAt?.toISOString() ?? null,
      lines: await this.lines(tx, scope, id),
    };
  }

  async lines(tx: Transaction, scope: CompanyScope, entryId: string): Promise<JournalLine[]> {
    const rows = await tx
      .select({ line: journalLines, account: accounts, counterpartyName: counterparties.name })
      .from(journalLines)
      .innerJoin(
        accounts,
        and(
          eq(accounts.tenantId, journalLines.tenantId),
          eq(accounts.companyId, journalLines.companyId),
          eq(accounts.id, journalLines.accountId),
        ),
      )
      .leftJoin(
        counterparties,
        and(
          eq(counterparties.tenantId, journalLines.tenantId),
          eq(counterparties.companyId, journalLines.companyId),
          eq(counterparties.id, journalLines.counterpartyId),
        ),
      )
      .where(and(this.ownLines(scope), eq(journalLines.journalEntryId, entryId)))
      .orderBy(asc(journalLines.lineNo));
    return rows.map(({ line, account, counterpartyName }) => ({
      id: line.id,
      lineNo: line.lineNo,
      accountId: line.accountId,
      accountCode: account.code,
      accountName: account.name,
      counterpartyId: line.counterpartyId,
      counterpartyName,
      description: line.description,
      debit: line.debit,
      credit: line.credit,
      currency: line.currency,
      exchangeRate: line.exchangeRate,
      rateDate: line.rateDate,
      rateSource: line.rateSource,
      baseDebit: line.baseDebit,
      baseCredit: line.baseCredit,
    }));
  }

  /** Ana para biriminde; artı bakiye cari bize borçlu demektir. Hareketi olmayan cari yer almaz. */
  counterpartyBalances(tx: Transaction, scope: CompanyScope, ids: string[]) {
    return this.balances(
      tx,
      scope,
      journalLines.counterpartyId,
      ids,
      sql<string>`sum(${journalLines.baseDebit} - ${journalLines.baseCredit})`,
    );
  }

  /** Hesabın kendi para biriminde; yalnızca tek para birimli (kasa/banka) hesaplar için. */
  accountBalances(tx: Transaction, scope: CompanyScope, ids: string[]) {
    return this.balances(
      tx,
      scope,
      journalLines.accountId,
      ids,
      sql<string>`sum(${journalLines.debit} - ${journalLines.credit})`,
    );
  }

  private async balances(
    tx: Transaction,
    scope: CompanyScope,
    key: typeof journalLines.accountId | typeof journalLines.counterpartyId,
    ids: string[],
    total: ReturnType<typeof sql<string>>,
  ): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await tx
      .select({ id: key, total })
      .from(journalLines)
      .innerJoin(
        journalEntries,
        and(
          eq(journalEntries.tenantId, journalLines.tenantId),
          eq(journalEntries.companyId, journalLines.companyId),
          eq(journalEntries.id, journalLines.journalEntryId),
        ),
      )
      .where(and(this.ownLines(scope), eq(journalEntries.status, 'POSTED'), inArray(key, ids)))
      .groupBy(key);
    return new Map(rows.map((row) => [row.id as string, toMoneyString(row.total)]));
  }

  private async summaries(
    tx: Transaction,
    scope: CompanyScope,
    rows: EntryRow[],
  ): Promise<JournalEntrySummary[]> {
    const ids = rows.map(({ id }) => id);
    if (ids.length === 0) return [];
    const totals = await tx
      .select({
        id: journalLines.journalEntryId,
        total: sql<string>`sum(${journalLines.baseDebit})`,
      })
      .from(journalLines)
      .where(and(this.ownLines(scope), inArray(journalLines.journalEntryId, ids)))
      .groupBy(journalLines.journalEntryId);
    const reversals = await tx
      .select({ id: journalEntries.id, of: journalEntries.reversalOfId })
      .from(journalEntries)
      .where(
        and(
          this.own(scope),
          eq(journalEntries.status, 'POSTED'),
          inArray(journalEntries.reversalOfId, ids),
        ),
      );
    return rows.map((row) => {
      const reversedById = reversals.find((item) => item.of === row.id)?.id ?? null;
      return {
        id: row.id,
        entryNo: row.entryNo,
        fiscalYear: row.fiscalYear,
        transactionDate: row.transactionDate,
        documentDate: row.documentDate,
        dueDate: row.dueDate,
        description: row.description,
        status: reversedById ? 'REVERSED' : row.status,
        sourceType: row.sourceType,
        reversalOfId: row.reversalOfId,
        reversedById,
        total: toMoneyString(totals.find((item) => item.id === row.id)?.total ?? '0'),
        version: row.version,
      };
    });
  }

  /** Cursor yetki taşımaz; yalnızca filtreyle birlikte imzalanmış son konumdur. */
  private encode({ date, id }: Position, filter: string): string {
    const position = `${date}_${id}`;
    return `${position}.${this.secrets.keyedHash(`cursor:${filter}:${position}`)}`;
  }

  private decode(cursor: string, filter: string): Position {
    const position = cursor.split('.')[0] ?? '';
    const [date = '', id = ''] = position.split('_');
    if (this.encode({ date, id }, filter) !== cursor) {
      throw invalidField('cursor', 'INVALID', 'Sayfa bilgisi geçersiz. Listeyi yeniden açın.');
    }
    return { date, id };
  }

  private own(scope: CompanyScope) {
    return and(
      eq(journalEntries.tenantId, scope.tenantId),
      eq(journalEntries.companyId, scope.companyId),
    );
  }

  private ownLines(scope: CompanyScope) {
    return and(
      eq(journalLines.tenantId, scope.tenantId),
      eq(journalLines.companyId, scope.companyId),
    );
  }
}
