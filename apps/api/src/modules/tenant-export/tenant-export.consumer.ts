import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker } from 'bullmq';
import type { Env } from '../../config/env';
import { EXPORT_ATTEMPTS, TENANT_EXPORT_QUEUE } from './tenant-export.queue';
import { TenantExportService } from './tenant-export.service';

@Injectable()
export class TenantExportConsumer implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(TenantExportConsumer.name);
  private worker: Worker | undefined;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly exports: TenantExportService,
  ) {}

  onApplicationBootstrap(): void {
    this.worker = new Worker(
      TENANT_EXPORT_QUEUE,
      (job) =>
        job.name === 'purge'
          ? this.exports.purge(job.data)
          : this.exports.generate(job.data, job.attemptsMade + 1 >= EXPORT_ATTEMPTS),
      { connection: { url: this.config.get('REDIS_URL', { infer: true }) }, concurrency: 1 },
    );
    this.worker.on('error', (err) => this.logger.error({ err }, 'Veri paketi kuyruğu hatası'));
    this.worker.on('failed', (_job, err) => this.logger.error({ err }, 'Veri paketi üretilemedi'));
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close();
  }
}
