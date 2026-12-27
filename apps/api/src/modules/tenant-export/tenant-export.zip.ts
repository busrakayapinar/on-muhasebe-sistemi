import { Readable } from 'node:stream';
import type { Cell } from 'write-excel-file/node' with { 'resolution-mode': 'import' };
import { ZipFile } from 'yazl';

/** Bir Excel dosyasındaki satır sınırı; fazlası numaralı ek dosyalara bölünür. */
export const XLSX_ROWS = 20_000;
/** Excel hücresinin alabileceği en uzun metin. */
const MAX_CELL = 32_767;

export type Value = string | number | boolean | Date | object | null;
export type DataRow = Record<string, Value>;
export interface Column {
  name: string;
  numeric: boolean;
}

/** Klasör dışına çıkmayan, Windows'ta da açılan dosya adı. */
export function safeName(name: string): string {
  const cleaned = name
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 100);
  return cleaned || 'adsiz';
}

function toCell(value: Value | undefined, { numeric }: Column): Cell {
  if (value === null || value === undefined) return null;
  // Tam hassasiyetli tutar JSON'dadır; Excel sayıyı ikili ondalık tutar.
  if (numeric) return { type: Number, value: Number(value) };
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  // Metin türü açıktır; "=" ile başlayan değer formül olarak çalışmaz.
  return { type: String, value: text.slice(0, MAX_CELL) };
}

async function toXlsx(sheet: string, columns: Column[], rows: DataRow[]): Promise<Buffer> {
  const { default: write } = await import('write-excel-file/node');
  const head = columns.map(({ name }) => ({
    type: String,
    value: name,
    fontWeight: 'bold' as const,
  }));
  const body = rows.map((row) => columns.map((column) => toCell(row[column.name], column)));
  return write([head, ...body], { sheet: sheet.slice(0, 31) }).toBuffer();
}

/** Satırları belleğe toplamadan ZIP'e yazar; her giriş bitmeden sonrakine geçilmez. */
export class ExportZip {
  private readonly zip = new ZipFile();
  readonly output = this.zip.outputStream as Readable;
  private entry: Readable | undefined;
  private aborted: Error | undefined;

  constructor() {
    this.zip.on('error', (error: Error) => this.abort(error));
    // Dinleyicisi kalmamış akışın hatası süreci çökertmesin; hata `stream` üzerinden bildirilir.
    this.output.on('error', () => undefined);
  }

  text(path: string, content: string): void {
    this.zip.addBuffer(Buffer.from(content), path);
  }

  /** Dosya ZIP'e yazılana kadar bekler; aksi hâlde bütün belgeler bellekte birikirdi. */
  file(path: string, content: Buffer): Promise<void> {
    // Görsel ve PDF zaten sıkıştırılmıştır.
    return this.stream(path, [content], false);
  }

  /** Bekleyen yazmayı da hatayla bitirir; okuma transaction'ı açık kalmaz. */
  abort(error: Error): void {
    this.aborted ??= error;
    this.entry?.destroy(this.aborted);
    this.output.destroy(this.aborted);
  }

  /** Tabloyu tam hassasiyetle JSON, okunabilir olarak Excel yazar. */
  async table(
    folder: string,
    name: string,
    columns: Column[],
    batches: AsyncIterable<DataRow[]>,
  ): Promise<void> {
    let part = 0;
    let buffer: DataRow[] = [];
    const flush = async () => {
      if (buffer.length === 0 && part > 0) return;
      part += 1;
      const suffix = part === 1 ? '' : `-${part}`;
      const content = await toXlsx(name, columns, buffer);
      this.zip.addBuffer(content, `${folder}/excel/${name}${suffix}.xlsx`, { compress: false });
      buffer = [];
    };
    async function* json() {
      let first = true;
      yield '[';
      for await (const rows of batches) {
        for (const row of rows) {
          yield `${first ? '\n' : ',\n'}${JSON.stringify(row)}`;
          first = false;
          buffer.push(row);
          if (buffer.length >= XLSX_ROWS) await flush();
        }
      }
      yield '\n]\n';
    }
    await this.stream(`${folder}/json/${name}.json`, json());
    await flush();
  }

  end(): void {
    this.zip.end();
  }

  private stream(
    path: string,
    source: AsyncIterable<string> | Iterable<Buffer>,
    compress = true,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.aborted) {
        reject(this.aborted);
        return;
      }
      const input = Readable.from(source, { objectMode: false });
      this.entry = input;
      input.once('error', reject);
      input.once('end', resolve);
      this.zip.addReadStream(input, path, { compress });
    });
  }
}
