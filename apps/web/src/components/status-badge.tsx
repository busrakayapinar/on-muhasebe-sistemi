'use client';

import type { JournalEntrySummary } from '@on-muhasebe/shared';
import { useTranslations } from 'next-intl';
import { Badge, type BadgeTone } from './ui/badge';

const TONES: Record<JournalEntrySummary['status'], BadgeTone> = {
  DRAFT: 'warning',
  POSTED: 'income',
  REVERSED: 'neutral',
};

/** Fişin ve fişe bağlı belgenin durumu. */
export function StatusBadge({ status }: { status: JournalEntrySummary['status'] }) {
  const t = useTranslations('Journal');
  return <Badge tone={TONES[status]}>{t(status)}</Badge>;
}
