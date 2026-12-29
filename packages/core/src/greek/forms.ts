/**
 * Greek words for the analyser and the dictionaries: the key forms are
 * found by (their letters alone) and the morphological tags the analyses
 * carry (the nine positions of the Ancient Greek Dependency Treebank),
 * spelt out for a reader.
 */

/** A word's letters alone: lower case, no accents, breathings, diaeresis or iota subscript, no punctuation; a final sigma written ς. */
export function looseKey(word: string): string {
  let out = '';
  for (const ch of word.normalize('NFD').toLowerCase()) {
    if ((ch >= 'α' && ch <= 'ω') || ch === 'ϝ') out += ch;
  }
  return out.endsWith('σ') ? `${out.slice(0, -1)}ς` : out;
}

/** The accents and breathings of Greek letters, as signs of their own; the diaeresis is none of them. */
const ACCENTS = /[\u0300\u0301\u0313\u0314\u0342\u0343]/gu;

/**
 * Greek as it is written in capitals, large or small: without accents and
 * breathings, an iota subscript written beside its vowel, the diaeresis
 * kept. The case of the letters is left to whoever sets them. Letters of
 * other scripts keep what they have.
 */
export function asCapitals(text: string): string {
  return text
    .normalize('NFD')
    .replace(/(\p{Script=Greek})(\p{M}+)/gu, (_, letter: string, signs: string) => {
      const kept = signs.replace(ACCENTS, '');
      return letter + kept.replace(/\u0345/gu, '') + (kept.includes('\u0345') ? 'ι' : '');
    })
    .normalize('NFC');
}

/** A lemma as the dictionaries are keyed by it: NFC, trimmed, without a homograph number, in lower case. */
export function lemmaKey(lemma: string): string {
  return lemma.normalize('NFC').trim().replace(/\d+$/u, '').toLowerCase();
}

/** One analysis of a form: the form as accented, its lemma, its tag, and where it comes from. */
export interface Analysis {
  form: string;
  lemma: string;
  postag: string;
  source: 'treebank' | 'morpheus' | string;
}

/** The analyses packed as the forms table keeps them: a line each, tab-separated. */
export function parseAnalyses(packed: string): Analysis[] {
  const out: Analysis[] = [];
  for (const line of packed.split('\n')) {
    if (!line) continue;
    const [form = '', lemma = '', postag = '', source = ''] = line.split('\t');
    out.push({ form: form.normalize('NFC'), lemma: lemma.normalize('NFC'), postag, source });
  }
  return out;
}

const PARTS: Record<string, string> = {
  n: 'noun',
  v: 'verb',
  t: 'participle',
  a: 'adjective',
  d: 'adverb',
  l: 'article',
  g: 'particle',
  c: 'conjunction',
  r: 'preposition',
  p: 'pronoun',
  m: 'numeral',
  i: 'interjection',
  e: 'exclamation',
  u: 'punctuation',
  x: 'irregular',
};
const PERSONS: Record<string, string> = { '1': '1st person', '2': '2nd person', '3': '3rd person' };
const NUMBERS: Record<string, string> = { s: 'singular', p: 'plural', d: 'dual' };
const TENSES: Record<string, string> = {
  p: 'present',
  i: 'imperfect',
  r: 'perfect',
  l: 'pluperfect',
  t: 'future perfect',
  f: 'future',
  a: 'aorist',
};
const MOODS: Record<string, string> = {
  i: 'indicative',
  s: 'subjunctive',
  o: 'optative',
  n: 'infinitive',
  m: 'imperative',
  p: 'participle',
  d: 'gerund',
  g: 'gerundive',
};
const VOICES: Record<string, string> = {
  a: 'active',
  p: 'passive',
  m: 'middle',
  e: 'middle or passive',
};
const GENDERS: Record<string, string> = { m: 'masculine', f: 'feminine', n: 'neuter', c: 'common' };
const CASES: Record<string, string> = {
  n: 'nominative',
  g: 'genitive',
  d: 'dative',
  a: 'accusative',
  v: 'vocative',
  l: 'locative',
};
const DEGREES: Record<string, string> = { p: 'positive', c: 'comparative', s: 'superlative' };

/** A morphological tag spelt out: "verb, 3rd person singular imperfect indicative active". */
export function describePostag(postag: string): string {
  const at = (i: number) => postag[i] ?? '-';
  const part = PARTS[at(0)] ?? '';
  const features = [
    PERSONS[at(1)],
    NUMBERS[at(2)],
    TENSES[at(3)],
    MOODS[at(4)],
    VOICES[at(5)],
    GENDERS[at(6)],
    CASES[at(7)],
    DEGREES[at(8)],
  ].filter((f): f is string => !!f);
  return [part, features.join(' ')].filter((x) => x !== '').join(', ');
}

/** The part of speech of a tag, by its first position. */
export function partOfSpeech(postag: string): string | null {
  return PARTS[postag[0] ?? ''] ?? null;
}
