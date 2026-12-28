import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { describeError, report, startErrorReporting } from './error-reporter';

class QueryError extends Error {}
const SECRET = '1234567890';

afterEach(() => startErrorReporting(undefined, 'test'));

describe('hata bildirimi', () => {
  it('iletiyi ve hataya eklenen değerleri taşımaz; türü ve kod konumunu taşır', () => {
    const error = Object.assign(new QueryError(`params: ${SECRET}\n    at ${SECRET}:1:1`), {
      params: [SECRET],
      cause: new Error(SECRET),
    });
    const event = describeError(error, 'test', 'iz');
    expect(JSON.stringify(event)).not.toContain(SECRET);
    expect(event.tags).toEqual({ traceId: 'iz' });
    const [value] = event.exception.values;
    expect(value?.type).toBe('QueryError');
    expect(value?.stacktrace.frames.at(-1)?.filename).toContain('error-reporter.test.ts');
  });

  it('DSN verilince Sentry zarfı gönderir, verilmeyince hiçbir yere bağlanmaz', async () => {
    const requests: { url: string | undefined; auth: unknown; body: string }[] = [];
    let received = () => {};
    const arrival = new Promise<void>((resolve) => (received = resolve));
    const server = createServer((request: IncomingMessage, response) => {
      let body = '';
      request.on('data', (chunk: Buffer) => (body += chunk.toString()));
      request.on('end', () => {
        requests.push({ url: request.url, auth: request.headers['x-sentry-auth'], body });
        response.end('{}');
        received();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      report(new Error('kapalı'));
      startErrorReporting(`http://anahtar@127.0.0.1:${port}/42`, 'production');
      report(new QueryError(SECRET), 'iz');
      await arrival;
      expect(requests).toHaveLength(1);
      expect(requests[0]?.url).toBe('/api/42/envelope/');
      expect(requests[0]?.auth).toContain('sentry_key=anahtar');
      expect(requests[0]?.body.split('\n')).toHaveLength(3);
      expect(requests[0]?.body).not.toContain(SECRET);
    } finally {
      server.close();
    }
  });
});
