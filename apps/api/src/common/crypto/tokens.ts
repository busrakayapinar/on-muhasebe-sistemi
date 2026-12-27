import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Oturum, bağlantı ve davet token'ı: 256 bit rastgele. Veritabanında yalnızca özeti durur. */
export function createToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: sha256(token) };
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** İmza karşılaştırması; süre, kaç karakterin doğru olduğunu ele vermez. */
export function sameText(received: unknown, expected: string): boolean {
  if (typeof received !== 'string') return false;
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(received), digest(expected));
}
