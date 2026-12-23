'use client';

import { useTranslations } from 'next-intl';
import { ApiRequestError } from '@/lib/api';
import { Alert } from './ui/form-controls';

export function ErrorAlert({ error }: { error: unknown }) {
  const t = useTranslations('Errors');
  if (!error) return null;
  const { code, serverMessage } =
    error instanceof ApiRequestError ? error : { code: 'UNKNOWN', serverMessage: undefined };
  const key = code as Parameters<typeof t.has>[0];
  return <Alert tone="error">{t.has(key) ? t(key) : (serverMessage ?? t('UNKNOWN'))}</Alert>;
}
