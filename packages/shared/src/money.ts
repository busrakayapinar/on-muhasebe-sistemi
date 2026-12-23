import { Decimal as BaseDecimal } from 'decimal.js';

/** Genel Decimal ayarını değiştirmemek için projeye özel kopya. */
const Decimal = BaseDecimal.clone({ precision: 40, rounding: BaseDecimal.ROUND_HALF_EVEN });

export type Money = BaseDecimal;
export type MoneyInput = string | Money;

const DECIMAL_TEXT = /^-?\d+(\.\d+)?$/;
/** NUMERIC(19,4): en fazla 15 tam sayı hanesi. */
const MONEY_LIMIT = new Decimal('1e15');
const MONEY_SCALE = 4;

/** `number` bilerek kabul edilmez: 0.1 + 0.2 gibi hatalar daha hesap başlamadan oluşur. */
export function money(value: MoneyInput): Money {
  if (typeof value === 'string') {
    if (!DECIMAL_TEXT.test(value)) throw new TypeError('Geçersiz ondalık metin');
    return new Decimal(value);
  }
  if (!BaseDecimal.isDecimal(value)) throw new TypeError('Para değeri string veya Decimal olmalı');
  if (!value.isFinite()) throw new RangeError('Para değeri sonlu olmalı');
  return new Decimal(value);
}

export function sumMoney(values: readonly MoneyInput[]): Money {
  return values.reduce<Money>((total, value) => total.plus(money(value)), new Decimal(0));
}

/** Para biriminin kuruş hanesine Half-Even yuvarlar (TR_ACCOUNTING_RULES Bölüm 5). */
export function roundMoney(value: MoneyInput, fractionDigits = 2): Money {
  return money(value).toDecimalPlaces(fractionDigits, Decimal.ROUND_HALF_EVEN);
}

/** API ve NUMERIC(19,4) için dört ondalıklı metin. Sessiz hassasiyet kaybı yerine hata verir. */
export function toMoneyString(value: MoneyInput): string {
  const amount = money(value);
  if (amount.decimalPlaces() > MONEY_SCALE) {
    throw new RangeError('Tutar dört ondalıktan uzun; önce yuvarlanmalı');
  }
  if (amount.abs().gte(MONEY_LIMIT)) throw new RangeError('Tutar NUMERIC(19,4) sınırını aşıyor');
  return (amount.isZero() ? new Decimal(0) : amount).toFixed(MONEY_SCALE);
}
