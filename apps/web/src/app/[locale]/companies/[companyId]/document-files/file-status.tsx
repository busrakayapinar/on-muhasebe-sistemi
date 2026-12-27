'use client';

import type { OcrStatus } from '@on-muhasebe/shared';
import { useTranslations } from 'next-intl';
import { Badge, type BadgeTone } from '@/components/ui/badge';

const TONES: Record<OcrStatus, BadgeTone> = {
  QUEUED: 'neutral',
  READY: 'income',
  NEEDS_REVIEW: 'warning',
  MANUAL: 'warning',
  APPROVED: 'income',
  DISCARDED: 'neutral',
};

export function FileStatusBadge({ status }: { status: OcrStatus }) {
  const t = useTranslations('DocumentFiles');
  return <Badge tone={TONES[status]}>{t(`statuses.${status}`)}</Badge>;
}
