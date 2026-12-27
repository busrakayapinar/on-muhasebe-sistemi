import {
  CURRENCIES,
  type Currency,
  isoDateSchema,
  isValidIban,
  money,
  type Money,
  sumMoney,
} from '@on-muhasebe/shared';

export class Mt940Error extends Error {
  constructor(readonly issue: 'UNREADABLE' | 'BALANCE_MISMATCH' | 'MULTIPLE_ACCOUNTS') {
    super(issue);
  }
}

export interface Mt940Line {
  /** Hareketin dosyadaki satır numarası. */
  row: number;
  date: string;
  /** Artı: giren, eksi: çıkan. */
  amount: string;
  description: string;
  reference: string;
  iban: string;
}
export interface Mt940File {
  accountIban: string | null;
  currency: Currency;
  lines: Mt940Line[];
}

interface Field {
  tag: string;
  row: number;
  text: string[];
}

export const isMt940 = (text: string) => /^:20:/m.test(text) && /^:60[FM]:/m.test(text);

const unreadable = () => new Mt940Error('UNREADABLE');

/** Etiketle başlamayan satır bir önceki alanın devamıdır. */
function fieldsOf(text: string): Field[] {
  const fields: Field[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    // SWIFT zarfının ({1:...}{4: ve -}) satırları veri taşımaz.
    if (/^\{\d:/.test(line) || /^-\}?/.test(line.trim())) return;
    const found = /^:(\d{2}[A-Z]?):(.*)$/.exec(line);
    if (found) fields.push({ tag: found[1] ?? '', row: index + 1, text: [found[2] ?? ''] });
    else if (line.trim()) fields.at(-1)?.text.push(line);
  });
  return fields;
}

function dateOf(yymmdd: string): string {
  const date = `20${yymmdd.slice(0, 2)}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`;
  if (!isoDateSchema.safeParse(date).success) throw unreadable();
  return date;
}

/** SWIFT tutarı: ondalık ayracı virgüldür ve her zaman yazılır ("1250,5", "100,"). */
function amountOf(text: string): Money {
  if (!/^\d{1,13},\d{0,2}$/.test(text)) throw unreadable();
  const [whole = '0', fraction = ''] = text.split(',');
  return money(`${whole}.${fraction || '0'}`);
}

function balanceOf(field: Field) {
  const found = /^([CD])\d{6}([A-Z]{3})([\d,]+)$/.exec(field.text.join('').trim());
  if (!found) throw unreadable();
  const amount = amountOf(found[3] ?? '');
  return { currency: found[2] ?? '', amount: found[1] === 'D' ? amount.negated() : amount };
}

const ENTRY = /^(\d{6})(\d{4})?(R?[CD])([A-Z])?(\d+,\d*)[A-Z][A-Z0-9]{3}(.*)$/;

function entryOf({ row, text }: Field): Mt940Line {
  const found = ENTRY.exec(text[0]?.trim() ?? '');
  if (!found) throw unreadable();
  const [, date = '', , mark = '', , amount = '', rest = ''] = found;
  // RC: alacağın iptali (para çıkar), RD: borcun iptali (para girer).
  const incoming = mark === 'C' || mark === 'RD';
  const value = amountOf(amount);
  const reference = (rest.split('//')[0] ?? '').trim();
  return {
    row,
    date: dateOf(date),
    amount: (incoming ? value : value.negated()).toFixed(2),
    description: text.slice(1).join(' ').trim(),
    reference: reference === 'NONREF' ? '' : reference,
    iban: '',
  };
}

/** `:86:` ya serbest metindir ya da "?20...?32..." alt alanlarına bölünmüştür. */
function detailOf({ text }: Field): { description: string; iban: string } {
  const joined = text.map((line) => line.trim());
  const structured = /\?\d{2}/.test(joined[0] ?? '') || joined[1]?.startsWith('?');
  if (!structured) return { description: joined.join(' ').trim(), iban: ibanIn(joined.join(' ')) };
  const parts = joined.join('').split(/\?(\d{2})/);
  const values = new Map<string, string>();
  for (let index = 1; index < parts.length; index += 2) {
    const code = parts[index] ?? '';
    values.set(code, (values.get(code) ?? '') + (parts[index + 1] ?? ''));
  }
  const pick = (from: number, to: number, glue: string) =>
    [...values]
      .filter(([code]) => Number(code) >= from && Number(code) <= to)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, value]) => value)
      .join(glue);
  const account = (values.get('31') ?? '').replace(/\s/g, '').toUpperCase();
  const description = [pick(20, 29, ' '), pick(60, 63, ' '), pick(32, 33, '')]
    .map((value) => value.trim())
    .filter(Boolean)
    .join(' ');
  return {
    description: description || (values.get('00') ?? ''),
    iban: isValidIban(account) ? account : ibanIn(description),
  };
}

function ibanIn(text: string): string {
  const found = /TR\d{24}/.exec(text.replace(/\s/g, '').toUpperCase())?.[0] ?? '';
  return isValidIban(found) ? found : '';
}

/**
 * Bir dosyada art arda birden çok ekstre olabilir; hepsi aynı hesaba ait olmalıdır. Her ekstrenin
 * açılış bakiyesi ile hareketleri kapanış bakiyesini vermiyorsa dosya eksik okunmuş sayılır.
 */
export function parseMt940(text: string): Mt940File {
  const lines: Mt940Line[] = [];
  const accounts = new Set<string>();
  const currencies = new Set<string>();
  let opening: Money | null = null;
  let pending: Mt940Line[] = [];
  let last: Mt940Line | null = null;
  for (const field of fieldsOf(text)) {
    if (field.tag === '25') {
      accounts.add(field.text.join('').replace(/\s/g, '').toUpperCase());
    } else if (field.tag === '60F' || field.tag === '60M') {
      if (opening) throw unreadable();
      const balance = balanceOf(field);
      currencies.add(balance.currency);
      opening = balance.amount;
    } else if (field.tag === '61') {
      if (!opening) throw unreadable();
      last = entryOf(field);
      pending.push(last);
    } else if (field.tag === '86' && last) {
      const { description, iban } = detailOf(field);
      last.description = description || last.description;
      last.iban = iban;
      last = null;
    } else if (field.tag === '62F' || field.tag === '62M') {
      if (!opening) throw unreadable();
      const closing = balanceOf(field);
      currencies.add(closing.currency);
      if (!sumMoney([opening, ...pending.map(({ amount }) => amount)]).eq(closing.amount)) {
        throw new Mt940Error('BALANCE_MISMATCH');
      }
      lines.push(...pending);
      [opening, pending, last] = [null, [], null];
    }
  }
  // Kapanış bakiyesi olmayan ekstre yarım kalmıştır.
  if (opening || pending.length > 0) throw unreadable();
  if (accounts.size > 1 || currencies.size > 1) throw new Mt940Error('MULTIPLE_ACCOUNTS');
  const currency = CURRENCIES.find((code) => currencies.has(code));
  if (!currency) throw unreadable();
  const iban = /[A-Z]{2}\d{2}[A-Z0-9]{11,30}/.exec([...accounts][0] ?? '')?.[0] ?? '';
  return { accountIban: isValidIban(iban) ? iban : null, currency, lines };
}
