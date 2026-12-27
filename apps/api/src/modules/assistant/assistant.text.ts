import type { Locale, ReportIntent } from '@on-muhasebe/shared';

const TITLES = {
  tr: {
    cash: 'Kasa ve banka durumu',
    income: { INCOME: 'Gelir', EXPENSE: 'Gider', BOTH: 'Gelir ve gider' },
    due: {
      RECEIVABLE: 'Yaklaşan ve geciken alacaklar',
      PAYABLE: 'Yaklaşan ve geciken borçlar',
      BOTH: 'Yaklaşan ve geciken vadeler',
    },
    balance: 'Bakiye',
    vat: 'KDV ön kontrol',
  },
  en: {
    cash: 'Cash and bank position',
    income: { INCOME: 'Income', EXPENSE: 'Expenses', BOTH: 'Income and expenses' },
    due: {
      RECEIVABLE: 'Upcoming and overdue receivables',
      PAYABLE: 'Upcoming and overdue payables',
      BOTH: 'Upcoming and overdue items',
    },
    balance: 'Balance',
    vat: 'VAT pre-check',
  },
} satisfies Record<Locale, unknown>;

/** Netleştirme düğmesinin yazısı. `name`: cari adı veya kategori. */
export function describeIntent(intent: ReportIntent, locale: Locale, name?: string): string {
  const text = TITLES[locale];
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const day = (date: string) => format.format(new Date(`${date}T00:00:00Z`));
  const parts = (): (string | undefined)[] => {
    switch (intent.type) {
      case 'GET_CASH_POSITION':
        return [text.cash, day(intent.date)];
      case 'GET_PERIOD_INCOME_EXPENSE':
        return [
          text.income[intent.direction],
          name,
          `${day(intent.dateFrom)} – ${day(intent.dateTo)}`,
        ];
      case 'GET_UPCOMING_PAYABLES_RECEIVABLES':
        return [text.due[intent.direction]];
      case 'GET_COUNTERPARTY_BALANCE':
        return [name, text.balance, day(intent.date)];
      case 'GET_VAT_SUMMARY':
        return [text.vat, `${day(intent.dateFrom)} – ${day(intent.dateTo)}`];
    }
  };
  return parts().filter(Boolean).join(' · ');
}
