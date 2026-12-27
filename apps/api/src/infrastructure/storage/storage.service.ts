import {
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SIGNED_URL_SECONDS } from '@on-muhasebe/shared';
import { AppException } from '../../common/errors/app.exception';
import type { Env } from '../../config/env';

/** Özel S3 deposu. Dosyaya yalnızca yetki denetiminden sonra verilen imzalı adresle ulaşılır. */
@Injectable()
export class StorageService implements OnApplicationShutdown {
  private readonly logger = new Logger(StorageService.name);
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: ConfigService<Env, true>) {
    this.bucket = config.get('S3_BUCKET', { infer: true });
    this.client = new S3Client({
      endpoint: config.get('S3_ENDPOINT', { infer: true }),
      region: config.get('S3_REGION', { infer: true }),
      forcePathStyle: true,
      maxAttempts: 2,
      requestHandler: { connectionTimeout: 2000, requestTimeout: 20_000 },
      // Tarayıcı ek sağlama başlığı göndermez; imza yalnızca zorunlu başlıkları taşır.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId: config.get('S3_ACCESS_KEY_ID', { infer: true }),
        secretAccessKey: config.get('S3_SECRET_ACCESS_KEY', { infer: true }),
      },
    });
  }

  /** Boyut ve tür imzaya girer: farklı boyutta veya türde yükleme depo tarafından reddedilir. */
  uploadUrl(key: string, mimeType: string, sizeBytes: number): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: mimeType,
      ContentLength: sizeBytes,
    });
    return getSignedUrl(this.client, command, {
      expiresIn: SIGNED_URL_SECONDS,
      signableHeaders: new Set(['host', 'content-type', 'content-length']),
    });
  }

  viewUrl(key: string, mimeType: string): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ResponseContentType: mimeType,
      ResponseContentDisposition: 'inline',
    });
    return getSignedUrl(this.client, command, { expiresIn: SIGNED_URL_SECONDS });
  }

  downloadUrl(key: string, fileName: string): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ResponseContentDisposition: `attachment; filename="${fileName}"`,
    });
    return getSignedUrl(this.client, command, { expiresIn: SIGNED_URL_SECONDS });
  }

  /** Nesne yoksa `null`. */
  async read(key: string): Promise<Buffer | null> {
    return this.guarded(async () => {
      try {
        const { Body } = await this.client.send(
          new GetObjectCommand({ Bucket: this.bucket, Key: key }),
        );
        return Body ? Buffer.from(await Body.transformToByteArray()) : null;
      } catch (error) {
        if (error instanceof NoSuchKey) return null;
        throw error;
      }
    });
  }

  async write(key: string, mimeType: string, content: Buffer): Promise<void> {
    await this.guarded(() =>
      this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          ContentType: mimeType,
          Body: content,
        }),
      ),
    );
  }

  /** Geçici nesneyi siler; başarısızlık işi durdurmaz. */
  async discard(key: string): Promise<void> {
    await this.client
      .send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }))
      .catch((err: unknown) => this.logger.warn({ err }, 'Geçici dosya silinemedi'));
  }

  onApplicationShutdown(): void {
    this.client.destroy();
  }

  private async guarded<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      this.logger.error({ err }, 'Dosya deposuna ulaşılamadı');
      throw new AppException(503, 'SERVICE_UNAVAILABLE', 'Hizmet geçici olarak kullanılamıyor.');
    }
  }
}
