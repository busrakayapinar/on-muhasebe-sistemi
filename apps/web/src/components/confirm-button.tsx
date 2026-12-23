'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from './ui/button';

/** Erişim kaldıran işlemler için iki adımlı düğme. */
export function ConfirmButton(props: {
  label: string;
  question: string;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  const t = useTranslations('Common');
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button size="sm" variant="outline" disabled={props.disabled} onClick={() => setAsking(true)}>
        {props.label}
      </Button>
    );
  }
  return (
    <div role="group" aria-label={props.question} className="space-y-2">
      <p className="max-w-xs text-sm">{props.question}</p>
      <div className="flex gap-2">
        <Button
          size="sm"
          autoFocus
          onClick={() => {
            setAsking(false);
            props.onConfirm();
          }}
        >
          {props.label}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
          {t('cancel')}
        </Button>
      </div>
    </div>
  );
}
