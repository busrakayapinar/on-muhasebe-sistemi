import { get } from 'node:https';
import { Injectable, Logger } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { parseTcmbBulletin, type TcmbBulletin, tcmbUrl } from './tcmb';

/** Bayram tatilleri hafta sonuyla birleşince bülten bu kadar gün çıkmayabilir. */
const MAX_LOOKBACK_DAYS = 10;
const TOTAL_TIMEOUT_MS = 15_000;
const MAX_BYTES = 256 * 1024;

/**
 * `fetch` yerine `node:https`: TCMB'nin IPv6 adresi bazı ağlardan yanıt vermiyor ve `fetch`
 * onu zaman aşımına kadar bekliyor. IPv4'e sabitlenir. Yönlendirme izlenmez.
 */
function download(url: string, signal: AbortSignal): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    get(url, { family: 4, signal }, (response) => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BYTES) response.destroy(new Error('TCMB yanıtı beklenenden büyük'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () =>
        resolve({
          status: response.statusCode ?? 0,
          body: Buffer.concat(chunks).toString('utf8'),
        }),
      );
    }).on('error', reject);
  });
}

@Injectable()
export class TcmbClient {
  private readonly logger = new Logger(TcmbClient.name);

  /** İstenen günün, o gün yayımlanmadıysa önceki en yakın iş gününün bülteni. */
  async fetchBulletin(isoDate: string): Promise<TcmbBulletin> {
    const signal = AbortSignal.timeout(TOTAL_TIMEOUT_MS);
    const day = new Date(`${isoDate}T00:00:00Z`);
    try {
      for (let back = 0; back <= MAX_LOOKBACK_DAYS; back++) {
        const { status, body } = await download(tcmbUrl(day.toISOString().slice(0, 10)), signal);
        if (status === 200) return parseTcmbBulletin(body);
        if (status !== 404) throw new Error(`TCMB yanıtı ${status}`);
        day.setUTCDate(day.getUTCDate() - 1);
      }
    } catch (err) {
      this.logger.warn({ err }, 'TCMB bülteni alınamadı');
      throw new AppException(
        503,
        'TCMB_UNAVAILABLE',
        'TCMB kurlarına şu anda ulaşılamıyor. Biraz sonra deneyin veya kuru elle girin.',
      );
    }
    throw new AppException(
      422,
      'TCMB_RATE_NOT_FOUND',
      'Bu tarih için TCMB kuru bulunamadı. Kuru elle girebilirsiniz.',
    );
  }
}
