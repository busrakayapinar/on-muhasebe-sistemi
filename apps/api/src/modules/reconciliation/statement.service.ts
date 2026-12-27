import { Injectable } from '@nestjs/common';
import {
  type BankStatement,
  foldText,
  ibanSchema,
  type ImportError,
  money,
  parseStatementDate,
  statementAmount,
  type StatementRequest,
  type StatementResult,
  sumMoney,
  toMoneyString,
} from '@on-muhasebe/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { sha256 } from '../../common/crypto/tokens';
import { AppException, notFound } from '../../common/errors/app.exception';
import { onConstraint } from '../../common/errors/constraint-error';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  bankLineStates,
  bankStatementLines,
  bankStatements,
  treasuryAccounts,
} from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { invalidField } from '../accounting';
import { TreasuryService } from '../treasury';

const MAX_LISTED = 50;
const INSERT_CHUNK = 500;

interface CheckedLine {
  transactionDate: string;
  amount: string;
  description: string;
  reference: string | null;
  counterIban: string | null;
  fingerprint: string;
  occurrence: number;
}
interface Checked {
  lines: CheckedLine[];
  skipped: number;
  errors: ImportError[];
}

const identity = ({ fingerprint, occurrence }: { fingerprint: string; occurrence: number }) =>
  `${fingerprint}:${occurrence}`;

/** Ekstrenin denetlenip hareketlere çevrilmesi. Deftere hiçbir şey yazmaz. */
@Injectable()
export class StatementService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly treasury: TreasuryService,
  ) {}

  async list(scope: CompanyScope): Promise<{ data: BankStatement[] }> {
    return this.database.withTenantContext(scope, async (tx) => {
      const rows = await tx
        .select({
          statement: bankStatements,
          treasuryName: treasuryAccounts.name,
          dateFrom: sql<string>`min(${bankStatementLines.transactionDate})::text`,
          dateTo: sql<string>`max(${bankStatementLines.transactionDate})::text`,
          lineCount: sql<number>`count(*)::int`,
          openCount: sql<number>`(count(*) FILTER (WHERE ${bankLineStates.status} = 'OPEN'))::int`,
        })
        .from(bankStatements)
        .innerJoin(treasuryAccounts, eq(treasuryAccounts.id, bankStatements.treasuryAccountId))
        .innerJoin(bankStatementLines, eq(bankStatementLines.statementId, bankStatements.id))
        .innerJoin(bankLineStates, eq(bankLineStates.lineId, bankStatementLines.id))
        .where(this.own(scope))
        .groupBy(bankStatements.id, treasuryAccounts.name)
        .orderBy(desc(bankStatements.createdAt))
        .limit(MAX_LISTED);
      return {
        data: rows.map(({ statement, ...row }) => ({
          id: statement.id,
          treasuryAccountId: statement.treasuryAccountId,
          format: statement.format,
          fileName: statement.fileName,
          createdAt: statement.createdAt.toISOString(),
          ...row,
        })),
      };
    });
  }

  async preview(scope: CompanyScope, request: StatementRequest): Promise<StatementResult> {
    return this.database.withTenantContext(scope, async (tx) => {
      await this.assertAccount(tx, scope, request);
      const checked = this.read(request);
      const known = await this.known(tx, scope, request.treasuryAccountId, checked.lines);
      return this.result(
        checked,
        checked.lines.filter((line) => !known.has(identity(line))),
      );
    });
  }

  /** Zaten kayıtlı hareketler atlanır; dönemleri kesişen iki ekstre güvenle yüklenebilir. */
  async commit(
    tx: Transaction,
    scope: CompanyScope,
    request: StatementRequest,
  ): Promise<StatementResult> {
    await this.assertAccount(tx, scope, request);
    const checked = this.read(request);
    if (checked.errors.length > 0) {
      throw new AppException(
        422,
        'IMPORT_HAS_ERRORS',
        'Dosyada hatalı satırlar var. Hiçbir hareket eklenmedi.',
        checked.errors.map(({ row, issue }) => ({ field: `rows.${row}`, issue })),
      );
    }
    const own = { tenantId: scope.tenantId, companyId: scope.companyId };
    const { treasuryAccountId } = request;
    const [statement] = await tx
      .insert(bankStatements)
      .values({
        ...own,
        treasuryAccountId,
        format: request.format,
        fileName: request.fileName,
        createdBy: scope.userId,
      })
      .returning({ id: bankStatements.id });
    if (!statement) throw new Error('Ekstre kaydı oluşturulamadı');
    const added = new Set<string>();
    for (let start = 0; start < checked.lines.length; start += INSERT_CHUNK) {
      const rows = await tx
        .insert(bankStatementLines)
        .values(
          checked.lines
            .slice(start, start + INSERT_CHUNK)
            .map((line) => ({ ...line, ...own, treasuryAccountId, statementId: statement.id })),
        )
        // Eş zamanlı ikinci yükleme de aynı hareketi ekleyemez.
        .onConflictDoNothing()
        .returning({
          fingerprint: bankStatementLines.fingerprint,
          occurrence: bankStatementLines.occurrence,
        });
      rows.forEach((row) => added.add(identity(row)));
    }
    if (added.size === 0) {
      throw new AppException(
        409,
        'STATEMENT_ALREADY_IMPORTED',
        'Bu dosyada yeni banka hareketi yok; hareketlerin tamamı zaten kayıtlı.',
      );
    }
    const result = this.result(
      checked,
      checked.lines.filter((line) => added.has(identity(line))),
    );
    await this.record(tx, scope, 'bank_statement.imported', statement.id, {
      treasuryAccountId,
      format: request.format,
      added: result.added,
      duplicates: result.duplicates,
      skipped: result.skipped,
    });
    return result;
  }

  /** Yanlış hesaba veya yanlış sütunlarla yüklenen ekstre; deftere bağlanmış hareketi olan silinmez. */
  async remove(tx: Transaction, scope: CompanyScope, id: string): Promise<void> {
    const [row] = await tx
      .select({ id: bankStatements.id })
      .from(bankStatements)
      .where(and(this.own(scope), eq(bankStatements.id, id)));
    if (!row) throw notFound();
    await onConstraint(
      tx
        .delete(bankStatementLines)
        .where(
          and(
            eq(bankStatementLines.tenantId, scope.tenantId),
            eq(bankStatementLines.companyId, scope.companyId),
            eq(bankStatementLines.statementId, id),
          ),
        )
        .execute(),
      (constraint) => constraint === 'bank_matches_line_fk',
      () =>
        new AppException(
          409,
          'STATEMENT_IN_USE',
          'Bu ekstrenin deftere bağlanmış hareketi var. Önce eşleştirmeleri kaldırın.',
        ),
    );
    await tx.delete(bankStatements).where(and(this.own(scope), eq(bankStatements.id, id)));
    await this.record(tx, scope, 'bank_statement.deleted', id, {});
  }

  private read({ rows }: StatementRequest): Checked {
    const lines: CheckedLine[] = [];
    const errors: ImportError[] = [];
    const seen = new Map<string, number>();
    let skipped = 0;
    for (const { row, values } of rows) {
      const amount = statementAmount(values);
      // Ara başlık, devreden bakiye ve toplam satırlarında tarih ya da tutar yoktur.
      const blank = [values.amount, values.debit, values.credit].every(
        (text) => !text || !/[1-9]/.test(text),
      );
      if (!/\d/.test(values.date) || blank) {
        skipped += 1;
        continue;
      }
      const transactionDate = parseStatementDate(values.date);
      if (!transactionDate) errors.push({ row, field: 'date', issue: 'INVALID_DATE' });
      if (!amount) errors.push({ row, field: 'amount', issue: 'INVALID_AMOUNT' });
      if (!transactionDate || !amount) continue;
      const reference = values.reference?.trim() || null;
      const description = values.description.trim().replace(/\s+/g, ' ') || 'Banka hareketi';
      const iban = ibanSchema.safeParse(values.iban ?? '');
      const fingerprint = sha256(
        [transactionDate, amount, foldText(description), foldText(reference ?? '')].join('\n'),
      );
      const occurrence = (seen.get(fingerprint) ?? 0) + 1;
      seen.set(fingerprint, occurrence);
      lines.push({
        transactionDate,
        amount: toMoneyString(amount),
        description,
        reference,
        counterIban: iban.success ? iban.data : null,
        fingerprint,
        occurrence,
      });
    }
    if (lines.length === 0 && errors.length === 0) {
      errors.push({ row: rows[0]?.row ?? 1, field: null, issue: 'NO_LINES' });
    }
    return { lines, skipped, errors };
  }

  private result({ lines, skipped, errors }: Checked, fresh: CheckedLine[]): StatementResult {
    const total = (incoming: boolean) =>
      toMoneyString(
        sumMoney(
          fresh.map(({ amount }) => amount).filter((amount) => money(amount).gt(0) === incoming),
        ).abs(),
      );
    const dates = fresh.map(({ transactionDate }) => transactionDate).sort();
    return {
      added: fresh.length,
      duplicates: lines.length - fresh.length,
      skipped,
      totalIn: total(true),
      totalOut: total(false),
      dateFrom: dates[0] ?? null,
      dateTo: dates.at(-1) ?? null,
      errors,
    };
  }

  private async known(
    tx: Transaction,
    scope: CompanyScope,
    treasuryAccountId: string,
    lines: CheckedLine[],
  ): Promise<Set<string>> {
    if (lines.length === 0) return new Set();
    const rows = await tx
      .select({
        fingerprint: bankStatementLines.fingerprint,
        occurrence: bankStatementLines.occurrence,
      })
      .from(bankStatementLines)
      .where(
        and(
          eq(bankStatementLines.tenantId, scope.tenantId),
          eq(bankStatementLines.companyId, scope.companyId),
          eq(bankStatementLines.treasuryAccountId, treasuryAccountId),
          inArray(bankStatementLines.fingerprint, [
            ...new Set(lines.map(({ fingerprint }) => fingerprint)),
          ]),
        ),
      );
    return new Set(rows.map(identity));
  }

  private async assertAccount(
    tx: Transaction,
    scope: CompanyScope,
    { treasuryAccountId, accountIban, currency }: StatementRequest,
  ): Promise<void> {
    const account = await this.treasury.active(tx, scope, treasuryAccountId, 'treasuryAccountId');
    if (account.type !== 'BANK') {
      throw invalidField(
        'treasuryAccountId',
        'NOT_ALLOWED',
        'Ekstre yalnızca banka hesabına yüklenir.',
      );
    }
    const otherIban = accountIban && account.iban && accountIban !== account.iban;
    if (otherIban || (currency && currency !== account.currency)) {
      throw new AppException(
        422,
        'STATEMENT_ACCOUNT_MISMATCH',
        'Dosyadaki hesap, seçtiğiniz banka hesabıyla aynı değil.',
        [{ field: 'treasuryAccountId', issue: 'MISMATCH' }],
      );
    }
  }

  private own(scope: CompanyScope) {
    return and(
      eq(bankStatements.tenantId, scope.tenantId),
      eq(bankStatements.companyId, scope.companyId),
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
      entityType: 'bank_statement',
      entityId,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      after,
    });
  }
}
