/** Ödeme sağlayıcısının kart formu (ADR-012). */
const PAYMENT = 'https://*.iyzipay.com';

/**
 * İçerik güvenlik politikası. Script yalnızca bu yanıta özel nonce ile çalışır; enjekte edilen
 * script, adresi nereden olursa olsun çalışmaz.
 */
export function contentSecurityPolicy(options: {
  nonce: string;
  /** Tarayıcının imzalı adresle doğrudan bağlandığı dosya deposu. */
  storageOrigin: string | undefined;
  development: boolean;
}): string {
  const { nonce, storageOrigin, development } = options;
  const storage = storageOrigin ? [storageOrigin] : [];
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      // Next.js geliştirme sunucusu modülleri eval ile yükler.
      ...(development ? ["'unsafe-eval'"] : []),
    ],
    // Grafikler ve bileşen kitaplığı satır içi stil yazar.
    'style-src': ["'self'", "'unsafe-inline'", PAYMENT],
    'img-src': ["'self'", 'data:', 'blob:', PAYMENT, ...storage],
    'font-src': ["'self'", 'data:', PAYMENT],
    'connect-src': ["'self'", PAYMENT, ...storage, ...(development ? ['ws:'] : [])],
    'frame-src': [PAYMENT],
    'form-action': ["'self'", PAYMENT],
    'worker-src': ["'self'", 'blob:'],
    'media-src': ["'self'", 'blob:'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}
