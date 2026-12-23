'use client';

import { mfaEnableSchema, mfaSetupSchema, recoveryCodesSchema } from '@on-muhasebe/shared';
import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import { useState } from 'react';
import { AuthPanel } from '@/components/auth-panel';
import { ErrorAlert } from '@/components/error-alert';
import { SchemaForm } from '@/components/schema-form';
import { Button } from '@/components/ui/button';
import { write } from '@/lib/api';

export function MfaSetup(props: { onStart: () => void; onDone: () => Promise<void> }) {
  const t = useTranslations('Mfa');
  const [codes, setCodes] = useState<string[]>();
  const start = useMutation({
    mutationFn: () => write('POST', '/auth/mfa/setup', undefined, mfaSetupSchema),
    onSuccess: props.onStart,
  });
  if (codes) return <RecoveryCodes codes={codes} onDone={props.onDone} />;
  if (!start.data) {
    return (
      <AuthPanel title={t('setupTitle')} description={t('setupRequired')}>
        <ErrorAlert error={start.error} />
        <Button disabled={start.isPending} onClick={() => start.mutate()}>
          {t('start')}
        </Button>
      </AuthPanel>
    );
  }
  return (
    <AuthPanel title={t('setupTitle')}>
      <ol className="list-decimal space-y-4 pl-5">
        <li>{t('step1')}</li>
        <li className="space-y-3">
          <p>{t('step2')}</p>
          <Image
            unoptimized
            src={start.data.qrDataUrl}
            alt={t('qrAlt')}
            width={224}
            height={224}
            className="rounded-md bg-white"
          />
          <p className="text-sm text-muted-foreground">{t('manual')}</p>
          <code className="block font-mono text-sm break-all">{start.data.secret}</code>
        </li>
        <li>{t('step3')}</li>
      </ol>
      <SchemaForm
        schema={mfaEnableSchema}
        fields={[{ name: 'code', inputMode: 'numeric', autoComplete: 'one-time-code' }]}
        submitLabel={t('enable')}
        onSubmit={async (values) => {
          const result = await write('POST', '/auth/mfa/enable', values, recoveryCodesSchema);
          setCodes(result.recoveryCodes);
        }}
      />
    </AuthPanel>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => Promise<void> }) {
  const t = useTranslations('Mfa');
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <AuthPanel title={t('codesTitle')} description={t('codesDescription')}>
      <ul className="grid gap-x-6 gap-y-1 font-mono text-sm sm:grid-cols-2">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <Button
        variant="outline"
        onClick={() =>
          void navigator.clipboard.writeText(codes.join('\n')).then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }
      >
        {copied ? t('copied') : t('copy')}
      </Button>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-5"
          checked={saved}
          onChange={(event) => setSaved(event.target.checked)}
        />
        {t('saved')}
      </label>
      <Button disabled={!saved} onClick={() => void onDone()}>
        {t('continue')}
      </Button>
    </AuthPanel>
  );
}
