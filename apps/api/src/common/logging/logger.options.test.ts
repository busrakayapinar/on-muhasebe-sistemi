import { Writable } from 'node:stream';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createPinoOptions } from './logger.options';

function capture(write: (logger: pino.Logger) => void): string {
  let output = '';
  const stream = new Writable({
    write(chunk, _encoding, done) {
      output += String(chunk);
      done();
    },
  });
  write(pino(createPinoOptions('trace'), stream));
  return output;
}

describe('log maskeleme', () => {
  it('gizli alanları her derinlikte maskeler', () => {
    const output = capture((log) =>
      log.info({
        password: 'gizli-1',
        user: {
          tax_number: 'gizli-2',
          list: [{ Authorization: 'gizli-3', 'set-cookie': 'gizli-4' }],
        },
        companyId: 'gorunur',
      }),
    );
    expect(output).not.toContain('gizli-');
    expect(output).toContain('gorunur');
  });

  it('serbest metindeki TCKN, VKN, IBAN ve URL parolasını maskeler', () => {
    const output = capture((log) => {
      log.info('TCKN 12345678901 ve VKN 1234567890');
      log.info({ note: 'TR12 3456 7890 1234 5678 9012 34', value: 12345678901 });
      log.info('postgresql://app:cok-gizli@db/x');
      log.info('değer %s', 12345678901);
      log.child({ token: 'gizli-child' }).info('x');
    });
    for (const secret of ['12345678901', '1234567890', '3456 7890', 'cok-gizli', 'gizli-child']) {
      expect(output).not.toContain(secret);
    }
  });

  it('hata nesnesinden sorgu parametrelerini ve sürücü ayrıntısını atar', () => {
    const cause = Object.assign(new Error('duplicate key'), {
      code: '23505',
      detail: 'Key (email)=(kisi@ornek.com) already exists.',
    });
    const err = new Error('Failed query: insert\nparams: Ayşe,kisi@ornek.com', { cause });
    const output = capture((log) => log.error({ err }, 'hata'));
    expect(output).not.toContain('kisi@ornek.com');
    expect(output).not.toContain('Ayşe');
    expect(output).toContain('23505');
  });
});
