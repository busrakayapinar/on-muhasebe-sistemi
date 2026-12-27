import { Injectable } from '@nestjs/common';
import {
  type BankLine,
  type BankLineList,
  type BankLineQuery,
  type BankMatchKind,
  createPaymentSchema,
  type Currency,
  hasPermission,
  type IgnoreBankLineInput,
  type MatchBankLineInput,
  money,
  toMoneyString,
  type UnmatchBankLineInput,
} from '@on-muhasebe/shared';
import { and, desc, eq, lt, or, type SQL } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { CursorService } from '../../common/cursor/cursor.service';
import { AppException, forbidden, notFound } from '../../common/errors/app.exception';
import { onConstraint } from '../../common/errors/constraint-error';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  bankLineStates,
  bankMatches,
  bankStatementLines,
  journalEntries,
  treasuryAccounts,
} from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { invalidField, LedgerService } from '../accounting';
import { DocumentService, PaymentService } from '../document';
import { directionOf } from './matching';
import { SuggestionService } from './suggestion.service';

export interface OpenLine {
  id: string;
  treasuryAccountId: string;
  transactionDate: string;
  amount: string;
  description: string;
  currency: string;
}
interface ReceiptInput {
  accountId: string;
  description: string;
  taxCode: string | null;
  vatExemptionReason: string | null;
}

const lineNotOpen = () =>
  new AppException(
    409,
    'BANK_LINE_NOT_OPEN',
    'Bu banka hareketi az önce işlenmiş. Listeyi yenileyin.',
  );

/** Banka hareketlerini deftere bağlar. Her adımı kullanıcı başlatır (ADR-013). */
@Injectable()
export class ReconciliationService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly cursors: CursorService,
    private readonly ledger: LedgerService,
    private readonly documents: DocumentService,
    private readonly payments: PaymentService,
    private readonly suggestions: SuggestionService,
  ) {}

  async list(scope: CompanyScope, query: BankLineQuery): Promise<BankLineList> {
    const { treasuryAccountId, status, limit } = query;
    const filter = ['bank-lines', scope.companyId, treasuryAccountId, status];
    const [date, id] = this.cursors.decode(query.cursor, filter);
    const where = and(
      treasuryAccountId ? eq(bankStatementLines.treasuryAccountId, treasuryAccountId) : undefined,
      status ? eq(bankLineStates.status, status) : undefined,
      date && id
        ? or(
            lt(bankStatementLines.transactionDate, date),
            and(eq(bankStatementLines.transactionDate, date), lt(bankStatementLines.id, id)),
          )
        : undefined,
    );
    return this.database.withTenantContext(scope, async (tx) => {
      const rows = await this.select(tx, scope, where, limit + 1);
      const { data, page } = this.cursors.page(rows, limit, filter, ({ line }) => [
        line.transactionDate,
        line.id,
      ]);
      return { data: await this.present(tx, scope, data), page };
    });
  }

  async match(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    id: string,
    input: MatchBankLineInput,
  ): Promise<BankLine> {
    const line = await this.lockOpen(tx, scope, id);
    const entryId = await this.entryFor(tx, scope, key, line, input);
    await this.link(tx, scope, line, entryId, input.kind);
    return this.find(tx, scope, id);
  }

  /**
   * Önceden var olan fişle bağ yalnızca çözülür. Bu ekrandan oluşturulan fiş ise birlikte geri
   * alınır: taslak silinir, onaylı fişin ters kaydı yazılır.
   */
  async unmatch(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    id: string,
    input: UnmatchBankLineInput,
  ): Promise<BankLine> {
    await this.lock(tx, scope, id);
    const [row] = await this.select(tx, scope, eq(bankStatementLines.id, id), 1);
    if (!row?.match || !row.entry) {
      throw new AppException(409, 'BANK_LINE_NOT_MATCHED', 'Bu banka hareketi eşleşmiş değil.');
    }
    const { match, entry } = row;
    const created = match.kind !== 'ENTRY';
    if (created && entry.status === 'DRAFT') {
      await this.ledger.deleteDraft(tx, scope, entry.id);
    } else {
      if (created) {
        if (!scope.role || !hasPermission(scope.role, 'journal.reverse')) throw forbidden();
        await this.ledger.createReversalEntry(tx, scope, key, entry.id, {
          transactionDate: entry.transactionDate,
          description: `Ters kayıt: ${entry.description}`.slice(0, 300),
          overrideReason: input.overrideReason,
        });
      }
      await tx.delete(bankMatches).where(and(this.ownMatch(scope), eq(bankMatches.id, match.id)));
    }
    await this.record(tx, scope, 'bank_line.unmatched', id, {
      kind: match.kind,
      journalEntryId: entry.id,
      entryStatus: entry.status,
    });
    return this.find(tx, scope, id);
  }

  async ignore(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    { ignored }: IgnoreBankLineInput,
  ): Promise<BankLine> {
    const status = await this.lock(tx, scope, id);
    if (status !== (ignored ? 'OPEN' : 'IGNORED')) throw lineNotOpen();
    await tx
      .update(bankStatementLines)
      .set({ ignoredAt: ignored ? new Date() : null })
      .where(this.byId(scope, id));
    await this.record(tx, scope, ignored ? 'bank_line.ignored' : 'bank_line.reopened', id, {});
    return this.find(tx, scope, id);
  }

  /** Bankadan geçen gelir veya gider için taslak belge; toplamı hareketin tutarıdır. */
  async receiptDraft(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    line: OpenLine,
    { accountId, description, taxCode, vatExemptionReason }: ReceiptInput,
  ): Promise<string> {
    const { entryId } = await this.documents.createDraft(tx, scope, key, {
      direction: directionOf(line.amount),
      documentType: 'RECEIPT',
      documentNo: null,
      documentDate: line.transactionDate,
      transactionDate: null,
      dueDate: null,
      counterpartyId: null,
      currency: line.currency as Currency,
      pricesIncludeVat: true,
      lines: [
        {
          description,
          accountId,
          quantity: '1',
          unitPrice: toMoneyString(money(line.amount).abs()),
          taxCode,
          vatExemptionReason,
        },
      ],
      treasuryAccountId: line.treasuryAccountId,
      overrideReason: null,
    });
    return entryId;
  }

  async lockOpen(tx: Transaction, scope: CompanyScope, id: string): Promise<OpenLine> {
    if ((await this.lock(tx, scope, id)) !== 'OPEN') throw lineNotOpen();
    // Ters kaydı alınmış eski bağ, yenisinin yerini tutmasın.
    await tx.delete(bankMatches).where(and(this.ownMatch(scope), eq(bankMatches.lineId, id)));
    const [row] = await this.select(tx, scope, eq(bankStatementLines.id, id), 1);
    if (!row) throw notFound();
    return { ...row.line, currency: row.currency };
  }

  async link(
    tx: Transaction,
    scope: CompanyScope,
    line: OpenLine,
    journalEntryId: string,
    kind: BankMatchKind,
    ruleRunId: string | null = null,
  ): Promise<void> {
    await onConstraint(
      tx
        .insert(bankMatches)
        .values({
          tenantId: scope.tenantId,
          companyId: scope.companyId,
          lineId: line.id,
          treasuryAccountId: line.treasuryAccountId,
          journalEntryId,
          kind,
          ruleRunId,
          createdBy: scope.userId,
        })
        .execute(),
      (constraint) => ['bank_match_invalid', 'bank_matches_entry'].includes(constraint),
      () =>
        new AppException(
          409,
          'BANK_MATCH_INVALID',
          'Seçilen fiş bu hareketle uyuşmuyor veya başka bir harekete bağlı. Listeyi yenileyin.',
        ),
    );
    await this.record(tx, scope, 'bank_line.matched', line.id, {
      kind,
      journalEntryId,
      ...(ruleRunId ? { ruleRunId } : {}),
    });
  }

  private async entryFor(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    line: OpenLine,
    input: MatchBankLineInput,
  ): Promise<string> {
    if (input.kind === 'ENTRY') {
      const [entry] = await tx
        .select({ id: journalEntries.id })
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.tenantId, scope.tenantId),
            eq(journalEntries.companyId, scope.companyId),
            eq(journalEntries.id, input.journalEntryId),
          ),
        );
      if (!entry) throw invalidField('journalEntryId', 'NOT_FOUND', 'Fiş bulunamadı.');
      return entry.id;
    }
    if (input.kind === 'RECEIPT') {
      const entryId = await this.receiptDraft(tx, scope, key, line, input);
      await this.ledger.postIfAllowed(tx, scope, entryId, input.overrideReason);
      return entryId;
    }
    const payment = createPaymentSchema.safeParse({
      direction: directionOf(line.amount) === 'OUTGOING' ? 'COLLECTION' : 'PAYMENT',
      counterpartyId: input.counterpartyId,
      treasuryAccountId: line.treasuryAccountId,
      amount: toMoneyString(money(line.amount).abs()),
      transactionDate: line.transactionDate,
      description: line.description.slice(0, 300),
      allocations: input.allocations,
      overrideReason: input.overrideReason,
    });
    if (!payment.success) {
      throw invalidField(
        'allocations',
        'EXCEEDS_AMOUNT',
        'Faturalara dağıtılan toplam, hareketin tutarını aşamaz.',
      );
    }
    return this.payments.create(tx, scope, key, payment.data);
  }

  /** Aynı hareketi işleyen iki istek sıraya girer; durum kilitten sonra okunur. */
  private async lock(tx: Transaction, scope: CompanyScope, id: string) {
    const [line] = await tx
      .select({ id: bankStatementLines.id })
      .from(bankStatementLines)
      .where(this.byId(scope, id))
      .for('update');
    if (!line) throw notFound();
    const [state] = await tx
      .select({ status: bankLineStates.status })
      .from(bankLineStates)
      .where(eq(bankLineStates.lineId, id));
    return state?.status;
  }

  private async find(tx: Transaction, scope: CompanyScope, id: string): Promise<BankLine> {
    const [line] = await this.present(
      tx,
      scope,
      await this.select(tx, scope, eq(bankStatementLines.id, id), 1),
    );
    if (!line) throw notFound();
    return line;
  }

  private async present(
    tx: Transaction,
    scope: CompanyScope,
    rows: Awaited<ReturnType<ReconciliationService['select']>>,
  ): Promise<BankLine[]> {
    const suggestions = await this.suggestions.forLines(
      tx,
      scope,
      rows
        .filter(({ status }) => status === 'OPEN')
        .map(({ line, currency }) => ({ ...line, currency })),
    );
    return rows.map(({ line, currency, status, match, entry }) => ({
      id: line.id,
      treasuryAccountId: line.treasuryAccountId,
      transactionDate: line.transactionDate,
      amount: line.amount,
      currency,
      description: line.description,
      reference: line.reference,
      status,
      match:
        match && entry
          ? {
              kind: match.kind,
              journalEntryId: entry.id,
              entryStatus: entry.status,
              entryDescription: entry.description,
            }
          : null,
      suggestions: suggestions.get(line.id) ?? [],
    }));
  }

  private select(tx: Transaction, scope: CompanyScope, where: SQL | undefined, limit: number) {
    return tx
      .select({
        line: bankStatementLines,
        currency: treasuryAccounts.currency,
        status: bankLineStates.status,
        match: bankMatches,
        entry: journalEntries,
      })
      .from(bankStatementLines)
      .innerJoin(
        bankLineStates,
        and(
          eq(bankLineStates.tenantId, bankStatementLines.tenantId),
          eq(bankLineStates.companyId, bankStatementLines.companyId),
          eq(bankLineStates.lineId, bankStatementLines.id),
        ),
      )
      .innerJoin(treasuryAccounts, eq(treasuryAccounts.id, bankStatementLines.treasuryAccountId))
      .leftJoin(bankMatches, eq(bankMatches.id, bankLineStates.matchId))
      .leftJoin(journalEntries, eq(journalEntries.id, bankMatches.journalEntryId))
      .where(and(this.own(scope), where))
      .orderBy(desc(bankStatementLines.transactionDate), desc(bankStatementLines.id))
      .limit(limit);
  }

  private own(scope: CompanyScope) {
    return and(
      eq(bankStatementLines.tenantId, scope.tenantId),
      eq(bankStatementLines.companyId, scope.companyId),
    );
  }

  private byId(scope: CompanyScope, id: string) {
    return and(this.own(scope), eq(bankStatementLines.id, id));
  }

  private ownMatch(scope: CompanyScope) {
    return and(
      eq(bankMatches.tenantId, scope.tenantId),
      eq(bankMatches.companyId, scope.companyId),
    );
  }

  private record(
    tx: Transaction,
    scope: CompanyScope,
    action: string,
    entityId: string,
    after: Record<string, unknown>,
  ) {
    return this.audit.record(tx, {
      action,
      entityType: 'bank_line',
      entityId,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      after,
    });
  }
}
