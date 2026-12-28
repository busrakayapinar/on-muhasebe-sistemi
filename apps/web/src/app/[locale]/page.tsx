import { Check } from 'lucide-react';
import type { Metadata } from 'next';
import { hasLocale, type Locale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { RedirectSignedIn } from '@/components/redirect-signed-in';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';
import { formatMoney } from '@/lib/format';

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Landing' });
  const title = t('metaTitle');
  const description = t('metaDescription');
  const image = { url: `/og-${locale}.png`, width: 1200, height: 630, alt: t('imageAlt') };
  return {
    title,
    description,
    alternates: { canonical: locale === 'tr' ? '/' : '/en', languages: { tr: '/', en: '/en' } },
    openGraph: { type: 'website', locale, title, description, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image.url] },
  };
}

const AUDIENCES = ['business', 'advisor'] as const;
const FEATURES = [
  'documents',
  'payments',
  'statement',
  'due',
  'cheques',
  'import',
  'journal',
  'dashboard',
] as const;
const SECURITY = ['isolation', 'mfa', 'immutable', 'roles'] as const;
/** Bir satış faturasının deftere nasıl yazıldığını anlatan örnek. */
const EXAMPLE = [
  { code: '120', key: 'receivable', debit: '1200.00', credit: null },
  { code: '600', key: 'sales', debit: null, credit: '1000.00' },
  { code: '391', key: 'vat', debit: null, credit: '200.00' },
] as const;

/** Sunucuda, API'ye uğramadan çizilir; API kapalıyken de açılır. */
export default async function LandingPage({ params }: Props) {
  const { locale } = await params;
  // "/favicon.ico" gibi bilinmeyen adresler de buraya düşer; düzen bileşeniyle aynı anda çizilir.
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Landing');
  const actions = (
    <div className="flex flex-wrap gap-3">
      <Button asChild>
        <Link href="/register">{t('register')}</Link>
      </Button>
      <Button asChild variant="outline">
        <Link href="/login">{t('login')}</Link>
      </Button>
    </div>
  );
  const width = 'mx-auto max-w-6xl px-4 lg:px-8';
  return (
    <>
      <RedirectSignedIn />
      <section
        className={`${width} grid items-center gap-10 py-14 lg:grid-cols-[1.1fr_1fr] lg:py-24`}
      >
        <div className="space-y-6">
          <h1 className="text-4xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl">
            {t('title')}
          </h1>
          <p className="max-w-prose text-lg text-pretty text-muted-foreground">{t('lead')}</p>
          {actions}
        </div>
        <figure className="panel min-w-0 overflow-hidden">
          <figcaption className="border-b px-5 py-4">
            <span className="block text-sm text-muted-foreground">{t('example.label')}</span>
            <span className="font-medium">{t('example.input')}</span>
          </figcaption>
          <table className="w-full text-sm tabular-nums">
            <thead>
              <tr className="border-b text-muted-foreground">
                <th className="px-5 py-3 text-left font-medium">{t('example.account')}</th>
                <th className="px-2 py-3 text-right font-medium">{t('example.debit')}</th>
                <th className="py-3 pr-5 pl-2 text-right font-medium">{t('example.credit')}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {EXAMPLE.map(({ code, key, debit, credit }) => (
                <tr key={code}>
                  <td className="px-5 py-3">
                    <span className="mr-2 text-muted-foreground">{code}</span>
                    {t(`example.${key}`)}
                  </td>
                  {[debit, credit].map((amount, index) => (
                    <td key={index} className="px-2 py-3 text-right whitespace-nowrap last:pr-5">
                      {amount && formatMoney(amount, 'TRY', locale)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t bg-income-soft px-5 py-3 text-sm font-medium text-income">
            {t('example.balanced')}
          </p>
        </figure>
      </section>

      <section className="border-y bg-card">
        <div className={`${width} grid gap-10 py-14 md:grid-cols-2`}>
          {AUDIENCES.map((key) => (
            <div key={key} className="space-y-2">
              <h2 className="text-xl font-semibold tracking-tight">{t(`audience.${key}.title`)}</h2>
              <p className="max-w-prose text-pretty text-muted-foreground">
                {t(`audience.${key}.text`)}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className={`${width} py-14 lg:py-20`}>
        <h2 className="text-2xl font-semibold tracking-tight">{t('featuresTitle')}</h2>
        <dl className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((key) => (
            <div key={key} className="border-t pt-4">
              <dt className="font-medium">{t(`features.${key}.title`)}</dt>
              <dd className="mt-1 text-sm text-pretty text-muted-foreground">
                {t(`features.${key}.text`)}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="border-t bg-card">
        <div className={`${width} grid gap-8 py-14 lg:grid-cols-[1fr_1.6fr] lg:py-20`}>
          <h2 className="text-2xl font-semibold tracking-tight text-balance">
            {t('securityTitle')}
          </h2>
          <ul className="space-y-4">
            {SECURITY.map((key) => (
              <li key={key} className="flex gap-3">
                <Check aria-hidden className="mt-0.5 size-5 shrink-0 text-income" />
                <span className="text-pretty">{t(`security.${key}`)}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={`${width} space-y-6 py-14 lg:py-20`}>
        <h2 className="max-w-prose text-2xl font-semibold tracking-tight text-balance">
          {t('closing')}
        </h2>
        {actions}
      </section>
      <footer className="border-t">
        <p className={`${width} py-6 text-sm text-muted-foreground`}>
          {t('disclaimer')}{' '}
          <Link href="/legal" className="underline underline-offset-4">
            {t('legal')}
          </Link>
        </p>
      </footer>
    </>
  );
}
