import { z } from 'zod';
import { EINVOICE_KINDS, EINVOICE_STATUSES } from './enums';
import { uuidSchema } from './schemas';

export const sendEInvoiceSchema = z
  .object({ documentId: uuidSchema, kind: z.enum(EINVOICE_KINDS) })
  .strict();
export type SendEInvoiceInput = z.infer<typeof sendEInvoiceSchema>;

export const eInvoiceSubmissionSchema = z
  .object({
    /** Belgenin evrensel tekil numarası (ETTN) olarak da kullanılır. */
    id: uuidSchema,
    documentId: uuidSchema,
    kind: z.enum(EINVOICE_KINDS),
    status: z.enum(EINVOICE_STATUSES),
    /** Reddedildiyse entegratörün kısa kodu. */
    failureCode: z.string().nullable(),
    createdAt: z.string(),
  })
  .strict();
export type EInvoiceSubmission = z.infer<typeof eInvoiceSubmissionSchema>;
export const eInvoiceSubmissionListSchema = z.object({ data: z.array(eInvoiceSubmissionSchema) });
