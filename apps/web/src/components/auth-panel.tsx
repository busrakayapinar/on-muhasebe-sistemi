import type { ReactNode } from 'react';

/** Giriş öncesi sayfaların ortak çerçevesi. */
export function AuthPanel(props: { title: string; description?: string; children?: ReactNode }) {
  return (
    <section className="mx-auto max-w-md space-y-5 rounded-lg border bg-card p-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">{props.title}</h1>
        {props.description && <p className="text-muted-foreground">{props.description}</p>}
      </div>
      {props.children}
    </section>
  );
}
