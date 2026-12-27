import { type ApiError, apiErrorSchema } from '@on-muhasebe/shared';
import type { ZodType, ZodTypeDef } from 'zod';

export class ApiRequestError extends Error {
  constructor(
    readonly code: string,
    /** Çevirisi olmayan kodlar için sunucunun kullanıcıya gösterilebilir metni. */
    readonly serverMessage?: string,
    readonly details: ApiError['details'] = [],
    /** Yanıt API'nin kendi hata biçimindeyse doğru. */
    readonly answered = false,
  ) {
    super(code);
  }

  get fields(): string[] {
    return this.details.map(({ field }) => field);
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

  try {
    const data = await request(path, { method, headers, body: payload });
    unanswered.delete(signature);
    return data;
  } catch (error) {
    // Sunucu yanıt verdiyse işlem sonuçlanmıştır; sonraki deneme yeni bir istektir.
    if (error instanceof ApiRequestError && error.answered) unanswered.delete(signature);
    throw error;
  }
}

async function request(path: string, init: RequestInit): Promise<unknown> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(`/api/v1${path}`, init);
    text = await response.text();
  } catch {
    throw new ApiRequestError('NETWORK');
  }
  return parse(response, text);
}

function parse(response: Response, text: string): unknown {
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    throw new ApiRequestError('UNKNOWN');
  }
  if (response.ok) return data;
  const error = apiErrorSchema.safeParse(data);
  if (!error.success) throw new ApiRequestError('UNKNOWN');
  const { code, message, details } = error.data;
  throw new ApiRequestError(code, message, details, true);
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

/** Yalnızca okunan dosya; kayıt oluşturmaz, bu yüzden istek kimliği taşımaz. */
export async function upload<T>(
  path: string,
  file: File,
  schema: ZodType<T, ZodTypeDef, unknown>,
): Promise<T> {
  const body = new FormData();
  body.append('file', file);
  return schema.parse(await request(path, { method: 'POST', body }));
}

/** Ses kaydı ham gövdeyle gider; form olsaydı sunucuda geçici dosyaya düşebilirdi. */
export async function sendAudio<T>(
  path: string,
  audio: Blob,
  schema: ZodType<T, ZodTypeDef, unknown>,
): Promise<T> {
  // "audio/webm;codecs=opus" → "audio/webm"
  const headers = { 'Content-Type': audio.type.split(';')[0] || 'audio/webm' };
  return schema.parse(await request(path, { method: 'POST', headers, body: audio }));
}

/** İmzalı adrese doğrudan yükler; API'ye uğramaz ve oturum çerezi taşımaz. */
export async function putFile(url: string, file: File): Promise<void> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': file.type },
      body: file,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new ApiRequestError('NETWORK');
  }
  if (!response.ok) throw new ApiRequestError('UPLOAD_FAILED');
}

export async function download(path: string, fileName: string): Promise<void> {
  let response: Response;
  let content: Blob;
  try {
    response = await fetch(`/api/v1${path}`);
    content = await response.blob();
  } catch {
    throw new ApiRequestError('NETWORK');
  }
  if (!response.ok) parse(response, await content.text());
  const url = URL.createObjectURL(content);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
