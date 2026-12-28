'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { type ReactNode, useId } from 'react';
import {
  type DefaultValues,
  type FieldValues,
  type Path,
  type Resolver,
  useForm,
} from 'react-hook-form';
import type { ZodType } from 'zod';
import { ApiRequestError } from '@/lib/api';
import type tr from '../../messages/tr.json';
import { ErrorAlert } from './error-alert';
import { Button } from './ui/button';
import { Input, Select } from './ui/form-controls';

type Label = keyof (typeof tr)['Fields'];
type ErrorKey = keyof (typeof tr)['FieldErrors'];

export interface FormField<T extends FieldValues> {
  name: Path<T>;
  label?: Label;
  hint?: Label;
  type?: 'text' | 'email' | 'password' | 'date';
  /** Onay kutusu: işaretlenince alan bu değeri alır. */
  checkbox?: { value: string; label: ReactNode };
  autoComplete?: string;
  inputMode?: 'numeric' | 'decimal' | 'text';
  /** Boş bırakılan alan `null` gönderilir. */
  optional?: boolean;
  options?: readonly { value: string; label: string }[];
  /** Metin olmayan veya ekranda farklı yazılan değerler (sayı, etiket listesi, ondalık). */
  codec?: { format: (value: unknown) => string; parse: (text: string) => unknown };
}

interface Props<T extends FieldValues> {
  schema: ZodType<T, unknown>;
  fields: readonly FormField<T>[];
  submitLabel: string;
  onSubmit: (values: T) => Promise<unknown>;
  defaultValues?: DefaultValues<T>;
  /** Başarıdan sonra alanları boşaltır (art arda davet gibi). */
  resetOnSuccess?: boolean;
  children?: ReactNode;
}

/** Kutudaki metni şemanın beklediği değere çevirir. */
function decode<T extends FieldValues>(fields: readonly FormField<T>[], values: T): T {
  const result: Record<string, unknown> = { ...values };
  for (const { name, codec } of fields) {
    if (codec) result[name] = codec.parse(String(result[name] ?? ''));
  }
  return result as T;
}

function encode<T extends FieldValues>(
  fields: readonly FormField<T>[],
  values: DefaultValues<T>,
): DefaultValues<T> {
  const result: Record<string, unknown> = { ...values };
  for (const { name, codec } of fields) {
    if (codec) result[name] = codec.format(result[name]);
  }
  return result as DefaultValues<T>;
}

/** Sunucuyla aynı Zod şemasını kullanan form; sunucu yine de kendi doğrulamasını yapar. */
export function SchemaForm<T extends FieldValues>(props: Props<T>) {
  const t = useTranslations('Fields');
  const errorText = useTranslations('FieldErrors');
  const id = useId();
  const validate = zodResolver(props.schema as never) as unknown as Resolver<T>;
  const form = useForm<T>({
    resolver: (values, context, options) =>
      validate(decode(props.fields, values), context, options),
    ...(props.defaultValues ? { defaultValues: encode(props.fields, props.defaultValues) } : {}),
  });
  const mutation = useMutation({
    mutationFn: props.onSubmit,
    onSuccess: () => {
      if (props.resetOnSuccess) form.reset();
    },
    onError: (error) => {
      if (!(error instanceof ApiRequestError)) return;
      for (const field of props.fields) {
        if (error.fields.includes(field.name)) form.setError(field.name, { type: 'server' });
      }
    },
  });
  // Aynı adlı alan başka formda farklı anlam taşıyabilir (MFA kodu, vergi kodu): önce etiket.
  const messageFor = ({ label, name }: FormField<T>) => {
    const key = [label, name].find((item) => item && errorText.has(item as ErrorKey));
    return errorText((key ?? 'other') as ErrorKey);
  };

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={form.handleSubmit((values) => mutation.mutate(values as unknown as T))}
    >
      {props.fields.map((field) => {
        const fieldId = `${id}-${field.name}`;
        const invalid = Boolean(form.getFieldState(field.name, form.formState).error);
        const described = invalid || field.hint ? `${fieldId}-note` : undefined;
        const shared = {
          id: fieldId,
          'aria-invalid': invalid,
          'aria-describedby': described,
          ...form.register(field.name, {
            ...(field.optional
              ? { setValueAs: (value: unknown) => (value === '' ? null : value) }
              : {}),
          }),
        };
        return (
          <div key={field.name} className="space-y-1.5">
            {field.checkbox ? (
              <label htmlFor={fieldId} className="flex items-start gap-3 text-sm">
                <input
                  {...shared}
                  type="checkbox"
                  value={field.checkbox.value}
                  className="mt-0.5 size-5 shrink-0 accent-primary"
                />
                <span>{field.checkbox.label}</span>
              </label>
            ) : (
              <label htmlFor={fieldId} className="block text-sm font-medium">
                {t(field.label ?? (field.name as Label))}
              </label>
            )}
            {field.checkbox ? null : field.options ? (
              <Select {...shared}>
                {field.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                {...shared}
                type={field.type ?? 'text'}
                autoComplete={field.autoComplete ?? 'off'}
                inputMode={field.inputMode}
              />
            )}
            {invalid ? (
              <p id={described} className="text-sm text-destructive">
                {messageFor(field)}
              </p>
            ) : field.hint ? (
              <p id={described} className="text-sm text-muted-foreground">
                {t(field.hint)}
              </p>
            ) : null}
          </div>
        );
      })}
      {props.children}
      <ErrorAlert error={mutation.error} />
      <Button type="submit" disabled={mutation.isPending} className="w-full sm:w-auto">
        {props.submitLabel}
      </Button>
    </form>
  );
}
