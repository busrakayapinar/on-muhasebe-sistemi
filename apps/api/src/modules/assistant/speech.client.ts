import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Locale, Transcript } from '@on-muhasebe/shared';
import { transcriptSchema } from '@on-muhasebe/shared';
import { AppException } from '../../common/errors/app.exception';
import type { Env } from '../../config/env';

const TIMEOUT_MS = 60_000;

const starts = (audio: Buffer, bytes: number[], offset = 0) =>
  bytes.every((byte, index) => audio[offset + index] === byte);
const ascii = (text: string) => [...text].map((letter) => letter.charCodeAt(0));

/** Tarayıcıların kaydettiği biçimler; beyan edilen türe değil ilk baytlara bakılır. */
export const isAudio = (audio: Buffer): boolean =>
  starts(audio, [0x1a, 0x45, 0xdf, 0xa3]) || // WebM
  starts(audio, ascii('OggS')) ||
  starts(audio, ascii('ftyp'), 4) || // MP4 (Safari)
  (starts(audio, ascii('RIFF')) && starts(audio, ascii('WAVE'), 8));

const unreadable = () =>
  new AppException(422, 'AUDIO_UNREADABLE', 'Ses kaydı okunamadı. Yeniden kaydedin.');

/** Sesi yerel tanıma servisine verir. Ses hiçbir yere yazılmaz; iş bitince bellekte de silinir. */
@Injectable()
export class SpeechClient {
  private readonly logger = new Logger(SpeechClient.name);
  private readonly url: string;

  constructor(config: ConfigService<Env, true>) {
    this.url = config.get('STT_URL', { infer: true });
  }

  async transcribe(audio: Buffer, language: Locale): Promise<Transcript> {
    try {
      if (!isAudio(audio)) throw unreadable();
      return await this.send(audio, language);
    } finally {
      audio.fill(0);
    }
  }

  private async send(audio: Buffer, language: Locale): Promise<Transcript> {
    let status: number | undefined;
    try {
      const response = await fetch(`${this.url}/transcribe?language=${language}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: audio,
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      if (response.ok) return transcriptSchema.parse(await response.json());
      await response.body?.cancel();
    } catch (err) {
      // Şema hatası konuşma metnini taşıyabilir; yalnızca hatanın türü yazılır.
      this.logger.error({ type: (err as Error).name }, 'Ses tanıma servisine ulaşılamadı');
    }
    if (status === 422) throw unreadable();
    if (status === 413) {
      throw new AppException(
        422,
        'AUDIO_TOO_LONG',
        'Ses kaydı çok uzun. Daha kısa bir soru sorun.',
      );
    }
    throw new AppException(
      503,
      'SPEECH_UNAVAILABLE',
      'Sesli soru şu anda kullanılamıyor. Sorunuzu yazabilirsiniz.',
    );
  }
}
