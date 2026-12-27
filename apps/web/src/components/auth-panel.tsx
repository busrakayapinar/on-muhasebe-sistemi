import type { ReactNode } from 'react';

/** Giriş öncesi sayfaların ortak çerçevesi. */
export function AuthPanel(props: { title: string; description?: string; children?: ReactNode }) {
  return (
    <section className="panel mx-auto max-w-md space-y-5 p-6 sm:mt-8">
      <div className="space-y-2">
        <h1 className="page-title">{props.title}</h1>
        {props.description && <p className="text-muted-foreground">{props.description}</p>}
      </div>
      {props.children}
    </section>
  );
}
