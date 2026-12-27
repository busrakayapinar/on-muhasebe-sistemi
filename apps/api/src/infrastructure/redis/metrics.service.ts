import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from './redis.service';

const METRICS = ['requests', 'serverErrors', 'rejectedWebhooks'] as const;
export type Metric = (typeof METRICS)[number];
const HOUR_MS = 60 * 60 * 1000;
const HOURS = 24;

const key = (metric: Metric, hoursAgo = 0) =>
  `platform:metrics:${metric}:${Math.floor(Date.now() / HOUR_MS) - hoursAgo}`;

/** Panelin hata oranı için saatlik sayaçlar. Kişi, tenant veya adres taşımaz. */
@Injectable()
export class MetricsService {
  private readonly logger = new Logger(MetricsService.name);

  constructor(private readonly redis: RedisService) {}

  /** Beklenmez ve hata vermez: sayaç, isteğin sonucunu etkilemez. */
  count(metric: Metric): void {
    Promise.resolve()
      .then(() => this.redis.increment(key(metric), (HOURS + 1) * 60 * 60))
      .catch((err: unknown) => this.logger.warn({ err }, 'Ölçüm yazılamadı'));
  }

  /** Son 24 saatin toplamı; Redis'e ulaşılamazsa `null`. */
  async lastDay(): Promise<Record<Metric, number> | null> {
    try {
      const totals = await Promise.all(
        METRICS.map((metric) =>
          this.redis.sum(Array.from({ length: HOURS }, (_, hour) => key(metric, hour))),
        ),
      );
      return Object.fromEntries(METRICS.map((metric, i) => [metric, totals[i]])) as Record<
        Metric,
        number
      >;
    } catch (err) {
      this.logger.error({ err }, 'Ölçümler okunamadı');
      return null;
    }
  }
}
