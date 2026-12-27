'use client';

import { type Company, hasPermission, updateCompanySchema } from '@on-muhasebe/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { SchemaForm } from '@/components/schema-form';
import { Alert } from '@/components/ui/form-controls';
import { write } from '@/lib/api';
import { Members } from './members';

export default function CompanyPage() {
  return (
    <CompanyScreen>
      {(company, me) => <CompanyView company={company} userId={me.user.id} />}
    </CompanyScreen>
  );
}

function CompanyView({ company, userId }: { company: Company; userId: string }) {
  const t = useTranslations('Company');
  const roles = useTranslations('Roles');
  const { id, role } = company;
  return (
    <div className="space-y-8">
      <p className="text-muted-foreground">{t('yourRole', { role: roles(role) })}</p>
      <Details company={company} />
      {hasPermission(role, 'member.manage') && (
        <Members companyId={id} role={role} userId={userId} />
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
      <h1 className="text-lg font-semibold">{t('details')}</h1>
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
