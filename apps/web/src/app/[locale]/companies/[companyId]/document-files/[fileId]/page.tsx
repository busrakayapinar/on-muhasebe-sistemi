'use client';

import {
  type Company,
  type DocumentFile,
  documentFileSchema,
  hasPermission,
} from '@on-muhasebe/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { ConfirmButton } from '@/components/confirm-button';
import { ErrorAlert } from '@/components/error-alert';
import { PageHeader } from '@/components/page-header';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/form-controls';
import { Link } from '@/i18n/navigation';
import { ApiRequestError, read, write } from '@/lib/api';
import { DocumentDialog } from '../../documents/document-dialog';
import { FileStatusBadge } from '../file-status';
import { Preview } from './preview';
import { ReviewForm } from './review-form';

export default function DocumentFilePage() {
  const { fileId } = useParams<{ fileId: string }>();
  return (
    <CompanyScreen>
      {(company) => <Review key={fileId} company={company} fileId={fileId} />}
    </CompanyScreen>
  );
}

function Review({ company, fileId }: { company: Company; fileId: string }) {
  const t = useTranslations('DocumentFiles');
  const file = useQuery({
    queryKey: ['document-files', company.id, fileId],
    queryFn: () => read(`/companies/${company.id}/document-files/${fileId}`, documentFileSchema),
    refetchInterval: ({ state }) => (state.data?.status === 'QUEUED' ? 2000 : false),
    // Kullanıcı yazarken pencere değişti diye alanlar yenilenmesin.
    refetchOnWindowFocus: false,
  });
  if (file.error instanceof ApiRequestError && file.error.code === 'NOT_FOUND') {
    return <ErrorAlert error={file.error} />;
  }
  if (file.isError && !file.data) return <LoadError onRetry={() => void file.refetch()} />;
  if (!file.data) return <Loading />;
  const data = file.data;
  return (
    <section className="space-y-5">
      <Button asChild size="sm" variant="ghost" className="-ml-3">
        <Link href={`/companies/${company.id}/document-files`}>
          <ArrowLeft aria-hidden />
          {t('back')}
        </Link>
      </Button>
      <PageHeader
        title={data.fileName}
        actions={
          <span className="flex min-h-11 items-center">
            <FileStatusBadge status={data.status} />
          </span>
        }
      />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <div className="min-w-0 xl:sticky xl:top-4">
          <Preview companyId={company.id} file={data} />
        </div>
        <div className="min-w-0 space-y-5">
          {data.status === 'QUEUED' ? (
            <div className="space-y-4">
              <Alert tone="info">{t('reading')}</Alert>
              <Loading />
            </div>
          ) : (
            <>
              <Outcome company={company} file={data} />
              <ReviewForm key={data.status} company={company} file={data} />
              <FileActions company={company} file={data} />
            </>
          )}
        </div>
      </div>
    </section>
  );
}

/** Belgenin sonucu veya elle inceleme gerekçesi. */
function Outcome({ company, file }: { company: Company; file: DocumentFile }) {
  const t = useTranslations('DocumentFiles');
  const [open, setOpen] = useState(false);
  if (file.status === 'APPROVED' && file.documentId) {
    return (
      <div className="space-y-3">
        <Alert tone="success">{t('approved')}</Alert>
        <Button variant="outline" onClick={() => setOpen(true)}>
          {t('openDocument')}
        </Button>
        {open && (
          <DocumentDialog company={company} id={file.documentId} onClose={() => setOpen(false)} />
        )}
      </div>
    );
  }
  if (file.status === 'DISCARDED') return <Alert tone="info">{t('discarded')}</Alert>;
  if (file.status === 'MANUAL') return <Alert tone="warning">{t('manual')}</Alert>;
  return null;
}

function FileActions({ company, file }: { company: Company; file: DocumentFile }) {
  const t = useTranslations('DocumentFiles');
  const client = useQueryClient();
  const action = useMutation({
    mutationFn: (name: 'retry' | 'discard') =>
      write('POST', `/companies/${company.id}/document-files/${file.id}/${name}`),
    onSuccess: () => client.invalidateQueries({ queryKey: ['document-files', company.id] }),
  });
  const closed = file.status === 'APPROVED' || file.status === 'DISCARDED';
  if (closed || !hasPermission(company.role, 'ocr.review')) return null;
  return (
    <div className="space-y-3 border-t pt-4">
      <div className="flex flex-wrap items-start gap-2">
        {file.status === 'MANUAL' && (
          <Button
            size="sm"
            variant="outline"
            disabled={action.isPending}
            onClick={() => action.mutate('retry')}
          >
            {t('retry')}
          </Button>
        )}
        <ConfirmButton
          label={t('discard')}
          question={t('discardConfirm')}
          disabled={action.isPending}
          onConfirm={() => action.mutate('discard')}
        />
      </div>
      <ErrorAlert error={action.error} />
    </div>
  );
}
