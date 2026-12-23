'use client';

import { useTranslations } from 'next-intl';
import { Button } from './ui/button';
import { Alert } from './ui/form-controls';

export function Loading() {
  const t = useTranslations('Common');
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">{t('loading')}</span>
      <div className="h-7 w-48 rounded-md bg-muted motion-safe:animate-pulse" />
      <div className="h-24 rounded-lg bg-muted motion-safe:animate-pulse" />
    </div>
  );
}

export function LoadError({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('Common');
  return (
    <div className="space-y-3">
      <Alert tone="error">{t('loadError')}</Alert>
      <Button variant="outline" onClick={onRetry}>
        {t('retry')}
      </Button>
    </div>
  );
}
