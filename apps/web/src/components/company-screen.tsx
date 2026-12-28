'use client';

import { type Company, companySchema, type Me } from '@on-muhasebe/shared';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { usePathname } from '@/i18n/navigation';
import { ApiRequestError, read } from '@/lib/api';
import { COMPANY_NAV, isClosed, isCurrent } from './company-nav';
import { ErrorAlert } from './error-alert';
import { RequireSession } from './require-session';
import { LoadError, Loading } from './states';
import { Alert } from './ui/form-controls';

type Content = (company: Company, me: Me) => ReactNode;

/** Şirket kapsamlı ekranların ortak çerçevesi: oturum ve şirket erişimi. Menü `AppShell` içindedir. */
export function CompanyScreen({ children }: { children: Content }) {
  const { companyId } = useParams<{ companyId: string }>();
  return (
    <RequireSession>
      {(me) => (
        <CompanyFrame key={companyId} companyId={companyId} me={me}>
          {(company) => children(company, me)}
        </CompanyFrame>
      )}
    </RequireSession>
  );
}

function CompanyFrame(props: {
  companyId: string;
  me: Me;
  children: (company: Company) => ReactNode;
}) {
  const { companyId, me } = props;
  const t = useTranslations('Errors');
  const pathname = usePathname();
  const company = useQuery({
    queryKey: ['company', companyId],
    queryFn: () => read(`/companies/${companyId}`, companySchema),
  });
  if (company.error instanceof ApiRequestError && company.error.code === 'NOT_FOUND') {
    return <ErrorAlert error={company.error} />;
  }
  if (company.isError) return <LoadError onRetry={() => void company.refetch()} />;
  if (!company.data) return <Loading />;
  const section = COMPANY_NAV.flatMap(({ items }) => items).find(
    ({ path }) => path !== '' && isCurrent(pathname, `/companies/${companyId}`, path),
  );
  if (section && isClosed(me, section)) return <Alert tone="info">{t('FEATURE_DISABLED')}</Alert>;
  return (
    <div className="space-y-6">
      <p className="text-sm break-words text-muted-foreground lg:hidden">
        {company.data.legalName}
      </p>
      {props.children(company.data)}
    </div>
  );
}
