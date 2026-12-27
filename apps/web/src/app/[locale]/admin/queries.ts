import { platformOverviewSchema } from '@on-muhasebe/shared';
import { queryOptions } from '@tanstack/react-query';
import { read } from '@/lib/api';

export const PLATFORM_KEY = ['platform'] as const;

/** Kendiliğinden yenilenmez: her istek panelin boşta kalma süresini sıfırlardı. */
export const quiet = { refetchOnWindowFocus: false, refetchOnReconnect: false } as const;

export const overviewQuery = queryOptions({
  ...quiet,
  queryKey: [...PLATFORM_KEY, 'overview'],
  queryFn: () => read('/platform/overview', platformOverviewSchema),
});
