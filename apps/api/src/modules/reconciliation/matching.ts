import {
  type DocumentDirection,
  foldText,
  MATCH_DAY_TOLERANCE,
  money,
  type SuggestionReason,
  toMoneyString,
} from '@on-muhasebe/shared';

/** Puanlama saf işlevdir: aynı hareket ve aynı kayıtlar her zaman aynı öneriyi verir. */
export interface LineText {
  description: string;
  reference: string | null;
  counterIban: string | null;
}
export interface MatchLine extends LineText {
  transactionDate: string;
  amount: string;
}
export interface MatchCard {
  name: string;
  taxNumber: string | null;
  iban: string | null;
}
export interface MatchDocument {
  documentNo: string | null;
  documentDate: string;
  dueDate: string;
  openAmount: string;
}

const POINTS: Record<Exclude<SuggestionReason, 'RULE'>, number> = {
  AMOUNT: 50,
  DATE: 15,
  DOCUMENT_NO: 30,
  TAX_NUMBER: 30,
  IBAN: 30,
  NAME: 20,
};
/** Yalnızca adı geçen carinin her faturası önerilmesin. */
const MIN_SCORE = 45;
const MIN_DOCUMENT_NO = 5;
/** Pek çok unvanda geçen, kişiyi ayırt etmeyen kelimeler. */
const COMMON_WORDS = new Set(
  (
    'ltd limited sti sirketi sirket as anonim san sanayi tic ticaret ve ith ihr ithalat ihracat ' +
    'paz pazarlama ins insaat hizmetleri hizmet turizm gida tekstil dis ic'
  ).split(' '),
);
const DAY_MS = 24 * 60 * 60 * 1000;

export const dayDistance = (a: string, b: string) =>
  Math.abs(Date.parse(a) - Date.parse(b)) / DAY_MS;
export const directionOf = (amount: string): DocumentDirection =>
  money(amount).isPositive() ? 'OUTGOING' : 'INCOMING';

const squash = (text: string) => foldText(text).replace(/[^a-z0-9]/g, '');
const words = (text: string) =>
  foldText(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

export function matchesKeyword(description: string, keyword: string): boolean {
  return foldText(description).includes(foldText(keyword));
}

/** Hareketin cariye ait olduğunu gösteren en güçlü kanıt. */
export function cardEvidence(line: LineText, card: MatchCard): SuggestionReason | null {
  const text = `${line.description} ${line.reference ?? ''}`;
  if (card.iban) {
    const iban = card.iban.toLowerCase();
    if (line.counterIban === card.iban || squash(text).includes(iban)) return 'IBAN';
  }
  if (card.taxNumber && new RegExp(`(?<!\\d)${card.taxNumber}(?!\\d)`).test(text)) {
    return 'TAX_NUMBER';
  }
  const names = words(card.name).filter((word) => word.length >= 3 && !COMMON_WORDS.has(word));
  const wanted = names.slice(0, 2);
  // Tek kelimelik kısa ad ("Can") açıklamada rastlantıyla geçebilir.
  if (wanted.length === 0 || (wanted.length === 1 && (wanted[0] ?? '').length < 4)) return null;
  const present = new Set(words(text));
  return wanted.every((word) => present.has(word)) ? 'NAME' : null;
}

export function scoreDocument(
  line: MatchLine,
  document: MatchDocument,
  evidence: SuggestionReason | null,
): { score: number; reasons: SuggestionReason[]; amount: string } | null {
  const paid = money(line.amount).abs();
  const open = money(document.openAmount);
  const reasons: SuggestionReason[] = [];
  if (paid.eq(open)) reasons.push('AMOUNT');
  const { documentNo } = document;
  const number = documentNo ? squash(documentNo) : '';
  if (
    number.length >= MIN_DOCUMENT_NO &&
    squash(`${line.description} ${line.reference ?? ''}`).includes(number)
  ) {
    reasons.push('DOCUMENT_NO');
  }
  if (evidence) reasons.push(evidence);
  const distance = Math.min(
    dayDistance(line.transactionDate, document.dueDate),
    dayDistance(line.transactionDate, document.documentDate),
  );
  if (distance <= MATCH_DAY_TOLERANCE) reasons.push('DATE');
  const score = Math.min(
    reasons.reduce((total, reason) => total + (reason === 'RULE' ? 0 : POINTS[reason]), 0),
    100,
  );
  if (score < MIN_SCORE) return null;
  return { score, reasons, amount: toMoneyString(paid.lt(open) ? paid : open) };
}

/** Önceden girilmiş fişin tutarı birebir aynıdır; puanı yalnızca gün farkı düşürür. */
export const scoreEntry = (line: MatchLine, transactionDate: string) =>
  95 - 5 * dayDistance(line.transactionDate, transactionDate);
export const RULE_SCORE = 75;
