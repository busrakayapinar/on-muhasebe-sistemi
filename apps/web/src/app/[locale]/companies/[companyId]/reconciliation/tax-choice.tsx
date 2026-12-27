'use client';

import {
  type Account,
  type Company,
  type DocumentDirection,
  isDocumentAccount,
} from '@on-muhasebe/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useId } from 'react';
import { Field, Input, Select } from '@/components/ui/form-controls';
import { formatPercent } from '@/lib/format';
import { useAccounts, useTaxRatesOn } from '@/lib/ledger';

export interface Category {
  accountId: string;
  taxCode: string | null;
  vatExemptionReason: string | null;
}
export const EMPTY_CATEGORY: Category = { accountId: '', taxCode: '', vatExemptionReason: null };

/** Boş vergi kodu "seçilmedi", `null` "KDV yok" demektir; kullanıcı ikisinden birini seçmelidir. */
export const isComplete = ({ accountId, taxCode, vatExemptionReason }: Category) =>
  accountId !== '' &&
  taxCode !== '' &&
  (taxCode !== null || (vatExemptionReason ?? '').trim().length >= 2);

const NO_VAT = '-';

/** Fişin yazılacağı hesap ve KDV'si; kural ve yeni fiş aynı alanları kullanır. */
export function CategoryFields(props: {
  company: Company;
  direction: DocumentDirection;
  date: string;
  value: Category;
  onChange: (value: Category) => void;
}) {
  const { value, onChange } = props;
  const t = useTranslations('Reconciliation');
  const documents = useTranslations('Documents');
  const locale = useLocale();
  const id = useId();
  const accounts = useAccounts(props.company.id);
  const rates = useTaxRatesOn(props.company.id, props.date);
  // Alt hesabı olan ve kapalı hesaplara kayıt yapılmaz.
  const parents = new Set(accounts.data?.map(({ parentId }) => parentId));
  const usable = (account: Account) =>
    account.isActive && !parents.has(account.id) && isDocumentAccount(props.direction, account);
  return (
    <>
      <Field id={`${id}-account`} label={documents('category')}>
        <Select
          id={`${id}-account`}
          value={value.accountId}
          onChange={(event) => onChange({ ...value, accountId: event.target.value })}
        >
          <option value="">{documents('chooseCategory')}</option>
          {accounts.data?.filter(usable).map(({ id: accountId, code, name }) => (
            <option key={accountId} value={accountId}>
              {code} {name}
            </option>
          ))}
        </Select>
      </Field>
      <Field id={`${id}-tax`} label={documents('vat')} hint={t('vatIncluded')}>
        <Select
          id={`${id}-tax`}
          aria-describedby={`${id}-tax-note`}
          value={value.taxCode ?? NO_VAT}
          onChange={({ target }) =>
            onChange(
              target.value === NO_VAT
                ? { ...value, taxCode: null, vatExemptionReason: '' }
                : { ...value, taxCode: target.value, vatExemptionReason: null },
            )
          }
        >
          <option value="">{t('chooseVat')}</option>
          {rates.data?.map(({ code, name, rate }) => (
            <option key={code} value={code}>
              {name} ({formatPercent(rate, locale)})
            </option>
          ))}
          <option value={NO_VAT}>{documents('noVat')}</option>
        </Select>
      </Field>
      {value.taxCode === null && (
        <Field
          id={`${id}-reason`}
          label={documents('exemptionReason')}
          hint={documents('exemptionHint')}
        >
          <Input
            id={`${id}-reason`}
            aria-describedby={`${id}-reason-note`}
            maxLength={300}
            value={value.vatExemptionReason ?? ''}
            onChange={(event) => onChange({ ...value, vatExemptionReason: event.target.value })}
          />
        </Field>
      )}
    </>
  );
}
