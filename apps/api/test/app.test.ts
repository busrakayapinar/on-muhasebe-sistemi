import { Controller, Get } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { apiErrorSchema, healthSchema } from '@on-muhasebe/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApp } from '../src/configure-app';
import { DatabaseService } from '../src/infrastructure/database/database.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';

@Controller('boom')
class BoomController {
  @Get()
  boom(): never {
    throw new Error('SELECT gizli_kolon FROM gizli_tablo');
  }
}

const ping = { database: vi.fn(), redis: vi.fn() };
let app: NestExpressApplication;

beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('LOG_LEVEL', 'silent');
  vi.stubEnv('DATABASE_URL', 'postgresql://u:p@localhost:5432/db');
  vi.stubEnv('REDIS_URL', 'redis://localhost:6379');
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
    .compile();
  app = module.createNestApplication<NestExpressApplication>();
  configureApp(app, { docs: true });
  await app.init();
});

beforeEach(() => {
  ping.database.mockReset().mockResolvedValue(undefined);
  ping.redis.mockReset().mockResolvedValue(undefined);
});

afterAll(async () => {
  await app.close();
  vi.unstubAllEnvs();
});

describe('GET /api/v1/health', () => {
  it('her şey çalışırken 200 döner', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(healthSchema.parse(response.body).checks).toEqual({ database: 'up', redis: 'up' });
    expect(response.headers['x-powered-by']).toBeUndefined();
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

it('OpenAPI çıktısı sağlık ucunu içerir', async () => {
  const response = await request(app.getHttpServer()).get('/api/docs/openapi.json').expect(200);
  expect(response.body.paths).toHaveProperty('/api/v1/health');
});
