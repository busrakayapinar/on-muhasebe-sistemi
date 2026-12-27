import { Injectable } from '@nestjs/common';
import {
  type AssistantIntentInput,
  type AssistantQuestion,
  type AssistantReply,
  type ClarifyReason,
  hasPermission,
  type Locale,
  MAX_DUE_DAYS,
  REPORT_INTENTS,
  type ReportIntent,
  type ReportIntentOf,
  reportIntentSchema,
  type ReportIntentType,
} from '@on-muhasebe/shared';
import type { CompanyScope } from '../../common/access/company-scope';
import { AccountService } from '../accounting';
import { CounterpartyService } from '../counterparty';
import { AnswerService } from '../reporting';
import { describeIntent } from './assistant.text';
import { type ParsedQuestion, parseQuestion } from './question.parser';
import { daysBetween, monthOf, type Period, yearOf } from './question.period';
import { sameWord, wordsOf } from './question.words';

const MAX_OPTIONS = 5;
type Question = Extract<ParsedQuestion, { kind: 'parsed' }>;
interface Context {
  scope: CompanyScope;
  locale: Locale;
  today: string;
  question: Question;
}
interface Named {
  id: string;
  name: string;
}
type IncomeIntent = ReportIntentOf<'GET_PERIOD_INCOME_EXPENSE'>;

/**
 * Soruyu izinli bir niyete çevirir. Veritabanına erişmez (lint kuralı engeller) ve sayı üretmez;
 * yalnızca `ReportIntent` şemasından geçen niyeti ReportingModule'e verir. Emin olamadığı her
 * yerde seçenek sorar.
 */
@Injectable()
export class AssistantService {
  constructor(
    private readonly answers: AnswerService,
    private readonly counterparties: CounterpartyService,
    private readonly accounts: AccountService,
  ) {}

  async ask(scope: CompanyScope, input: AssistantQuestion): Promise<AssistantReply> {
    const { locale } = input;
    const today = await this.answers.today(scope);
    const question = parseQuestion(input.question, today);
    if (question.kind === 'refused') {
      await this.answers.recordRefusal(scope, question.reason);
      return question;
    }
    const context = { scope, locale, today, question };
    const [type, ...others] = question.intents;
    if (!type || others.length > 0) return this.chooseIntent(context);
    if (question.invalidPeriod) return this.choosePeriod(context, type, 'PERIOD');
    if (question.periods.length > 1) {
      return this.choosePeriod(context, type, 'PERIOD', question.periods);
    }
    return this.resolve(context, type, question.periods[0]);
  }

  async run(
    scope: CompanyScope,
    { intent, locale }: AssistantIntentInput,
    ignored: string[] = [],
  ): Promise<AssistantReply> {
    // Son kapı: çözümleyicinin ürettiği niyet de istemciden gelenle aynı şemadan geçer.
    const card = await this.answers.card(scope, reportIntentSchema.parse(intent), locale);
    return { kind: 'answer', card, ignored };
  }

  private async resolve(
    context: Context,
    type: ReportIntentType,
    period: Period | undefined,
  ): Promise<AssistantReply> {
    const { scope, locale, today, question } = context;
    const { words } = question;
    if (type === 'GET_UPCOMING_PAYABLES_RECEIVABLES') {
      if (period && period.dateTo < today) {
        return this.choosePeriod(context, type, 'PAST_DUE_PERIOD');
      }
      const days = period ? daysBetween(today, period.dateTo) : null;
      if (days !== null && days > MAX_DUE_DAYS) return this.choosePeriod(context, type, 'PERIOD');
      const intent: ReportIntent = { type, direction: question.due, days };
      // Tek carinin vadesi sorulduysa bütün carilerin toplamı yanıt yerine geçmez.
      const { full } = matchNames(words, await this.counterparties.names(scope));
      if (full.length > 0) {
        return this.clarify(context, 'INTENT', [
          ...full.map((card) => this.balanceOf(card, today)),
          { intent },
        ]);
      }
      return this.run(scope, { intent, locale }, words);
    }
    if (period && period.dateFrom > today) return this.choosePeriod(context, type, 'FUTURE_PERIOD');
    const date = period && period.dateTo < today ? period.dateTo : today;
    switch (type) {
      case 'GET_CASH_POSITION':
        return this.run(scope, { intent: { type, date }, locale }, words);
      case 'GET_COUNTERPARTY_BALANCE':
        return this.counterparty(context, date);
      case 'GET_VAT_SUMMARY':
        if (!period) return this.choosePeriod(context, type, 'PERIOD');
        return this.run(scope, { intent: { type, ...period }, locale }, words);
      case 'GET_PERIOD_INCOME_EXPENSE':
        if (!period) return this.choosePeriod(context, type, 'PERIOD');
        return this.incomeExpense(context, {
          type,
          ...period,
          direction: question.income,
          accountCode: null,
        });
    }
  }

  private async counterparty(context: Context, date: string): Promise<AssistantReply> {
    const { scope, locale, question } = context;
    if (question.words.length === 0) {
      return this.clarify(context, 'COUNTERPARTY', [
        {
          intent: {
            type: 'GET_UPCOMING_PAYABLES_RECEIVABLES',
            direction: question.due,
            days: null,
          },
        },
      ]);
    }
    const { full, partial } = matchNames(question.words, await this.counterparties.names(scope));
    const [card, ...others] = full;
    if (card && others.length === 0) {
      return this.run(scope, { intent: this.balanceOf(card, date).intent, locale });
    }
    const candidates = card ? full : partial;
    return this.clarify(
      context,
      candidates.length > 0 ? 'COUNTERPARTY' : 'COUNTERPARTY_NOT_FOUND',
      candidates.map((item) => this.balanceOf(item, date)),
    );
  }

  private async incomeExpense(context: Context, intent: IncomeIntent): Promise<AssistantReply> {
    const { scope, locale, question } = context;
    if (question.words.length === 0) return this.run(scope, { intent, locale });
    const wanted = { INCOME: ['REVENUE'], EXPENSE: ['EXPENSE'], BOTH: ['REVENUE', 'EXPENSE'] };
    const all = await this.accounts.list(scope);
    const categories = all
      .filter(
        ({ id, type }) =>
          wanted[intent.direction].includes(type) && !all.some(({ parentId }) => parentId === id),
      )
      .map(({ code, name }) => ({ id: code, name }));
    const { full, partial } = matchNames(question.words, categories);
    // Hareketi olmayan hesap toplamı değiştirmez; tek hareketli hesap kalıyorsa soru sorulmaz.
    const active = full.length > 1 ? await this.answers.activeAccounts(scope, intent) : null;
    const used = active ? full.filter(({ id }) => active.has(id)) : full;
    const [only, ...others] = used;
    if (only && others.length === 0) {
      return this.run(scope, { intent: { ...intent, accountCode: only.id }, locale });
    }
    const found = [used, full, partial].find((items) => items.length > 0) ?? [];
    return this.clarify(context, found.length > 0 ? 'CATEGORY' : 'CATEGORY_NOT_FOUND', [
      ...found
        .slice(0, MAX_OPTIONS - 1)
        .map(({ id, name }) => ({ intent: { ...intent, accountCode: id }, name: `${id} ${name}` })),
      { intent },
    ]);
  }

  private chooseIntent(context: Context): AssistantReply {
    const { question, today } = context;
    const [period = monthOf(today)] = question.invalidPeriod ? [] : question.periods;
    const types = question.intents.length > 0 ? question.intents : REPORT_INTENTS;
    return this.clarify(
      context,
      'INTENT',
      types.flatMap((type) => {
        const intent = this.withPeriod(context, type, period);
        return intent ? [{ intent }] : [];
      }),
    );
  }

  private choosePeriod(
    context: Context,
    type: ReportIntentType,
    reason: ClarifyReason,
    periods: Period[] = [monthOf(context.today), monthOf(context.today, -1), yearOf(context.today)],
  ): AssistantReply {
    const intents = periods.flatMap((period) => this.withPeriod(context, type, period) ?? []);
    const unique = new Map(intents.map((intent) => [JSON.stringify(intent), { intent }]));
    return this.clarify(context, reason, [...unique.values()]);
  }

  /** Seçenek için hazır niyet. Cari seçilmeden bakiye sorulamaz; o tür `null` döner. */
  private withPeriod(
    { question, today }: Context,
    type: ReportIntentType,
    period: Period,
  ): ReportIntent | null {
    const past = period.dateFrom <= today;
    switch (type) {
      case 'GET_CASH_POSITION':
        return { type, date: past && period.dateTo < today ? period.dateTo : today };
      case 'GET_UPCOMING_PAYABLES_RECEIVABLES':
        return { type, direction: question.due, days: null };
      case 'GET_VAT_SUMMARY':
        return { type, ...period };
      case 'GET_PERIOD_INCOME_EXPENSE':
        return { type, ...period, direction: question.income, accountCode: null };
      case 'GET_COUNTERPARTY_BALANCE':
        return null;
    }
  }

  private balanceOf({ id, name }: Named, date: string): { intent: ReportIntent; name: string } {
    return { intent: { type: 'GET_COUNTERPARTY_BALANCE', counterpartyId: id, date }, name };
  }

  private clarify(
    { scope, locale }: Context,
    reason: ClarifyReason,
    options: { intent: ReportIntent; name?: string }[],
  ): AssistantReply {
    // Kullanıcının açamayacağı rapor seçenek olarak da sunulmaz.
    const performance = scope.role !== null && hasPermission(scope.role, 'report.performance');
    const allowed = options.filter(
      ({ intent: { type } }) =>
        performance || (type !== 'GET_PERIOD_INCOME_EXPENSE' && type !== 'GET_VAT_SUMMARY'),
    );
    return {
      kind: 'clarify',
      reason,
      options: allowed.slice(0, MAX_OPTIONS).map(({ intent, name }) => ({
        label: describeIntent(intent, locale, name),
        intent,
      })),
    };
  }
}

/**
 * `full`: sorudaki her sözcük adda geçer; birebir yazılan ad, ekli benzerinin önüne geçer.
 * `partial`: yalnızca bazıları geçer; kendiliğinden seçilmez, seçenek olarak sunulur.
 */
export function matchNames<T extends Named>(
  words: string[],
  items: T[],
): { full: T[]; partial: T[] } {
  if (words.length === 0) return { full: [], partial: [] };
  const scored = items.map((item) => {
    const known = wordsOf(item.name);
    return {
      item,
      exact: words.every((word) => known.includes(word)),
      hits: words.filter((word) => known.some((part) => sameWord(word, part))).length,
    };
  });
  const pick = (test: (entry: (typeof scored)[number]) => boolean) =>
    scored.filter(test).map(({ item }) => item);
  const exact = pick((entry) => entry.exact);
  return {
    full: exact.length > 0 ? exact : pick(({ hits }) => hits === words.length),
    partial: pick(({ hits }) => hits > 0 && hits < words.length),
  };
}
