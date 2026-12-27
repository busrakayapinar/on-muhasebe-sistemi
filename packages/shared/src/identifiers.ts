import { z } from 'zod';

const digits = (value: string) => [...value].map(Number);

/** Gelir İdaresi VKN kontrol hanesi (10 hane, son hane kontrol). */
export function isValidVkn(value: string): boolean {
  if (!/^\d{10}$/.test(value)) return false;
  const all = digits(value);
  const sum = all.slice(0, 9).reduce((total, digit, index) => {
    const shifted = (digit + 9 - index) % 10;
    if (shifted === 0) return total;
    return total + ((shifted * 2 ** (9 - index)) % 9 || 9);
  }, 0);
  return (10 - (sum % 10)) % 10 === all[9];
}

/** TCKN: ilk hane 0 olamaz, son iki hane kontrol hanesidir. */
export function isValidTckn(value: string): boolean {
  if (!/^[1-9]\d{10}$/.test(value)) return false;
  const all = digits(value);
  const sumAt = (indexes: number[]) => indexes.reduce((sum, index) => sum + (all[index] ?? 0), 0);
  const odd = sumAt([0, 2, 4, 6, 8]);
  const even = sumAt([1, 3, 5, 7]);
  // Çıkarma eksiye düşebilir; +40, sonucu değiştirmeden pozitif tutar.
  const tenth = (odd * 7 - even + 40) % 10;
  return tenth === all[9] && (odd + even + tenth) % 10 === all[10];
}

/** ISO 13616 mod-97 kontrolü. Türkiye IBAN'ı 26 karakterdir. */
export function isValidIban(value: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(value)) return false;
  if (value.startsWith('TR') && !/^TR\d{24}$/.test(value)) return false;
  let remainder = 0;
  for (const char of value.slice(4) + value.slice(0, 4)) {
    const code = /\d/.test(char) ? char : String(char.charCodeAt(0) - 55);
    remainder = Number(`${remainder}${code}`) % 97;
  }
  return remainder === 1;
}

/** VKN (10 hane) veya TCKN (11 hane, şahıs işletmesi). */
export const taxNumberSchema = z
  .string()
  .trim()
  .refine((value) => isValidVkn(value) || isValidTckn(value));

/** Boşluk ve küçük harfle yazılabilir; bitişik ve büyük harf saklanır. */
export const ibanSchema = z
  .string()
  .max(50)
  .transform((value) => value.replace(/\s/g, '').toUpperCase())
  .refine(isValidIban);
