'use client';

import { useEffect, useState } from 'react';

/**
 * E-posta bağlantısındaki token'ı `#` sonrasından okur ve adres çubuğundan siler.
 * `undefined`: henüz okunmadı, `null`: bağlantıda token yok.
 */
export function useLinkToken(): string | null | undefined {
  const [token, setToken] = useState<string | null>();
  useEffect(() => {
    const value = window.location.hash.slice(1);
    if (value) {
      window.history.replaceState(null, '', window.location.pathname);
      setToken(value);
    } else {
      setToken((current) => current ?? null);
    }
  }, []);
  return token;
}
