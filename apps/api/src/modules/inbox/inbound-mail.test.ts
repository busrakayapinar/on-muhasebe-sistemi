import { describe, expect, it } from 'vitest';
import { INBOX_SIGNATURE_HEADER, INBOX_TIMESTAMP_HEADER, readMail, signMail } from './inbound-mail';
import { createAddressKey, formatAddress, readAddress } from './inbox-address';

const NOW = 1_770_000_000;
const shared = 'x'.repeat(32);
const mail = {
  messageId: 'm1',
  recipient: 'a@b.test',
  sender: 's@b.test',
  subject: 'Fatura\r\nek',
  attachments: [],
};
const read = (value: unknown, at = NOW, signedWith = shared) => {
  const body = Buffer.from(JSON.stringify(value));
  const headers = {
    [INBOX_TIMESTAMP_HEADER]: String(at),
    [INBOX_SIGNATURE_HEADER]: signMail(signedWith, String(at), body),
  };
  return readMail(shared, body, headers, NOW * 1000);
};

describe('gelen e-posta bildirimi', () => {
  it('imzalı bildirimi okur, satır sonlarını temizler', () => {
    expect(read(mail)).toEqual({ ...mail, subject: 'Fatura  ek' });
  });
  it('yanlış imzayı, eski bildirimi ve bozuk biçimi reddeder', () => {
    expect(read(mail, NOW, 'y'.repeat(32))).toBe('invalid');
    expect(read(mail, NOW - 301)).toBe('invalid');
    expect(read({ ...mail, extra: 1 })).toBe('invalid');
    expect(readMail(shared, Buffer.from('{}'), {}, NOW * 1000)).toBe('invalid');
  });
});

it('adres imzasız veya başka alan adıyla kabul edilmez', () => {
  const sign = (value: string) => signMail(shared, '0', Buffer.from(value));
  const key = createAddressKey();
  const address = formatAddress(sign, key, 'belge.test');
  expect(address.split('@')[0]?.length).toBeLessThanOrEqual(64);
  expect(readAddress(sign, address.toUpperCase(), 'belge.test')).toBe(key);
  expect(readAddress(sign, address, 'baska.test')).toBeNull();
  const forged = address.replace(key, createAddressKey());
  expect(readAddress(sign, forged, 'belge.test')).toBeNull();
});
