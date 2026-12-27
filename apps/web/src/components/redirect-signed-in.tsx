'use client';

import { useEffect } from 'react';
import { useRouter } from '@/i18n/navigation';
import { homeFor, useMe } from '@/lib/session';

/** Oturumu olan ziyaretçiyi kendi ekranına gönderir. API yanıt vermezse sayfa olduğu gibi kalır. */
export function RedirectSignedIn() {
  const { data } = useMe();
  const router = useRouter();
  useEffect(() => {
    if (data) router.replace(homeFor(data));
  }, [data, router]);
  return null;
}
