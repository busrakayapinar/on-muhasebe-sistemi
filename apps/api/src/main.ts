import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import type { Env } from './config/env';
import { configureApp } from './configure-app';
import { startErrorReporting } from './infrastructure/error-reporter';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  startErrorReporting(
    config.get('SENTRY_DSN', { infer: true }),
    config.get('NODE_ENV', { infer: true }),
  );
  configureApp(app, { docs: config.get('NODE_ENV', { infer: true }) !== 'production' });
  await app.listen(
    config.get('API_PORT', { infer: true }),
    config.get('API_HOST', { infer: true }),
  );
}

void bootstrap();
