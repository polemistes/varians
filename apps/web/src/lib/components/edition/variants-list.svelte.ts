/**
 * The tab Variants of the edition editor: what is searched and chosen in it,
 * which entries are ticked, and the judging of them together. It is kept
 * while another tab is shown. The readings of the whole text are the host's,
 * asked for when the tab is first opened.
 */
import { LongListPlace } from '$lib/components/ui';
import {
  LONGEST_SITE_KEY,
  nameOfVariant,
  type ActTakenBack,
  type JudgedVariant,
  type Judgement,
  type JudgementAct,
} from '$lib/edition/judgements';
import {
  EVERY_VARIANT_TO_REVIEW,
  judgedVariant,
  type VariantEntry,
  type VariantFilter,
} from '$lib/edition/variant-list';
import { editor } from '$lib/strings/editor';

const s = editor.variants;

/** What is now said of a variant, where something is. */
export type Judged = JudgedVariant & { reviewed?: boolean; minor?: boolean };

export interface VariantsListHost {
  editionId: string;
  /** Take in what is now said of some variants. */
  judged(states: readonly Judged[]): void;
}

export class VariantsList {
  filter = $state<VariantFilter>({ ...EVERY_VARIANT_TO_REVIEW });
  /** The entries ticked, by id: always among those listed. */
  ticked = $state.raw<ReadonlySet<string>>(new Set());
  /** What the last act did, and the act, while it can be taken back. */
  message = $state.raw<{ text: string; act: JudgementAct | null } | null>(null);
  readonly place = new LongListPlace();
  private busy = false;

  constructor(private readonly host: VariantsListHost) {}

  tick(id: string, on: boolean): void {
    const next = new Set(this.ticked);
    if (on) next.add(id);
    else next.delete(id);
    this.ticked = next;
  }

  /** Tick all that are listed, or none. */
  tickAll(listed: readonly VariantEntry[], on: boolean): void {
    this.ticked = new Set(on ? listed.map((entry) => entry.id) : []);
  }

  /** A tick goes with its entry: what is no longer listed is not ticked, so that nothing out of sight is judged. */
  keepTicksOf(listed: readonly VariantEntry[]): void {
    if (this.ticked.size === 0) return;
    const here = listed.filter((entry) => this.ticked.has(entry.id)).map((entry) => entry.id);
    if (here.length !== this.ticked.size) this.ticked = new Set(here);
  }

  /** Keep the text at the entries ticked: they are reviewed. */
  keep(entries: readonly VariantEntry[]): Promise<void> {
    return this.judge(
      entries,
      'reviewed',
      entries.filter((entry) => !entry.reviewed),
    );
  }

  /** Mark the entries ticked minor; where all of them are, take the mark back, as the band's button does with one. */
  minor(entries: readonly VariantEntry[]): Promise<void> {
    const others = entries.filter((entry) => !entry.ref.site.minor);
    return others.length > 0 || entries.length === 0
      ? this.judge(entries, 'minor', others)
      : this.judge(entries, 'notMinor', entries);
  }

  private async judge(
    ticked: readonly VariantEntry[],
    judgement: Judgement,
    changing: readonly VariantEntry[],
  ): Promise<void> {
    if (this.busy) return;
    if (ticked.length === 0 || changing.length === 0) {
      this.message = { text: ticked.length ? s.already : s.noneTicked, act: null };
      return;
    }
    const all = changing.map((entry) => judgedVariant(entry.ref.outline, entry.ref.site));
    const variants = all.filter((variant) => variant.siteKey.length <= LONGEST_SITE_KEY);
    const tooLong = all.length - variants.length;
    this.busy = true;
    try {
      const act = variants.length
        ? await this.ask<JudgementAct>('POST', { judgement, variants })
        : null;
      // Those another has judged so meanwhile are so too, and are not this act's to take back.
      this.host.judged(variants.map((variant) => ({ ...variant, ...said(judgement) })));
      this.ticked = new Set();
      const n = act?.changed.length ?? 0;
      const telling = { reviewed: s.kept, minor: s.markedMinor, notMinor: s.notMinor }[judgement];
      const texts: string[] = [];
      if (n) texts.push(telling(n));
      if (tooLong) texts.push(s.tooLong(tooLong));
      if (!texts.length) texts.push(s.already);
      this.message = { text: texts.join('; '), act: n ? act : null };
    } catch {
      this.message = { text: s.notJudged, act: null };
    } finally {
      this.busy = false;
    }
  }

  /** Take back the act the message tells of, whole and nothing else; what has been judged since is left, and said to be. */
  async undo(): Promise<void> {
    const act = this.message?.act;
    if (!act || this.busy) return;
    this.busy = true;
    try {
      const { left } = await this.ask<ActTakenBack>('DELETE', act);
      const since = new Set(left.map(nameOfVariant));
      const back = act.changed.filter((variant) => !since.has(nameOfVariant(variant)));
      this.host.judged([
        ...back.map((variant) => ({ ...variant, ...said(act.judgement, false) })),
        ...left,
      ]);
      const undone = s.undone(back.length);
      this.message = {
        text: left.length ? `${undone}; ${s.left(left.length)}` : undone,
        act: null,
      };
    } catch {
      this.message = { text: s.notUndone, act };
    } finally {
      this.busy = false;
    }
  }

  private async ask<T>(method: 'POST' | 'DELETE', body: unknown): Promise<T> {
    const response = await fetch(`/api/editions/${this.host.editionId}/judgements`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(response.statusText);
    return (await response.json()) as T;
  }
}

/** What a judgement says of a variant, or said before it was taken back. */
function said(judgement: Judgement, holds = true): Omit<Judged, keyof JudgedVariant> {
  if (judgement === 'reviewed') return { reviewed: holds };
  return { minor: (judgement === 'minor') === holds };
}
