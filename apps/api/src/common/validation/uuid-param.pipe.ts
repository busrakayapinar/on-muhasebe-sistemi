import { Injectable, PipeTransform } from '@nestjs/common';
import { uuidSchema } from '@on-muhasebe/shared';
import { notFound } from '../errors/app.exception';

/** Biçimi bozuk kimlik de "bulunamadı"dır; veritabanına hiç gitmez. */
@Injectable()
export class UuidParamPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!uuidSchema.safeParse(value).success) throw notFound();
    return value;
  }
}
