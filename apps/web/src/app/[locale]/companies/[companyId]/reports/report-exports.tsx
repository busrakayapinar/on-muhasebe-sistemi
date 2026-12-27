'use client';

import {
  type Company,
  contentUrlSchema,
  type ReportExport,
  reportExportListSchema,
  type ReportFormat,
  reportFormats,
  type ReportQuery,
} from '@on-muhasebe/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileDown } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { ErrorAlert } from '@/components/error-alert';
import { Section } from '@/components/section';
import { LoadError, Loading } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { read, write } from '@/lib/api';
import { formatDay } from '@/lib/format';

const POLL_MS = 2000;
const TONES = { QUEUED: 'warning', READY: 'income', FAILED: 'expense' } as const;

/** Dosya arka planda üretilir; liste, bekleyen iş bitene kadar kendini yeniler. */
export function ReportExports(props: { company: Company; filters: ReportQuery | null }) {
  const { company, filters } = props;
  const t = useTranslations('Reports');
  const client = useQueryClient();
  const base = `/companies/${company.id}/report-exports`;
  const queryKey = ['report-exports', company.id];
  const list = useQuery({
    queryKey,
    queryFn: () => read(base, reportExportListSchema),
    refetchInterval: ({ state }) =>
      state.data?.data.some(({ status }) => status === 'QUEUED') ? POLL_MS : false,
  });
  const create = useMutation({
    mutationFn: (format: ReportFormat) => write('POST', base, { ...filters, format }),
    onSuccess: () => client.invalidateQueries({ queryKey }),
  });
  const save = useMutation({
    mutationFn: (id: string) =>
      write('POST', `${base}/${id}/download`, undefined, contentUrlSchema),
    onSuccess: ({ url }) => {
      const link = document.createElement('a');
      link.href = url;
      link.rel = 'noreferrer';
      link.click();
    },
  });
  return (
    <Section
      title={t('files')}
      action={
        filters && (
          <div className="flex flex-wrap gap-2">
            {reportFormats(filters.type).map((format) => (
              <Button
                key={format}
                variant="outline"
                disabled={create.isPending}
                onClick={() => create.mutate(format)}
              >
                <FileDown aria-hidden />
                {t('create', { format: t(format) })}
              </Button>
            ))}
          </div>
        )
      }
    >
      <ErrorAlert error={create.error ?? save.error} />
      {list.isError ? (
        <LoadError onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('noFiles')}</p>
      ) : (
        <ul className="divide-y" aria-live="polite">
          {list.data.data.map((item) => (
            <Item
              key={item.id}
              item={item}
              disabled={save.isPending}
              onDownload={() => save.mutate(item.id)}
            />
          ))}
        </ul>
      )}
    </Section>
  );
}

function Item(props: { item: ReportExport; disabled: boolean; onDownload: () => void }) {
  const { item, disabled, onDownload } = props;
  const t = useTranslations('Reports');
  const locale = useLocale();
  const end = formatDay(item.dateTo, locale);
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
      <div className="min-w-0">
        <p className="font-medium">
          {t(item.type)} · {t(item.format)}
        </p>
        <p className="text-muted-foreground">
          {item.type === 'AGING' ? end : `${formatDay(item.dateFrom, locale)} – ${end}`}
        </p>
        {item.status === 'FAILED' && (
          <p className="text-destructive">
            {t(item.failureCode === 'TOO_LARGE' ? 'tooLarge' : 'failed')}
          </p>
        )}
      </div>
      {item.status === 'READY' ? (
        <Button variant="outline" disabled={disabled} onClick={onDownload}>
          <Download aria-hidden />
          {t('download')}
        </Button>
      ) : (
        <Badge tone={TONES[item.status]}>{t(item.status)}</Badge>
      )}
    </li>
  );
}
