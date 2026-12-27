'use client';

import { isMfaSatisfied } from '@on-muhasebe/shared';
import { useMutation } from '@tanstack/react-query';
import { Menu, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Dialog } from 'radix-ui';
import { type ReactNode, useState } from 'react';
import { Link, usePathname } from '@/i18n/navigation';
import { write } from '@/lib/api';
import { useMe, useSessionChange } from '@/lib/session';
import { LocaleSwitcher } from './locale-switcher';
import { LogoMark } from './logo';
import { SideMenu } from './side-menu';
import { SupportBanner } from './support-banner';
import { Button } from './ui/button';

function Brand() {
  const t = useTranslations('App');
  return (
    <Link
      href="/"
      className="flex items-center gap-2.5 rounded-md text-lg font-semibold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <LogoMark />
      <span className="whitespace-nowrap">{t('name')}</span>
    </Link>
  );
}

/**
 * Sayfa çerçevesi. Oturum varsa masaüstünde yan menü, dar ekranda açılır menü; yoksa üst menü.
 * Oturum bilgisi gelince içerik yeniden kurulmasın diye ağaçtaki yeri değişmez.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const t = useTranslations('Layout');
  const { data } = useMe();
  const pathname = usePathname();
  const me = data && isMfaSatisfied(data.mfa.state) ? data : null;
  const landing = pathname === '/' && !me;

  return (
    <div className="min-h-dvh lg:flex">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-md focus:bg-card focus:p-3"
      >
        {t('skipToContent')}
      </a>
      {me && (
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r bg-card lg:flex">
          <div className="flex h-16 shrink-0 items-center px-6">
            <Brand />
          </div>
          <div className="flex-1 overflow-y-auto">
            <SideMenu me={me} />
          </div>
        </aside>
      )}
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
        <header className={me ? 'border-b bg-card lg:hidden' : 'border-b bg-card'}>
          <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2">
            <Brand />
            <div className="ml-auto flex items-center gap-2">
              {me ? (
                <MobileMenu>{(close) => <SideMenu me={me} onNavigate={close} />}</MobileMenu>
              ) : (
                <>
                  <LocaleSwitcher />
                  {data ? (
                    <LogoutButton />
                  ) : (
                    landing && (
                      <Button asChild size="sm" variant="outline">
                        <Link href="/login">{t('login')}</Link>
                      </Button>
                    )
                  )}
                </>
              )}
            </div>
          </div>
        </header>
        {me?.support && <SupportBanner support={me.support} />}
        <main
          id="content"
          tabIndex={-1}
          className={
            landing
              ? 'w-full flex-1 outline-none'
              : 'mx-auto w-full max-w-6xl flex-1 px-4 py-6 outline-none sm:py-8 lg:px-8'
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
}

/** MFA adımında kalan kullanıcı da çıkış yapabilmeli. */
function LogoutButton() {
  const t = useTranslations('Layout');
  const changeSession = useSessionChange();
  const logout = useMutation({
    mutationFn: () => write('POST', '/auth/logout'),
    onSuccess: () => changeSession('/login'),
  });
  return (
    <Button size="sm" variant="ghost" disabled={logout.isPending} onClick={() => logout.mutate()}>
      {t('logout')}
    </Button>
  );
}

function MobileMenu({ children }: { children: (close: () => void) => ReactNode }) {
  const t = useTranslations('Layout');
  const common = useTranslations('Common');
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button size="icon" variant="ghost" aria-label={t('openMenu')}>
          <Menu aria-hidden />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50 lg:hidden" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 right-0 z-50 flex w-72 max-w-[85vw] flex-col border-l bg-card outline-none lg:hidden"
        >
          <div className="flex h-16 shrink-0 items-center justify-between border-b px-4">
            <Dialog.Title className="font-semibold">{t('menu')}</Dialog.Title>
            <Dialog.Close asChild>
              <Button size="icon" variant="ghost" aria-label={common('close')}>
                <X aria-hidden />
              </Button>
            </Dialog.Close>
          </div>
          <div className="flex-1 overflow-y-auto">{children(() => setOpen(false))}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
