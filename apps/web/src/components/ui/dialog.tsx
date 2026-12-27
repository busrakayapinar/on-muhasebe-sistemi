'use client';

import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Dialog as Primitive } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';

/** Odak tuzağı, Esc ile kapanma ve ekran okuyucu adı Radix'ten gelir. */
export function Dialog(props: {
  title: string;
  /** Tablo taşıyan içerik için. */
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useTranslations('Common');
  return (
    <Primitive.Root open onOpenChange={(open) => !open && props.onClose()}>
      <Primitive.Portal>
        <Primitive.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Primitive.Content
          aria-describedby={undefined}
          // Dışarı tıklamak yazılanları silmesin; Esc ve düğme kapatır.
          onInteractOutside={(event) => event.preventDefault()}
          className={cn(
            'fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border bg-card text-card-foreground shadow-lg outline-none',
            props.wide ? 'max-w-4xl' : 'max-w-xl',
          )}
        >
          <div className="flex items-start gap-4 border-b px-5 py-4 sm:px-6">
            <Primitive.Title className="min-w-0 flex-1 text-lg font-semibold break-words">
              {props.title}
            </Primitive.Title>
            <Primitive.Close asChild>
              <Button size="sm" variant="ghost" aria-label={t('close')}>
                <X aria-hidden />
              </Button>
            </Primitive.Close>
          </div>
          <div className="space-y-6 overflow-y-auto px-5 py-5 sm:px-6">{props.children}</div>
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
