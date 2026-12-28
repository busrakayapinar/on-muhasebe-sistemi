import type { Transaction } from './tenant-context';

const memories = new WeakMap<Transaction, Map<string, Promise<unknown>>>();

/**
 * Toplu işlemde aynı tanım kaydı (hesap, cari, vergi oranı, dönem) her satır için yeniden okunmasın.
 * Yalnızca bu tanımları değiştirmeyen işlemde açılır; bellek işlemle birlikte yok olur.
 */
export function rememberReads(tx: Transaction): void {
  memories.set(tx, new Map());
}

/** `rememberReads` çağrılmadıysa her seferinde okur. Anahtar, sorgunun bütün değişkenlerini taşır. */
export function remembered<T>(
  tx: Transaction,
  key: readonly unknown[],
  read: () => Promise<T>,
): Promise<T> {
  const memory = memories.get(tx);
  if (!memory) return read();
  const id = JSON.stringify(key);
  const known = memory.get(id) as Promise<T> | undefined;
  if (known) return known;
  const result = read();
  memory.set(id, result);
  return result;
}
