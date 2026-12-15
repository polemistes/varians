/**
 * Language… in an editor's host (the workbench, the edition editor): the
 * window that gives the selected words, else every word of the text, a
 * language, or takes theirs away. What it acts on is read when it opens.
 */

import type { Id, Op, Stream } from '@varians/core';
import { languageOps, languagesInOrder, sharedLanguage, wordIds } from '$lib/editor/language';

export interface LanguageHost {
  /** The host's whole text. */
  stream(): Stream;
  /** The words selected as a range; none when there is only a caret. */
  selected(): Id[];
  /** Apply the operations as one change, undone like typing where the text is edited. */
  apply(ops: Op[]): void;
  /** Back to the text. */
  focus(): void;
}

export class EditorLanguage {
  /** The window is open. */
  open = $state(false);
  /** The words it acts on, as it opened. */
  words = $state.raw<Id[]>([]);
  /** Whether those are the words selected, not the whole text. */
  selection = $state(false);
  /** The languages already in the text, in the order they first occur. */
  inText = $state.raw<string[]>([]);
  /** The language the words share; null where none has one, undefined where they differ. */
  current = $state<string | null | undefined>(undefined);

  private readonly host: LanguageHost;

  constructor(host: LanguageHost) {
    this.host = host;
  }

  /** Open the window for the selected words, else for every word of the text. */
  show(): void {
    const stream = this.host.stream();
    const selected = this.host.selected();
    this.selection = selected.length > 0;
    this.words = this.selection ? selected : wordIds(stream);
    this.inText = languagesInOrder(stream.items);
    this.current = sharedLanguage(stream, this.words);
    this.open = true;
  }

  /** A language chosen, or none: the words take it. */
  choose(lang: string | null): void {
    const ops = languageOps(this.host.stream(), this.words, lang);
    if (ops.length) this.host.apply(ops);
    this.focus();
  }

  /** Back to the text, once the window has let go of the focus. */
  focus(): void {
    setTimeout(() => this.host.focus(), 0);
  }
}
