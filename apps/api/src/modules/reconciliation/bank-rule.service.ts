import { Injectable } from '@nestjs/common';
import {
  type ApplyBankRuleInput,
  type BankRule,
  type BankRulePreview,
  type BankRuleRun,
  type CreateBankRuleInput,
  isDocumentAccount,
  MAX_RULE_LINES,
  type PreviewBankRuleInput,
  type UndoResult,
  type UpdateBankRuleInput,
} from '@on-muhasebe/shared';
import { and, asc, desc, eq, gt, lt, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { derivedKey } from '../../common/crypto/tokens';
import { AppException, notFound } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  accounts,
  bankLineStates,
  bankMatches,
  bankRuleRuns,
  bankRules,
  bankStatementLines,
  journalEntries,
  treasuryAccounts,
} from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { invalidField, LedgerService, TaxRateService } from '../accounting';
import { BankRuleReader } from './bank-rule.reader';
import { matchesKeyword } from './matching';
import { ReconciliationService } from './reconciliation.service';

/** Önizlemede taranan en eski açık hareketler. */
const MAX_SCANNED = 5000;
const MAX_LISTED_RUNS = 20;

/**
 * Kural önizlemesi ile uygulaması aynı seçimi kullanır. Uygulama yalnızca taslak oluşturur;
 * onayı her zaman yetkili kullanıcı ayrıca verir.
 */
@Injectable()
export class BankRuleService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly reader: BankRuleReader,
    private readonly taxes: TaxRateService,
    private readonly ledger: LedgerService,
    private readonly reconciliation: ReconciliationService,
  ) {}

  async list(scope: CompanyScope): Promise<{ data: BankRule[] }> {
    return this.database.withTenantContext(scope, async (tx) => ({
      data: await this.reader.all(tx, scope),
    }));
  }

  async create(
    tx: Transaction,
    scope: CompanyScope,
    input: CreateBankRuleInput,
  ): Promise<BankRule> {
    await this.assertTarget(tx, scope, input);
    const [row] = await tx
      .insert(bankRules)
      .values({ ...input, tenantId: scope.tenantId, companyId: scope.companyId })
      .returning({ id: bankRules.id });
    if (!row) throw new Error('Kural oluşturulamadı');
    await this.record(tx, scope, 'bank_rule.created', row.id, { ...input });
    return this.one(tx, scope, row.id);
  }

  async update(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    { version, ...values }: UpdateBankRuleInput,
  ): Promise<BankRule> {
    // Hesabı sonradan kapanmış kural yine de kapatılabilmeli.
    if (values.isActive) await this.assertTarget(tx, scope, values);
    const before = await this.one(tx, scope, id);
    const [row] = await tx
      .update(bankRules)
      .set({ ...values, version: sql`${bankRules.version} + 1` })
      .where(and(this.own(scope), eq(bankRules.id, id), eq(bankRules.version, version)))
      .returning({ id: bankRules.id });
    if (!row) {
      throw new AppException(
        409,
        'VERSION_CONFLICT',
        'Kayıt başkası tarafından değiştirilmiş. Sayfayı yenileyin.',
      );
    }
    await this.record(tx, scope, 'bank_rule.updated', id, { ...values }, { ...before });
    return this.one(tx, scope, id);
  }

  async preview(scope: CompanyScope, input: PreviewBankRuleInput): Promise<BankRulePreview> {
    return this.database.withTenantContext(scope, async (tx) => {
      const { lines, more } = await this.affected(tx, scope, input);
      return { lines: lines.slice(0, MAX_RULE_LINES), hasMore: more };
    });
  }

  /** Seçilen hareketlerin tamamı hâlâ açık ve kurala uygun değilse hiçbir şey yazılmaz. */
  async apply(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    id: string,
    { lineIds }: ApplyBankRuleInput,
  ): Promise<BankRuleRun> {
    // Uygulama sürerken kural değiştirilemez.
    await tx
      .select({ id: bankRules.id })
      .from(bankRules)
      .where(and(this.own(scope), eq(bankRules.id, id)))
      .for('update');
    const rule = await this.one(tx, scope, id);
    if (!rule.isActive) {
      throw new AppException(409, 'BANK_RULE_INACTIVE', 'Kapalı kural uygulanamaz.');
    }
    const ids = [...new Set(lineIds)].sort();
    const { lines } = await this.affected(tx, scope, rule);
    const allowed = new Set(lines.map((line) => line.id));
    if (!ids.every((lineId) => allowed.has(lineId))) {
      throw new AppException(
        409,
        'RULE_PREVIEW_STALE',
        'Önizlemeden sonra hareketler değişmiş. Önizlemeyi yenileyin; hiçbir kayıt eklenmedi.',
      );
    }
    const [run] = await tx
      .insert(bankRuleRuns)
      .values({
        tenantId: scope.tenantId,
        companyId: scope.companyId,
        ruleId: id,
        lineCount: ids.length,
        createdBy: scope.userId,
      })
      .returning({ id: bankRuleRuns.id });
    if (!run) throw new Error('Kural uygulaması kaydedilemedi');
    for (const lineId of ids) {
      const line = await this.reconciliation.lockOpen(tx, scope, lineId);
      const entryId = await this.reconciliation.receiptDraft(
        tx,
        scope,
        derivedKey(key, lineId),
        line,
        { ...rule, description: line.description.slice(0, 300) },
      );
      await this.reconciliation.link(tx, scope, line, entryId, 'RECEIPT', run.id);
    }
    await this.record(tx, scope, 'bank_rule.applied', id, { runId: run.id, lines: ids.length });
    const [created] = await this.selectRuns(tx, scope, run.id);
    if (!created) throw notFound();
    return created;
  }

  async runs(scope: CompanyScope): Promise<{ data: BankRuleRun[] }> {
    return this.database.withTenantContext(scope, async (tx) => ({
      data: await this.selectRuns(tx, scope),
    }));
  }

  /** Taslaklar silinir ve hareketler yeniden açılır. Bu arada onaylanan fişe dokunulmaz. */
  async undo(tx: Transaction, scope: CompanyScope, runId: string): Promise<UndoResult> {
    const own = and(
      eq(bankRuleRuns.tenantId, scope.tenantId),
      eq(bankRuleRuns.companyId, scope.companyId),
      eq(bankRuleRuns.id, runId),
    );
    const [run] = await tx.select().from(bankRuleRuns).where(own).for('update');
    if (!run) throw notFound();
    if (run.undoneAt) {
      throw new AppException(409, 'RULE_RUN_UNDONE', 'Bu uygulama zaten geri alınmış.');
    }
    const entries = await tx
      .select({ id: journalEntries.id, status: journalEntries.status })
      .from(bankMatches)
      .innerJoin(journalEntries, eq(journalEntries.id, bankMatches.journalEntryId))
      .where(
        and(
          eq(bankMatches.tenantId, scope.tenantId),
          eq(bankMatches.companyId, scope.companyId),
          eq(bankMatches.ruleRunId, runId),
        ),
      )
      .orderBy(asc(journalEntries.id))
      .for('update', { of: journalEntries });
    const drafts = entries.filter(({ status }) => status === 'DRAFT');
    for (const { id } of drafts) await this.ledger.deleteDraft(tx, scope, id);
    await tx.update(bankRuleRuns).set({ undoneAt: new Date() }).where(own);
    const result = { removed: drafts.length, kept: entries.length - drafts.length };
    await this.record(tx, scope, 'bank_rule.undone', run.ruleId, { runId, ...result });
    return result;
  }

  private async affected(
    tx: Transaction,
    scope: CompanyScope,
    { keyword, direction }: PreviewBankRuleInput,
  ) {
    const rows = await tx
      .select({
        id: bankStatementLines.id,
        transactionDate: bankStatementLines.transactionDate,
        amount: bankStatementLines.amount,
        currency: treasuryAccounts.currency,
        description: bankStatementLines.description,
      })
      .from(bankStatementLines)
      .innerJoin(bankLineStates, eq(bankLineStates.lineId, bankStatementLines.id))
      .innerJoin(treasuryAccounts, eq(treasuryAccounts.id, bankStatementLines.treasuryAccountId))
      .where(
        and(
          eq(bankStatementLines.tenantId, scope.tenantId),
          eq(bankStatementLines.companyId, scope.companyId),
          eq(bankLineStates.status, 'OPEN'),
          direction === 'OUTGOING'
            ? gt(bankStatementLines.amount, '0')
            : lt(bankStatementLines.amount, '0'),
        ),
      )
      .orderBy(asc(bankStatementLines.transactionDate), asc(bankStatementLines.id))
      .limit(MAX_SCANNED);
    const lines = rows.filter(({ description }) => matchesKeyword(description, keyword));
    return { lines, more: lines.length > MAX_RULE_LINES || rows.length === MAX_SCANNED };
  }

  private async assertTarget(
    tx: Transaction,
    scope: CompanyScope,
    { accountId, direction, taxCode }: CreateBankRuleInput,
  ): Promise<void> {
    const [account] = await tx
      .select()
      .from(accounts)
      .where(
        and(
          eq(accounts.tenantId, scope.tenantId),
          eq(accounts.companyId, scope.companyId),
          eq(accounts.id, accountId),
        ),
      )
      // Aynı anda bu hesap alt hesaba bölünüyorsa sonucu beklenir.
      .for('key share');
    if (!account) throw invalidField('accountId', 'NOT_FOUND', 'Hesap bulunamadı.');
    if (!account.isActive || !isDocumentAccount(direction, account)) {
      throw invalidField(
        'accountId',
        'NOT_ALLOWED',
        `${account.code} hesabı bu yöndeki harekette kullanılamaz.`,
      );
    }
    const [child] = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(
        and(
          eq(accounts.tenantId, scope.tenantId),
          eq(accounts.companyId, scope.companyId),
          eq(accounts.parentId, accountId),
        ),
      )
      .limit(1);
    if (child) {
      throw invalidField(
        'accountId',
        'HAS_SUB_ACCOUNTS',
        `${account.code} hesabının alt hesapları var; birini seçin.`,
      );
    }
    if (taxCode === null) return;
    const rates = await this.taxes.find(tx, scope);
    if (!rates.some(({ code }) => code === taxCode)) {
      throw invalidField('taxCode', 'NOT_FOUND', 'KDV oranı bulunamadı.');
    }
  }

  private async one(tx: Transaction, scope: CompanyScope, id: string): Promise<BankRule> {
    const [rule] = await this.reader.all(tx, scope, id);
    if (!rule) throw notFound();
    return rule;
  }

  private async selectRuns(
    tx: Transaction,
    scope: CompanyScope,
    id?: string,
  ): Promise<BankRuleRun[]> {
    const rows = await tx
      .select({
        run: bankRuleRuns,
        ruleName: bankRules.name,
        draftCount: sql<number>`(
          SELECT count(*)::int FROM bank_matches m
          JOIN journal_entries e ON e.id = m.journal_entry_id AND e.status = 'DRAFT'
          WHERE m.tenant_id = ${bankRuleRuns.tenantId} AND m.company_id = ${bankRuleRuns.companyId}
            AND m.rule_run_id = ${bankRuleRuns.id})`,
      })
      .from(bankRuleRuns)
      .innerJoin(bankRules, eq(bankRules.id, bankRuleRuns.ruleId))
      .where(
        and(
          eq(bankRuleRuns.tenantId, scope.tenantId),
          eq(bankRuleRuns.companyId, scope.companyId),
          id ? eq(bankRuleRuns.id, id) : undefined,
        ),
      )
      .orderBy(desc(bankRuleRuns.createdAt))
      .limit(MAX_LISTED_RUNS);
    return rows.map(({ run, ruleName, draftCount }) => ({
      id: run.id,
      ruleId: run.ruleId,
      ruleName,
      lineCount: run.lineCount,
      draftCount,
      createdAt: run.createdAt.toISOString(),
      undoneAt: run.undoneAt?.toISOString() ?? null,
    }));
  }

  private own(scope: CompanyScope) {
    return and(eq(bankRules.tenantId, scope.tenantId), eq(bankRules.companyId, scope.companyId));
  }

  private record(
    tx: Transaction,
    scope: CompanyScope,
    action: string,
    entityId: string,
    after: Record<string, unknown>,
    before?: Record<string, unknown>,
  ) {
    return this.audit.record(tx, {
      action,
      entityType: 'bank_rule',
      entityId,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      ...(before ? { before } : {}),
      after,
    });
  }
}
