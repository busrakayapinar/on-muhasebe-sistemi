import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { uuidSchema } from '@on-muhasebe/shared';
import { Queue } from 'bullmq';
import { z } from 'zod';
import type { Env } from '../../../config/env';

export const REPORT_QUEUE = 'report-export';
export const REPORT_ATTEMPTS = 3;
const ENQUEUE_TIMEOUT_MS = 3000;

/** İş yalnızca kimlikleri taşır; süzgeçler ve şirket bilgisi RLS kapsamında yeniden okunur. */
export const reportJobSchema = z.object({
  tenantId: uuidSchema,
  companyId: uuidSchema,
  userId: uuidSchema,
  snapshotId: uuidSchema,
});
export type ReportJob = z.infer<typeof reportJobSchema>;

@Injectable()
export class ReportExportQueue implements OnApplicationShutdown {
  private readonly logger = new Logger(ReportExportQueue.name);
  private queue: Queue | undefined;

  constructor(private readonly config: ConfigService<Env, true>) {}

  /** İş kuyruğa giremezse `false`. Aynı kayıt ikinci kez eklenmez. */
  async add(job: ReportJob): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Kuyruk yanıt vermedi')), ENQUEUE_TIMEOUT_MS);
      });
      const added = this.connect().add('generate', job, {
        jobId: job.snapshotId,
        attempts: REPORT_ATTEMPTS,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: true,
        removeOnFail: { age: 24 * 60 * 60 },
      });
      await Promise.race([added, timeout]);
      return true;
    } catch (err) {
      this.logger.error({ err }, 'Rapor işi kuyruğa eklenemedi');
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
      this.queue = new Queue(REPORT_QUEUE, {
        connection: { url: this.config.get('REDIS_URL', { infer: true }), connectTimeout: 2000 },
      });
      this.queue.on('error', (err) => this.logger.error({ err }, 'Kuyruk bağlantı hatası'));
    }
    return this.queue;
  }
}
