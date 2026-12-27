import { inflateRawSync } from 'node:zlib';
import {
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_ROWS,
  money,
  type ParsedFile,
  roundMoney,
} from '@on-muhasebe/shared';
import { parse } from 'csv-parse/sync';
import { AppException } from '../../common/errors/app.exception';

const MAX_CELL = 500;
/** Açılmış hâli bundan büyük dosya ayrıştırıcıya hiç verilmez (sıkıştırma bombası). */
const MAX_UNZIPPED = 30 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 200;
const ZIP_MAGIC = Buffer.from('PK\u0003\u0004', 'latin1');

const rejected = (issue: string, message: string) =>
  new AppException(422, 'IMPORT_FILE_INVALID', message, [{ field: 'file', issue }]);
const unreadable = () =>
  rejected('UNREADABLE', 'Dosya okunamadı. Excel (.xlsx) veya CSV olarak yeniden kaydedin.');
const tooLarge = () =>
  rejected('TOO_LARGE', 'Dosyanın içeriği çok büyük. Dosyayı bölerek yükleyin.');

/** Dosya adına değil içeriğe bakılır. İçerik diske, veritabanına veya günlüğe yazılmaz. */
export async function parseImportFile(content: Buffer): Promise<ParsedFile> {
  return toParsedFile(await readTable(content, MAX_IMPORT_ROWS), MAX_IMPORT_ROWS);
}

export interface TableRow {
  /** Kullanıcının dosyada gördüğü satır numarası. */
  row: number;
  cells: string[];
}

/** Dolu satırlar, dosyadaki numaralarıyla. */
export async function readTable(content: Buffer, maxRows: number): Promise<TableRow[]> {
  const isZip = content.subarray(0, ZIP_MAGIC.length).equals(ZIP_MAGIC);
  const table = isZip ? await readXlsx(content) : readCsv(content, maxRows);
  return table
    .map((cells, index) => ({ row: index + 1, cells: cells.map((cell) => cell.trim()) }))
    .filter(({ cells }) => cells.some(Boolean));
}

/** İlk satır başlıktır. */
export function toParsedFile([header, ...body]: TableRow[], maxRows: number): ParsedFile {
  if (!header || body.length === 0) {
    throw rejected('EMPTY', 'Dosyada başlık satırı ve en az bir kayıt olmalı.');
  }
  if (body.length > maxRows) {
    throw rejected(
      'TOO_MANY_ROWS',
      `Bir seferde en fazla ${maxRows} satır aktarılır. Dosyayı bölün.`,
    );
  }
  const width = Math.max(header.cells.length, ...body.map(({ cells }) => cells.length));
  if (width > MAX_IMPORT_COLUMNS) {
    throw rejected('TOO_MANY_COLUMNS', `Dosyada en fazla ${MAX_IMPORT_COLUMNS} sütun olabilir.`);
  }
  if (body.some(({ cells }) => cells.some((cell) => cell.length > MAX_CELL))) {
    throw rejected('CELL_TOO_LONG', `Bir hücrede en fazla ${MAX_CELL} karakter olabilir.`);
  }
  return {
    columns: Array.from({ length: width }, (_, index) =>
      (header.cells[index] ?? '').slice(0, MAX_CELL),
    ),
    rows: body.map(({ row, cells }) => ({
      row,
      cells: Array.from({ length: width }, (_, index) => cells[index] ?? ''),
    })),
  };
}

export function decodeText(content: Buffer): string {
  if (content.includes(0)) throw unreadable();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(content);
  } catch {
    // Türkçe Excel, CSV'yi çoğunlukla bu kodlamayla kaydeder.
    return new TextDecoder('windows-1254').decode(content);
  }
}

function readCsv(content: Buffer, maxRows: number): string[][] {
  const text = decodeText(content);
  const firstLine = text.split(/\r?\n/).find((line) => line.trim()) ?? '';
  const count = (separator: string) => firstLine.split(separator).length;
  const delimiter = [';', '\t', ','].reduce((best, next) =>
    count(next) > count(best) ? next : best,
  );
  try {
    // Boş satırlar korunur; hata listesi kullanıcının gördüğü satır numarasını verir.
    return parse(text, {
      bom: true,
      delimiter,
      relax_column_count: true,
      skip_empty_lines: false,
      to: maxRows * 2,
    });
  } catch {
    throw unreadable();
  }
}

async function readXlsx(content: Buffer): Promise<string[][]> {
  assertUnzippedSize(content);
  const { readSheet } = await import('read-excel-file/node');
  let rows: unknown[][];
  try {
    // Sayı, ikili ondalığa çevrilmeden dosyadaki metniyle okunur.
    rows = await readSheet(content, {
      parseNumber: (text: string) => ({ number: text }) as unknown as number,
    });
  } catch {
    throw unreadable();
  }
  return rows.map((cells) => cells.map(cellText));
}

function cellText(cell: unknown): string {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date) return cell.toISOString().slice(0, 'YYYY-MM-DD'.length);
  if (typeof cell === 'object' && 'number' in cell) return numberText(String(cell.number));
  return typeof cell === 'string' ? cell : typeof cell === 'boolean' ? String(cell) : '';
}

/**
 * Excel 1250,1 değerini 1250.0999999999999 diye saklayabilir; yalnızca bu artık temizlenir. İkiden
 * fazla ondalık, "125.125" binlik ayraç sanılmasın diye uzatılır ve tutar olarak reddedilir.
 */
export function numberText(text: string): string {
  if (!/^-?\d+\.\d+$/.test(text)) return text;
  const digits = text.replace(/^-?0*|\./g, '').length;
  const value = digits >= 15 ? roundMoney(text, 8) : money(text);
  const places = value.decimalPlaces();
  return value.toFixed(places <= 2 ? 2 : Math.max(4, places));
}

/** Merkez dizindeki boyuta güvenilmez; her parça sınırlı bellekle gerçekten açılır. */
function assertUnzippedSize(content: Buffer): void {
  const end = content.lastIndexOf(Buffer.from('PK\u0005\u0006', 'latin1'));
  if (end < 0 || end + 22 > content.length) throw unreadable();
  const entries = content.readUInt16LE(end + 10);
  if (entries > MAX_ZIP_ENTRIES) throw tooLarge();
  let position = content.readUInt32LE(end + 16);
  let total = 0;
  try {
    for (let index = 0; index < entries; index += 1) {
      if (content.readUInt32LE(position) !== 0x02014b50) throw unreadable();
      const method = content.readUInt16LE(position + 10);
      const packed = content.readUInt32LE(position + 20);
      const local = content.readUInt32LE(position + 42);
      const start =
        local + 30 + content.readUInt16LE(local + 26) + content.readUInt16LE(local + 28);
      const data = content.subarray(start, start + packed);
      total +=
        method === 0
          ? data.length
          : inflateRawSync(data, { maxOutputLength: MAX_UNZIPPED - total + 1 }).length;
      if (total > MAX_UNZIPPED) throw tooLarge();
      position +=
        46 +
        content.readUInt16LE(position + 28) +
        content.readUInt16LE(position + 30) +
        content.readUInt16LE(position + 32);
    }
  } catch (error) {
    if (error instanceof AppException) throw error;
    if ((error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') throw tooLarge();
    throw unreadable();
  }
}
