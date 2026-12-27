import { Injectable, OnModuleInit } from '@nestjs/common';
import {
  type CreatePaymentInput,
  type DocumentDirection,
  money,
  type Money,
  type PaymentDirection,
  sumMoney,
} from '@on-muhasebe/shared';
import { and, eq } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { counterparties, paymentAllocations } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import {
  type EntryRow,
  type EntrySourceHandler,
  invalidField,
  LedgerService,
  type LineDraft,
  type LineRate,
} from '../accounting';
import { TreasuryService } from '../treasury';
import { CARD_CODES, DocumentService } from './document.service';

const SETTLES: Record<PaymentDirection, DocumentDirection> = {
  COLLECTION: 'OUTGOING',
  PAYMENT: 'INCOMING',
};
/** Fiş açıklaması; muhasebe kaydı Türkçe tutulur. */
const LABELS: Record<PaymentDirection, string> = { COLLECTION: 'Tahsilat', PAYMENT: 'Ödeme' };

/** Cari hesaba mahsuben nakit/banka tahsilatı ve ödemesi. */
@Injectable()
export class PaymentService implements OnModuleInit, EntrySourceHandler {
  constructor(
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly treasury: TreasuryService,
    private readonly documents: DocumentService,
  ) {}

  onModuleInit(): void {
    this.ledger.registerSource('PAYMENT', this);
  }

  /** Fişin kimliğini döner. Eşleşen kısım faturanın kuruyla, kalanı işlem günü kuruyla kapanır. */
  async create(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    input: CreatePaymentInput,
  ): Promise<string> {
    const { direction, counterpartyId, amount, transactionDate, allocations } = input;
    const cash = await this.treasury.active(
      tx,
      scope,
      input.treasuryAccountId,
      'treasuryAccountId',
    );
    const [card] = await tx
      .select({ name: counterparties.name })
      .from(counterparties)
      .where(
        and(
          eq(counterparties.tenantId, scope.tenantId),
          eq(counterparties.companyId, scope.companyId),
          eq(counterparties.id, counterpartyId),
        ),
      );
    if (!card) throw invalidField('counterpartyId', 'NOT_FOUND', 'Cari kart bulunamadı.');
    const settles = SETTLES[direction];
    const documents = await this.documents.openDocuments(
      tx,
      scope,
      { counterpartyId, currency: cash.currency, direction: settles },
      allocations.map(({ documentId }) => documentId),
    );
    const today = await this.ledger.rateFor(tx, scope, cash.currency, transactionDate);

    // Aynı kurdaki parçalar tek satırda toplanır; ana para biriminde her zaman tek satır oluşur.
    const parts = new Map<string, { rate: LineRate; amount: Money }>();
    const add = (rate: LineRate, value: Money) => {
      if (value.isZero()) return;
      const id = money(rate.rate).toString();
      const part = parts.get(id);
      parts.set(id, { rate: part?.rate ?? rate, amount: value.plus(part?.amount ?? 0) });
    };
    documents.forEach(({ rate }, index) => add(rate, money(allocations[index]?.amount ?? '0')));
    add(today, money(amount).minus(sumMoney(allocations.map((item) => item.amount))));

    const accountId = await this.ledger.accountByCode(tx, scope, CARD_CODES[settles]);
    const incoming = direction === 'COLLECTION';
    const { currency } = cash;
    const lines: LineDraft[] = [
      {
        ...today,
        accountId: cash.accountId,
        side: incoming ? 'DEBIT' : 'CREDIT',
        amount,
        currency,
      },
      ...[...parts.values()].map((part): LineDraft => ({
        ...part.rate,
        accountId,
        counterpartyId,
        side: incoming ? 'CREDIT' : 'DEBIT',
        amount: part.amount,
        currency,
      })),
    ];
    const entry = await this.ledger.createDraft(tx, scope, key, {
      transactionDate,
      description: input.description || `${LABELS[direction]}: ${card.name}`.slice(0, 300),
      sourceType: 'PAYMENT',
      sourceId: counterpartyId,
      lines: await this.treasury.withFxDifference(tx, scope, transactionDate, lines),
    });
    await this.documents.allocate(tx, scope, entry.id, allocations);
    await this.audit.record(tx, {
      action: 'payment.created',
      entityType: 'journal_entry',
      entityId: entry.id,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      after: { direction, amount, currency, allocations },
    });
    await this.ledger.postIfAllowed(tx, scope, entry.id, input.overrideReason);
    return entry.id;
  }

  async posted(): Promise<void> {
    // Eşleştirme taslakta kurulmuştur; onay onu değiştirmez.
  }

  async reversed(): Promise<void> {
    // Ters kaydı alınan işlemin eşleştirmesi kendiliğinden geçersiz sayılır (active_allocations).
  }

  async deleting(tx: Transaction, scope: CompanyScope, entry: EntryRow): Promise<void> {
    await tx
      .delete(paymentAllocations)
      .where(
        and(
          eq(paymentAllocations.tenantId, scope.tenantId),
          eq(paymentAllocations.companyId, scope.companyId),
          eq(paymentAllocations.journalEntryId, entry.id),
        ),
      );
  }
}
