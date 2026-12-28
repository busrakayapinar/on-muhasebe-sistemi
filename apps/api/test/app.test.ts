import { Controller, Get } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { apiErrorSchema, healthSchema } from '@on-muhasebe/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Public } from '../src/common/access/access.decorator';
import { configureApp } from '../src/configure-app';
import { DatabaseService } from '../src/infrastructure/database/database.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';
import { StorageService } from '../src/infrastructure/storage/storage.service';
import { OcrResultConsumer } from '../src/modules/document/ocr-result.consumer';
import { ReportExportConsumer } from '../src/modules/reporting/reports/report-export.consumer';
import { TenantExportConsumer } from '../src/modules/tenant-export/tenant-export.consumer';

@Controller('boom')
class BoomController {
  @Get()
  @Public()
  boom(): never {
    throw new Error('SELECT gizli_kolon FROM gizli_tablo');
  }

  @Get('undeclared')
  undeclared(): string {
    return 'açık kaldı';
  }
}

const ping = { database: vi.fn(), redis: vi.fn(), storage: vi.fn() };
let app: NestExpressApplication;

beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('LOG_LEVEL', 'silent');
  vi.stubEnv('DATABASE_URL', 'postgresql://u:p@localhost:5432/db');
  vi.stubEnv('REDIS_URL', 'redis://localhost:6379');
  vi.stubEnv('WEB_ORIGIN', 'http://localhost:3000');
  vi.stubEnv('APP_SECRET_KEY', 'x'.repeat(32));
  vi.stubEnv('S3_ENDPOINT', 'http://localhost:8333');
  vi.stubEnv('S3_BUCKET', 'belgeler');
  vi.stubEnv('S3_ACCESS_KEY_ID', 'a');
  vi.stubEnv('S3_SECRET_ACCESS_KEY', 'b');
  vi.stubEnv('SMTP_URL', 'smtp://localhost:1025');
  vi.stubEnv('MAIL_FROM', 'a@example.test');
  // Ayarlar modül yüklenirken doğrulanır; önce ortam hazır olmalı.
  const { AppModule } = await import('../src/app.module.js');
  const module = await Test.createTestingModule({
    imports: [AppModule],
    controllers: [BoomController],
  })
    .overrideProvider(DatabaseService)
    .useValue({ ping: ping.database })
    .overrideProvider(RedisService)
    .useValue({ ping: ping.redis })
    .overrideProvider(StorageService)
    .useValue({ ping: ping.storage })
    .overrideProvider(OcrResultConsumer)
    .useValue({})
    .overrideProvider(ReportExportConsumer)
    .useValue({})
    .overrideProvider(TenantExportConsumer)
    .useValue({})
    .compile();
  app = module.createNestApplication<NestExpressApplication>();
  configureApp(app, { docs: true });
  await app.init();
});

beforeEach(() => {
  ping.database.mockReset().mockResolvedValue(undefined);
  ping.redis.mockReset().mockResolvedValue(undefined);
  ping.storage.mockReset().mockResolvedValue(undefined);
});

afterAll(async () => {
  await app.close();
  vi.unstubAllEnvs();
});

describe('GET /api/v1/health', () => {
  it('her şey çalışırken 200 döner', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(healthSchema.parse(response.body).checks).toEqual({
      database: 'up',
      redis: 'up',
      storage: 'up',
    });
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('depo kapalıyken 200 döner ama durumu bildirir', async () => {
    ping.storage.mockRejectedValue(new Error('kapalı'));
    const response = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(response.body.checks.storage).toBe('down');
  });

  it.each(['database', 'redis'] as const)(
    '%s kapalıyken 503 döner, nedeni sızdırmaz',
    async (name) => {
      ping[name].mockRejectedValue(new Error('gizli-adres:5432'));
      const response = await request(app.getHttpServer()).get('/api/v1/health').expect(503);
      const body = apiErrorSchema.parse(response.body);
      expect(body.code).toBe('SERVICE_UNAVAILABLE');
      expect(body.details).toEqual([{ field: name, issue: 'DOWN' }]);
      expect(response.text).not.toContain('gizli-adres');
    },
  );
});

describe('hata yanıtı', () => {
  it('bilinmeyen adres standart 404 döner', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/yok').expect(404);
    const body = apiErrorSchema.parse(response.body);
    expect(body.code).toBe('NOT_FOUND');
    expect(body.traceId).toMatch(/^[0-9a-f]{32}$/);
  });

  it('beklenmeyen hatanın içeriğini istemciye göstermez', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/boom').expect(500);
    expect(apiErrorSchema.parse(response.body).code).toBe('INTERNAL_ERROR');
    expect(response.text).not.toContain('gizli');
  });
});

it('istemcinin bildirdiği IP adresine varsayılan olarak güvenmez', () => {
  expect(app.getHttpAdapter().getInstance().get('trust proxy')).toBe(false);
});

it('erişim seviyesi bildirmeyen uç kapalıdır', async () => {
  await request(app.getHttpServer()).get('/api/v1/boom/undeclared').expect(403);
});

it('OpenAPI çıktısı sağlık ucunu içerir', async () => {
  const response = await request(app.getHttpServer()).get('/api/docs/openapi.json').expect(200);
  expect(response.body.paths).toHaveProperty('/api/v1/health');
});
