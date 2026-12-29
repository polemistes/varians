<script lang="ts">
  /**
   * The tab Variants of the edition editor's side pane: every variant of the
   * edition in the order of the text, with what each reads, searched and
   * filtered; those ticked are kept or marked minor together, and the line at
   * the foot says how many, with Undo. An entry goes to its variant in the
   * text and in the band, where one variant is worked on. The controls are
   * the same whatever the edition holds.
   */
  import Search from '@lucide/svelte/icons/search';
  import { Button, LongList, Select, controlClasses } from '$lib/components/ui';
  import type { SiteRef } from '$lib/edition/workspace';
  import {
    filterVariants,
    siglaText,
    type ShortReading,
    type VariantEntry,
  } from '$lib/edition/variant-list';
  import type { EditionGroup } from '$lib/reader/variant';
  import { editor } from '$lib/strings/editor';
  import { reader as r } from '$lib/strings/reader';
  import type { VariantsList } from './variants-list.svelte';

  interface Props {
    list: VariantsList;
    /** Every variant of the edition, in the order of the text. */
    entries: readonly VariantEntry[];
    /** The readings are on their way; they could not be had. */
    loading: boolean;
    failed: boolean;
    /** The sigla that may be chosen: of the witnesses, their further states and the variants they note. */
    sigla: string[];
    groups?: readonly EditionGroup[];
    /** The entry of the variant the editor is at. */
    active: string | null;
    canEdit: boolean;
    /** The language of the text, for the quoted words. */
    lang: string;
    /** Go to a variant, as stepping to it does; with what asked for it. */
    ongo: (ref: SiteRef, event: MouseEvent | KeyboardEvent) => void;
    onkeep: (ticked: VariantEntry[]) => void;
    onminor: (ticked: VariantEntry[]) => void;
  }

  let {
    list,
    entries,
    loading,
    failed,
    sigla,
    groups = [],
    active,
    canEdit,
    lang,
    ongo,
    onkeep,
    onminor,
  }: Props = $props();

  const uid = $props.id();
  const s = editor.variants;

  const listed = $derived(filterVariants(entries, list.filter));
  const ticked = $derived(listed.filter((entry) => list.ticked.has(entry.id)));
  const allMinor = $derived(ticked.length > 0 && ticked.every((entry) => entry.ref.site.minor));
  /** What is searched and chosen, as one thing: where it changes, another list is shown. */
  const subject = $derived(Object.values(list.filter).join('\u0000'));

  $effect(() => {
    if (!loading) list.keepTicksOf(listed);
  });

  let all = $state<HTMLInputElement | null>(null);
  let grid = $state<{ focusRow(): Promise<void> } | null>(null);

  /** After an undo its button is gone: the focus goes to the list, or where it has no entry to the box above it. */
  async function undo() {
    await list.undo();
    if (listed.length) await grid?.focusRow();
    else all?.focus();
  }

  function saidBefore(reading: ShortReading): string {
    return reading.lead ? r.variant[reading.lead] : '';
  }

  /** An entry's variant by name, for its box: its label and the edition's reading. */
  function nameOf({ label, readings }: VariantEntry): string {
    const [first] = readings;
    return [label, first && saidBefore(first), first?.words].filter(Boolean).join(' ');
  }

  // The sizes of an entry, for how high one not yet drawn will be: close is enough, since it is measured when drawn.
  const LINE = 20;
  const LETTER = 6.4;
  const BESIDE_THE_WORDS = 104;

  function estimate({ readings }: VariantEntry, width: number): number {
    const letters = Math.max(12, (width - BESIDE_THE_WORDS) / LETTER);
    const lines = readings.reduce((n, reading) => {
      const { words, lead, sigla: has, besides } = reading;
      const length =
        (lead ? 8 : 0) +
        words.length +
        has.reduce((sum, siglum) => sum + siglum.length + 1, 1) +
        (besides ? besides.length + 1 : 0);
      return n + Math.ceil(length / letters);
    }, 0);
    return 9 + lines * LINE;
  }

  /** The three choices stand in one row of a narrow pane. */
  const choice =
    'min-w-0 [&_select]:h-7! [&_select]:pr-6! [&_select]:pl-2! [&_select]:text-xs! [&_svg]:right-1.5! [&_svg]:size-3.5!';
</script>

<div class="flex h-full flex-col font-sans text-sm" role="region" aria-label={s.title}>
  <div class="flex flex-col gap-1.5 border-b border-line px-3 py-2">
    <div class="relative">
      <label for="variants-search-{uid}" class="sr-only">{s.search}</label>
      <Search
        class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-muted"
        aria-hidden="true"
      />
      <input
        id="variants-search-{uid}"
        type="search"
        autocomplete="off"
        spellcheck="false"
        placeholder={s.search}
        class={[controlClasses, 'h-7 pr-2 pl-8']}
        bind:value={list.filter.search}
      />
    </div>
    <div class="grid grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-1.5">
      <Select
        aria-label={s.show}
        title={s.show}
        class={choice}
        bind:value={list.filter.show}
        options={[
          { value: 'toReview', label: s.toReview },
          { value: 'all', label: s.all },
          { value: 'minor', label: s.minor },
        ]}
      />
      <Select
        aria-label={s.kind}
        title={s.kind}
        class={choice}
        bind:value={list.filter.kind}
        options={[
          { value: '', label: s.everyKind },
          { value: 'textual', label: editor.textual },
          { value: 'interpretative', label: editor.interpretative },
        ]}
      />
      <Select
        aria-label={s.witness}
        title={s.witness}
        class={choice}
        bind:value={list.filter.witness}
        options={[
          { value: '', label: s.anyWitness },
          ...sigla.map((siglum) => ({ value: siglum, label: siglum })),
        ]}
      />
    </div>
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
      <label
        class="flex cursor-pointer items-center gap-2 text-xs text-ink"
        title={s.tickAll(listed.length)}
      >
        <input
          bind:this={all}
          type="checkbox"
          class="size-4 shrink-0 rounded border-line"
          aria-label={s.tickAll(listed.length)}
          checked={ticked.length > 0 && ticked.length === listed.length}
          indeterminate={ticked.length > 0 && ticked.length < listed.length}
          onchange={(event) => list.tickAll(listed, event.currentTarget.checked)}
        />
        <span class="tabular-nums"
          >{loading ? editor.workspace.counting : s.listed(listed.length)}</span
        >
      </label>
      <span class="text-xs text-ink-soft tabular-nums"
        >{ticked.length ? s.ticked(ticked.length) : ''}</span
      >
      {#if canEdit}
        <span class="ml-auto flex items-center gap-1">
          <Button size="sm" class="h-7! px-2! text-xs!" onclick={() => onkeep(ticked)}
            >{editor.keep}</Button
          >
          <Button
            size="sm"
            class={['h-7! px-2! text-xs!', allMinor && 'bg-sunken!']}
            title={editor.minorTitle}
            aria-pressed={allMinor}
            onclick={() => onminor(ticked)}>{editor.minor}</Button
          >
        </span>
      {/if}
    </div>
  </div>

  {#if failed}<p class="px-3 py-3 text-ink-soft" role="alert">{s.failed}</p>{/if}
  <LongList
    bind:this={grid}
    items={listed}
    keyOf={(entry) => entry.id}
    {estimate}
    cells={2}
    label={s.title}
    {active}
    place={list.place}
    {subject}
    onempty={() => all?.focus()}
    class="min-h-0 flex-1"
  >
    {#snippet row(entry, tab)}
      {@const { site } = entry.ref}
      <!-- As in the band: a rule at the side of what is left to review, a broken one and a shade for what is minor. -->
      <div
        class={[
          'entry flex items-start gap-1 border-b border-l-2 border-b-line pr-3',
          entry.id === active
            ? 'border-l-accent bg-accent-soft'
            : site.minor
              ? 'border-l-line-strong bg-sunken [border-left-style:dashed]'
              : entry.toReview
                ? 'border-l-warning'
                : 'border-l-transparent',
        ]}
      >
        <!-- The box answers a click anywhere before the words. -->
        <div role="gridcell" class="flex shrink-0 self-stretch">
          <label class="cursor-pointer py-1.5 pr-1 pl-2.5">
            <input
              type="checkbox"
              data-cell="0"
              tabindex={tab(0)}
              class="block size-4 rounded border-line"
              aria-label={nameOf(entry)}
              checked={list.ticked.has(entry.id)}
              onchange={(event) => list.tick(entry.id, event.currentTarget.checked)}
              onkeydown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                ongo(entry.ref, event);
              }}
            />
          </label>
        </div>
        <div role="gridcell" class="min-w-0 flex-1">
          <button
            type="button"
            data-cell="1"
            tabindex={tab(1)}
            class="flex w-full gap-2 rounded py-1 text-left text-[0.8125rem] leading-5"
            onclick={(event) => ongo(entry.ref, event)}
          >
            <span class="w-10 shrink-0 text-xs leading-5 text-ink-soft tabular-nums"
              >{entry.label}</span
            >
            <span class="min-w-0 flex-1">
              {#each entry.readings as reading, k (k)}
                <span class={['reading block', k === 0 && 'edition']}>
                  {#if k === 0}<span class="sr-only">{r.variant.edition}: </span>{/if}
                  {#if reading.lead}<span class={k > 0 ? 'text-ink-soft' : undefined}
                      >{saidBefore(reading)}</span
                    >{' '}{/if}{#if reading.words}<span class="words" {lang} dir="auto"
                      >{reading.words}</span
                    >{' '}{/if}<span class="who">{siglaText(reading, groups)}</span
                  >{#if reading.besides}{' '}<span class="who text-ink-soft">{reading.besides}</span
                    >{/if}
                </span>
              {/each}
            </span>
            {#if site.minor || entry.reviewed}
              <span class="shrink-0 text-[0.7rem] leading-5 text-ink-muted"
                >{site.minor ? s.minor : s.reviewed}</span
              >
            {/if}
          </button>
        </div>
      </div>
    {/snippet}
  </LongList>

  <!-- What was last done together, with Undo: the list gives way to it at its foot, so that no entry moves. -->
  <div
    class={[
      'flex flex-wrap items-center gap-x-2 px-3 text-xs text-ink',
      list.message && 'border-t border-line py-1.5',
    ]}
  >
    <span role="status">{list.message?.text ?? ''}</span>
    {#if list.message?.act}
      <button
        type="button"
        class="rounded text-accent underline-offset-2 hover:underline"
        onclick={() => void undo()}>{s.undo}</button
      >
    {/if}
  </div>
</div>

<style>
  .reading {
    overflow-wrap: anywhere;
  }

  .words {
    font-family: var(--font-serif);
    font-size: 1.14em;
    color: var(--color-ink);
  }

  /* The edition's reading is set apart by its weight alone. */
  .edition,
  .edition .words {
    font-weight: 700;
  }

  .edition .who {
    font-weight: 400;
  }
</style>
