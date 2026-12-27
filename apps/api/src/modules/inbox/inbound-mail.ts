import { createHmac } from 'node:crypto';
import { MAX_INBOX_ATTACHMENTS } from '@on-muhasebe/shared';
import { z } from 'zod';
import { sameText } from '../../common/crypto/tokens';

export const INBOX_TIMESTAMP_HEADER = 'x-inbox-timestamp';
export const INBOX_SIGNATURE_HEADER = 'x-inbox-signature';
/** 15 MB'lık bir ek, base64 ile yaklaşık 20 MB olur. */
export const MAX_INBOX_BYTES = 25 * 1024 * 1024;
const MAX_AGE_SECONDS = 5 * 60;

const text = (max: number) =>
  z.string().transform((value) =>
    value
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .trim()
      .slice(0, max),
  );

const mailSchema = z
  .object({
    /** Gönderenin değil, posta sağlayıcısının verdiği değişmeyen kimlik. */
    messageId: z.string().min(1).max(300),
    recipient: z.string().max(320),
    sender: text(320),
    subject: text(300),
    attachments: z
      .array(z.object({ fileName: text(200), contentBase64: z.string() }).strict())
      .max(MAX_INBOX_ATTACHMENTS),
  })
  .strict();
export type InboundMail = z.infer<typeof mailSchema>;

export const signMail = (secret: string, timestamp: string, body: Buffer) =>
  createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest('hex');

/**
 * Sağlayıcıdan bağımsız bildirim biçimi. Seçilecek posta servisi bu biçime çevrilerek bağlanır.
 * Zaman damgası imzaya girer; ele geçen eski bildirim sonradan yeniden gönderilemez.
 */
export function readMail(
  secret: string,
  body: unknown,
  headers: Record<string, unknown>,
  now = Date.now(),
): InboundMail | 'invalid' {
  const timestamp = headers[INBOX_TIMESTAMP_HEADER];
  if (!Buffer.isBuffer(body) || typeof timestamp !== 'string' || !/^\d{10}$/.test(timestamp)) {
    return 'invalid';
  }
  if (Math.abs(now / 1000 - Number(timestamp)) > MAX_AGE_SECONDS) return 'invalid';
  if (!sameText(headers[INBOX_SIGNATURE_HEADER], signMail(secret, timestamp, body))) {
    return 'invalid';
  }
  try {
    const mail = mailSchema.safeParse(JSON.parse(body.toString('utf8')));
    return mail.success ? mail.data : 'invalid';
  } catch {
    return 'invalid';
  }
}
