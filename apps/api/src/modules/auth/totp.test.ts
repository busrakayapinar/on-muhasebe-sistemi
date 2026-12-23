import { describe, expect, it } from 'vitest';
import { base32Encode, createTotpSecret, findTotpStep, totpAt } from './totp';

const secret = base32Encode(Buffer.from('12345678901234567890'));

describe('TOTP', () => {
  // RFC 6238 Ek B, SHA-1 satırlarının son 6 hanesi.
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('%i. saniyede standarttaki kodu üretir', (seconds, code) => {
    expect(totpAt(secret, Math.floor(seconds / 30))).toBe(code);
  });

  it('bir dilimlik saat farkını kabul eder, iki dilimi etmez', () => {
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 30_000);
    expect(findTotpStep(secret, totpAt(secret, step - 1), now)).toBe(step - 1);
    expect(findTotpStep(secret, totpAt(secret, step + 1), now)).toBe(step + 1);
    expect(findTotpStep(secret, totpAt(secret, step - 2), now)).toBeNull();
  });

  it('her seferinde yeni 160 bitlik anahtar üretir', () => {
    expect(createTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
    expect(createTotpSecret()).not.toBe(createTotpSecret());
  });
});
