import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { json, type NextFunction, raw, type Request, type Response } from 'express';
import { MAX_AUDIO_BYTES } from '@on-muhasebe/shared';
import { Logger } from 'nestjs-pino';
import type { Env } from './config/env';
import { ApiExceptionFilter } from './common/errors/api-exception.filter';

const IMPORT_PATH = /^\/api\/v1\/companies\/[^/]+\/imports\/(preview|commit)$/;
const AUDIO_PATH = /^\/api\/v1\/companies\/[^/]+\/assistant\/transcribe$/;

/** main.ts ve testler aynı ayarları kullansın diye ayrı tutulur. */
export function configureApp(app: NestExpressApplication, options: { docs: boolean }): void {
  app.useLogger(app.get(Logger));
  app.disable('x-powered-by');
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const trustProxy = config.get('TRUST_PROXY', { infer: true }) === 'true';
  app.set('trust proxy', trustProxy ? ['loopback', 'uniquelocal'] : false);
  app.use(cookieParser());
  // Yalnızca toplu aktarma büyük gövde alır; diğer uçlarda varsayılan 100 KB sınırı geçerlidir.
  // Sarmalanır: Nest, kendi ayrıştırıcısını kurarken aynı adlı bir işlev görürse onu atlar.
  const importBody = json({ limit: '2mb' });
  app.use(IMPORT_PATH, (req: Request, res: Response, next: NextFunction) =>
    importBody(req, res, next),
  );
  // Ses yalnızca bellekte tutulur.
  const audioBody = raw({ type: 'audio/*', limit: MAX_AUDIO_BYTES, inflate: false });
  app.use(AUDIO_PATH, (req: Request, res: Response, next: NextFunction) =>
    audioBody(req, res, next),
  );
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableShutdownHooks();

  if (options.docs) {
    const document = new DocumentBuilder().setTitle('Ön Muhasebe API').setVersion('1').build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, document), {
      jsonDocumentUrl: 'api/docs/openapi.json',
    });
  }
}
