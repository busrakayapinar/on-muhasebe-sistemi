import { type Money, money, type MoneyInput, roundMoney } from './money';

/**
 * TR_ACCOUNTING_RULES Bölüm 3, 4 ve 6. Her tutar satır bazında bir kez yuvarlanır; ikinci parça
 * her zaman farktan bulunur, böylece parçaların toplamı bütünü tam verir.
 */
function percentage(rate: MoneyInput): Money {
  const value = money(rate);
  if (value.isNegative() || value.gt(100)) throw new RangeError('Oran 0 ile 100 arasında olmalı');
  return value;
}

/** KDV hariç tutardan. */
export function vatFromNet(net: MoneyInput, rate: MoneyInput, fractionDigits = 2) {
  const netAmount = roundMoney(net, fractionDigits);
  const vat = roundMoney(netAmount.times(percentage(rate)).div(100), fractionDigits);
  return { net: netAmount, vat, gross: netAmount.plus(vat) };
}

/** KDV dahil tutardan (fiş): iç yüzdeyle ayrıştırır. */
export function vatFromGross(gross: MoneyInput, rate: MoneyInput, fractionDigits = 2) {
  const grossAmount = roundMoney(gross, fractionDigits);
  const divisor = percentage(rate).plus(100);
  const net = roundMoney(grossAmount.times(100).div(divisor), fractionDigits);
  return { net, vat: grossAmount.minus(net), gross: grossAmount };
}

/** KDV tevkifatı, örneğin 9/10. */
export function splitWithholding(
  vat: MoneyInput,
  numerator: number,
  denominator: number,
  fractionDigits = 2,
) {
  const valid =
    Number.isInteger(numerator) &&
    Number.isInteger(denominator) &&
    numerator >= 0 &&
    denominator > 0 &&
    numerator <= denominator;
  if (!valid) throw new RangeError('Tevkifat payı geçersiz');
  const total = roundMoney(vat, fractionDigits);
  const withheld = roundMoney(total.times(numerator).div(denominator), fractionDigits);
  return { withheld, sellerVat: total.minus(withheld) };
}

/** `rate`: 1 birim dövizin ana para birimindeki karşılığı. */
export function toBaseAmount(amount: MoneyInput, rate: MoneyInput, baseFractionDigits = 2): Money {
  const value = money(rate);
  if (!value.isPositive() || value.isZero()) throw new RangeError('Kur pozitif olmalı');
  return roundMoney(money(amount).times(value), baseFractionDigits);
}
