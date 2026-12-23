'use client';

import {
  assignableRoles,
  companyMemberListSchema,
  type CompanyRole,
  invitationListSchema,
  inviteCompanyMemberSchema,
  type TenantRole,
} from '@on-muhasebe/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { ErrorAlert } from '@/components/error-alert';
import { SchemaForm } from '@/components/schema-form';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Alert, Select } from '@/components/ui/form-controls';
import { read, write } from '@/lib/api';

interface Props {
  companyId: string;
  role: TenantRole;
  userId: string;
}

export function Members({ companyId, role, userId }: Props) {
  const t = useTranslations('Company');
  const roles = useTranslations('Roles');
  const client = useQueryClient();
  const base = `/companies/${companyId}`;
  const key = ['company-people', companyId];
  const [invited, setInvited] = useState<string>();
  const people = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [members, invitations] = await Promise.all([
        read(`${base}/members`, companyMemberListSchema),
        read(`${base}/invitations`, invitationListSchema),
      ]);
      return { members: members.data, invitations: invitations.data };
    },
  });
  const change = useMutation({
    mutationFn: (request: { method: 'PATCH' | 'DELETE'; path: string; body?: object }) =>
      write(request.method, `${base}${request.path}`, request.body),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
  const assignable = assignableRoles(role);

  if (people.isError) return <LoadError onRetry={() => void people.refetch()} />;
  if (!people.data) return <Loading />;
  const { members, invitations } = people.data;

  return (
    <>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t('members')}</h2>
        <ErrorAlert error={change.error} />
        {members.length === 0 ? (
          <p>{t('noMembers')}</p>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {members.map((member) => {
              const manageable =
                member.userId !== userId && assignable.includes(member.role as CompanyRole);
              return (
                <li key={member.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="font-medium break-words">{member.fullName}</p>
                    <p className="text-sm break-all text-muted-foreground">{member.email}</p>
                  </div>
                  {manageable ? (
                    <>
                      <Select
                        aria-label={t('roleOf', { name: member.fullName })}
                        className="h-9 w-48 text-sm"
                        value={member.role}
                        disabled={change.isPending}
                        onChange={(event) =>
                          change.mutate({
                            method: 'PATCH',
                            path: `/members/${member.userId}`,
                            body: { role: event.target.value },
                          })
                        }
                      >
                        {assignable.map((value) => (
                          <option key={value} value={value}>
                            {roles(value)}
                          </option>
                        ))}
                      </Select>
                      <ConfirmButton
                        label={t('remove')}
                        question={t('removeConfirm', { name: member.fullName })}
                        disabled={change.isPending}
                        onConfirm={() =>
                          change.mutate({ method: 'DELETE', path: `/members/${member.userId}` })
                        }
                      />
                    </>
                  ) : (
                    <span className="text-sm text-muted-foreground">{roles(member.role)}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {invitations.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">{t('pending')}</h2>
          <ul className="divide-y rounded-lg border bg-card">
            {invitations.map((invitation) => (
              <li key={invitation.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <p className="min-w-0 flex-1 basis-48 break-all">{invitation.email}</p>
                <span className="text-sm text-muted-foreground">{roles(invitation.role)}</span>
                {assignable.includes(invitation.role as CompanyRole) && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={change.isPending}
                    onClick={() =>
                      change.mutate({ method: 'DELETE', path: `/invitations/${invitation.id}` })
                    }
                  >
                    {t('revoke')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="max-w-md space-y-4 rounded-lg border bg-card p-6">
        <h2 className="text-lg font-semibold">{t('invite')}</h2>
        <SchemaForm
          resetOnSuccess
          schema={inviteCompanyMemberSchema}
          defaultValues={{ email: '', role: 'ACCOUNTANT' }}
          fields={[
            { name: 'email', type: 'email' },
            {
              name: 'role',
              options: assignable.map((value) => ({ value, label: roles(value) })),
            },
          ]}
          submitLabel={t('inviteSubmit')}
          onSubmit={async (values) => {
            setInvited(undefined);
            await write('POST', `${base}/invitations`, values);
            setInvited(values.email);
            await client.invalidateQueries({ queryKey: key });
          }}
        />
        {invited && <Alert tone="info">{t('invited', { email: invited })}</Alert>}
      </section>
    </>
  );
}
