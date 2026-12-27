'use client';

import type { Me } from '@on-muhasebe/shared';
import { useMutation } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { write } from '@/lib/api';
import { formatMoment } from '@/lib/format';
import { useSessionChange } from '@/lib/session';
import { ErrorAlert } from './error-alert';
import { Button } from './ui/button';

/** Yönetici, müşterinin verisine baktığını her ekranda görür. */
export function SupportBanner({ support }: { support: NonNullable<Me['support']> }) {
  const t = useTranslations('Support');
  const locale = useLocale();
  const changeSession = useSessionChange();
  const leave = useMutation({
    mutationFn: () => write('POST', '/platform/support-access/leave'),
    onSuccess: () => changeSession('/admin'),
  });
  return (
    <div role="status" className="border-b border-warning/40 bg-warning-soft text-warning">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2 text-sm lg:px-8">
        <p className="min-w-0 flex-1 basis-64 font-medium">
          {t('banner', { date: formatMoment(support.expiresAt, locale) })}
        </p>
        <Button
          size="sm"
          variant="outline"
          disabled={leave.isPending}
          onClick={() => leave.mutate()}
        >
          {t('leave')}
        </Button>
        <ErrorAlert error={leave.error} />
      </div>
    </div>
  );
}
