import { Injectable, OnModuleInit } from '@nestjs/common';
import {
  calculateDocument,
  type CreateAllocationInput,
  type CreateDocumentInput,
  type DocumentDirection,
  type DocumentList,
  type DocumentQuery,
  type DocumentSummary,
  type EnterableDocumentType,
  type FinancialDocument,
  isDocumentAccount,
  type Matchable,
  money,
  type Money,
  roundMoney,
  type TaxRate,
  toMoneyString,
} from '@on-muhasebe/shared';
import { and, asc, desc, eq, gt, gte, inArray, lt, lte, ne, or, type SQL, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { CursorService } from '../../common/cursor/cursor.service';
import { AppException, notFound } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  accounts,
  activeAllocations,
  counterparties,
  documentStates,
  financialDocumentLines,
  financialDocuments,
  journalEntries,
  journalLines,
  paymentAllocations,
  taxRates,
} from '../../infrastructure/database/schema';
import { remembered } from '../../infrastructure/database/read-memory';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import {
  type EntryRow,
  type EntrySourceHandler,
  invalidField,
  JournalReader,
  LedgerService,
  type LineDraft,
  type LineRate,
  TaxRateService,
  withJournalRules,
} from '../accounting';
import { TreasuryService } from '../treasury';

/** Cari hesap ve KDV hesabı; belge yönüne göre. */
export const CARD_CODES: Record<DocumentDirection, string> = { OUTGOING: '120', INCOMING: '320' };
const VAT_CODES: Record<DocumentDirection, string> = { OUTGOING: '391', INCOMING: '191' };
/** Fiş açıklaması; muhasebe kaydı Türkçe tutulur. */
const LABELS: Record<DocumentDirection, Record<EnterableDocumentType, string>> = {
  OUTGOING: { INVOICE: 'Satış faturası', RECEIPT: 'Gelir fişi' },
  INCOMING: { INVOICE: 'Alış faturası', RECEIPT: 'Gider fişi' },
};
const MAX_MATCHABLE = 50;

type Row = typeof financialDocuments.$inferSelect;

const addDays = (date: string, days: number) => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 'YYYY-MM-DD'.length);
};

/** Gelir/gider belgeleri ve cari hareketleriyle eşleştirilmeleri (ADR-008). */
@Injectable()
export class DocumentService implements OnModuleInit, EntrySourceHandler {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly cursors: CursorService,
    private readonly ledger: LedgerService,
    private readonly journal: JournalReader,
    private readonly taxes: TaxRateService,
    private readonly treasury: TreasuryService,
  ) {}

  onModuleInit(): void {
    this.ledger.registerSource('DOCUMENT', this);
  }

  async list(scope: CompanyScope, query: DocumentQuery): Promise<DocumentList> {
    const { direction, counterpartyId, state, dateFrom, dateTo } = query;
    const filter = [
      'documents',
      scope.companyId,
      direction,
      counterpartyId,
      state,
      dateFrom,
      dateTo,
    ];
    const [date, id] = this.cursors.decode(query.cursor, filter);
    const where = and(
      direction ? eq(financialDocuments.direction, direction) : undefined,
      counterpartyId ? eq(financialDocuments.counterpartyId, counterpartyId) : undefined,
      dateFrom ? gte(financialDocuments.documentDate, dateFrom) : undefined,
      dateTo ? lte(financialDocuments.documentDate, dateTo) : undefined,
      state === 'DRAFT' ? eq(documentStates.status, 'DRAFT') : undefined,
      state === 'OPEN'
        ? and(eq(documentStates.status, 'POSTED'), gt(documentStates.openAmount, '0'))
        : undefined,
      date && id
        ? or(
            lt(financialDocuments.documentDate, date),
            and(eq(financialDocuments.documentDate, date), lt(financialDocuments.id, id)),
          )
        : undefined,
    );
    return this.database.withTenantContext(scope, async (tx) => {
      const order = [desc(financialDocuments.documentDate), desc(financialDocuments.id)];
      const limit = query.limit + 1;
      // Durum süzülmüyorsa sayfa önce tarih indeksinden seçilir; yoksa PostgreSQL şirketin bütün
      // belgelerinin durumunu hesaplayıp sonra sıralar.
      const page = state
        ? where
        : inArray(
            financialDocuments.id,
            tx
              .select({ id: financialDocuments.id })
              .from(financialDocuments)
              .where(and(this.own(scope), where))
              .orderBy(...order)
              .limit(limit),
          );
      const rows = await this.select(tx, scope, page)
        .orderBy(...order)
        .limit(limit);
      return this.cursors.page(rows.map(toSummary), query.limit, filter, (last) => [
        last.documentDate,
        last.id,
      ]);
    });
  }

  async get(scope: CompanyScope, id: string): Promise<FinancialDocument> {
    return this.database.withTenantContext(scope, (tx) => this.find(tx, scope, id));
  }

  async find(tx: Transaction, scope: CompanyScope, id: string): Promise<FinancialDocument> {
    const [row] = await this.select(tx, scope, eq(financialDocuments.id, id));
    if (!row) throw notFound();
    const summary = toSummary(row);
    const lines = await tx
      .select({ line: financialDocumentLines, account: accounts, rate: taxRates.rate })
      .from(financialDocumentLines)
      .innerJoin(
        accounts,
        and(
          eq(accounts.tenantId, financialDocumentLines.tenantId),
          eq(accounts.companyId, financialDocumentLines.companyId),
          eq(accounts.id, financialDocumentLines.accountId),
        ),
      )
      .leftJoin(taxRates, eq(taxRates.id, financialDocumentLines.taxRateId))
      .where(
        and(
          eq(financialDocumentLines.tenantId, scope.tenantId),
          eq(financialDocumentLines.companyId, scope.companyId),
          eq(financialDocumentLines.documentId, id),
        ),
      )
      .orderBy(asc(financialDocumentLines.lineNo));
    const allocations = await tx
      .select({
        id: paymentAllocations.id,
        journalEntryId: paymentAllocations.journalEntryId,
        transactionDate: journalEntries.transactionDate,
        description: journalEntries.description,
        amount: paymentAllocations.amount,
        active: sql<boolean>`${activeAllocations.id} IS NOT NULL`,
      })
      .from(paymentAllocations)
      .innerJoin(journalEntries, this.entryJoin(paymentAllocations))
      .leftJoin(activeAllocations, eq(activeAllocations.id, paymentAllocations.id))
      .where(
        and(
          eq(paymentAllocations.tenantId, scope.tenantId),
          eq(paymentAllocations.companyId, scope.companyId),
          eq(paymentAllocations.documentId, id),
        ),
      )
      .orderBy(asc(journalEntries.transactionDate), asc(paymentAllocations.createdAt));
    const open = summary.status === 'POSTED' && money(summary.openAmount).gt(0);
    return {
      ...summary,
      exchangeRate: (await this.rateOf(tx, scope, row.document)).rate,
      lines: lines.map(({ line, account, rate }) => ({
        lineNo: line.lineNo,
        description: line.description,
        accountCode: account.code,
        accountName: account.name,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        vatRate: rate,
        vatExemptionReason: line.vatExemptionReason,
        netAmount: line.netAmount,
        vatAmount: line.vatAmount,
      })),
      allocations,
      matchable: open ? await this.matchable(tx, scope, row.document) : [],
    };
  }

  /** Belgeyi kaydeder ve yetkisi olan kullanıcı için fişini onaylar. */
  async create(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    input: CreateDocumentInput,
  ): Promise<string> {
    const { id, entryId } = await this.createDraft(tx, scope, key, input);
    await this.ledger.postIfAllowed(tx, scope, entryId, input.overrideReason);
    return id;
  }

  /** Belgeyi, KDV'yi ve toplamı sunucu hesaplar; yevmiye fişi aynı transaction'da oluşur. */
  async createDraft(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    input: CreateDocumentInput,
  ): Promise<{ id: string; entryId: string }> {
    const { direction, documentType, documentDate, currency } = input;
    const card = input.counterpartyId ? await this.lockCard(tx, scope, input.counterpartyId) : null;
    if (documentType === 'INVOICE') await this.assertUnique(tx, scope, input);
    const rates = await this.taxRatesFor(tx, scope, input);
    await this.assertAccounts(tx, scope, input);
    const totals = calculateDocument(
      input.lines.map((line, index) => ({ ...line, rate: rates[index]?.rate ?? null })),
      input.pricesIncludeVat,
    );
    totals.lines.forEach(({ net }, index) => {
      if (net.isZero()) {
        throw invalidField(`lines.${index}.unitPrice`, 'TOO_SMALL', 'Satır tutarı sıfır olamaz.');
      }
    });

    const transactionDate = input.transactionDate ?? documentDate;
    // Vergi matrahı belge günündeki kurla bulunur.
    const rate = await this.ledger.rateFor(tx, scope, currency, documentDate);
    const outgoing = direction === 'OUTGOING';
    const line = (
      side: LineDraft['side'],
      accountId: string,
      amount: Money,
      extra: Partial<LineDraft> = {},
    ): LineDraft => ({ side, accountId, amount, currency, ...rate, ...extra });
    // Gelir tarafında cari borçlanır, gider tarafında alacaklanır.
    const owed = outgoing ? 'DEBIT' : 'CREDIT';
    const earned = outgoing ? 'CREDIT' : 'DEBIT';
    const lines = input.lines.map(({ accountId, description }, index) =>
      line(earned, accountId, totals.lines[index]?.net as Money, { description }),
    );
    if (!totals.vat.isZero()) {
      const code = VAT_CODES[direction];
      lines.push(line(earned, await this.ledger.accountByCode(tx, scope, code), totals.vat));
    }
    if (card) {
      const cardAccount = await this.ledger.accountByCode(tx, scope, CARD_CODES[direction]);
      const side = { counterpartyId: card.id };
      lines.push(line(owed, cardAccount, totals.total, side));
      if (input.treasuryAccountId) lines.push(line(earned, cardAccount, totals.total, side));
    }
    if (input.treasuryAccountId) {
      const cash = await this.treasury.active(
        tx,
        scope,
        input.treasuryAccountId,
        'treasuryAccountId',
      );
      if (cash.currency !== currency) {
        throw invalidField(
          'treasuryAccountId',
          'CURRENCY_MISMATCH',
          `Belgeyle aynı para biriminde (${currency}) bir hesap seçin.`,
        );
      }
      lines.push(line(owed, cash.accountId, totals.total));
    }

    const dueDate =
      input.dueDate ??
      (input.treasuryAccountId ? documentDate : addDays(documentDate, card?.paymentTermDays ?? 0));
    const title = [LABELS[direction][documentType], input.documentNo].filter(Boolean).join(' ');
    const id = crypto.randomUUID();
    const entry = await this.ledger.createDraft(tx, scope, key, {
      transactionDate,
      documentDate,
      dueDate,
      description: `${title}: ${card?.name ?? input.lines[0]?.description ?? ''}`.slice(0, 300),
      sourceType: 'DOCUMENT',
      sourceId: id,
      // Satırlar tek tek çevrildiği için dövizli belgede kuruş farkı kalabilir.
      lines: await this.treasury.withFxDifference(tx, scope, transactionDate, lines),
    });
    const own = { tenantId: scope.tenantId, companyId: scope.companyId };
    const amounts = {
      netTotal: toMoneyString(totals.net),
      vatTotal: toMoneyString(totals.vat),
      payableTotal: toMoneyString(totals.total),
    };
    await tx.insert(financialDocuments).values({
      ...own,
      ...amounts,
      id,
      direction,
      documentType,
      documentNo: input.documentNo,
      documentDate,
      dueDate,
      counterpartyId: input.counterpartyId,
      currency,
      paidTreasuryAccountId: input.treasuryAccountId,
      journalEntryId: entry.id,
    });
    await tx.insert(financialDocumentLines).values(
      input.lines.map(({ description, accountId, quantity, unitPrice, ...item }, index) => ({
        ...own,
        documentId: id,
        lineNo: index + 1,
        description,
        accountId,
        quantity,
        unitPrice,
        netAmount: toMoneyString(totals.lines[index]?.net ?? '0'),
        taxRateId: rates[index]?.id ?? null,
        vatAmount: toMoneyString(totals.lines[index]?.vat ?? '0'),
        vatExemptionReason: item.vatExemptionReason,
      })),
    );
    await this.record(tx, scope, 'document.created', id, {
      direction,
      documentType,
      documentDate,
      currency,
      ...amounts,
      journalEntryId: entry.id,
    });
    return { id, entryId: entry.id };
  }

  // --- Eşleştirme ---

  /** Açık belgeleri, istenen sırayla ve kurlarıyla döner. Carisi veya birimi uymayan reddedilir. */
  async openDocuments(
    tx: Transaction,
    scope: CompanyScope,
    expected: { counterpartyId: string; currency: string; direction: DocumentDirection },
    ids: string[],
  ): Promise<{ id: string; rate: LineRate }[]> {
    const result: { id: string; rate: LineRate }[] = [];
    for (const [index, id] of ids.entries()) {
      const [row] = await this.select(tx, scope, eq(financialDocuments.id, id));
      const field = `allocations.${index}.documentId`;
      if (!row) throw invalidField(field, 'NOT_FOUND', 'Fatura bulunamadı.');
      const { document } = row;
      if (
        document.counterpartyId !== expected.counterpartyId ||
        document.direction !== expected.direction ||
        document.currency !== expected.currency
      ) {
        throw invalidField(
          field,
          'MISMATCH',
          'Fatura, işlemin carisi, yönü veya para birimiyle uyuşmuyor.',
        );
      }
      result.push({ id, rate: await this.rateOf(tx, scope, document) });
    }
    return result;
  }

  /** Tutar sınırlarını veritabanı tetikleyicisi, belgeyi kilitleyerek denetler. */
  async allocate(
    tx: Transaction,
    scope: CompanyScope,
    journalEntryId: string,
    items: { documentId: string; amount: string }[],
  ): Promise<void> {
    // Sabit sıra, aynı faturaları eşleştiren iki isteğin birbirini kilitlemesini önler.
    for (const item of [...items].sort((a, b) => a.documentId.localeCompare(b.documentId))) {
      await withJournalRules(
        tx.insert(paymentAllocations).values({
          tenantId: scope.tenantId,
          companyId: scope.companyId,
          journalEntryId,
          ...item,
        }),
      );
    }
  }

  /** Daha önce girilmiş cari hareketini (çek, avans, elle fiş) faturaya mahsup eder. */
  async match(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    input: CreateAllocationInput,
  ): Promise<void> {
    const [row] = await this.select(tx, scope, eq(financialDocuments.id, id));
    if (!row) throw notFound();
    const candidates = await this.matchable(tx, scope, row.document, input.journalEntryId);
    if (candidates.length === 0) {
      throw invalidField(
        'journalEntryId',
        'NOT_FOUND',
        'Bu faturayla eşleştirilebilecek işlem bulunamadı.',
      );
    }
    await this.allocate(tx, scope, input.journalEntryId, [
      { documentId: id, amount: input.amount },
    ]);
    await this.record(tx, scope, 'document.allocated', id, { ...input });
  }

  async unmatch(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    allocationId: string,
  ): Promise<void> {
    const [row] = await tx
      .delete(paymentAllocations)
      .where(
        and(
          eq(paymentAllocations.tenantId, scope.tenantId),
          eq(paymentAllocations.companyId, scope.companyId),
          eq(paymentAllocations.documentId, id),
          eq(paymentAllocations.id, allocationId),
        ),
      )
      .returning();
    if (!row) throw notFound();
    await this.record(tx, scope, 'document.allocation_removed', id, {
      journalEntryId: row.journalEntryId,
      amount: row.amount,
    });
  }

  // --- Fişin yaşam döngüsü (EntrySourceHandler) ---

  async posted(): Promise<void> {
    // Durum fişten okunur; ayrıca yazılacak bir şey yoktur.
  }

  async reversed(tx: Transaction, scope: CompanyScope, entry: EntryRow): Promise<void> {
    // Eşleştirme de aynı fişi kilitler; arada yeni tahsilat bağlanamaz.
    await tx
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.tenantId, scope.tenantId),
          eq(journalEntries.companyId, scope.companyId),
          eq(journalEntries.id, entry.id),
        ),
      )
      .for('no key update');
    const [allocation] = await tx
      .select({ id: activeAllocations.id })
      .from(activeAllocations)
      .innerJoin(financialDocuments, eq(financialDocuments.id, activeAllocations.documentId))
      .where(and(this.own(scope), eq(financialDocuments.journalEntryId, entry.id)))
      .limit(1);
    if (allocation) {
      throw new AppException(
        409,
        'DOCUMENT_HAS_PAYMENTS',
        'Bu faturayla eşleşen tahsilat veya ödeme var. Önce eşleştirmeyi kaldırın.',
      );
    }
  }

  async deleting(tx: Transaction, scope: CompanyScope, entry: EntryRow): Promise<void> {
    const [document] = await tx
      .select({ id: financialDocuments.id })
      .from(financialDocuments)
      .where(and(this.own(scope), eq(financialDocuments.journalEntryId, entry.id)));
    if (!document) throw notFound();
    await tx
      .delete(financialDocumentLines)
      .where(
        and(
          eq(financialDocumentLines.tenantId, scope.tenantId),
          eq(financialDocumentLines.companyId, scope.companyId),
          eq(financialDocumentLines.documentId, document.id),
        ),
      );
    await tx
      .delete(financialDocuments)
      .where(and(this.own(scope), eq(financialDocuments.id, document.id)));
  }

  // --- Yardımcılar ---

  /** Aynı carinin eş zamanlı belge girişleri sıraya girer; mükerrer denetimi böyle güvenlidir. */
  private async lockCard(tx: Transaction, scope: CompanyScope, id: string) {
    // Kilit işlem bitene kadar sürer; hatırlanan kart bu sırada değişemez.
    const [card] = await remembered(tx, ['lockCard', scope.companyId, id], async () =>
      tx
        .select()
        .from(counterparties)
        .where(
          and(
            eq(counterparties.tenantId, scope.tenantId),
            eq(counterparties.companyId, scope.companyId),
            eq(counterparties.id, id),
          ),
        )
        .for('no key update'),
    );
    if (!card) throw invalidField('counterpartyId', 'NOT_FOUND', 'Cari kart bulunamadı.');
    if (!card.isActive) {
      throw invalidField('counterpartyId', 'INACTIVE', 'Pasif cari kartla belge girilemez.');
    }
    return card;
  }

  private async assertUnique(
    tx: Transaction,
    scope: CompanyScope,
    { direction, counterpartyId, documentNo }: CreateDocumentInput,
  ): Promise<void> {
    // Durum, yalnızca numarası tutan birkaç belge için hesaplanır.
    const sameNumber = await tx
      .select({ id: financialDocuments.id })
      .from(financialDocuments)
      .where(
        and(
          this.own(scope),
          eq(financialDocuments.direction, direction),
          eq(financialDocuments.documentType, 'INVOICE'),
          eq(financialDocuments.counterpartyId, counterpartyId as string),
          sql`upper(${financialDocuments.documentNo}) = upper(${documentNo})`,
        ),
      );
    if (sameNumber.length === 0) return;
    const [existing] = await tx
      .select({ id: documentStates.documentId })
      .from(documentStates)
      .where(
        and(
          eq(documentStates.tenantId, scope.tenantId),
          eq(documentStates.companyId, scope.companyId),
          inArray(
            documentStates.documentId,
            sameNumber.map(({ id }) => id),
          ),
          ne(documentStates.status, 'REVERSED'),
        ),
      )
      .limit(1);
    if (existing) {
      throw new AppException(
        409,
        'DOCUMENT_ALREADY_EXISTS',
        'Bu cari için aynı numaralı fatura zaten kayıtlı.',
        [{ field: 'documentNo', issue: 'DUPLICATE' }],
      );
    }
  }

  private async taxRatesFor(
    tx: Transaction,
    scope: CompanyScope,
    { documentDate, lines }: CreateDocumentInput,
  ): Promise<(TaxRate | null)[]> {
    if (lines.every(({ taxCode }) => taxCode === null)) return lines.map(() => null);
    const rates = await remembered(tx, ['taxRates', scope.companyId, documentDate], () =>
      this.taxes.find(tx, scope, documentDate),
    );
    return lines.map(({ taxCode }, index) => {
      if (taxCode === null) return null;
      const rate = rates.find(({ code }) => code === taxCode);
      if (!rate) {
        throw invalidField(
          `lines.${index}.taxCode`,
          'NOT_FOUND',
          'Belge tarihinde geçerli bir KDV oranı bulunamadı.',
        );
      }
      return rate;
    });
  }

  private async assertAccounts(
    tx: Transaction,
    scope: CompanyScope,
    { direction, lines }: CreateDocumentInput,
  ): Promise<void> {
    const ids = [...new Set(lines.map(({ accountId }) => accountId))].sort();
    const rows = await remembered(tx, ['documentAccounts', scope.companyId, ids], async () =>
      tx
        .select({ id: accounts.id, code: accounts.code, type: accounts.type })
        .from(accounts)
        .where(
          and(
            eq(accounts.tenantId, scope.tenantId),
            eq(accounts.companyId, scope.companyId),
            inArray(accounts.id, ids),
          ),
        ),
    );
    lines.forEach(({ accountId }, index) => {
      const account = rows.find(({ id }) => id === accountId);
      if (!account || !isDocumentAccount(direction, account)) {
        throw invalidField(
          `lines.${index}.accountId`,
          account ? 'NOT_ALLOWED' : 'NOT_FOUND',
          account ? `${account.code} hesabı bu belgede kullanılamaz.` : 'Hesap bulunamadı.',
        );
      }
    });
  }

  /** Belgenin fişe yazıldığı kur; bütün belge satırları aynı kurdadır. */
  private async rateOf(tx: Transaction, scope: CompanyScope, document: Row): Promise<LineRate> {
    const [line] = await tx
      .select({
        rate: journalLines.exchangeRate,
        rateDate: journalLines.rateDate,
        rateSource: journalLines.rateSource,
      })
      .from(journalLines)
      .where(
        and(
          eq(journalLines.tenantId, scope.tenantId),
          eq(journalLines.companyId, scope.companyId),
          eq(journalLines.journalEntryId, document.journalEntryId),
          eq(journalLines.lineNo, 1),
        ),
      );
    if (!line) throw new Error('Belgenin fiş satırı bulunamadı');
    return line;
  }

  /**
   * Belgenin carisine, borcu kapatan yönde yazılmış ve henüz eşleşmemiş onaylı hareketler. Kural
   * veritabanındaki `allocatable_amount` ile aynıdır; o her hareket için ayrı çalıştığından binlerce
   * hareketi olan caride saniyeler sürer, burada cari bir kez toplanır.
   */
  private async matchable(
    tx: Transaction,
    scope: CompanyScope,
    document: Row,
    entryId?: string,
  ): Promise<Matchable[]> {
    if (!document.counterpartyId) return [];
    const { rows } = await tx.execute<{
      id: string;
      transaction_date: string;
      description: string;
      available: string;
    }>(sql`
      WITH moved AS MATERIALIZED (
        SELECT l.journal_entry_id AS id,
          sum(${document.direction === 'OUTGOING' ? sql`l.credit` : sql`l.debit`}) AS amount
        FROM journal_lines l
        JOIN accounts a ON a.tenant_id = l.tenant_id AND a.company_id = l.company_id
          AND a.id = l.account_id
        WHERE l.tenant_id = ${scope.tenantId} AND l.company_id = ${scope.companyId}
          AND l.counterparty_id = ${document.counterpartyId} AND l.currency = ${document.currency}
          AND split_part(a.code, '.', 1) = ${document.direction === 'OUTGOING' ? '120' : '320'}
          ${entryId ? sql`AND l.journal_entry_id = ${entryId}` : sql``}
        GROUP BY l.journal_entry_id
      ), used AS MATERIALIZED (
        SELECT a.journal_entry_id AS id, sum(a.amount) AS amount
        FROM active_allocations a
        JOIN financial_documents o ON o.tenant_id = a.tenant_id AND o.company_id = a.company_id
          AND o.id = a.document_id
        WHERE a.tenant_id = ${scope.tenantId} AND a.company_id = ${scope.companyId}
          AND o.counterparty_id = ${document.counterpartyId}
          AND o.direction = ${document.direction} AND o.currency = ${document.currency}
        GROUP BY a.journal_entry_id
      ), free AS MATERIALIZED (
        SELECT m.id, m.amount - coalesce(u.amount, 0) AS available
        FROM moved m LEFT JOIN used u ON u.id = m.id
        WHERE m.amount - coalesce(u.amount, 0) > 0
      )
      SELECT e.id, e.transaction_date::text, e.description, f.available::text
      FROM free f
      JOIN journal_entries e ON e.tenant_id = ${scope.tenantId}
        AND e.company_id = ${scope.companyId} AND e.id = f.id
      LEFT JOIN cheques_notes c ON e.source_type = 'CHEQUE' AND c.tenant_id = e.tenant_id
        AND c.company_id = e.company_id AND c.id = e.source_id
      WHERE e.status = 'POSTED' AND e.source_type NOT IN ('DOCUMENT', 'REVERSAL')
        AND (c.id IS NULL OR c.status NOT IN ('BOUNCED', 'RETURNED'))
        AND NOT EXISTS (SELECT 1 FROM journal_entries r
                        WHERE r.tenant_id = e.tenant_id AND r.company_id = e.company_id
                          AND r.reversal_of_id = e.id AND r.status = 'POSTED')
        AND NOT EXISTS (SELECT 1 FROM payment_allocations p
                        WHERE p.tenant_id = e.tenant_id AND p.company_id = e.company_id
                          AND p.document_id = ${document.id} AND p.journal_entry_id = e.id)
      ORDER BY e.transaction_date DESC, e.id DESC
      LIMIT ${MAX_MATCHABLE}`);
    return rows.map((row) => ({
      journalEntryId: row.id,
      transactionDate: row.transaction_date,
      description: row.description,
      available: toMoneyString(roundMoney(row.available, 4)),
    }));
  }

  private select(tx: Transaction, scope: CompanyScope, where: SQL | undefined) {
    return tx
      .select({
        document: financialDocuments,
        status: documentStates.status,
        openAmount: documentStates.openAmount,
        counterpartyName: counterparties.name,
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
      .leftJoin(
        counterparties,
        and(
          eq(counterparties.tenantId, financialDocuments.tenantId),
          eq(counterparties.companyId, financialDocuments.companyId),
          eq(counterparties.id, financialDocuments.counterpartyId),
        ),
      )
      .where(and(this.own(scope), where))
      .$dynamic();
  }

  private entryJoin(table: typeof paymentAllocations) {
    return and(
      eq(journalEntries.tenantId, table.tenantId),
      eq(journalEntries.companyId, table.companyId),
      eq(journalEntries.id, table.journalEntryId),
    );
  }

  private own(scope: CompanyScope) {
    return and(
      eq(financialDocuments.tenantId, scope.tenantId),
      eq(financialDocuments.companyId, scope.companyId),
    );
  }

  private record(
    tx: Transaction,
    scope: CompanyScope,
    action: string,
    entityId: string,
    after: Record<string, unknown>,
  ): Promise<void> {
    return this.audit.record(tx, {
      action,
      entityType: 'financial_document',
      entityId,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      after,
    });
  }
}

function toSummary(row: {
  document: Row;
  status: DocumentSummary['status'];
  openAmount: string;
  counterpartyName: string | null;
}): DocumentSummary {
  const { document } = row;
  return {
    id: document.id,
    direction: document.direction,
    documentType: document.documentType,
    documentNo: document.documentNo,
    documentDate: document.documentDate,
    dueDate: document.dueDate,
    counterpartyId: document.counterpartyId,
    counterpartyName: row.counterpartyName,
    currency: document.currency,
    netTotal: document.netTotal,
    vatTotal: document.vatTotal,
    payableTotal: document.payableTotal,
    openAmount: row.openAmount,
    status: row.status,
    journalEntryId: document.journalEntryId,
  };
}
