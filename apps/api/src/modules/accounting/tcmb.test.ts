import { expect, it } from 'vitest';
import { parseTcmbBulletin, tcmbUrl } from './tcmb';

const currency = (code: string, buying: string, unit = '1') => `
  <Currency CrossOrder="0" Kod="${code}" CurrencyCode="${code}">
    <Unit>${unit}</Unit><Isim>X</Isim>
    <ForexBuying>${buying}</ForexBuying><ForexSelling>99.9</ForexSelling>
  </Currency>`;
const bulletin = (...rows: string[]) =>
  `<?xml version="1.0"?><Tarih_Date Tarih="22.12.2026" Date="12/22/2026" Bulten_No="2026/241">${rows.join('')}</Tarih_Date>`;

it('döviz alış kurunu ve bülten tarihini okur, birime böler', () => {
  const xml = bulletin(
    currency('AUD', '33.2969'),
    currency('USD', '51.3744'),
    currency('EUR', '60.1'),
    currency('GBP', '6890.55', '100'),
  );
  expect(parseTcmbBulletin(xml)).toEqual({
    rateDate: '2026-12-22',
    rates: [
      { currency: 'USD', rate: '51.37440000' },
      { currency: 'EUR', rate: '60.10000000' },
      { currency: 'GBP', rate: '68.90550000' },
    ],
  });
});

it('eksik veya bozuk bülteni bütünüyle reddeder', () => {
  const usd = currency('USD', '51.3744');
  const eur = currency('EUR', '60.1');
  for (const xml of [
    '',
    '<html>bakım</html>',
    bulletin(usd, eur),
    bulletin(usd, eur, currency('GBP', '')),
    bulletin(usd, eur, currency('GBP', '0')),
    bulletin(usd, eur, currency('GBP', '1.2.3')),
  ]) {
    expect(() => parseTcmbBulletin(xml)).toThrow();
  }
});

it('adresi tarihten üretir, tarih olmayan metni kabul etmez', () => {
  expect(tcmbUrl('2026-01-05')).toBe('https://www.tcmb.gov.tr/kurlar/202601/05012026.xml');
  expect(() => tcmbUrl('../../x')).toThrow();
});
