import { roundMoney, toMoneyString } from '@on-muhasebe/shared';

/** SQL'den gelen toplamı API biçimine çevirir; kuruş yuvarlaması bir kez, burada yapılır. */
export const amountOf = (value: string | null): string =>
  toMoneyString(roundMoney(value ?? '0', 2));
