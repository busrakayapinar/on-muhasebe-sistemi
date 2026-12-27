import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TENANT_EXPORT_DAYS, uuidSchema } from '@on-muhasebe/shared';
import { Queue } from 'bullmq';
import { z } from 'zod';
import type { Env } from '../../config/env';

export const TENANT_EXPORT_QUEUE = 'tenant-export';
export const EXPORT_ATTEMPTS = 2;
const ENQUEUE_TIMEOUT_MS = 3000;

export const exportJobSchema = z.object({
  tenantId: uuidSchema,
  userId: uuidSchema,
  exportId: uuidSchema,
});
export type ExportJob = z.infer<typeof exportJobSchema>;

@Injectable()
export class TenantExportQueue implements OnApplicationShutdown {
  private readonly logger = new Logger(TenantExportQueue.name);
  private queue: Queue | undefined;

  constructor(private readonly config: ConfigService<Env, true>) {}

  /** İş kuyruğa giremezse `false`. */
  generate(job: ExportJob): Promise<boolean> {
    return this.add('generate', job, {
      jobId: job.exportId,
      attempts: EXPORT_ATTEMPTS,
      backoff: { type: 'exponential', delay: 5000 },
    });
  }

  /** Paket bütün müşteri verisini taşır; süresi dolunca depodan silinir. */
  purge(job: ExportJob): Promise<boolean> {
    return this.add('purge', job, {
      jobId: `purge-${job.exportId}`,
      delay: TENANT_EXPORT_DAYS * 24 * 60 * 60 * 1000,
      attempts: 5,
      backoff: { type: 'exponential', delay: 60_000 },
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.queue?.close();
  }

  private async add(name: string, job: ExportJob, options: object): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Kuyruk yanıt vermedi')), ENQUEUE_TIMEOUT_MS);
      });
      const added = this.connect().add(name, job, {
        removeOnComplete: true,
        removeOnFail: { age: 24 * 60 * 60 },
        ...options,
      });
      await Promise.race([added, timeout]);
      return true;
    } catch (err) {
      this.logger.error({ err }, 'Veri paketi işi kuyruğa eklenemedi');
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  private connect(): Queue {
    if (!this.queue) {
      this.queue = new Queue(TENANT_EXPORT_QUEUE, {
        connection: { url: this.config.get('REDIS_URL', { infer: true }), connectTimeout: 2000 },
      });
      this.queue.on('error', (err) => this.logger.error({ err }, 'Kuyruk bağlantı hatası'));
    }
    return this.queue;
  }
}
