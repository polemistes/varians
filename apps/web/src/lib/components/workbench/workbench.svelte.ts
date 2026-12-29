/**
 * The workbench's state on the client: the stream and its save session, the
 * view (form, page, selection), the segment labels, the normalization memory
 * and the zones of the pages seen. Components read it and call its methods;
 * the editor reports through `editorOps` and `editorSelection`.
 */

import { untrack } from 'svelte';
import type { WitnessHand } from '@varians/db';
import {
  acceptProposals,
  applyOps,
  insertIntoPage,
  moveToPage,
  repairSegmentStartsFrom,
  segmentAt,
  type Item,
  type SegmentStart,
  type Unit,
  segmentUnits,
  segmentRuns,
  isBreak,
  isToken,
  isUnassigned,
  newId,
  NormalizationMemory,
  proposeNorms,
  type Id,
  type Level,
  type MemoryEntry,
  type Obj,
  type Op,
  type Proposal,
  type Scheme,
  type Stream,
  type Token,
  type Word,
  type ZoneGeometry,
  words,
} from '@varians/core';
import { DEFAULT_MAX_UPLOAD_BYTES } from '$lib/components/pages/files';
import type { PageView, WitnessPagesData } from '$lib/components/pages/types';
import {
  abbreviationOf,
  abbreviationOp,
  noAbbreviationOp,
  type Abbreviation,
} from '$lib/editor/abbreviation';
import {
  correctionOf,
  correctionOps,
  type CorrectedWords,
  type CorrectionWords,
} from '$lib/editor/correction';
import type { CutRecord, EditorApi } from '$lib/editor/editor';
import { EditorLanguage } from '$lib/components/editor/language.svelte';
import { pageView } from '$lib/editor/page';
import {
  caseOps,
  nextWord,
  normalizeWord,
  removeMarksOps,
  setTextOp,
  takeForms,
  textOf,
  type AnalysisLike,
  type FormField,
  type FormOption,
  type MarkKind,
} from '$lib/workbench/diacritics';
import { DocumentSession, fetchTransport } from '$lib/editor/session';
import type { FacsimileSource } from '$lib/facsimile/types';
import { firstImported } from '$lib/workbench/importing';
import { viewKey } from '$lib/workbench/keys';
import { unmappedTokens, type ZoneLike } from '$lib/workbench/mapping';
import {
  autoConfirmOps,
  confirmTokens,
  distinctPairs,
  keepReadForms,
  typedReadForms,
  uncheckedIn,
  wordsGone,
  worthRemembering,
  type FormPair,
} from '$lib/workbench/normalization';
import {
  hasUnplacedText,
  initialView,
  neighbours,
  nextPageWithoutText,
  pageGoingOn,
  pageOf,
  pagesWithText,
  settleView,
  UNPLACED,
  viewOrder,
  WHOLE,
  wordsUnplaced,
  type WitnessPage,
} from '$lib/workbench/pages';
import type { SegmentInfo } from '$lib/workbench/segments';
import {
  allUnassigned,
  cutApart,
  stillOut,
  takenOut,
  unassignOps,
  wholeWords,
  writtenAlike,
  type TakenOut,
  type WordPlace,
} from '$lib/workbench/unassigned';
import { lineCount } from '$lib/workbench/view';
import { workbench as t } from '$lib/strings/workbench';

export interface WorkbenchPage extends WitnessPage {
  width: number | null;
  height: number | null;
  source: FacsimileSource | null;
  /** An image to read lines from: the uploaded file, or a IIIF image service. */
  image: { kind: 'file' | 'iiif'; url: string } | null;
}

export interface WorkbenchWork {
  id: string;
  slug: string;
  title: string;
  levels: Level[];
}

/** A work of the registry as the Work field offers it. */
export interface RegistryWork {
  id: string;
  title: string;
  author: string | null;
}

export interface WorkbenchInput {
  transcription: {
    id: string;
    name: string;
    version: number;
    content: Stream;
    keepsWrittenForm: boolean;
    displayAsWritten: boolean;
    memory: MemoryEntry[];
    description?: string | null;
    sources: string | null;
    rightsNote: string | null;
    licence?: string | null;
    installationLicence?: string;
  };
  witness: {
    id: string;
    slug: string;
    siglum: string;
    name: string;
    hands: WitnessHand[];
  };
  pages: WorkbenchPage[];
  works: WorkbenchWork[];
  /** Every work of the registry, by title, offered where text is assigned. */
  registry?: RegistryWork[];
  segments: Record<string, SegmentInfo>;
  canEdit: boolean;
  canDelete: boolean;
  canMaintainWitness: boolean;
  /** The largest image file the server takes for a page. */
  maxUploadBytes?: number;
}

export interface Zone extends ZoneLike {
  pageId: string;
  geometry: ZoneGeometry;
}

export type Form = 'written' | 'read';

/** How long after the last keystroke the workbench does its own follow-up (memory, check marks). */
const IDLE_MS = 1500;

/** What a cut took, kept so that pasting it again moves the words instead of making new ones (C6). */
interface CutWords {
  items: Item[];
  text: string;
  /** The segment the first word belonged to by flow, which a start of its own may not say. */
  firstSegment: SegmentStart | null;
  /** The page the words stood on. */
  page: string | null;
}

/** A word that was unassigned, or assigned again: the words written alike are offered the same. */
export interface AlikeWords {
  form: string;
  tokenIds: Id[];
  unassign: boolean;
}

/** A passing message of the status line, with the view it can show, or the words. */
export interface WorkbenchNotice {
  text: string;
  view: string | null;
  alike?: AlikeWords;
}

const sameText = (a: string, b: string) =>
  a.replace(/\r\n?/gu, '\n') === b.replace(/\r\n?/gu, '\n');

export class Workbench {
  readonly id: string;
  readonly witness: WorkbenchInput['witness'];
  readonly canEdit: boolean;
  readonly canDelete: boolean;
  readonly canMaintainWitness: boolean;
  readonly maxUploadBytes: number;

  // What the server knows
  name = $state('');
  /** What readers are told of the transcription: what is transcribed, and what is left out. */
  description = $state<string | null>(null);
  /** What the transcription rests on, and its rightsNote, as its maker states them. */
  sources = $state<string | null>(null);
  rightsNote = $state<string | null>(null);
  /** The licence fixed at publication, and the installation's. */
  licence = $state<string | null>(null);
  installationLicence = $state('');
  keepsWrittenForm = $state(false);
  displayAsWritten = $state(false);
  pages = $state.raw<WorkbenchPage[]>([]);
  /** The pages as the Pages tab shows them, with thumbnails and what refers to them; loaded when the tab asks. */
  pageViews = $state.raw<PageView[] | null>(null);
  /**
   * The works the workbench knows: those the text is assigned to, in the
   * order they first occur in it, then any chosen during this visit where
   * text is assigned.
   */
  works = $state.raw<WorkbenchWork[]>([]);
  /** Every work of the registry, by title: any may be chosen where text is assigned. */
  registry = $state.raw<RegistryWork[]>([]);
  /**
   * The work chosen last in this visit where text is assigned, proposed
   * there for the rest of the visit; stored nowhere. Null until one is
   * chosen: then the work of the segment before is proposed, else the first
   * the text is assigned to.
   */
  workId = $state<string | null>(null);
  segments = $state.raw<Record<string, SegmentInfo>>({});

  // The document
  stream = $state.raw<Stream>({ items: [] });
  version = $state(0);
  pending = $state(0);
  saving = $state(false);
  saveError = $state<string | null>(null);
  /** Local changes set aside at the last conflict. */
  setAside = $state.raw<Op[] | null>(null);
  /**
   * Counts the times the whole document was replaced from the server (an
   * import, a revert in the history): the editor is made anew then, so that
   * its undo history, which belongs to the old text, goes with it.
   */
  generation = $state(0);

  // The view
  form = $state<Form>('read');
  /** The view asked for: `'unplaced'`, a page id, or `'whole'`. */
  requestedView = $state<string | null>(null);
  /** In Staging: the page the facsimile shows, chosen in its own chooser; null for the proposed page. */
  facsimileChoice = $state<string | null>(null);
  /** A passing message of the status line. */
  notice = $state.raw<WorkbenchNotice | null>(null);
  selection = $state.raw<{ ids: Id[]; caret: Id | null }>({ ids: [], caret: null });
  api = $state.raw<EditorApi | null>(null);
  hoveredToken = $state<Id | null>(null);
  /** Text is selected in the editor (not only a caret in a word). */
  hasRange = $state(false);
  /** Tokens lit from outside the text: the words of a zone under the pointer. */
  litTokens = $state.raw<Id[]>([]);
  /** Light the words of the page that have no zone. */
  showUnmapped = $state(false);
  /** The thing in the text, no word, whose window is open; `fresh` for a note to be put in at the caret. */
  objectAsked = $state.raw<{ obj: Obj; fresh: boolean } | null>(null);
  /** The word to put the caret before once the editor shows it: the first of a text just imported. */
  wordToShow = $state<Id | null>(null);
  /** The selection toolbar asked to map the selected words: the facsimile takes the request once. */
  mapRequested = $state(false);
  /**
   * Language…: the selected words, else every word of the transcript, take
   * a language, as one change the editor's history takes back where the
   * text is edited (a page); in the whole text, which is read only, it is
   * saved as the other tools' changes are.
   */
  readonly language = new EditorLanguage({
    stream: () => this.stream,
    selected: () => (this.api?.hasRange() ? this.api.selectedTokens() : []),
    apply: (ops) => {
      if (this.view === WHOLE || !this.api?.applyWhole(ops)) this.apply(ops);
    },
    focus: () => this.api?.focus(),
  });

  // Zones of the pages seen, by page id
  zones = $state.raw<Record<string, Zone[]>>({});

  // Normalization memory, with a counter so that what reads it is recomputed
  private memory: NormalizationMemory;
  private memoryTick = $state(0);
  private memoryQueue: Promise<void> = Promise.resolve();
  /** How many changes of the memory the server has not answered yet. */
  private memoryWaiting = 0;
  /** What was typed for a word last and is remembered, with what was remembered for its form before: undoing the typing brings that back. */
  private learnt = new Map<Id, { pair: FormPair; before: MemoryEntry | undefined }>();

  private session: DocumentSession | null = null;
  private typed = new Map<Id, FormPair>();
  private typedTimer: ReturnType<typeof setTimeout> | null = null;
  private recheck = new Set<Id>();
  private zoneLoads = new Map<string, Promise<void>>();
  /** The labels of every page seen, so that a page removed meanwhile still has its label while the text catches up. */
  private seenLabels = $state.raw<Record<string, string>>({});
  private cutWords: CutWords | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(input: WorkbenchInput) {
    this.id = input.transcription.id;
    this.witness = input.witness;
    this.canEdit = input.canEdit;
    this.canDelete = input.canDelete;
    this.canMaintainWitness = input.canMaintainWitness;
    this.maxUploadBytes = input.maxUploadBytes ?? DEFAULT_MAX_UPLOAD_BYTES;
    this.description = input.transcription.description ?? null;
    this.sources = input.transcription.sources;
    this.rightsNote = input.transcription.rightsNote;
    this.licence = input.transcription.licence ?? null;
    this.installationLicence = input.transcription.installationLicence ?? '';
    this.name = input.transcription.name;
    this.keepsWrittenForm = input.transcription.keepsWrittenForm;
    this.displayAsWritten = input.transcription.displayAsWritten;
    this.pages = input.pages;
    this.works = input.works;
    this.registry = input.registry ?? [];
    this.segments = input.segments;
    this.stream = input.transcription.content;
    this.version = input.transcription.version;
    this.memory = new NormalizationMemory(input.transcription.memory);
    this.form = input.transcription.keepsWrittenForm ? 'written' : 'read';
    this.requestedView = initialView(this.stream, this.pages);
  }

  /** The view last shown of this transcript in this browser, when it still exists (C2). */
  restoreView(): void {
    let remembered: string | null = null;
    try {
      remembered = localStorage.getItem(viewKey(this.id));
    } catch {
      return;
    }
    if (!remembered || settleView(remembered, this.stream, this.pages) !== remembered) return;
    // Staging left empty since, while pages have text: the text has been placed, and the transcript opens where it is.
    if (
      remembered === UNPLACED &&
      !hasUnplacedText(this.stream) &&
      pagesWithText(this.stream).size > 0
    )
      return;
    this.requestedView = remembered;
  }

  /** Remember the view shown, for the next opening; a witness without pages has only its text to show. */
  rememberView(): void {
    if (this.pages.length === 0) return;
    try {
      localStorage.setItem(viewKey(this.id), this.view);
    } catch {
      // The browser keeps nothing; the next opening starts from the text.
    }
  }

  // Derived

  readonly pageLabels = $derived({
    ...this.seenLabels,
    ...Object.fromEntries(this.pages.map((p) => [p.id, p.label])),
  });
  readonly pageOrder = $derived(this.pages.map((p) => p.id));
  readonly segmentLabels = $derived(
    Object.fromEntries(Object.entries(this.segments).map(([id, s]) => [id, s.label])),
  );
  /** The pages of the witness with text in this transcript, with their words and lines. */
  readonly textOnPages = $derived(pagesWithText(this.stream));
  /** Words on no page. */
  readonly unplacedWords = $derived(wordsUnplaced(this.stream));
  /** The view shown: the requested one when it is still valid. */
  readonly view = $derived(settleView(this.requestedView, this.stream, this.pages));
  /** What the editor shows: a page id, `'unplaced'`, or null for the whole text. */
  readonly page = $derived(this.view === WHOLE ? null : this.view);
  /** Words can be mapped to the image in a page's own view only. */
  readonly onPage = $derived(this.view !== WHOLE && this.view !== UNPLACED);
  /**
   * The page Move to Page… proposes (C5): in Staging, the page the
   * facsimile shows (chosen, else the first page without text); on a page,
   * the next page without text, on to which its text goes.
   */
  readonly proposedPage = $derived.by(() => {
    if (this.view === WHOLE) return null;
    if (this.view === UNPLACED) {
      const chosen = this.facsimileChoice;
      if (chosen && this.pages.some((p) => p.id === chosen)) return chosen;
      return nextPageWithoutText(this.pages, this.stream) ?? this.pages[0]?.id ?? null;
    }
    return pageGoingOn(this.pages, this.stream, this.view);
  });
  /** The witness page the facsimile shows: the page shown, in Staging the proposed one, in the whole text the caret's. */
  readonly pageId = $derived.by(() => {
    if (this.view === UNPLACED) return this.proposedPage;
    if (this.view === WHOLE) {
      const caret = this.selection.caret;
      const at = caret ? pageOf(this.stream, caret) : null;
      return at && at !== UNPLACED ? at : null;
    }
    return this.view;
  });
  readonly witnessPage = $derived(this.pages.find((p) => p.id === this.pageId) ?? null);
  readonly pageLabel = $derived(
    this.view === WHOLE
      ? t.pages.whole
      : this.view === UNPLACED
        ? t.pages.unplaced
        : (this.pages.find((p) => p.id === this.view)?.label ?? ''),
  );
  readonly pageStream = $derived(pageView(this.stream, this.page, this.pageOrder).stream);
  /** The text of the page the facsimile shows. */
  readonly facsimileStream = $derived(
    this.onPage
      ? this.pageStream
      : this.pageId
        ? pageView(this.stream, this.pageId, this.pageOrder).stream
        : { items: [] },
  );
  readonly neighbours = $derived(neighbours(this.view, viewOrder(this.pages)));
  readonly editorForm = $derived<Form>(this.keepsWrittenForm ? this.form : 'written');
  readonly otherForm = $derived<Form>(this.editorForm === 'written' ? 'read' : 'written');
  readonly lines = $derived(lineCount(this.pageStream));
  readonly unchecked = $derived(this.keepsWrittenForm ? uncheckedIn(this.pageStream).length : 0);
  readonly proposals = $derived.by(() => {
    void this.memoryTick;
    // Each word by the spelling rules of its own language.
    return this.keepsWrittenForm ? proposeNorms(this.pageStream, undefined, this.memory) : [];
  });
  readonly pageZones = $derived(this.pageId ? (this.zones[this.pageId] ?? null) : null);
  readonly unmapped = $derived(
    this.pageZones && this.witnessPage?.source
      ? unmappedTokens(this.facsimileStream, this.pageZones)
      : [],
  );
  readonly schemes = $derived(
    new Map(this.works.map((w) => [w.id, { levels: w.levels } satisfies Scheme])),
  );

  /** Words selected in the editor, or the word at the caret. */
  readonly focusTokens = $derived(
    this.selection.ids.length
      ? this.selection.ids
      : this.selection.caret
        ? [this.selection.caret]
        : [],
  );

  schemeOf = (workId: string): Scheme | undefined => this.schemes.get(workId);

  /** Proposals over the whole text, for accepting a pair everywhere at once. */
  proposalsEverywhere() {
    void this.memoryTick;
    return proposeNorms(this.stream, undefined, this.memory);
  }

  // Saving

  /** Start saving; only for those who may edit, and only in the browser. */
  start(): void {
    if (!this.canEdit || this.session) return;
    // A session replaced (after an import, a revert) may still finish a request: it speaks no more.
    const current = () => this.session === session;
    const session: DocumentSession = new DocumentSession(
      { content: this.stream, version: this.version },
      fetchTransport(`/api/documents/transcription/${this.id}/ops`),
      {
        onChange: (state) => {
          if (!current()) return;
          this.version = state.version;
          this.pending = state.pending;
          this.saving = state.saving;
          this.saveError = state.error;
        },
        onConflict: ({ dropped }) => {
          if (!current()) return;
          this.setAside = dropped.length ? dropped : null;
          // What was changed elsewhere may be the witness's pages.
          void this.refreshPages();
        },
        // The server put the pages back in shape after a save: a page was removed or moved meanwhile.
        onAdjusted: ({ dropped, stream }) => {
          if (!current()) return;
          if (dropped.length) this.setAside = dropped;
          if (wordsUnplaced(stream) > this.unplacedWords) this.say(t.pages.pageGone, UNPLACED);
          else this.say(t.pages.reorganized);
          void this.refreshPages();
        },
        onExternalContent: (stream) => {
          if (current()) this.stream = stream;
        },
      },
    );
    this.session = session;
  }

  stop(): void {
    this.flushTyped();
    this.session?.close();
    this.session = null;
    if (this.typedTimer) clearTimeout(this.typedTimer);
  }

  get unsaved(): boolean {
    return this.pending > 0 || this.saving;
  }

  async flush(): Promise<void> {
    this.flushTyped();
    await this.session?.flush();
  }

  /** Try a failed save again. */
  retry(): void {
    void this.session?.flush();
  }

  /** Take a document the server holds now (after an import, a revert in the history, a settings change). */
  replaceDocument(doc: { version: number; content: Stream }): void {
    this.session?.close();
    this.session = null;
    this.stream = doc.content;
    this.version = doc.version;
    this.pending = 0;
    this.saving = false;
    this.saveError = null;
    this.generation++;
    // The editor shown goes with the text it showed; the one made in its place says when it is there.
    this.api = null;
    this.start();
  }

  /** Read the document again from the server, after saving what is pending. */
  async reload(): Promise<void> {
    await this.flush();
    const response = await fetch(`/api/documents/transcription/${this.id}/ops`);
    if (!response.ok) return;
    const doc = (await response.json()) as { version: number; content: Stream };
    // Edits made meanwhile go out against the old version and merge at the conflict.
    if ((this.session?.state.pending ?? 0) > 0) return;
    this.replaceDocument(doc);
  }

  // Edits

  /** Operations the workbench makes itself (segments, read forms, page breaks): applied to the stream and saved. */
  apply(made: Op[]): boolean {
    if (!this.canEdit || made.length === 0) return false;
    // What a command changes in the one form leaves the other as it was.
    const ops = this.keepsWrittenForm ? keepReadForms(this.stream, made) : made;
    let next: Stream;
    try {
      next = applyOps(this.stream, ops).stream;
    } catch (error) {
      console.error('[workbench] the operations do not apply', error);
      return false;
    }
    this.stream = next;
    this.session?.apply(ops, next);
    return true;
  }

  /** The editor made an edit, or took one back (`undone`): `next` is the stream after it. */
  editorOps(ops: Op[], next: Stream, undone = false): void {
    const before = this.stream;
    this.stream = next;
    this.session?.apply(ops, next);
    if (!this.canEdit) return;
    // A word has two forms and is deleted in both: the one that is out of sight is told of.
    if (this.keepsWrittenForm && this.editorForm === 'read') {
      const gone = wordsGone(before, ops, next);
      if (gone.length) this.say(t.form.deleted(gone));
    }
    // Read forms typed in the read view are remembered once the word is left.
    if (this.keepsWrittenForm && this.editorForm === 'read') {
      for (const { tokenId, pair } of typedReadForms(ops, next)) {
        this.typed.delete(tokenId);
        if (undone) this.unlearn(tokenId, pair);
        else if (worthRemembering(pair, this.memory)) this.typed.set(tokenId, pair);
      }
    }
    // A written form changed under a read form it still folds to is confirmed by itself.
    if (this.keepsWrittenForm) {
      for (const op of ops) if (op.t === 'set' && 'form' in op.fields) this.recheck.add(op.id);
    }
    this.scheduleIdle();
  }

  editorSelection(ids: Id[], caret: Id | null): void {
    const before = this.selection.caret;
    this.selection = { ids, caret };
    if (before && before !== caret && this.typed.has(before)) this.flushTyped([before]);
  }

  private scheduleIdle(): void {
    if (this.typedTimer) clearTimeout(this.typedTimer);
    this.typedTimer = setTimeout(() => {
      this.typedTimer = null;
      this.flushTyped();
      this.confirmAgreeing();
    }, IDLE_MS);
  }

  /** Remember the read forms typed for these tokens (all pending ones when omitted). */
  private flushTyped(ids?: Id[]): void {
    const pairs: FormPair[] = [];
    for (const id of ids ?? [...this.typed.keys()]) {
      const pair = this.typed.get(id);
      this.typed.delete(id);
      if (!pair || !worthRemembering(pair, this.memory)) continue;
      const before = this.memory.entry(pair.form);
      if (before?.norm !== pair.norm) this.learnt.set(id, { pair, before });
      pairs.push(pair);
    }
    if (pairs.length) this.remember(pairs);
  }

  /** The typing of a word's read form was undone: what it taught the memory goes with it, unless something else has been remembered since. */
  private unlearn(tokenId: Id, now: FormPair): void {
    const learnt = this.learnt.get(tokenId);
    if (!learnt || learnt.pair.norm === now.norm) return;
    this.learnt.delete(tokenId);
    const { pair, before } = learnt;
    if (this.memory.propose(pair.form) !== pair.norm) return;
    if (before) this.remember([{ ...before, abbreviation: before.abbreviation ?? false }]);
    else this.forget(pair.form);
  }

  private confirmAgreeing(): void {
    if (this.recheck.size === 0) return;
    const ids = [...this.recheck];
    this.recheck.clear();
    this.apply(autoConfirmOps(this.stream, ids));
  }

  // Normalization

  /** Remember written-to-read pairs, here and on the server, one request after the other. */
  remember(pairs: FormPair[]): void {
    const distinct = distinctPairs(pairs);
    if (distinct.length === 0 || !this.canEdit) return;
    for (const { form, norm, abbreviation } of distinct) {
      this.memory.remember(form, norm, abbreviation);
      this.sendToMemory({ form, norm, abbreviation });
    }
    this.memoryTick++;
  }

  /** Take what is remembered for a written form out of the memory, here and on the server: it is proposed no more. */
  forget(form: string): void {
    if (!this.canEdit) return;
    for (const [id, pair] of this.typed) if (pair.form === form) this.typed.delete(id);
    this.memory.forget(form);
    this.sendToMemory({ forget: form });
    this.memoryTick++;
  }

  /**
   * One change of the memory for the server, after those before it. Others who
   * edit the transcript share the memory: when the server has answered the
   * last, the memory is what it then holds, theirs with it.
   */
  private sendToMemory(change: FormPair | { forget: string }): void {
    this.memoryWaiting++;
    this.memoryQueue = this.memoryQueue
      .then(async () => {
        const response = await fetch(`/api/transcriptions/${this.id}/memory`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(change),
        });
        if (!response.ok || this.memoryWaiting > 1) return;
        const held = (await response.json()) as { memory: MemoryEntry[] };
        if (this.memoryWaiting > 1) return;
        this.memory = new NormalizationMemory(held.memory);
        this.memoryTick++;
      })
      .catch(() => undefined)
      .finally(() => this.memoryWaiting--);
  }

  /** Give words the read forms proposed; one remembered as an abbreviation is marked as one. */
  accept(proposals: Proposal[]): boolean {
    const ops = proposals.flatMap((proposal) => {
      const token = proposal.abbreviation && this.token(proposal.tokenId);
      return token
        ? [abbreviationOp(token, { written: proposal.form, standsFor: proposal.norm })]
        : acceptProposals([proposal]);
    });
    if (!this.apply(ops)) return false;
    this.remember(
      proposals.filter((p) => p.norm !== p.form).map(({ form, norm }) => ({ form, norm })),
    );
    return true;
  }

  /** Confirm the read forms of the selected (or caret) words as they stand. */
  confirm(ids: Id[] = this.focusTokens): number {
    const { ops, pairs } = confirmTokens(this.stream, ids);
    if (!this.apply(ops)) return 0;
    this.remember(pairs);
    return ops.length;
  }

  /** The written form of a token, for the proposals list. */
  token(id: Id): Token | undefined {
    const item = this.stream.items.find((i) => i.id === id);
    return isToken(item) ? item : undefined;
  }

  // Diacritics and case

  /** Words whose diacritics are left to choose after Normalize diacritics, with their options; empty options for a word the analyser does not know. */
  diacriticChoices = $state.raw<
    Map<Id, { options: FormOption[]; reason: 'several' | 'disagrees' | 'unknown' }>
  >(new Map());

  /** The words a tool acts on: those selected, else every word of the page shown. */
  private toolScope(): Id[] {
    if (this.hasRange && this.selection.ids.length) return this.selection.ids;
    return this.pageStream.items.filter((i) => isToken(i)).map((i) => i.id);
  }

  /** The field Normalize diacritics writes: the normalized form, or the only form. */
  private get normalizedField(): FormField {
    return this.keepsWrittenForm ? 'norm' : 'form';
  }

  /** Remove marks of some kinds from the diplomatic text (the only text where there is no other) of the words in scope. */
  removeMarks(kinds: MarkKind[]): number {
    const ops = removeMarksOps(this.stream, this.toolScope(), 'form', kinds);
    return this.apply(ops) ? ops.length : 0;
  }

  /** Make the words in scope lower or upper case, in the form shown. */
  changeCase(to: 'lower' | 'upper'): number {
    const field: FormField = this.editorForm === 'written' ? 'form' : 'norm';
    const ops = caseOps(this.stream, this.toolScope(), field, to);
    return this.apply(ops) ? ops.length : 0;
  }

  /**
   * Normalize the diacritics of the words in scope from the analyser's
   * forms: where one form fits it is set; the others are left in
   * `diacriticChoices`. Resolves with what came of it.
   */
  async normalizeDiacritics(): Promise<{ set: number; choose: number; unknown: number } | null> {
    const field = this.normalizedField;
    const scope = new Set(this.toolScope());
    const tokens = this.stream.items.filter((i): i is Token => isToken(i) && scope.has(i.id));
    const texts = [...new Set(tokens.map((t) => textOf(t, field)).filter((x) => x.trim() !== ''))];
    const analyses: Record<string, AnalysisLike[]> = {};
    try {
      for (let i = 0; i < texts.length; i += 250) {
        const query = texts
          .slice(i, i + 250)
          .map((w) => `w=${encodeURIComponent(w)}`)
          .join('&');
        const response = await fetch(`/api/greek/words?${query}`);
        if (!response.ok) return null;
        Object.assign(
          analyses,
          ((await response.json()) as { words: Record<string, AnalysisLike[]> }).words,
        );
      }
    } catch {
      return null;
    }
    const ops: Op[] = [];
    const choices = new Map(this.diacriticChoices);
    let set = 0;
    let unknown = 0;
    for (const token of tokens) {
      const current = textOf(token, field);
      const outcome = normalizeWord({
        current,
        diplomatic: this.keepsWrittenForm ? token.form : null,
        analyses: analyses[current] ?? [],
        remembered: this.keepsWrittenForm ? (this.memory.propose(token.form) ?? null) : null,
        next: nextWord(this.stream, token.id, field),
      });
      choices.delete(token.id);
      if (outcome.kind === 'set') {
        ops.push(setTextOp(token, field, outcome.value));
        set++;
      } else if (outcome.kind === 'choose')
        choices.set(token.id, { options: outcome.options, reason: outcome.reason });
      else if (outcome.kind === 'unknown') {
        choices.set(token.id, { options: [], reason: 'unknown' });
        unknown++;
      }
    }
    if (ops.length) this.apply(ops);
    this.diacriticChoices = choices;
    return { set, choose: choices.size - unknown, unknown };
  }

  /**
   * Take the normalized forms of another text (a transcription or an edition
   * of the same work) for the words in scope whose letters agree with the
   * words they stand against. Null when the other text could not be read.
   */
  async takeFormsFrom(source: {
    kind: 'transcription' | 'edition';
    id: string;
  }): Promise<{ taken: number; differing: number } | null> {
    const field = this.normalizedField;
    const scope = new Set(this.toolScope());
    const segmentIds = [
      ...new Set(
        segmentRuns(this.stream)
          .filter(
            (run) =>
              run.segmentId &&
              this.stream.items.slice(run.from, run.to).some((i) => scope.has(i.id)),
          )
          .map((run) => run.segmentId!),
      ),
    ];
    if (segmentIds.length === 0) return { taken: 0, differing: 0 };
    const url =
      source.kind === 'transcription'
        ? `/api/transcriptions/${source.id}/segments`
        : `/api/editions/${source.id}/units`;
    let there: Record<string, Unit[]>;
    try {
      const response = await fetch(`${url}?ids=${segmentIds.map(encodeURIComponent).join(',')}`);
      if (!response.ok) return null;
      const data = (await response.json()) as { segments: Record<string, { units: Unit[] }> };
      there = Object.fromEntries(
        Object.entries(data.segments).map(([id, s]) => [id, s.units] as const),
      );
    } catch {
      return null;
    }
    const here = Object.fromEntries(
      segmentIds.map((id) => [id, segmentUnits(this.stream, id)] as const),
    );
    const outcome = takeForms(this.stream, scope, field, this.keepsWrittenForm, here, there);
    if (outcome.ops.length) this.apply(outcome.ops);
    return { taken: outcome.taken, differing: outcome.differing };
  }

  /** Take one of a word's options, and remember it for the same diplomatic form. */
  chooseForm(id: Id, value: string): void {
    const token = this.token(id);
    if (!token) return;
    const field = this.normalizedField;
    if (this.apply([setTextOp(token, field, value)]) && this.keepsWrittenForm)
      this.remember([{ form: token.form, norm: value }]);
    this.dismissChoice(id);
  }

  /** Leave a word as it is: it is no longer offered. */
  dismissChoice(id: Id): void {
    if (!this.diacriticChoices.has(id)) return;
    const next = new Map(this.diacriticChoices);
    next.delete(id);
    this.diacriticChoices = next;
  }

  /** The word to choose before or after the caret, in text order, wrapping round. */
  nearbyChoice(direction: 1 | -1): Id | null {
    const order = this.stream.items.filter((i) => this.diacriticChoices.has(i.id)).map((i) => i.id);
    if (order.length === 0) return null;
    const caret = this.selection.caret;
    const at = caret ? this.stream.items.findIndex((i) => i.id === caret) : -1;
    const index = (id: Id) => this.stream.items.findIndex((i) => i.id === id);
    if (direction === 1) return order.find((id) => index(id) > at) ?? order[0]!;
    return [...order].reverse().find((id) => index(id) < at) ?? order[order.length - 1]!;
  }

  // Pages

  /** Show a view: `'unplaced'`, a page id, or `'whole'`. */
  goTo(view: string | null): void {
    if (view !== null) this.requestedView = view;
  }

  /** In Staging: show another page in the facsimile, which Move to Page… then proposes. */
  chooseFacsimilePage(pageId: string | null): void {
    this.facsimileChoice = pageId;
  }

  /** Say something in the status line for a while. */
  say(text: string, view: string | null = null, alike?: AlikeWords): void {
    this.notice = { text, view, ...(alike ? { alike } : {}) };
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => (this.notice = null), 8000);
  }

  /** The label of a view, for messages. */
  viewLabel(view: string | null): string {
    if (view === null || view === UNPLACED) return t.pages.unplaced;
    if (view === WHOLE) return t.pages.whole;
    return this.pageLabels[view] ?? '';
  }

  // What is no word

  /** Open the window of a note, a gap or a sign that was clicked. */
  askObject(id: Id): void {
    const obj = this.stream.items.find((item) => item.id === id);
    if (this.canEdit && obj?.kind === 'object') this.objectAsked = { obj, fresh: false };
  }

  /** Ask for the text of a note, which is put in at the caret when it is saved. */
  askNote(): void {
    this.objectAsked = { obj: { kind: 'object', id: '', type: 'note' }, fresh: true };
  }

  saveObject(obj: Obj, fields: Record<string, unknown>): void {
    if (!this.objectAsked?.fresh) this.api?.setObject(obj.id, fields);
    else if (typeof fields.text === 'string')
      this.api?.insertObject('note', undefined, fields.text);
  }

  // Unassigning words

  /** The words Unassign is for: those selected, else the one before the caret, whole. */
  unassignTargets(): Id[] {
    return wholeWords(this.stream, this.api?.selectedWords() ?? []);
  }

  /** Whether the selected words are all unassigned already. */
  selectionUnassigned(): boolean {
    return allUnassigned(this.stream, this.unassignTargets());
  }

  /**
   * Unassign: the selected words, or the one before the caret, belong to no
   * segment, and the one around them runs on. Where they are all unassigned
   * already they are given back to the segment they stand in; and where that
   * is after an act that took whole segments out, the act is taken back, so
   * that the names of speakers among the words stay as they were. A name that was
   * just typed into a word of the text comes out of it, and the word is whole.
   */
  toggleUnassigned(): boolean {
    if (!this.canEdit || this.view === WHOLE) return false;
    const typed = this.api?.unassignTyped();
    if (typed) {
      this.tellUnassigned([typed], true);
      return true;
    }
    const ids = this.unassignTargets();
    if (ids.length === 0) return false;
    const given = allUnassigned(this.stream, ids);
    const act = this.leftOut && this.lastTakenOut;
    if (given && act && act.ids.every((id) => ids.includes(id))) return this.undoTakenOut();
    return this.setUnassigned(ids, !given);
  }

  /** The last act that took every word of a segment, or of several, out of the comparison. */
  private lastTakenOut = $state.raw<TakenOut | null>(null);
  /** What is still out of the comparison by it: said over the foot of the text until it is taken back or dismissed. */
  readonly leftOut = $derived(this.lastTakenOut && stillOut(this.stream, this.lastTakenOut));

  /** Take that act back, whatever was done since: the words it changed and no others, on whatever page. */
  undoTakenOut(): boolean {
    const act = this.lastTakenOut;
    if (!act || !this.canEdit) return false;
    const ops = unassignOps(this.stream, act.ids, false);
    const shown = this.view !== WHOLE && this.api?.applyFields(ops);
    if (!shown && !this.apply(ops)) return false;
    this.lastTakenOut = null;
    this.say(t.unassign.undone);
    return true;
  }

  dismissTakenOut(): void {
    this.lastTakenOut = null;
  }

  /** Unassign words, or assign them again, as one step the undo takes back; and say so. */
  setUnassigned(ids: Id[], unassign: boolean): boolean {
    const ops = unassignOps(this.stream, ids, unassign);
    const before = this.stream;
    if (ops.length === 0 || !this.api?.applyFields(ops)) return false;
    const changed = new Set(ops.flatMap((op) => (op.t === 'set' ? [op.id] : [])));
    if (unassign)
      this.lastTakenOut = takenOut(before, this.stream, [...changed]) ?? this.lastTakenOut;
    this.tellUnassigned(changed, unassign);
    return true;
  }

  /** Say in the status line which word was unassigned, or assigned again, or how many; of one, how many others are written alike. */
  private tellUnassigned(ids: Iterable<Id>, unassign: boolean): void {
    const changed = new Set(ids);
    const named = words(this.stream).filter((word) => word.tokens.some((t) => changed.has(t.id)));
    const only = named.length === 1 ? named[0]! : null;
    const done = t.unassign.done(only && this.shownWord(only), Math.max(named.length, 1), unassign);
    if (!only) {
      this.say(done);
      return;
    }
    const alike = { form: only.form, tokenIds: only.tokens.map((x) => x.id), unassign };
    const more = this.placesAlike(alike).length;
    if (more === 0) this.say(done);
    else this.say(`${done} ${t.unassign.alike(more)}`, null, alike);
  }

  /** The words written as one that was unassigned, or assigned again, that were not: on every page. */
  placesAlike(alike: AlikeWords): WordPlace[] {
    return writtenAlike(this.stream, alike.form, alike.unassign, alike.tokenIds, this.editorForm);
  }

  /** A word as the text shows it, in the form shown. */
  private shownWord(word: Word): string {
    return this.editorForm === 'written' ? word.form : word.norm;
  }

  // Corrections

  /** The hand named last in this visit for a correction, with which the next begins. */
  lastHand = $state('');

  /** What the selected words carry as a correction, or the words themselves for one to be made. */
  correctionAtSelection(): CorrectedWords | null {
    const ids = wholeWords(this.stream, this.api?.selectedTokens() ?? []);
    return correctionOf(this.stream, this.editorForm, ids);
  }

  /**
   * Make the correction the window gives, on the words it was opened for, as
   * one step the undo takes back. The words put in stand where the others of
   * the correction stand on the image. Letters marked by themselves are only
   * given the hand and stage where the words stay as they are.
   */
  saveCorrection(found: CorrectedWords, given: CorrectionWords): void {
    const api = this.api;
    if (!api || !this.canEdit) return;
    this.lastHand = given.hand ?? '';
    if (given.first === given.second) {
      api.setCorrection({ hand: given.hand, seq: given.seq });
      return;
    }
    const words = [...found.plain, ...found.deleted, ...found.added].map((token) => token.id);
    // The text may have changed under the window.
    const now = correctionOf(this.stream, this.editorForm, words);
    if (!now) return;
    const { ops, made, last } = correctionOps(this.stream, this.editorForm, now, given, newId);
    if (!api.applyWhole(ops)) return;
    api.placeCaret(last, 'end');
    const page = pageOf(this.stream, last);
    if (made.length && page && page !== UNPLACED) void this.boxesToo(page, words, made);
  }

  /** The word that Abbreviation… is for: the one selected, else the one at the caret; only where a diplomatic form is kept. */
  abbreviationTarget(): Token | null {
    if (!this.keepsWrittenForm || !this.api) return null;
    const ids = this.api.selectedTokens();
    const id = ids.length === 0 ? this.api.tokenAtCaret() : ids.length === 1 ? ids[0]! : null;
    return (id && this.token(id)) || null;
  }

  /** What the word is written as and stands for, its two forms from now on; remembered for the next that is written so. */
  saveAbbreviation(id: Id, given: Abbreviation): void {
    const token = this.token(id);
    if (!token || !this.api?.applyWhole([abbreviationOp(token, given)])) return;
    if (given.written)
      this.remember([{ form: given.written, norm: given.standsFor, abbreviation: true }]);
    this.api.placeCaret(id, 'end');
  }

  removeAbbreviation(id: Id): void {
    const token = this.token(id);
    if (!token || !this.api?.applyFields([noAbbreviationOp(token)])) return;
    const { written, standsFor } = abbreviationOf(token);
    if (written && this.memory.entry(written)?.norm === standsFor)
      this.remember([{ form: written, norm: standsFor, abbreviation: false }]);
  }

  /** The boxes that words of a page have are those of these other words as well. */
  private async boxesToo(pageId: string, words: Id[], others: Id[]): Promise<void> {
    await this.loadZones(pageId);
    for (const zone of this.zones[pageId] ?? [])
      if (zone.tokenIds.some((id) => words.includes(id)))
        await this.updateZoneTokens(pageId, zone.id, [...zone.tokenIds, ...others]);
  }

  // Moving text (C5, C6)

  /** The run of items the selection takes: its words whole, with what stands between the first and the last. */
  private selectedRun(): Id[] | null {
    const ids = this.api?.selectedTokens() ?? [];
    if (ids.length === 0) return null;
    const wanted = new Set(ids);
    const indexes = this.stream.items.flatMap((item, i) => (wanted.has(item.id) ? [i] : []));
    if (indexes.length === 0) return null;
    const run = this.stream.items.slice(indexes[0], indexes[indexes.length - 1]! + 1);
    if (run.some((item) => isBreak(item) && item.type === 'page')) return null;
    return run.map((item) => item.id);
  }

  /**
   * Move the selected words to the end of a page's text (`target` a page id)
   * or of the text on no page (`target` null), as one step the undo takes
   * back. Their boxes on the page they leave go. The view stays; when the
   * target was the proposed page, the proposal goes on to the next page
   * without text.
   */
  moveSelection(target: string | null): boolean {
    const api = this.api;
    if (!api || !this.canEdit || this.view === WHOLE) return false;
    const run = this.selectedRun();
    if (!run) return false;
    const source = pageOf(this.stream, run[0]!);
    const ops = moveToPage(this.stream, run, target, { pageOrder: this.pageOrder });
    if (ops.length === 0) return false;
    const proposed = this.proposedPage;
    if (!api.applyWhole(ops)) return false;
    const to = target ?? UNPLACED;
    if (source && source !== to && source !== UNPLACED) void this.detachZones(source, run);
    if (target !== null && target === proposed && this.view === UNPLACED) {
      this.facsimileChoice = nextPageWithoutText(this.pages, this.stream, target);
    }
    this.say(t.move.moved(this.viewLabel(to)), to);
    return true;
  }

  /** The words left a page: their boxes there lose them, and a box left with no word and no feature goes. */
  private async detachZones(pageId: string, ids: Id[]): Promise<void> {
    await this.loadZones(pageId);
    const gone = new Set(ids);
    const zones = this.zones[pageId] ?? [];
    const empty: string[] = [];
    for (const zone of zones) {
      if (!zone.tokenIds.some((id) => gone.has(id))) continue;
      const left = zone.tokenIds.filter((id) => !gone.has(id));
      if (left.length === 0 && !zone.feature) empty.push(zone.id);
      else void this.updateZoneTokens(pageId, zone.id, left);
    }
    if (empty.length) await this.deleteZones(pageId, empty);
  }

  private async updateZoneTokens(pageId: string, id: string, tokenIds: Id[]): Promise<boolean> {
    const before = this.zones[pageId] ?? [];
    this.setZones(
      pageId,
      before.map((z) => (z.id === id ? { ...z, tokenIds } : z)),
    );
    const response = await fetch(`/api/transcriptions/${this.id}/zones`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, tokenIds }),
    }).catch(() => null);
    if (!response?.ok) this.setZones(pageId, before);
    return !!response?.ok;
  }

  /** The editor is about to cut: what it takes is kept, so that pasting it moves the words (C6). */
  editorCut(record: CutRecord): void {
    this.cutWords = null;
    if (!this.canEdit || !record.whole || record.items.length === 0) return;
    const first = record.items.find((item) => item.kind !== 'break');
    const index = first ? this.stream.items.findIndex((item) => item.id === first.id) : -1;
    this.cutWords = {
      items: record.items,
      text: record.text,
      firstSegment: index >= 0 ? (segmentAt(this.stream, index) ?? null) : null,
      page: pageOf(this.stream, record.items[0]!.id),
    };
  }

  editorCopy(): void {
    this.cutWords = null;
  }

  /**
   * The editor is about to paste `text`: when it is what the last cut took
   * and those words are nowhere in the text, they are put back at the caret
   * with their ids, features and segments, and true is returned; otherwise
   * the editor's own paste makes new words.
   */
  editorPaste(text: string): boolean {
    const cut = this.cutWords;
    const api = this.api;
    if (!cut || !api || !this.canEdit || !sameText(text, cut.text)) return false;
    const present = new Set(this.stream.items.map((item) => item.id));
    if (cut.items.some((item) => present.has(item.id))) return false;
    const place = api.caretPlace();
    if (!place) return false;
    const items = cutApart(cut.items);
    const ops: Op[] =
      'page' in place
        ? insertIntoPage(this.stream, items, place.page, { pageOrder: this.pageOrder })
        : [{ t: 'insert', after: place.after, items }];
    let placed: Stream;
    try {
      placed = applyOps(this.stream, ops).stream;
    } catch {
      return false;
    }
    // The cut words as they belonged: the first of the text with the segment it had by flow.
    let given = false;
    const reference: Stream = {
      items: items.map((item) => {
        if (given || item.kind === 'break') return item;
        if (isUnassigned(item) && !item.segment) return item;
        given = true;
        return item.segment ? item : { ...item, segment: cut.firstSegment ?? { segmentId: null } };
      }),
    };
    ops.push(...repairSegmentStartsFrom([this.stream, reference], placed));
    if (!api.applyWhole(ops)) return false;
    // One goes on after what was pasted, as after any other text.
    api.placeCaret(items.at(-1)!.id, 'end');
    const to = pageOf(this.stream, cut.items[0]!.id);
    if (cut.page && cut.page !== UNPLACED && cut.page !== to)
      void this.detachZones(
        cut.page,
        cut.items.map((item) => item.id),
      );
    this.cutWords = null;
    return true;
  }

  /** The pages screen of the witness, whose form actions change its pages. */
  get pagesBase(): string {
    return `/witnesses/${this.witness.slug}/pages`;
  }

  /**
   * Reads the witness's pages again, after a change on the Pages tab or an
   * image given on the facsimile: the views for the tab, and the pages the
   * text and the facsimile work with. Null when they could not be read.
   */
  async refreshPages(): Promise<WitnessPagesData | null> {
    let data: WitnessPagesData;
    try {
      const response = await fetch(`/api/witnesses/${this.witness.id}/pages`);
      if (!response.ok) return null;
      data = (await response.json()) as WitnessPagesData;
    } catch {
      return null;
    }
    this.pageViews = data.pages;
    this.pages = data.pages.map((p) => ({
      id: p.id,
      label: p.label,
      width: p.width,
      height: p.height,
      source: p.source,
      image: p.image,
    }));
    this.seenLabels = {
      ...this.seenLabels,
      ...Object.fromEntries(data.pages.map((p) => [p.id, p.label])),
    };
    return data;
  }

  // Zones

  /** The zones of a page, loaded once; `force` loads again. */
  loadZones(pageId: string, force = false): Promise<void> {
    if (!force && (this.zones[pageId] || this.zoneLoads.has(pageId)))
      return this.zoneLoads.get(pageId) ?? Promise.resolve();
    const load = (async () => {
      try {
        const response = await fetch(
          `/api/transcriptions/${this.id}/zones?page=${encodeURIComponent(pageId)}`,
        );
        if (!response.ok) return;
        const data = (await response.json()) as { zones: Zone[] };
        this.zones = { ...untrack(() => this.zones), [pageId]: data.zones };
      } finally {
        this.zoneLoads.delete(pageId);
      }
    })();
    this.zoneLoads.set(pageId, load);
    return load;
  }

  setZones(pageId: string, zones: Zone[]): void {
    this.zones = { ...this.zones, [pageId]: zones };
  }

  /** Make zones on a page, replacing the zones that consist only of tokens being mapped again. */
  async createZones(
    pageId: string,
    inputs: {
      id?: string;
      geometry: ZoneGeometry;
      tokenIds: Id[];
      feature?: { kind: string; description?: string } | null;
    }[],
    replace: string[] = [],
  ): Promise<Zone[] | null> {
    if (!this.canEdit || inputs.length === 0) return null;
    if (replace.length) await this.deleteZones(pageId, replace);
    const response = await fetch(`/api/transcriptions/${this.id}/zones`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        zones: inputs.map((z) => ({
          id: z.id,
          pageId,
          geometry: z.geometry,
          tokenIds: z.tokenIds,
          feature: z.feature ?? null,
        })),
      }),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { zones: Zone[] };
    this.setZones(pageId, [...(this.zones[pageId] ?? []), ...data.zones]);
    return data.zones;
  }

  async updateZone(pageId: string, id: string, geometry: ZoneGeometry): Promise<boolean> {
    if (!this.canEdit) return false;
    const before = this.zones[pageId] ?? [];
    this.setZones(
      pageId,
      before.map((z) => (z.id === id ? { ...z, geometry } : z)),
    );
    const response = await fetch(`/api/transcriptions/${this.id}/zones`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, geometry }),
    });
    if (!response.ok) this.setZones(pageId, before);
    return response.ok;
  }

  /** New shapes for several zones of a page, saved together: all or none. */
  async updateZones(
    pageId: string,
    changes: { id: string; geometry: ZoneGeometry }[],
  ): Promise<boolean> {
    if (!this.canEdit || changes.length === 0) return false;
    const next = new Map(changes.map((c) => [c.id, c.geometry] as const));
    const before = this.zones[pageId] ?? [];
    this.setZones(
      pageId,
      before.map((z) => (next.has(z.id) ? { ...z, geometry: next.get(z.id)! } : z)),
    );
    const response = await fetch(`/api/transcriptions/${this.id}/zones`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ zones: changes }),
    }).catch(() => null);
    if (!response?.ok) this.setZones(pageId, before);
    return !!response?.ok;
  }

  async deleteZones(pageId: string, ids: string[]): Promise<boolean> {
    if (!this.canEdit || ids.length === 0) return false;
    const gone = new Set(ids);
    const before = this.zones[pageId] ?? [];
    this.setZones(
      pageId,
      before.filter((z) => !gone.has(z.id)),
    );
    const response = await fetch(`/api/transcriptions/${this.id}/zones`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids }),
    });
    if (!response.ok) this.setZones(pageId, before);
    return response.ok;
  }

  // Segments

  /**
   * Choose a work where text is assigned: learnt from the server when the
   * workbench does not know it yet, and proposed for the rest of the visit.
   * Null when the server has no such work.
   */
  async chooseWork(workId: string): Promise<WorkbenchWork | null> {
    let work = this.works.find((w) => w.id === workId);
    if (!work) {
      const response = await fetch(`/api/works/${encodeURIComponent(workId)}`);
      if (!response.ok) return null;
      work = (await response.json()) as WorkbenchWork;
      // Another choice may have learnt it meanwhile.
      if (!this.works.some((w) => w.id === workId)) this.works = [...this.works, work];
    }
    this.workId = workId;
    return work;
  }

  /** Learn segments: their labels and works. */
  addSegments(segments: Record<string, SegmentInfo>): void {
    this.segments = { ...this.segments, ...segments };
  }

  /** Resolve labels of a work to segments (found or created), in order; null when the server refuses. */
  async resolveLabels(
    workId: string,
    labels: string[],
  ): Promise<{ ok: true; ids: string[] } | { ok: false; message: string }> {
    const response = await fetch(`/api/works/${encodeURIComponent(workId)}/segments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(labels.length === 1 ? { label: labels[0] } : { labels }),
    });
    if (!response.ok) {
      let message = response.statusText;
      try {
        message = ((await response.json()) as { message?: string }).message ?? message;
      } catch {
        // No body.
      }
      return { ok: false, message };
    }
    const data = (await response.json()) as { segments: { id: string; label: string }[] };
    this.addSegments(
      Object.fromEntries(data.segments.map((s) => [s.id, { label: s.label, workId }])),
    );
    return { ok: true, ids: data.segments.map((s) => s.id) };
  }

  // Settings and imports

  applySettings(settings: {
    name: string;
    keepsWrittenForm: boolean;
    displayAsWritten: boolean;
    description?: string | null;
    sources?: string | null;
    rightsNote?: string | null;
  }): void {
    const turnedOn = settings.keepsWrittenForm && !this.keepsWrittenForm;
    this.name = settings.name;
    if (settings.description !== undefined) this.description = settings.description;
    if (settings.sources !== undefined) this.sources = settings.sources;
    if (settings.rightsNote !== undefined) this.rightsNote = settings.rightsNote;
    this.keepsWrittenForm = settings.keepsWrittenForm;
    this.displayAsWritten = settings.displayAsWritten;
    if (turnedOn) this.form = 'written';
  }

  applyImport(result: {
    outcome: { version: number; content: Stream };
    pages: WorkbenchPage[];
    segments: Record<string, SegmentInfo>;
    works: WorkbenchWork[];
  }): void {
    this.pages = result.pages;
    // The works the text is now assigned to, and those chosen in this visit that it is not.
    this.works = [
      ...result.works,
      ...this.works.filter((w) => !result.works.some((r) => r.id === w.id)),
    ];
    this.segments = result.segments;
    this.zones = {};
    const first = firstImported(this.stream, result.outcome.content);
    // The image beside the text now shown: in Staging, that of the page one came from.
    const beside = this.pageId;
    this.replaceDocument(result.outcome);
    if (!first) return;
    if (first.view === UNPLACED) this.facsimileChoice = beside;
    this.requestedView = first.view;
    this.wordToShow = first.id;
  }
}
