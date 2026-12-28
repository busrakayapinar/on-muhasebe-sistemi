'use client';

import { LEGAL_VERSION } from '@on-muhasebe/shared';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

/** Kayıt ve davet formlarının ortak onay kutusu. */
export function useLegalConsent() {
  const t = useTranslations('Legal');
  return {
    value: LEGAL_VERSION,
    label: t.rich('consent', {
      link: (chunks) => (
        <Link href="/legal" target="_blank" className="font-medium underline underline-offset-4">
          {chunks}
        </Link>
      ),
    }),
  };
}
