export const MASK = '[GİZLİ]';

const SENSITIVE_NAMES = [
  ...['password', 'passwordHash', 'parola', 'secret', 'token', 'tokenHash', 'accessToken'],
  ...['refreshToken', 'apiKey', 'authorization', 'cookie', 'setCookie', 'mfaSecret'],
  ...['mfaSecretEnc', 'totp', 'otp', 'tckn', 'vkn', 'taxNumber', 'nationalId', 'iban'],
  ...['email', 'phone', 'databaseUrl', 'redisUrl', 'secretAccessKey', 'accessKeyId'],
  ...['rawJson', 'normalizedFieldsJson', 'documentContent', 'body'],
];

const SENSITIVE_KEYS = new Set(SENSITIVE_NAMES.map(normalizeKey));

/** Pino'nun alt logger alanları formatter'dan geçmez; onlar için `redact` yolları. */
export const REDACT_PATHS = [
  ...new Set(
    SENSITIVE_NAMES.flatMap((name) => [
      name,
      name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
    ]),
  ),
];

const MAX_DEPTH = 8;

function normalizeKey(key: string): string {
  return key.replace(/[^a-z0-9]/gi, '').toLowerCase();
}

const UUID_OR_ID_NUMBER = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|(?<!\d)\d{10,11}(?!\d)/gi;

/** Serbest metindeki TCKN (11), VKN (10), IBAN ve URL parolasını gizler. */
export function sanitizeText(text: string): string {
  return (
    text
      .replace(/\bTR\d{2}(?:\s?\d{4}){5}\s?\d{2}\b/gi, MASK)
      .replace(/(:\/\/[^\s:/@]*:)[^\s@]+@/g, `$1${MASK}@`)
      // Kayıt kimliğinin (UUID) içindeki rakam dizisi kimlik numarası değildir.
      .replace(UUID_OR_ID_NUMBER, (match) => (match.length === 36 ? match : MASK))
  );
}

function describeError(error: Error, depth: number): Record<string, unknown> {
  // Drizzle, sorgu parametrelerini (müşteri verisi) hata metnine ekler.
  const [message = ''] = error.message.split(/\nparams:/i);
  const code = (error as { code?: unknown }).code;
  return {
    type: error.name,
    message: sanitizeText(message),
    ...(typeof code === 'string' ? { code } : {}),
    // Yığının ilk satırları mesajı tekrarlar; yalnızca dosya konumları tutulur.
    stack: error.stack
      ?.split('\n')
      .filter((line) => /^\s+at /.test(line))
      .join('\n'),
    ...(error.cause === undefined ? {} : { cause: sanitize(error.cause, depth + 1) }),
  };
}

export function sanitize(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return sanitizeText(value);
  // Log aracı bu türleri metne çevirirken maskelemeyi atlamasın.
  if (typeof value === 'number' || typeof value === 'bigint') {
    const text = String(value);
    return sanitizeText(text) === text ? value : MASK;
  }
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[KISALTILDI]';
  if (value instanceof Error) return describeError(value, depth);
  if (value instanceof Date) return value;
  if (Buffer.isBuffer(value)) return '[İKİLİ VERİ]';
  if (Array.isArray(value)) return value.map((item) => sanitize(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SENSITIVE_KEYS.has(normalizeKey(key)) ? MASK : sanitize(item, depth + 1),
    ]),
  );
}
