import { Injectable, OnModuleInit } from '@nestjs/common';
import {
  type ChangeChequeStatusInput,
  type Cheque,
  type ChequeDirection,
  type ChequeList,
  type ChequeQuery,
  type ChequeStatus,
  type ChequeType,
  type CreateChequeInput,
  nextChequeStatuses,
} from '@on-muhasebe/shared';
import { and, asc, count, desc, eq, gt, gte, inArray, lte, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { AppException, notFound } from '../../common/errors/app.exception';
import { pageInfo, pageOffset } from '../../common/pagination';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  chequeMovements,
  chequesNotes,
  counterparties,
  journalEntries,
} from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import {
  type EntryRow,
  type EntrySourceHandler,
  invalidField,
  JournalReader,
  LedgerService,
  type LineDraft,
  type LineRate,
  withJournalRules,
} from '../accounting';
import { TreasuryService } from './treasury.service';

type Row = typeof chequesNotes.$inferSelect;
type Side = Pick<LineDraft, 'accountId' | 'counterpartyId'>;

const RECEIVABLE = '120';
const PAYABLE = '320';
/** Çek veya senedin elde ya da ödenmemiş durduğu hesap. */
const PORTFOLIO_CODES: Record<ChequeDirection, Record<ChequeType, string>> = {
  INCOMING: { CHEQUE: '101', PROMISSORY_NOTE: '121' },
  OUTGOING: { CHEQUE: '103', PROMISSORY_NOTE: '321' },
};
const TYPE_LABELS: Record<ChequeType, string> = { CHEQUE: 'Çek', PROMISSORY_NOTE: 'Senet' };
/** Fiş açıklaması; muhasebe kaydı Türkçe tutulur. */
const ACTION_LABELS: Record<ChequeStatus, string> = {
  PORTFOLIO: 'kaydı',
  COLLECTED: 'tahsili',
  PAID: 'ödemesi',
  ENDORSED: 'cirosu',
  BOUNCED: 'karşılıksız',
  RETURNED: 'iadesi',
};

const endorsee = alias(counterparties, 'endorsee');

/**
 * Çek/senet portföyü. Her durum değişikliği bir fiştir; durum fiş onaylanınca uygulanır ve fiş
 * ters çevrilince geri alınır. [UZMAN ONAYI] Karşılıksız çekin 120'ye dönmesi doğrulanmalı.
 */
@Injectable()
export class ChequeService implements OnModuleInit, EntrySourceHandler {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly journal: JournalReader,
    private readonly treasury: TreasuryService,
  ) {}

  onModuleInit(): void {
    this.ledger.registerSource('CHEQUE', this);
  }

  async list(scope: CompanyScope, query: ChequeQuery): Promise<ChequeList> {
    const where = and(
      this.own(scope),
      query.direction ? eq(chequesNotes.direction, query.direction) : undefined,
      query.status ? eq(chequesNotes.status, query.status) : undefined,
      query.dueFrom ? gte(chequesNotes.dueDate, query.dueFrom) : undefined,
      query.dueTo ? lte(chequesNotes.dueDate, query.dueTo) : undefined,
    );
    return this.database.withTenantContext(scope, async (tx) => {
      const [total] = await tx.select({ value: count() }).from(chequesNotes).where(where);
      return {
        data: await this.select(tx, scope, where, query),
        page: pageInfo(query, total?.value ?? 0),
      };
    });
  }

  async register(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    { overrideReason, ...input }: CreateChequeInput,
  ): Promise<Cheque> {
    await this.assertCard(tx, scope, input.counterpartyId);
    const [cheque] = await tx
      .insert(chequesNotes)
      .values({ ...input, tenantId: scope.tenantId, companyId: scope.companyId })
      .returning();
    if (!cheque) throw new Error('Çek kaydedilemedi');
    const portfolio = await this.portfolio(tx, scope, cheque);
    const card = await this.card(tx, scope, cheque, cheque.counterpartyId);
    const rate = await this.ledger.rateFor(tx, scope, cheque.currency, cheque.issueDate);
    const incoming = cheque.direction === 'INCOMING';
    await this.move(tx, scope, key, cheque, {
      seq: 1,
      fromStatus: null,
      toStatus: 'PORTFOLIO',
      endorsedTo: null,
      date: cheque.issueDate,
      overrideReason,
      lines: incoming
        ? this.pair(cheque, rate, portfolio, card)
        : this.pair(cheque, rate, card, portfolio),
    });
    return this.one(tx, scope, cheque.id);
  }

  async changeStatus(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    id: string,
    input: ChangeChequeStatusInput,
  ): Promise<Cheque> {
    const cheque = await this.lock(tx, scope, id);
    if (cheque.version !== input.version) {
      throw new AppException(
        409,
        'VERSION_CONFLICT',
        'Kayıt başkası tarafından değiştirilmiş. Sayfayı yenileyin.',
      );
    }
    const movements = await this.movements(tx, scope, id);
    if (movements.some(({ entryStatus }) => entryStatus === 'DRAFT')) {
      throw new AppException(
        409,
        'CHEQUE_PENDING_APPROVAL',
        'Bu çek/senet için onay bekleyen bir fiş var. Önce o fişi onaylayın veya silin.',
      );
    }
    if (!nextChequeStatuses(cheque.direction, cheque.status).includes(input.status)) {
      throw new AppException(
        409,
        'CHEQUE_TRANSITION_INVALID',
        'Çek/senet bu durumdan istenen duruma geçirilemez.',
      );
    }
    if (input.transactionDate < cheque.issueDate) {
      throw invalidField(
        'transactionDate',
        'BEFORE_ISSUE',
        'İşlem tarihi, çekin alındığı tarihten önce olamaz.',
      );
    }
    await this.move(tx, scope, key, cheque, {
      seq: (movements.at(-1)?.seq ?? 0) + 1,
      fromStatus: cheque.status,
      toStatus: input.status,
      endorsedTo: input.endorsedToCounterpartyId,
      date: input.transactionDate,
      overrideReason: input.overrideReason,
      lines: await this.linesFor(tx, scope, cheque, input, movements[0]?.entryId ?? ''),
    });
    return this.one(tx, scope, id);
  }

  // --- Fişin yaşam döngüsü (EntrySourceHandler) ---

  async posted(tx: Transaction, scope: CompanyScope, entry: EntryRow): Promise<void> {
    const movement = await this.movementOf(tx, scope, entry);
    // İlk kayıt zaten portföyde başlar.
    if (movement.fromStatus === null) return;
    await this.setStatus(tx, scope, movement.chequeId, movement.toStatus, {
      endorsedTo: movement.endorsedToCounterpartyId ?? undefined,
    });
  }

  async reversed(tx: Transaction, scope: CompanyScope, entry: EntryRow): Promise<void> {
    const movement = await this.movementOf(tx, scope, entry);
    await this.lock(tx, scope, movement.chequeId);
    const later = await tx
      .select({ entryId: chequeMovements.journalEntryId })
      .from(chequeMovements)
      .where(
        and(
          this.ownMovements(scope),
          eq(chequeMovements.chequeId, movement.chequeId),
          gt(chequeMovements.seq, movement.seq),
        ),
      );
    const undone =
      later.length === 0
        ? []
        : await tx
            .select({ id: journalEntries.reversalOfId })
            .from(journalEntries)
            .where(
              and(
                eq(journalEntries.tenantId, scope.tenantId),
                eq(journalEntries.companyId, scope.companyId),
                inArray(
                  journalEntries.reversalOfId,
                  later.map(({ entryId }) => entryId),
                ),
              ),
            );
    if (undone.length < later.length) {
      throw new AppException(
        409,
        'CHEQUE_HAS_LATER_MOVEMENT',
        'Bu çek/senedin daha sonraki bir işlemi var. Önce son işlemi geri alın.',
      );
    }
    // İlk kaydın geri alınması çeki portföyden çıkarır.
    await this.setStatus(tx, scope, movement.chequeId, movement.fromStatus ?? 'RETURNED', {
      endorsedTo: movement.toStatus === 'ENDORSED' ? null : undefined,
    });
  }

  async deleting(tx: Transaction, scope: CompanyScope, entry: EntryRow): Promise<void> {
    const movement = await this.movementOf(tx, scope, entry);
    await tx
      .delete(chequeMovements)
      .where(and(this.ownMovements(scope), eq(chequeMovements.id, movement.id)));
    if (movement.fromStatus === null) {
      await tx
        .delete(chequesNotes)
        .where(and(this.own(scope), eq(chequesNotes.id, movement.chequeId)));
    }
  }

  // --- Fiş satırları ---

  private async linesFor(
    tx: Transaction,
    scope: CompanyScope,
    cheque: Row,
    input: ChangeChequeStatusInput,
    registrationId: string,
  ): Promise<LineDraft[]> {
    const portfolio = await this.portfolio(tx, scope, cheque);
    // Portföy hesabı, kayıt kuruyla açıldığı için aynı kurla kapanır.
    const registered = (await this.journal.lines(tx, scope, registrationId)).find(
      ({ accountId }) => accountId === portfolio.accountId,
    );
    if (!registered) throw new Error('Çekin kayıt fişi bulunamadı');
    const rate: LineRate = {
      rate: registered.exchangeRate,
      rateDate: registered.rateDate,
      rateSource: registered.rateSource,
    };
    const incoming = cheque.direction === 'INCOMING';
    const card = await this.card(tx, scope, cheque, cheque.counterpartyId);

    if (input.treasuryAccountId !== null) {
      const treasury = await this.treasury.active(
        tx,
        scope,
        input.treasuryAccountId,
        'treasuryAccountId',
      );
      if (treasury.currency !== cheque.currency) {
        throw invalidField(
          'treasuryAccountId',
          'CURRENCY_MISMATCH',
          `Çek/senetle aynı para biriminde (${cheque.currency}) bir hesap seçin.`,
        );
      }
      const current = await this.ledger.rateFor(tx, scope, cheque.currency, input.transactionDate);
      const cash = this.line(cheque, current, { accountId: treasury.accountId });
      const closing = this.line(cheque, rate, portfolio);
      return this.treasury.withFxDifference(
        tx,
        scope,
        input.transactionDate,
        incoming
          ? [
              { ...cash, side: 'DEBIT' },
              { ...closing, side: 'CREDIT' },
            ]
          : [
              { ...closing, side: 'DEBIT' },
              { ...cash, side: 'CREDIT' },
            ],
      );
    }
    if (input.endorsedToCounterpartyId !== null) {
      if (input.endorsedToCounterpartyId === cheque.counterpartyId) {
        throw invalidField(
          'endorsedToCounterpartyId',
          'SAME_COUNTERPARTY',
          'Çek, alındığı kişiye ciro edilmez; iade olarak kaydedin.',
        );
      }
      const target = {
        accountId: await this.ledger.accountByCode(tx, scope, PAYABLE),
        counterpartyId: input.endorsedToCounterpartyId,
      };
      return this.pair(cheque, rate, target, portfolio);
    }
    // İade veya karşılıksız: borç ilişkisi yeniden açılır.
    if (!incoming) return this.pair(cheque, rate, portfolio, card);
    if (cheque.status === 'ENDORSED') {
      return this.pair(cheque, rate, card, {
        accountId: await this.ledger.accountByCode(tx, scope, PAYABLE),
        counterpartyId: cheque.endorsedToCounterpartyId,
      });
    }
    return this.pair(cheque, rate, card, portfolio);
  }

  private line(cheque: Row, rate: LineRate, side: Side): Omit<LineDraft, 'side'> {
    return { ...side, ...rate, amount: cheque.amount, currency: cheque.currency };
  }

  private pair(cheque: Row, rate: LineRate, debit: Side, credit: Side): LineDraft[] {
    return [
      { ...this.line(cheque, rate, debit), side: 'DEBIT' },
      { ...this.line(cheque, rate, credit), side: 'CREDIT' },
    ];
  }

  private async portfolio(tx: Transaction, scope: CompanyScope, cheque: Row): Promise<Side> {
    const code = PORTFOLIO_CODES[cheque.direction][cheque.type];
    return { accountId: await this.ledger.accountByCode(tx, scope, code) };
  }

  private async card(
    tx: Transaction,
    scope: CompanyScope,
    { direction }: Row,
    counterpartyId: string,
  ): Promise<Side> {
    const code = direction === 'INCOMING' ? RECEIVABLE : PAYABLE;
    return { accountId: await this.ledger.accountByCode(tx, scope, code), counterpartyId };
  }

  /** Yabancı anahtar hatası (500) yerine anlaşılır yanıt; başka şirketin kartı da "yok"tur. */
  private async assertCard(tx: Transaction, scope: CompanyScope, id: string): Promise<void> {
    const [card] = await tx
      .select({ id: counterparties.id })
      .from(counterparties)
      .where(
        and(
          eq(counterparties.tenantId, scope.tenantId),
          eq(counterparties.companyId, scope.companyId),
          eq(counterparties.id, id),
        ),
      );
    if (!card) throw invalidField('counterpartyId', 'NOT_FOUND', 'Cari kart bulunamadı.');
  }

  // --- Kayıt ---

  private async move(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    cheque: Row,
    movement: {
      seq: number;
      fromStatus: ChequeStatus | null;
      toStatus: ChequeStatus;
      endorsedTo: string | null;
      date: string;
      overrideReason: string | null;
      lines: LineDraft[];
    },
  ): Promise<void> {
    const entry = await this.ledger.createDraft(tx, scope, key, {
      transactionDate: movement.date,
      dueDate: cheque.dueDate,
      description: `${TYPE_LABELS[cheque.type]} ${ACTION_LABELS[movement.toStatus]}: ${cheque.serialNo}`,
      sourceType: 'CHEQUE',
      sourceId: cheque.id,
      lines: movement.lines,
    });
    await tx.insert(chequeMovements).values({
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      chequeId: cheque.id,
      seq: movement.seq,
      fromStatus: movement.fromStatus,
      toStatus: movement.toStatus,
      endorsedToCounterpartyId: movement.endorsedTo,
      journalEntryId: entry.id,
    });
    await this.audit.record(tx, {
      action: movement.fromStatus === null ? 'cheque.registered' : 'cheque.status_requested',
      entityType: 'cheque',
      entityId: cheque.id,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      before: { status: movement.fromStatus },
      after: { status: movement.toStatus, journalEntryId: entry.id },
    });
    await this.ledger.postIfAllowed(tx, scope, entry.id, movement.overrideReason);
  }

  private async setStatus(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    status: ChequeStatus,
    { endorsedTo }: { endorsedTo: string | null | undefined },
  ): Promise<void> {
    // Çek yeniden geçerli olurken eski fatura eşleştirmesi fazla kalıyorsa veritabanı reddeder.
    await withJournalRules(
      tx
        .update(chequesNotes)
        .set({
          status,
          version: sql`${chequesNotes.version} + 1`,
          ...(endorsedTo === undefined ? {} : { endorsedToCounterpartyId: endorsedTo }),
        })
        .where(and(this.own(scope), eq(chequesNotes.id, id))),
    );
  }

  private async lock(tx: Transaction, scope: CompanyScope, id: string): Promise<Row> {
    const [row] = await tx
      .select()
      .from(chequesNotes)
      .where(and(this.own(scope), eq(chequesNotes.id, id)))
      .for('update');
    if (!row) throw notFound();
    return row;
  }

  private movements(tx: Transaction, scope: CompanyScope, chequeId: string) {
    return tx
      .select({
        seq: chequeMovements.seq,
        entryId: chequeMovements.journalEntryId,
        entryStatus: journalEntries.status,
      })
      .from(chequeMovements)
      .innerJoin(journalEntries, this.entryJoin())
      .where(and(this.ownMovements(scope), eq(chequeMovements.chequeId, chequeId)))
      .orderBy(asc(chequeMovements.seq));
  }

  private async movementOf(tx: Transaction, scope: CompanyScope, entry: EntryRow) {
    const [row] = await tx
      .select()
      .from(chequeMovements)
      .where(and(this.ownMovements(scope), eq(chequeMovements.journalEntryId, entry.id)));
    if (!row) throw new Error('Fişin çek hareketi bulunamadı');
    return row;
  }

  private async one(tx: Transaction, scope: CompanyScope, id: string): Promise<Cheque> {
    const where = and(this.own(scope), eq(chequesNotes.id, id));
    const [cheque] = await this.select(tx, scope, where, { page: 1, pageSize: 1 });
    if (!cheque) throw notFound();
    return cheque;
  }

  private async select(
    tx: Transaction,
    scope: CompanyScope,
    where: SQL | undefined,
    page: { page: number; pageSize: number },
  ): Promise<Cheque[]> {
    const rows = await tx
      .select({ cheque: chequesNotes, name: counterparties.name, endorseeName: endorsee.name })
      .from(chequesNotes)
      .innerJoin(
        counterparties,
        and(
          eq(counterparties.tenantId, chequesNotes.tenantId),
          eq(counterparties.companyId, chequesNotes.companyId),
          eq(counterparties.id, chequesNotes.counterpartyId),
        ),
      )
      .leftJoin(
        endorsee,
        and(
          eq(endorsee.tenantId, chequesNotes.tenantId),
          eq(endorsee.companyId, chequesNotes.companyId),
          eq(endorsee.id, chequesNotes.endorsedToCounterpartyId),
        ),
      )
      .where(where)
      .orderBy(asc(chequesNotes.dueDate), asc(chequesNotes.id))
      .limit(page.pageSize)
      .offset(pageOffset(page));
    const ids = rows.map(({ cheque }) => cheque.id);
    const pending =
      ids.length === 0
        ? []
        : await tx
            .select({ chequeId: chequeMovements.chequeId, status: chequeMovements.toStatus })
            .from(chequeMovements)
            .innerJoin(journalEntries, this.entryJoin())
            .where(
              and(
                this.ownMovements(scope),
                eq(journalEntries.status, 'DRAFT'),
                inArray(chequeMovements.chequeId, ids),
              ),
            )
            .orderBy(desc(chequeMovements.seq));
    return rows.map(({ cheque, name, endorseeName }) => ({
      id: cheque.id,
      type: cheque.type,
      direction: cheque.direction,
      serialNo: cheque.serialNo,
      bankName: cheque.bankName,
      counterpartyId: cheque.counterpartyId,
      counterpartyName: name,
      endorsedToCounterpartyId: cheque.endorsedToCounterpartyId,
      endorsedToCounterpartyName: endorseeName,
      issueDate: cheque.issueDate,
      dueDate: cheque.dueDate,
      amount: cheque.amount,
      currency: cheque.currency,
      status: cheque.status,
      pendingStatus: pending.find(({ chequeId }) => chequeId === cheque.id)?.status ?? null,
      version: cheque.version,
    }));
  }

  private entryJoin() {
    return and(
      eq(journalEntries.tenantId, chequeMovements.tenantId),
      eq(journalEntries.companyId, chequeMovements.companyId),
      eq(journalEntries.id, chequeMovements.journalEntryId),
    );
  }

  private own(scope: CompanyScope) {
    return and(
      eq(chequesNotes.tenantId, scope.tenantId),
      eq(chequesNotes.companyId, scope.companyId),
    );
  }

  private ownMovements(scope: CompanyScope) {
    return and(
      eq(chequeMovements.tenantId, scope.tenantId),
      eq(chequeMovements.companyId, scope.companyId),
    );
  }
}
