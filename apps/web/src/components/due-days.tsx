'use client';

import { useTranslations } from 'next-intl';

/** Artı gün gecikme, eksi gün kalan süredir. */
export function DueDays({ daysLate }: { daysLate: number }) {
  const t = useTranslations('Due');
  return (
    <p className={daysLate > 0 ? 'text-destructive' : 'text-muted-foreground'}>
      {daysLate > 0
        ? t('late', { days: daysLate })
        : daysLate === 0
          ? t('dueToday')
          : t('left', { days: -daysLate })}
    </p>
  );
}
