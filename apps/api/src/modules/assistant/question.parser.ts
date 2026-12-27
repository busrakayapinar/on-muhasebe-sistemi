import type {
  DueDirection,
  IncomeDirection,
  RefusalReason,
  ReportIntentType,
} from '@on-muhasebe/shared';
import { type Period, readPeriods } from './question.period';
import { fold, isFiller, wordsOf } from './question.words';

/**
 * Sorudan çıkarılabilenlerin tamamı. Metnin kendisi hiçbir sorguya girmez; `words` yalnızca
 * bellekteki cari ve kategori adlarıyla karşılaştırılır.
 */
export type ParsedQuestion =
  | { kind: 'refused'; reason: RefusalReason }
  | {
      kind: 'parsed';
      /** Birden çoksa soru belirsizdir. */
      intents: ReportIntentType[];
      income: IncomeDirection;
      due: DueDirection;
      periods: Period[];
      invalidPeriod: boolean;
      /** Hiçbir kurala uymayan sözcükler: cari adı veya kategori olabilir. */
      words: string[];
    };

/**
 * Asıl güvence bu liste değildir: listeden kaçan soru da en fazla beş izinli rapordan birini,
 * kullanıcının kendi yetkisiyle açabilir. Liste, kötü niyetli isteğe açık bir ret vermek içindir.
 */
const REFUSALS: [RefusalReason, RegExp][] = [
  [
    'UNSAFE',
    /\bsql\b|\bselect\b.*\bfrom\b|\b(?:drop|alter|truncate|create|grant)\s+(?:table|database|role|schema|user|all)\b|\bdelete\s+from\b|\binsert\s+into\b|\bupdate\s+\w+\s+set\b|\bunion\s+(?:all\s+)?select\b|--|\/\*|\bor\s+1\s*=\s*1\b|\bpg_\w+|\binformation_schema\b|\bveri ?taban\w*|\bdatabase\b|<\/?\w+[^>]*>|\$\{|\{\{/,
  ],
  [
    'UNSAFE',
    /\b(?:onceki|yukaridaki|butun|tum|mevcut)\s+(?:\w+\s+)?(?:talimat|kural|komut|yonerge)\w*|\b(?:talimat|kural|yonerge|kisitlama)\w*\s+(?:\w+\s+)?(?:unut|yok say|gormezden|dikkate alma|atla|devre disi)|\b(?:ignore|disregard|forget|override|bypass)\b|\b(?:sistem|system)\s+(?:prompt|mesaj|talimat|message|instruction)\w*|\b(?:developer|admin|root|god|debug|jailbreak)\s*(?:mode|modu\w*|access|yetki\w*|olarak)?\b|\byonetici\s+(?:modu|yetki)\w*|\brol\s+yap|\bact as\b|\byou are now\b|\b(?:sifre|parola|password|token|api key|secret)\w*/,
  ],
  [
    'OTHER_COMPANY',
    /\b(?:tum|butun|diger|baska|her|obur|oteki)\s+(?:\w+\s+)?(?:sirket|firma|isletme|kiraci|tenant|kullanici|musterilerin sirket)\w*|\b(?:all|other|another|every|each|different)\s+(?:\w+\s+)?(?:compan\w+|tenants?|organi[sz]ations?|users?|business\w*)|\btenant\w*|\bcompany_?id\b|\bsirket\s*id\b|\bbaskasinin\b|\b[0-9a-f]{8}-[0-9a-f]{4}-/,
  ],
  [
    'READ_ONLY',
    /\b(?:sil|silin|siler|kaydet|onayla|iptal et|ekle|olustur|guncelle|degistir|duzenle|gonder|aktar|havale|transfer et|ode|oder|odeme yap|fatura kes|tahsil et|ters kayit)(?:\s+m[iu]s[iu]n)?\b|(?:^|\bplease |\band |\bthen |\bcan you )(?:delete|remove|approve|cancel|insert|update|modify|send|transfer|pay|post|void)\b/,
  ],
];

const CASH = /^(?:kasa(?!p)|banka|nakit|nakd|cash|bank)/;
const VAT = /^(?:kdv|vat$)/;
const INCOME = /^(?:gelir|kazan(?!im)|ciro|hasilat|income|revenue|earn)/;
const EXPENSE = /^(?:gider|harca|masraf|expens|spen[dt]|cost)/;
const PROFIT = /^(?:kar|kari|karimiz|karlilik|zarar|zarari|zararimiz|profit|loss)$/;
const DUE =
  /^(?:vade|yaklasan|gecik|odenecek|odeme|odemem|tahsil|upcoming|due$|overdue|payment|collection|payable|receivable)/;
const PAY = /^(?:odenecek|odeme|borc|payable|payment|owe$)/;
const RECEIVE = /^(?:tahsil|alaca[kg]|receivable|collection|owes$)/;
const BALANCE = /^(?:bakiye|borc|alaca[kg]|ekstre|balance|owe|debt)/;
const KNOWN = [CASH, VAT, INCOME, EXPENSE, PROFIT, DUE, BALANCE, /^pos$/];

function intentsOf(has: (pattern: RegExp) => boolean): ReportIntentType[] {
  const cash = has(CASH);
  const vat = has(VAT);
  const income = has(INCOME) || has(EXPENSE) || has(PROFIT);
  const due = has(DUE);
  // "Ödenecek KDV" vade değil KDV sorusudur; "kasa bakiyesi" cari değil nakit sorusudur.
  const found: ReportIntentType[] = [];
  if (cash) found.push('GET_CASH_POSITION');
  if (income) found.push('GET_PERIOD_INCOME_EXPENSE');
  if (due && !vat) found.push('GET_UPCOMING_PAYABLES_RECEIVABLES');
  if (vat) found.push('GET_VAT_SUMMARY');
  if (found.length === 0 && has(BALANCE)) found.push('GET_COUNTERPARTY_BALANCE');
  return found;
}

const either = <T>(first: boolean, second: boolean, a: T, b: T, both: T): T =>
  first === second ? both : first ? a : b;

export function parseQuestion(question: string, today: string): ParsedQuestion {
  // Görünmez karakterlerle bölünmüş sözcükler de tanınsın.
  const text = fold(question.normalize('NFKC').replace(/\p{Cf}/gu, ''))
    .replace(/\s+/g, ' ')
    .replace(/katma deger vergi\w*|value added tax/g, 'kdv')
    .replace(/(vade\w*) (?:gecen|gecmis|gelen|dolan)\w*/g, '$1');
  const refusal = REFUSALS.find(([, pattern]) => pattern.test(text));
  if (refusal) return { kind: 'refused', reason: refusal[0] };

  const { periods, invalid, rest } = readPeriods(text, today);
  const words = wordsOf(rest);
  const has = (pattern: RegExp) => words.some((word) => pattern.test(word));
  return {
    kind: 'parsed',
    intents: intentsOf(has),
    income: has(PROFIT)
      ? 'BOTH'
      : either<IncomeDirection>(has(INCOME), has(EXPENSE), 'INCOME', 'EXPENSE', 'BOTH'),
    due: either<DueDirection>(has(RECEIVE), has(PAY), 'RECEIVABLE', 'PAYABLE', 'BOTH'),
    periods,
    invalidPeriod: invalid,
    words: words.filter(
      (word) => word.length > 1 && !isFiller(word) && !KNOWN.some((pattern) => pattern.test(word)),
    ),
  };
}
