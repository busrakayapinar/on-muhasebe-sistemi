import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker } from 'bullmq';
import type { Env } from '../../config/env';
import { OcrResultService } from './ocr-result.service';
import { OCR_RESULT_QUEUE } from './ocr.queue';

/** Worker'ın sonuç kuyruğunu dinler. Python tarafı veritabanına yazmaz (ADR-001). */
@Injectable()
export class OcrResultConsumer implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OcrResultConsumer.name);
  private worker: Worker | undefined;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly results: OcrResultService,
  ) {}

  onApplicationBootstrap(): void {
    this.worker = new Worker(OCR_RESULT_QUEUE, (job) => this.results.apply(job.data), {
      connection: { url: this.config.get('REDIS_URL', { infer: true }) },
      concurrency: 2,
      // Sonuç belge içeriği taşır; Redis'te bekletilmez.
      removeOnComplete: { count: 0 },
      removeOnFail: { age: 60 * 60 },
    });
    this.worker.on('error', (err) => this.logger.error({ err }, 'Sonuç kuyruğu hatası'));
    this.worker.on('failed', (_job, err) => this.logger.error({ err }, 'OCR sonucu kaydedilemedi'));
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close();
  }
}
