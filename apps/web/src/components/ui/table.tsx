import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Bütün veri tablolarının çerçevesi. Dar ekranda sayfa değil tablo kayar; klavyeyle de
 * kaydırılabilsin diye odak alır.
 */
export function Table(props: { label: string; className?: string; children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label={props.label}
      tabIndex={0}
      // `relative`: ekran okuyucu metinleri (sr-only) kaydırma alanının dışına taşıp sayfayı genişletmesin.
      className="panel relative overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <table
        className={cn(
          'w-full text-sm tabular-nums [&_tbody_tr:hover]:bg-muted/50 [&_thead]:bg-muted/60',
          props.className,
        )}
      >
        {props.children}
      </table>
    </div>
  );
}

export const cell = 'px-4 py-3 align-top';
export const headCell = `${cell} text-left font-medium text-muted-foreground whitespace-nowrap`;
export const numberCell = `${cell} text-right whitespace-nowrap tabular-nums`;
export const numberHead = `${headCell} text-right`;
