import { LEGAL_VERSION } from '@on-muhasebe/shared';
import { useTranslations } from 'next-intl';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/form-controls';

const SECTIONS = [
  'controller',
  'data',
  'purpose',
  'sharing',
  'retention',
  'rights',
  'service',
  'responsibility',
] as const;

/** Taslak metin; hukuk onayı alınmadan yayına çıkılamaz (docs/runbooks/canliya-alma.md). */
export default function LegalPage() {
  const t = useTranslations('Legal');
  return (
    <article className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={t('title')} description={t('version', { version: LEGAL_VERSION })} />
      <Alert tone="warning">{t('draft')}</Alert>
      {SECTIONS.map((key) => (
        <section key={key} className="space-y-2">
          <h2 className="text-lg font-semibold">{t(`sections.${key}.title`)}</h2>
          <p className="text-muted-foreground">{t(`sections.${key}.body`)}</p>
        </section>
      ))}
    </article>
  );
}
