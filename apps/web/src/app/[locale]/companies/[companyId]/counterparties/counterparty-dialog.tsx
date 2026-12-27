'use client';

import {
  type Company,
  type Counterparty,
  COUNTERPARTY_TYPES,
  counterpartySchema,
  type CreateCounterpartyInput,
  createCounterpartySchema,
  hasPermission,
  type UpdateCounterpartyInput,
  updateCounterpartySchema,
} from '@on-muhasebe/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { ConfirmButton } from '@/components/confirm-button';
import { ErrorAlert } from '@/components/error-alert';
import { type FormField, SchemaForm } from '@/components/schema-form';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { write } from '@/lib/api';
import { decimalInput, formatMoney, parseDecimal } from '@/lib/format';

interface Props {
  company: Company;
  /** Yoksa yeni kart eklenir. */
  card: Counterparty | undefined;
  /** Yeni kartın hazır alanları (örneğin okunan belgedeki satıcı). */
  initial?: Partial<CreateCounterpartyInput>;
  onCreated?: (id: string) => void;
  onClose: () => void;
}

const toInput = (card: Counterparty): UpdateCounterpartyInput => ({
  type: card.type,
  name: card.name,
  taxNumber: card.taxNumber,
  email: card.email,
  phone: card.phone,
  iban: card.iban,
  paymentTermDays: card.paymentTermDays,
  riskLimit: card.riskLimit,
  tags: card.tags,
  isActive: card.isActive,
  version: card.version,
});

export function CounterpartyDialog({ company, card, initial, onCreated, onClose }: Props) {
  const t = useTranslations('Counterparties');
  const common = useTranslations('Common');
  const client = useQueryClient();
  const base = `/companies/${company.id}/counterparties`;
  const finish = async () => {
    await client.invalidateQueries({ queryKey: ['counterparties', company.id] });
    onClose();
  };
  const action = useMutation({
    mutationFn: (request: { method: 'PATCH' | 'DELETE'; body?: UpdateCounterpartyInput }) =>
      write(request.method, `${base}/${card?.id}`, request.body),
    onSuccess: finish,
  });
  const canSetLimit = hasPermission(company.role, 'counterparty.risk_limit');
  const fields = useFields(canSetLimit);

  if (card && !hasPermission(company.role, 'counterparty.manage')) {
    return (
      <Dialog title={card.name} onClose={onClose}>
        <Details card={card} currency={company.baseCurrency} />
      </Dialog>
    );
  }
  const note = !canSetLimit && (
    <p className="text-sm text-muted-foreground">{t('riskLimitLocked')}</p>
  );
  if (!card) {
    return (
      <Dialog title={t('add')} onClose={onClose}>
        <SchemaForm
          schema={createCounterpartySchema}
          defaultValues={{
            type: 'CUSTOMER',
            name: '',
            taxNumber: null,
            email: null,
            phone: null,
            iban: null,
            paymentTermDays: 0,
            riskLimit: null,
            tags: [],
            ...initial,
          }}
          fields={fields}
          submitLabel={t('create')}
          onSubmit={async (values) => {
            const created = await write('POST', base, values, counterpartySchema);
            await finish();
            onCreated?.(created.id);
          }}
        >
          {note}
        </SchemaForm>
      </Dialog>
    );
  }
  return (
    <Dialog title={card.name} onClose={onClose}>
      <SchemaForm
        schema={updateCounterpartySchema}
        defaultValues={toInput(card)}
        fields={fields}
        submitLabel={common('save')}
        onSubmit={async (values) => {
          await write('PATCH', `${base}/${card.id}`, values);
          await finish();
        }}
      >
        {note}
      </SchemaForm>
      <div className="space-y-3 border-t pt-4">
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={action.isPending}
            onClick={() =>
              action.mutate({
                method: 'PATCH',
                body: { ...toInput(card), isActive: !card.isActive },
              })
            }
          >
            {card.isActive ? t('deactivate') : t('activate')}
          </Button>
          <ConfirmButton
            label={t('delete')}
            question={t('deleteConfirm', { name: card.name })}
            disabled={action.isPending}
            onConfirm={() => action.mutate({ method: 'DELETE' })}
          />
        </div>
        <ErrorAlert error={action.error} />
      </div>
    </Dialog>
  );
}

/** Ekleme ve düzenleme aynı alanları kullanır; güncelleme şeması bunları kapsar. */
function useFields(canSetLimit: boolean) {
  const t = useTranslations('Counterparties');
  const locale = useLocale();
  const fields = [
    { name: 'type', options: COUNTERPARTY_TYPES.map((value) => ({ value, label: t(value) })) },
    { name: 'name', autoComplete: 'off' },
    { name: 'taxNumber', optional: true, inputMode: 'numeric' },
    { name: 'email', label: 'emailOptional', type: 'email', optional: true },
    { name: 'phone', optional: true },
    { name: 'iban', optional: true },
    {
      name: 'paymentTermDays',
      hint: 'paymentTermHint',
      inputMode: 'numeric',
      codec: {
        format: (value) => String(value),
        // Boş kutu 0 sayılmaz; şema reddeder.
        parse: (text) => (/^\d+$/.test(text.trim()) ? Number(text) : NaN),
      },
    },
    ...(canSetLimit
      ? ([
          {
            name: 'riskLimit',
            hint: 'riskLimitHint',
            inputMode: 'decimal',
            codec: {
              format: (value) => (typeof value === 'string' ? decimalInput(value, locale) : ''),
              parse: (text) => (text.trim() === '' ? null : parseDecimal(text, locale)),
            },
          },
        ] satisfies FormField<UpdateCounterpartyInput>[])
      : []),
    {
      name: 'tags',
      hint: 'tagsHint',
      codec: {
        format: (value) => (Array.isArray(value) ? value.join(', ') : ''),
        parse: (text) =>
          text
            .split(',')
            .map((tag) => tag.trim())
            .filter(Boolean),
      },
    },
  ] satisfies FormField<UpdateCounterpartyInput>[];
  return fields as never;
}

function Details({ card, currency }: { card: Counterparty; currency: string }) {
  const t = useTranslations('Counterparties');
  const locale = useLocale();
  const rows = [
    [t('type'), t(card.type)],
    [t('taxNumber'), card.taxNumber],
    [t('email'), card.email],
    [t('phone'), card.phone],
    [t('iban'), card.iban],
    [t('term'), t('days', { days: card.paymentTermDays })],
    [
      t('riskLimit'),
      card.riskLimit === null ? t('noLimit') : formatMoney(card.riskLimit, currency, locale),
    ],
    [t('balance'), formatMoney(card.balance, currency, locale)],
    [t('tags'), card.tags.join(', ')],
  ];
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="break-words tabular-nums">{value || t('none')}</dd>
        </div>
      ))}
    </dl>
  );
}
