import { toMoneyString } from '@on-muhasebe/shared';
import type { ReportDocument } from './report.table';

/** Excel'in formül sayacağı metin tek tırnakla başlatılır. */
const safe = (value: string) => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);
const quoted = (value: string) =>
  /[";\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

/** Defter taslağı: yalnızca başlık ve veri satırları; toplam ve not taşımaz. */
export function reportCsv({ sections }: ReportDocument): Buffer {
  const [section] = sections;
  if (!section) throw new Error('Rapor bölümü yok');
  const lines = [
    section.columns.map(({ label }) => quoted(label)),
    ...section.rows
      .filter(({ style }) => style === 'item')
      .map(({ cells }) =>
        section.columns.map(({ kind }, index) => {
          const value = cells[index] ?? '';
          return quoted(kind === 'text' ? safe(value) : value);
        }),
      ),
  ];
  return Buffer.from(`\uFEFF${lines.map((line) => line.join(';')).join('\r\n')}\r\n`, 'utf8');
}

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};
/** XML 1.0'ın kabul etmediği denetim karakterleri atılır. */
export const xmlText = (value: string) =>
  value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/[&<>"']/g, (character) => ENTITIES[character] ?? '');

/** Kendi taslak şemamızdır; GİB'in imzalı XBRL-GL dosyası değildir (ADR-010). */
export function reportXml(report: ReportDocument): Buffer {
  const [section] = report.sections;
  if (!section) throw new Error('Rapor bölümü yok');
  const tag = (name: string, value: string) => `<${name}>${xmlText(value)}</${name}>`;
  const entries = new Map<string, string[]>();
  for (const { style, cells } of section.rows) {
    if (style !== 'item') continue;
    const fields = section.columns
      .map(({ key, kind }, index) => ({
        key,
        value: cells[index] ?? (kind === 'money' ? toMoneyString('0') : null),
      }))
      .filter((field): field is { key: string; value: string } => field.value !== null);
    const lines = entries.get(cells[0] ?? '') ?? [];
    lines.push(
      `<line>${fields
        .filter(({ key }) => key !== 'entryNo')
        .map(({ key, value }) => tag(key, value))
        .join('')}</line>`,
    );
    entries.set(cells[0] ?? '', lines);
  }
  return Buffer.from(
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<journalDraft version="1" official="false">',
      tag('company', report.companyName),
      tag('dateFrom', report.dateFrom),
      tag('dateTo', report.dateTo),
      tag('currency', report.currency),
      tag('dataCutoffAt', report.dataCutoffAt),
      ...report.notes.map((note) => tag('note', note)),
      ...[...entries].map(
        ([entryNo, lines]) =>
          `<entry entryNo="${xmlText(entryNo)}">\n${lines.join('\n')}\n</entry>`,
      ),
      '</journalDraft>',
      '',
    ].join('\n'),
    'utf8',
  );
}
