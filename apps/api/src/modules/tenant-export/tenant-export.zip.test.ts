import { expect, it } from 'vitest';
import { safeName } from './tenant-export.zip';

it.each([
  ['../../etc/passwd', '_.._etc_passwd'],
  ['..', 'adsiz'],
  ['', 'adsiz'],
  ['a\\b:c*?.pdf', 'a_b_c_.pdf'],
  ['satır\nsonu', 'satır_sonu'],
  ['Işık Ltd. Şti.', 'Işık Ltd. Şti'],
])('dosya adı güvenli hâle gelir: %j', (name, expected) => {
  expect(safeName(name)).toBe(expected);
});
