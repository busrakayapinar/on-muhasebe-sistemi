'use client';

import { acceptInvitationSchema, invitationPreviewSchema } from '@on-muhasebe/shared';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { AuthPanel } from '@/components/auth-panel';
import { ErrorAlert } from '@/components/error-alert';
import { useLegalConsent } from '@/components/legal-consent';
import { SchemaForm } from '@/components/schema-form';
import { Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { write } from '@/lib/api';
import { useLinkToken } from '@/lib/use-link-token';

const existingSchema = acceptInvitationSchema.pick({ password: true });
const newSchema = acceptInvitationSchema
  .pick({ fullName: true, password: true, legalVersion: true })
  .required();

export default function InvitePage() {
  const t = useTranslations('Invite');
  const roles = useTranslations('Roles');
  const fields = useTranslations('Fields');
  const consent = useLegalConsent();
  const token = useLinkToken();
  const [done, setDone] = useState(false);
  const preview = useQuery({
    queryKey: ['invitation', token],
    queryFn: () => write('POST', '/auth/invitations/preview', { token }, invitationPreviewSchema),
    enabled: Boolean(token) && !done,
  });

  if (done) {
    return (
      <AuthPanel title={t('doneTitle')} description={t('doneDescription')}>
        <Button asChild>
          <Link href="/login">{t('login')}</Link>
        </Button>
      </AuthPanel>
    );
  }
  if (token === null) return <AuthPanel title={t('title')} description={t('missing')} />;
  if (preview.isError) {
    return (
      <AuthPanel title={t('title')}>
        <ErrorAlert error={preview.error} />
      </AuthPanel>
    );
  }
  if (!preview.data) return <Loading />;

  const { tenantName, companyName, email, role, accountExists } = preview.data;
  const accept = async (values: { password: string; fullName?: string; legalVersion?: string }) => {
    await write('POST', '/auth/invitations/accept', { token, ...values });
    setDone(true);
  };
  const facts = [
    [t('tenant'), tenantName],
    ...(companyName ? [[t('company'), companyName]] : []),
    [fields('role'), roles(role)],
    [fields('email'), email],
  ];
  return (
    <AuthPanel title={t('title')} description={accountExists ? t('existing') : t('new')}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {accountExists ? (
        <SchemaForm
          schema={existingSchema}
          fields={[{ name: 'password', type: 'password', autoComplete: 'current-password' }]}
          submitLabel={t('accept')}
          onSubmit={accept}
        />
      ) : (
        <SchemaForm
          schema={newSchema}
          fields={[
            { name: 'fullName', autoComplete: 'name' },
            {
              name: 'password',
              type: 'password',
              autoComplete: 'new-password',
              hint: 'passwordHint',
            },
            { name: 'legalVersion', checkbox: consent },
          ]}
          submitLabel={t('accept')}
          onSubmit={accept}
        />
      )}
    </AuthPanel>
  );
}
