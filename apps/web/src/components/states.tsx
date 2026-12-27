'use client';

import { Inbox } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Button } from './ui/button';
import { Alert } from './ui/form-controls';

export function Loading() {
  const t = useTranslations('Common');
  return (
    <div role="status" className="space-y-4">
      <span className="sr-only">{t('loading')}</span>
      <div className="h-8 w-48 rounded-md bg-muted motion-safe:animate-pulse" />
      <div className="h-32 rounded-xl bg-muted motion-safe:animate-pulse" />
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

/** Kayıt yokken ne yapılacağını söyleyen boş durum. */
export function EmptyState({ text, action }: { text: ReactNode; action?: ReactNode }) {
  return (
    <div className="panel flex flex-col items-center gap-4 border-dashed px-6 py-12 text-center">
      <Inbox aria-hidden className="size-8 text-muted-foreground" />
      <p role="status" className="max-w-prose text-pretty">
        {text}
      </p>
      {action}
    </div>
  );
}
