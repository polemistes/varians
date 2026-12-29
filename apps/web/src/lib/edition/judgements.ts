/**
 * Judgements on many variants at once, as the page and the server speak of
 * them: what is judged, of which variants, and what comes back.
 */

/** That variants are reviewed (the text is kept), that they are minor, or that they no longer are. */
export type Judgement = 'reviewed' | 'minor' | 'notMinor';

/** A variant as a judgement on it is kept: under the segment it stands in and its key. */
export interface JudgedVariant {
  segmentId: string;
  siteKey: string;
}

/** The one name of a variant, to know it by among others. */
export function nameOfVariant({ segmentId, siteKey }: JudgedVariant): string {
  return `${segmentId} ${siteKey}`;
}

/** The longest key a judgement can be kept under: that of a variant over more than some seventy words is longer. */
export const LONGEST_SITE_KEY = 2000;

/** How many variants one request may judge. */
export const MOST_JUDGED = 50_000;

/** An act done: when, by which it is known, and the variants it changed. Those that were judged so already are not among them. */
export interface JudgementAct {
  judgement: Judgement;
  at: string;
  changed: JudgedVariant[];
}

/** What is said of a variant now. */
export interface VariantState extends JudgedVariant {
  reviewed: boolean;
  minor: boolean;
}

/** An act taken back: the variants that have been judged since, which are left as they are, with what is said of them now. */
export interface ActTakenBack {
  left: VariantState[];
}
