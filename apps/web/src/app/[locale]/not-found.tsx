import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';

export default function NotFound() {
  const t = useTranslations('NotFound');
  return (
    <>
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <p className="mt-2 mb-6 max-w-prose text-muted-foreground">{t('description')}</p>
      <Button asChild>
        <Link href="/">{t('action')}</Link>
      </Button>
    </>
  );
}
