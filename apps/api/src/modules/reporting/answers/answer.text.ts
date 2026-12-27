import {
  CHEQUE_HORIZON_DAYS,
  DUE_SOON_DAYS,
  type DueBucket,
  type DueDirection,
  type IncomeDirection,
  type Locale,
  type ReportIntentType,
} from '@on-muhasebe/shared';

const tr = {
  titles: {
    GET_CASH_POSITION: 'Kasa ve banka durumu',
    GET_PERIOD_INCOME_EXPENSE: 'Gelir ve gider',
    GET_UPCOMING_PAYABLES_RECEIVABLES: 'Geciken ve yaklaşan vadeler',
    GET_COUNTERPARTY_BALANCE: 'Cari bakiyesi',
    GET_VAT_SUMMARY: 'KDV ön kontrol',
  } satisfies Record<ReportIntentType, string>,
  kind: 'Tür',
  category: 'Kategori',
  allCategories: 'Tümü',
  card: 'Cari',
  horizon: 'Süre',
  defaultHorizon: `Gecikenler ve ${DUE_SOON_DAYS} gün içinde vadesi gelenler; çek ve senette ${CHEQUE_HORIZON_DAYS} gün`,
  days: (count: number) => `Gecikenler ve ${count} gün içinde vadesi gelenler`,
  accounts: 'Hesaplar',
  allAccounts: 'Bütün kasa, banka ve POS hesapları',
  income: { INCOME: 'Gelir', EXPENSE: 'Gider', BOTH: 'Gelir ve gider' } satisfies Record<
    IncomeDirection,
    string
  >,
  due: {
    RECEIVABLE: 'Alacaklar',
    PAYABLE: 'Borçlar',
    BOTH: 'Alacaklar ve borçlar',
  } satisfies Record<DueDirection, string>,
  buckets: {
    OVERDUE_RECEIVABLE: 'Geciken alacak',
    OVERDUE_PAYABLE: 'Geciken borç',
    SOON_RECEIVABLE: 'Yaklaşan alacak',
    SOON_PAYABLE: 'Yaklaşan borç',
    CHEQUE_INCOMING: 'Alınan çek ve senet',
    CHEQUE_OUTGOING: 'Verilen çek ve senet',
  } satisfies Record<DueBucket, string>,
  receivableTotal: 'Toplam alacak',
  payableTotal: 'Toplam borç',
  owedToUs: 'Bize borcu',
  weOwe: 'Bizim borcumuz',
  noBalance: 'Bakiye',
  dueDefinition:
    'Onaylı ve kalanı olan belgeler ile portföydeki çek ve senetler. Dövizli kayıtlar kendi kurlarıyla ana para birimine çevrilir.',
  cardDefinition:
    'Carinin, belirtilen güne kadarki onaylı fişlerdeki borç ve alacak hareketlerinin farkıdır.',
  vatSources:
    'Kaynak listesi dönemin 391 ve 191 hareketlerini gösterir; önceki dönemden devreden tutarı içermez.',
};
export type AnswerText = typeof tr;

const en: AnswerText = {
  titles: {
    GET_CASH_POSITION: 'Cash and bank position',
    GET_PERIOD_INCOME_EXPENSE: 'Income and expenses',
    GET_UPCOMING_PAYABLES_RECEIVABLES: 'Overdue and upcoming',
    GET_COUNTERPARTY_BALANCE: 'Contact balance',
    GET_VAT_SUMMARY: 'VAT pre-check',
  },
  kind: 'Type',
  category: 'Category',
  allCategories: 'All',
  card: 'Contact',
  horizon: 'Horizon',
  defaultHorizon: `Overdue and due within ${DUE_SOON_DAYS} days; ${CHEQUE_HORIZON_DAYS} days for cheques and notes`,
  days: (count) => `Overdue and due within ${count} days`,
  accounts: 'Accounts',
  allAccounts: 'All cash, bank and POS accounts',
  income: { INCOME: 'Income', EXPENSE: 'Expenses', BOTH: 'Income and expenses' },
  due: { RECEIVABLE: 'Receivables', PAYABLE: 'Payables', BOTH: 'Receivables and payables' },
  buckets: {
    OVERDUE_RECEIVABLE: 'Overdue receivables',
    OVERDUE_PAYABLE: 'Overdue payables',
    SOON_RECEIVABLE: 'Upcoming receivables',
    SOON_PAYABLE: 'Upcoming payables',
    CHEQUE_INCOMING: 'Cheques and notes received',
    CHEQUE_OUTGOING: 'Cheques and notes issued',
  },
  receivableTotal: 'Total receivables',
  payableTotal: 'Total payables',
  owedToUs: 'They owe us',
  weOwe: 'We owe them',
  noBalance: 'Balance',
  dueDefinition:
    'Posted documents with an open amount, and cheques and notes on hand. Foreign currency items are converted at their own exchange rate.',
  cardDefinition:
    'Difference between the debit and credit movements of the contact in entries posted up to the given day.',
  vatSources:
    'The source list shows the 391 and 191 movements of the period; it excludes VAT carried forward.',
};

export const ANSWER_TEXT: Record<Locale, AnswerText> = { tr, en };
