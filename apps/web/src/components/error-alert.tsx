'use client';

import { QUOTA_METRICS } from '@on-muhasebe/shared';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ApiRequestError } from '@/lib/api';
import { Alert } from './ui/form-controls';

export function ErrorAlert({ error }: { error: unknown }) {
  const t = useTranslations('Errors');
  const quota = useTranslations('Quota');
  if (!error) return null;
  const { code, serverMessage } =
    error instanceof ApiRequestError ? error : { code: 'UNKNOWN', serverMessage: undefined };
  if (error instanceof ApiRequestError && code === 'QUOTA_EXCEEDED') {
    const metric = QUOTA_METRICS.find((item) => error.fields.includes(item));
    return (
      <Alert tone="warning">
        {metric ? quota(metric) : serverMessage}{' '}
        <Link href="/billing" className="font-medium underline">
          {quota('upgrade')}
        </Link>
      </Alert>
    );
  }
  const key = code as Parameters<typeof t.has>[0];
  return <Alert tone="error">{t.has(key) ? t(key) : (serverMessage ?? t('UNKNOWN'))}</Alert>;
}
