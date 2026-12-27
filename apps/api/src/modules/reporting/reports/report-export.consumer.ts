import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker } from 'bullmq';
import type { Env } from '../../../config/env';
import { REPORT_ATTEMPTS, REPORT_QUEUE } from './report-export.queue';
import { ReportExportService } from './report-export.service';

@Injectable()
export class ReportExportConsumer implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ReportExportConsumer.name);
  private worker: Worker | undefined;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly exports: ReportExportService,
  ) {}

  onApplicationBootstrap(): void {
    this.worker = new Worker(
      REPORT_QUEUE,
      (job) => this.exports.generate(job.data, job.attemptsMade + 1 >= REPORT_ATTEMPTS),
      // Dosya üretimi işlemciyi tutar; istekleri bekletmesin diye aynı anda tek rapor üretilir.
      { connection: { url: this.config.get('REDIS_URL', { infer: true }) }, concurrency: 1 },
    );
    this.worker.on('error', (err) => this.logger.error({ err }, 'Rapor kuyruğu hatası'));
    this.worker.on('failed', (_job, err) => this.logger.error({ err }, 'Rapor üretilemedi'));
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close();
  }
}
