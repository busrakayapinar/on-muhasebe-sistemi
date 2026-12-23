'use client';

import { inviteOwnerSchema, type Me, tenantMemberListSchema } from '@on-muhasebe/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { ErrorAlert } from '@/components/error-alert';
import { RequireSession } from '@/components/require-session';
import { SchemaForm } from '@/components/schema-form';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/form-controls';
import { read, write } from '@/lib/api';

export default function TeamPage() {
  return <RequireSession>{(me) => <Team me={me} />}</RequireSession>;
}

function Team({ me }: { me: Me }) {
  const t = useTranslations('Team');
  const company = useTranslations('Company');
  const client = useQueryClient();
  const [invited, setInvited] = useState<string>();
  const isOwner = me.tenants.some(({ id, isOwner }) => id === me.activeTenantId && isOwner);
  const key = ['tenant-members', me.activeTenantId];
  const members = useQuery({
    queryKey: key,
    queryFn: async () => (await read('/members', tenantMemberListSchema)).data,
    enabled: isOwner,
  });
  const change = useMutation({
    mutationFn: ({ userId, status }: { userId: string; status: 'ACTIVE' | 'DISABLED' }) =>
      write('PATCH', `/members/${userId}`, { status }),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });

  if (!isOwner) return <Alert tone="info">{t('ownersOnly')}</Alert>;
  if (members.isError) return <LoadError onRetry={() => void members.refetch()} />;
  if (!members.data) return <Loading />;
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="mt-1 text-muted-foreground">{t('description')}</p>
      </div>
      <ErrorAlert error={change.error} />
      <ul className="divide-y rounded-lg border bg-card">
        {members.data.map((member) => (
          <li key={member.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-medium break-words">{member.fullName}</p>
              <p className="text-sm break-all text-muted-foreground">{member.email}</p>
            </div>
            <span className="text-sm text-muted-foreground">
              {member.status === 'DISABLED'
                ? t('disabled')
                : member.isOwner
                  ? t('owner')
                  : t('member')}
            </span>
            {member.userId !== me.user.id &&
              (member.status === 'ACTIVE' ? (
                <ConfirmButton
                  label={t('disable')}
                  question={t('disableConfirm', { name: member.fullName })}
                  disabled={change.isPending}
                  onConfirm={() => change.mutate({ userId: member.userId, status: 'DISABLED' })}
                />
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={change.isPending}
                  onClick={() => change.mutate({ userId: member.userId, status: 'ACTIVE' })}
                >
                  {t('enable')}
                </Button>
              ))}
          </li>
        ))}
      </ul>
      <section className="max-w-md space-y-4 rounded-lg border bg-card p-6">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">{t('inviteOwner')}</h2>
          <p className="text-sm text-muted-foreground">{t('inviteOwnerDescription')}</p>
        </div>
        <SchemaForm
          resetOnSuccess
          schema={inviteOwnerSchema}
          defaultValues={{ email: '' }}
          fields={[{ name: 'email', type: 'email' }]}
          submitLabel={t('inviteSubmit')}
          onSubmit={async (values) => {
            setInvited(undefined);
            await write('POST', '/members/owner-invitations', values);
            setInvited(values.email);
          }}
        />
        {invited && <Alert tone="info">{company('invited', { email: invited })}</Alert>}
      </section>
    </div>
  );
}
