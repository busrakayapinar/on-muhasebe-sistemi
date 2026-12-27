'use client';

import { contentUrlSchema, type DocumentFile, SIGNED_URL_SECONDS } from '@on-muhasebe/shared';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useRef, useState } from 'react';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { read } from '@/lib/api';

const ZOOMS = [1, 1.5, 2, 3];
/** Çizim çözünürlüğü; büyütünce yazı bulanıklaşmasın. */
const PAGE_WIDTH = 1200;
const MAX_CANVAS = 4096;

/** Özgün belge. PDF tarayıcı eklentisiyle açılmaz, betik çalıştırmadan tuvale çizilir. */
export function Preview({ companyId, file }: { companyId: string; file: DocumentFile }) {
  const t = useTranslations('DocumentFiles');
  const [zoom, setZoom] = useState(0);
  const [rotation, setRotation] = useState(0);
  const content = useQuery({
    queryKey: ['document-files', companyId, file.id, 'content-url'],
    queryFn: () =>
      read(`/companies/${companyId}/document-files/${file.id}/content-url`, contentUrlSchema),
    // Süresi dolan adres kullanılmaz; dolmadan yenilenir.
    refetchInterval: (SIGNED_URL_SECONDS - 30) * 1000,
    staleTime: (SIGNED_URL_SECONDS - 60) * 1000,
    gcTime: 0,
  });
  const url = content.data?.url;
  const scale = ZOOMS[zoom] ?? 1;
  return (
    <section aria-label={t('preview')} className="panel flex min-w-0 flex-col overflow-hidden">
      <div className="flex flex-wrap items-center gap-1 border-b p-2">
        <Button
          size="icon"
          variant="ghost"
          aria-label={t('zoomOut')}
          title={t('zoomOut')}
          disabled={zoom === 0}
          onClick={() => setZoom(zoom - 1)}
        >
          <ZoomOut aria-hidden />
        </Button>
        <span aria-live="polite" className="w-12 text-center text-sm tabular-nums">
          {t('zoom', { percent: scale * 100 })}
        </span>
        <Button
          size="icon"
          variant="ghost"
          aria-label={t('zoomIn')}
          title={t('zoomIn')}
          disabled={zoom === ZOOMS.length - 1}
          onClick={() => setZoom(zoom + 1)}
        >
          <ZoomIn aria-hidden />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label={t('rotate')}
          title={t('rotate')}
          onClick={() => setRotation((rotation + 90) % 360)}
        >
          <RotateCw aria-hidden />
        </Button>
        {url && (
          <Button asChild size="sm" variant="ghost" className="ml-auto">
            <a href={url} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden />
              {t('openOriginal')}
            </a>
          </Button>
        )}
      </div>
      <div
        // Klavyeyle kaydırılabilsin.
        tabIndex={0}
        role="group"
        aria-label={file.fileName}
        className="h-[60vh] overflow-auto bg-muted p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset lg:h-[calc(100vh-13rem)]"
      >
        {content.isError ? (
          <LoadError onRetry={() => void content.refetch()} />
        ) : !url ? (
          <Loading />
        ) : (
          <div className="mx-auto space-y-3" style={{ width: `${scale * 100}%` }}>
            {file.mimeType === 'application/pdf' ? (
              <PdfPages url={url} zoom={scale} rotation={rotation} />
            ) : (
              <Picture url={url} rotation={rotation} />
            )}
          </div>
        )}
      </div>
    </section>
  );
}

const canvasClass = 'block w-full rounded-sm bg-white shadow-sm';

function Picture({ url, rotation }: { url: string; rotation: number }) {
  const t = useTranslations('DocumentFiles');
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    // Adres yenilenince eski resim ekranda kalır; yeniden indirilmez.
    if (image) return;
    const next = new Image();
    next.onload = () => {
      setFailed(false);
      setImage(next);
    };
    next.onerror = () => setFailed(true);
    next.src = url;
    return () => {
      next.onload = next.onerror = null;
    };
  }, [url, image]);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context || !image) return;
    const fit = Math.min(1, MAX_CANVAS / Math.max(image.naturalWidth, image.naturalHeight));
    const [width, height] = [image.naturalWidth * fit, image.naturalHeight * fit];
    const sideways = rotation % 180 !== 0;
    context.canvas.width = sideways ? height : width;
    context.canvas.height = sideways ? width : height;
    context.translate(context.canvas.width / 2, context.canvas.height / 2);
    context.rotate((rotation * Math.PI) / 180);
    context.drawImage(image, -width / 2, -height / 2, width, height);
  }, [image, rotation]);
  if (failed) return <p role="alert">{t('previewError')}</p>;
  return (
    <>
      {!image && <Loading />}
      <canvas
        ref={canvas}
        role="img"
        aria-label={t('page', { number: 1 })}
        className={canvasClass}
      />
    </>
  );
}

function PdfPages({ url, zoom, rotation }: { url: string; zoom: number; rotation: number }) {
  const t = useTranslations('DocumentFiles');
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (pdf) return;
    let active = true;
    void (async () => {
      try {
        const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist');
        GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url,
        ).toString();
        // Bütün dosya baştan alınır; adresin süresi sayfalar arasında dolmaz.
        const loaded = await getDocument({
          url,
          disableAutoFetch: false,
          disableStream: true,
          disableRange: true,
        }).promise;
        if (active) {
          setFailed(false);
          setPdf(loaded);
        }
      } catch {
        if (active) setFailed(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [url, pdf]);
  if (failed) return <p role="alert">{t('previewError')}</p>;
  if (!pdf) return <Loading />;
  return Array.from({ length: pdf.numPages }, (_, index) => (
    <PdfPage key={index} pdf={pdf} number={index + 1} zoom={zoom} rotation={rotation} />
  ));
}

function PdfPage(props: { pdf: PDFDocumentProxy; number: number; zoom: number; rotation: number }) {
  const { pdf, number, zoom, rotation } = props;
  const t = useTranslations('DocumentFiles');
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let active = true;
    let cancel = () => {};
    void (async () => {
      const page = await pdf.getPage(number);
      const target = canvas.current;
      if (!active || !target) return;
      const turn = (page.rotate + rotation) % 360;
      const base = page.getViewport({ scale: 1, rotation: turn });
      const width = Math.min(PAGE_WIDTH * zoom, MAX_CANVAS);
      const viewport = page.getViewport({ scale: width / base.width, rotation: turn });
      target.width = viewport.width;
      target.height = viewport.height;
      const task = page.render({ canvas: target, viewport });
      cancel = () => task.cancel();
      await task.promise;
    })().catch(() => {
      // Yeni yakınlaştırma eski çizimi iptal eder; bu bir hata değildir.
    });
    return () => {
      active = false;
      cancel();
    };
  }, [pdf, number, zoom, rotation]);
  return (
    <canvas ref={canvas} role="img" aria-label={t('page', { number })} className={canvasClass} />
  );
}
