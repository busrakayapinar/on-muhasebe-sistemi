import { afterEach, expect, it, vi } from 'vitest';
import { ApiRequestError, write } from './api';

const error = { code: 'LAST_OWNER', message: 'Olmaz', details: [], traceId: 'x' };
afterEach(() => vi.unstubAllGlobals());

const keys = (mock: ReturnType<typeof vi.fn>) =>
  mock.mock.calls.map(([, init]) => init.headers['Idempotency-Key'] as string);

it('yanıtsız kalan istek aynı kimlikle, yanıtlanan istek yeni kimlikle gönderilir', async () => {
  const mock = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('ağ'))
    .mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', mock);
  await expect(write('POST', '/x', { a: 1 })).rejects.toThrow('NETWORK');
  await write('POST', '/x', { a: 1 });
  await write('POST', '/x', { a: 1 });
  const [first, retry, next] = keys(mock);
  expect(retry).toBe(first);
  expect(next).not.toBe(first);
});

it('sunucu hatasını koduyla taşır, tanınmayan yanıtı göstermez', async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(error), { status: 409 }));
  await expect(write('DELETE', '/y')).rejects.toMatchObject({ code: 'LAST_OWNER' });
  vi.stubGlobal('fetch', async () => new Response('<html>', { status: 502 }));
  await expect(write('DELETE', '/y')).rejects.toEqual(new ApiRequestError('UNKNOWN'));
});
