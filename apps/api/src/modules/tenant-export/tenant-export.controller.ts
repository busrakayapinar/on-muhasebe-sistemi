import { Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import type { ContentUrl, TenantExportList } from '@on-muhasebe/shared';
import {
  type AppRequest,
  RequirePermission,
  Tenant,
  type TenantContext,
} from '../../common/access/access.decorator';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { UuidParamPipe } from '../../common/validation/uuid-param.pipe';
import { TenantExportService } from './tenant-export.service';

/** İptal edilmiş veya süresi bitmiş abonelikte de açıktır. */
@ApiTags('tenant-exports')
@Controller('tenant-exports')
@RequirePermission('tenant.export')
export class TenantExportController {
  constructor(
    private readonly exports: TenantExportService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  list(@Tenant() scope: TenantContext): Promise<TenantExportList> {
    return this.exports.list(scope);
  }

  @Post()
  @HttpCode(202)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async request(
    @Req() request: AppRequest,
    @Tenant() scope: TenantContext,
  ): Promise<{ id: string }> {
    await this.exports.assertAllowed(scope);
    const { id } = await this.idempotency.execute(request, scope, (tx) =>
      this.exports.register(tx, scope),
    );
    await this.exports.enqueue(scope, id);
    return { id };
  }

  /** 5 dakikalık indirme adresi; her çağrı denetim izine ayrı yazılır. */
  @Post(':id/download')
  @HttpCode(200)
  download(
    @Tenant() scope: TenantContext,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<ContentUrl> {
    return this.exports.download(scope, id);
  }
}
