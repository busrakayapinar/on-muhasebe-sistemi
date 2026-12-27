import { describe, expect, it } from 'vitest';
import { cardEvidence, directionOf, matchesKeyword, scoreDocument, scoreEntry } from './matching';
import { headerIndex } from './statement.file';

const text = (description: string, extra: object = {}) => ({
  description,
  reference: null,
  counterIban: null,
  ...extra,
});
const line = (description: string, amount = '1200.0000') => ({
  ...text(description),
  transactionDate: '2026-03-10',
  amount,
});
const card = {
  name: 'Işık Kırtasiye San. ve Tic. Ltd. Şti.',
  taxNumber: '1234567890',
  iban: 'TR330006100519786457841326',
};
const document = (extra: object = {}) => ({
  documentNo: 'ABC2026000000042',
  documentDate: '2026-02-01',
  dueDate: '2026-03-08',
  openAmount: '1200.0000',
  ...extra,
});

describe('cari kanıtı', () => {
  it('IBAN, vergi numarası ve unvanı tanır', () => {
    expect(cardEvidence(text('HAVALE', { counterIban: card.iban }), card)).toBe('IBAN');
    expect(cardEvidence(text('TR33 0006 1005 1978 6457 8413 26'), card)).toBe('IBAN');
    expect(cardEvidence(text('VKN:1234567890'), card)).toBe('TAX_NUMBER');
    expect(cardEvidence(text('GELEN HAVALE ISIK KIRTASIYE'), card)).toBe('NAME');
  });
  it('rastlantıyı kanıt saymaz', () => {
    expect(cardEvidence(text('REF 91234567890'), card)).toBeNull();
    expect(cardEvidence(text('KIRTASIYE GIDERI SAN TIC LTD'), card)).toBeNull();
    expect(cardEvidence(text('CAN SIGORTA'), { ...card, name: 'Can Ltd' })).toBeNull();
  });
});

describe('fatura puanı', () => {
  it('tutar, tarih, numara ve cari birlikte en yüksek puanı verir', () => {
    expect(scoreDocument(line('ABC2026000000042'), document(), 'TAX_NUMBER')).toEqual({
      score: 100,
      reasons: ['AMOUNT', 'DOCUMENT_NO', 'TAX_NUMBER', 'DATE'],
      amount: '1200.0000',
    });
  });
  it('±3 gün sınırdır; dışında kalan fatura düşük puanla önerilir', () => {
    const score = (dueDate: string) => scoreDocument(line('x'), document({ dueDate }), null)?.score;
    expect([score('2026-03-07'), score('2026-03-13'), score('2026-03-14')]).toEqual([65, 65, 50]);
  });
  it('kısmi ödeme ancak güçlü kanıtla önerilir ve tutarı hareketi aşmaz', () => {
    const partial = (description: string, evidence: 'NAME' | 'IBAN' | null) =>
      scoreDocument(line(description, '-500.0000'), document(), evidence);
    expect(partial('x', 'NAME')).toBeNull();
    expect(partial('ABC2026000000042', 'NAME')).toMatchObject({ score: 65, amount: '500.0000' });
    expect(scoreDocument(line('x', '9000'), document(), 'IBAN')?.amount).toBe('1200.0000');
  });
});

it('fiş puanı gün farkıyla düşer', () => {
  expect([scoreEntry(line('x'), '2026-03-10'), scoreEntry(line('x'), '2026-03-13')]).toEqual([
    95, 80,
  ]);
});
it('yön tutarın işaretinden, kural metni Türkçe harf farkı gözetmeden bulunur', () => {
  expect([directionOf('5'), directionOf('-5')]).toEqual(['OUTGOING', 'INCOMING']);
  expect(matchesKeyword('OTOMATIK ODEME İLETİŞİM', 'iletisim')).toBe(true);
  expect(matchesKeyword('TURK CELL', 'turkcell')).toBe(false);
});
it('üst bilgideki tarih satırını başlık sanmaz', () => {
  const rows = [
    ['Örnek Bank'],
    ['Tarih', '01.03.2026', '31.03.2026'],
    ['İşlem Tarihi', 'Açıklama', 'Borç', 'Alacak'],
    ['10.03.2026', 'x', '5', ''],
  ].map((cells, index) => ({ row: index + 1, cells }));
  expect(headerIndex(rows)).toBe(2);
  expect(headerIndex(rows.slice(0, 1))).toBe(0);
});
