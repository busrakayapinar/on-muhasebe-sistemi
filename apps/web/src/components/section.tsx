import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Başlıklı kutu: özet ekranının yapı taşı. */
export function Section(props: {
  title: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn('panel min-w-0 space-y-4 p-4 sm:p-5', props.className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title">{props.title}</h2>
        {props.action}
      </div>
      {props.children}
    </section>
  );
}
