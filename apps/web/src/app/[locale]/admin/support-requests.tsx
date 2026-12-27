'use client';

import {
  enteredSupportSchema,
  platformSupportListSchema,
  requestAccessSchema,
} from '@on-muhasebe/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ErrorAlert } from '@/components/error-alert';
import { SchemaForm } from '@/components/schema-form';
import { EmptyState, LoadError, Loading } from '@/components/states';
import { SupportStatusBadge } from '@/components/support-status';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { read, write } from '@/lib/api';
import { formatMoment } from '@/lib/format';
import { useSessionChange } from '@/lib/session';
import { PLATFORM_KEY, quiet } from './queries';

export function SupportRequests() {
  const t = useTranslations('Admin');
  const locale = useLocale();
  const client = useQueryClient();
  const changeSession = useSessionChange();
  const [asking, setAsking] = useState<string>();
  const key = [...PLATFORM_KEY, 'support'];
  const requests = useQuery({
    ...quiet,
    queryKey: key,
    queryFn: async () => (await read('/platform/support-requests', platformSupportListSchema)).data,
    staleTime: 0,
  });
  const enter = useMutation({
    mutationFn: (id: string) =>
      write('POST', `/platform/support-requests/${id}/enter`, undefined, enteredSupportSchema),
    onSuccess: ({ companyId }) => changeSession(`/companies/${companyId}`),
    onError: () => client.invalidateQueries({ queryKey: key }),
  });
  if (requests.isError) return <LoadError onRetry={() => void requests.refetch()} />;
  if (!requests.data) return <Loading />;
  if (requests.data.length === 0) return <EmptyState text={t('noSupport')} />;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t('supportNote')}</p>
      <ErrorAlert error={enter.error} />
      <ul className="space-y-4">
        {requests.data.map((request) => (
          <li key={request.id} className="panel space-y-3 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium break-words">{request.tenantName}</p>
                <p className="text-sm text-muted-foreground">
                  {formatMoment(request.createdAt, locale)}
                </p>
              </div>
              <SupportStatusBadge status={request.status} />
            </div>
            <p className="break-words">{request.reason}</p>
            {request.status === 'OPEN' && (
              <Button size="sm" variant="outline" onClick={() => setAsking(request.id)}>
                {t('askAccess')}
              </Button>
            )}
            {request.status === 'ACCESS_REQUESTED' && (
              <p className="text-sm text-muted-foreground">{t('waitingApproval')}</p>
            )}
            {request.status === 'ACTIVE' && request.mine && request.expiresAt && (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  size="sm"
                  disabled={enter.isPending}
                  onClick={() => enter.mutate(request.id)}
                >
                  {t('enter')}
                </Button>
                <span className="text-sm text-muted-foreground">
                  {t('until', { date: formatMoment(request.expiresAt, locale) })}
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {asking && (
        <Dialog title={t('askAccess')} onClose={() => setAsking(undefined)}>
          <p className="text-sm text-muted-foreground">{t('askNote')}</p>
          <SchemaForm
            schema={requestAccessSchema}
            fields={[{ name: 'reason', hint: 'reasonHint' }]}
            submitLabel={t('sendRequest')}
            onSubmit={async (values) => {
              await write('POST', `/platform/support-requests/${asking}/request-access`, values);
              await client.invalidateQueries({ queryKey: key });
              setAsking(undefined);
            }}
          />
        </Dialog>
      )}
    </div>
  );
}
