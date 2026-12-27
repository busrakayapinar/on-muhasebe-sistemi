import { AppException } from '../../common/errors/app.exception';
import { onConstraint } from '../../common/errors/constraint-error';

export const invalidField = (field: string, issue: string, message: string) =>
  new AppException(400, 'VALIDATION_FAILED', message, [{ field, issue }]);

export const unbalanced = (difference?: string) =>
  new AppException(
    422,
    'JOURNAL_UNBALANCED',
    'Fişin borç ve alacak toplamları eşit değil.',
    difference ? [{ field: 'lines', issue: 'UNBALANCED', meta: { difference } }] : [],
  );
export const immutable = () =>
  new AppException(
    409,
    'JOURNAL_ENTRY_IMMUTABLE',
    'Onaylı fiş değiştirilemez veya silinemez. Düzeltmek için ters kayıt oluşturun.',
  );
export const versionConflict = () =>
  new AppException(
    409,
    'VERSION_CONFLICT',
    'Kayıt başkası tarafından değiştirilmiş. Sayfayı yenileyin.',
  );
export const periodClosed = () =>
  new AppException(422, 'PERIOD_CLOSED', 'Bu tarihin ait olduğu dönem kayda kapalı.', [
    { field: 'transactionDate', issue: 'PERIOD_CLOSED' },
  ]);
export const accountMissing = (code: string) =>
  new AppException(
    422,
    'ACCOUNT_MISSING',
    `Hesap planında ${code} hesabı yok. Önce varsayılan hesap planını yükleyin.`,
  );
export const treasuryCurrency = (field = 'lines') =>
  new AppException(
    422,
    'TREASURY_CURRENCY_MISMATCH',
    'Tutar, kasa veya banka hesabının kendi para biriminde olmalı.',
    [{ field, issue: 'CURRENCY_MISMATCH' }],
  );

/** Servis denetimini aşan eşzamanlı durumları veritabanı kuralı yakalar; mesaj aynı kalır. */
const DATABASE_RULES: Record<string, () => AppException> = {
  journal_entry_unbalanced: unbalanced,
  journal_entry_immutable: immutable,
  journal_period_closed: periodClosed,
  journal_treasury_currency: treasuryCurrency,
  journal_entries_reversal: () =>
    new AppException(409, 'ALREADY_REVERSED', 'Bu fişin ters kaydı zaten var.'),
  allocation_exceeds_document: () =>
    new AppException(
      422,
      'ALLOCATION_EXCEEDS_DOCUMENT',
      'Eşleştirme, faturanın kalan tutarını aşıyor. Listeyi yenileyip tekrar deneyin.',
      [{ field: 'allocations', issue: 'EXCEEDS_DOCUMENT' }],
    ),
  allocation_exceeds_entry: () =>
    new AppException(
      422,
      'ALLOCATION_EXCEEDS_ENTRY',
      'Eşleştirme, işlemin kalan tutarını aşıyor. Listeyi yenileyip tekrar deneyin.',
      [{ field: 'amount', issue: 'EXCEEDS_ENTRY' }],
    ),
  journal_entries_idempotency: () =>
    new AppException(
      422,
      'IDEMPOTENCY_KEY_REUSED',
      'Bu istek kimliği başka bir işlemde kullanılmış.',
    ),
};

export async function withJournalRules<T>(run: PromiseLike<T>): Promise<T> {
  let rule = '';
  return onConstraint(
    run,
    (constraint) => {
      rule = constraint;
      return constraint in DATABASE_RULES;
    },
    () => (DATABASE_RULES[rule] as () => AppException)(),
  );
}
