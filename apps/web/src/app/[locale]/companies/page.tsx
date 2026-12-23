'use client';

import type { Me } from '@on-muhasebe/shared';
import { createCompanySchema } from '@on-muhasebe/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ErrorAlert } from '@/components/error-alert';
import { RequireSession } from '@/components/require-session';
import { SchemaForm } from '@/components/schema-form';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { write } from '@/lib/api';
import { useCompanies, useSessionChange } from '@/lib/session';

export default function CompaniesPage() {
  return <RequireSession>{(me) => <Companies me={me} />}</RequireSession>;
}

function Companies({ me }: { me: Me }) {
  const t = useTranslations('Companies');
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        {me.activeTenantId && <p className="mt-1 text-muted-foreground">{t('description')}</p>}
      </div>
      <TenantPicker me={me} />
      {me.activeTenantId && (
        <CompanyList
          tenantId={me.activeTenantId}
          isOwner={me.tenants.some(({ id, isOwner }) => id === me.activeTenantId && isOwner)}
        />
      )}
    </div>
  );
}

/** Birden çok hesaba üye olan kişi (örneğin iki ofiste çalışan müşavir) için. */
function TenantPicker({ me }: { me: Me }) {
  const t = useTranslations('Companies');
  const changeSession = useSessionChange();
  const select = useMutation({
    mutationFn: (tenantId: string) => write('POST', '/auth/active-tenant', { tenantId }),
    onSuccess: () => changeSession(),
  });
  if (me.tenants.length === 0) return <p>{t('noTenant')}</p>;
  if (me.tenants.length === 1 && me.activeTenantId) return null;
  return (
    <section aria-labelledby="tenant-title" className="space-y-2">
      <h2 id="tenant-title" className="font-medium">
        {t('chooseTenant')}
      </h2>
      <div className="flex flex-wrap gap-2">
        {me.tenants.map((tenant) => {
          const active = tenant.id === me.activeTenantId;
          return (
            <Button
              key={tenant.id}
              variant={active ? 'default' : 'outline'}
              aria-pressed={active}
              disabled={select.isPending}
              onClick={() => !active && select.mutate(tenant.id)}
            >
              {tenant.name}
            </Button>
          );
        })}
      </div>
      <ErrorAlert error={select.error} />
    </section>
  );
}

function CompanyList({ tenantId, isOwner }: { tenantId: string; isOwner: boolean }) {
  const t = useTranslations('Companies');
  const roles = useTranslations('Roles');
  const client = useQueryClient();
  const companies = useCompanies(tenantId);
  const [adding, setAdding] = useState(false);
  if (companies.isError) return <LoadError onRetry={() => void companies.refetch()} />;
  if (!companies.data) return <Loading />;
  const empty = companies.data.length === 0;

  return (
    <>
      {empty ? (
        <p>
          {t('empty')} {isOwner ? t('emptyOwner') : t('emptyMember')}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {companies.data.map((company) => (
            <li key={company.id}>
              <Link
                href={`/companies/${company.id}`}
                className="flex min-h-14 items-center gap-3 px-4 py-3 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="min-w-0 flex-1 font-medium break-words">{company.legalName}</span>
                <span className="text-sm text-muted-foreground">{roles(company.role)}</span>
                <ChevronRight aria-hidden className="size-4 shrink-0" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {isOwner && !adding && <Button onClick={() => setAdding(true)}>{t('add')}</Button>}
      {isOwner && adding && (
        <section className="max-w-md space-y-4 rounded-lg border bg-card p-6">
          <h2 className="text-lg font-semibold">{t('add')}</h2>
          <SchemaForm
            schema={createCompanySchema}
            fields={[
              { name: 'legalName', autoComplete: 'organization' },
              { name: 'taxOffice', optional: true },
              { name: 'taxNumber', optional: true, inputMode: 'numeric' },
            ]}
            submitLabel={t('create')}
            onSubmit={async (values) => {
              await write('POST', '/companies', values);
              await client.invalidateQueries({ queryKey: ['companies'] });
              setAdding(false);
            }}
          />
        </section>
      )}
    </>
  );
}
