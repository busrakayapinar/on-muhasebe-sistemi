import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type ImportRequest,
  importRequestSchema,
  type ImportResult,
  MAX_IMPORT_BYTES,
  type ParsedFile,
} from '@on-muhasebe/shared';
import { type AppRequest, RequirePermission } from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { AuditExempt } from '../../common/audit/audit-log.interceptor';
import { AppException } from '../../common/errors/app.exception';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { parseImportFile } from './import.file';
import { ImportService } from './import.service';

/** Dosya hiçbir adımda saklanmaz: okunur, satırları ekrana döner, onaylanan satırlar geri gelir. */
@ApiTags('imports')
@Controller('companies/:companyId/imports')
export class ImportController {
  constructor(
    private readonly imports: ImportService,
    private readonly idempotency: IdempotencyService,
  ) {}

  /** Yalnızca okur. */
  @Post('parse')
  @RequirePermission('import.run')
  @AuditExempt()
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_IMPORT_BYTES, files: 1, fields: 0 } }),
  )
  async parse(@UploadedFile() file: { buffer: Buffer } | undefined): Promise<ParsedFile> {
    if (!file) {
      throw new AppException(400, 'VALIDATION_FAILED', 'Bir dosya seçin.', [
        { field: 'file', issue: 'REQUIRED' },
      ]);
    }
    return parseImportFile(file.buffer);
  }

  /** Yalnızca okur; satır satır hataları döner. */
  @Post('preview')
  @RequirePermission('import.run')
  @AuditExempt()
  @HttpCode(200)
  preview(
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(importRequestSchema)) body: ImportRequest,
  ): Promise<ImportResult> {
    return this.imports.preview(scope, body);
  }

  @Post('commit')
  @RequirePermission('import.run')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  commit(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(importRequestSchema)) body: ImportRequest,
  ): Promise<ImportResult> {
    return this.idempotency.execute(request, scope, (tx, key) =>
      this.imports.commit(tx, scope, key, body),
    );
  }
}
