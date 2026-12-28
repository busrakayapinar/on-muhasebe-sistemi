'use client';

import { registerSchema } from '@on-muhasebe/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { AuthPanel } from '@/components/auth-panel';
import { useLegalConsent } from '@/components/legal-consent';
import { SchemaForm } from '@/components/schema-form';
import { Link } from '@/i18n/navigation';
import { write } from '@/lib/api';

export default function RegisterPage() {
  const t = useTranslations('Register');
  const consent = useLegalConsent();
  const [sent, setSent] = useState(false);
  if (sent) return <AuthPanel title={t('sentTitle')} description={t('sentDescription')} />;
  return (
    <AuthPanel title={t('title')} description={t('description')}>
      <SchemaForm
        schema={registerSchema}
        fields={[
          { name: 'fullName', autoComplete: 'name' },
          { name: 'tenantName', autoComplete: 'organization' },
          { name: 'email', type: 'email', autoComplete: 'username' },
          {
            name: 'password',
            type: 'password',
            autoComplete: 'new-password',
            hint: 'passwordHint',
          },
          { name: 'legalVersion', checkbox: consent },
        ]}
        submitLabel={t('submit')}
        onSubmit={async (values) => {
          await write('POST', '/auth/register', values);
          setSent(true);
        }}
      />
      <p className="text-sm">
        {t('haveAccount')}{' '}
        <Link href="/login" className="underline underline-offset-4">
          {t('login')}
        </Link>
      </p>
    </AuthPanel>
  );
}
