/**
 * The normalization profile: how a read form is proposed from a written form
 * where that is mechanical, and how read forms are folded for comparison.
 */

import { fold, greekLower, isAllCaps, type FoldOptions, defaultFold } from './fold.ts';
import type { Mark } from '../stream/items.ts';

export interface NormalizationProfile {
  language: string;
  fold: FoldOptions;
  /** Lowercase written forms that are entirely in capitals (majuscule scripts). */
  lowercaseCapitals: boolean;
  /** Place the final sigma when lowercasing Greek. */
  finalSigma: boolean;
  /** Use an abbreviation mark's expansion as the read form. */
  expandAbbreviations: boolean;
  /** Latin: `v` written for `u` and `j` for `i` are read as u and i. */
  latinUV: boolean;
}

export function defaultProfile(language: string): NormalizationProfile {
  const lang = language.toLowerCase().split('-')[0] ?? language;
  const greek = lang === 'grc' || lang === 'el';
  return {
    language,
    fold: defaultFold(language),
    lowercaseCapitals: true,
    finalSigma: greek,
    expandAbbreviations: true,
    latinUV: lang === 'la' || lang === 'lat',
  };
}

/** One profile per language, made once: the rules of a language never change. */
const profilesByLanguage = new Map<string, NormalizationProfile>();

/**
 * The spelling rules a word is read and compared by: the defaults of its own
 * language, or the general rules when it has none.
 */
export function languageProfile(lang: string | undefined): NormalizationProfile {
  const key = lang ?? '';
  let profile = profilesByLanguage.get(key);
  if (!profile) {
    profile = defaultProfile(key);
    profilesByLanguage.set(key, profile);
  }
  return profile;
}

/** The spelling rules of a token: those of its word's language. */
export function tokenProfile(token: { lang?: string }): NormalizationProfile {
  return languageProfile(token.lang);
}

/**
 * The read form the profile proposes for a written form, or undefined when
 * the written form stands as it is. Only mechanical steps: it never adds
 * accents, breathings or punctuation.
 */
export function proposeReadForm(
  form: string,
  marks: Mark[] | undefined,
  profile: NormalizationProfile,
): string | undefined {
  let out = form.normalize('NFC');
  if (profile.expandAbbreviations && marks) {
    const expansion = marks.find((m) => m.kind === 'abbr' && typeof m.attrs?.expan === 'string');
    if (expansion && (expansion.from === undefined || expansion.to === undefined)) {
      out = String(expansion.attrs!.expan);
    } else if (expansion) {
      const chars = Array.from(out);
      out =
        chars.slice(0, expansion.from).join('') +
        String(expansion.attrs!.expan) +
        chars.slice(expansion.to).join('');
    }
  }
  if (profile.lowercaseCapitals && isAllCaps(out)) {
    out = profile.finalSigma ? greekLower(out) : out.toLowerCase();
  }
  if (profile.latinUV)
    out = out.replace(/v/g, 'u').replace(/j/g, 'i').replace(/V/g, 'U').replace(/J/g, 'I');
  return out === form ? undefined : out;
}

/** Whether a written form and a read form agree once folded: the pair needs no checking. */
export function agreeUnderFold(form: string, norm: string, profile: NormalizationProfile): boolean {
  return (
    fold(form, { ...profile.fold, stripDiacritics: true }) ===
    fold(norm, { ...profile.fold, stripDiacritics: true })
  );
}

/**
 * A remembered written-to-read pair confirmed by an editor. One whose two
 * forms are the same says that the word reads as it is written, where another
 * read form had been remembered for it.
 */
export interface MemoryEntry {
  form: string;
  norm: string;
  count: number;
  /** The written form is an abbreviation, and the read form what it stands for. */
  abbreviation?: true;
}

/** The normalization memory of a transcription: for each written form the read form confirmed for it last, most used first. */
export class NormalizationMemory {
  private readonly entries = new Map<string, MemoryEntry>();

  constructor(entries: MemoryEntry[] = []) {
    for (const entry of entries) this.entries.set(entry.form, { ...entry });
  }

  /** Remember a pair, instead of any other for the written form. Whether it is an abbreviation is kept where nothing is said of it. */
  remember(form: string, norm: string, abbreviation?: boolean): void {
    const key = form.normalize('NFC');
    const existing = this.entries.get(key);
    const same = existing?.norm === norm ? existing : undefined;
    this.entries.set(key, {
      form: key,
      norm,
      count: (same?.count ?? 0) + 1,
      ...((abbreviation ?? same?.abbreviation) ? { abbreviation: true as const } : {}),
    });
  }

  forget(form: string): void {
    this.entries.delete(form.normalize('NFC'));
  }

  entry(form: string): MemoryEntry | undefined {
    return this.entries.get(form.normalize('NFC'));
  }

  propose(form: string): string | undefined {
    return this.entry(form)?.norm;
  }

  toJSON(): MemoryEntry[] {
    return [...this.entries.values()].sort((a, b) => b.count - a.count);
  }
}
