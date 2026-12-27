'use client';

import {
  type Company,
  DOCUMENT_FILE_TYPES,
  MAX_DOCUMENT_BYTES,
  requestUploadSchema,
  uploadTicketSchema,
} from '@on-muhasebe/shared';
import { useQueryClient } from '@tanstack/react-query';
import { FileUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type DragEvent, useId, useRef, useState } from 'react';
import { ErrorAlert } from '@/components/error-alert';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/form-controls';
import { putFile, write } from '@/lib/api';
import { cn } from '@/lib/utils';

const MAX_FILES = 20;
type Problem = 'type' | 'size' | 'empty';
interface Failure {
  name: string;
  problem?: Problem;
  error?: unknown;
}

function check(file: File): Problem | null {
  if (file.size === 0) return 'empty';
  if (file.size > MAX_DOCUMENT_BYTES) return 'size';
  return (DOCUMENT_FILE_TYPES as readonly string[]).includes(file.type) ? null : 'type';
}

/** Dosyalar sırayla, doğrudan depoya yüklenir. Asıl denetimi sunucu içeriğe bakarak yapar. */
export function UploadPanel({ company }: { company: Company }) {
  const t = useTranslations('DocumentFiles');
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [failures, setFailures] = useState<Failure[]>([]);
  const [uploaded, setUploaded] = useState(0);
  const [tooMany, setTooMany] = useState(false);
  const [over, setOver] = useState(false);

  const send = async (file: File) => {
    const base = `/companies/${company.id}/document-files`;
    const body = requestUploadSchema.parse({
      fileName: file.name.slice(-200),
      mimeType: file.type,
      sizeBytes: file.size,
    });
    const ticket = await write('POST', base, body, uploadTicketSchema);
    await putFile(ticket.uploadUrl, file);
    await write('POST', `${base}/${ticket.id}/complete`);
  };
  const start = async (files: File[]) => {
    if (files.length === 0 || progress) return;
    setTooMany(files.length > MAX_FILES);
    setFailures([]);
    setUploaded(0);
    if (files.length > MAX_FILES) return;
    let succeeded = 0;
    for (const [index, file] of files.entries()) {
      setProgress({ done: index, total: files.length });
      const problem = check(file);
      try {
        if (problem) {
          setFailures((current) => [...current, { name: file.name, problem }]);
          continue;
        }
        await send(file);
        succeeded += 1;
        setUploaded(succeeded);
        void client.invalidateQueries({ queryKey: ['document-files', company.id] });
      } catch (error) {
        setFailures((current) => [...current, { name: file.name, error }]);
      }
    }
    setProgress(undefined);
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    void start([...event.dataTransfer.files]);
  };

  return (
    <div className="space-y-3">
      <div
        className={cn(
          'panel flex flex-col items-center gap-3 border-dashed px-6 py-8 text-center',
          over && 'border-primary bg-accent',
        )}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
      >
        <FileUp aria-hidden className="size-7 text-muted-foreground" />
        <p id={`${id}-hint`} className="max-w-prose text-sm text-pretty text-muted-foreground">
          {t('uploadHint', { count: MAX_FILES })}
        </p>
        <input
          ref={input}
          type="file"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-label={t('chooseFiles')}
          accept={DOCUMENT_FILE_TYPES.join(',')}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            // Aynı dosya yeniden seçilebilsin.
            event.target.value = '';
            void start(files);
          }}
        />
        <Button
          aria-describedby={`${id}-hint`}
          disabled={progress !== undefined}
          onClick={() => input.current?.click()}
        >
          {progress
            ? t('uploading', { current: progress.done + 1, total: progress.total })
            : t('chooseFiles')}
        </Button>
      </div>
      {tooMany && <Alert tone="error">{t('tooManyFiles', { count: MAX_FILES })}</Alert>}
      {uploaded > 0 && !progress && (
        <Alert tone="success">{t('uploaded', { count: uploaded })}</Alert>
      )}
      {failures.map(({ name, problem, error }, index) => (
        <div key={`${index}-${name}`} className="space-y-1">
          <p className="text-sm font-medium break-all">{name}</p>
          {problem ? (
            <Alert tone="error">{t(`problems.${problem}`)}</Alert>
          ) : (
            <ErrorAlert error={error} />
          )}
        </div>
      ))}
    </div>
  );
}
