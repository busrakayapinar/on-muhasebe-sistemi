import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy } from './csp';

const read = (development: boolean, storageOrigin?: string) =>
  Object.fromEntries(
    contentSecurityPolicy({ nonce: 'abc', storageOrigin, development })
      .split('; ')
      .map((part) => [part.split(' ')[0], part.split(' ').slice(1)]),
  ) as Record<string, string[]>;

describe('içerik güvenlik politikası', () => {
  it("production'da nonce dışında script çalıştırma yolu yoktur", () => {
    const policy = read(false);
    expect(policy['script-src']).toEqual(["'self'", "'nonce-abc'", "'strict-dynamic'"]);
    expect(policy['object-src']).toEqual(["'none'"]);
    expect(policy['frame-ancestors']).toEqual(["'none'"]);
    expect(Object.values(policy).flat()).not.toContain('*');
  });

  it('dosya deposu yalnızca bağlantı ve görsel için açılır', () => {
    const policy = read(false, 'https://depo.example.test');
    const open = Object.keys(policy).filter((name) =>
      policy[name]?.includes('https://depo.example.test'),
    );
    expect(open.sort()).toEqual(['connect-src', 'img-src']);
  });
});
