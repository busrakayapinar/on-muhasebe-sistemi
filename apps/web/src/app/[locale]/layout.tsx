import '../globals.css';
import type { Metadata } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { AccountNav } from '@/components/account-nav';
import { LocaleSwitcher } from '@/components/locale-switcher';
import { Providers } from '@/components/providers';
import { Link } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';

type Props = { children: ReactNode; params: Promise<{ locale: string }> };

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const t = await getTranslations({ locale, namespace: 'App' });
  return { title: t('name'), description: t('description') };
}

export default async function LocaleLayout({ children, params }: Props) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations();

  return (
    <html lang={locale}>
      <body className="flex min-h-dvh flex-col font-sans antialiased">
        <NextIntlClientProvider>
          <Providers>
            <a
              href="#content"
              className="sr-only focus:not-sr-only focus:absolute focus:m-2 focus:rounded-md focus:bg-card focus:p-3"
            >
              {t('Layout.skipToContent')}
            </a>
            <header className="border-b bg-card">
              <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
                <Link href="/" className="font-semibold">
                  {t('App.name')}
                </Link>
                <AccountNav />
                <div className="ml-auto">
                  <LocaleSwitcher />
                </div>
              </div>
            </header>
            <main id="content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-12">
              {children}
            </main>
          </Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
