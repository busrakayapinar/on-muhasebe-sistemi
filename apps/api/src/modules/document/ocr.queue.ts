import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { uuidSchema } from '@on-muhasebe/shared';
import { Queue } from 'bullmq';
import { z } from 'zod';
import type { Env } from '../../config/env';

/** Python worker aynı adları kullanır (`services/ocr-worker/app/worker.py`). */
export const OCR_READ_QUEUE = 'ocr-read';
export const OCR_RESULT_QUEUE = 'ocr-result';
/** Kuyruk yanıt vermezse yükleme beklemez; belge elle incelemeye düşer. */
const ENQUEUE_TIMEOUT_MS = 3000;

/** Her iş tenant ve şirket kapsamını taşır; sonucu yazan taraf RLS bağlamını bundan kurar. */
export const ocrJobScopeSchema = z.object({
  tenantId: uuidSchema,
  companyId: uuidSchema,
  /** İşi kuyruğa koyan kullanıcı. */
  userId: uuidSchema,
  extractionId: uuidSchema,
  attempt: z.number().int().positive(),
});
export type OcrJobScope = z.infer<typeof ocrJobScopeSchema>;
export interface OcrReadJob extends OcrJobScope {
  s3Key: string;
  mimeType: string;
}

@Injectable()
export class OcrQueue implements OnApplicationShutdown {
  private readonly logger = new Logger(OcrQueue.name);
  private queue: Queue | undefined;

  constructor(private readonly config: ConfigService<Env, true>) {}

  /** İş kuyruğa giremezse `false`; belge kaybolmaz, çağıran onu elle incelemeye ayırır. */
  async add(job: OcrReadJob): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Kuyruk yanıt vermedi')), ENQUEUE_TIMEOUT_MS);
      });
      const added = this.connect().add('read', job, {
        jobId: `${job.extractionId}-${job.attempt}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        // Sonuç veritabanındadır; belge kimlikleri Redis'te birikmesin.
        removeOnComplete: true,
        removeOnFail: { age: 24 * 60 * 60 },
      });
      await Promise.race([added, timeout]);
      return true;
    } catch (err) {
      this.logger.error({ err }, 'OCR işi kuyruğa eklenemedi');
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.queue?.close();
  }

  private connect(): Queue {
    if (!this.queue) {
      this.queue = new Queue(OCR_READ_QUEUE, {
        connection: { url: this.config.get('REDIS_URL', { infer: true }), connectTimeout: 2000 },
      });
      this.queue.on('error', (err) => this.logger.error({ err }, 'Kuyruk bağlantı hatası'));
    }
    return this.queue;
  }
}
