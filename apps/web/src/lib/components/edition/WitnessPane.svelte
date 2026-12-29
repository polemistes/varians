<script lang="ts">
  /**
   * The witness pane of the edition editor: one witness's text, or its
   * facsimile, for the segments on screen, in the order the witness has them,
   * with the words of the current site lit. It follows the caret: the lit
   * words, else the caret's segment, are kept in view. Clicking a word adopts
   * that witness at the site covering it.
   * The image is the page the words stand on, mapped to it or not.
   */
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import ListOrdered from '@lucide/svelte/icons/list-ordered';
  import { isNotTranscribed, type Item, type ZoneGeometry } from '@varians/core';
  import { IconButton, Select, Spinner, Tabs, type Tab } from '$lib/components/ui';
  import type { FacsimileApi, FacsimileSource, FacsimileZone } from '$lib/facsimile/types';
  import { gapSign } from '$lib/reader/marks';
  import { witnessRows } from '$lib/reader/witness-rows';
  import type { SiglumClient, WitnessSegment } from '$lib/edition/types';
  import { editor as s } from '$lib/strings/editor';

  interface Props {
    sigla: SiglumClient[];
    /** Segment ids on screen, in the edition's order. */
    segmentIds: string[];
    /** The segment the caret is in. */
    caretSegment?: string | null;
    labelOf: Record<string, string>;
    /** Witness token ids to light: the current site's reading of the chosen witness. */
    highlightTokenIds: string[];
    /** The segments whose order the current variant is about: lit, whole. */
    highlightSegmentIds?: string[];
    selected?: string | null;
    mode?: 'text' | 'image';
    onpick?: (segmentId: string, tokenId: string) => void;
    onhover?: (tokenId: string | null) => void;
    /** Opens the window where the witnesses and their sigla are chosen. */
    onsigla?: () => void;
  }

  let {
    sigla,
    segmentIds,
    caretSegment = null,
    labelOf,
    highlightTokenIds,
    highlightSegmentIds = [],
    selected = $bindable(null),
    mode = $bindable('text'),
    onpick,
    onhover,
    onsigla,
  }: Props = $props();

  const current = $derived(sigla.find((x) => x.siglum === selected) ?? sigla[0] ?? null);
  $effect(() => {
    if (!selected && sigla.length) selected = sigla[0]!.siglum;
  });

  const transcriptionId = $derived(current?.transcriptionId ?? null);

  const tabs: Tab[] = [
    { value: 'text', label: s.witness.text },
    { value: 'image', label: s.witness.image },
  ];

  let form = $state<'read' | 'written'>('read');
  let keepsWrittenForm = $state(false);
  let loading = $state(false);
  let segments = $state<Record<string, WitnessSegment>>({});
  const idsOnScreen = $derived(segmentIds.join(','));

  // Fetch the segments of the chosen transcription when the witness or the window changes; an answer
  // that comes after another has been asked for is left.
  $effect(() => {
    const id = transcriptionId;
    const ids = idsOnScreen;
    if (!id || !ids) {
      segments = {};
      loading = false;
      return;
    }
    let late = false;
    loading = true;
    fetch(`/api/transcriptions/${id}/segments?ids=${encodeURIComponent(ids)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.statusText))))
      .then((data: { segments: Record<string, WitnessSegment>; keepsWrittenForm: boolean }) => {
        if (late) return;
        segments = data.segments;
        keepsWrittenForm = data.keepsWrittenForm;
      })
      .catch(() => {
        if (!late) segments = {};
      })
      .finally(() => {
        if (!late) loading = false;
      });
    return () => {
      late = true;
    };
  });

  const lit = $derived(new Set(highlightTokenIds));
  const litSegments = $derived(new Set(highlightSegmentIds));

  const rows = $derived(witnessRows(segmentIds, (id) => segments[id]?.runs));

  // Follow the caret: when it moves on, or the text comes, the lit words, else the caret's segment, are
  // brought into view. One that has been scrolled away by hand stays away until then.
  let textEl = $state<HTMLElement | null>(null);
  $effect(() => {
    void rows;
    void highlightTokenIds.join(',');
    void highlightSegmentIds.join(',');
    const at = caretSegment;
    if (!textEl) return;
    const target =
      textEl.querySelector('[data-lit]') ??
      (at ? textEl.querySelector(`[data-segment="${CSS.escape(at)}"]`) : null);
    if (!target) return;
    const view = textEl.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    if (box.top >= view.top && box.bottom <= view.bottom) return;
    const middle = (view.height - Math.min(box.height, view.height)) / 2;
    textEl.scrollTo({ top: textEl.scrollTop + box.top - view.top - middle, behavior: 'smooth' });
  });

  // Facsimile: the page the words stand on, mapped or not: the page of the run holding the
  // first lit word, else of the first run on screen. The arrows browse the witness's pages; a new site
  // returns the pane to following the words.
  type Shown =
    | { kind: 'none' }
    | { kind: 'unplaced' }
    | { kind: 'no-image'; pageId: string; label: string }
    | {
        kind: 'image';
        pageId: string;
        label: string;
        source: FacsimileSource;
        zones: FacsimileZone[];
      };
  let image = $state<Shown>({ kind: 'none' });
  let imageLoading = $state(false);
  /** The transcript and page the image is of, so that coming back to it fetches nothing. */
  let imageFor = '';
  /** A page chosen with the arrows, until the words move on. */
  let browsed = $state<string | null>(null);
  let witnessPages = $state<{ id: string; label: string }[]>([]);
  let pagesFor = '';

  $effect(() => {
    void highlightTokenIds.join(',');
    browsed = null;
  });

  // The witness's pages, for the arrows.
  $effect(() => {
    const witnessId = current?.witnessId;
    if (mode !== 'image' || !witnessId || witnessId === pagesFor) return;
    pagesFor = witnessId;
    fetch(`/api/witnesses/${encodeURIComponent(witnessId)}/pages`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.statusText))))
      .then((data: { pages: { id: string; label: string }[] }) => {
        witnessPages = data.pages.map((p) => ({ id: p.id, label: p.label }));
      })
      .catch(() => {
        witnessPages = [];
      });
  });

  /** The page the words stand on: undefined when no word of the witness is on screen, null when they are on no page. */
  const followed = $derived.by((): string | null | undefined => {
    const runs = segmentIds.flatMap((id) => segments[id]?.runs ?? []);
    for (const token of highlightTokenIds) {
      const run = runs.find((r) => r.items.some((i) => i.id === token));
      if (run) return pageWithin(run, token);
    }
    const first = runs.find((r) => r.items.some((i) => i.kind === 'token'));
    return first ? first.pageId : undefined;
  });

  /** The page a word stands on within a run: the run's page, or a page break inside the run before it. */
  function pageWithin(run: WitnessSegment['runs'][number], token: string): string | null {
    let page = run.pageId;
    for (const item of run.items) {
      if (item.kind === 'break' && item.type === 'page') page = item.pageId ?? page;
      if (item.id === token) break;
    }
    return page;
  }

  const shownPage = $derived(browsed ?? followed);

  $effect(() => {
    const id = transcriptionId;
    if (mode !== 'image' || !id) return;
    const pageId = shownPage;
    const key = `${id}|${pageId}`;
    if (pageId && key === imageFor) {
      imageLoading = false;
      return;
    }
    if (!pageId) {
      image = { kind: pageId === null ? 'unplaced' : 'none' };
      imageFor = '';
      imageLoading = false;
      return;
    }
    let late = false;
    imageLoading = true;
    fetch(`/api/transcriptions/${id}/zones?page=${encodeURIComponent(pageId)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.statusText))))
      .then(
        (data: {
          zones: { id: string; geometry: ZoneGeometry; tokenIds: string[]; feature: unknown }[];
          pages: {
            id: string;
            label: string;
            source: FacsimileSource | null;
          }[];
        }) => {
          if (late) return;
          const page = data.pages.find((p) => p.id === pageId);
          imageFor = key;
          if (!page) {
            image = { kind: 'none' };
            return;
          }
          if (!page.source) {
            image = { kind: 'no-image', pageId, label: page.label };
            return;
          }
          image = {
            kind: 'image',
            pageId,
            source: page.source,
            label: page.label,
            zones: data.zones.map((z) => ({
              id: z.id,
              geometry: z.geometry,
              tokenIds: z.tokenIds,
              kind: z.feature ? 'feature' : z.tokenIds.length > 1 ? 'line' : 'word',
            })),
          };
        },
      )
      .catch(() => {
        if (late) return;
        image = { kind: 'none' };
        imageFor = '';
      })
      .finally(() => {
        if (!late) imageLoading = false;
      });
    return () => {
      late = true;
    };
  });

  /** The witness's pages before and after the one shown (from Staging, the first). */
  const step = $derived.by(() => {
    const at = shownPage ? witnessPages.findIndex((p) => p.id === shownPage) : -1;
    return {
      previous: at > 0 ? witnessPages[at - 1]!.id : null,
      next: at + 1 < witnessPages.length ? witnessPages[at + 1]!.id : null,
    };
  });

  const litZoneIds = $derived(
    image.kind === 'image'
      ? image.zones.filter((z) => z.tokenIds.some((id) => lit.has(id))).map((z) => z.id)
      : [],
  );

  // The words of the variant one is at are brought into view, the image keeping its magnification.
  let viewer = $state.raw<FacsimileApi | null>(null);
  $effect(() => {
    if (viewer && litZoneIds.length) viewer.showWords(litZoneIds, { keepSize: true });
  });

  function shown(item: Item): string {
    if (item.kind === 'token') return form === 'read' ? (item.norm ?? item.form) : item.form;
    if (item.kind === 'object')
      return item.type === 'gap'
        ? gapSign({ untranscribed: isNotTranscribed(item.attrs) })
        : (item.text ?? '');
    return '';
  }

  let FacsimileViewer = $state<
    typeof import('$lib/components/facsimile/FacsimileViewer.svelte').default | null
  >(null);
  $effect(() => {
    if (mode === 'image' && !FacsimileViewer) {
      import('$lib/components/facsimile/FacsimileViewer.svelte').then((m) => {
        FacsimileViewer = m.default;
      });
    }
  });

  /** The word at `index` is the second or a later part of a divided word. */
  function continues(items: Item[], index: number): boolean {
    for (let j = index - 1; j >= 0; j--) {
      const before = items[j]!;
      if (before.kind === 'break') continue;
      return before.kind === 'token' && before.joinNext === true;
    }
    return false;
  }
</script>

<div class="witness-pane flex h-full flex-col font-sans text-sm">
  <div class="flex items-center gap-2 border-b border-line px-3 py-2">
    <Select
      value={selected ?? undefined}
      onchange={(event) => (selected = (event.currentTarget as HTMLSelectElement).value)}
      aria-label={s.witness.choose}
      class="w-44"
      options={sigla.map((x) => ({ value: x.siglum, label: `${x.siglum}  ${x.witnessName}` }))}
    />
    <Tabs {tabs} bind:value={mode} label={s.witness.title} />
    {#if mode === 'text' && keepsWrittenForm}
      <div
        class="ml-auto flex rounded-md border border-line bg-sunken p-0.5 text-xs"
        role="group"
        aria-label={s.witness.form}
      >
        {#each [{ value: 'read', label: s.witness.read }, { value: 'written', label: s.witness.written }] as option (option.value)}
          <button
            type="button"
            class={[
              'rounded px-1.5 py-0.5',
              form === option.value
                ? 'bg-surface text-ink shadow-sm'
                : 'text-ink-soft hover:text-ink',
            ]}
            aria-pressed={form === option.value}
            onclick={() => (form = option.value as 'read' | 'written')}>{option.label}</button
          >
        {/each}
      </div>
    {/if}
    {#if onsigla}
      <IconButton
        label={s.workspace.witnessList}
        size="sm"
        class={mode === 'text' && keepsWrittenForm ? '' : 'ml-auto'}
        onclick={onsigla}
      >
        <ListOrdered aria-hidden="true" />
      </IconButton>
    {/if}
  </div>

  {#if !transcriptionId}
    <p class="px-3 py-4 text-ink-muted">{s.witness.noTranscription}</p>
  {:else if mode === 'text'}
    <div
      bind:this={textEl}
      class="relative flex-1 overflow-y-auto px-3 py-2 font-serif text-reading leading-relaxed text-ink"
      dir="auto"
    >
      {#if loading && Object.keys(segments).length === 0}
        <Spinner />
      {/if}
      {#each rows as { key, segmentId, parts } (key)}
        {#if parts[0]?.apart}
          <!-- Other text of the witness stands here. -->
          <div class="flex gap-3">
            <span class="w-12 shrink-0"></span>
            <span class="font-sans text-xs text-ink-muted">…</span>
          </div>
        {/if}
        <div class="flex gap-3 py-1" data-segment={segmentId}>
          <span class="w-12 shrink-0 pt-1 font-sans text-xs text-ink-soft"
            >{labelOf[segmentId] ?? ''}</span
          >
          <div class="min-w-0 flex-1">
            {#if parts.length === 0}
              <span class="font-sans text-xs text-ink-muted">—</span>
            {:else}
              {#each parts as { run }, r (r)}
                {#if r > 0}<span class="font-sans text-xs text-ink-muted"> … </span>{/if}
                {#each run.items as item, i (item.id)}
                  {#if item.kind === 'token' && item.unassigned}
                    <!-- Beside the text, and no reading to adopt: shown where it stands, and lit on the image. -->
                    <span
                      class="px-0.5 text-ink-unassigned"
                      title={s.witness.unassigned}
                      role="presentation"
                      onmouseenter={() => onhover?.(item.id)}
                      onmouseleave={() => onhover?.(null)}>{shown(item)}</span
                    >{#if !item.joinNext}{' '}{/if}
                  {:else if item.kind === 'token'}
                    <button
                      type="button"
                      class={[
                        'rounded px-0.5 hover:bg-sunken',
                        // The parts of a divided word stand together.
                        item.joinNext && 'pr-0',
                        continues(run.items, i) && 'pl-0',
                        (lit.has(item.id) || litSegments.has(segmentId)) &&
                          'bg-accent-soft text-ink',
                      ]}
                      data-lit={lit.has(item.id) || litSegments.has(segmentId) ? '' : undefined}
                      title={s.witness.pick}
                      onclick={() => onpick?.(segmentId, item.id)}
                      onmouseenter={() => onhover?.(item.id)}
                      onmouseleave={() => onhover?.(null)}>{shown(item)}</button
                    >{#if !item.joinNext}{' '}{/if}
                  {:else if item.kind === 'object'}
                    <span
                      class={[
                        'text-ink-muted',
                        item.type === 'gap' && isNotTranscribed(item.attrs) && 'italic',
                      ]}>{shown(item)}</span
                    >{' '}
                  {/if}
                {/each}
              {/each}
            {/if}
          </div>
        </div>
      {/each}
    </div>
  {:else}
    <div class="relative flex-1">
      {#if imageLoading}
        <div class="absolute inset-0 grid place-items-center"><Spinner /></div>
      {:else if image.kind === 'unplaced'}
        <p class="px-3 py-4 text-ink-muted">{s.witness.unplaced}</p>
      {:else if image.kind === 'no-image'}
        <p class="px-3 py-4 text-ink-muted">{s.witness.noImageOf(image.label)}</p>
      {:else if image.kind === 'none'}
        <p class="px-3 py-4 text-ink-muted">{s.witness.noImage}</p>
      {:else if FacsimileViewer}
        <FacsimileViewer
          source={image.source}
          zones={image.zones}
          highlighted={litZoneIds}
          mode="pan"
          editable={false}
          framed
          class="h-full"
          onviewready={(ready) => (viewer = ready)}
        />
        <span
          class="absolute top-2 right-2 rounded bg-surface/80 px-1.5 py-0.5 text-xs text-ink-soft"
          >{image.label}</span
        >
      {:else}
        <div class="absolute inset-0 grid place-items-center"><Spinner /></div>
      {/if}
      {#if witnessPages.length > 1}
        <div class="absolute bottom-2 left-2 flex gap-1">
          <IconButton
            label={s.witness.previousPage}
            size="sm"
            class="bg-surface/90"
            disabled={step.previous === null}
            onclick={() => (browsed = step.previous)}
          >
            <ChevronLeft aria-hidden="true" />
          </IconButton>
          <IconButton
            label={s.witness.nextPage}
            size="sm"
            class="bg-surface/90"
            disabled={step.next === null}
            onclick={() => (browsed = step.next)}
          >
            <ChevronRight aria-hidden="true" />
          </IconButton>
        </div>
      {/if}
    </div>
  {/if}
</div>
