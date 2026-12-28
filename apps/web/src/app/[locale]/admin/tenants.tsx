'use client';

import {
  platformTenantListSchema,
  TENANT_FEATURES,
  type TenantFeaturesInput,
  type TenantStatusInput,
} from '@on-muhasebe/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { ErrorAlert } from '@/components/error-alert';
import { Pagination } from '@/components/pagination';
import { LoadError, Loading } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cell, headCell, numberCell, numberHead, Table } from '@/components/ui/table';
import { read, write } from '@/lib/api';
import { formatBytes, formatMoment } from '@/lib/format';
import { PLATFORM_KEY, quiet } from './queries';

export function Tenants() {
  const t = useTranslations('Admin');
  const names = useTranslations('PlanNames');
  const status = useTranslations('SubscriptionStatus');
  const locale = useLocale();
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const tenants = useQuery({
    ...quiet,
    queryKey: [...PLATFORM_KEY, 'tenants', page],
    queryFn: () => read(`/platform/tenants?page=${page}`, platformTenantListSchema),
    placeholderData: keepPreviousData,
  });
  const change = useMutation({
    mutationFn: ({ id, ...body }: TenantStatusInput & { id: string }) =>
      write('PATCH', `/platform/tenants/${id}/status`, body),
    onSettled: () => client.invalidateQueries({ queryKey: PLATFORM_KEY }),
  });
  const toggle = useMutation({
    mutationFn: ({ id, ...body }: TenantFeaturesInput & { id: string }) =>
      write('PATCH', `/platform/tenants/${id}/features`, body),
    onSettled: () => client.invalidateQueries({ queryKey: PLATFORM_KEY }),
  });
  if (tenants.isError) return <LoadError onRetry={() => void tenants.refetch()} />;
  if (!tenants.data) return <Loading />;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t('privacyNote')}</p>
      <ErrorAlert error={change.error ?? toggle.error} />
      <Table label={t('tabs.tenants')}>
        <thead>
          <tr>
            <th className={headCell}>{t('tenant')}</th>
            <th className={headCell}>{t('plan')}</th>
            <th className={headCell}>{t('subscription')}</th>
            <th className={numberHead}>{t('ocr')}</th>
            <th className={numberHead}>{t('storage')}</th>
            <th className={headCell}>{t('features')}</th>
            <th className={headCell}>{t('status')}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {tenants.data.data.map((tenant) => (
            <tr key={tenant.id}>
              <td className={cell}>
                <p className="font-medium">{tenant.name}</p>
                <p className="text-xs text-muted-foreground">
                  {formatMoment(tenant.createdAt, locale)}
                </p>
              </td>
              <td className={cell}>{names(tenant.effectivePlanCode)}</td>
              <td className={cell}>
                <p>{status(tenant.subscriptionStatus)}</p>
                <p className="text-xs text-muted-foreground">
                  {formatMoment(tenant.periodEnd, locale)}
                </p>
              </td>
              <td className={numberCell}>
                {new Intl.NumberFormat(locale).format(tenant.ocrCount)}
              </td>
              <td className={numberCell}>{formatBytes(tenant.storageBytes, locale)}</td>
              <td className={cell}>
                <fieldset className="space-y-1" disabled={toggle.isPending}>
                  <legend className="sr-only">{t('featuresOf', { name: tenant.name })}</legend>
                  {TENANT_FEATURES.map((feature) => (
                    <label key={feature} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 accent-primary"
                        checked={!tenant.disabledFeatures.includes(feature)}
                        onChange={({ target }) =>
                          toggle.mutate({
                            id: tenant.id,
                            disabledFeatures: target.checked
                              ? tenant.disabledFeatures.filter((item) => item !== feature)
                              : [...tenant.disabledFeatures, feature],
                          })
                        }
                      />
                      {t(`featureNames.${feature}`)}
                    </label>
                  ))}
                </fieldset>
              </td>
              <td className={cell}>
                {tenant.status === 'ACTIVE' ? (
                  <ConfirmButton
                    label={t('suspend')}
                    question={t('suspendConfirm', { name: tenant.name })}
                    disabled={change.isPending}
                    onConfirm={() => change.mutate({ id: tenant.id, status: 'SUSPENDED' })}
                  />
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="expense">{t('suspended')}</Badge>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={change.isPending}
                      onClick={() => change.mutate({ id: tenant.id, status: 'ACTIVE' })}
                    >
                      {t('activate')}
                    </Button>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      <Pagination page={page} totalPages={tenants.data.page.totalPages} onChange={setPage} />
    </div>
  );
}
