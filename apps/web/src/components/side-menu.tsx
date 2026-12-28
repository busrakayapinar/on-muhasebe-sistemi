'use client';

import { hasPermission, type Me } from '@on-muhasebe/shared';
import { useMutation } from '@tanstack/react-query';
import {
  Building2,
  CreditCard,
  LifeBuoy,
  LogOut,
  type LucideIcon,
  ServerCog,
  ShieldCheck,
  UserCog,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { write } from '@/lib/api';
import { isTenantOwner, useCompanies, useSessionChange } from '@/lib/session';
import { cn } from '@/lib/utils';
import { COMPANY_NAV, isClosed, isCurrent } from './company-nav';
import { LocaleSwitcher } from './locale-switcher';
import { Select } from './ui/form-controls';

const item =
  'flex min-h-10 w-full items-center gap-3 rounded-md px-3 text-left text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring';

function NavLink(props: {
  href: string;
  label: string;
  icon: LucideIcon;
  current: boolean;
  onNavigate: (() => void) | undefined;
}) {
  const Icon = props.icon;
  return (
    <Link
      href={props.href}
      aria-current={props.current ? 'page' : undefined}
      className={cn(item, props.current && 'bg-accent font-medium text-accent-foreground')}
      onClick={props.onNavigate}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      {props.label}
    </Link>
  );
}

/** Oturumu olan kullanıcının tek menüsü: şirket seçici, şirket bölümleri ve hesap. */
export function SideMenu({ me, onNavigate }: { me: Me; onNavigate?: () => void }) {
  const t = useTranslations('Layout');
  const nav = useTranslations('CompanyNav');
  const { data: companies } = useCompanies(me.activeTenantId);
  const { companyId } = useParams<{ companyId?: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const changeSession = useSessionChange();
  const logout = useMutation({
    mutationFn: () => write('POST', '/auth/logout'),
    onSuccess: () => changeSession('/login'),
  });
  const company = companies?.find(({ id }) => id === companyId);
  const base = `/companies/${companyId}`;
  const account = [
    { href: '/companies', label: t('companies'), icon: Building2 },
    ...(isTenantOwner(me)
      ? [
          { href: '/team', label: t('team'), icon: UserCog },
          { href: '/billing', label: t('billing'), icon: CreditCard },
          { href: '/support', label: t('support'), icon: LifeBuoy },
        ]
      : []),
    ...(me.isPlatformAdmin ? [{ href: '/admin', label: t('admin'), icon: ServerCog }] : []),
    { href: '/security', label: t('security'), icon: ShieldCheck },
  ];

  return (
    <div className="flex min-h-full flex-col gap-6 px-3 py-4">
      {companies && companies.length > 0 && (
        <Select
          aria-label={t('companySwitcher')}
          className="text-sm font-medium"
          value={company?.id ?? ''}
          onChange={(event) => {
            router.push(`/companies/${event.target.value}`);
            onNavigate?.();
          }}
        >
          {!company && <option value="">{t('allCompanies')}</option>}
          {companies.map(({ id, legalName }) => (
            <option key={id} value={id}>
              {legalName}
            </option>
          ))}
        </Select>
      )}
      {company && (
        <nav aria-label={nav('label')} className="space-y-4">
          {COMPANY_NAV.map((group, index) => (
            <div key={group.key ?? index}>
              {group.key && (
                <p className="px-3 pb-1 text-xs font-medium text-muted-foreground">
                  {nav(group.key)}
                </p>
              )}
              <ul className="space-y-0.5">
                {group.items
                  .filter(
                    (entry) =>
                      !isClosed(me, entry) &&
                      (entry.key !== 'import' || hasPermission(company.role, 'import.run')),
                  )
                  .map(({ key, path, icon }) => (
                    <li key={key}>
                      <NavLink
                        href={`${base}${path}`}
                        label={nav(key)}
                        icon={icon}
                        current={isCurrent(pathname, base, path)}
                        onNavigate={onNavigate}
                      />
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </nav>
      )}
      <nav aria-label={t('account')} className="mt-auto space-y-0.5 border-t pt-4">
        <p className="truncate px-3 pb-1 text-xs text-muted-foreground">{me.user.fullName}</p>
        {account.map(({ href, label, icon }) => (
          <NavLink
            key={href}
            href={href}
            label={label}
            icon={icon}
            current={pathname === href}
            onNavigate={onNavigate}
          />
        ))}
        <button
          type="button"
          className={item}
          disabled={logout.isPending}
          onClick={() => logout.mutate()}
        >
          <LogOut aria-hidden className="size-4 shrink-0" />
          {t('logout')}
        </button>
        <div className="pt-3">
          <LocaleSwitcher />
        </div>
      </nav>
    </div>
  );
}
