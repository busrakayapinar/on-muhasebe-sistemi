import { Injectable } from '@nestjs/common';
import {
  counterpartyUse,
  type CreateJournalEntryInput,
  entryDifference,
  type EntrySourceType,
  hasPermission,
  type JournalLine,
  type JournalLineInput,
  type LineRateSource,
  money,
  type MoneyInput,
  type ReverseJournalEntryInput,
  sumMoney,
  toBaseAmount,
  toMoneyString,
  type UpdateJournalEntryInput,
} from '@on-muhasebe/shared';
import { and, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { AppException, notFound } from '../../common/errors/app.exception';
import {
  accounts,
  counterparties,
  exchangeRates,
  journalEntries,
  journalLines,
  treasuryAccounts,
} from '../../infrastructure/database/schema';
import { remembered } from '../../infrastructure/database/read-memory';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { FiscalPeriodService } from './fiscal-period.service';
import {
  accountMissing,
  immutable,
  invalidField,
  treasuryCurrency,
  unbalanced,
  versionConflict,
  withJournalRules,
} from './journal.errors';
import { JournalReader } from './journal.reader';

export type EntryRow = typeof journalEntries.$inferSelect;

export interface LineRate {
  rate: string;
  rateDate: string;
  rateSource: LineRateSource;
}

/** Kuru belirlenmiş fiş satırı; ana para birimi karşılığını her zaman defter hesaplar. */
export interface LineDraft extends LineRate {
  accountId: string;
  counterpartyId?: string | null;
  description?: string | null;
  side: 'DEBIT' | 'CREDIT';
  amount: MoneyInput;
  currency: string;
}

interface EntryDraft {
  transactionDate: string;
  documentDate?: string | null;
  dueDate?: string | null;
  description: string;
  sourceType: EntrySourceType;
  sourceId?: string;
  reversalOfId?: string;
  lines: LineDraft[];
}

/** Fişi başka bir kayıt (örneğin çek) üretmişse, o kayıt fişle aynı transaction'da güncellenir. */
export interface EntrySourceHandler {
  posted(tx: Transaction, scope: CompanyScope, entry: EntryRow): Promise<void>;
  reversed(tx: Transaction, scope: CompanyScope, entry: EntryRow): Promise<void>;
  /** Taslak silinmeden hemen önce. */
  deleting(tx: Transaction, scope: CompanyScope, entry: EntryRow): Promise<void>;
}

/** Bakiyesi kasa/banka kayıtlarıyla izlenen ana hesaplar; hareket yalnızca alt hesaplarına girer. */
const TREASURY_PARENTS = ['100', '102', '108'];
const MAX_RATE_AGE_DAYS = 10;

const daysBefore = (date: string, days: number) => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - days);
  return day.toISOString().slice(0, 'YYYY-MM-DD'.length);
};

/**
 * Yevmiyeye yazan tek yer (ADR-003). Denge, dönem ve değişmezlik burada anlaşılır mesajla,
 * veritabanı tetikleyicilerinde ise atlanamaz biçimde ikinci kez denetlenir.
 */
@Injectable()
export class LedgerService {
  private readonly sources = new Map<EntrySourceType, EntrySourceHandler>();

  constructor(
    private readonly reader: JournalReader,
    private readonly periods: FiscalPeriodService,
    private readonly audit: AuditService,
  ) {}

  registerSource(type: EntrySourceType, handler: EntrySourceHandler): void {
    this.sources.set(type, handler);
  }

  async createManual(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    input: CreateJournalEntryInput,
  ): Promise<EntryRow> {
    const lines = await this.resolveLines(tx, scope, input);
    return this.createDraft(tx, scope, key, { ...input, sourceType: 'MANUAL', lines });
  }

  async createDraft(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    draft: EntryDraft,
  ): Promise<EntryRow> {
    if (draft.sourceType !== 'REVERSAL') await this.assertUsable(tx, scope, draft.lines);
    const { lines, ...header } = draft;
    const values = this.toRows(lines);
    const [entry] = await withJournalRules(
      tx
        .insert(journalEntries)
        .values({
          ...header,
          tenantId: scope.tenantId,
          companyId: scope.companyId,
          idempotencyKey: key,
          createdBy: scope.userId,
        })
        .returning(),
    );
    if (!entry) throw new Error('Fiş oluşturulamadı');
    await this.insertLines(tx, scope, entry.id, values);
    await this.record(tx, scope, 'journal.draft_created', entry, values);
    return entry;
  }

  async updateDraft(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    input: UpdateJournalEntryInput,
  ): Promise<void> {
    const before = await this.lockDraft(tx, scope, id, input.version);
    if (before.sourceType !== 'MANUAL') {
      throw new AppException(
        409,
        'ENTRY_SOURCE_MANAGED',
        'Bu taslağı başka bir işlem oluşturdu. Taslağı silip işlemi yeniden girin.',
      );
    }
    const drafts = await this.resolveLines(tx, scope, input);
    await this.assertUsable(tx, scope, drafts);
    const values = this.toRows(drafts);
    const [entry] = await tx
      .update(journalEntries)
      .set({
        transactionDate: input.transactionDate,
        documentDate: input.documentDate,
        dueDate: input.dueDate,
        description: input.description,
        version: sql`${journalEntries.version} + 1`,
      })
      .where(this.byId(scope, id))
      .returning();
    if (!entry) throw notFound();
    await this.deleteLines(tx, scope, id);
    await this.insertLines(tx, scope, id, values);
    await this.record(tx, scope, 'journal.draft_updated', entry, values);
  }

  async deleteDraft(tx: Transaction, scope: CompanyScope, id: string): Promise<void> {
    const entry = await this.lockDraft(tx, scope, id);
    await this.sources.get(entry.sourceType)?.deleting(tx, scope, entry);
    await this.deleteLines(tx, scope, id);
    await tx.delete(journalEntries).where(this.byId(scope, id));
    await this.record(tx, scope, 'journal.draft_deleted', entry);
  }

  async post(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    options: { version?: number; overrideReason: string | null },
  ): Promise<EntryRow> {
    const draft = await this.lockDraft(tx, scope, id, options.version);
    const lines = await this.reader.lines(tx, scope, id);
    // Taslak beklerken hesap kapanmış veya alt hesabı açılmış olabilir.
    if (draft.sourceType !== 'REVERSAL') await this.assertUsable(tx, scope, lines);
    const overrideReason = await this.periods.assertWritable(
      tx,
      scope,
      draft.transactionDate,
      options.overrideReason,
    );
    const [entry] = await withJournalRules(
      tx
        .update(journalEntries)
        .set({ status: 'POSTED', overrideReason, version: sql`${journalEntries.version} + 1` })
        .where(this.byId(scope, id))
        .returning(),
    );
    if (!entry) throw notFound();
    await this.sources.get(entry.sourceType)?.posted(tx, scope, entry);
    await this.record(tx, scope, 'journal.posted', entry, lines, {
      entryNo: entry.entryNo,
      fiscalYear: entry.fiscalYear,
      // RBAC_MATRIX Bölüm 3: kendi taslağını onaylama ayrıca işaretlenir.
      selfApproved: entry.createdBy === scope.userId,
      ...(overrideReason ? { overrideReason } : {}),
    });
    return entry;
  }

  /** Sistem işlemlerinde (virman, çek): onay izni olmayan kullanıcının fişi taslak kalır. */
  async postIfAllowed(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    overrideReason: string | null,
  ): Promise<void> {
    if (scope.role && hasPermission(scope.role, 'journal.post')) {
      await this.post(tx, scope, id, { overrideReason });
    }
  }

  /** Orijinal fişe dokunmaz; kurları koruyarak borç ve alacağı yer değiştirmiş yeni fiş yazar. */
  async createReversalEntry(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    id: string,
    input: ReverseJournalEntryInput,
  ): Promise<EntryRow> {
    const [original] = await tx.select().from(journalEntries).where(this.byId(scope, id));
    if (!original) throw notFound();
    if (original.status !== 'POSTED') {
      throw new AppException(
        409,
        'ENTRY_NOT_POSTED',
        'Taslak fişin ters kaydı alınmaz; taslağı düzenleyin veya silin.',
      );
    }
    if (original.reversalOfId) {
      throw new AppException(
        409,
        'REVERSAL_NOT_REVERSIBLE',
        'Ters kaydın ters kaydı alınmaz. Gerekiyorsa yeni fiş girin.',
      );
    }
    if (input.transactionDate < original.transactionDate) {
      throw invalidField(
        'transactionDate',
        'BEFORE_ORIGINAL',
        'Ters kayıt, fişin kendi tarihinden önce olamaz.',
      );
    }
    // Kaynak kayıt kasa satırlarından önce kilitlenir; çek işlemleri de aynı sırayı izler.
    await this.sources.get(original.sourceType)?.reversed(tx, scope, original);
    const lines = await this.reader.lines(tx, scope, id);
    const reversal = await this.createDraft(tx, scope, key, {
      transactionDate: input.transactionDate,
      description: input.description,
      sourceType: 'REVERSAL',
      reversalOfId: id,
      lines: lines.map((line) => {
        const wasDebit = !money(line.debit).isZero();
        return {
          accountId: line.accountId,
          counterpartyId: line.counterpartyId,
          description: line.description,
          side: wasDebit ? 'CREDIT' : 'DEBIT',
          amount: wasDebit ? line.debit : line.credit,
          currency: line.currency,
          rate: line.exchangeRate,
          rateDate: line.rateDate,
          rateSource: line.rateSource,
        };
      }),
    });
    return this.post(tx, scope, reversal.id, input);
  }

  async accountByCode(tx: Transaction, scope: CompanyScope, code: string): Promise<string> {
    const [row] = await remembered(tx, ['accountByCode', scope.companyId, code], async () =>
      tx
        .select({ id: accounts.id })
        .from(accounts)
        .where(
          and(
            eq(accounts.tenantId, scope.tenantId),
            eq(accounts.companyId, scope.companyId),
            eq(accounts.code, code),
          ),
        ),
    );
    if (!row) throw accountMissing(code);
    return row.id;
  }

  /** İşlem günündeki, yoksa önceki en yakın kayıtlı kur. Eski kur sessizce kullanılmaz. */
  async rateFor(
    tx: Transaction,
    scope: CompanyScope,
    currency: string,
    date: string,
  ): Promise<LineRate> {
    if (currency === scope.baseCurrency) return { rate: '1', rateDate: date, rateSource: 'BASE' };
    const [row] = await tx
      .select()
      .from(exchangeRates)
      .where(
        and(
          eq(exchangeRates.tenantId, scope.tenantId),
          eq(exchangeRates.companyId, scope.companyId),
          eq(exchangeRates.baseCurrency, currency),
          eq(exchangeRates.quoteCurrency, scope.baseCurrency),
          lte(exchangeRates.rateDate, date),
        ),
      )
      .orderBy(desc(exchangeRates.rateDate))
      .limit(1);
    if (!row || row.rateDate < daysBefore(date, MAX_RATE_AGE_DAYS)) {
      throw new AppException(
        422,
        'EXCHANGE_RATE_MISSING',
        `${date} için ${currency} kuru yok. Vergi ve kurlar bölümünden kuru girin.`,
        [{ field: 'transactionDate', issue: 'EXCHANGE_RATE_MISSING', meta: { currency } }],
      );
    }
    return { rate: row.rate, rateDate: row.rateDate, rateSource: row.source };
  }

  private async resolveLines(
    tx: Transaction,
    scope: CompanyScope,
    input: { transactionDate: string; lines: JournalLineInput[] },
  ): Promise<LineDraft[]> {
    const rates = new Map<string, LineRate>();
    const result: LineDraft[] = [];
    for (const [index, { exchangeRate, ...line }] of input.lines.entries()) {
      const isBase = line.currency === scope.baseCurrency;
      if (isBase && exchangeRate !== null && !money(exchangeRate).eq(1)) {
        throw invalidField(
          `lines.${index}.exchangeRate`,
          'SAME_CURRENCY',
          'Ana para birimindeki satıra kur girilmez.',
        );
      }
      let rate: LineRate | undefined;
      if (exchangeRate !== null && !isBase) {
        rate = { rate: exchangeRate, rateDate: input.transactionDate, rateSource: 'MANUAL' };
      } else {
        rate =
          rates.get(line.currency) ??
          (await this.rateFor(tx, scope, line.currency, input.transactionDate));
        rates.set(line.currency, rate);
      }
      result.push({ ...line, ...rate });
    }
    return result;
  }

  /** Hesap kullanılabilir mi, cari doğru yerde mi, kasa/banka satırı kendi para biriminde mi? */
  private async assertUsable(
    tx: Transaction,
    scope: CompanyScope,
    lines: readonly { accountId: string; counterpartyId?: string | null; currency: string }[],
  ): Promise<void> {
    const own = and(eq(accounts.tenantId, scope.tenantId), eq(accounts.companyId, scope.companyId));
    const accountIds = [...new Set(lines.map(({ accountId }) => accountId))].sort();
    const found = await remembered(tx, ['usable', scope.companyId, accountIds], async () =>
      tx
        .select({ account: accounts, treasuryCurrency: treasuryAccounts.currency })
        .from(accounts)
        .leftJoin(
          treasuryAccounts,
          and(
            eq(treasuryAccounts.tenantId, accounts.tenantId),
            eq(treasuryAccounts.companyId, accounts.companyId),
            eq(treasuryAccounts.accountId, accounts.id),
          ),
        )
        .where(and(own, inArray(accounts.id, accountIds))),
    );
    const byId = new Map(found.map((row) => [row.account.id, row]));
    const groups = await remembered(tx, ['groups', scope.companyId, accountIds], async () =>
      tx
        .selectDistinct({ id: accounts.parentId })
        .from(accounts)
        .where(and(own, inArray(accounts.parentId, accountIds))),
    );
    const groupIds = new Set(groups.map(({ id }) => id));
    const cardIds = [
      ...new Set(lines.flatMap(({ counterpartyId }) => counterpartyId ?? [])),
    ].sort();
    const cards =
      cardIds.length === 0
        ? []
        : await remembered(tx, ['cards', scope.companyId, cardIds], async () =>
            tx
              .select({ id: counterparties.id })
              .from(counterparties)
              .where(
                and(
                  eq(counterparties.tenantId, scope.tenantId),
                  eq(counterparties.companyId, scope.companyId),
                  inArray(counterparties.id, cardIds),
                ),
              ),
          );
    const knownCards = new Set(cards.map(({ id }) => id));

    lines.forEach((line, index) => {
      const field = (name: string) => `lines.${index}.${name}`;
      const row = byId.get(line.accountId);
      if (!row) throw invalidField(field('accountId'), 'NOT_FOUND', 'Hesap bulunamadı.');
      const { code, isActive } = row.account;
      if (!isActive || groupIds.has(row.account.id) || TREASURY_PARENTS.includes(code)) {
        throw new AppException(
          422,
          'ACCOUNT_NOT_POSTABLE',
          TREASURY_PARENTS.includes(code)
            ? `${code} hesabına doğrudan kayıt yapılmaz. Kasa ve banka bölümünde tanımlı bir hesap seçin.`
            : `${code} hesabına kayıt yapılamaz: hesap kapalı veya alt hesapları var.`,
          [{ field: field('accountId'), issue: 'NOT_POSTABLE' }],
        );
      }
      if (row.treasuryCurrency !== null && row.treasuryCurrency !== line.currency) {
        throw treasuryCurrency(field('currency'));
      }
      const use = counterpartyUse(code);
      const hasCard = Boolean(line.counterpartyId);
      if (hasCard ? use === 'forbidden' : use === 'required') {
        throw invalidField(
          field('counterpartyId'),
          hasCard ? 'NOT_ALLOWED' : 'REQUIRED',
          hasCard
            ? `${code} hesabında cari kart kullanılmaz.`
            : `${code} hesabı için cari kart seçin.`,
        );
      }
      if (line.counterpartyId && !knownCards.has(line.counterpartyId)) {
        throw invalidField(field('counterpartyId'), 'NOT_FOUND', 'Cari kart bulunamadı.');
      }
    });
  }

  private toRows(lines: LineDraft[]) {
    const rows = lines.map((line, index) => {
      const amount = toMoneyString(line.amount);
      const base = toBaseAmount(line.amount, line.rate);
      if (base.isZero()) {
        throw invalidField(
          `lines.${index}.amount`,
          'TOO_SMALL',
          'Tutarın ana para birimindeki karşılığı bir kuruştan az.',
        );
      }
      const debit = line.side === 'DEBIT';
      const zero = toMoneyString('0');
      const baseAmount = toMoneyString(base);
      return {
        lineNo: index + 1,
        accountId: line.accountId,
        counterpartyId: line.counterpartyId ?? null,
        description: line.description ?? null,
        debit: debit ? amount : zero,
        credit: debit ? zero : amount,
        currency: line.currency,
        exchangeRate: line.rate,
        rateDate: line.rateDate,
        rateSource: line.rateSource,
        baseDebit: debit ? baseAmount : zero,
        baseCredit: debit ? zero : baseAmount,
      };
    });
    const difference = entryDifference(rows);
    if (rows.length < 2 || !difference.isZero()) throw unbalanced(toMoneyString(difference));
    return rows;
  }

  private async insertLines(
    tx: Transaction,
    { tenantId, companyId }: CompanyScope,
    journalEntryId: string,
    rows: ReturnType<LedgerService['toRows']>,
  ): Promise<void> {
    await withJournalRules(
      tx
        .insert(journalLines)
        .values(rows.map((row) => ({ ...row, tenantId, companyId, journalEntryId }))),
    );
  }

  private async deleteLines(tx: Transaction, scope: CompanyScope, entryId: string) {
    await withJournalRules(
      tx
        .delete(journalLines)
        .where(
          and(
            eq(journalLines.tenantId, scope.tenantId),
            eq(journalLines.companyId, scope.companyId),
            eq(journalLines.journalEntryId, entryId),
          ),
        ),
    );
  }

  private async lockDraft(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    version?: number,
  ): Promise<EntryRow> {
    const [entry] = await tx
      .select()
      .from(journalEntries)
      .where(this.byId(scope, id))
      .for('update');
    if (!entry) throw notFound();
    if (entry.status === 'POSTED') throw immutable();
    if (version !== undefined && entry.version !== version) throw versionConflict();
    return entry;
  }

  private byId(scope: CompanyScope, id: string) {
    return and(
      eq(journalEntries.tenantId, scope.tenantId),
      eq(journalEntries.companyId, scope.companyId),
      eq(journalEntries.id, id),
    );
  }

  private record(
    tx: Transaction,
    scope: CompanyScope,
    action: string,
    entry: EntryRow,
    lines: readonly Pick<JournalLine, 'baseDebit'>[] = [],
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    return this.audit.record(tx, {
      action,
      entityType: 'journal_entry',
      entityId: entry.id,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      after: {
        transactionDate: entry.transactionDate,
        description: entry.description,
        sourceType: entry.sourceType,
        ...(entry.reversalOfId ? { reversalOfId: entry.reversalOfId } : {}),
        ...(lines.length > 0
          ? { total: toMoneyString(sumMoney(lines.map(({ baseDebit }) => baseDebit))) }
          : {}),
        ...extra,
      },
    });
  }
}
