'use client';

import { type Company, companySchema, type Me } from '@on-muhasebe/shared';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { ApiRequestError, read } from '@/lib/api';
import { ErrorAlert } from './error-alert';
import { RequireSession } from './require-session';
import { LoadError, Loading } from './states';

type Content = (company: Company, me: Me) => ReactNode;

/** Şirket kapsamlı ekranların ortak çerçevesi: oturum ve şirket erişimi. Menü `AppShell` içindedir. */
export function CompanyScreen({ children }: { children: Content }) {
  const { companyId } = useParams<{ companyId: string }>();
  return (
    <RequireSession>
      {(me) => (
        <CompanyFrame key={companyId} companyId={companyId}>
          {(company) => children(company, me)}
        </CompanyFrame>
      )}
    </RequireSession>
  );
}

function CompanyFrame(props: { companyId: string; children: (company: Company) => ReactNode }) {
  const { companyId } = props;
  const company = useQuery({
    queryKey: ['company', companyId],
    queryFn: () => read(`/companies/${companyId}`, companySchema),
  });
  if (company.error instanceof ApiRequestError && company.error.code === 'NOT_FOUND') {
    return <ErrorAlert error={company.error} />;
  }
  if (company.isError) return <LoadError onRetry={() => void company.refetch()} />;
  if (!company.data) return <Loading />;
  return (
    <div className="space-y-6">
      <p className="text-sm break-words text-muted-foreground lg:hidden">
        {company.data.legalName}
      </p>
      {props.children(company.data)}
    </div>
  );
}
