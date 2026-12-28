import { expect, it, vi } from 'vitest';
import { remembered, rememberReads } from './read-memory';
import type { Transaction } from './tenant-context';

it('yalnızca açıkça istenen işlemde, aynı anahtarı bir kez okur', async () => {
  const [bulk, other] = [{} as Transaction, {} as Transaction];
  const read = vi.fn(() => Promise.resolve('değer'));
  rememberReads(bulk);
  await remembered(bulk, ['a', 1], read);
  expect(await remembered(bulk, ['a', 1], read)).toBe('değer');
  expect(read).toHaveBeenCalledTimes(1);
  await remembered(bulk, ['a', 2], read);
  expect(read).toHaveBeenCalledTimes(2);
  await remembered(other, ['a', 1], read);
  await remembered(other, ['a', 1], read);
  expect(read).toHaveBeenCalledTimes(4);
});
