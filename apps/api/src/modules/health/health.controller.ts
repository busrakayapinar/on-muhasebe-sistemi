import { Controller, Get, Header } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiServiceUnavailableResponse } from '@nestjs/swagger';
import type { Health } from '@on-muhasebe/shared';
import { HealthService } from './health.service';

const dependency = { type: 'string', enum: ['up', 'down'] };

@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Veritabanı ve Redis bağlantısını kontrol eder' })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['status', 'checks'],
      properties: {
        status: { type: 'string', enum: ['ok'] },
        checks: {
          type: 'object',
          required: ['database', 'redis'],
          properties: { database: dependency, redis: dependency },
        },
      },
    },
  })
  @ApiServiceUnavailableResponse({ description: 'SERVICE_UNAVAILABLE' })
  check(): Promise<Health> {
    return this.health.check();
  }
}
