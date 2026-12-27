import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PlatformOverview } from '@on-muhasebe/shared';
import { Queue } from 'bullmq';
import type { Env } from '../../config/env';
import { OCR_READ_QUEUE, OCR_RESULT_QUEUE } from '../document';
import { REPORT_QUEUE } from '../reporting';
import { TENANT_EXPORT_QUEUE } from '../tenant-export';

const NAMES = [OCR_READ_QUEUE, OCR_RESULT_QUEUE, REPORT_QUEUE, TENANT_EXPORT_QUEUE];
const TIMEOUT_MS = 2000;

/** Yalnızca iş sayılarını okur; işlerin içeriği panele hiç gelmez. */
@Injectable()
export class QueueHealthService implements OnApplicationShutdown {
  private readonly logger = new Logger(QueueHealthService.name);
  private queues: Queue[] | undefined;

  constructor(private readonly config: ConfigService<Env, true>) {}

  read(): Promise<PlatformOverview['queues']> {
    return Promise.all(this.connect().map((queue) => this.counts(queue)));
  }

  private async counts(queue: Queue): Promise<PlatformOverview['queues'][number]> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Kuyruk yanıt vermedi')), TIMEOUT_MS);
      });
      const {
        waiting = 0,
        active = 0,
        failed = 0,
      } = await Promise.race([queue.getJobCounts('waiting', 'active', 'failed'), timeout]);
      return { name: queue.name, counts: { waiting, active, failed } };
    } catch (err) {
      this.logger.error({ err }, 'Kuyruk durumu okunamadı');
      return { name: queue.name, counts: null };
    } finally {
      clearTimeout(timer);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all((this.queues ?? []).map((queue) => queue.close()));
  }

  private connect(): Queue[] {
    this.queues ??= NAMES.map((name) => {
      const queue = new Queue(name, {
        connection: { url: this.config.get('REDIS_URL', { infer: true }), connectTimeout: 2000 },
      });
      queue.on('error', (err) => this.logger.error({ err }, 'Kuyruk bağlantı hatası'));
      return queue;
    });
    return this.queues;
  }
}
