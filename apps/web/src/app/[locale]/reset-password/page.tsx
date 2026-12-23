'use client';

import { resetPasswordSchema } from '@on-muhasebe/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { AuthPanel } from '@/components/auth-panel';
import { SchemaForm } from '@/components/schema-form';
import { Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { write } from '@/lib/api';
import { useSessionChange } from '@/lib/session';
import { useLinkToken } from '@/lib/use-link-token';

export default function ResetPasswordPage() {
  const t = useTranslations('ResetPassword');
  const errors = useTranslations('Errors');
  const token = useLinkToken();
  const changeSession = useSessionChange();
  const [done, setDone] = useState(false);
  if (done) {
    return (
      <AuthPanel title={t('doneTitle')} description={t('doneDescription')}>
        <Button asChild>
          <Link href="/login">{t('login')}</Link>
        </Button>
      </AuthPanel>
    );
  }
  if (token === undefined) return <Loading />;
  if (token === null) return <AuthPanel title={t('title')} description={errors('LINK_INVALID')} />;
  return (
    <AuthPanel title={t('title')} description={t('description')}>
      <SchemaForm
        schema={resetPasswordSchema.pick({ password: true })}
        fields={[
          {
            name: 'password',
            label: 'newPassword',
            type: 'password',
            autoComplete: 'new-password',
            hint: 'passwordHint',
          },
        ]}
        submitLabel={t('submit')}
        onSubmit={async ({ password }) => {
          await write('POST', '/auth/reset-password', { token, password });
          setDone(true);
          await changeSession();
        }}
      />
    </AuthPanel>
  );
}
