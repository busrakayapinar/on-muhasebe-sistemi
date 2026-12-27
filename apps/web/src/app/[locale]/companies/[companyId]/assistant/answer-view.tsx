'use client';

import type { AnswerCard } from '@on-muhasebe/shared';
import { ListTree, Square, Volume2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { formatDay, formatMoney } from '@/lib/format';

export function usePeriodText() {
  const t = useTranslations('Assistant');
  const locale = useLocale();
  return ({ dateFrom, dateTo }: AnswerCard) =>
    dateFrom === null
      ? t('asOf', { date: formatDay(dateTo, locale) })
      : t('period', { from: formatDay(dateFrom, locale), to: formatDay(dateTo, locale) });
}

export function AnswerView(props: {
  card: AnswerCard;
  ignored: string[];
  speaking: boolean;
  /** Yerel ses yoksa boştur. */
  onListen: (() => void) | undefined;
  onSources: () => void;
}) {
  const { card, ignored } = props;
  const t = useTranslations('Assistant');
  const locale = useLocale();
  const period = usePeriodText();
  const cutoff = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const amount = (value: string) => formatMoney(value, card.currency, locale);
  const main = card.figures.filter((item) => item.main);
  const rest = card.figures.filter((item) => !item.main);
  const facts = [
    { label: t('company'), value: card.companyName },
    { label: t('date'), value: period(card) },
    { label: t('currency'), value: card.currency },
    ...card.filters,
    { label: t('cutoff'), value: cutoff.format(new Date(card.dataCutoffAt)) },
  ];
  return (
    <article className="panel space-y-4 p-4 sm:p-5">
      <h2 className="section-title">{card.title}</h2>
      <dl className="flex flex-wrap gap-x-8 gap-y-3">
        {main.map(({ label, amount: value }) => (
          <div key={label}>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{amount(value)}</dd>
          </div>
        ))}
      </dl>
      {rest.length > 0 && (
        <dl className="divide-y border-y text-sm">
          {rest.map(({ label, amount: value }, index) => (
            <div key={`${index}-${label}`} className="flex justify-between gap-4 py-2">
              <dt className="min-w-0 break-words">{label}</dt>
              <dd className="whitespace-nowrap tabular-nums">{amount(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {facts.map(({ label, value }) => (
          <div key={label} className="flex min-w-0 gap-2">
            <dt className="shrink-0 text-muted-foreground">{label}:</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {card.draftCount > 0 && (
        <p className="text-sm text-warning">{t('drafts', { count: card.draftCount })}</p>
      )}
      {ignored.length > 0 && (
        <p className="text-sm text-warning">{t('ignored', { words: ignored.join(', ') })}</p>
      )}
      <details className="text-sm">
        <summary className="w-fit cursor-pointer rounded-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {t('how')}
        </summary>
        {card.definitions.map((text) => (
          <p key={text} className="mt-2 max-w-prose">
            {text}
          </p>
        ))}
      </details>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={props.onSources}>
          <ListTree aria-hidden />
          {t('sources')}
        </Button>
        {props.onListen && (
          <Button size="sm" variant="ghost" onClick={props.onListen}>
            {props.speaking ? <Square aria-hidden /> : <Volume2 aria-hidden />}
            {t(props.speaking ? 'stopListening' : 'listen')}
          </Button>
        )}
      </div>
    </article>
  );
}
