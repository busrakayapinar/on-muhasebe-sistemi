import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { numberText, parseImportFile } from './import.file';

const csv = (text: string) => parseImportFile(Buffer.from(text, 'utf8'));
const issue = async (run: Promise<unknown>) => {
  const error = await run.then(
    () => null,
    (reason: { details: { issue: string }[] }) => reason,
  );
  return error?.details[0]?.issue;
};

/** Tek dosyalı, boyutu yalan söyleyen zip. */
function zip(content: Buffer): Buffer {
  const data = deflateRawSync(content);
  const local = Buffer.alloc(31);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(1, 26);
  local.write('a', 30);
  const central = Buffer.alloc(47);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(1, 24);
  central.writeUInt16LE(1, 28);
  central.write('a', 46);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(local.length + data.length, 16);
  return Buffer.concat([local, data, central, end]);
}

describe('dosya okuma', () => {
  it('ayracı bulur, boş satırları atlar ve özgün satır numarasını korur', async () => {
    const file = await csv('\uFEFFAd;Tutar\n\nAyşe;1.250,50\n"Ç; Ltd";5\n');
    expect(file.columns).toEqual(['Ad', 'Tutar']);
    expect(file.rows).toEqual([
      { row: 3, cells: ['Ayşe', '1.250,50'] },
      { row: 4, cells: ['Ç; Ltd', '5'] },
    ]);
  });
  it('Türkçe Excel kodlamasını tanır', async () => {
    const bytes = Buffer.from([0x41, 0x64, 0x0a, 0xde, 0xfd, 0xf0]);
    expect((await parseImportFile(bytes)).rows[0]?.cells).toEqual(['Şığ']);
  });
  it('boş, ikili, fazla satırlı ve bozuk dosyayı reddeder', async () => {
    expect(await issue(csv('Ad;Tutar\n'))).toBe('EMPTY');
    expect(await issue(parseImportFile(Buffer.from([1, 0, 2])))).toBe('UNREADABLE');
    expect(await issue(csv(`Ad\n${'a\n'.repeat(501)}`))).toBe('TOO_MANY_ROWS');
    expect(await issue(csv(`Ad\n${'a'.repeat(501)}`))).toBe('CELL_TOO_LONG');
    expect(await issue(parseImportFile(Buffer.from('PK\u0003\u0004bozuk', 'latin1')))).toBe(
      'UNREADABLE',
    );
  });
  it('sıkıştırma bombasını belleğe açmadan reddeder', async () => {
    expect(await issue(parseImportFile(zip(Buffer.alloc(40 * 1024 * 1024))))).toBe('TOO_LARGE');
  });
  it('Excel sayısındaki ikili ondalık artığını temizler, belirsiz sayıyı tutar saymaz', () => {
    expect(numberText('1250.0999999999999')).toBe('1250.10');
    expect(numberText('125.125')).toBe('125.1250');
    expect(numberText('1234567890')).toBe('1234567890');
    expect(numberText('0.5')).toBe('0.50');
  });
});
