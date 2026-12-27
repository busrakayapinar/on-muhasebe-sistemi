import type { Account } from '@on-muhasebe/shared';
import { expect, it } from 'vitest';
import { type AccountNode, buildTree, filterTree, groupIds } from './account-tree';

const account = (code: string, name: string, parentId: string | null): Account => ({
  ...{ id: code, code, name, parentId, type: 'ASSET' },
  ...{ isSystem: true, isActive: true, version: 1 },
});
const tree = buildTree([
  account('1', 'Dönen Varlıklar', null),
  account('10', 'Hazır Değerler', '1'),
  account('100', 'Kasa', '10'),
  account('102', 'Bankalar', '10'),
  account('19', 'Diğer', '1'),
  account('191', 'İndirilecek KDV', '19'),
  account('999', 'Yetim', 'yok'),
]);
const codes = (nodes: AccountNode[]): unknown[] =>
  nodes.map(({ account: { code }, children }) =>
    children.length ? [code, codes(children)] : code,
  );

it('ağacı kurar, üstü olmayan hesabı kaybetmez', () => {
  expect(codes(tree)).toEqual([
    [
      '1',
      [
        ['10', ['100', '102']],
        ['19', ['191']],
      ],
    ],
    '999',
  ]);
  expect([...groupIds(tree)]).toEqual(['1', '10', '19']);
});

it('arama Türkçe büyük harfi tanır ve üst hesapları korur', () => {
  expect(codes(filterTree(tree, 'indirilecek', 'tr'))).toEqual([['1', [['19', ['191']]]]]);
  expect(codes(filterTree(tree, '102', 'tr'))).toEqual([['1', [['10', ['102']]]]]);
  expect(codes(filterTree(tree, '10', 'tr'))).toEqual([['1', [['10', ['100', '102']]]]]);
  expect(filterTree(tree, 'olmayan', 'tr')).toEqual([]);
});
