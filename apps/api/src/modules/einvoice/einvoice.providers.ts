import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SecretsService } from '../../common/crypto/secrets.service';
import { notFound } from '../../common/errors/app.exception';
import type { Env } from '../../config/env';
import { FakeEInvoiceProvider } from './providers/fake.provider';
import { type EInvoiceProviderInterface, einvoiceUnavailable } from './providers/provider';

/** Ayarlardaki tek sağlayıcı. Gerçek entegratör seçilince buraya eklenir. */
@Injectable()
export class EInvoiceProviders {
  private readonly provider: EInvoiceProviderInterface | null;

  constructor(config: ConfigService<Env, true>, secrets: SecretsService) {
    this.provider =
      config.get('EINVOICE_PROVIDER', { infer: true }) === 'fake'
        ? new FakeEInvoiceProvider((value) => secrets.keyedHash(`fake-einvoice:${value}`))
        : null;
  }

  get current(): EInvoiceProviderInterface {
    if (!this.provider) throw einvoiceUnavailable();
    return this.provider;
  }

  /** Yalnızca ayarlı sağlayıcının bildirimi kabul edilir. */
  named(name: string): EInvoiceProviderInterface {
    if (this.provider?.name !== name) throw notFound();
    return this.provider;
  }
}
