import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
  SetMetadata,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Observable, tap } from 'rxjs';
import type { Env } from '../../config/env';
import type { AppRequest } from '../access/access.decorator';
import { SAFE_METHODS } from '../access/origin.guard';
import { SecretsService } from '../crypto/secrets.service';
import { type AuditStore, auditStorage } from './audit.service';

const AUDIT_EXEMPT = Symbol('audit-exempt');
/** Yalnızca okuma yapan POST uçları için (token gövdede taşındığından GET olamazlar). */
export const AuditExempt = () => SetMetadata(AUDIT_EXEMPT, true);

/**
 * İsteğin IP özetini denetim kayıtlarına taşır ve denetim kaydı bırakmadan biten
 * mutasyonu yakalar. Kaydın kendisini servis, iş verisiyle aynı transaction'da yazar.
 */
@Injectable()
export class AuditLogInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditLogInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly secrets: SecretsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AppRequest>();
    const store: AuditStore = {
      ipHash: this.secrets.keyedHash(request.ip ?? ''),
      recorded: false,
    };
    const exempt =
      SAFE_METHODS.has(request.method) ||
      this.reflector.get<boolean | undefined>(AUDIT_EXEMPT, context.getHandler()) === true;
    const verify = () => {
      if (exempt || store.recorded) return;
      const handler = `${context.getClass().name}.${context.getHandler().name}`;
      if (this.config.get('NODE_ENV', { infer: true }) !== 'production') {
        throw new Error(`Denetim kaydı yazılmadı: ${handler}`);
      }
      this.logger.error({ handler }, 'Denetim kaydı yazılmadı');
    };
    return new Observable((subscriber) =>
      auditStorage.run(store, () => next.handle().pipe(tap(verify)).subscribe(subscriber)),
    );
  }
}
