import type { Locale, Statement } from '@on-muhasebe/shared';

export type StatementDocument = Omit<Statement, 'page'>;

export const STATEMENT_TEXT = {
  tr: {
    title: 'Cari hesap ekstresi',
    period: 'Dönem',
    date: 'Tarih',
    entryNo: 'Fiş no',
    documentNo: 'Belge no',
    description: 'Açıklama',
    debit: 'Borç',
    credit: 'Alacak',
    balance: 'Bakiye',
    opening: 'Devreden bakiye',
    total: 'Toplam',
    page: 'Sayfa',
    note: 'Artı bakiye carinin bize borçlu olduğunu, eksi bakiye bizim borçlu olduğumuzu gösterir. Bilgi amaçlıdır; resmî defter yerine geçmez.',
  },
  en: {
    title: 'Account statement',
    period: 'Period',
    date: 'Date',
    entryNo: 'Entry no',
    documentNo: 'Document no',
    description: 'Description',
    debit: 'Debit',
    credit: 'Credit',
    balance: 'Balance',
    opening: 'Opening balance',
    total: 'Total',
    page: 'Page',
    note: 'A positive balance means the contact owes us; a negative balance means we owe them. For information only; not a statutory record.',
  },
} as const satisfies Record<Locale, Record<string, string>>;

/** `Intl` ondalık metni tam hassasiyetle biçimlendirir; tür tanımı bunu bilmez. */
export const decimalText = (value: string, locale: Locale) =>
  new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    value as unknown as number,
  );

export const dayText = (date: string, locale: Locale) =>
  new Intl.DateTimeFormat(locale === 'tr' ? 'tr-TR' : 'en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
