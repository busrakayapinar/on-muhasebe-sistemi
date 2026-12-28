import createMiddleware from 'next-intl/middleware';
import { NextRequest, type NextResponse } from 'next/server';
import { routing } from './i18n/routing';
import { contentSecurityPolicy } from './lib/csp';

const localize = createMiddleware(routing);
const development = process.env.NODE_ENV === 'development';

export default function middleware(request: NextRequest): NextResponse {
  const nonce = btoa(crypto.randomUUID());
  const storage = process.env.S3_ENDPOINT ?? (development ? 'http://127.0.0.1:8333' : undefined);
  const policy = contentSecurityPolicy({
    nonce,
    storageOrigin: storage && new URL(storage).origin,
    development,
  });
  // Next.js nonce'u istek başlığındaki politikadan okur ve kendi script'lerine ekler.
  const headers = new Headers(request.headers);
  headers.set('Content-Security-Policy', policy);
  const response = localize(new NextRequest(request, { headers }));
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

// Node ortamı: ayarlar derlemede değil, çalışırken okunur.
export const config = { runtime: 'nodejs', matcher: ['/((?!api|_next|.*\\..*).*)'] };
