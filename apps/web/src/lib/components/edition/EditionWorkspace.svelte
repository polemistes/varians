<script lang="ts">
  /**
   * The edition editor: the critical text in an ordinary
   * editor, the apparatus of the segments around the caret in a band at the
   * foot, one witness beside it. Adopting a reading replaces the edition's
   * words at a site with that reading's words, which remember where they
   * came from; every change saves as operations and the segments it touched
   * are collated again.
   */
  import { onMount, untrack } from 'svelte';
  import {
    PROPOSER_NOT_NAMED,
    applyOps,
    newId,
    nextLabel,
    printPlace,
    siteTokenIds,
    touchedIds,
    type Attachment,
    type Id,
    type Lineation,
    type Obj,
    type Op,
    type Scheme,
    type Site,
    type SiteKind,
    type Stream,
  } from '@varians/core';
  import TextEditor from '$lib/components/editor/TextEditor.svelte';
  import LanguageDialog from '$lib/components/editor/LanguageDialog.svelte';
  import ObjectWindow from '$lib/components/editor/ObjectWindow.svelte';
  import { EditorLanguage } from '$lib/components/editor/language.svelte';
  import type { EditorApi } from '$lib/editor/editor';
  import { selectionBarAt } from '$lib/editor/selection-bar';
  import type { Step } from '$lib/editor/steps';
  import { undoKey } from '$lib/editor/undo-key';
  import { DocumentSession, fetchTransport } from '$lib/editor/session';
  import {
    Button,
    Checkbox,
    ConfirmDialog,
    Menu,
    MenuItem,
    MenuSeparator,
    Tabs,
    toasts,
    type Tab,
    Splitter,
  } from '$lib/components/ui';
  import ApparatusBand, { type Choice } from './ApparatusBand.svelte';
  import ConjectureDialog, { type ConjectureDraft } from './ConjectureDialog.svelte';
  import CopyTextDialog, { type CopyRange } from './CopyTextDialog.svelte';
  import NoteDialog, { type NoteDraft } from './NoteDialog.svelte';
  import { PaneSize } from '$lib/layout/pane-size.svelte';
  import { formatCitation } from '$lib/bibliography/format';
  import type { CitationDraft } from '$lib/bibliography/types';
  import ObjectDialog, { type InsertKind } from './ObjectDialog.svelte';
  import SegmentDialog from './SegmentDialog.svelte';
  import SpeakerField, { type SpeakerRequest } from './SpeakerField.svelte';
  import VariantsPane from './VariantsPane.svelte';
  import { VariantsList, type Judged } from './variants-list.svelte';
  import WitnessPane from './WitnessPane.svelte';
  import { keyOfSite, opsForAttachment, opsForReading } from '$lib/edition/adopt-client';
  import { nameOfVariant, type JudgedVariant } from '$lib/edition/judgements';
  import {
    isSpeaker,
    personsOf,
    placesOf,
    proposedSpeaker,
    renameOps,
    speakerOps,
    speakerPlace,
    type SpeakerPlace,
  } from '$lib/edition/speakers';
  import { EditionText } from '$lib/reader/edition-text';
  import { DEFAULT_SIGLA } from '$lib/reader/marks';
  import { variantOf, type VariantContext } from '$lib/reader/variant';
  import {
    mergePassages,
    passageIndex,
    passagesOf,
    standsIn,
    unprintedAt,
  } from '$lib/reader/passages';
  import {
    orderOfSiteIndex,
    parseSiteKey,
    siglaOrderOf,
    siteKey as keyOfVariant,
    siteLabel,
  } from '$lib/reader/sites';
  import {
    countNeeding,
    orderOutlines,
    outlineOf,
    type SegmentOutline,
  } from '$lib/edition/outline';
  import {
    judgedVariant,
    ordersWithReadings,
    variantEntries,
    withGrades,
    withReadings,
    type VariantEntry,
  } from '$lib/edition/variant-list';
  import {
    activeSiteFor,
    insertedIds,
    insertionSite,
    itemsAround,
    moveLinesOps,
    takeCurrentOps,
    segmentOfItem,
    segmentOrder,
    segmentsTouched,
    siteForTokens,
    witnessedAt,
    placeOf,
    sitesInOrder,
    stepSite,
    tokenClassesFor,
    unprintedMarks,
    windowAround,
    witnessIndex,
    witnessTokensAt,
    wordsOf,
    type SiteRef,
  } from '$lib/edition/workspace';
  import type { ActiveSite, EditionViewClient, SegmentViewClient } from '$lib/edition/types';
  import { editor as s } from '$lib/strings/editor';
  import { recordActions as ra } from '$lib/strings/record-actions';

  export interface WorkspaceStatus {
    pending: number;
    saving: boolean;
    error: string | null;
    version: number;
  }

  export interface WorkspaceController {
    /** Save everything pending; resolves when nothing is left or a failure stopped it. */
    flush(): Promise<void>;
  }

  interface Props {
    view: EditionViewClient;
    reviewed: Record<string, string[]>;
    canEdit: boolean;
    userName: string;
    controller?: WorkspaceController | null;
    onstatus?: (status: WorkspaceStatus) => void;
    /** Opens the window of the witnesses and their sigla, from the witness pane. */
    onsigla?: () => void;
  }

  let {
    view,
    reviewed: initialReviewed,
    canEdit,
    userName,
    controller = $bindable(null),
    onstatus,
    onsigla,
  }: Props = $props();

  const editionId = untrack(() => view.edition.id);
  const workId = untrack(() => view.work.id);
  const sigla = untrack(() => view.sigla);
  const json = { 'content-type': 'application/json' };

  let stream = $state.raw<Stream>(untrack(() => view.content));
  // The segments the editor has been given in full (those it has shown), and the outline of every segment of the text.
  let views = $state.raw<Record<Id, SegmentViewClient>>(untrack(() => view.segments));
  let outlines = $state.raw<Record<Id, SegmentOutline>>(
    untrack(() =>
      Object.fromEntries(Object.values(view.segments).map((v) => [v.segmentId, outlineOf(v)])),
    ),
  );
  /** The outline of the whole text has come: until then the marks, the count and the steps cover what has been given. */
  let outlineReady = $state(false);
  /** What each variant reads is in the outline: asked for when the tab Variants is first opened, and from then on kept with it. */
  let readings = $state<'none' | 'asked' | 'there' | 'failed'>('none');
  let labelOf = $state.raw<Record<Id, string>>(untrack(() => view.labelOf));
  let reviewed = $state.raw<Record<Id, string[]>>(untrack(() => initialReviewed));
  let active = $state.raw<ActiveSite | null>(null);
  let caretSegment = $state<Id | null>(null);
  let selection = $state.raw<{ ids: Id[]; caret: Id | null }>({ ids: [], caret: null });
  let stale = $state.raw<Set<Id>>(new Set());
  let orderVariants = $state.raw<EditionViewClient['orderVariants']>(
    untrack(() => view.orderVariants ?? []),
  );
  let api = $state<EditorApi | null>(null);
  let witnessSiglum = $state<string | null>(
    untrack(() => view.sigla.find((x) => x.transcriptionId)?.siglum ?? null),
  );
  let witnessMode = $state<'text' | 'image'>('text');
  let side = $state('witnesses');
  let colourBySource = $state(false);
  let scheme: Scheme | null = null;
  /** The label of the last thing done, where that was an adoption: it can be taken back with one click. */
  let lastAdoption = $state<string | null>(null);

  // Saving

  let lastVersion = $state(untrack(() => view.edition.version));
  const session = new DocumentSession(
    { content: untrack(() => view.content), version: untrack(() => view.edition.version) },
    fetchTransport(`/api/documents/edition/${editionId}/ops`),
    {
      onChange: (state) => {
        onstatus?.({
          pending: state.pending,
          saving: state.saving,
          error: state.error,
          version: state.version,
        });
        if (state.version !== lastVersion) {
          lastVersion = state.version;
          if (state.pending === 0 && !state.saving) void refreshStale();
        }
      },
      onConflict: ({ dropped, since }) => {
        toasts.error(s.workspace.conflict);
        // An undo leaves alone what another has changed.
        api?.changedElsewhere(since.flatMap((c) => c.ops).flatMap(touchedIds));
        setAside(dropped);
      },
      onExternalContent: (next) => {
        stream = next;
        lastAdoption = null;
        void reloadAll();
      },
    },
  );
  controller = { flush: () => session.flush() };

  /** Words taken from a witness that now reads otherwise get its present reading. */
  function takeCurrent(segmentId: Id, drift: { tokenId: Id; now: string }[]) {
    void segmentId;
    let next = stream;
    const ops: Op[] = [];
    for (const d of drift) {
      const step = takeCurrentOps(next, d);
      if (!step.length) continue;
      next = applyOps(next, step).stream;
      ops.push(...step);
    }
    api?.applyWhole(ops);
  }

  /** Language…: the selected words, else every word of the text, take a language, as one change undone like typing. */
  const language = new EditorLanguage({
    stream: () => stream,
    selected: () => (api?.hasRange() ? api.selectedTokens() : []),
    apply: (ops) => void api?.applyWhole(ops),
    focus: () => api?.focus(),
  });

  /**
   * Every change of the text comes from the editor, whose undo history holds
   * it: what is typed, and what is done to the text here (`applyWhole`). An
   * adoption is a step with a name, and what goes with it follows it when it
   * is made, taken back and made again.
   */
  function onEditorOps(ops: Op[], next: Stream, step?: Step) {
    const touched = segmentsTouched(stream, next, ops);
    stream = next;
    session.apply(ops, next);
    if (touched.length) stale = new Set([...stale, ...touched]);
    const adoption = step && adoptions.get(step.name);
    lastAdoption = adoption && !step.undone ? adoption.label : null;
    if (!adoption) return;
    for (const op of ops) adoptedBy.set(op, step);
    follow(adoption, step.undone);
  }

  // What goes with an adoption besides the text

  interface Adoption {
    label: string;
    /** The place it leaves, which counts as reviewed once its segment has been collated again. */
    review: Unreviewed;
    /** The records that say what the edition adopts, and what was said of the place before. */
    made: () => Promise<void>;
    undone: () => Promise<void>;
  }

  /** The adoptions of this visit, by the names of their steps in the undo history. */
  const adoptions = new Map<string, Adoption>();
  /** The step an operation belongs to, for the operations that are set aside at a conflict. */
  const adoptedBy = new WeakMap<Op, Step>();
  /** The records are written one after another, in the order of what was done. */
  let records: Promise<void> = Promise.resolve();

  function follow(adoption: Adoption, undone: boolean) {
    reviewAfter = reviewAfter.filter((entry) => entry !== adoption.review);
    if (!undone) reviewAfter.push(adoption.review);
    records = records
      .then(undone ? adoption.undone : adoption.made)
      .catch(() => void toasts.error(s.workspace.adoptFailed));
  }

  /** Put an adoption in the text as one step, and save it. */
  async function makeAdoption(ops: Op[], adoption: Adoption): Promise<boolean> {
    const name = newId();
    adoptions.set(name, adoption);
    if (!api?.applyWhole(ops, name)) {
      toasts.error(s.workspace.adoptFailed);
      return false;
    }
    await records;
    await session.flush();
    return true;
  }

  /**
   * Changes of ours that overlapped another's are not in the text: neither is
   * what went with them. What an adoption was before the first of its changes
   * that was set aside, it is again.
   */
  function setAside(dropped: Op[]) {
    const seen = new Set<string>();
    for (const op of dropped) {
      const step = adoptedBy.get(op);
      const adoption = step && adoptions.get(step.name);
      if (!adoption || seen.has(step.name)) continue;
      seen.add(step.name);
      follow(adoption, !step.undone);
    }
  }

  // Collating again what an edit touched

  let refreshing = false;
  let refreshAgain = false;
  /** Sites to mark as reviewed once their segment has been collated again. */
  let reviewAfter: Unreviewed[] = [];
  interface Unreviewed {
    segmentId: Id;
    ids: Id[];
    before: Id | null;
    printed?: Id | null;
  }

  async function refreshStale(): Promise<void> {
    if (refreshing) {
      refreshAgain = true;
      return;
    }
    const touched = [...stale];
    if (touched.length === 0) return;
    // Every segment of the passages the edit touched: the passages around it may be drawn otherwise now.
    const ids = [
      ...new Set([
        ...touched,
        ...passagesOf(touched, passageOf).flatMap(
          (id) => views[id]?.segments.map((x) => x.segmentId) ?? [],
        ),
      ]),
    ];
    refreshing = true;
    try {
      // What the edition adopts is part of the answer.
      await records;
      const response = await fetch(
        `/api/editions/${editionId}/view?segments=${encodeURIComponent(ids.join(','))}`,
      );
      if (!response.ok) throw new Error(response.statusText);
      const data = (await response.json()) as {
        segments: Record<Id, SegmentViewClient>;
        orderVariants?: EditionViewClient['orderVariants'];
      };
      if (data.orderVariants) takeOrders(data.orderVariants);
      take(data.segments);
      // Edits made while the answer travelled are newer than it: those segments stay stale.
      if (session.state.pending === 0 && !session.state.saving) {
        const left = new Set(stale);
        for (const id of ids) left.delete(id);
        stale = left;
        markReviewedAfterRefresh(ids);
      }
    } catch {
      // The next save tries again.
    } finally {
      refreshing = false;
      if (refreshAgain) {
        refreshAgain = false;
        void refreshStale();
      }
    }
  }

  /** Take in where the witnesses order the segments otherwise; the variant one is at stays the active one, or none is where it is gone. */
  function takeOrders(next: EditionViewClient['orderVariants']) {
    const at = active && orderOfSiteIndex(active.siteIndex) !== null ? active : null;
    const was = at && placeOf(orders, at)?.key;
    orderVariants = next;
    if (!at) return;
    const now = orders.find((outline) => outline.sites[0]!.key === was);
    active = now ? { segmentId: now.segmentId, siteIndex: now.sites[0]!.index } : null;
  }

  /**
   * Take in passages that have come: each takes the place of the passages
   * given before that hold any of its segments, in the views and in the
   * outline, since an edit can draw the passages around it otherwise.
   */
  function take(incoming: Record<Id, SegmentViewClient>) {
    if (Object.keys(incoming).length === 0) return;
    views = mergePassages(views, incoming);
    const taken = new Set(
      Object.values(incoming).flatMap((p) => p.segments.map((x) => x.segmentId)),
    );
    const nextOutlines: Record<Id, SegmentOutline> = {};
    for (const [id, outline] of Object.entries(outlines))
      if (!outline.segments.some((x) => taken.has(x.segmentId))) nextOutlines[id] = outline;
    const nextLabels = { ...labelOf };
    for (const segment of Object.values(incoming))
      for (const part of segment.segments) nextLabels[part.segmentId] = part.label;
    labelOf = nextLabels;
    outlines = { ...nextOutlines, ...outlinesOf(incoming) };
  }

  /** The outlines of passages the editor has in full, with what their variants read once the list of all variants has been asked for. */
  function outlinesOf(given: Record<Id, SegmentViewClient>): Record<Id, SegmentOutline> {
    const made = Object.values(given);
    const context =
      readings === 'there' ? { ...listContext, edition: textOf(made), passages: views } : null;
    return Object.fromEntries(
      Object.entries(given).map(([id, segment]) => {
        const outline = outlineOf(segment);
        return [id, context ? withReadings(outline, segment, context) : outline] as const;
      }),
    );
  }

  /** The signs of the edition, for what is supplied, deleted or a crux: in the band and the list, and in the text itself. */
  const signs = $derived(view.edition.conventions.sigla ?? DEFAULT_SIGLA);
  /** A sign as a string of CSS. */
  const quoted = (sign: string) => JSON.stringify(sign);

  /** The edition's words as it prints them, in some passages and between them. */
  function textOf(segments: readonly SegmentViewClient[]): EditionText {
    return new EditionText(itemsAround(stream, segments), signs);
  }

  /** Start again from what the server has: the segments on show are asked for anew, and the outline. */
  async function reloadAll(): Promise<void> {
    views = {};
    outlines = {};
    outlineReady = false;
    loading = new Set();
    await Promise.all([ensureShown(), loadOutline()]);
    if (session.state.pending === 0) stale = new Set();
  }

  // Giving the editor the segments it shows

  /** Segments asked for and not yet given. */
  let loading = new Set<Id>();
  /** What the caret's segment shows once it has been given, when the caret reached it before. */
  let selectionWaiting = false;

  /** How far each side of the caret segments are asked for, so that moving on does not ask again at once. */
  const PREFETCH_RADIUS = 16;

  /** Ask for the segments of the window that have not been given, and those around it. */
  async function ensureShown(): Promise<void> {
    const missing = windowIds.filter((id) => !viewOf(id) && !loading.has(id));
    if (missing.length === 0) return;
    const center = caretSegment ?? centreOfActive();
    await ensure(
      windowAround(sequence, outlines, center, PREFETCH_RADIUS).filter(
        (id) => !viewOf(id) && !loading.has(id),
      ),
    );
  }

  /** Have the passages that hold these segments in full: asked for in one request, and put among the others. */
  async function ensure(ids: Id[]): Promise<void> {
    const wanted = ids.filter((id) => !viewOf(id) && !loading.has(id));
    if (wanted.length === 0) {
      // Another request is bringing them: wait for it.
      while (ids.some((id) => loading.has(id) && !viewOf(id)))
        await new Promise((r) => setTimeout(r, 50));
      return;
    }
    for (const id of wanted) loading.add(id);
    try {
      const response = await fetch(
        `/api/editions/${editionId}/view?segments=${encodeURIComponent(wanted.join(','))}`,
      );
      if (!response.ok) throw new Error(response.statusText);
      const data = (await response.json()) as {
        segments: Record<Id, SegmentViewClient>;
        orderVariants?: EditionViewClient['orderVariants'];
      };
      if (data.orderVariants) takeOrders(data.orderVariants);
      // A passage given meanwhile, or one of whose segments was edited meanwhile, is newer than this.
      const fresh: Record<Id, SegmentViewClient> = {};
      for (const [id, segment] of Object.entries(data.segments)) {
        const parts = segment.segments.map((x) => x.segmentId);
        if (parts.some((x) => stale.has(x))) continue;
        if (parts.every((x) => viewOf(x))) continue;
        fresh[id] = segment;
      }
      take(fresh);
      settleSelection();
    } catch {
      // The window asks again when it moves.
    } finally {
      for (const id of wanted) loading.delete(id);
    }
  }

  /** The outline of the whole text, asked for once the editor is open, and again with what the variants read when the list of them is first opened. */
  async function loadOutline(): Promise<void> {
    const listed = readings !== 'none';
    if (listed) readings = 'asked';
    try {
      const response = await fetch(
        `/api/editions/${editionId}/outline${listed ? '?readings' : ''}`,
      );
      if (!response.ok) throw new Error(response.statusText);
      const data = (await response.json()) as {
        outline: Record<Id, SegmentOutline>;
        labelOf: Record<Id, string>;
      };
      // The one with the readings has come before this one, which was asked for first.
      if (!listed && readings === 'there') return;
      if (listed) readings = 'there';
      // What the editor has in full is at least as new as the outline.
      const given = new Set(
        Object.values(views).flatMap((p) => p.segments.map((x) => x.segmentId)),
      );
      const next: Record<Id, SegmentOutline> = {};
      for (const [id, outline] of Object.entries(data.outline))
        if (!outline.segments.some((x) => given.has(x.segmentId))) next[id] = outline;
      labelOf = { ...data.labelOf, ...labelOf };
      outlines = { ...next, ...outlinesOf(views) };
      outlineReady = true;
    } catch {
      // The marks of the segments given so far stay; the next change of the text asks again, and the list when it is opened again.
      if (listed) readings = 'failed';
    }
  }

  function markReviewedAfterRefresh(refreshed: Id[]) {
    const done = new Set(refreshed);
    const waiting = reviewAfter;
    reviewAfter = [];
    for (const entry of waiting) {
      if (!done.has(entry.segmentId)) {
        reviewAfter.push(entry);
        continue;
      }
      const segment = viewOf(entry.segmentId);
      if (!segment) continue;
      const site = siteAfterAdoption(segment, entry.ids, entry.before, entry.printed);
      if (site) void setReviewed(segment.segmentId, site, true);
    }
  }

  /**
   * The site an adoption left: the one over the new words, else one holding
   * them, or the gap where removed words stood. Of a segment just printed, the one over the whole
   * segment for the witnesses without it comes first: it is what the variant
   * of the line not printed has become.
   */
  function siteAfterAdoption(
    segment: SegmentViewClient,
    ids: Id[],
    before: Id | null,
    printed: Id | null = null,
  ): Site | null {
    const wanted = new Set(ids);
    const whole =
      printed !== null
        ? segment.collation.sites.find(
            (site) => site.wanting && (segment.siteSegments[site.index] ?? []).includes(printed),
          )
        : undefined;
    if (whole) return whole;
    const holding = segment.collation.sites.filter((site) =>
      siteTokenIds(site, segment.baseUnits).some((id) => wanted.has(id)),
    );
    const over = holding.find((site) =>
      siteTokenIds(site, segment.baseUnits).every((id) => wanted.has(id)),
    );
    if (holding.length) return over ?? holding[0]!;
    const at =
      before === null ? 0 : segment.baseUnits.findIndex((u) => u.tokenIds.includes(before)) + 1;
    return (
      segment.collation.sites.find((site) => site.baseFrom === at && site.baseTo === at) ?? null
    );
  }

  // What is on show

  /** The segments of the text in order: the same list while an edit leaves them as they are, so that typing asks nothing anew of the whole text. */
  let lastSequence: Id[] = [];
  const sequence = $derived.by(() => {
    const now = segmentOrder(stream);
    const same = now.length === lastSequence.length && now.every((id, k) => id === lastSequence[k]);
    return same ? lastSequence : (lastSequence = now);
  });
  /** The passage that holds each segment the editor has in full, by its first segment. */
  const passageOf = $derived(passageIndex(Object.values(views)));
  /** The passage the editor has in full that holds a segment. */
  function viewOf(segmentId: Id | null): SegmentViewClient | undefined {
    if (segmentId === null) return undefined;
    const at = passageOf.get(segmentId);
    return at === undefined ? undefined : views[at];
  }
  /** The segment the active variant stands in. */
  function centreOfActive(): Id | null {
    if (!active) return null;
    const segment = views[active.segmentId];
    return segment ? standsIn(segment, active.siteIndex) : active.segmentId;
  }
  const windowIds = $derived(windowAround(sequence, outlines, caretSegment ?? centreOfActive()));
  /** The passages that hold the segments on show. */
  const windowSegments = $derived(
    passagesOf(windowIds, passageOf)
      .map((id) => views[id])
      .filter((v): v is SegmentViewClient => v !== undefined),
  );
  /** The segments on show, each followed by those its passage holds that the edition does not print: what the witness beside the text shows. */
  const shownWithUnprinted = $derived.by(() => {
    const parts = new Map<Id, Id[]>();
    for (const outline of Object.values(outlines)) {
      let last: Id | null = null;
      for (const part of outline.segments) {
        if (part.printed) last = part.segmentId;
        else if (last !== null) parts.set(last, [...(parts.get(last) ?? []), part.segmentId]);
      }
    }
    // A segment just adopted is in the text already while the outline still has it as not printed
    // (until the server has answered), and an outline may name one twice: each segment is shown once.
    const seen = new Set<Id>(windowIds);
    return windowIds.flatMap((id) => [
      id,
      ...(parts.get(id) ?? []).filter((part) => !seen.has(part) && seen.add(part)),
    ]);
  });
  /** The edition's words as it prints them, for the first row of a variant and its head. */
  const editionText = $derived(textOf(windowSegments));
  /** What a variant reads, as the reader's window does: the conspectus, the edition's groups and words, the labels of the segments, and where witnesses order lines otherwise. */
  const variantContext = $derived<VariantContext>({
    sigla,
    groups: view.edition.conventions.groups,
    edition: editionText,
    labelOf,
    order: sequence,
    orders: orderVariants,
    passages: views,
  });
  /** The variants of the order of segments as places to step to, to count and to review, of the whole text at once. */
  const orders = $derived(orderOutlines(orderVariants));
  const tokenClasses = $derived(
    tokenClassesFor(Object.values(outlines), { active, colourBySource, stream, orders }),
  );
  /** The edition's kind of a paragraph that is not marked: verse or prose. */
  const lineation = $derived(view.edition.conventions.lineation ?? 'verse');
  // A segment the edition does not print is marked while its variant shows: between the lines it stands between in verse, in prose by the point after the words before it.
  const marginMarks = $derived(
    unprintedMarks(stream, sequence, outlines, lineation).map((mark) => ({
      key: keyOfVariant(mark.passage, mark.site.index),
      after: mark.after,
      title: s.notPrinted(labelOf[mark.segmentId] ?? ''),
      active: active?.segmentId === mark.passage && active.siteIndex === mark.site.index,
      inText: mark.inText,
    })),
  );
  const reviewedMap = $derived(
    new Map(Object.entries(reviewed).map(([id, keys]) => [id, new Set(keys)] as const)),
  );
  const allSites = $derived(sitesInOrder(sequence, outlines, { orders }).length);
  const unreviewed = $derived(countNeeding(outlines, reviewedMap, orders));
  const witnessIdx = $derived(witnessIndex(windowSegments));
  const witnessTextId = $derived(
    sigla.find((x) => x.siglum === witnessSiglum)?.transcriptionId ?? null,
  );
  const witnessHighlight = $derived.by(() => {
    if (!active || !witnessTextId) return [] as Id[];
    const site = views[active.segmentId]?.collation.sites.find(
      (x) => x.index === active!.siteIndex,
    );
    return site ? witnessTokensAt(site, witnessTextId) : [];
  });

  /** Of a variant of the order of segments, those it concerns: they are lit in the witness as in the text. */
  const witnessSegments = $derived(active ? (placeOf(orders, active)?.segments ?? []) : []);

  // The caret and the site

  /** The words selected are those a step or a move went to, and not a word the editor chose. */
  let selectedByStep = $state(false);
  /** The keyboard is in the text, or on the row of commands over it. */
  let inText = $state(false);
  /**
   * Words that a step went to while the keyboard stayed where it was, on an
   * entry of the list or a button of the band: what is typed does not come to
   * them, so they are lit as the variant one is at and do not look selected.
   */
  const onlyLit = $derived(selectedByStep && !inText);

  function onFocusLeaves(event: FocusEvent) {
    // Where the whole window loses the focus, the text keeps it in the window.
    const to = event.relatedTarget ?? document.activeElement;
    inText = to instanceof Node && !!editorColumn?.contains(to);
  }

  /** Whether a button was pressed with the pointer: one pressed from the keyboard keeps the focus, to be pressed again. */
  const byPointer = (event: MouseEvent) => event.detail > 0;

  function onSelection(ids: Id[], caret: Id | null) {
    selection = { ids, caret };
    selectedByStep = false;
    const anchor = caret ?? ids[0] ?? null;
    if (!anchor) return;
    const segmentId = segmentOfItem(stream, anchor);
    caretSegment = segmentId;
    const segment = viewOf(segmentId);
    active = segment ? activeSiteFor([segment], ids, caret) : null;
    // A segment not yet given has no places to find: the selection is read again when it comes.
    selectionWaiting = !segment && segmentId !== null;
  }

  /** Read the selection again, if it reached a segment before that was given. */
  function settleSelection() {
    if (!selectionWaiting || !caretSegment) return;
    const segment = viewOf(caretSegment);
    if (!segment) return;
    selectionWaiting = false;
    active = activeSiteFor([segment], selection.ids, selection.caret);
  }

  /**
   * Go to a variant that has no words in the edition: the caret goes with the
   * step, to what stands at the place, so that nothing is typed over words
   * selected elsewhere, and the variant is the active one.
   */
  function placeAt(at: ActiveSite, segmentId: Id | null, item: Id | null, side: 'start' | 'end') {
    if (item) {
      api?.placeCaret(item, side);
      api?.scrollToToken(item);
    } else api?.clearSelection();
    selectionTick++;
    active = { ...at };
    if (segmentId) caretSegment = segmentId;
    selectionWaiting = false;
  }

  /** Open a variant of the order of segments: the text is brought to the first of its lines, which are lit. */
  function focusOrder(at: ActiveSite) {
    if (!placeOf(orders, at)) return;
    const first = stream.items.find(
      (item) => item.kind !== 'break' && item.segment?.segmentId === at.segmentId,
    );
    placeAt(at, at.segmentId, first?.id ?? null, 'start');
  }

  /** Show a witness beside the text: the chosen one in the witness pane. */
  function showWitness(siglum: string) {
    witnessSiglum = siglum;
    side = 'witnesses';
  }

  function focusSite(segmentId: Id, site: Site) {
    active = { segmentId, siteIndex: site.index };
    const segment = views[segmentId];
    caretSegment = segment ? standsIn(segment, site.index) : segmentId;
    if (!segment || !api) return;
    const at = { segmentId, siteIndex: site.index };
    const unprinted = unprintedAt(segment, site.index);
    if (unprinted) {
      // A segment the edition does not print: the text is brought to where it would stand.
      placeAt(at, unprinted.segmentId, printPlace(stream, unprinted.after), 'end');
      return;
    }
    const ids = siteTokenIds(site, segment.baseUnits);
    if (ids.length) {
      api.selectTokens(ids[0]!, ids[ids.length - 1]!);
      selectedByStep = true;
    } else {
      const before = segment.baseUnits[site.baseFrom - 1]?.tokenIds.at(-1);
      const after = segment.baseUnits[site.baseFrom]?.tokenIds[0];
      placeAt(at, null, before ?? after ?? null, before ? 'end' : 'start');
    }
  }

  /** Open the variant of a segment the edition does not print, from its mark in the text (by the variant's key). */
  async function openUnprinted(key: string) {
    const ref = parseSiteKey(key);
    if (!ref) return;
    const outline = outlines[ref.segmentId]?.sites.find((x) => x.index === ref.siteIndex);
    caretSegment = outline?.unprinted?.segmentId ?? ref.segmentId;
    active = { segmentId: ref.segmentId, siteIndex: ref.siteIndex };
    await ensure([ref.segmentId]);
    const site = views[ref.segmentId]?.collation.sites.find((x) => x.index === ref.siteIndex);
    if (site) focusSite(ref.segmentId, site);
  }

  /** Go to the next variant, or the one before. A step gives the keyboard to the text, unless a button is pressed with it. */
  async function step(direction: 1 | -1, unreviewedOnly: boolean, intoText = true) {
    const ref = stepSite(
      sequence,
      outlines,
      active,
      direction,
      reviewed,
      unreviewedOnly,
      caretSegment,
      orders,
    );
    if (ref) await goTo(ref, intoText);
  }

  /** Come to a variant, by a step or from the list of all variants, with the keyboard or without. */
  async function goTo(ref: SiteRef, intoText: boolean) {
    await comeTo(ref);
    if (intoText) api?.focus();
  }

  async function comeTo(ref: SiteRef) {
    if (orderOfSiteIndex(ref.site.index) !== null) {
      focusOrder({ segmentId: ref.segmentId, siteIndex: ref.site.index });
      return;
    }
    // The place may be in a segment not yet given: the window moves there, and the place is found once it comes.
    caretSegment = ref.site.unprinted?.segmentId ?? ref.site.segments[0] ?? ref.segmentId;
    active = { segmentId: ref.segmentId, siteIndex: ref.site.index };
    await ensure([ref.segmentId]);
    const site = views[ref.segmentId]?.collation.sites.find((x) => x.index === ref.site.index);
    if (site) focusSite(ref.segmentId, site);
  }

  // Adopting

  /** The token before the first word of a site in the stream, for finding the site again after its words are gone. */
  function tokenBefore(ids: Id[], segment: SegmentViewClient, site: Site): Id | null {
    if (ids.length === 0) {
      const before = segment.baseUnits[site.baseFrom - 1]?.tokenIds;
      return before?.[before.length - 1] ?? null;
    }
    const index = stream.items.findIndex((item) => item.id === ids[0]);
    for (let i = index - 1; i >= 0; i--)
      if (stream.items[i]!.kind === 'token') return stream.items[i]!.id;
    return null;
  }

  async function postAdoption(conjectureId: Id, adopted: boolean) {
    await fetch(`/api/editions/${editionId}/adoptions`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ conjectureId, adopted }),
    });
  }

  /** Whether an edit of a passage is still being saved and collated. */
  function isStale(segment: SegmentViewClient): boolean {
    return segment.segments.some((x) => stale.has(x.segmentId));
  }

  async function adopt(segmentId: Id, site: Site, choice: Choice, textId?: Id) {
    if (!canEdit) return;
    const segment = views[segmentId];
    if (!segment) return;
    if (isStale(segment)) {
      toasts.info(s.workspace.stillSaving);
      return;
    }
    const unprinted = unprintedAt(segment, site.index);
    let ops: Op[];
    try {
      ops =
        choice.kind === 'reading'
          ? opsForReading(
              stream,
              segment,
              site,
              choice.reading,
              textId ?? choice.reading.textIds[0]!,
              lineation,
            )
          : opsForAttachment(
              stream,
              segment,
              site,
              choice.attachment,
              (choice.attachment as { segmentId?: Id }).segmentId ?? unprinted?.segmentId,
              lineation,
            );
    } catch {
      toasts.error(s.workspace.adoptFailed);
      return;
    }
    if (ops.length === 0) return;
    const attachment = choice.kind === 'attachment' ? choice.attachment : null;
    await makeAdoption(
      ops,
      adoptionAt(segment, site, attachment, {
        segmentId: unprinted?.segmentId ?? standsIn(segment, site.index),
        ids: wordsLeft(ops, segment, site, attachment),
        before: tokenBefore(siteTokenIds(site, segment.baseUnits), segment, site),
        printed: unprinted?.segmentId ?? null,
      }),
    );
  }

  /** The words an adoption leaves at its place: those it brings, or those a deletion marks. */
  function wordsLeft(
    ops: Op[],
    segment: SegmentViewClient,
    site: Site,
    attachment: Attachment | null,
  ): Id[] {
    const marked =
      attachment?.conjectureKind === 'deletion' ? siteTokenIds(site, segment.baseUnits) : [];
    return [...insertedIds(ops), ...marked];
  }

  /**
   * What goes with adopting something at a place. The conjectures the place
   * printed until now are no longer adopted, and the one chosen is. The
   * editor's word on a segment the edition does not print (reviewed, its
   * kind, minor) is kept under a key that names no word of the edition, so it
   * would hold again whenever the segment is not printed: printing it clears
   * it. Undone, all of this is as it was.
   */
  function adoptionAt(
    segment: SegmentViewClient,
    site: Site,
    attachment: Attachment | null,
    review: Unreviewed,
  ): Adoption {
    const chosen = attachment?.kind === 'conjecture' ? attachment.id : null;
    const replaced = (segment.attachments[site.index] ?? []).flatMap((x) =>
      x.kind === 'conjecture' && x.adopted && x.id !== chosen ? [x.id] : [],
    );
    const key = keyOfSite(segment, site);
    const printing = site.index >= 0 && unprintedAt(segment, site.index) !== null;
    const said = {
      ...(site.kindByEditor ? { kind: site.kind } : {}),
      ...(site.minor ? { minor: true } : {}),
    };
    const reviewedAt = () =>
      segment.segments.find((x) => (reviewed[x.segmentId] ?? []).includes(key))?.segmentId;
    const mark = (body: Record<string, unknown>) =>
      fetch(`/api/editions/${editionId}/site-kinds`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ segmentId: review.segmentId, siteKey: key, ...body }),
      });
    let wasReviewed: Id | undefined;
    return {
      label:
        site.index >= 0
          ? siteLabel(segment, site.index, labelOf)
          : (labelOf[review.segmentId] ?? segment.label),
      review,
      made: async () => {
        wasReviewed = reviewedAt();
        if (printing && wasReviewed) await setReviewedKey(wasReviewed, key, false);
        if (printing && Object.keys(said).length) await mark({ kind: null, minor: false });
        for (const id of replaced) await postAdoption(id, false);
        if (chosen) await postAdoption(chosen, true);
      },
      undone: async () => {
        if (chosen) await postAdoption(chosen, false);
        for (const id of replaced) await postAdoption(id, true);
        if (printing && wasReviewed) await setReviewedKey(wasReviewed, key, true);
        if (printing && Object.keys(said).length) await mark(said);
        // A deletion leaves the words where they are: the adoption had reviewed the place under the same key.
        const now = reviewedAt();
        if (!wasReviewed && now) await setReviewedKey(now, key, false);
      },
    };
  }

  /** Take back the last adoption, as Ctrl+Z does while it is the last thing done. */
  async function undoAdoption() {
    lastAdoption = null;
    api?.undo();
    await records;
    await session.flush();
  }

  /**
   * Move the lines holding the selection (or the caret) one line up or down: a
   * transposition of whole lines. The text is scrolled so that they stand at
   * the height where they stood, and the button can be pressed again without
   * looking.
   */
  async function moveLines(direction: -1 | 1) {
    if (!canEdit) return;
    const ids = selection.ids.length ? selection.ids : selection.caret ? [selection.caret] : [];
    const ops = moveLinesOps(stream, ids, direction);
    if (ops.length === 0 || !api) return;
    const stood = api.itemRect(ids[0]!);
    if (!api.applyWhole(ops)) {
      toasts.error(s.workspace.adoptFailed);
      return;
    }
    // The selection follows the moved words.
    api.selectTokens(ids[0]!, ids[ids.length - 1]!);
    selectedByStep = true;
    const pane = editorColumn?.getBoundingClientRect();
    if (stood && pane && stood.top >= pane.top && stood.bottom <= pane.bottom)
      api.scrollToHeight(ids[0]!, stood.top);
    await session.flush();
  }

  /** Adopt the nth reading the band lists for the active variant, the edition's own left out. */
  function adoptNth(n: number) {
    if (!active) return;
    const segment = views[active.segmentId];
    const site = segment?.collation.sites.find((x) => x.index === active!.siteIndex);
    if (!segment || !site) return;
    const choice = variantOf(segment, site.index, variantContext)?.rows.filter((row) => row.origin)[
      n - 1
    ]?.origin;
    if (choice) void adopt(segment.segmentId, site, choice);
  }

  function pickWitnessWord(_segmentId: Id, tokenId: Id) {
    const word = witnessIdx.get(tokenId);
    if (!word) {
      toasts.info(s.workspace.agrees);
      return;
    }
    void adopt(word.segmentId, word.site, { kind: 'reading', reading: word.reading }, word.textId);
  }

  // Reviewing

  /** The site of the comparison an active site is; undefined for a variant of the order of segments. */
  function siteAt(at: ActiveSite): Site | undefined {
    return views[at.segmentId]?.collation.sites.find((x) => x.index === at.siteIndex);
  }

  /** Mark a variant reviewed, or to review again. */
  async function review(at: ActiveSite, flag: boolean) {
    const order = placeOf(orders, at);
    const site = siteAt(at);
    if (order) await setReviewedKey(at.segmentId, order.key, flag);
    else if (site) await setReviewed(at.segmentId, site, flag);
  }

  /** Judge a variant minor, or not; its kind is as it was. A minor variant is no longer marked in the text nor counted among those left to review. */
  async function judge(at: ActiveSite) {
    const order = placeOf(orders, at);
    const site = siteAt(at);
    const segment = views[at.segmentId];
    if (order) await setMinor({ segmentId: at.segmentId, siteKey: order.key }, !order.minor);
    else if (site && segment)
      await setMinor(
        { segmentId: standsIn(segment, site.index), siteKey: keyOfSite(segment, site) },
        !site.minor,
      );
  }

  async function setMinor(variant: JudgedVariant, minor: boolean) {
    const response = await fetch(`/api/editions/${editionId}/site-kinds`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ ...variant, minor }),
    });
    if (response.ok) takeJudged([{ ...variant, minor }]);
  }

  async function setReviewed(segmentId: Id, site: Site, flag: boolean) {
    const segment = views[segmentId];
    if (!segment) return;
    const key = keyOfSite(segment, site);
    // Kept under the segment the variant stands in; taken back from whichever segment of the passage holds it.
    const at = flag
      ? standsIn(segment, site.index)
      : (segment.segments.find((x) => (reviewed[x.segmentId] ?? []).includes(key))?.segmentId ??
        standsIn(segment, site.index));
    await setReviewedKey(at, key, flag);
  }

  async function setReviewedKey(segmentId: Id, key: string, flag: boolean) {
    const response = await fetch(`/api/editions/${editionId}/reviews`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ segmentId, siteKey: key, reviewed: flag }),
    });
    if (response.ok) takeJudged([{ segmentId, siteKey: key, reviewed: flag }]);
  }

  /** Take in what has been said of some variants, one or many: whether they are reviewed, whether they are minor. */
  function takeJudged(states: readonly Judged[]) {
    const minor = new Map<string, boolean>();
    const keys = new Map<Id, Set<string>>();
    for (const state of states) {
      if (state.minor !== undefined) minor.set(nameOfVariant(state), state.minor);
      if (state.reviewed === undefined) continue;
      const { segmentId, siteKey } = state;
      const held = keys.get(segmentId) ?? new Set(reviewed[segmentId] ?? []);
      if (state.reviewed) held.add(siteKey);
      else held.delete(siteKey);
      keys.set(segmentId, held);
    }
    if (keys.size)
      reviewed = {
        ...reviewed,
        ...Object.fromEntries([...keys].map(([id, held]) => [id, [...held]] as const)),
      };
    if (minor.size === 0) return;
    orderVariants = orderVariants.map((order, k) => {
      const outline = orders[k]!;
      const now = minor.get(nameOfVariant(judgedVariant(outline, outline.sites[0]!)));
      return now === undefined ? order : { ...order, minor: now };
    });
    const nextViews = { ...views };
    for (const [id, segment] of Object.entries(views)) {
      const nowOf = (site: Site) =>
        minor.get(
          nameOfVariant({
            segmentId: standsIn(segment, site.index),
            siteKey: keyOfSite(segment, site),
          }),
        );
      if (segment.collation.sites.every((site) => nowOf(site) === undefined)) continue;
      const sites = segment.collation.sites.map((site) => {
        const now = nowOf(site);
        if (now === undefined) return site;
        const { minor: _was, ...rest } = site;
        return now ? { ...rest, minor: true } : rest;
      });
      nextViews[id] = { ...segment, collation: { ...segment.collation, sites } };
    }
    views = nextViews;
    outlines = withGrades(outlines, minor);
  }

  /** Call a site textual or interpretative; back to what the letters say when the editor had set it otherwise. */
  async function setKind(segmentId: Id, site: Site) {
    const segment = views[segmentId];
    if (!segment) return;
    const kind: SiteKind = site.kind === 'textual' ? 'interpretative' : 'textual';
    const response = await fetch(`/api/editions/${editionId}/site-kinds`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        segmentId: standsIn(segment, site.index),
        siteKey: keyOfSite(segment, site),
        kind: site.kindByEditor ? null : kind,
      }),
    });
    if (!response.ok) return;
    const current = views[segmentId];
    if (!current) return;
    const sites = current.collation.sites.map((x) =>
      x.index === site.index ? { ...x, kind, kindByEditor: !site.kindByEditor } : x,
    );
    const next = { ...current, collation: { ...current.collation, sites } };
    views = { ...views, [segmentId]: next };
    outlines = { ...outlines, ...outlinesOf({ [segmentId]: next }) };
  }

  // The list of every variant, in the tab Variants

  const list = new VariantsList({ editionId, judged: takeJudged });
  $effect(() => {
    if (side !== 'variants') return;
    untrack(() => {
      if (readings !== 'none' && readings !== 'failed') return;
      readings = 'asked';
      void loadOutline();
    });
  });
  /** What the readings of the list are made with, but for the words of the edition. */
  const listContext = $derived<VariantContext>({
    sigla,
    groups: view.edition.conventions.groups,
    labelOf,
    order: sequence,
    orders: orderVariants,
  });
  const entries = $derived(
    readings === 'there' && side === 'variants'
      ? variantEntries(
          sequence,
          outlines,
          ordersWithReadings(orders, listContext),
          reviewedMap,
          labelOf,
        )
      : [],
  );
  const activeEntry = $derived(
    active
      ? (entries.find(
          ({ ref }) => ref.segmentId === active!.segmentId && ref.site.index === active!.siteIndex,
        )?.id ?? null)
      : null,
  );

  /** The variants ticked are judged once what was typed at any of them is saved and compared: its words name a variant. */
  function judgeTicked(ticked: VariantEntry[], how: (ticked: VariantEntry[]) => Promise<void>) {
    const waits = ticked.some(({ ref }) =>
      ref.outline.segments.some((x) => stale.has(x.segmentId)),
    );
    if (waits) toasts.info(s.workspace.stillSaving);
    else void how(ticked);
  }

  // Conjectures

  let conjectureOpen = $state(false);
  let conjectureDraft = $state.raw<ConjectureDraft | null>(null);
  let conjectureBusy = $state(false);
  /** Where a conjecture is registered: its passage, the segment it names, the site and the words it is anchored to. */
  let conjectureTarget: { passage: Id; segmentId: Id; site: Site; anchor: Id[] } | null = null;

  function openConjecture(segmentId?: Id, site?: Site) {
    if (!canEdit) return;
    let segment: SegmentViewClient | undefined;
    let target: Site | null = null;
    let named: Id | null = null;
    if (segmentId && site) {
      segment = views[segmentId];
      target = site;
    } else if (active && orderOfSiteIndex(active.siteIndex) === null) {
      // The selected words, which may be some of the active variant's; the variant where nothing is selected, or where it has no words.
      segment = views[active.segmentId];
      target = segment?.collation.sites.find((x) => x.index === active!.siteIndex) ?? null;
      if (segment && target && target.baseTo > target.baseFrom && selection.ids.length)
        target = siteForTokens(segment, selection.ids) ?? target;
    } else {
      const anchor = selection.caret ?? selection.ids[0] ?? null;
      const id = anchor ? segmentOfItem(stream, anchor) : caretSegment;
      segment = viewOf(id);
      named = id;
      if (segment)
        target = selection.ids.length
          ? siteForTokens(segment, selection.ids)
          : insertionSite(segment, selection.caret);
    }
    if (!segment || !target) return;
    if (isStale(segment)) {
      toasts.info(s.workspace.stillSaving);
      return;
    }
    // The segment the conjecture names: the one its words begin in, or the one the variant is.
    const firstWord = siteTokenIds(target, segment.baseUnits)[0];
    const segmentOfTarget =
      (target.index >= 0 ? unprintedAt(segment, target.index)?.segmentId : undefined) ??
      (target.index >= 0 ? standsIn(segment, target.index) : undefined) ??
      (firstWord ? segmentOfItem(stream, firstWord) : null) ??
      named ??
      segment.segmentId;
    let lemma = segment.baseUnits
      .slice(target.baseFrom, target.baseTo)
      .map((u) => u.text)
      .join(' ');
    let reading = '';
    const anchor = siteTokenIds(target, segment.baseUnits);
    // Words the editor typed are an emendation already in the text: register it as what it is,
    // a reading proposed against what the witnesses have.
    const typed =
      anchor.length > 0 &&
      anchor.every((id) => {
        const item = stream.items.find((i) => i.id === id);
        return item?.kind === 'token' && (!item.source || item.source.kind === 'editor');
      });
    if (typed) {
      reading = lemma;
      lemma = witnessedAt(segment, target) ?? lemma;
    }
    conjectureTarget = {
      passage: segment.segmentId,
      segmentId: segmentOfTarget,
      site: target,
      anchor,
    };
    conjectureDraft = {
      segmentLabel: labelOf[segmentOfTarget] ?? segment.label,
      lemma,
      kind: lemma ? 'substitution' : 'addition',
      reading,
      proposer: userName,
      note: '',
      extent: '',
      citations: [],
    };
    conjectureOpen = true;
  }

  async function submitConjecture(draft: ConjectureDraft, adoptIt: boolean) {
    const target = conjectureTarget;
    if (!target) return;
    conjectureBusy = true;
    try {
      const response = await fetch(`/api/editions/${editionId}/conjectures`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({
          segmentId: target.segmentId,
          kind: draft.kind,
          lemma: draft.lemma,
          reading: draft.reading,
          proposer: draft.proposer || null,
          note: draft.note || null,
          extent: draft.extent || null,
          anchorTokenIds: target.anchor,
          citations: draft.citations.map((c) => ({
            itemId: c.itemId,
            prenote: c.prenote || null,
            postnote: c.postnote || null,
          })),
          adopt: adoptIt,
        }),
      });
      if (!response.ok) throw new Error(await response.text());
      const { conjecture } = (await response.json()) as { conjecture: { id: Id } };
      conjectureOpen = false;
      refocus();
      const segment = views[target.passage];
      if (adoptIt && segment) {
        // A lacuna is posited after the words, not instead of them.
        const site =
          draft.kind === 'lacuna' && target.anchor.length
            ? insertionSite(segment, target.anchor[target.anchor.length - 1]!)
            : target.site;
        const attachment: Attachment = {
          kind: 'conjecture',
          id: conjecture.id,
          text: draft.reading,
          name: draft.proposer || PROPOSER_NOT_NAMED,
          conjectureKind: draft.kind,
        };
        const ops = opsForAttachment(
          stream,
          segment,
          site,
          attachment,
          target.segmentId,
          lineation,
        );
        const made = await makeAdoption(
          ops,
          adoptionAt(segment, site, attachment, {
            segmentId: target.segmentId,
            ids: wordsLeft(ops, segment, site, attachment),
            before: tokenBefore(target.anchor, segment, site),
          }),
        );
        // It was registered as adopted.
        if (!made) await postAdoption(conjecture.id, false);
      } else {
        stale = new Set([...stale, target.segmentId]);
        void refreshStale();
      }
    } catch {
      toasts.error(s.workspace.adoptFailed);
    } finally {
      conjectureBusy = false;
    }
  }

  // Segments

  let segmentOpen = $state(false);
  let segmentInitial = $state('');
  let segmentHasStart = $state(false);
  let segmentError = $state<string | null>(null);
  let segmentBusy = $state(false);
  let segmentToken: Id | null = null;

  async function loadScheme(): Promise<Scheme | null> {
    if (scheme) return scheme;
    const response = await fetch(`/api/works/${workId}/segments`);
    if (!response.ok) return null;
    scheme = ((await response.json()) as { scheme: Scheme }).scheme;
    return scheme;
  }

  async function requestSegment(tokenId: Id, current: string | null) {
    if (!canEdit) return;
    segmentToken = tokenId;
    const index = stream.items.findIndex((item) => item.id === tokenId);
    const item = stream.items[index];
    segmentHasStart = !!(item && item.kind !== 'break' && item.segment);
    let proposal = current ?? '';
    if (!proposal) {
      const known = await loadScheme();
      for (let i = index - 1; i >= 0 && known; i--) {
        const previous = stream.items[i]!;
        if (previous.kind !== 'break' && previous.segment?.segmentId) {
          proposal = nextLabel(known, labelOf[previous.segment.segmentId] ?? '') ?? '';
          break;
        }
      }
    }
    segmentInitial = proposal;
    segmentError = null;
    segmentOpen = true;
  }

  async function submitSegment(label: string) {
    const tokenId = segmentToken;
    if (!tokenId) return;
    segmentBusy = true;
    segmentError = null;
    try {
      const response = await fetch(`/api/works/${workId}/segments`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ label }),
      });
      if (!response.ok) {
        segmentError =
          ((await response.json().catch(() => ({}))) as { message?: string }).message ??
          response.statusText;
        return;
      }
      const { segments } = (await response.json()) as { segments: { id: Id; label: string }[] };
      const segment = segments[0]!;
      labelOf = { ...labelOf, [segment.id]: segment.label };
      const ops: Op[] = [{ t: 'set', id: tokenId, fields: { segment: { segmentId: segment.id } } }];
      api?.applyWhole(ops);
      segmentOpen = false;
      refocus();
      await session.flush();
    } finally {
      segmentBusy = false;
    }
  }

  async function removeSegmentStart() {
    const tokenId = segmentToken;
    if (!tokenId) return;
    const ops: Op[] = [{ t: 'set', id: tokenId, fields: { segment: undefined } }];
    api?.applyWhole(ops);
    segmentOpen = false;
    await session.flush();
  }

  // Notes

  /** The note the window writes or changes; null when it is closed. */
  let noteDraft = $state.raw<NoteDraft | null>(null);
  const noteOpen = $derived(noteDraft !== null);
  let noteBusy = $state(false);

  /** Note…: on the words selected in a segment, or on the segment where none are. */
  function openNote(segmentId: Id) {
    const tokenIds = api?.hasRange()
      ? selection.ids.filter((id) => segmentOfItem(stream, id) === segmentId)
      : [];
    noteDraft = noteOn(segmentId, tokenIds, { id: null, text: '', citations: [] });
  }

  function noteOn(
    segmentId: Id,
    tokenIds: Id[],
    said: Pick<NoteDraft, 'id' | 'text' | 'citations'>,
  ): NoteDraft {
    const units = viewOf(segmentId)?.baseUnits ?? [];
    const words = wordsOf(units, tokenIds);
    return { ...said, segmentId, tokenIds, segmentLabel: labelOf[segmentId] ?? '', words };
  }

  /** Edit… beside a note: the same window, with what the note says and cites. */
  async function editNote(segmentId: Id, noteId: Id) {
    const response = await fetch(`/api/editions/${editionId}/notes?id=${noteId}`);
    if (!response.ok) {
      toasts.error(ra.failed);
      return;
    }
    const { note } = (await response.json()) as {
      note: {
        text: string;
        tokenIds: Id[];
        citations: {
          itemId: Id;
          label: string;
          prenote: string | null;
          postnote: string | null;
        }[];
      };
    };
    const citations = note.citations.map((c) => ({
      itemId: c.itemId,
      label: c.label,
      prenote: c.prenote ?? '',
      postnote: c.postnote ?? '',
    }));
    noteDraft = noteOn(segmentId, note.tokenIds, { id: noteId, text: note.text, citations });
  }

  async function submitNote(draft: NoteDraft, text: string, citations: CitationDraft[]) {
    const { id, segmentId, tokenIds } = draft;
    noteBusy = true;
    try {
      const cited = citations.map((c) => ({
        itemId: c.itemId,
        prenote: c.prenote || null,
        postnote: c.postnote || null,
      }));
      const response = await fetch(`/api/editions/${editionId}/notes`, {
        method: id ? 'PATCH' : 'POST',
        headers: json,
        body: JSON.stringify({
          ...(id ? { id } : { segmentId, tokenIds }),
          text,
          citations: cited,
        }),
      });
      if (!response.ok) throw new Error(response.statusText);
      const cites = citations.map((c) => formatCitation(c.label, c.prenote, c.postnote));
      if (id)
        changeNotes(segmentId, (notes) =>
          notes.map((n) => (n.id === id ? { ...n, text, cites } : n)),
        );
      else {
        const { note } = (await response.json()) as { note: SegmentViewClient['notes'][number] };
        changeNotes(segmentId, (notes) => [...notes, { ...note, segmentId, cites }]);
      }
      noteDraft = null;
    } catch {
      toasts.error(s.workspace.saveError(''));
    } finally {
      noteBusy = false;
    }
  }

  /** The notes of the passage that holds a segment, changed on show without asking for the passage again. */
  function changeNotes(
    segmentId: Id,
    change: (notes: SegmentViewClient['notes']) => SegmentViewClient['notes'],
  ) {
    const segment = viewOf(segmentId);
    if (segment)
      views = { ...views, [segment.segmentId]: { ...segment, notes: change(segment.notes) } };
  }

  /** The note the window asks about: it is deleted only when the window is confirmed. */
  let noteToDelete = $state<{ segmentId: Id; noteId: Id } | null>(null);
  let noteDeleteOpen = $state(false);

  function askDeleteNote(segmentId: Id, noteId: Id) {
    noteToDelete = { segmentId, noteId };
    noteDeleteOpen = true;
  }

  /** Deletes the note; a refusal is returned to the window. */
  async function deleteNote(): Promise<string | null> {
    if (!noteToDelete) return null;
    const { segmentId, noteId } = noteToDelete;
    const response = await fetch(`/api/editions/${editionId}/notes`, {
      method: 'DELETE',
      headers: json,
      body: JSON.stringify({ id: noteId }),
    });
    if (!response.ok) return ra.failed;
    changeNotes(segmentId, (notes) => notes.filter((n) => n.id !== noteId));
    return null;
  }

  // Inserting objects at the caret

  let objectOpen = $state(false);
  let objectKind = $state<InsertKind>('head');
  /**
   * What an item of the Insert menu does, once the menu is gone: a menu that
   * is still closing takes the focus back, from the field of what it opened.
   */
  let afterMenu: (() => void) | null = null;

  function insertMenuClosed(event: Event) {
    const next = afterMenu;
    if (!next) return;
    afterMenu = null;
    event.preventDefault();
    setTimeout(next);
  }

  function openInsert(kind: InsertKind) {
    if (!canEdit) return;
    objectKind = kind;
    objectOpen = true;
  }

  function insertObject(kind: InsertKind, text: string) {
    objectOpen = false;
    if (!api) return;
    if (kind === 'lacuna') api.insertObject('lacuna', text ? { extent: text } : {});
    else if (kind === 'margin') api.insertObject('paratext', { type: 'margin' }, text);
    else api.insertObject('paratext', { type: kind }, text);
    refocus();
  }

  /** The heading, note or lacuna whose window is open. */
  let objectAsked = $state.raw<Obj | null>(null);

  /** Open the window of something in the text that is no word, to change what it says or to remove it; a speaker has its field. */
  function openObject(id: string) {
    const obj = stream.items.find((item) => item.id === id);
    if (!canEdit || obj?.kind !== 'object') return;
    if (isSpeaker(obj)) askSpeaker({ kind: 'change', id });
    else objectAsked = obj;
  }

  // Speakers

  let speakerAsked = $state.raw<SpeakerRequest | null>(null);
  let speakerKeepOpen = $state(false);
  let speakerField = $state<SpeakerField | null>(null);

  /** Speaker…: at the caret, or in place of the one word selected. */
  function openSpeaker() {
    if (!canEdit || !api) return;
    const caret = api.caretPlace();
    askSpeaker(
      speakerPlace(stream, {
        word: (api.hasRange() ? selection.ids[0] : null) ?? selection.caret,
        instead: selectedByStep ? null : api.selectedWhole(),
        after: caret && 'after' in caret ? caret.after : null,
      }),
    );
  }

  /** Open the field at a place, or take it there. */
  function askSpeaker(place: SpeakerPlace) {
    const item = stream.items.find((x) => x.id === place.id);
    const name = place.kind === 'change' && isSpeaker(item) ? (item.text ?? '') : null;
    speakerAsked = {
      place,
      persons: personsOf(stream),
      proposal: proposedSpeaker(stream, place),
      current: name === null ? null : { name, places: placesOf(stream, name) },
      instead: place.kind === 'instead' && item?.kind === 'token' ? item.form : null,
    };
    const rect = speakerRect();
    const pane = editorColumn?.getBoundingClientRect();
    if (place.id && pane && (!rect || rect.top < pane.top || rect.bottom > pane.bottom))
      api?.scrollToToken(place.id);
  }

  function speakerRect() {
    const place = speakerAsked?.place;
    return place ? (api?.itemRect(place.kind === 'after' ? null : place.id) ?? null) : null;
  }

  /** The place the field stands at is in view, which it leaves when the text is scrolled. */
  const speakerSeen = $derived.by(() => {
    void speakerAsked;
    void selectionTick;
    const rect = speakerRect();
    const pane = api?.paneRect();
    return !!rect && !!pane && rect.bottom > pane.top && rect.top < pane.bottom;
  });

  /**
   * A key while the field is open is the field's, also where the text has the
   * focus: none comes to the text unseen. Where the field is out of sight with
   * its word, the first key brings both into view and does nothing else.
   */
  function onSpeakerKey(event: KeyboardEvent): boolean {
    if (!speakerAsked || !(event.target instanceof Element)) return false;
    if (/^(Escape|Shift|Control|Alt|AltGraph|Meta|CapsLock)$/u.test(event.key)) return false;
    const inField = event.target.closest('.speaker-field') !== null;
    if (!inField && !event.target.closest('.cm-content')) return false;
    if (!speakerSeen) {
      event.preventDefault();
      event.stopPropagation();
      const at = speakerAsked.place.id ?? stream.items[0]?.id;
      if (at) api?.scrollToToken(at);
      speakerField?.focus();
    } else if (inField) return false;
    else speakerField?.takeKey(event);
    return true;
  }

  function putSpeaker(name: string, everywhere: boolean) {
    const place = speakerAsked?.place;
    if (!place) return;
    const ops =
      place.kind === 'change'
        ? renameOps(stream, place.id, name, everywhere)
        : speakerOps(stream, place, name);
    const [put] = place.kind === 'change' ? [place.id] : insertedIds(ops);
    if (ops.length) api?.applyWhole(ops);
    // Kept open, it stands on the speaker put in until a click takes it to the next place.
    if (speakerKeepOpen && put && stream.items.some((item) => item.id === put))
      askSpeaker({ kind: 'change', id: put });
    else closeSpeaker();
  }

  function removeSpeaker() {
    const place = speakerAsked?.place;
    if (place?.kind === 'change') api?.removeObject(place.id);
    if (speakerKeepOpen) openSpeaker();
    else closeSpeaker();
  }

  /** Back to the text, unless a click has given the focus to something else. */
  function closeSpeaker() {
    speakerAsked = null;
    setTimeout(() => {
      const on = document.activeElement;
      if (!on || on === document.body || on.closest('.speaker-field')) api?.focus();
    });
  }

  /** Ctrl+Z in the field, where nothing is typed in it, is the text's; the field goes to where the caret then is. */
  function undoFromSpeaker(redo: boolean) {
    if (redo) api?.redo();
    else api?.undo();
    openSpeaker();
  }

  /** The pointer went down on the text, and not on something that is no word, whose click opens what it is. */
  let textPressed = false;

  function onTextPress(event: MouseEvent) {
    const on = event.target instanceof Element ? event.target : null;
    textPressed =
      event.button === 0 &&
      !!on?.closest('.cm-content') &&
      !on.closest('.cm-object, .cm-point-mark');
  }

  /**
   * With the field kept open, a click on a word takes it there; else it closes
   * the field. It is done when the pointer is released and does not wait for
   * the click, which the browser leaves out where the word has been drawn anew
   * under the pointer, as the words of a variant are when it becomes the
   * active one.
   */
  function onPointerReleased() {
    const pressed = textPressed;
    textPressed = false;
    if (!pressed) return;
    // A click where the caret stands already is a click on that word as well: a step may have left another variant the active one.
    if (!speakerAsked) onSelection(selection.ids, selection.caret);
    else if (speakerKeepOpen) openSpeaker();
    else closeSpeaker();
  }

  /** What is put in without a key, by dictation or a paste, does not come to the text either while the field is open. */
  function onTextInput(event: InputEvent) {
    if (!speakerAsked || !(event.target instanceof Element)) return;
    if (!event.target.closest('.cm-content')) return;
    event.preventDefault();
    event.stopPropagation();
    speakerField?.takeText(event.data ?? '');
  }

  // Copying text from a transcript of the conspectus

  let copyOpen = $state(false);
  let copyBusy = $state(false);
  let copyError = $state<string | null>(null);
  const copyTranscripts = $derived(
    sigla.flatMap((x) =>
      x.transcriptionId
        ? [{ transcriptionId: x.transcriptionId, siglum: x.siglum, witnessName: x.witnessName }]
        : [],
    ),
  );

  /** Open the window once what the editor has typed is saved, so that it counts against the text as it is. */
  async function openCopy() {
    if (!canEdit || copyTranscripts.length === 0) return;
    copyError = null;
    await session.flush();
    copyOpen = true;
  }

  /** Copy on the server, against the text with every change of the editor saved, and start again from what it then has. */
  async function copyText(range: CopyRange) {
    copyBusy = true;
    copyError = null;
    try {
      await session.flush();
      if (session.state.pending > 0)
        throw new Error(session.state.error ?? s.dialogs.copyText.failed);
      const response = await fetch(`/api/editions/${editionId}/copy-text`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ ...range, fromVersion: session.state.version }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(data?.message ?? s.dialogs.copyText.failed);
      }
      copyOpen = false;
      // A change made on the server, as an undo in the history is: the editor starts again from it.
      await onHistoryChanged();
    } catch (cause) {
      copyError = cause instanceof Error ? cause.message : s.dialogs.copyText.failed;
    } finally {
      copyBusy = false;
    }
  }

  /** Back to the text once a dialog has closed and handed focus back to its trigger. */
  function refocus() {
    setTimeout(() => api?.focus(), 250);
  }

  // Keyboard: Alt with arrows, digits and letters, caught before the editor's own Alt bindings.

  /** What reads the keys itself: the fields one types or chooses in. A box to tick is none. */
  const FIELDS = 'input:not([type=checkbox]), textarea, select';

  /**
   * Ctrl+Z and its fellows are the text's wherever the focus is, as on the
   * row of the band that has just been adopted: but in the text itself, which
   * reads them, in a field, and in a window.
   */
  function onUndoKey(event: KeyboardEvent): boolean {
    const asked = canEdit ? undoKey(event) : null;
    const target = event.target instanceof Element ? event.target : null;
    if (!asked || target?.closest(`${FIELDS}, .cm-content, [role=dialog]`)) return false;
    if (asked === 'undo') api?.undo();
    else api?.redo();
    return true;
  }

  function onKey(event: KeyboardEvent) {
    if (onSpeakerKey(event)) return;
    if (onUndoKey(event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target instanceof Element && event.target.closest(FIELDS)) return;
    let handled = true;
    if (event.shiftKey && canEdit && event.key === 'ArrowUp') void moveLines(-1);
    else if (event.shiftKey && canEdit && event.key === 'ArrowDown') void moveLines(1);
    else if (event.key === 'ArrowDown') step(1, false);
    else if (event.key === 'ArrowUp') step(-1, false);
    else if (event.code === 'KeyN') step(1, true);
    else if (canEdit && /^Digit[1-9]$/.test(event.code)) adoptNth(Number(event.code.slice(5)));
    else if (canEdit && event.code === 'KeyK' && active) void review(active, true);
    else if (canEdit && event.code === 'KeyM' && active) void judge(active);
    else if (canEdit && event.code === 'KeyC') openConjecture();
    else if (canEdit && event.code === 'KeyI') openSpeaker();
    else handled = false;
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function onBeforeUnload(event: BeforeUnloadEvent) {
    if (session.state.pending > 0 || session.state.saving) event.preventDefault();
  }

  // Segments come as the window reaches them, and the outline of the whole text once the editor is open.
  $effect(() => {
    void windowIds;
    untrack(() => void ensureShown());
  });
  onMount(() => {
    void loadOutline();
  });

  onMount(() => {
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mouseup', onPointerReleased);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mouseup', onPointerReleased);
      window.removeEventListener('beforeunload', onBeforeUnload);
      void session.flush().finally(() => session.close());
    };
  });

  // The panes the editor can resize: the side pane's width, the apparatus band's height.
  let workspaceEl = $state<HTMLElement | null>(null);
  let upperEl = $state<HTMLElement | null>(null);
  const sidePane = new PaneSize('edition.side', { min: 260, max: 1000, fallback: 384 });
  const band = new PaneSize('edition.band', {
    min: 96,
    max: 2000,
    fallback: 300,
    initial: () => window.innerHeight * 0.34,
  });
  onMount(() => {
    sidePane.restore();
    band.restore();
  });

  // The floating marks under a selection

  let editorColumn = $state<HTMLElement | null>(null);
  /** Bumped when a pointer or key is released over the text: the selection may have grown without a new word in it. */
  let selectionTick = $state(0);
  /** The size of the row of marks, as it was last shown. */
  let barWidth = $state(420);
  let barHeight = $state(34);
  // The row moves with the text.
  $effect(() => {
    const moved = () => selectionTick++;
    const column = editorColumn;
    column?.addEventListener('scroll', moved, { capture: true, passive: true });
    return () => column?.removeEventListener('scroll', moved, { capture: true });
  });
  const toolbarAt = $derived.by(() => {
    void selection;
    void selectionTick;
    if (
      !canEdit ||
      !api ||
      selection.ids.length === 0 ||
      onlyLit ||
      !editorColumn ||
      conjectureOpen ||
      noteOpen ||
      segmentOpen ||
      objectOpen
    )
      return null;
    const rect = api.selectionRect();
    const size = { width: barWidth, height: barHeight };
    const at = rect && selectionBarAt(rect, api.paneRect(), size);
    if (!at) return null;
    const box = editorColumn.getBoundingClientRect();
    return { top: at.top - box.top, left: at.left - box.left };
  });

  function mark(kind: string) {
    api?.toggleMark(kind);
  }

  // The Paragraph menu offers the kind the paragraphs of the selection are not.
  let paragraphMenuOpen = $state(false);
  let kindAtSelection = $state<Lineation | null>(null);
  $effect(() => {
    if (paragraphMenuOpen) kindAtSelection = api?.lineationAtSelection() ?? null;
  });

  // The side pane: the variants, the witnesses, and the history, whose panel loads when first opened.

  let HistoryPanel = $state<
    typeof import('$lib/components/history/HistoryPanel.svelte').default | null
  >(null);
  $effect(() => {
    if (side === 'history' && !HistoryPanel) {
      import('$lib/components/history/HistoryPanel.svelte').then((module) => {
        HistoryPanel = module.default;
      });
    }
  });
  const sideTabs: Tab[] = [
    { value: 'variants', label: s.variants.title },
    { value: 'witnesses', label: s.workspace.witnesses },
    { value: 'history', label: s.workspace.history },
  ];

  async function onHistoryChanged() {
    // A revert or an undo made a new changeset on the server: start again from it.
    await session.flush();
    location.reload();
  }
</script>

<div
  class="workspace grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto_auto] bg-page"
  bind:this={workspaceEl}
  style:--side-pane="{sidePane.value}px"
  style:--band="{band.value}px"
>
  <div
    class="grid min-h-0 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto_min(var(--side-pane),60%)]"
    bind:this={upperEl}
  >
    <div
      class="relative flex min-h-0 flex-col"
      bind:this={editorColumn}
      style:--sign-supplied-open={quoted(signs.supplied[0])}
      style:--sign-supplied-close={quoted(signs.supplied[1])}
      style:--sign-deleted-open={quoted(signs.deleted[0])}
      style:--sign-deleted-close={quoted(signs.deleted[1])}
      style:--sign-crux={quoted(signs.crux)}
      onpointerup={() => setTimeout(() => selectionTick++, 0)}
      onkeyup={() => selectionTick++}
      onmousedowncapture={onTextPress}
      onbeforeinputcapture={onTextInput}
      onfocusin={() => (inText = true)}
      onfocusout={onFocusLeaves}
      role="presentation"
    >
      {#if canEdit}
        <!-- A row of its own above the text: prose runs to the right edge, where menus laid over the text would cover it. -->
        <div class="flex shrink-0 items-center justify-end gap-1 px-3 pt-2">
          <Menu
            bind:open={paragraphMenuOpen}
            label={s.dialogs.paragraph.menu}
            triggerVariant="ghost"
            triggerSize="sm"
            align="end"
          >
            {#snippet trigger()}{s.dialogs.paragraph.menu}{/snippet}
            <MenuItem
              disabled={kindAtSelection === 'verse'}
              onSelect={() => api?.setLineation('verse')}>{s.dialogs.paragraph.verse}</MenuItem
            >
            <MenuItem
              disabled={kindAtSelection === 'prose'}
              onSelect={() => api?.setLineation('prose')}>{s.dialogs.paragraph.prose}</MenuItem
            >
            <MenuSeparator />
            <MenuItem onSelect={() => api?.newParagraph()}>{s.dialogs.paragraph.begin}</MenuItem>
          </Menu>
          <Menu
            label={s.dialogs.insert.menu}
            triggerVariant="ghost"
            triggerSize="sm"
            align="end"
            onCloseAutoFocus={insertMenuClosed}
          >
            {#snippet trigger()}{s.dialogs.insert.menu}{/snippet}
            <MenuItem onSelect={() => (afterMenu = openSpeaker)}
              >{s.dialogs.insert.speaker}…</MenuItem
            >
            <MenuItem onSelect={() => (afterMenu = () => openInsert('head'))}
              >{s.dialogs.insert.head}…</MenuItem
            >
            <MenuItem onSelect={() => (afterMenu = () => openInsert('stage'))}
              >{s.dialogs.insert.stageMenu}…</MenuItem
            >
            <MenuItem onSelect={() => (afterMenu = () => openInsert('margin'))}
              >{s.dialogs.insert.marginMenu}…</MenuItem
            >
            <MenuItem onSelect={() => (afterMenu = () => openInsert('lacuna'))}
              >{s.dialogs.insert.lacuna}…</MenuItem
            >
            <MenuItem onSelect={() => (afterMenu = () => openConjecture())}
              >{s.dialogs.insert.conjecture}</MenuItem
            >
            <MenuSeparator />
            <MenuItem disabled={copyTranscripts.length === 0} onSelect={() => void openCopy()}
              >{s.dialogs.copyText.menu}</MenuItem
            >
            <MenuItem onSelect={() => language.show()}>{s.language.item}</MenuItem>
          </Menu>
        </div>
      {/if}
      {#if stream.items.length === 0}
        <div
          class="flex shrink-0 flex-wrap items-center gap-3 bg-surface px-6 pt-4 font-sans text-sm"
        >
          <span class="text-ink-soft">{s.dialogs.copyText.empty}</span>
          {#if canEdit}
            <Button
              size="sm"
              variant="secondary"
              disabled={copyTranscripts.length === 0}
              onclick={() => void openCopy()}>{s.dialogs.copyText.menu}</Button
            >
          {/if}
        </div>
      {/if}
      <TextEditor
        {stream}
        form="written"
        readonly={!canEdit}
        lineNumbers={false}
        {lineation}
        segmentLabels={labelOf}
        {tokenClasses}
        {marginMarks}
        onmarginmark={(key) => void openUnprinted(key)}
        onops={onEditorOps}
        onselection={onSelection}
        onrequestsegment={(id, current) => void requestSegment(id, current)}
        onobject={openObject}
        bind:api
        class="min-h-0 flex-1 px-2 {onlyLit ? 'only-lit' : ''}"
      />
      {#if toolbarAt && !speakerAsked}
        <div
          class="absolute z-20 flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-1 font-sans text-xs shadow-pop"
          style={`top:${toolbarAt.top}px;left:${toolbarAt.left}px`}
          bind:offsetWidth={barWidth}
          bind:offsetHeight={barHeight}
          role="toolbar"
          aria-label={s.dialogs.insert.marks}
        >
          <button
            type="button"
            class="rounded px-2 py-1 hover:bg-sunken"
            onpointerdown={(e) => e.preventDefault()}
            onclick={() => mark('supplied')}>{s.workspace.supplied}</button
          >
          <button
            type="button"
            class="rounded px-2 py-1 hover:bg-sunken"
            onpointerdown={(e) => e.preventDefault()}
            onclick={() => mark('surplus')}>{s.workspace.deleted}</button
          >
          <button
            type="button"
            class="rounded px-2 py-1 hover:bg-sunken"
            onpointerdown={(e) => e.preventDefault()}
            onclick={() => mark('crux')}>{s.workspace.crux}</button
          >
          <span class="mx-1 h-4 w-px bg-line"></span>
          <button
            type="button"
            class="rounded px-2 py-1 hover:bg-sunken"
            title="Alt+Shift+↑"
            onpointerdown={(e) => e.preventDefault()}
            onclick={() => void moveLines(-1)}>{s.workspace.lineUp}</button
          >
          <button
            type="button"
            class="rounded px-2 py-1 hover:bg-sunken"
            title="Alt+Shift+↓"
            onpointerdown={(e) => e.preventDefault()}
            onclick={() => void moveLines(1)}>{s.workspace.lineDown}</button
          >
          <span class="mx-1 h-4 w-px bg-line"></span>
          <button
            type="button"
            class="rounded px-2 py-1 hover:bg-sunken"
            onpointerdown={(e) => e.preventDefault()}
            onclick={() => openConjecture()}>{s.register}</button
          >
          <button
            type="button"
            class="rounded px-2 py-1 hover:bg-sunken"
            onpointerdown={(e) => e.preventDefault()}
            onclick={() => {
              const id = selection.ids[0] ? segmentOfItem(stream, selection.ids[0]) : null;
              if (id) openNote(id);
            }}>{s.note}</button
          >
        </div>
      {/if}
    </div>

    <Splitter
      class="hidden lg:block"
      pane={sidePane}
      axis="x"
      side="after"
      container={upperEl}
      label={s.workspace.resizeSide}
    />
    <aside class="hidden min-h-0 flex-col lg:flex">
      <div class="border-b border-line px-3 pt-2">
        <Tabs tabs={sideTabs} bind:value={side} label={s.workspace.sidePane} />
      </div>
      <div class="min-h-0 flex-1">
        {#if side === 'history' && HistoryPanel}
          <HistoryPanel
            kind="edition"
            documentId={editionId}
            currentVersion={lastVersion}
            {labelOf}
            {canEdit}
            onchanged={onHistoryChanged}
            numberEvery={view.edition.conventions.numberEvery}
            {lineation}
          />
        {:else if side === 'variants'}
          <VariantsPane
            {list}
            {entries}
            loading={readings === 'asked' || !outlineReady}
            failed={readings === 'failed'}
            sigla={siglaOrderOf(sigla)}
            groups={view.edition.conventions.groups}
            active={activeEntry}
            {canEdit}
            lang={view.languages[0] ?? ''}
            ongo={(ref, event) => void goTo(ref, event instanceof MouseEvent && byPointer(event))}
            onkeep={(ticked) => judgeTicked(ticked, (x) => list.keep(x))}
            onminor={(ticked) => judgeTicked(ticked, (x) => list.minor(x))}
          />
        {:else}
          <WitnessPane
            {sigla}
            segmentIds={shownWithUnprinted}
            caretSegment={caretSegment ?? centreOfActive()}
            {labelOf}
            highlightTokenIds={witnessHighlight}
            highlightSegmentIds={witnessSegments}
            bind:selected={witnessSiglum}
            bind:mode={witnessMode}
            onpick={pickWitnessWord}
            {onsigla}
          />
        {/if}
      </div>
    </aside>
  </div>

  <Splitter
    pane={band}
    axis="y"
    side="after"
    container={workspaceEl}
    label={s.workspace.resizeBand}
  />
  <section class="flex min-h-0 flex-col bg-surface" style:height="var(--band)">
    <div
      class="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-1.5 font-sans text-xs text-ink-soft"
    >
      <span class="font-semibold text-ink">{s.apparatus}</span>
      <span
        >{!outlineReady
          ? s.workspace.counting
          : unreviewed === 0
            ? s.allReviewed
            : s.workspace.toReview(unreviewed, allSites)}</span
      >
      <span class="flex items-center gap-1">
        <Button
          size="sm"
          variant="ghost"
          onclick={(event: MouseEvent) => step(-1, false, byPointer(event))}
          title={s.workspace.previousSite}>‹</Button
        >
        <Button
          size="sm"
          variant="ghost"
          onclick={(event: MouseEvent) => step(1, false, byPointer(event))}
          title={s.workspace.nextSite}>›</Button
        >
        <Button
          size="sm"
          variant="secondary"
          disabled={!outlineReady || unreviewed === 0}
          onclick={(event: MouseEvent) => step(1, true, byPointer(event))}
          >{s.workspace.nextUnreviewed}</Button
        >
      </span>
      {#if lastAdoption}
        <Button size="sm" variant="ghost" onclick={undoAdoption}
          >{s.workspace.undoAdoption(lastAdoption)}</Button
        >
      {/if}
      <span class="ml-auto flex items-center gap-4">
        <Checkbox bind:checked={colourBySource}>{s.workspace.colourBySource}</Checkbox>
      </span>
    </div>
    <div class="min-h-0 flex-1">
      <ApparatusBand
        segmentIds={windowIds}
        segments={windowSegments}
        {active}
        {reviewed}
        {canEdit}
        context={variantContext}
        lang={view.languages[0]}
        busy={[...stale]}
        onadopt={(segmentId, site, choice) => void adopt(segmentId, site, choice)}
        onkeep={(at, flag) => void review(at, flag)}
        onkind={(segmentId, site) => void setKind(segmentId, site)}
        onminor={(at) => void judge(at)}
        onregister={(segmentId, site) => openConjecture(segmentId, site)}
        onfocus={(at, site, event) => {
          if (site) focusSite(at.segmentId, site);
          else focusOrder(at);
          if (byPointer(event)) api?.focus();
        }}
        onwitness={showWitness}
        onnote={openNote}
        oneditnote={(segmentId, noteId) => void editNote(segmentId, noteId)}
        ondeletenote={askDeleteNote}
        ontakecurrent={takeCurrent}
      />
    </div>
    <p class="border-t border-line px-4 py-1 font-sans text-[0.7rem] text-ink-muted">
      {s.workspace.keys}
    </p>
  </section>
</div>

<LanguageDialog {language} />

<CopyTextDialog
  bind:open={copyOpen}
  {editionId}
  transcripts={copyTranscripts}
  busy={copyBusy}
  error={copyError}
  oncopy={(range) => void copyText(range)}
  oncancel={() => (copyOpen = false)}
/>
<ConjectureDialog
  bind:open={conjectureOpen}
  draft={conjectureDraft}
  busy={conjectureBusy}
  onsubmit={(draft, adoptIt) => void submitConjecture(draft, adoptIt)}
  oncancel={() => (conjectureOpen = false)}
/>
<SegmentDialog
  bind:open={segmentOpen}
  initial={segmentInitial}
  hasStart={segmentHasStart}
  error={segmentError}
  busy={segmentBusy}
  onsubmit={(label) => void submitSegment(label)}
  onremove={() => void removeSegmentStart()}
  oncancel={() => (segmentOpen = false)}
/>
<ObjectDialog
  bind:open={objectOpen}
  bind:kind={objectKind}
  oninsert={insertObject}
  oncancel={() => (objectOpen = false)}
/>
<SpeakerField
  bind:this={speakerField}
  request={speakerAsked}
  bind:keepOpen={speakerKeepOpen}
  root={editorColumn}
  placeRect={speakerRect}
  seen={speakerSeen}
  onput={putSpeaker}
  onremove={removeSpeaker}
  onundo={undoFromSpeaker}
  onclose={closeSpeaker}
/>
<ConfirmDialog
  bind:open={noteDeleteOpen}
  title={ra.note.deleteTitle}
  description={ra.note.deleteBody}
  confirmLabel={ra.note.deleteVerb}
  onconfirm={deleteNote}
  done={ra.note.deleted}
/>
<ObjectWindow
  obj={objectAsked}
  onsave={(obj, fields) => api?.setObject(obj.id, fields)}
  onremove={(obj) => api?.removeObject(obj.id)}
  onclose={() => {
    objectAsked = null;
    refocus();
  }}
/>
<NoteDialog
  draft={noteDraft}
  busy={noteBusy}
  onsubmit={(draft, text, citations) => void submitNote(draft, text, citations)}
  oncancel={() => (noteDraft = null)}
/>

<style>
  .workspace :global(.vs-site) {
    text-decoration-line: underline;
    text-decoration-style: dotted;
    text-decoration-color: color-mix(in srgb, var(--color-accent) 70%, transparent);
    text-underline-offset: 0.22em;
    text-decoration-thickness: 1.5px;
  }
  .workspace :global(.vs-active) {
    background: var(--color-accent-soft);
    border-radius: 2px;
  }
  /* Lit as the variant one is at, and not as words that what is typed would replace. */
  .workspace
    :global(.only-lit .cm-editor > .cm-scroller > .cm-selectionLayer .cm-selectionBackground) {
    background: transparent;
  }
  .workspace :global(.vs-conjecture) {
    color: var(--color-accent);
  }
  .workspace :global(.vs-editor) {
    color: var(--color-warning);
  }
  .workspace :global(.vs-drift) {
    text-decoration-line: underline;
    text-decoration-style: wavy;
    text-decoration-color: var(--color-warning);
    text-underline-offset: 0.25em;
  }
</style>
