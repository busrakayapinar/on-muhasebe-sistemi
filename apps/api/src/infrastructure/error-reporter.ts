import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';

const logger = new Logger('ErrorReporter');
const TIMEOUT_MS = 3000;
/** Aynı hata art arda oluşursa izleme servisi ve kota boğulmaz. */
const MAX_PER_MINUTE = 30;

interface Target {
  url: string;
  key: string;
  environment: string;
}
let target: Target | undefined;
let windowStart = 0;
let sent = 0;

/** Sentry DSN'i: https://<anahtar>@<sunucu>/<proje>. Yoksa bildirim kapalıdır. */
export function startErrorReporting(dsn: string | undefined, environment: string): void {
  if (!dsn) {
    target = undefined;
    return;
  }
  const { protocol, host, pathname, username } = new URL(dsn);
  target = { url: `${protocol}//${host}/api${pathname}/envelope/`, key: username, environment };
}

/**
 * Dışarı yalnızca hatanın türü, kod konumu ve istek kimliği gider. Hata iletisi bile gönderilmez:
 * veritabanı hatası, sorgu parametrelerini (tutar, vergi numarası) iletisinde taşıyabilir.
 */
export function describeError(error: unknown, environment: string, traceId?: string) {
  // Yığın metni iletiyle başlar; önce o atılır, kalan yalnızca kod konumlarıdır.
  const { stack = '', message } =
    error instanceof Error ? error : { stack: undefined, message: '' };
  const calls = stack.slice(stack.indexOf(message) + message.length);
  const frames = [
    ...calls.matchAll(/^ {4}at (?:(.+) \((.+):(\d+):(\d+)\)|(.+):(\d+):(\d+))$/gm),
  ].map(([, name, named, namedLine, namedColumn, bare, bareLine, bareColumn]) => {
    const file = named ?? bare ?? '';
    return {
      function: name ?? '<anonim>',
      filename: file.replace(/^(?:async )?(?:file:\/\/\/?)?/, ''),
      lineno: Number(namedLine ?? bareLine),
      colno: Number(namedColumn ?? bareColumn),
      in_app: !/node_modules|^node:/.test(file),
    };
  });
  const type = error instanceof Error ? error.constructor.name : 'NonError';
  return {
    event_id: randomUUID().replaceAll('-', ''),
    timestamp: Date.now() / 1000,
    platform: 'node',
    level: 'error',
    environment,
    ...(traceId ? { tags: { traceId } } : {}),
    // Sentry en son çağrıyı listenin sonunda bekler.
    exception: {
      values: [{ type, value: '[gizlendi]', stacktrace: { frames: frames.reverse() } }],
    },
  };
}

/** İsteği bekletmez; izleme servisine ulaşılamaması ürünü etkilemez. */
export function report(error: unknown, traceId?: string): void {
  if (!target) return;
  const now = Date.now();
  if (now - windowStart > 60_000) {
    windowStart = now;
    sent = 0;
  }
  sent += 1;
  if (sent > MAX_PER_MINUTE) return;
  const event = describeError(error, target.environment, traceId);
  const envelope = [{ event_id: event.event_id }, { type: 'event' }, event];
  void fetch(target.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-sentry-envelope',
      'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=on-muhasebe/1, sentry_key=${target.key}`,
    },
    body: envelope.map((part) => JSON.stringify(part)).join('\n'),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).then(
    (response) => {
      if (!response.ok) logger.warn(`Hata bildirimi reddedildi: ${response.status}`);
    },
    () => logger.warn('Hata bildirimi gönderilemedi'),
  );
}
