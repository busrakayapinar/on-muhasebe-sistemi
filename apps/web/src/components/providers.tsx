'use client';

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { ApiRequestError } from '@/lib/api';
import { ME_KEY } from '@/lib/session';

const SESSION_ERRORS = ['UNAUTHENTICATED', 'MFA_REQUIRED', 'TENANT_REQUIRED'];

function createClient(): QueryClient {
  // Oturum başka yerden kapatıldıysa ekran durumu yeniden okur ve yönlendirir.
  const onError = (error: unknown) => {
    if (error instanceof ApiRequestError && SESSION_ERRORS.includes(error.code)) {
      void client.invalidateQueries({ queryKey: ME_KEY });
    }
  };
  const client = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (count, error) =>
          count < 1 && error instanceof ApiRequestError && error.code === 'NETWORK',
      },
    },
  });
  return client;
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(createClient);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
