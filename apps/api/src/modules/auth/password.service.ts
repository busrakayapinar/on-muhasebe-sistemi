import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';

/** OWASP önerisi: Argon2id (kütüphane varsayılanı), 19 MiB bellek, 2 tur. */
const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

@Injectable()
export class PasswordService {
  private readonly dummyHash = hash('kullanilmayan-parola', OPTIONS);

  hash(password: string): Promise<string> {
    return hash(password, OPTIONS);
  }

  /** Hesap yoksa da aynı süreyi harcar; yanıt süresi hesabın varlığını ele vermez. */
  async verify(passwordHash: string | undefined, password: string): Promise<boolean> {
    const matches = await verify(passwordHash ?? (await this.dummyHash), password);
    return matches && passwordHash !== undefined;
  }
}
