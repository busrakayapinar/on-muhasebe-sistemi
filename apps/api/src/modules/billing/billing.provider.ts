import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { BillingProviderName } from '@on-muhasebe/shared';
import { SecretsService } from '../../common/crypto/secrets.service';
import { notFound } from '../../common/errors/app.exception';
import type { Env } from '../../config/env';
import { FakeProvider } from './providers/fake.provider';
import { IyzicoProvider } from './providers/iyzico.provider';
import { type BillingProvider, billingUnavailable } from './providers/provider';

function create(config: ConfigService<Env, true>, secrets: SecretsService): BillingProvider | null {
  const name = config.get('BILLING_PROVIDER', { infer: true });
  if (name === 'disabled') return null;
  if (name === 'fake') {
    return new FakeProvider((value) => secrets.keyedHash(`fake-billing:${value}`));
  }
  const origin = config.get('WEB_ORIGIN', { infer: true });
  return new IyzicoProvider({
    baseUrl: config.get('IYZICO_BASE_URL', { infer: true }),
    // Üçü de `parseEnv` içinde zorunlu tutulur.
    apiKey: config.get('IYZICO_API_KEY', { infer: true }) ?? '',
    secretKey: config.get('IYZICO_SECRET_KEY', { infer: true }) ?? '',
    merchantId: config.get('IYZICO_MERCHANT_ID', { infer: true }) ?? '',
    callbackUrl: (id) => `${origin}/api/v1/billing/callbacks/${id}`,
  });
}

/** Ayarlardaki tek sağlayıcı. */
@Injectable()
export class BillingProviders {
  readonly name: BillingProviderName;
  private readonly provider: BillingProvider | null;

  constructor(config: ConfigService<Env, true>, secrets: SecretsService) {
    this.provider = create(config, secrets);
    this.name = this.provider?.name ?? 'disabled';
  }

  get current(): BillingProvider {
    if (!this.provider) throw billingUnavailable();
    return this.provider;
  }

  /** Yalnızca ayarlı sağlayıcının bildirimi kabul edilir. */
  named(name: string): BillingProvider {
    if (this.provider?.name !== name) throw notFound();
    return this.provider;
  }

  get fake(): FakeProvider {
    if (!(this.provider instanceof FakeProvider)) throw notFound();
    return this.provider;
  }
}
