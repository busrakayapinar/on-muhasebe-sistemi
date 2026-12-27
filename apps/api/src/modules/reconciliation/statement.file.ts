import {
  foldText,
  MAX_STATEMENT_LINES,
  type ParsedStatement,
  type StatementField,
} from '@on-muhasebe/shared';
import { AppException } from '../../common/errors/app.exception';
import { decodeText, readTable, type TableRow, toParsedFile } from '../document';
import { isMt940, Mt940Error, parseMt940 } from './mt940';

const ZIP = 0x50;
/** Bankalar tablonun üstüne hesap bilgisi yazar; başlık satırı bu kadar satır içinde aranır. */
const HEADER_SEARCH = 30;
const MT940_COLUMNS = [
  'date',
  'description',
  'amount',
  'reference',
  'iban',
] as const satisfies readonly StatementField[];
const MT940_MESSAGES: Record<Mt940Error['issue'], string> = {
  UNREADABLE: 'MT940 dosyası okunamadı. Dosyayı bankadan yeniden indirin.',
  BALANCE_MISMATCH:
    'Hareketlerin toplamı kapanış bakiyesini vermiyor; dosya eksik veya bozuk olabilir.',
  MULTIPLE_ACCOUNTS: 'Dosyada birden fazla hesap var. Her hesabın ekstresini ayrı yükleyin.',
};

const invalid = (issue: string, message: string) =>
  new AppException(422, 'IMPORT_FILE_INVALID', message, [{ field: 'file', issue }]);

/** Dosya saklanmaz; satırlar ekrana döner, onaylananlar geri gelir. */
export async function parseStatementFile(content: Buffer): Promise<ParsedStatement> {
  if (content[0] !== ZIP || content[1] !== 0x4b) {
    const text = decodeText(content);
    if (isMt940(text)) return readMt940(text);
  }
  const rows = await readTable(content, MAX_STATEMENT_LINES);
  return {
    ...toParsedFile(rows.slice(headerIndex(rows)), MAX_STATEMENT_LINES),
    format: 'TABLE',
    mapping: null,
    accountIban: null,
    currency: null,
  };
}

export function headerIndex(rows: TableRow[]): number {
  const index = rows.slice(0, HEADER_SEARCH).findIndex(({ cells }) => {
    const texts = cells.map(foldText);
    // Üst bilgideki "Tarih: 01.03.2026" gibi satırlar başlık değildir.
    return (
      cells.filter(Boolean).length >= 3 &&
      texts.some((text) => /\b(tarih|tarihi|date)\b/.test(text)) &&
      texts.some((text) => /\b(tutar|tutari|borc|alacak|amount|debit|credit)\b/.test(text))
    );
  });
  return Math.max(index, 0);
}

function readMt940(text: string): ParsedStatement {
  try {
    const { accountIban, currency, lines } = parseMt940(text);
    if (lines.length === 0) throw invalid('EMPTY', 'Dosyada banka hareketi yok.');
    if (lines.length > MAX_STATEMENT_LINES) {
      throw invalid(
        'TOO_MANY_ROWS',
        `Bir seferde en fazla ${MAX_STATEMENT_LINES} hareket aktarılır. Dosyayı bölün.`,
      );
    }
    return {
      format: 'MT940',
      columns: [...MT940_COLUMNS],
      rows: lines.map(({ row, ...line }) => ({
        row,
        cells: MT940_COLUMNS.map((column) => line[column].slice(0, 500)),
      })),
      mapping: Object.fromEntries(MT940_COLUMNS.map((column, index) => [column, index])),
      accountIban,
      currency,
    };
  } catch (error) {
    if (error instanceof Mt940Error) throw invalid(error.issue, MT940_MESSAGES[error.issue]);
    throw error;
  }
}
