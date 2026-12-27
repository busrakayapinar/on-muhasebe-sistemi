import type { Account } from '@on-muhasebe/shared';

export interface AccountNode {
  account: Account;
  children: AccountNode[];
}

/** Sunucunun kod sırası korunur. Üst hesabı listede olmayan hesap kaybolmaz, kökte görünür. */
export function buildTree(accounts: readonly Account[]): AccountNode[] {
  const nodes = new Map(
    accounts.map((account) => [account.id, { account, children: [] as AccountNode[] }]),
  );
  const roots: AccountNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.account.parentId ? nodes.get(node.account.parentId) : undefined;
    (parent?.children ?? roots).push(node);
  }
  return roots;
}

/** Eşleşen hesaplar ve üst hesapları; eşleşen grubun altındakilerin tamamı kalır. */
export function filterTree(nodes: AccountNode[], search: string, locale: string): AccountNode[] {
  const text = search.trim().toLocaleLowerCase(locale);
  if (!text) return nodes;
  return nodes.flatMap((node) => {
    const { code, name } = node.account;
    if (code.startsWith(text) || name.toLocaleLowerCase(locale).includes(text)) return [node];
    const children = filterTree(node.children, search, locale);
    return children.length > 0 ? [{ ...node, children }] : [];
  });
}

export function groupIds(nodes: AccountNode[]): Set<string> {
  const ids = new Set<string>();
  const visit = ({ account, children }: AccountNode) => {
    if (children.length > 0) ids.add(account.id);
    children.forEach(visit);
  };
  nodes.forEach(visit);
  return ids;
}
