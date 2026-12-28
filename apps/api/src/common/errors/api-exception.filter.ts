import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { ApiError } from '@on-muhasebe/shared';
import type { Request, Response } from 'express';
import { report } from '../../infrastructure/error-reporter';
import { AppException } from './app.exception';

const HTTP_ERRORS: Record<number, readonly [code: string, message: string]> = {
  400: ['VALIDATION_FAILED', 'Gönderilen bilgiler geçersiz.'],
  401: ['UNAUTHENTICATED', 'Devam etmek için giriş yapın.'],
  403: ['FORBIDDEN', 'Bu işlem için yetkiniz yok.'],
  404: ['NOT_FOUND', 'Kayıt bulunamadı.'],
  413: ['FILE_TOO_LARGE', 'Gönderilen veri izin verilen boyutu aşıyor.'],
  429: ['RATE_LIMITED', 'Çok fazla istek gönderildi. Lütfen biraz bekleyin.'],
};

/** Gövde ayrıştırıcısının istemci hatası (ör. sınırı aşan boyut) sunucu hatası sayılmaz. */
function bodyErrorStatus(exception: unknown): number {
  if (!(exception instanceof Error)) return 500;
  const { type, status } = exception as { type?: unknown; status?: unknown };
  const isBody = typeof type === 'string' && /^(entity|encoding|request|charset)\./.test(type);
  return isBody && typeof status === 'number' && status >= 400 && status < 500 ? status : 500;
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const { status, code, message, details } = this.describe(exception);
    const traceId = String(http.getRequest<Request>().id);

    if (status >= 500 && !(exception instanceof AppException)) {
      this.logger.error({ err: exception }, 'Beklenmeyen hata');
      report(exception, traceId);
    }
    if (response.headersSent) {
      response.end();
      return;
    }
    if (exception instanceof AppException && exception.retryAfterSeconds !== undefined) {
      response.setHeader('Retry-After', String(exception.retryAfterSeconds));
    }
    response.status(status).json({ code, message, details, traceId } satisfies ApiError);
  }

  private describe(exception: unknown): Omit<ApiError, 'traceId'> & { status: number } {
    if (exception instanceof AppException) {
      const { code, message, details } = exception;
      return { status: exception.getStatus(), code, message, details };
    }
    // Çerçevenin kendi mesajı iç ayrıntı taşıyabilir; yanıta konmaz.
    const status =
      exception instanceof HttpException ? exception.getStatus() : bodyErrorStatus(exception);
    const known = HTTP_ERRORS[status];
    if (known) return { status, code: known[0], message: known[1], details: [] };
    if (status < 500) {
      return { status, code: 'REQUEST_REJECTED', message: 'İstek işlenemedi.', details: [] };
    }
    const message = 'Beklenmeyen bir hata oluştu.';
    return { status: 500, code: 'INTERNAL_ERROR', message, details: [] };
  }
}
