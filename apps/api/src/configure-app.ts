import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { Logger } from 'nestjs-pino';
import type { Env } from './config/env';
import { ApiExceptionFilter } from './common/errors/api-exception.filter';

/** main.ts ve testler aynı ayarları kullansın diye ayrı tutulur. */
export function configureApp(app: NestExpressApplication, options: { docs: boolean }): void {
  app.useLogger(app.get(Logger));
  app.disable('x-powered-by');
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const trustProxy = config.get('TRUST_PROXY', { infer: true }) === 'true';
  app.set('trust proxy', trustProxy ? ['loopback', 'uniquelocal'] : false);
  app.use(cookieParser());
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
