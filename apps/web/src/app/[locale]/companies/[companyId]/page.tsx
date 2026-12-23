'use client';

import {
  type Company,
  companySchema,
  hasPermission,
  updateCompanySchema,
} from '@on-muhasebe/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { ErrorAlert } from '@/components/error-alert';
import { RequireSession } from '@/components/require-session';
import { SchemaForm } from '@/components/schema-form';
import { LoadError, Loading } from '@/components/states';
import { Alert } from '@/components/ui/form-controls';
import { ApiRequestError, read, write } from '@/lib/api';
import { Members } from './members';

export default function CompanyPage() {
  const { companyId } = useParams<{ companyId: string }>();
  return (
    <RequireSession>
      {(me) => <CompanyView key={companyId} companyId={companyId} userId={me.user.id} />}
    </RequireSession>
  );
}

function CompanyView({ companyId, userId }: { companyId: string; userId: string }) {
  const t = useTranslations('Company');
  const roles = useTranslations('Roles');
  const company = useQuery({
    queryKey: ['company', companyId],
    queryFn: () => read(`/companies/${companyId}`, companySchema),
  });
  if (company.error instanceof ApiRequestError && company.error.code === 'NOT_FOUND') {
    return <ErrorAlert error={company.error} />;
  }
  if (company.isError) return <LoadError onRetry={() => void company.refetch()} />;
  if (!company.data) return <Loading />;
  const { legalName, role } = company.data;
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold break-words">{legalName}</h1>
        <p className="mt-1 text-muted-foreground">{t('yourRole', { role: roles(role) })}</p>
      </div>
      <Details company={company.data} />
      {hasPermission(role, 'member.manage') && (
        <Members companyId={companyId} role={role} userId={userId} />
      )}
    </div>
  );
}

function Details({ company }: { company: Company }) {
  const t = useTranslations('Company');
  const common = useTranslations('Common');
  const client = useQueryClient();
  const [saved, setSaved] = useState(false);
  const { legalName, taxOffice, taxNumber, version } = company;
  return (
    <section className="max-w-md space-y-4">
      <h2 className="text-lg font-semibold">{t('details')}</h2>
      {hasPermission(company.role, 'company.manage') ? (
        <>
          <SchemaForm
            key={version}
            schema={updateCompanySchema}
            defaultValues={{ legalName, taxOffice, taxNumber, version }}
            fields={[
              { name: 'legalName' },
              { name: 'taxOffice', optional: true },
              { name: 'taxNumber', optional: true, inputMode: 'numeric' },
            ]}
            submitLabel={common('save')}
            onSubmit={async (values) => {
              setSaved(false);
              await write('PATCH', `/companies/${company.id}`, values);
              setSaved(true);
              await Promise.all([
                client.invalidateQueries({ queryKey: ['company', company.id] }),
                client.invalidateQueries({ queryKey: ['companies'] }),
              ]);
            }}
          />
          {saved && <Alert tone="info">{t('saved')}</Alert>}
        </>
      ) : (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2">
          <dt className="text-muted-foreground">{t('taxOffice')}</dt>
          <dd>{taxOffice ?? t('none')}</dd>
          <dt className="text-muted-foreground">{t('taxNumber')}</dt>
          <dd className="tabular-nums">{taxNumber ?? t('none')}</dd>
        </dl>
      )}
    </section>
  );
}
