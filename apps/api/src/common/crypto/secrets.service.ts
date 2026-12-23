import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';

const VERSION = 'v1';

/** APP_SECRET_KEY'den amaca özel anahtarlar türetir; anahtarlar birbirinin yerine kullanılmaz. */
@Injectable()
export class SecretsService {
  private readonly encryptionKey: Buffer;
  private readonly hashKey: Buffer;

  constructor(config: ConfigService<Env, true>) {
    const master = config.get('APP_SECRET_KEY', { infer: true });
    const derive = (purpose: string) =>
      Buffer.from(hkdfSync('sha256', master, 'on-muhasebe', purpose, 32));
    this.encryptionKey = derive('mfa-secret-encryption');
    this.hashKey = derive('identifier-hash');
  }

  /** `owner` şifreli değeri sahibine bağlar; başka kullanıcının satırına kopyalanırsa açılmaz. */
  encrypt(plain: string, owner: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, iv).setAAD(Buffer.from(owner));
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return [VERSION, iv, cipher.getAuthTag(), data]
      .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
      .join('.');
  }

  decrypt(value: string, owner: string): string {
    const [version, iv, tag, data] = value.split('.');
    if (version !== VERSION || !iv || !tag || !data) throw new Error('Şifreli değer okunamadı');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.encryptionKey,
      Buffer.from(iv, 'base64url'),
      { authTagLength: 16 },
    )
      .setAAD(Buffer.from(owner))
      .setAuthTag(Buffer.from(tag, 'base64url'));
    return (
      decipher.update(Buffer.from(data, 'base64url'), undefined, 'utf8') + decipher.final('utf8')
    );
  }

  /** IP ve e-posta gibi tahmin edilebilir değerler için anahtarlı özet. */
  keyedHash(value: string): string {
    return createHmac('sha256', this.hashKey).update(value).digest('hex');
  }
}
