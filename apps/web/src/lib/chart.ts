import { money } from '@on-muhasebe/shared';

export interface Tick {
  value: string;
  /** Eksenin altından yüzde konumu. */
  position: number;
}

/** Sıfırı her zaman içeren, yuvarlak aralıklı en fazla altı çizgi. */
export function axisTicks(values: readonly string[]): Tick[] {
  const amounts = values.map((value) => money(value));
  const zero = money('0');
  const high = amounts.reduce((a, b) => (b.gt(a) ? b : a), zero);
  const low = amounts.reduce((a, b) => (b.lt(a) ? b : a), zero);
  const range = high.minus(low);
  const raw = range.isZero() ? money('1') : range.div(4);
  const power = money('10').pow(raw.log(10).floor());
  const factor = [1, 2, 2.5, 5, 10].find((item) => power.times(item).gte(raw)) ?? 10;
  const step = power.times(factor);
  const first = low.div(step).floor();
  const count = high.div(step).ceil().minus(first).toNumber() || 1;
  return Array.from({ length: count + 1 }, (_, index) => ({
    value: first.plus(index).times(step).toFixed(2),
    position: (index / count) * 100,
  }));
}

/** Çubuğun sıfır çizgisinden başlayan yüzde konumu; iade fazlası ay eksiye iner. */
export function barSpan(value: string, ticks: readonly Tick[]) {
  const bottom = money(ticks[0]?.value ?? '0');
  const top = money(ticks.at(-1)?.value ?? '1');
  const place = (amount: string) => money(amount).minus(bottom).div(top.minus(bottom)).times(100);
  const zero = place('0').toNumber();
  const end = place(value).toNumber();
  return { bottom: Math.min(zero, end), height: Math.abs(end - zero), negative: end < zero };
}
