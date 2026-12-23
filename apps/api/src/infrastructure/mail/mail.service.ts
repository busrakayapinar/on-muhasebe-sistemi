import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';
import type { Env } from '../../config/env';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

@Injectable()
export class MailService implements OnApplicationShutdown {
  private readonly logger = new Logger(MailService.name);
  private readonly transport: Transporter;
  private readonly from: string;

  constructor(config: ConfigService<Env, true>) {
    this.from = config.get('MAIL_FROM', { infer: true });
    this.transport = createTransport(config.get('SMTP_URL', { infer: true }));
  }

  /**
   * Yanıtı bekletmez: gönderim süresi, hesabın var olup olmadığını ele vermemeli.
   * Alıcı ve içerik loglanmaz.
   */
  send(mail: Mail): void {
    this.transport
      .sendMail({ from: this.from, ...mail })
      .catch((err: unknown) => this.logger.error({ err }, 'E-posta gönderilemedi'));
  }

  onApplicationShutdown(): void {
    this.transport.close();
  }
}
