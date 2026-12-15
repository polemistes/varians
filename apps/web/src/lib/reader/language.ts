/**
 * The languages of a text in the reader: a word may carry its own
 * (docs/design.md, section 3.3).
 */

/** Whether a language tag names Greek, ancient or modern: the dictionary is offered for Greek words. */
export function isGreek(lang: string | null | undefined): boolean {
  const primary = lang?.toLowerCase().split('-')[0];
  return primary === 'grc' || primary === 'el';
}

const GREEK_LETTER = /\p{Script=Greek}/u;

/**
 * Whether the dictionary is offered for a word: one in Greek, or one
 * without a language that is written in Greek letters, so that a text
 * nobody gave a language keeps the dictionary.
 */
export function offersDictionary(word: { lang?: string | undefined; form: string }): boolean {
  return word.lang === undefined ? GREEK_LETTER.test(word.form) : isGreek(word.lang);
}
