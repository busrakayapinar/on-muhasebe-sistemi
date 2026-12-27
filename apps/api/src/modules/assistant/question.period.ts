export interface Period {
  dateFrom: string;
  dateTo: string;
}

const DAY = 86_400_000;
const parse = (date: string) => new Date(`${date}T00:00:00Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);
export const addDays = (date: string, days: number) =>
  iso(new Date(parse(date).getTime() + days * DAY));
export const daysBetween = (from: string, to: string) =>
  Math.round((parse(to).getTime() - parse(from).getTime()) / DAY);

/** `month` sıfırdan başlar ve taşabilir: (2026, -1) → Aralık 2025. */
const months = (year: number, month: number, count: number): Period => ({
  dateFrom: iso(new Date(Date.UTC(year, month, 1))),
  dateTo: iso(new Date(Date.UTC(year, month + count, 0))),
});
export const monthOf = (today: string, shift = 0): Period =>
  months(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + shift, 1);
export const yearOf = (today: string, shift = 0): Period =>
  months(Number(today.slice(0, 4)) + shift, 0, 12);
const quarterOf = (today: string, shift: number): Period =>
  months(
    Number(today.slice(0, 4)),
    (Math.floor((Number(today.slice(5, 7)) - 1) / 3) + shift) * 3,
    3,
  );
/** Hafta pazartesi başlar. */
const weekOf = (today: string, shift: number): Period => {
  const monday = addDays(today, -((parse(today).getUTCDay() + 6) % 7) + shift * 7);
  return { dateFrom: monday, dateTo: addDays(monday, 6) };
};
const day = (date: string): Period => ({ dateFrom: date, dateTo: date });

function validDay(year: string, month: string, date: string): string | null {
  const text = `${year}-${month.padStart(2, '0')}-${date.padStart(2, '0')}`;
  const value = parse(text);
  return Number.isNaN(value.getTime()) || iso(value) !== text ? null : text;
}

const MONTHS = [
  ['ocak', 'ocag', 'january'],
  ['subat', 'february'],
  ['mart', 'march'],
  ['nisan', 'april'],
  ['mayis', 'may'],
  ['haziran', 'june'],
  ['temmuz', 'july'],
  ['agustos', 'august'],
  ['eylul', 'september'],
  ['ekim', 'october'],
  ['kasim', 'november'],
  ['aralik', 'aralig', 'december'],
] as const;
const MONTH = MONTHS.flat().join('|');
const monthIndex = (name: string | undefined) =>
  MONTHS.findIndex((names) => (names as readonly string[]).includes(name ?? ''));
const YEAR = '(?:20\\d\\d)';
/** Ay ve yıl adına eklenen hâl ekleri: "martta", "ocağın", "2025te". */
const CASE = "(?:['’]?(?:ta|te|da|de|tan|ten|dan|den|in|un|i|u|a|e|ya|ye))?";
const PREVIOUS = '(?:gecen|onceki|last|previous)';
const THIS = '(?:bu|this|icinde bulundugumuz)';
const NEXT = '(?:gelecek|onumuzdeki|next|coming)';

type Rule = [pattern: string, read: (match: string[], today: string) => (Period | null)[]];
const one = (period: Period | null) => [period];

/** Sırayla denenir; eşleşen bölüm metinden silinir ki aynı sözcük iki kez okunmasın. */
const RULES: Rule[] = [
  ['(\\d{4})-(\\d{2})-(\\d{2})', ([, y = '', m = '', d = '']) => one(dayOrNull(y, m, d))],
  [
    '(\\d{1,2})[./](\\d{1,2})[./](20\\d\\d)',
    ([, d = '', m = '', y = '']) => one(dayOrNull(y, m, d)),
  ],
  [
    `(\\d{1,2}) (${MONTH})${CASE} (${YEAR})${CASE}`,
    ([, d = '', m, y = '']) => one(dayOrNull(y, String(monthIndex(m) + 1), d)),
  ],
  [
    `(?:son|last|past) (\\d{1,3}) (?:gun|days?)\\w*`,
    ([, count], today) => one({ dateFrom: addDays(today, 1 - Number(count)), dateTo: today }),
  ],
  [
    `${NEXT} (\\d{1,3}) (?:gun|days?)\\w*`,
    ([, count], today) => one({ dateFrom: today, dateTo: addDays(today, Number(count)) }),
  ],
  [
    `(\\d{1,3}) gun (?:icinde|icindeki)|(?:in|within) (\\d{1,3}) days?`,
    ([, tr, en], today) => one({ dateFrom: today, dateTo: addDays(today, Number(tr ?? en)) }),
  ],
  ['\\b(?:bugun|today)\\w*', (_, today) => one(day(today))],
  ['\\b(?:dun|yesterday)(?:ku)?\\b', (_, today) => one(day(addDays(today, -1)))],
  ['\\b(?:yarin|tomorrow)\\w*', (_, today) => one(day(addDays(today, 1)))],
  [
    `\\b(${PREVIOUS}|${THIS}|${NEXT}) (?:yil|sene|year)\\w* (${MONTH})${CASE}\\b(?: ay\\w*)?`,
    ([, when = '', name], today) => {
      const shift = new RegExp(PREVIOUS).test(when) ? -1 : new RegExp(NEXT).test(when) ? 1 : 0;
      return one(months(Number(today.slice(0, 4)) + shift, monthIndex(name), 1));
    },
  ],
  ...(
    [
      ['(?:hafta|week)', weekOf],
      ['(?:ay|month)', monthOf],
      ['(?:ceyrek|quarter)', quarterOf],
      ['(?:yil|sene|year)', yearOf],
    ] as const
  ).flatMap(([unit, read]): Rule[] =>
    (
      [
        [PREVIOUS, -1],
        [THIS, 0],
        [NEXT, 1],
      ] as const
    ).map(([when, shift]) => [`\\b${when} ${unit}\\w*`, (_, today) => one(read(today, shift))]),
  ),
  [
    `(${YEAR}) (${MONTH})${CASE}\\b(?: ay\\w*)?`,
    ([, year, name]) => one(months(Number(year), monthIndex(name), 1)),
  ],
  [
    `\\b(${MONTH})${CASE}(?: ay\\w*)? (${YEAR})${CASE}\\b(?: yil\\w*)?`,
    ([, name, year]) => one(months(Number(year), monthIndex(name), 1)),
  ],
  [
    `(${YEAR})(?: yili?n?)? ([1-4])\\.? ceyre\\w*|\\bq([1-4]) (${YEAR})`,
    ([, year, quarter, q, qYear]) =>
      one(months(Number(year ?? qYear), (Number(quarter ?? q) - 1) * 3, 3)),
  ],
  // Yılı söylenmeyen gün veya ay: gelmediyse hangi yıl olduğu bilinemez, iki seçenek de sunulur.
  [
    `\\b(\\d{1,2}) (${MONTH})${CASE}\\b`,
    ([, date = '', name], today) => {
      const year = Number(today.slice(0, 4));
      const read = (value: number) => dayOrNull(String(value), String(monthIndex(name) + 1), date);
      const current = read(year);
      return current && current.dateFrom <= today ? [current] : [read(year - 1), current];
    },
  ],
  [
    `\\b(${MONTH})${CASE}\\b(?: ay\\w*)?`,
    ([, name], today) => {
      const [year, index] = [Number(today.slice(0, 4)), monthIndex(name)];
      const current = months(year, index, 1);
      return current.dateFrom <= today ? [current] : [months(year - 1, index, 1), current];
    },
  ],
  [`\\b(${YEAR})${CASE}\\b(?: yil\\w*)?`, ([, year]) => one(months(Number(year), 0, 12))],
];

function dayOrNull(year: string, month: string, date: string): Period | null {
  const value = validDay(year, month, date);
  return value ? day(value) : null;
}

export interface PeriodReading {
  /** Birden çoksa hangisinin istendiği belirsizdir. */
  periods: Period[];
  /** Tarihe benzeyen ama geçersiz veya okunamayan bir ifade var ("31.02.2026"). */
  invalid: boolean;
  /** Tarih ifadeleri çıkarılmış metin. */
  rest: string;
}

/** `text` önceden `fold` ile sadeleştirilmiş olmalıdır. */
export function readPeriods(text: string, today: string): PeriodReading {
  const found: { index: number; periods: Period[] }[] = [];
  let invalid = false;
  let rest = text;
  for (const [pattern, read] of RULES) {
    rest = rest.replace(new RegExp(pattern, 'g'), (...args) => {
      const groups = args.slice(0, -2) as string[];
      const periods = read(groups, today).filter((period) => period !== null);
      if (periods.length === 0) invalid = true;
      found.push({ index: args.at(-2) as number, periods });
      // Uzunluk korunur; sonraki eşleşmelerin sırası kaymaz.
      return ' '.repeat((groups[0] ?? '').length);
    });
  }
  found.sort((a, b) => a.index - b.index);
  const [first, second] = found.map(({ periods }) => periods);
  const single = (periods: Period[] | undefined) =>
    periods?.length === 1 && periods[0]?.dateFrom === periods[0]?.dateTo ? periods[0] : undefined;
  const [start, end] = [single(first), single(second)];
  // İki gün bir aralıktır: "01.03.2026 - 15.03.2026".
  const periods =
    found.length === 2 && start && end && start.dateFrom <= end.dateTo
      ? [{ dateFrom: start.dateFrom, dateTo: end.dateTo }]
      : found.flatMap((item) => item.periods);
  const unique = new Map(periods.map((period) => [`${period.dateFrom}${period.dateTo}`, period]));
  // Okunamayan sayı bir tarihin parçası olabilir ("1-15 mart", "son 3 ay"); yok sayılmaz.
  if (/(?:^|[^\p{L}\p{N}])\d+(?![\p{L}\p{N}])/u.test(rest)) invalid = true;
  return { periods: [...unique.values()], invalid, rest };
}
