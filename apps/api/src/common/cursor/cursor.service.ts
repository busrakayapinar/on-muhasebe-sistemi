import { Injectable } from '@nestjs/common';
import type { CursorPage } from '@on-muhasebe/shared';
import { SecretsService } from '../crypto/secrets.service';
import { AppException } from '../errors/app.exception';

type Filter = readonly (string | undefined)[];

/**
 * İmleç yetki taşımaz; yalnızca filtreyle birlikte imzalanmış son konumdur. Başka filtre veya
 * şirketle kullanılan imleç reddedilir.
 */
@Injectable()
export class CursorService {
  constructor(private readonly secrets: SecretsService) {}

  /** İmleç yoksa boş dizi döner. */
  decode(cursor: string | undefined, filter: Filter): string[] {
    if (cursor === undefined) return [];
    const position = (cursor.split('.')[0] ?? '').split('_');
    if (this.encode(position, filter) !== cursor) {
      throw new AppException(
        400,
        'VALIDATION_FAILED',
        'Sayfa bilgisi geçersiz. Listeyi yeniden açın.',
        [{ field: 'cursor', issue: 'INVALID' }],
      );
    }
    return position;
  }

  /** `rows`, sonraki sayfayı anlamak için `limit + 1` kayıtla okunmuş olmalıdır. */
  page<T>(
    rows: T[],
    limit: number,
    filter: Filter,
    position: (last: T) => string[],
  ): { data: T[]; page: CursorPage } {
    const data = rows.slice(0, limit);
    const last = data.at(-1);
    const hasMore = rows.length > data.length;
    return {
      data,
      page: {
        limit,
        hasMore,
        nextCursor: hasMore && last ? this.encode(position(last), filter) : null,
      },
    };
  }

  private encode(position: string[], filter: Filter): string {
    const text = position.join('_');
    return `${text}.${this.secrets.keyedHash(`cursor:${JSON.stringify(filter)}:${text}`)}`;
  }
}
