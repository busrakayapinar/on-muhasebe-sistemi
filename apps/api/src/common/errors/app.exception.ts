import { HttpException } from '@nestjs/common';
import type { ApiError } from '@on-muhasebe/shared';

/** API_CONVENTIONS Bölüm 3'teki sabit kod ve Türkçe mesajı taşıyan hata. */
export class AppException extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
    readonly details: ApiError['details'] = [],
  ) {
    super(message, status);
  }
}
