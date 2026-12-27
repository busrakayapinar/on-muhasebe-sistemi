import { describe, expect, it } from 'vitest';
import { ibanSchema, isValidIban, isValidTckn, isValidVkn, taxNumberSchema } from './identifiers';

/** Algoritmanın özelliği: tek hane değişirse numara geçersiz olmalı. */
function singleDigitChanges(value: string): string[] {
  return [...value].flatMap((digit, index) =>
    [...'0123456789']
      .filter((other) => other !== digit)
      .map((other) => value.slice(0, index) + other + value.slice(index + 1)),
  );
}

describe('VKN', () => {
  it('kontrol hanesi doğru numarayı kabul eder', () => {
    // GİB'in herkese açık e-Fatura test numarası ve düzenli dizi.
    expect(isValidVkn('4840847211')).toBe(true);
    expect(isValidVkn('1234567890')).toBe(true);
  });

  it('yanlış kontrol hanesini ve uzunluğu reddeder', () => {
    for (let digit = 0; digit < 10; digit++) {
      expect(isValidVkn(`484084721${digit}`)).toBe(digit === 1);
    }
    for (const bad of ['0000000000', '484084721', '48408472111', '484084721a', '']) {
      expect(isValidVkn(bad)).toBe(false);
    }
  });
});

describe('TCKN', () => {
  it('bilinen örneği kabul, her tek hane hatasını reddeder', () => {
    expect(isValidTckn('10000000146')).toBe(true);
    expect(singleDigitChanges('10000000146').filter(isValidTckn)).toEqual([]);
  });

  it('sıfırla başlayan, eksik ve tekrarlı numarayı reddeder', () => {
    for (const bad of ['01234567890', '1000000014', '11111111111', '00000000000']) {
      expect(isValidTckn(bad)).toBe(false);
    }
  });

  it('çift haneler toplamı büyükken de doğru çalışır', () => {
    // Tek haneler 1+0+0+0+0, çift haneler 9+9+9+9: 7 - 36 = -29 → 1; toplam 38 → 8
    expect(isValidTckn('19090909018')).toBe(true);
  });
});

describe('IBAN', () => {
  const valid = 'TR330006100519786457841326';

  it('boşluklu ve küçük harfli girişi düzeltip kabul eder', () => {
    expect(ibanSchema.parse('tr33 0006 1005 1978 6457 8413 26')).toBe(valid);
    expect(isValidIban('DE89370400440532013000')).toBe(true);
    expect(isValidIban('GB82WEST12345698765432')).toBe(true);
  });

  it('kontrol hanesi, uzunluk ve biçim hatasını reddeder', () => {
    expect(singleDigitChanges(valid.slice(2)).filter((rest) => isValidIban(`TR${rest}`))).toEqual(
      [],
    );
    for (const bad of [valid.slice(0, -1), `${valid}0`, 'TR', '', '330006100519786457841326']) {
      expect(ibanSchema.safeParse(bad).success).toBe(false);
    }
  });
});

it('vergi numarası şeması iki türü de kabul eder', () => {
  expect(taxNumberSchema.parse(' 4840847211 ')).toBe('4840847211');
  expect(taxNumberSchema.safeParse('10000000146').success).toBe(true);
  expect(taxNumberSchema.safeParse('4840847212').success).toBe(false);
  expect(taxNumberSchema.safeParse(4840847211).success).toBe(false);
});
