import {
  CURRENCIES,
  type Currency,
  exchangeRateStringSchema,
  isoDateSchema,
  money,
} from '@on-muhasebe/shared';

export interface TcmbBulletin {
  rateDate: string;
  /** 1 birim dövizin TRY karşılığı (döviz alış). */
  rates: { currency: Exclude<Currency, 'TRY'>; rate: string }[];
}

const FOREIGN = CURRENCIES.filter((code) => code !== 'TRY');

/** https://www.tcmb.gov.tr/kurlar/202612/22122026.xml */
export function tcmbUrl(isoDate: string): string {
  const [year, month, day] = isoDateSchema.parse(isoDate).split('-');
  return `https://www.tcmb.gov.tr/kurlar/${year}${month}/${day}${month}${year}.xml`;
}

/**
 * Bülten küçük ve sabit biçimlidir; yalnızca gereken alanlar okunur. Beklenen biçimde olmayan
 * bülten tümüyle reddedilir, eksik kur sessizce atlanmaz.
 */
export function parseTcmbBulletin(xml: string): TcmbBulletin {
  const header = /<Tarih_Date\b[^>]*\bTarih="(\d{2})\.(\d{2})\.(\d{4})"/.exec(xml);
  if (!header) throw new Error('TCMB bülten tarihi okunamadı');
  const rateDate = isoDateSchema.parse(`${header[3]}-${header[2]}-${header[1]}`);
  const rates = FOREIGN.map((currency) => {
    const block = new RegExp(
      `<Currency\\b[^>]*\\bCurrencyCode="${currency}"[^>]*>([\\s\\S]*?)</Currency>`,
    ).exec(xml)?.[1];
    const unit = /<Unit>\s*(\d+)\s*<\/Unit>/.exec(block ?? '')?.[1];
    const buying = /<ForexBuying>\s*([\d.]+)\s*<\/ForexBuying>/.exec(block ?? '')?.[1];
    if (!unit || !buying) throw new Error(`TCMB bülteninde ${currency} kuru yok`);
    // Bazı dövizler 100 birim üzerinden ilan edilir.
    const rate = exchangeRateStringSchema.parse(money(buying).div(money(unit)).toFixed(8));
    return { currency, rate };
  });
  return { rateDate, rates };
}
