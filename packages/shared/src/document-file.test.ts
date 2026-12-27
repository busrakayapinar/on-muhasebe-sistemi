import { describe, expect, it } from 'vitest';
import {
  approveReviewSchema,
  blankReviewFields,
  ocrResultSchema,
  requestUploadSchema,
  reviewChanges,
  reviewToDocument,
  sameAmount,
  totalsAgree,
} from './document-file';

describe('belge yükleme isteği', () => {
  const body = { fileName: 'fiş.pdf', mimeType: 'application/pdf', sizeBytes: 10 };
  it('yalnızca PDF, JPG, PNG ve WEBP kabul eder', () => {
    expect(requestUploadSchema.safeParse(body).success).toBe(true);
    for (const mimeType of ['image/svg+xml', 'text/html', 'image/gif', '']) {
      expect(requestUploadSchema.safeParse({ ...body, mimeType }).success).toBe(false);
    }
  });
  it('boş dosyayı ve fazladan alanı reddeder', () => {
    expect(requestUploadSchema.safeParse({ ...body, sizeBytes: 0 }).success).toBe(false);
    expect(requestUploadSchema.safeParse({ ...body, s3Key: 'x' }).success).toBe(false);
  });
});

describe('inceleme alanları', () => {
  it('ara toplam + KDV = genel toplam; eksik değer tutarlı sayılmaz', () => {
    expect(totalsAgree('0.10', '0.20', '0.30')).toBe(true);
    expect(totalsAgree('100', '20', '121')).toBe(false);
    expect(totalsAgree(null, '20', '120')).toBe(false);
    expect(totalsAgree('abc', '20', '120')).toBe(false);
  });
  it('tutarı yazımdan bağımsız karşılaştırır', () => {
    expect(sameAmount('1475', '1475.00')).toBe(true);
    expect(sameAmount('', '0')).toBe(false);
  });
  it('yalnızca değişen alanları listeler', () => {
    const before = blankReviewFields('TRY');
    const [line] = before.lines;
    if (!line) throw new Error('Satır yok');
    const after = { ...before, documentNo: 'A-1', lines: [{ ...line, taxCode: 'KDV_GENEL' }] };
    expect(reviewChanges(before, before)).toEqual([]);
    expect(reviewChanges(before, after)).toEqual([
      { field: 'documentNo', from: '', to: 'A-1' },
      { field: 'lines.0.taxCode', from: null, to: 'KDV_GENEL' },
    ]);
  });
  it('her zaman gider belgesine çevrilir', () => {
    const document = reviewToDocument(blankReviewFields('TRY'), null);
    expect(document).toMatchObject({ direction: 'INCOMING', documentNo: null, dueDate: null });
  });
  it('uyarı onayları varsayılan olarak kapalıdır', () => {
    const parsed = approveReviewSchema.parse({ version: 1, fields: blankReviewFields('TRY') });
    expect([parsed.acceptDuplicate, parsed.acceptDifference]).toEqual([false, false]);
  });
});

it('OCR sonucu sözleşmesi fazladan alanı ve sayı dışı tutarı reddeder', () => {
  const field = (value: string | null) => ({ value, confidence: 0.9 });
  const result = {
    pages: 1,
    withholding: false,
    fields: {
      documentType: field('INVOICE'),
      supplierName: field('A'),
      supplierTaxId: field(null),
      documentNo: field('1'),
      documentDate: field('2026-03-05'),
      currency: field('TRY'),
      netTotal: field('100.00'),
      vatTotal: field('20.00'),
      payableTotal: field('120.00'),
    },
    vatLines: [],
    lines: [],
  };
  expect(ocrResultSchema.safeParse(result).success).toBe(true);
  expect(ocrResultSchema.safeParse({ ...result, approve: true }).success).toBe(false);
  const bad = { ...result, fields: { ...result.fields, netTotal: field('1,5') } };
  expect(ocrResultSchema.safeParse(bad).success).toBe(false);
});
