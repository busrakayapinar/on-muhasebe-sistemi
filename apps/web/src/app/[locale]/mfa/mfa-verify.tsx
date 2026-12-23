'use client';

import { mfaEnableSchema, recoveryCodeInputSchema } from '@on-muhasebe/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { AuthPanel } from '@/components/auth-panel';
import { SchemaForm } from '@/components/schema-form';
import { Button } from '@/components/ui/button';
import { write } from '@/lib/api';

export function MfaVerify({ onDone }: { onDone: () => Promise<void> }) {
  const t = useTranslations('Mfa');
  const [recovery, setRecovery] = useState(false);
  const submit = async (values: { code: string } | { recoveryCode: string }) => {
    await write('POST', '/auth/mfa/verify', values);
    await onDone();
  };
  return (
    <AuthPanel
      title={t('verifyTitle')}
      description={recovery ? t('recoveryDescription') : t('verifyDescription')}
    >
      {recovery ? (
        <SchemaForm
          key="recovery"
          schema={recoveryCodeInputSchema}
          fields={[{ name: 'recoveryCode' }]}
          submitLabel={t('verify')}
          onSubmit={submit}
        />
      ) : (
        <SchemaForm
          key="code"
          schema={mfaEnableSchema}
          fields={[{ name: 'code', inputMode: 'numeric', autoComplete: 'one-time-code' }]}
          submitLabel={t('verify')}
          onSubmit={submit}
        />
      )}
      <Button variant="ghost" size="sm" onClick={() => setRecovery(!recovery)}>
        {recovery ? t('useCode') : t('useRecovery')}
      </Button>
    </AuthPanel>
  );
}
