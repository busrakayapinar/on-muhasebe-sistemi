import { apiErrorSchema } from '@on-muhasebe/shared';
import type { ZodType, ZodTypeDef } from 'zod';

export class ApiRequestError extends Error {
  constructor(
    readonly code: string,
    /** Çevirisi olmayan kodlar için sunucunun kullanıcıya gösterilebilir metni. */
    readonly serverMessage?: string,
    readonly fields: readonly string[] = [],
  ) {
    super(code);
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/**
 * Yanıtı alınamayan isteğin kimliği saklanır: aynı istek yinelenirse sunucu işlemi ikinci
 * kez yapmaz (API_CONVENTIONS Bölüm 5).
 */
const unanswered = new Map<string, string>();

async function send(method: Method, path: string, body?: unknown): Promise<unknown> {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const signature = `${method} ${path} ${payload ?? ''}`;
  const headers: Record<string, string> = {};
  if (payload !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') {
    const key = unanswered.get(signature) ?? crypto.randomUUID();
    unanswered.set(signature, key);
    headers['Idempotency-Key'] = key;
  }

  let response: Response;
  let text: string;
  try {
    response = await fetch(`/api/v1${path}`, { method, headers, body: payload });
    text = await response.text();
  } catch {
    throw new ApiRequestError('NETWORK');
  }
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    throw new ApiRequestError('UNKNOWN');
  }
  const error = response.ok ? null : apiErrorSchema.safeParse(data);
  if (response.ok || error?.success) unanswered.delete(signature);
  if (response.ok) return data;
  if (!error?.success) throw new ApiRequestError('UNKNOWN');
  const { code, message, details } = error.data;
  throw new ApiRequestError(
    code,
    message,
    details.map(({ field }) => field),
  );
}

export async function read<T>(path: string, schema: ZodType<T, ZodTypeDef, unknown>): Promise<T> {
  return schema.parse(await send('GET', path));
}

export async function write<T = void>(
  method: Exclude<Method, 'GET'>,
  path: string,
  body?: unknown,
  schema?: ZodType<T, ZodTypeDef, unknown>,
): Promise<T> {
  const data = await send(method, path, body);
  return schema ? schema.parse(data) : (undefined as T);
}
