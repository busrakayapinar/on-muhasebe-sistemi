'use client';

import type { Me } from '@on-muhasebe/shared';
import { type ReactNode, useEffect } from 'react';
import { useRouter } from '@/i18n/navigation';
import { homeFor, useMe } from '@/lib/session';
import { LoadError, Loading } from './states';

/** Oturumu veya MFA adımı eksik kullanıcıyı ilgili ekrana gönderir. */
export function RequireSession({ children }: { children: (me: Me) => ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const target = me.data === undefined ? undefined : homeFor(me.data);
  const allowed = target === '/companies';

  useEffect(() => {
    if (target && !allowed) router.replace(target);
  }, [target, allowed, router]);

  if (me.isError) return <LoadError onRetry={() => void me.refetch()} />;
  return allowed && me.data ? children(me.data) : <Loading />;
}
