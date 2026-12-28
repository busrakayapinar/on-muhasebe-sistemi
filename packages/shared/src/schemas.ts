import { z } from 'zod';

/** API_CONVENTIONS Bölüm 2: para JSON string, en fazla 15 tam sayı ve 4 ondalık hane. */
export const moneyStringSchema = z.string().regex(/^-?\d{1,15}(\.\d{1,4})?$/);

/** NUMERIC(19,8): kur pozitif olmalı. */
export const exchangeRateStringSchema = z
  .string()
  .regex(/^\d{1,11}(\.\d{1,8})?$/)
  .refine((value) => /[1-9]/.test(value));

export const currencyCodeSchema = z.string().regex(/^[A-Z]{3}$/);
export const isoDateSchema = z.string().date();
export const uuidSchema = z.string().uuid();

export const apiErrorSchema = z
  .object({
    code: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
    message: z.string(),
    details: z.array(
      z
        .object({
          field: z.string(),
          issue: z.string(),
          meta: z.record(z.string(), z.unknown()).optional(),
        })
        .strict(),
    ),
    traceId: z.string(),
  })
  .strict();
export type ApiError = z.infer<typeof apiErrorSchema>;

const dependencyStatusSchema = z.enum(['up', 'down']);
export const healthSchema = z
  .object({
    status: z.literal('ok'),
    checks: z
      .object({
        database: dependencyStatusSchema,
        redis: dependencyStatusSchema,
        /** Depo kapalıyken durum yine `ok`tur: belge dışındaki her şey çalışır. */
        storage: dependencyStatusSchema,
      })
      .strict(),
  })
  .strict();
export type Health = z.infer<typeof healthSchema>;
