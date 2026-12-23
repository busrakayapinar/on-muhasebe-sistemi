import { randomUUID } from 'node:crypto';
import { IncomingMessage, ServerResponse } from 'node:http';
import type { LoggerOptions } from 'pino';
import type { Options } from 'pino-http';
import { MASK, REDACT_PATHS, sanitize } from './sanitize';

/** Yalnızca güvenli istek alanları: başlık, gövde ve sorgu dizesi loglanmaz. */
function describeRequest(req: IncomingMessage) {
  return { id: req.id, method: req.method, path: sanitize(req.url?.split('?')[0]) };
}

function sanitizeRecord(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => {
      if (value instanceof IncomingMessage) return [key, describeRequest(value)];
      if (value instanceof ServerResponse) return [key, { statusCode: value.statusCode }];
      // Üst düzey anahtarın da gizli olup olmadığına bakılsın diye tek alanlı nesne verilir.
      return [key, (sanitize({ [key]: value }) as Record<string, unknown>)[key]];
    }),
  );
}

export function createPinoOptions(level: string): LoggerOptions {
  return {
    level,
    redact: { paths: REDACT_PATHS, censor: MASK },
    formatters: { log: sanitizeRecord, bindings: sanitizeRecord },
    // Varsayılan serializer'lar ham nesne bekler; veri burada zaten temizlenmiş olur.
    serializers: { err: (value) => value, req: (value) => value, res: (value) => value },
    hooks: {
      logMethod(args, method) {
        // İlk nesne formatters.log'dan geçer; mesaj ve %s değerleri burada temizlenir.
        const clean = args.map((arg: unknown, index) =>
          index === 0 && typeof arg === 'object' ? arg : sanitize(arg),
        );
        method.apply(this, clean as typeof args);
      },
    },
  };
}

export function createHttpLoggerOptions(level: string): Options {
  return {
    ...createPinoOptions(level),
    wrapSerializers: false,
    // İstemciden gelen kimliğe güvenilmez; her isteğe sunucu kimlik verir.
    genReqId: () => randomUUID().replaceAll('-', ''),
    serializers: {
      err: (value) => value,
      res: (value) => value,
      req: (value) => (value instanceof IncomingMessage ? describeRequest(value) : value),
    },
  };
}
