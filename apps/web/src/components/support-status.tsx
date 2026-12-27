'use client';

import type { SupportStatus } from '@on-muhasebe/shared';
import { useTranslations } from 'next-intl';
import { Badge, type BadgeTone } from './ui/badge';

const TONES: Record<SupportStatus, BadgeTone> = {
  OPEN: 'neutral',
  ACCESS_REQUESTED: 'warning',
  ACTIVE: 'expense',
  ENDED: 'neutral',
};

export function SupportStatusBadge({ status }: { status: SupportStatus }) {
  const t = useTranslations('SupportStatus');
  return <Badge tone={TONES[status]}>{t(status)}</Badge>;
}
