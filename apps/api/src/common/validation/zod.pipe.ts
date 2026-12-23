import { Injectable, PipeTransform } from '@nestjs/common';
import type { ZodType, ZodTypeDef } from 'zod';
import { AppException } from '../errors/app.exception';

@Injectable()
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T, ZodTypeDef, unknown>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    // Zod mesajı gönderilen değeri içerebilir; yalnızca alan ve hata türü dönülür.
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join('.'),
      issue: issue.code.toUpperCase(),
    }));
    throw new AppException(400, 'VALIDATION_FAILED', 'Gönderilen bilgiler geçersiz.', details);
  }
}
