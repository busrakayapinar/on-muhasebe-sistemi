import type { NestExpressApplication } from '@nestjs/platform-express';
import type {
  Account,
  Company,
  Counterparty,
  FiscalPeriod,
  JournalEntry,
  TreasuryAccount,
} from '@on-muhasebe/shared';
import { type Browser, createCompany, createOwner, expectStatus, query } from './harness';

/** Tek şirketli kayıtlı bir işletme ve defter testlerinin ortak kısayolları. */
export async function createLedger(app: NestExpressApplication) {
  const owner = await createOwner(app);
  const { browser } = owner;
  const tenant: string = (await browser.get('/auth/me')).body.activeTenantId;
  const company: Company = await createCompany(browser, 'Defter Ltd');
  const at = (path: string) => `/companies/${company.id}${path}`;
  const accounts: Account[] = (await browser.get(at('/accounts')).then(expectStatus(200))).body
    .data;
  const account = (code: string) => {
    const found = accounts.find((item) => item.code === code);
    if (!found) throw new Error(`Hesap yok: ${code}`);
    return found.id;
  };
  const card = async (name: string) =>
    (
      await browser
        .post(at('/counterparties'), {
          type: 'BOTH',
          name,
          taxNumber: null,
          email: null,
          phone: null,
          iban: null,
          paymentTermDays: 0,
          riskLimit: null,
          tags: [],
        })
        .then(expectStatus(201))
    ).body as Counterparty;
  const treasury = async (type: string, currency = 'TRY', name = `${type} ${currency}`) =>
    (
      await browser
        .post(at('/treasury-accounts'), { type, currency, name, bankName: null, iban: null })
        .then(expectStatus(201))
    ).body as TreasuryAccount;
  const line = (
    side: 'DEBIT' | 'CREDIT',
    accountId: string,
    amount: string,
    extra: object = {},
  ) => ({
    side,
    accountId,
    amount,
    currency: 'TRY',
    ...extra,
  });
  const entryBody = (lines: object[], extra: object = {}) => ({
    transactionDate: '2026-03-10',
    description: 'Deneme fişi',
    lines,
    ...extra,
  });
  const draft = async (lines: object[], extra: object = {}) =>
    (await browser.post(at('/journal-entries'), entryBody(lines, extra)).then(expectStatus(201)))
      .body as JournalEntry;
  const approve = (
    entry: JournalEntry,
    by: Browser = browser,
    overrideReason: string | null = null,
  ) => by.post(at(`/journal-entries/${entry.id}/post`), { version: entry.version, overrideReason });
  const posted = async (lines: object[], extra: object = {}) =>
    (await approve(await draft(lines, extra)).then(expectStatus(200))).body as JournalEntry;
  const reverse = (id: string, extra: object = {}) =>
    browser.post(at(`/journal-entries/${id}/reverse`), {
      transactionDate: '2026-03-20',
      description: 'Düzeltme',
      ...extra,
    });
  const rate = (currency: string, value: string, rateDate: string) =>
    browser
      .post(at('/exchange-rates'), { currency, rate: value, rateDate })
      .then(expectStatus(200));
  const period = (action: string, month: number | null, by: Browser = browser) =>
    by.post(at(`/fiscal-periods/${action}`), { year: 2026, month });
  const periods = async (): Promise<FiscalPeriod[]> =>
    (await browser.get(at('/fiscal-periods?year=2026')).then(expectStatus(200))).body.data;
  const treasuries = async (): Promise<TreasuryAccount[]> =>
    (await browser.get(at('/treasury-accounts')).then(expectStatus(200))).body.data;
  const balance = async (id: string): Promise<string> =>
    (await browser.get(at(`/counterparties/${id}`)).then(expectStatus(200))).body.balance;
  /** Onaylı fişlerden, API'ye uğramadan hesaplanan hesap bakiyesi (ana para biriminde). */
  const ledgerTotal = async (code: string): Promise<string> => {
    const [row] = await sql<{ total: string }>(
      `SELECT coalesce(sum(l.base_debit - l.base_credit), 0)::numeric(19,4)::text AS total
       FROM journal_lines l JOIN journal_entries e ON e.id = l.journal_entry_id
       JOIN accounts a ON a.id = l.account_id WHERE e.status = 'POSTED' AND a.code = $1`,
      [code],
    );
    return row?.total ?? '';
  };
  const context = { user: owner.id, tenant, company: company.id };
  const sql = <T>(text: string, params: unknown[] = []) => query<T>(context, text, params);
  return {
    ...{ owner, browser, tenant, company, context, at, account, card, treasury, line, entryBody },
    ...{ draft, approve, posted, reverse, rate, period, periods, treasuries, balance },
    ...{ ledgerTotal, sql },
  };
}
export type Ledger = Awaited<ReturnType<typeof createLedger>>;
