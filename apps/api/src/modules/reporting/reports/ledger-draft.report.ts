import { type EntrySourceType, money } from '@on-muhasebe/shared';
import { sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import { amountOf } from '../reporting.sql';
import { inRange, type ReportBuilder } from './report.context';
import { column, TableBuilder } from './report.table';

const MAX_LINES = 20_000;
/** [UZMAN ONAYI] e-Defter kılavuzundaki belge türü kodlarına yaklaşık karşılık. */
const DOCUMENT_CODES: Record<EntrySourceType, [code: string, description: string | null]> = {
  MANUAL: ['voucher', null],
  REVERSAL: ['voucher', null],
  TRANSFER: ['other', 'Virman'],
  CHEQUE: ['check', null],
  DOCUMENT: ['invoice', null],
  PAYMENT: ['other', 'Tahsilat veya ödeme'],
};

export const ledgerDraft: ReportBuilder = async (context) => {
  const { tx, scope, text } = context;
  const { rows } = await tx.execute<{
    entry_no: string;
    line_no: number;
    entry_date: string;
    code: string;
    name: string;
    description: string;
    source: EntrySourceType;
    document_type: string | null;
    document_no: string | null;
    document_date: string | null;
    treasury: string | null;
    cheque_type: string | null;
    debit: string;
    credit: string;
  }>(sql`
    SELECT e.fiscal_year || '/' || e.entry_no AS entry_no, l.line_no::int,
      e.transaction_date::text AS entry_date, a.code, a.name,
      coalesce(l.description, e.description) AS description,
      coalesce(o.source_type, e.source_type) AS source, d.document_type,
      coalesce(d.document_no, c.serial_no) AS document_no,
      coalesce(d.document_date, e.document_date)::text AS document_date,
      t.treasury, c.type AS cheque_type, l.base_debit AS debit, l.base_credit AS credit
    FROM journal_entries e
    JOIN journal_lines l ON l.tenant_id = e.tenant_id AND l.company_id = e.company_id
      AND l.journal_entry_id = e.id
    JOIN accounts a ON a.tenant_id = l.tenant_id AND a.company_id = l.company_id
      AND a.id = l.account_id
    LEFT JOIN journal_entries o ON o.tenant_id = e.tenant_id AND o.company_id = e.company_id
      AND o.id = e.reversal_of_id
    LEFT JOIN financial_documents d ON d.tenant_id = e.tenant_id AND d.company_id = e.company_id
      AND d.journal_entry_id = coalesce(e.reversal_of_id, e.id)
    LEFT JOIN cheques_notes c ON coalesce(o.source_type, e.source_type) = 'CHEQUE'
      AND c.tenant_id = e.tenant_id AND c.company_id = e.company_id
      AND c.id = coalesce(o.source_id, e.source_id)
    LEFT JOIN LATERAL (
      SELECT string_agg(DISTINCT ta.type, '+' ORDER BY ta.type) AS treasury
      FROM journal_lines tl JOIN treasury_accounts ta ON ta.tenant_id = tl.tenant_id
        AND ta.company_id = tl.company_id AND ta.account_id = tl.account_id
      WHERE tl.tenant_id = e.tenant_id AND tl.company_id = e.company_id
        AND tl.journal_entry_id = e.id) t ON true
    WHERE e.tenant_id = ${scope.tenantId} AND e.company_id = ${scope.companyId}
      AND e.status = 'POSTED' AND ${inRange(context)}
    ORDER BY e.fiscal_year, e.entry_no, l.line_no
    LIMIT ${MAX_LINES + 1}`);
  if (rows.length > MAX_LINES) {
    throw new AppException(
      422,
      'EXPORT_TOO_LARGE',
      `Bir dosyaya en fazla ${MAX_LINES} satır sığar. Tarih aralığını daraltın.`,
      [{ field: 'dateFrom', issue: 'TOO_MANY_ROWS' }],
    );
  }
  const kinds = {
    entryDate: 'date',
    documentDate: 'date',
    debit: 'money',
    credit: 'money',
  } as const;
  const table = new TableBuilder(
    text.titles.LEDGER_DRAFT,
    Object.entries(text.ledger).map(([key, label]) =>
      column(key, label, key in kinds ? kinds[key as keyof typeof kinds] : 'text'),
    ),
  );
  const items = rows.map((row) => {
    const [documentCode, documentDescription] =
      row.document_type === 'RECEIPT' ? ['receipt', null] : DOCUMENT_CODES[row.source];
    return table.item(
      row.entry_no,
      String(row.line_no),
      row.entry_date,
      row.code,
      row.name,
      row.description,
      documentCode,
      documentDescription,
      row.document_no,
      row.document_date,
      row.cheque_type ?? row.treasury,
      ...[row.debit, row.credit].map((value) => (money(value).isZero() ? null : amountOf(value))),
    );
  });
  table.total([text.total], items);
  return [table.build()];
};
