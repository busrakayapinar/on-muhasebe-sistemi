'use client';

import { isMfaSatisfied } from '@on-muhasebe/shared';
import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { write } from '@/lib/api';
import { useCompanies, useMe, useSessionChange } from '@/lib/session';
import { Button } from './ui/button';
import { Select } from './ui/form-controls';

/** Üst menü: şirket değiştirici, bölümler ve çıkış. Oturum yokken görünmez. */
export function AccountNav() {
  const t = useTranslations('Layout');
  const { data: me } = useMe();
  const { data: companies } = useCompanies(me?.activeTenantId);
  const { companyId } = useParams<{ companyId?: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const changeSession = useSessionChange();
  const logout = useMutation({
    mutationFn: () => write('POST', '/auth/logout'),
    onSuccess: () => changeSession('/login'),
  });
  if (!me) return null;

  const ready = isMfaSatisfied(me.mfa.state);
  const isOwner = me.tenants.some(({ id, isOwner }) => id === me.activeTenantId && isOwner);
  const links = [
    { href: '/companies', label: t('companies') },
    ...(isOwner ? [{ href: '/team', label: t('team') }] : []),
    { href: '/security', label: t('security') },
  ];

  return (
    <>
      {ready && companies && companies.length > 0 && (
        <Select
          aria-label={t('companySwitcher')}
          className="h-9 w-56 max-w-full text-sm"
          value={companyId ?? ''}
          onChange={(event) => router.push(`/companies/${event.target.value}`)}
        >
          {!companyId && <option value="">{t('allCompanies')}</option>}
          {companies.map((company) => (
            <option key={company.id} value={company.id}>
              {company.legalName}
            </option>
          ))}
        </Select>
      )}
      {ready && (
        <nav className="flex flex-wrap gap-1">
          {links.map(({ href, label }) => (
            <Button key={href} asChild size="sm" variant="ghost">
              <Link href={href} aria-current={pathname === href ? 'page' : undefined}>
                {label}
              </Link>
            </Button>
          ))}
        </nav>
      )}
      <Button size="sm" variant="ghost" disabled={logout.isPending} onClick={() => logout.mutate()}>
        {t('logout')}
      </Button>
    </>
  );
}
