'use client';

import {
  type BillingOverview,
  type CheckoutInput,
  checkoutSchema,
  type CheckoutTicket,
  checkoutTicketSchema,
  type Plan,
  type TestPaymentInput,
} from '@on-muhasebe/shared';
import { useMutation } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { ErrorAlert } from '@/components/error-alert';
import { SchemaForm } from '@/components/schema-form';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Alert } from '@/components/ui/form-controls';
import { write } from '@/lib/api';
import { formatBytes, formatMoney } from '@/lib/format';

const customerSchema = checkoutSchema.omit({ planCode: true });
const phoneCodec = {
  format: (value: unknown) => String(value ?? ''),
  /** "0555 000 00 00" → "+905550000000" */
  parse: (text: string) => text.replace(/[\s()-]/g, '').replace(/^(?:\+?90|0)?(?=\d{10}$)/, '+90'),
};

export function Plans({ data, onDone }: { data: BillingOverview; onDone: () => Promise<void> }) {
  const t = useTranslations('Billing');
  const names = useTranslations('PlanNames');
  const locale = useLocale();
  const [selected, setSelected] = useState<Plan>();
  const number = new Intl.NumberFormat(locale);
  return (
    <section className="space-y-3">
      <h2 className="section-title">{t('plans')}</h2>
      {data.provider === 'disabled' && <Alert tone="info">{t('salesClosed')}</Alert>}
      {data.renews && <Alert tone="info">{t('cancelFirst')}</Alert>}
      <ul className="grid gap-4 md:grid-cols-3">
        {data.plans.map((plan) => (
          <li key={plan.code} className="panel flex flex-col gap-4 p-5">
            <div>
              <h3 className="font-semibold">{names(plan.code)}</h3>
              <p className="text-lg">
                {plan.monthlyPrice
                  ? t('perMonth', { price: formatMoney(plan.monthlyPrice, plan.currency, locale) })
                  : t('noPrice')}
              </p>
            </div>
            <ul className="flex-1 space-y-1 text-sm text-muted-foreground">
              <li>{t('companyLimit', { count: number.format(plan.companyLimit) })}</li>
              <li>{t('userLimit', { count: number.format(plan.userLimit) })}</li>
              <li>{t('ocrLimit', { count: number.format(plan.monthlyOcrLimit) })}</li>
              <li>{t('storageLimit', { size: formatBytes(plan.storageLimitBytes, locale) })}</li>
            </ul>
            {data.provider !== 'disabled' && !data.renews && plan.monthlyPrice && (
              <Button variant="outline" onClick={() => setSelected(plan)}>
                {t('buy')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {selected && (
        <Dialog
          title={t('buyTitle', { plan: names(selected.code) })}
          onClose={() => setSelected(undefined)}
        >
          {selected.code !== data.effectivePlanCode && data.payments.length > 0 && (
            <Alert tone="warning">{t('changeWarning')}</Alert>
          )}
          <Checkout
            plan={selected}
            onDone={async () => {
              await onDone();
              setSelected(undefined);
            }}
          />
        </Dialog>
      )}
    </section>
  );
}

function Checkout({ plan, onDone }: { plan: Plan; onDone: () => Promise<void> }) {
  const t = useTranslations('Billing');
  const [ticket, setTicket] = useState<CheckoutTicket>();
  if (ticket?.kind === 'form') return <ProviderForm html={ticket.html} />;
  if (ticket) return <TestPayment id={ticket.id} onDone={onDone} />;
  return (
    <>
      <p className="text-sm text-muted-foreground">{t('customerNote')}</p>
      <SchemaForm
        schema={customerSchema}
        fields={[
          { name: 'firstName', autoComplete: 'given-name' },
          { name: 'lastName', autoComplete: 'family-name' },
          {
            name: 'phone',
            label: 'billingPhone',
            autoComplete: 'tel-national',
            inputMode: 'numeric',
            codec: phoneCodec,
          },
          { name: 'identityNumber', inputMode: 'numeric' },
          { name: 'address', autoComplete: 'street-address' },
          { name: 'city', autoComplete: 'address-level1' },
        ]}
        submitLabel={t('continue')}
        onSubmit={async (values) => {
          const body: CheckoutInput = { ...values, planCode: plan.code };
          setTicket(await write('POST', '/billing/checkouts', body, checkoutTicketSchema));
        }}
      />
    </>
  );
}

/** Yalnızca yerel geliştirme: sahte sağlayıcının başarılı veya başarısız bildirimi. */
function TestPayment({ id, onDone }: { id: string; onDone: () => Promise<void> }) {
  const t = useTranslations('Billing');
  const pay = useMutation({
    mutationFn: (outcome: TestPaymentInput['outcome']) =>
      write('POST', `/billing/checkouts/${id}/test-payment`, { outcome }),
    onSuccess: onDone,
  });
  return (
    <div className="space-y-4">
      <Alert tone="warning">{t('testNote')}</Alert>
      <ErrorAlert error={pay.error} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={pay.isPending} onClick={() => pay.mutate('SUCCESS')}>
          {t('testSuccess')}
        </Button>
        <Button variant="outline" disabled={pay.isPending} onClick={() => pay.mutate('FAILURE')}>
          {t('testFailure')}
        </Button>
      </div>
    </div>
  );
}

/** Sağlayıcının kart formu. React'in eklediği HTML'de script çalışmadığından yeniden kurulur. */
function ProviderForm({ html }: { html: string }) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = container.current;
    if (!target) return;
    const form = document.createRange().createContextualFragment(html);
    // CSP: satır içi script ancak sayfanın nonce'u ile çalışır.
    const nonce = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce;
    if (nonce) for (const script of form.querySelectorAll('script')) script.nonce = nonce;
    target.replaceChildren(form);
    return () => target.replaceChildren();
  }, [html]);
  return (
    <>
      <div id="iyzipay-checkout-form" className="responsive" />
      <div ref={container} />
    </>
  );
}
