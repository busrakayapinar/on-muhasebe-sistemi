import { z } from 'zod';

/**
 * Hesap bazında kapatılabilen bölümler. Pilotta kademeli açılış içindir; temel muhasebe
 * (fiş, cari, kasa, rapor) kapatılamaz.
 */
export const TENANT_FEATURES = [
  'assistant',
  'documentFiles',
  'inbox',
  'reconciliation',
  'einvoice',
] as const;
export type TenantFeature = (typeof TENANT_FEATURES)[number];

export const disabledFeaturesSchema = z
  .array(z.enum(TENANT_FEATURES))
  .max(TENANT_FEATURES.length)
  .transform((features) => [...new Set(features)]);
export const tenantFeaturesSchema = z.object({ disabledFeatures: disabledFeaturesSchema }).strict();
export type TenantFeaturesInput = z.infer<typeof tenantFeaturesSchema>;
