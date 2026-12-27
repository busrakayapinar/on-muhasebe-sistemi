'use client';

import {
  type Company,
  hasPermission,
  inboxAddressSchema,
  type InboxOverview,
  inboxOverviewSchema,
} from '@on-muhasebe/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { ConfirmButton } from '@/components/confirm-button';
import { ErrorAlert } from '@/components/error-alert';
import { PageHeader } from '@/components/page-header';
import { Section } from '@/components/section';
import { EmptyState, LoadError, Loading } from '@/components/states';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/form-controls';
import { Link } from '@/i18n/navigation';
import { read, write } from '@/lib/api';
import { formatMoment } from '@/lib/format';

export default function InboxPage() {
  return <CompanyScreen>{(company) => <Inbox company={company} />}</CompanyScreen>;
}

function Inbox({ company }: { company: Company }) {
  const t = useTranslations('Inbox');
  const inbox = useQuery({
    queryKey: ['inbox', company.id],
    queryFn: () => read(`/companies/${company.id}/inbox`, inboxOverviewSchema),
  });
  return (
    <section className="space-y-5">
      <PageHeader title={t('title')} description={t('intro')} />
      {inbox.isError ? (
        <LoadError onRetry={() => void inbox.refetch()} />
      ) : !inbox.data ? (
        <Loading />
      ) : (
        <>
          {inbox.data.enabled ? (
            <Address company={company} address={inbox.data.address} />
          ) : (
            <Alert tone="info">{t('disabled')}</Alert>
          )}
          {inbox.data.messages.length > 0 ? (
            <Messages company={company} messages={inbox.data.messages} />
          ) : (
            inbox.data.enabled && <EmptyState text={t('empty')} />
          )}
        </>
      )}
    </section>
  );
}

function Address({ company, address }: { company: Company; address: string | null }) {
  const t = useTranslations('Inbox');
  const client = useQueryClient();
  const [copied, setCopied] = useState<boolean>();
  const canManage = hasPermission(company.role, 'inbox.manage');
  const renew = useMutation({
    mutationFn: () =>
      write('POST', `/companies/${company.id}/inbox/address`, undefined, inboxAddressSchema),
    onSuccess: () => {
      setCopied(undefined);
      return client.invalidateQueries({ queryKey: ['inbox', company.id] });
    },
  });
  if (!hasPermission(company.role, 'document.upload')) return null;
  const copy = () =>
    navigator.clipboard.writeText(address ?? '').then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return (
    <Section title={t('address')}>
      {address ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <code className="min-w-0 rounded-md bg-muted px-3 py-2 text-sm break-all select-all">
              {address}
            </code>
            <Button size="sm" variant="outline" onClick={() => void copy()}>
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              {t('copy')}
            </Button>
          </div>
          <p role="status" className="text-sm text-muted-foreground">
            {copied === undefined ? t('addressHint') : t(copied ? 'copied' : 'copyFailed')}
          </p>
          {canManage && (
            <ConfirmButton
              label={t('renew')}
              question={t('renewConfirm')}
              disabled={renew.isPending}
              onConfirm={() => renew.mutate()}
            />
          )}
        </>
      ) : canManage ? (
        <>
          <p className="text-sm">{t('noAddress')}</p>
          <Button disabled={renew.isPending} onClick={() => renew.mutate()}>
            {t('create')}
          </Button>
        </>
      ) : (
        <p className="text-sm">{t('askAdmin')}</p>
      )}
      <ErrorAlert error={renew.error} />
    </Section>
  );
}

const TONES: Record<InboxOverview['messages'][number]['attachments'][number]['status'], BadgeTone> =
  { ACCEPTED: 'income', DUPLICATE: 'neutral', REJECTED: 'warning' };

function Messages(props: { company: Company; messages: InboxOverview['messages'] }) {
  const t = useTranslations('Inbox');
  const locale = useLocale();
  return (
    <ul className="space-y-3">
      {props.messages.map((message) => (
        <li key={message.id} className="panel space-y-3 p-4 sm:p-5">
          <div>
            <p className="font-medium break-words">{message.subject || t('noSubject')}</p>
            <p className="text-sm break-all text-muted-foreground">
              {message.sender} · {formatMoment(message.receivedAt, locale)}
            </p>
          </div>
          {message.attachments.length === 0 ? (
            <p className="text-sm">{t('noAttachments')}</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {message.attachments.map((item, index) => (
                <li key={index} className="flex flex-wrap items-center gap-2">
                  {item.documentFileId ? (
                    <Link
                      className="row-link break-all"
                      href={`/companies/${props.company.id}/document-files/${item.documentFileId}`}
                    >
                      {item.fileName}
                    </Link>
                  ) : (
                    <span className="break-all">{item.fileName}</span>
                  )}
                  <Badge tone={TONES[item.status]}>{t(`statuses.${item.status}`)}</Badge>
                  {item.reason && (
                    <span className="text-muted-foreground">{t(`reasons.${item.reason}`)}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}
