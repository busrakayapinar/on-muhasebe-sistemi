'use client';

import { forgotPasswordSchema } from '@on-muhasebe/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { AuthPanel } from '@/components/auth-panel';
import { SchemaForm } from '@/components/schema-form';
import { Link } from '@/i18n/navigation';
import { write } from '@/lib/api';

export default function ForgotPasswordPage() {
  const t = useTranslations('ForgotPassword');
  const [sent, setSent] = useState(false);
  const back = (
    <Link href="/login" className="text-sm underline underline-offset-4">
      {t('back')}
    </Link>
  );
  if (sent) {
    return (
      <AuthPanel title={t('sentTitle')} description={t('sentDescription')}>
        {back}
      </AuthPanel>
    );
  }
  return (
    <AuthPanel title={t('title')} description={t('description')}>
      <SchemaForm
        schema={forgotPasswordSchema}
        fields={[{ name: 'email', type: 'email', autoComplete: 'username' }]}
        submitLabel={t('submit')}
        onSubmit={async (values) => {
          await write('POST', '/auth/forgot-password', values);
          setSent(true);
        }}
      />
      {back}
    </AuthPanel>
  );
}
