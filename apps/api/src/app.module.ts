import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { createHttpLoggerOptions } from './common/logging/logger.options';
import { type Env, parseEnv } from './config/env';
import { InfrastructureModule } from './infrastructure/infrastructure.module';
import { HealthModule } from './modules/health';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: resolve(__dirname, '../../../.env'),
      validate: parseEnv,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        pinoHttp: createHttpLoggerOptions(config.get('LOG_LEVEL', { infer: true })),
      }),
    }),
    InfrastructureModule,
    HealthModule,
  ],
})
export class AppModule {}
