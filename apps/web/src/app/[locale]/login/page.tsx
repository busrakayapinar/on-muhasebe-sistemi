'use client';

import { loginSchema } from '@on-muhasebe/shared';
import { useTranslations } from 'next-intl';
import { AuthPanel } from '@/components/auth-panel';
import { SchemaForm } from '@/components/schema-form';
import { Link } from '@/i18n/navigation';
import { write } from '@/lib/api';
import { useSessionChange } from '@/lib/session';

export default function LoginPage() {
  const t = useTranslations('Login');
  const changeSession = useSessionChange();
  return (
    <AuthPanel title={t('title')}>
      <SchemaForm
        schema={loginSchema}
        fields={[
          { name: 'email', type: 'email', autoComplete: 'username' },
          { name: 'password', type: 'password', autoComplete: 'current-password' },
        ]}
        submitLabel={t('submit')}
        onSubmit={async (values) => {
          await write('POST', '/auth/login', values);
          await changeSession('/');
        }}
      />
      <p className="text-sm">
        <Link href="/forgot-password" className="underline underline-offset-4">
          {t('forgot')}
        </Link>
      </p>
      <p className="text-sm">
        {t('noAccount')}{' '}
        <Link href="/register" className="underline underline-offset-4">
          {t('register')}
        </Link>
      </p>
    </AuthPanel>
  );
}
