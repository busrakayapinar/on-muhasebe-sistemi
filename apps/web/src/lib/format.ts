/**
 * Tutarlar metin olarak kalır; `number` türüne çevrilmez. `Intl` ondalık metni tam
 * hassasiyetle biçimlendirir, yalnızca tür tanımı bunu bilmez.
 */
const exact = (value: string) => value as unknown as number;

export function formatMoney(value: string, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(exact(value));
}

export function formatDecimal(value: string, locale: string, min = 0, max = 8): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: min,
    maximumFractionDigits: max,
  }).format(exact(value));
}

/** Yüzde değeri: "20.0000" → Türkçede "%20", İngilizcede "20%". */
export function formatPercent(value: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'percent',
    maximumFractionDigits: 4,
  }).format(exact(value));
}

/** `YYYY-MM-DD` takvim günüdür; saat dilimi kaydırmasın diye UTC olarak yorumlanır. */
export function formatDay(isoDate: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${isoDate}T00:00:00Z`),
  );
}

/** `YYYY-MM` → "Aralık 2026" veya dar yerlerde "Ara". */
export function formatMonth(month: string, locale: string, style: 'long' | 'short' = 'long') {
  return new Intl.DateTimeFormat(locale, {
    month: style,
    ...(style === 'long' ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(new Date(`${month}-01T00:00:00Z`));
}

/** Yalnızca grafik ekseni için: "1,5 Mn". */
export function formatCompact(value: string, locale: string): string {
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(
    exact(value),
  );
}

export const today = () => new Intl.DateTimeFormat('en-CA').format();

const SEPARATORS = { tr: { group: '.', decimal: ',' }, en: { group: ',', decimal: '.' } } as const;
const separators = (locale: string) => SEPARATORS[locale === 'en' ? 'en' : 'tr'];

/**
 * Kullanıcının yazdığı sayıyı API biçimine çevirir: Türkçede "1.250,50" → "1250.50".
 * Gruplama yalnızca tam üçlüyse binlik sayılır. Anlaşılamayan metin olduğu gibi döner ve
 * şema tarafından reddedilir; tahmin edilmez.
 */
export function parseDecimal(input: string, locale: string, options = { grouping: true }): string {
  const { group, decimal } = separators(locale);
  const text = input.trim();
  const [whole = '', fraction, ...rest] = text.split(decimal);
  if (rest.length > 0) return text;
  const parts = whole.split(group);
  const grouped =
    options.grouping &&
    parts.length > 1 &&
    /^\d{1,3}$/.test(parts[0] ?? '') &&
    parts.slice(1).every((part) => /^\d{3}$/.test(part));
  if (parts.length > 1 && !grouped) {
    // Türkçe ekranda "34.5" yazan kişi ondalık nokta kullanmıştır.
    return decimal === ',' && fraction === undefined && parts.length === 2 ? text : text + ' ';
  }
  return fraction === undefined ? parts.join('') : `${parts.join('')}.${fraction}`;
}

/** API metnini düzenleme kutusuna koyar: "1250.5000" → "1250,5". */
export function decimalInput(value: string, locale: string): string {
  const trimmed = value.includes('.') ? value.replace(/\.?0+$/, '') : value;
  return trimmed.replace('.', separators(locale).decimal);
}

/** Kaydın kullanıcının saat dilimindeki tarihi ve saati. */
export function formatMoment(timestamp: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(timestamp),
  );
}

/** Dosya boyutu: "1,5 GB". */
export function formatBytes(bytes: number, locale: string): string {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;
  const step = bytes < 1 ? 0 : Math.min(Math.floor(Math.log2(bytes) / 10), units.length - 1);
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: units[step],
    unitDisplay: step === 0 ? 'long' : 'short',
    maximumFractionDigits: 1,
  }).format(bytes / 1024 ** step);
}
