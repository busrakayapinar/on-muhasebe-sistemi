'use client';

import {
  contentUrlSchema,
  type TenantExportList,
  tenantExportListSchema,
} from '@on-muhasebe/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { ErrorAlert } from '@/components/error-alert';
import { Section } from '@/components/section';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { read, write } from '@/lib/api';
import { formatBytes, formatMoment } from '@/lib/format';

const TONES: Record<TenantExportList['data'][number]['status'], BadgeTone> = {
  QUEUED: 'neutral',
  READY: 'income',
  FAILED: 'expense',
  EXPIRED: 'neutral',
};

export function TenantExports({ tenantId }: { tenantId: string | null }) {
  const t = useTranslations('TenantExports');
  const locale = useLocale();
  const client = useQueryClient();
  const key = ['tenant-exports', tenantId];
  const exports = useQuery({
    queryKey: key,
    queryFn: async () => (await read('/tenant-exports', tenantExportListSchema)).data,
    refetchInterval: ({ state }) =>
      state.data?.some(({ status }) => status === 'QUEUED') ? 3000 : false,
  });
  const request = useMutation({
    mutationFn: () => write('POST', '/tenant-exports'),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
  const download = useMutation({
    mutationFn: (id: string) =>
      write('POST', `/tenant-exports/${id}/download`, undefined, contentUrlSchema),
    // Adres dosya olarak iner; sayfa değişmez.
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const preparing = exports.data?.some(({ status }) => status === 'QUEUED');
  return (
    <Section
      title={t('title')}
      action={
        <Button
          size="sm"
          variant="outline"
          disabled={request.isPending || preparing}
          onClick={() => request.mutate()}
        >
          {preparing ? t('preparing') : t('prepare')}
        </Button>
      }
    >
      <p className="max-w-prose text-sm text-muted-foreground">{t('description')}</p>
      <ErrorAlert error={exports.error ?? request.error ?? download.error} />
      {exports.data && exports.data.length > 0 && (
        <ul className="divide-y">
          {exports.data.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1 basis-48">
                <p>{formatMoment(item.createdAt, locale)}</p>
                {item.status === 'READY' && item.expiresAt && item.sizeBytes !== null && (
                  <p className="text-sm text-muted-foreground">
                    {t('details', {
                      size: formatBytes(item.sizeBytes, locale),
                      date: formatMoment(item.expiresAt, locale),
                    })}
                  </p>
                )}
              </div>
              <Badge tone={TONES[item.status]}>{t(`status.${item.status}`)}</Badge>
              {item.status === 'READY' && (
                <Button
                  size="sm"
                  disabled={download.isPending}
                  onClick={() => download.mutate(item.id)}
                >
                  {t('download')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
