import { randomBytes } from 'node:crypto';
import { sameText } from '../../common/crypto/tokens';

const SIGNATURE_LENGTH = 16;
type Sign = (value: string) => string;

export const createAddressKey = () => randomBytes(10).toString('hex');

const signatureOf = (sign: Sign, key: string) =>
  sign(`inbox-address:${key}`).slice(0, SIGNATURE_LENGTH);

/** `fatura+{anahtar}{imza}@alan`: uydurulan adres veritabanına hiç sorulmadan elenir. */
export const formatAddress = (sign: Sign, key: string, domain: string) =>
  `fatura+${key}${signatureOf(sign, key)}@${domain}`;

export function readAddress(sign: Sign, address: string, domain: string): string | null {
  // Posta sunucuları adresin harf büyüklüğünü değiştirebilir.
  const [, key = '', signature = '', host] =
    /^fatura\+([0-9a-f]{20})([0-9a-f]{16})@(.+)$/.exec(address.trim().toLowerCase()) ?? [];
  return host === domain && sameText(signature, signatureOf(sign, key)) ? key : null;
}
