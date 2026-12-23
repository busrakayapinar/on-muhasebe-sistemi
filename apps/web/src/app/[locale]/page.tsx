'use client';

import { useEffect } from 'react';
import { LoadError, Loading } from '@/components/states';
import { useRouter } from '@/i18n/navigation';
import { homeFor, useMe } from '@/lib/session';

export default function HomePage() {
  const me = useMe();
  const router = useRouter();
  useEffect(() => {
    if (me.data !== undefined) router.replace(homeFor(me.data));
  }, [me.data, router]);
  return me.isError ? <LoadError onRetry={() => void me.refetch()} /> : <Loading />;
}
