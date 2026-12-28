import { Injectable } from '@nestjs/common';
import {
  type CreateCounterpartyInput,
  createCounterpartySchema,
  type CreateDocumentInput,
  createDocumentSchema,
  foldText,
  IMPORT_FIELDS,
  type ImportError,
  type ImportField,
  type ImportRequest,
  type ImportResult,
  isDocumentAccount,
  money,
  parseImportAmount,
  parseImportDate,
  parseImportWord,
  type TaxRate,
} from '@on-muhasebe/shared';
import { and, eq, inArray, ne } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { derivedKey } from '../../common/crypto/tokens';
import { AppException } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  accounts,
  counterparties,
  documentStates,
  financialDocuments,
  treasuryAccounts,
} from '../../infrastructure/database/schema';
import { rememberReads } from '../../infrastructure/database/read-memory';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { LedgerService, TaxRateService } from '../accounting';
import { CounterpartyService } from '../counterparty';
import { DocumentService } from './document.service';

/** Bir satırın okunması; sorunlar toplanır, ilk hatada durulmaz. */
class RowReader {
  readonly errors: ImportError[] = [];
  constructor(
    readonly row: number,
    private readonly values: Record<string, string>,
  ) {}

  text(field: ImportField): string {
    return this.values[field]?.trim() ?? '';
  }

  fail(field: ImportField | null, issue: string): null {
    this.errors.push({ row: this.row, field, issue });
    return null;
  }

  /** Boş hücrede `null`; okunamayan değerde ayrıca hata bırakır. */
  parse<T>(field: ImportField, issue: string, read: (text: string) => T | null): T | null {
    const text = this.text(field);
    return text ? (read(text) ?? this.fail(field, issue)) : null;
  }
}

interface Parsed<T> {
  row: number;
  input: T;
}
interface Checked<T> {
  items: Parsed<T>[];
  errors: ImportError[];
}

const digits = (text: string) => text.replace(/\s/g, '');

function group<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const result = new Map<string, T[]>();
  for (const item of items) result.set(key(item), [...(result.get(key(item)) ?? []), item]);
  return result;
}

/**
 * Toplu aktarma. Önizleme ile kayıt aynı denetimi kullanır. Kayıt tek transaction'dır: bir satır
 * bile hatalıysa hiçbir satır yazılmaz (ADR-008).
 */
@Injectable()
export class ImportService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly counterparties: CounterpartyService,
    private readonly documents: DocumentService,
    private readonly taxes: TaxRateService,
    private readonly ledger: LedgerService,
  ) {}

  async preview(scope: CompanyScope, request: ImportRequest): Promise<ImportResult> {
    return this.database.withTenantContext(scope, async (tx) => {
      const { errors } = await this.check(tx, scope, request);
      return { total: request.rows.length, errors };
    });
  }

  async commit(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    request: ImportRequest,
  ): Promise<ImportResult> {
    // Önizlemeden sonra kart, hesap veya oran değişmiş olabilir.
    const { errors, run } = await this.check(tx, scope, request);
    if (errors.length > 0) {
      throw new AppException(
        422,
        'IMPORT_HAS_ERRORS',
        'Dosyada düzeltilmesi gereken satırlar var. Hiçbir kayıt eklenmedi.',
        errors.map(({ row, field, issue }) => ({ field: `rows.${row}`, issue, meta: { field } })),
      );
    }
    // İçe aktarma hesap, cari, oran ve dönem tanımlarını değiştirmez; belge satırları bunları paylaşır.
    if (request.kind === 'DOCUMENTS') rememberReads(tx);
    await run(key);
    await this.audit.record(tx, {
      action: 'import.completed',
      entityType: 'company',
      entityId: scope.companyId,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      after: { kind: request.kind, rows: request.rows.length },
    });
    return { total: request.rows.length, errors: [] };
  }

  private async check(tx: Transaction, scope: CompanyScope, { kind, rows }: ImportRequest) {
    const readers = rows.map(({ row, values }) => new RowReader(row, values));
    for (const reader of readers) {
      for (const [field, required] of Object.entries(IMPORT_FIELDS[kind])) {
        if (required && !reader.text(field as ImportField) && field !== 'vatRate') {
          reader.fail(field as ImportField, 'REQUIRED');
        }
      }
    }
    if (kind === 'COUNTERPARTIES') {
      const { items, errors } = await this.readCounterparties(tx, scope, readers);
      return {
        errors,
        run: () =>
          this.each(items, async ({ input }) => {
            await this.counterparties.create(tx, scope, input);
          }),
      };
    }
    const { items, errors } = await this.readDocuments(tx, scope, readers);
    return {
      errors,
      run: async (key: string) => {
        const drafts: Parsed<string>[] = [];
        await this.each(items, async ({ row, input }) => {
          const { entryId } = await this.documents.createDraft(
            tx,
            scope,
            derivedKey(key, row),
            input,
          );
          drafts.push({ row, input: entryId });
        });
        // Onay, şirketin fiş sayacını ve kasalarını kilitler. En sona bırakılınca şirketin diğer
        // kullanıcıları yalnızca kısa süre bekler.
        await this.each(drafts, ({ input }) => this.ledger.postIfAllowed(tx, scope, input, null));
      },
    };
  }

  /** Satırın iş kuralı hatasını (örneğin kapalı dönem) satır numarasıyla bildirir. */
  private async each<T>(items: Parsed<T>[], save: (item: Parsed<T>) => Promise<void>) {
    for (const item of items) {
      try {
        await save(item);
      } catch (error) {
        if (!(error instanceof AppException)) throw error;
        throw new AppException(
          422,
          'IMPORT_ROW_FAILED',
          `Satır ${item.row}: ${error.message} Hiçbir kayıt eklenmedi.`,
          [{ field: `rows.${item.row}`, issue: error.code }],
        );
      }
    }
  }

  private async readCounterparties(
    tx: Transaction,
    scope: CompanyScope,
    readers: RowReader[],
  ): Promise<Checked<CreateCounterpartyInput>> {
    const existing = await this.cards(tx, scope);
    const names = new Set(existing.map(({ name }) => foldText(name)));
    const numbers = new Set(existing.flatMap(({ taxNumber }) => taxNumber ?? []));
    return this.collect(readers, (reader) => {
      const type = reader.parse('type', 'INVALID', (text) => parseImportWord('type', text));
      const terms = reader.parse('paymentTermDays', 'INVALID', (text) =>
        /^\d{1,3}$/.test(text) ? Number(text) : null,
      );
      const taxNumber = digits(reader.text('taxNumber')) || null;
      const name = reader.text('name');
      if (names.has(foldText(name))) reader.fail('name', 'DUPLICATE');
      if (taxNumber && numbers.has(taxNumber)) reader.fail('taxNumber', 'DUPLICATE');
      if (name) names.add(foldText(name));
      if (taxNumber) numbers.add(taxNumber);
      return createCounterpartySchema.safeParse({
        // Türü okunamayan satırın diğer alanları da denetlensin.
        type: type ?? 'CUSTOMER',
        name,
        taxNumber,
        email: reader.text('email') || null,
        phone: reader.text('phone') || null,
        iban: digits(reader.text('iban')) || null,
        paymentTermDays: terms ?? 0,
        riskLimit: null,
        tags: [],
      });
    });
  }

  private async readDocuments(
    tx: Transaction,
    scope: CompanyScope,
    readers: RowReader[],
  ): Promise<Checked<CreateDocumentInput>> {
    const cards = (await this.cards(tx, scope)).filter(({ isActive }) => isActive);
    const cardsByName = group(cards, ({ name }) => foldText(name));
    const cardsByNumber = group(cards, ({ taxNumber }) => taxNumber ?? '');
    const accountRows = await tx
      .select()
      .from(accounts)
      .where(
        and(
          eq(accounts.tenantId, scope.tenantId),
          eq(accounts.companyId, scope.companyId),
          eq(accounts.isActive, true),
        ),
      );
    const accountsByCode = new Map(accountRows.map((row) => [row.code, row]));
    const parentIds = new Set(accountRows.map(({ parentId }) => parentId));
    const treasuries = await tx
      .select()
      .from(treasuryAccounts)
      .where(
        and(
          eq(treasuryAccounts.tenantId, scope.tenantId),
          eq(treasuryAccounts.companyId, scope.companyId),
          eq(treasuryAccounts.isActive, true),
        ),
      );
    const treasuriesByName = group(treasuries, ({ name }) => foldText(name));
    const rates = await this.taxes.find(tx, scope);
    const invoices = await this.invoiceKeys(tx, scope, readers);

    return this.collect(readers, (reader) => {
      const only = <T>(field: ImportField, found: T[] | undefined): T | null => {
        if (found?.length === 1) return found[0] as T;
        return reader.fail(field, found ? 'AMBIGUOUS' : 'NOT_FOUND');
      };
      const direction = reader.parse('direction', 'INVALID', (text) =>
        parseImportWord('direction', text),
      );
      const documentDate = reader.parse('documentDate', 'INVALID_DATE', parseImportDate);
      const dueDate = reader.parse('dueDate', 'INVALID_DATE', parseImportDate);
      const net = reader.parse('netAmount', 'INVALID_AMOUNT', parseImportAmount);
      if (net !== null && !money(net).gt(0)) reader.fail('netAmount', 'NOT_POSITIVE');

      const cardText = reader.text('counterparty');
      const card = cardText
        ? only(
            'counterparty',
            cardsByNumber.get(digits(cardText)) ?? cardsByName.get(foldText(cardText)),
          )
        : null;
      const treasuryText = reader.text('treasury');
      const treasury = treasuryText
        ? only('treasury', treasuriesByName.get(foldText(treasuryText)))
        : null;
      if (!cardText && !treasuryText) reader.fail('counterparty', 'CARD_OR_TREASURY');
      if (treasury && treasury.currency !== scope.baseCurrency) {
        reader.fail('treasury', 'CURRENCY_MISMATCH');
      }

      const code = reader.text('accountCode');
      const account = code
        ? (accountsByCode.get(code) ?? reader.fail('accountCode', 'NOT_FOUND'))
        : null;
      if (account && direction && !isDocumentAccount(direction, account)) {
        reader.fail('accountCode', 'NOT_ALLOWED');
      } else if (account && parentIds.has(account.id)) {
        reader.fail('accountCode', 'HAS_SUB_ACCOUNTS');
      }

      const rateText = reader.text('vatRate').replace(/[%\s]/g, '');
      const reason = reader.text('vatExemptionReason');
      let taxCode: string | null = null;
      if (rateText) {
        const rate = parseImportAmount(rateText);
        const found = rate && documentDate ? this.rateOn(rates, documentDate, rate) : null;
        taxCode = found?.code ?? null;
        // Tarih okunamadıysa oran zaten aranamaz; ikinci bir hata gösterilmez.
        if (!found && (!rate || documentDate)) reader.fail('vatRate', 'RATE_NOT_FOUND');
      } else if (!reason) {
        reader.fail('vatRate', 'RATE_OR_REASON');
      }

      const documentNo = reader.text('documentNo') || null;
      const documentType = card && documentNo ? ('INVOICE' as const) : ('RECEIPT' as const);
      if (documentType === 'INVOICE' && card && documentNo && direction) {
        const key = invoiceKey(direction, card.id, documentNo);
        if (invoices.has(key)) reader.fail('documentNo', 'DUPLICATE');
        invoices.add(key);
      }
      if (documentDate && dueDate && dueDate < documentDate) {
        reader.fail('dueDate', 'BEFORE_DOCUMENT');
      }
      if (reader.errors.length > 0) return null;
      return createDocumentSchema.safeParse({
        direction,
        documentType,
        documentNo,
        documentDate,
        dueDate,
        counterpartyId: card?.id ?? null,
        currency: scope.baseCurrency,
        pricesIncludeVat: false,
        lines: [
          {
            description: reader.text('description'),
            accountId: account?.id,
            quantity: '1',
            unitPrice: net,
            taxCode,
            vatExemptionReason: taxCode === null ? reason : null,
          },
        ],
        treasuryAccountId: treasury?.id ?? null,
        overrideReason: null,
      });
    });
  }

  /** Şema hatasını dosyadaki alana bağlar; satırın kendi bulduğu hatayı tekrarlamaz. */
  private collect<T>(
    readers: RowReader[],
    read: (
      reader: RowReader,
    ) =>
      | { success: true; data: T }
      | { success: false; error: { issues: { path: PropertyKey[] }[] } }
      | null,
  ): Checked<T> {
    const items: Parsed<T>[] = [];
    for (const reader of readers) {
      const result = read(reader);
      if (result?.success) items.push({ row: reader.row, input: result.data });
      for (const { path } of result?.success === false ? result.error.issues : []) {
        const name = path.at(-1);
        const field = (name === 'unitPrice' ? 'netAmount' : name) as ImportField;
        if (!reader.errors.some((error) => error.field === field)) reader.fail(field, 'INVALID');
      }
    }
    return { items, errors: readers.flatMap(({ errors }) => errors) };
  }

  /** Liste koda göre, şirket oranı önde sıralıdır; o gün geçerli ilk satır kazanır. */
  private rateOn(rates: TaxRate[], date: string, rate: string): TaxRate | undefined {
    return rates
      .filter(
        ({ validFrom, validTo }) => validFrom <= date && (validTo === null || validTo >= date),
      )
      .filter((item, index, valid) => item.code !== valid[index - 1]?.code)
      .find((item) => money(item.rate).eq(money(rate)));
  }

  private cards(tx: Transaction, scope: CompanyScope) {
    return tx
      .select({
        id: counterparties.id,
        name: counterparties.name,
        taxNumber: counterparties.taxNumber,
        isActive: counterparties.isActive,
      })
      .from(counterparties)
      .where(
        and(
          eq(counterparties.tenantId, scope.tenantId),
          eq(counterparties.companyId, scope.companyId),
        ),
      );
  }

  private async invoiceKeys(
    tx: Transaction,
    scope: CompanyScope,
    readers: RowReader[],
  ): Promise<Set<string>> {
    const numbers = readers.flatMap((reader) => reader.text('documentNo') || []);
    if (numbers.length === 0) return new Set();
    const rows = await tx
      .select({
        direction: financialDocuments.direction,
        cardId: financialDocuments.counterpartyId,
        documentNo: financialDocuments.documentNo,
      })
      .from(financialDocuments)
      .innerJoin(documentStates, eq(documentStates.documentId, financialDocuments.id))
      .where(
        and(
          eq(financialDocuments.tenantId, scope.tenantId),
          eq(financialDocuments.companyId, scope.companyId),
          eq(financialDocuments.documentType, 'INVOICE'),
          inArray(financialDocuments.documentNo, numbers),
          ne(documentStates.status, 'REVERSED'),
        ),
      );
    return new Set(
      rows.map(({ direction, cardId, documentNo }) =>
        invoiceKey(direction, cardId ?? '', documentNo ?? ''),
      ),
    );
  }
}

const invoiceKey = (direction: string, cardId: string, documentNo: string) =>
  `${direction}:${cardId}:${documentNo.toUpperCase()}`;
