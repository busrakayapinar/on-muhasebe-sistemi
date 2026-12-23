import { HttpException } from '@nestjs/common';
import type { ApiError } from '@on-muhasebe/shared';

/** API_CONVENTIONS Bölüm 3'teki sabit kod ve Türkçe mesajı taşıyan hata. */
export class AppException extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
    readonly details: ApiError['details'] = [],
    readonly retryAfterSeconds?: number,
  ) {
    super(message, status);
  }
}

export const notFound = () => new AppException(404, 'NOT_FOUND', 'Kayıt bulunamadı.');
export const forbidden = () => new AppException(403, 'FORBIDDEN', 'Bu işlem için yetkiniz yok.');
export const unauthenticated = () =>
  new AppException(401, 'UNAUTHENTICATED', 'Devam etmek için giriş yapın.');
