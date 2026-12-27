'use client';

import { type Me, mfaEnableSchema, PLATFORM_IDLE_MINUTES } from '@on-muhasebe/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { AuthPanel } from '@/components/auth-panel';
import { PageHeader } from '@/components/page-header';
import { RequireSession } from '@/components/require-session';
import { SchemaForm } from '@/components/schema-form';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/form-controls';
import { ApiRequestError, write } from '@/lib/api';
import { Overview } from './overview';
import { Plans } from './plans';
import { overviewQuery, PLATFORM_KEY } from './queries';
import { SupportRequests } from './support-requests';
import { Tenants } from './tenants';

const TABS = { overview: Overview, tenants: Tenants, support: SupportRequests, plans: Plans };
type Tab = keyof typeof TABS;

export default function AdminPage() {
  const t = useTranslations('Admin');
  return (
    <RequireSession>
      {(me: Me) => (me.isPlatformAdmin ? <Admin /> : <Alert tone="info">{t('adminsOnly')}</Alert>)}
    </RequireSession>
  );
}

function Admin() {
  const t = useTranslations('Admin');
  const client = useQueryClient();
  const [locked, setLocked] = useState(false);
  const [tab, setTab] = useState<Tab>('overview');
  const overview = useQuery({ ...overviewQuery, enabled: !locked });
  const refused =
    overview.error instanceof ApiRequestError && overview.error.code === 'PLATFORM_LOCKED';
  const closed = locked || refused;

  const lock = useCallback(() => setLocked(true), []);
  useIdle(!closed, lock);
  // Sekmelerden birinin isteği kilide takılırsa bütün panel kapanır.
  useEffect(
    () =>
      client.getQueryCache().subscribe((event) => {
        if (event.type !== 'updated' || event.action.type !== 'error') return;
        const { error } = event.action;
        const denied = error instanceof ApiRequestError && error.code === 'PLATFORM_LOCKED';
        if (denied && event.query.queryKey[0] === PLATFORM_KEY[0]) lock();
      }),
    [client, lock],
  );
  // Kilitliyken önceki veri bellekte de kalmaz.
  useEffect(() => {
    if (locked) client.removeQueries({ queryKey: PLATFORM_KEY });
  }, [client, locked]);

  if (closed) {
    return (
      <AuthPanel title={t('unlockTitle')} description={t('unlockDescription')}>
        <SchemaForm
          schema={mfaEnableSchema}
          fields={[{ name: 'code', inputMode: 'numeric', autoComplete: 'one-time-code' }]}
          submitLabel={t('unlock')}
          onSubmit={async (values) => {
            await write('POST', '/platform/session', values);
            await client.fetchQuery({ ...overviewQuery, staleTime: 0 });
            setLocked(false);
          }}
        />
      </AuthPanel>
    );
  }
  if (overview.isError) return <LoadError onRetry={() => void overview.refetch()} />;
  if (!overview.data) return <Loading />;
  const Content = TABS[tab];
  return (
    <div className="space-y-6">
      <PageHeader title={t('title')} description={t('description')} />
      <div role="group" aria-label={t('title')} className="flex flex-wrap gap-2">
        {(Object.keys(TABS) as Tab[]).map((name) => (
          <Button
            key={name}
            size="sm"
            variant="outline"
            aria-pressed={tab === name}
            onClick={() => setTab(name)}
          >
            {t(`tabs.${name}`)}
          </Button>
        ))}
      </div>
      <Content />
    </div>
  );
}

/** Sunucu süreyi istekle sayar; ekranda kalan veri de aynı sürede gizlenir. */
function useIdle(enabled: boolean, onIdle: () => void) {
  useEffect(() => {
    if (!enabled) return;
    let timer: number;
    const restart = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(onIdle, PLATFORM_IDLE_MINUTES * 60 * 1000);
    };
    const events = ['pointerdown', 'keydown'] as const;
    restart();
    for (const name of events) window.addEventListener(name, restart);
    return () => {
      window.clearTimeout(timer);
      for (const name of events) window.removeEventListener(name, restart);
    };
  }, [enabled, onIdle]);
}
