import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { SecretsService } from './secrets.service';

const create = (key: string) => new SecretsService(new ConfigService({ APP_SECRET_KEY: key }));
const secrets = create('a'.repeat(32));

describe('SecretsService', () => {
  it('şifreler ve geri açar; aynı metin her seferinde farklı görünür', () => {
    const first = secrets.encrypt('GIZLI', 'ayse');
    expect(first).not.toContain('GIZLI');
    expect(secrets.encrypt('GIZLI', 'ayse')).not.toBe(first);
    expect(secrets.decrypt(first, 'ayse')).toBe('GIZLI');
  });

  it('başka kullanıcı, başka anahtar veya bozulmuş veriyle açılmaz', () => {
    const value = secrets.encrypt('GIZLI', 'ayse');
    expect(() => secrets.decrypt(value, 'mehmet')).toThrow();
    expect(() => create('b'.repeat(32)).decrypt(value, 'ayse')).toThrow();
    expect(() => secrets.decrypt(`${value.slice(0, -2)}xx`, 'ayse')).toThrow();
  });
});
