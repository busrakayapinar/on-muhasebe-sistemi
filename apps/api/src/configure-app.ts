import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { ApiExceptionFilter } from './common/errors/api-exception.filter';

/** main.ts ve testler aynı ayarları kullansın diye ayrı tutulur. */
export function configureApp(app: NestExpressApplication, options: { docs: boolean }): void {
  app.useLogger(app.get(Logger));
  app.disable('x-powered-by');
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableShutdownHooks();

  if (options.docs) {
    const config = new DocumentBuilder().setTitle('Ön Muhasebe API').setVersion('1').build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config), {
      jsonDocumentUrl: 'api/docs/openapi.json',
    });
  }
}
