import { expect, it } from 'vitest';
import { DEFAULT_ACCOUNTS } from './default-accounts';

const byCode = new Map(DEFAULT_ACCOUNTS.map((account) => [account.code, account]));

it('kodlar benzersizdir ve her hesabın üst hesabı plandadır', () => {
  expect(byCode.size).toBe(DEFAULT_ACCOUNTS.length);
  const orphans = DEFAULT_ACCOUNTS.filter(
    ({ parentCode }) => parentCode !== null && !byCode.has(parentCode),
  );
  expect(orphans).toEqual([]);
});

it.each([
  ['100', 'Kasa', 'ASSET'],
  ['102', 'Bankalar', 'ASSET'],
  ['120', 'Alıcılar', 'ASSET'],
  ['191', 'İndirilecek KDV', 'ASSET'],
  ['320', 'Satıcılar', 'LIABILITY'],
  ['391', 'Hesaplanan KDV', 'LIABILITY'],
  ['600', 'Yurtiçi Satışlar', 'REVENUE'],
  ['770', 'Genel Yönetim Giderleri', 'EXPENSE'],
])('%s %s planda vardır', (code, name, type) => {
  expect(byCode.get(code)).toMatchObject({ name, type });
});
