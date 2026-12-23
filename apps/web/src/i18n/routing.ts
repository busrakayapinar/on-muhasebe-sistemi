import { DEFAULT_LOCALE, LOCALES } from '@on-muhasebe/shared';
import { defineRouting } from 'next-intl/routing';

// Türkçe adresler öneksiz (/), İngilizce adresler /en altında.
export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: 'as-needed',
  localeDetection: false,
});
