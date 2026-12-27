import { cn } from '@/lib/utils';

/** Yükselen üç sütun. Yanında ürün adı yazdığı için ekran okuyucudan gizlenir. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn('size-8 shrink-0', className)}>
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <path
        d="M9 23v-4M16 23v-8.5M23 23V10"
        className="stroke-primary-foreground"
        strokeWidth="3.8"
        strokeLinecap="round"
      />
    </svg>
  );
}
