'use client';

import { type Me, mfaDisableSchema, sessionListSchema } from '@on-muhasebe/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { ErrorAlert } from '@/components/error-alert';
import { RequireSession } from '@/components/require-session';
import { SchemaForm } from '@/components/schema-form';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { read, write } from '@/lib/api';
import { useSessionChange } from '@/lib/session';

export default function SecurityPage() {
  const t = useTranslations('Security');
  return (
    <RequireSession>
      {(me) => (
        <div className="space-y-8">
          <h1 className="text-2xl font-semibold">{t('title')}</h1>
          <Sessions />
          <Mfa me={me} />
        </div>
      )}
    </RequireSession>
  );
}

function Sessions() {
  const t = useTranslations('Security');
  const format = useFormatter();
  const client = useQueryClient();
  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: async () => (await read('/auth/sessions', sessionListSchema)).data,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => write('DELETE', `/auth/sessions/${id}`),
    onSettled: () => client.invalidateQueries({ queryKey: ['sessions'] }),
  });
  if (sessions.isError) return <LoadError onRetry={() => void sessions.refetch()} />;
  if (!sessions.data) return <Loading />;
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{t('sessions')}</h2>
      <ErrorAlert error={revoke.error} />
      <ul className="divide-y rounded-lg border bg-card">
        {sessions.data.map((session) => (
          <li key={session.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-medium">
                {describeDevice(session.userAgent) ?? t('unknownDevice')}
              </p>
              <p className="text-sm text-muted-foreground">
                {t('started', {
                  date: format.dateTime(new Date(session.createdAt), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  }),
                })}
              </p>
            </div>
            {session.current ? (
              <span className="text-sm text-muted-foreground">{t('current')}</span>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={revoke.isPending}
                onClick={() => revoke.mutate(session.id)}
              >
                {t('revoke')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Tarayıcı bilgisinden kaba bir ad çıkarır; güvenlik kararı için kullanılmaz. */
function describeDevice(userAgent: string | null): string | null {
  if (!userAgent) return null;
  const find = (names: readonly (readonly [pattern: string, name: string])[]) =>
    names.find(([pattern]) => userAgent.includes(pattern))?.[1];
  const browser = find([
    ['Edg/', 'Edge'],
    ['OPR/', 'Opera'],
    ['Firefox/', 'Firefox'],
    ['Chrome/', 'Chrome'],
    ['Safari/', 'Safari'],
  ]);
  const system = find([
    ['Windows', 'Windows'],
    ['Android', 'Android'],
    ['iPhone', 'iPhone'],
    ['iPad', 'iPad'],
    ['Mac OS', 'macOS'],
    ['Linux', 'Linux'],
  ]);
  return [browser, system].filter(Boolean).join(', ') || null;
}

function Mfa({ me }: { me: Me }) {
  const t = useTranslations('Security');
  const changeSession = useSessionChange();
  return (
    <section className="max-w-md space-y-4">
      <h2 className="text-lg font-semibold">{t('mfa')}</h2>
      <p>{me.mfa.enabled ? t('mfaOn') : t('mfaOff')}</p>
      {me.mfa.enabled ? (
        <SchemaForm
          schema={mfaDisableSchema}
          fields={[
            { name: 'password', type: 'password', autoComplete: 'current-password' },
            { name: 'code', inputMode: 'numeric', autoComplete: 'one-time-code' },
          ]}
          submitLabel={t('disable')}
          onSubmit={async (values) => {
            await write('POST', '/auth/mfa/disable', values);
            await changeSession('/mfa');
          }}
        />
      ) : (
        <Button asChild>
          <Link href="/mfa">{t('setup')}</Link>
        </Button>
      )}
    </section>
  );
}
