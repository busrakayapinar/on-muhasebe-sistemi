'use client';

import { companyListSchema, isMfaSatisfied, type Me, meSchema } from '@on-muhasebe/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useRouter } from '@/i18n/navigation';
import { ApiRequestError, read } from './api';

export const ME_KEY = ['me'] as const;

/** Oturum yoksa `null`. Bu yalnızca ekran içindir; erişimi her istekte sunucu denetler. */
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async (): Promise<Me | null> => {
      try {
        return await read('/auth/me', meSchema);
      } catch (error) {
        if (error instanceof ApiRequestError && error.code === 'UNAUTHENTICATED') return null;
        throw error;
      }
    },
    // Sahibi erişimi sonlandırınca destek ekranı da kısa sürede kapanır.
    refetchInterval: ({ state }) => (state.data?.support ? 30_000 : false),
  });
}

export function useCompanies(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ['companies', tenantId],
    queryFn: async () => (await read('/companies', companyListSchema)).data,
    enabled: Boolean(tenantId),
  });
}

export const isTenantOwner = (me: Me) =>
  me.tenants.some(({ id, isOwner }) => id === me.activeTenantId && isOwner);

export function homeFor(me: Me | null): '/login' | '/mfa' | '/companies' {
  if (!me) return '/login';
  return isMfaSatisfied(me.mfa.state) ? '/companies' : '/mfa';
}

/** Kullanıcı veya hesap değişince önbellek sıfırlanıp yeniden okunur; önceki kişinin verisi ekranda kalamaz. */
export function useSessionChange() {
  const client = useQueryClient();
  const router = useRouter();
  return useCallback(
    async (path?: string) => {
      await client.cancelQueries();
      await client.resetQueries();
      if (path) router.replace(path);
    },
    [client, router],
  );
}
