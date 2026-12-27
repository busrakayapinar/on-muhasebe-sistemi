'use client';

import { type Company, companySchema, type Me } from '@on-muhasebe/shared';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { Link, usePathname } from '@/i18n/navigation';
import { ApiRequestError, read } from '@/lib/api';
import { ErrorAlert } from './error-alert';
import { RequireSession } from './require-session';
import { LoadError, Loading } from './states';
import { Button } from './ui/button';

type Content = (company: Company, me: Me) => ReactNode;

/** Şirket kapsamlı ekranların ortak çerçevesi: oturum, şirket erişimi ve bölüm menüsü. */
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
  const t = useTranslations('CompanyNav');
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
  const base = `/companies/${companyId}`;
  const links = [
    { href: base, label: t('overview') },
    { href: `${base}/journal`, label: t('journal') },
    { href: `${base}/treasury`, label: t('treasury') },
    { href: `${base}/cheques`, label: t('cheques') },
    { href: `${base}/counterparties`, label: t('counterparties') },
    { href: `${base}/accounts`, label: t('accounts') },
    { href: `${base}/rates`, label: t('rates') },
    { href: `${base}/periods`, label: t('periods') },
  ];
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <p className="text-2xl font-semibold break-words">{company.data.legalName}</p>
        <nav aria-label={t('label')} className="flex flex-wrap gap-1 border-b pb-2">
          {links.map(({ href, label }) => {
            const active = pathname === href;
            return (
              <Button
                key={href}
                asChild
                size="sm"
                variant="ghost"
                className={active ? 'bg-accent' : ''}
              >
                <Link href={href} aria-current={active ? 'page' : undefined}>
                  {label}
                </Link>
              </Button>
            );
          })}
        </nav>
      </div>
      {props.children(company.data)}
    </div>
  );
}
