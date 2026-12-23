'use client';

import { verifyEmailSchema } from '@on-muhasebe/shared';
import { useTranslations } from 'next-intl';
import { AuthPanel } from '@/components/auth-panel';
import { SchemaForm } from '@/components/schema-form';
import { Loading } from '@/components/states';
import { write } from '@/lib/api';
import { useSessionChange } from '@/lib/session';
import { useLinkToken } from '@/lib/use-link-token';

export default function VerifyEmailPage() {
  const t = useTranslations('VerifyEmail');
  const token = useLinkToken();
  const changeSession = useSessionChange();
  if (token === undefined) return <Loading />;
  if (token === null) return <AuthPanel title={t('title')} description={t('missing')} />;
  return (
    <AuthPanel title={t('title')} description={t('description')}>
      <SchemaForm
        schema={verifyEmailSchema.pick({ password: true })}
        fields={[{ name: 'password', type: 'password', autoComplete: 'current-password' }]}
        submitLabel={t('submit')}
        onSubmit={async ({ password }) => {
          await write('POST', '/auth/verify-email', { token, password });
          await changeSession('/');
        }}
      />
    </AuthPanel>
  );
}
