import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { MailService } from '../../infrastructure/mail/mail.service';

const FOOTER = '\n\nBu isteği siz yapmadıysanız bu e-postayı dikkate almayın.';

@Injectable()
export class AuthMails {
  private readonly origin: string;

  constructor(
    private readonly mail: MailService,
    config: ConfigService<Env, true>,
  ) {
    this.origin = config.get('WEB_ORIGIN', { infer: true });
  }

  /** Token `#` sonrasında durur; tarayıcı bu kısmı sunucuya göndermez, loglara düşmez. */
  private link(path: string, token: string): string {
    return `${this.origin}/${path}#${token}`;
  }

  verifyEmail(to: string, token: string): void {
    const text = `Hesabınızı açmak için 24 saat içinde bu bağlantıyı kullanın:\n\n${this.link('verify-email', token)}`;
    this.mail.send({ to, subject: 'E-posta adresinizi doğrulayın', text: text + FOOTER });
  }

  accountExists(to: string): void {
    const text = `Bu e-posta adresiyle zaten bir hesabınız var. Giriş yapın veya parolanızı sıfırlayın:\n\n${this.origin}/login`;
    this.mail.send({ to, subject: 'Zaten bir hesabınız var', text: text + FOOTER });
  }

  registrationClosed(to: string): void {
    const text =
      'İlginiz için teşekkürler. Ürün şu anda yalnızca davet edilen pilot işletmelere açık; bu adresle hesap oluşturulmadı.';
    this.mail.send({ to, subject: 'Kayıtlar henüz açık değil', text: text + FOOTER });
  }

  resetPassword(to: string, token: string): void {
    const text = `Yeni parola belirlemek için 30 dakika içinde bu bağlantıyı kullanın:\n\n${this.link('reset-password', token)}`;
    this.mail.send({ to, subject: 'Parola sıfırlama', text: text + FOOTER });
  }

  securityNotice(to: string, event: string): void {
    const text = `${event}\n\nBu işlemi siz yapmadıysanız hemen parolanızı sıfırlayın: ${this.origin}/forgot-password`;
    this.mail.send({ to, subject: 'Hesap güvenliği bildirimi', text });
  }
}
