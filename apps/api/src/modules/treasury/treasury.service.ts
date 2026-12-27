import { Injectable } from '@nestjs/common';
import {
  type CreateTransferInput,
  type CreateTreasuryAccountInput,
  type MoneyInput,
  toBaseAmount,
  toMoneyString,
  type TreasuryAccount,
  type TreasuryAccountType,
  type UpdateTreasuryAccountInput,
  money,
} from '@on-muhasebe/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { AppException, notFound } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { accounts, treasuryAccounts } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import {
  AccountService,
  invalidField,
  JournalReader,
  LedgerService,
  type LineDraft,
  type LineRate,
} from '../accounting';

export type TreasuryRow = typeof treasuryAccounts.$inferSelect;

/** [UZMAN ONAYI] POS alacağının 108 altında izlenmesi mali müşavirle doğrulanmalı. */
const PARENT_CODES: Record<TreasuryAccountType, string> = { CASH: '100', BANK: '102', POS: '108' };
const FX_GAIN = '646';
const FX_LOSS = '656';

const editable = ({ name, bankName, iban, isActive }: TreasuryRow) => ({
  name,
  bankName,
  iban,
  isActive,
});

@Injectable()
export class TreasuryService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly accounts: AccountService,
    private readonly ledger: LedgerService,
    private readonly journal: JournalReader,
  ) {}

  async list(scope: CompanyScope): Promise<{ data: TreasuryAccount[] }> {
    return this.database.withTenantContext(scope, async (tx) => ({
      data: await this.select(tx, scope),
    }));
  }

  /** Her kasa/banka kendi alt hesabıyla açılır; bakiyesi o hesabın toplamıdır. */
  async create(
    tx: Transaction,
    scope: CompanyScope,
    input: CreateTreasuryAccountInput,
  ): Promise<TreasuryAccount> {
    const account = await this.accounts.createSubAccount(
      tx,
      scope,
      PARENT_CODES[input.type],
      input.name,
    );
    const [row] = await tx
      .insert(treasuryAccounts)
      .values({
        ...input,
        tenantId: scope.tenantId,
        companyId: scope.companyId,
        accountId: account.id,
      })
      .returning();
    if (!row) throw new Error('Kasa/banka oluşturulamadı');
    await this.record(tx, scope, 'treasury_account.created', row.id, {
      after: { ...editable(row), type: row.type, currency: row.currency, code: account.code },
    });
    return this.one(tx, scope, row.id);
  }

  async update(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    { version, ...values }: UpdateTreasuryAccountInput,
  ): Promise<TreasuryAccount> {
    const before = await this.lock(tx, scope, id);
    if (before.version !== version) {
      throw new AppException(
        409,
        'VERSION_CONFLICT',
        'Kayıt başkası tarafından değiştirilmiş. Sayfayı yenileyin.',
      );
    }
    if (before.isActive && !values.isActive && !money(before.currentBalance).isZero()) {
      throw new AppException(
        409,
        'TREASURY_HAS_BALANCE',
        'Bakiyesi sıfır olmayan hesap kapatılamaz. Önce kalanı başka hesaba aktarın.',
      );
    }
    const [row] = await tx
      .update(treasuryAccounts)
      .set({ ...values, version: sql`${treasuryAccounts.version} + 1` })
      .where(and(this.own(scope), eq(treasuryAccounts.id, id)))
      .returning();
    if (!row) throw notFound();
    await this.accounts.updateSubAccount(tx, scope, row.accountId, {
      name: row.name,
      isActive: row.isActive,
    });
    await this.record(tx, scope, 'treasury_account.updated', id, {
      before: editable(before),
      after: editable(row),
    });
    return this.one(tx, scope, id);
  }

  /** Virman: tek fişle çıkan hesap alacaklanır, giren hesap borçlanır. Fişin kimliğini döner. */
  async transfer(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    input: CreateTransferInput,
  ): Promise<string> {
    const from = await this.active(tx, scope, input.fromId, 'fromId');
    const to = await this.active(tx, scope, input.toId, 'toId');
    const sameCurrency = from.currency === to.currency;
    if (sameCurrency !== (input.toAmount === null)) {
      throw invalidField(
        'toAmount',
        sameCurrency ? 'NOT_ALLOWED' : 'REQUIRED',
        sameCurrency
          ? 'Para birimleri aynıysa tek tutar girilir.'
          : 'Para birimleri farklı; karşı hesaba geçen tutarı da yazın.',
      );
    }
    const date = input.transactionDate;
    const lines: LineDraft[] = [
      {
        accountId: to.accountId,
        side: 'DEBIT',
        amount: input.toAmount ?? input.amount,
        currency: to.currency,
        ...(await this.ledger.rateFor(tx, scope, to.currency, date)),
      },
      {
        accountId: from.accountId,
        side: 'CREDIT',
        amount: input.amount,
        currency: from.currency,
        ...(await this.ledger.rateFor(tx, scope, from.currency, date)),
      },
    ];
    const entry = await this.ledger.createDraft(tx, scope, key, {
      transactionDate: date,
      description: input.description || `Virman: ${from.name} → ${to.name}`,
      sourceType: 'TRANSFER',
      sourceId: from.id,
      lines: await this.withFxDifference(tx, scope, date, lines),
    });
    await this.ledger.postIfAllowed(tx, scope, entry.id, input.overrideReason);
    return entry.id;
  }

  /**
   * İki tarafın ana para birimi karşılığı farklıysa farkı kambiyo kârı veya zararı satırı kapatır.
   * [UZMAN ONAYI] 646 ve 656 hesaplarının kullanımı mali müşavirle doğrulanmalı.
   */
  async withFxDifference(
    tx: Transaction,
    scope: CompanyScope,
    date: string,
    lines: LineDraft[],
  ): Promise<LineDraft[]> {
    const signed = (line: LineDraft) => {
      const base = toBaseAmount(line.amount, line.rate);
      return line.side === 'DEBIT' ? base : base.negated();
    };
    const difference = lines.reduce((total, line) => total.plus(signed(line)), money('0'));
    if (difference.isZero()) return lines;
    const gain = difference.isPositive();
    const base: LineRate & { amount: MoneyInput } = {
      ...(await this.ledger.rateFor(tx, scope, scope.baseCurrency, date)),
      amount: difference.abs(),
    };
    return [
      ...lines,
      {
        ...base,
        accountId: await this.ledger.accountByCode(tx, scope, gain ? FX_GAIN : FX_LOSS),
        side: gain ? 'CREDIT' : 'DEBIT',
        currency: scope.baseCurrency,
        description: 'Kur farkı',
      },
    ];
  }

  async active(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    field: string,
  ): Promise<TreasuryRow> {
    const [row] = await tx
      .select()
      .from(treasuryAccounts)
      .where(and(this.own(scope), eq(treasuryAccounts.id, id)));
    if (!row) throw invalidField(field, 'NOT_FOUND', 'Kasa veya banka hesabı bulunamadı.');
    if (!row.isActive) throw invalidField(field, 'INACTIVE', 'Kapalı hesapla işlem yapılamaz.');
    return row;
  }

  private async lock(tx: Transaction, scope: CompanyScope, id: string): Promise<TreasuryRow> {
    const [row] = await tx
      .select()
      .from(treasuryAccounts)
      .where(and(this.own(scope), eq(treasuryAccounts.id, id)))
      .for('update');
    if (!row) throw notFound();
    return row;
  }

  private async one(tx: Transaction, scope: CompanyScope, id: string): Promise<TreasuryAccount> {
    const [row] = await this.select(tx, scope, id);
    if (!row) throw notFound();
    return row;
  }

  private async select(
    tx: Transaction,
    scope: CompanyScope,
    id?: string,
  ): Promise<TreasuryAccount[]> {
    const rows = await tx
      .select({ treasury: treasuryAccounts, code: accounts.code })
      .from(treasuryAccounts)
      .innerJoin(
        accounts,
        and(
          eq(accounts.tenantId, treasuryAccounts.tenantId),
          eq(accounts.companyId, treasuryAccounts.companyId),
          eq(accounts.id, treasuryAccounts.accountId),
        ),
      )
      .where(and(this.own(scope), id ? eq(treasuryAccounts.id, id) : undefined))
      .orderBy(asc(accounts.code));
    const ledger = await this.journal.accountBalances(
      tx,
      scope,
      rows.map(({ treasury }) => treasury.accountId),
    );
    return rows.map(({ treasury, code }) => ({
      id: treasury.id,
      type: treasury.type,
      accountId: treasury.accountId,
      accountCode: code,
      ...editable(treasury),
      currency: treasury.currency,
      currentBalance: treasury.currentBalance,
      ledgerBalance: ledger.get(treasury.accountId) ?? toMoneyString('0'),
      version: treasury.version,
    }));
  }

  private own(scope: CompanyScope) {
    return and(
      eq(treasuryAccounts.tenantId, scope.tenantId),
      eq(treasuryAccounts.companyId, scope.companyId),
    );
  }

  private record(
    tx: Transaction,
    scope: CompanyScope,
    action: string,
    entityId: string,
    change: { before?: Record<string, unknown>; after?: Record<string, unknown> },
  ): Promise<void> {
    return this.audit.record(tx, {
      action,
      entityType: 'treasury_account',
      entityId,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      ...change,
    });
  }
}
