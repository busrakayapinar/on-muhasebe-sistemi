'use client';

import {
  accountListSchema,
  type Company,
  type Counterparty,
  counterpartyListSchema,
  type CounterpartyList,
  hasPermission,
  taxRateListSchema,
  treasuryAccountListSchema,
} from '@on-muhasebe/shared';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale } from 'next-intl';
import { useCallback } from 'react';
import type { FormField } from '@/components/schema-form';
import { read, write } from './api';
import { decimalInput, parseDecimal } from './format';

export function useAccounts(companyId: string) {
  return useQuery({
    queryKey: ['accounts', companyId],
    queryFn: async () => (await read(`/companies/${companyId}/accounts`, accountListSchema)).data,
  });
}

export function useTreasuryAccounts(companyId: string) {
  return useQuery({
    queryKey: ['treasury', companyId],
    queryFn: async () =>
      (await read(`/companies/${companyId}/treasury-accounts`, treasuryAccountListSchema)).data,
  });
}

/** Seçim kutuları için etkin kartların tamamı; hiçbiri sessizce dışarıda kalmaz. */
export function useCounterpartyOptions(companyId: string) {
  return useQuery({
    queryKey: ['counterparties', companyId, 'options'],
    queryFn: async () => {
      const cards: Counterparty[] = [];
      let result: CounterpartyList;
      let page = 1;
      do {
        result = await write(
          'POST',
          `/companies/${companyId}/counterparties/search`,
          { page, pageSize: 100 },
          counterpartyListSchema,
        );
        cards.push(...result.data);
        page += 1;
      } while (page <= result.page.totalPages);
      return cards;
    },
  });
}

/** Belge tarihinde geçerli KDV oranları. */
export function useTaxRatesOn(companyId: string, date: string) {
  return useQuery({
    queryKey: ['tax-rates', companyId, date],
    queryFn: async () =>
      (await read(`/companies/${companyId}/tax-rates?date=${date}`, taxRateListSchema)).data,
    enabled: date !== '',
    placeholderData: keepPreviousData,
  });
}

const LEDGER_KEYS = [
  'journal',
  'treasury',
  'cheques',
  'counterparties',
  'accounts',
  'documents',
  'statement',
  'due',
  'dashboard',
  'bank-lines',
  'bank-statements',
  'bank-rules',
];

/** Fiş, kasa, çek ve cari bakiyesi aynı deftere dayanır; biri değişince hepsi yenilenir. */
export function useLedgerRefresh(companyId: string) {
  const client = useQueryClient();
  return useCallback(
    () =>
      Promise.all(
        LEDGER_KEYS.map((key) => client.invalidateQueries({ queryKey: [key, companyId] })),
      ),
    [client, companyId],
  );
}

export function useAmountCodec() {
  const locale = useLocale();
  return {
    format: (value: unknown) => (typeof value === 'string' ? decimalInput(value, locale) : ''),
    parse: (text: string) => (text.trim() === '' ? null : parseDecimal(text, locale)),
  };
}

/** Yalnızca kapalı döneme kayıt yapabilen kullanıcıya gösterilir. */
export function overrideField(company: Company): FormField<{ overrideReason: string | null }>[] {
  return hasPermission(company.role, 'period.override') &&
    hasPermission(company.role, 'journal.post')
    ? [{ name: 'overrideReason', hint: 'overrideReasonHint', optional: true }]
    : [];
}
