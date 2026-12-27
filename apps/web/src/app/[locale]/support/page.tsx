'use client';

import {
  type ApproveAccessInput,
  createSupportRequestSchema,
  type Me,
  SUPPORT_DURATIONS,
  supportEventListSchema,
  type SupportRequestList,
  supportRequestListSchema,
} from '@on-muhasebe/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { ErrorAlert } from '@/components/error-alert';
import { PageHeader } from '@/components/page-header';
import { RequireSession } from '@/components/require-session';
import { SchemaForm } from '@/components/schema-form';
import { LoadError, Loading } from '@/components/states';
import { SupportStatusBadge } from '@/components/support-status';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Alert, Field, Select } from '@/components/ui/form-controls';
import { read, write } from '@/lib/api';
import { formatMoment } from '@/lib/format';
import { isTenantOwner, useCompanies } from '@/lib/session';

type SupportRequest = SupportRequestList['data'][number];

export default function SupportPage() {
  const t = useTranslations('Support');
  return (
    <RequireSession>
      {(me) =>
        isTenantOwner(me) ? <Support me={me} /> : <Alert tone="info">{t('ownersOnly')}</Alert>
      }
    </RequireSession>
  );
}

function Support({ me }: { me: Me }) {
  const t = useTranslations('Support');
  const client = useQueryClient();
  const companies = useCompanies(me.activeTenantId);
  const [events, setEvents] = useState<string>();
  const key = ['support-requests', me.activeTenantId];
  const refresh = () => client.invalidateQueries({ queryKey: key });
  const requests = useQuery({
    queryKey: key,
    queryFn: async () => (await read('/support-requests', supportRequestListSchema)).data,
    refetchInterval: 30_000,
  });
  if (requests.isError) return <LoadError onRetry={() => void requests.refetch()} />;
  if (!requests.data || !companies.data) return <Loading />;
  const [first] = companies.data;
  return (
    <div className="space-y-6">
      <PageHeader title={t('title')} description={t('description')} />
      {requests.data.length > 0 && (
        <ul className="space-y-4">
          {requests.data.map((request) => (
            <RequestCard
              key={request.id}
              request={request}
              onChange={refresh}
              onEvents={() => setEvents(request.id)}
            />
          ))}
        </ul>
      )}
      <section className="panel max-w-xl space-y-4 p-6">
        <div className="space-y-1">
          <h2 className="section-title">{t('newTitle')}</h2>
          <p className="text-sm text-muted-foreground">{t('newDescription')}</p>
        </div>
        {first ? (
          <SchemaForm
            resetOnSuccess
            schema={createSupportRequestSchema}
            defaultValues={{ companyId: first.id, reason: '' }}
            fields={[
              {
                name: 'companyId',
                options: companies.data.map(({ id, legalName }) => ({
                  value: id,
                  label: legalName,
                })),
              },
              { name: 'reason', hint: 'reasonHint' },
            ]}
            submitLabel={t('create')}
            onSubmit={async (values) => {
              await write('POST', '/support-requests', values);
              await refresh();
            }}
          />
        ) : (
          <p>{t('noCompany')}</p>
        )}
      </section>
      {events && <Events id={events} onClose={() => setEvents(undefined)} />}
    </div>
  );
}

function RequestCard(props: {
  request: SupportRequest;
  onChange: () => Promise<void>;
  onEvents: () => void;
}) {
  const { request } = props;
  const t = useTranslations('Support');
  const locale = useLocale();
  const id = useId();
  const [minutes, setMinutes] = useState<ApproveAccessInput['minutes']>(60);
  const approve = useMutation({
    mutationFn: (adminReason: string) =>
      write('POST', `/support-requests/${request.id}/approve`, { adminReason, minutes }),
    onSettled: props.onChange,
  });
  const end = useMutation({
    mutationFn: () => write('POST', `/support-requests/${request.id}/end`),
    onSettled: props.onChange,
  });
  const busy = approve.isPending || end.isPending;
  const { adminReason } = request;
  return (
    <li className="panel space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium break-words">{request.companyName}</p>
          <p className="text-sm text-muted-foreground">{formatMoment(request.createdAt, locale)}</p>
        </div>
        <SupportStatusBadge status={request.status} />
      </div>
      <p className="break-words">{request.reason}</p>
      {request.status === 'ACTIVE' && request.expiresAt && (
        <Alert tone="warning">
          {t('activeUntil', { date: formatMoment(request.expiresAt, locale) })}
        </Alert>
      )}
      {request.status === 'ACCESS_REQUESTED' && adminReason && (
        <div className="space-y-3 rounded-md border p-4">
          <p className="font-medium">{t('accessAsked')}</p>
          <p className="break-words">{adminReason}</p>
          <p className="text-sm text-muted-foreground">{t('accessScope')}</p>
          <div className="flex flex-wrap items-end gap-3">
            <Field id={id} label={t('duration')} className="w-40">
              <Select
                id={id}
                value={minutes}
                onChange={(event) =>
                  setMinutes(Number(event.target.value) as ApproveAccessInput['minutes'])
                }
              >
                {SUPPORT_DURATIONS.map((value) => (
                  <option key={value} value={value}>
                    {t('minutes', { minutes: value })}
                  </option>
                ))}
              </Select>
            </Field>
            <Button disabled={busy} onClick={() => approve.mutate(adminReason)}>
              {t('approve')}
            </Button>
          </div>
        </div>
      )}
      <ErrorAlert error={approve.error ?? end.error} />
      <div className="flex flex-wrap gap-2">
        {request.status !== 'ENDED' && (
          <ConfirmButton
            label={request.status === 'ACTIVE' ? t('endAccess') : t('close')}
            question={request.status === 'ACTIVE' ? t('endConfirm') : t('closeConfirm')}
            disabled={busy}
            onConfirm={() => end.mutate()}
          />
        )}
        <Button size="sm" variant="ghost" onClick={props.onEvents}>
          {t('events')}
        </Button>
      </div>
    </li>
  );
}

function Events({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useTranslations('Support');
  const actions = useTranslations('SupportEvents');
  const locale = useLocale();
  const events = useQuery({
    queryKey: ['support-events', id],
    queryFn: async () =>
      (await read(`/support-requests/${id}/events`, supportEventListSchema)).data,
    staleTime: 0,
  });
  return (
    <Dialog wide title={t('events')} onClose={onClose}>
      {events.isError ? (
        <LoadError onRetry={() => void events.refetch()} />
      ) : !events.data ? (
        <Loading />
      ) : (
        <ul className="divide-y">
          {events.data.map((event) => {
            const key = event.action.replace('support.', '') as Parameters<typeof actions.has>[0];
            return (
              <li key={event.id} className="py-2 text-sm">
                <p>
                  <span className="text-muted-foreground">{formatMoment(event.at, locale)}</span>{' '}
                  {actions.has(key) ? actions(key) : event.action}
                </p>
                {event.path && (
                  <p className="font-mono text-xs break-all text-muted-foreground">{event.path}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}
