'use client';

import { useTranslations } from 'next-intl';
import { Button } from './ui/button';

export function Pagination(props: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}) {
  const t = useTranslations('Common');
  if (props.totalPages <= 1) return null;
  return (
    <nav aria-label={t('pages')} className="flex items-center justify-end gap-3">
      <Button
        size="sm"
        variant="outline"
        disabled={props.page <= 1}
        onClick={() => props.onChange(props.page - 1)}
      >
        {t('previous')}
      </Button>
      <span className="text-sm tabular-nums">
        {t('pageOf', { page: props.page, total: props.totalPages })}
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={props.page >= props.totalPages}
        onClick={() => props.onChange(props.page + 1)}
      >
        {t('next')}
      </Button>
    </nav>
  );
}
