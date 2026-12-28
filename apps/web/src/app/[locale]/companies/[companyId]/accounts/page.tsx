'use client';

import {
  type Account,
  accountListSchema,
  accountSchema,
  canHaveSubAccounts,
  type Company,
  createSubAccountSchema,
  hasPermission,
} from '@on-muhasebe/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { ErrorAlert } from '@/components/error-alert';
import { SchemaForm } from '@/components/schema-form';
import { EmptyState, LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Alert, Input } from '@/components/ui/form-controls';
import { type AccountNode, buildTree, filterTree, groupIds } from '@/lib/account-tree';
import { read, write } from '@/lib/api';

export default function AccountsPage() {
  return <CompanyScreen>{(company) => <Accounts company={company} />}</CompanyScreen>;
}

function Accounts({ company }: { company: Company }) {
  const t = useTranslations('Accounts');
  const client = useQueryClient();
  const path = `/companies/${company.id}/accounts`;
  const key = ['accounts', company.id];
  const accounts = useQuery({
    queryKey: key,
    queryFn: async () => (await read(path, accountListSchema)).data,
  });
  const load = useMutation({
    mutationFn: () => write('POST', `${path}/load-defaults`),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  });
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState<Account>();
  const parents = (accounts.data ?? []).filter(
    (account) => account.isActive && canHaveSubAccounts(account),
  );
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">{t('title')}</h1>
          <p className="mt-1 text-muted-foreground">{t('description')}</p>
        </div>
        {parents.length > 0 && hasPermission(company.role, 'account.manage') && (
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            {t('add')}
          </Button>
        )}
      </div>
      {created && (
        <Alert tone="success">{t('created', { code: created.code, name: created.name })}</Alert>
      )}
      {adding && (
        <Dialog title={t('add')} onClose={() => setAdding(false)}>
          <p className="text-sm text-muted-foreground">{t('addHint')}</p>
          <SchemaForm
            schema={createSubAccountSchema}
            defaultValues={{ parentId: parents[0]?.id ?? '', name: '' }}
            fields={[
              {
                name: 'parentId',
                options: parents.map(({ id, code, name }) => ({
                  value: id,
                  label: `${code} ${name}`,
                })),
              },
              { name: 'name', label: 'accountName' },
            ]}
            submitLabel={t('create')}
            onSubmit={async (values) => {
              setCreated(await write('POST', path, values, accountSchema));
              setAdding(false);
              await client.invalidateQueries({ queryKey: key });
            }}
          />
        </Dialog>
      )}
      {accounts.isError ? (
        <LoadError onRetry={() => void accounts.refetch()} />
      ) : !accounts.data ? (
        <Loading />
      ) : accounts.data.length > 0 ? (
        <Tree accounts={accounts.data} />
      ) : (
        <div className="space-y-3">
          <p>{t('empty')}</p>
          {hasPermission(company.role, 'account.manage') && (
            <Button disabled={load.isPending} onClick={() => load.mutate()}>
              {t('load')}
            </Button>
          )}
          <ErrorAlert error={load.error} />
        </div>
      )}
    </section>
  );
}

function Tree({ accounts }: { accounts: Account[] }) {
  const t = useTranslations('Accounts');
  const locale = useLocale();
  const tree = useMemo(() => buildTree(accounts), [accounts]);
  // İlk açılışta ana sınıflar açık: kullanıcı grupları görür, tüm listeye boğulmaz.
  const [open, setOpen] = useState(() => new Set(tree.map(({ account }) => account.id)));
  const [search, setSearch] = useState('');
  const visible = useMemo(() => filterTree(tree, search, locale), [tree, search, locale]);
  const searching = search.trim() !== '';
  const toggle = (id: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Input
          type="search"
          aria-label={t('search')}
          placeholder={t('search')}
          className="max-w-sm"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Button variant="outline" disabled={searching} onClick={() => setOpen(groupIds(tree))}>
          {t('expandAll')}
        </Button>
        <Button variant="outline" disabled={searching} onClick={() => setOpen(new Set())}>
          {t('collapseAll')}
        </Button>
      </div>
      {visible.length === 0 ? (
        <EmptyState text={t('noResults')} />
      ) : (
        <div className="panel py-1">
          <Branch
            nodes={visible}
            depth={0}
            isOpen={(id) => searching || open.has(id)}
            onToggle={toggle}
          />
        </div>
      )}
    </>
  );
}

function Branch(props: {
  nodes: AccountNode[];
  depth: number;
  isOpen: (id: string) => boolean;
  onToggle: (id: string) => void;
}) {
  const t = useTranslations('Accounts');
  return (
    <ul>
      {props.nodes.map(({ account, children }) => {
        const isGroup = children.length > 0;
        const open = isGroup && props.isOpen(account.id);
        const row = (
          <>
            {isGroup ? (
              open ? (
                <ChevronDown aria-hidden className="size-4 shrink-0" />
              ) : (
                <ChevronRight aria-hidden className="size-4 shrink-0" />
              )
            ) : (
              <span className="size-4 shrink-0" />
            )}
            <span className="w-12 shrink-0 text-muted-foreground tabular-nums">{account.code}</span>
            <span className="min-w-0 flex-1 break-words">{account.name}</span>
            {!account.isActive && <span className="text-sm">{t('inactive')}</span>}
            {/* Ana sınıf birden çok türü içerebilir; tür yalnızca altındaki satırlarda anlamlıdır. */}
            {account.parentId && (
              <span className="hidden text-sm text-muted-foreground sm:inline">
                {t(account.type)}
              </span>
            )}
          </>
        );
        const layout = 'flex min-h-10 w-full items-center gap-2 py-1.5 pr-4 text-left';
        const style = { paddingLeft: `${props.depth * 1.5 + 0.75}rem` };
        return (
          <li key={account.id}>
            {isGroup ? (
              <button
                type="button"
                aria-expanded={open}
                style={style}
                className={`${layout} font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset`}
                onClick={() => props.onToggle(account.id)}
              >
                {row}
              </button>
            ) : (
              <div className={layout} style={style}>
                {row}
              </div>
            )}
            {open && <Branch {...props} nodes={children} depth={props.depth + 1} />}
          </li>
        );
      })}
    </ul>
  );
}
