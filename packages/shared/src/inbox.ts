import { z } from 'zod';
import { INBOX_ATTACHMENT_STATUSES } from './enums';
import { uuidSchema } from './schemas';

export const MAX_INBOX_ATTACHMENTS = 10;

/** `INVALID_TYPE` ve `TOO_SMALL`: e-posta imzasındaki logo gibi belge olmayan ekler. */
export const INBOX_REJECTIONS = [
  'INVALID_TYPE',
  'TOO_LARGE',
  'TOO_SMALL',
  'QUOTA_EXCEEDED',
] as const;
export type InboxRejection = (typeof INBOX_REJECTIONS)[number];

export const inboxOverviewSchema = z
  .object({
    /** Sunucuda gelen e-posta ayarlı mı? */
    enabled: z.boolean(),
    /** Yükleme izni olmayan kullanıcıya adres gösterilmez. */
    address: z.string().nullable(),
    messages: z.array(
      z
        .object({
          id: uuidSchema,
          sender: z.string(),
          subject: z.string(),
          receivedAt: z.string(),
          attachments: z.array(
            z
              .object({
                fileName: z.string(),
                status: z.enum(INBOX_ATTACHMENT_STATUSES),
                reason: z.enum(INBOX_REJECTIONS).nullable(),
                documentFileId: uuidSchema.nullable(),
              })
              .strict(),
          ),
        })
        .strict(),
    ),
  })
  .strict();
export type InboxOverview = z.infer<typeof inboxOverviewSchema>;

export const inboxAddressSchema = z.object({ address: z.string() }).strict();
export type InboxAddress = z.infer<typeof inboxAddressSchema>;
