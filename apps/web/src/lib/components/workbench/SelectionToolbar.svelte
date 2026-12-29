<script lang="ts">
  /**
   * The commands for the selected words, in one row over them. What opens a
   * list or a window stands first, where the hand is after a double-click:
   * mark them, correct them, note a variant of theirs, set their segment.
   * What acts at once stands after it: unassign them, map them, where a
   * diplomatic form is kept confirm their normalized forms, and last, since
   * it takes the words away, move them to a page. The row is the same
   * whatever the words carry. Breaks and objects are made at the caret, from
   * the Insert menu, not here.
   */
  import { DropdownMenu } from 'bits-ui';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import SelectionRow from '$lib/components/editor/SelectionRow.svelte';
  import { MenuContent, MenuItem } from '$lib/components/ui';
  import { UNPLACED } from '$lib/workbench/pages';
  import { uncheckedIn } from '$lib/workbench/normalization';
  import { workbench as t } from '$lib/strings/workbench';
  import MarkMenu from './MarkMenu.svelte';
  import type { Workbench } from './workbench.svelte';

  interface Props {
    wb: Workbench;
    /** The element the row is placed in (position: relative). */
    container: HTMLElement | undefined;
    /** Bumped by the owner whenever the selection or the scroll may have moved. */
    tick: number;
    /** Kept away while a window about the words is open. */
    hidden?: boolean;
    onmap: () => void;
    /** Note a variant for the selected words, or change the one they carry. */
    onvariant: () => void;
    /** Say what was first written for the selected words, what it was corrected to, and by whom. */
    oncorrection: () => void;
    /** Ask what the selected word, an abbreviation, stands for. */
    onabbreviation: () => void;
    /** Set the segment that begins at the first selected word. */
    onsegment: () => void;
    /** Unassign the selected words, or, where they are all unassigned, assign them again. */
    onunassign: () => void;
  }

  let {
    wb,
    container,
    tick,
    hidden = false,
    onmap,
    onvariant,
    oncorrection,
    onabbreviation,
    onsegment,
    onunassign,
  }: Props = $props();

  /** The places the words can go, besides the proposed page: Staging and every other page. */
  const targets = $derived([
    ...(wb.view !== UNPLACED
      ? [{ id: null as string | null, label: t.pages.unplaced, text: wb.unplacedWords > 0 }]
      : []),
    ...wb.pages
      .filter((p) => p.id !== wb.view)
      .map((p) => ({ id: p.id as string | null, label: p.label, text: wb.textOnPages.has(p.id) })),
  ]);

  $effect(() => {
    void tick;
    wb.hasRange = wb.api?.hasRange() ?? false;
  });

  const unchecked = $derived(
    wb.keepsWrittenForm ? uncheckedIn(wb.stream, wb.selection.ids).length : 0,
  );

  /** The selected words are all unassigned: the button stands pressed, and gives them back. */
  const unassigned = $derived.by(() => {
    void tick;
    void wb.selection;
    return wb.selectionUnassigned();
  });

  function keepFocus(event: Event) {
    event.preventDefault();
  }
</script>

<SelectionRow
  api={wb.api}
  {container}
  moved={tick}
  {hidden}
  label={t.toolbar.label}
  class="gap-0.5 px-1 py-0.5 text-[0.8rem]"
>
  <MarkMenu {wb} {tick} {onabbreviation} />
  <button
    type="button"
    class="wb-tool"
    title={t.toolbar.correctionTitle}
    onpointerdown={keepFocus}
    onclick={oncorrection}>{t.toolbar.correction}</button
  >
  <button
    type="button"
    class="wb-tool"
    title={t.toolbar.variantTitle}
    onpointerdown={keepFocus}
    onclick={onvariant}>{t.toolbar.variant}</button
  >
  <span class="wb-rule" aria-hidden="true"></span>
  <button
    type="button"
    class="wb-tool"
    title={t.toolbar.segmentTitle}
    onpointerdown={keepFocus}
    onclick={onsegment}>{t.toolbar.segment}</button
  >
  <button
    type="button"
    class="wb-tool"
    aria-pressed={unassigned}
    title={unassigned ? t.toolbar.assignTitle : t.toolbar.unassignTitle}
    onpointerdown={keepFocus}
    onclick={onunassign}>{t.toolbar.unassign}</button
  >
  <span class="wb-rule" aria-hidden="true"></span>
  <button
    type="button"
    class="wb-tool"
    title={wb.onPage ? t.toolbar.mapTitle : t.move.notMappable}
    disabled={!wb.onPage}
    onpointerdown={keepFocus}
    onclick={onmap}>{t.toolbar.map}</button
  >
  {#if wb.keepsWrittenForm}
    <button
      type="button"
      class="wb-tool"
      title={unchecked > 0 ? t.toolbar.confirmTitle : t.toolbar.nothingToConfirm}
      disabled={unchecked === 0}
      onpointerdown={keepFocus}
      onclick={() => wb.confirm(wb.selection.ids)}>{t.toolbar.confirm}</button
    >
  {/if}
  {#if wb.pages.length > 0}
    <span class="wb-rule" aria-hidden="true"></span>
    <div class="flex items-center">
      {#if wb.proposedPage}
        {@const proposed = wb.proposedPage}
        <button
          type="button"
          class="wb-tool"
          title={t.move.toTitle}
          onpointerdown={keepFocus}
          onclick={() => wb.moveSelection(proposed)}
        >
          {t.move.to(wb.viewLabel(proposed))}
        </button>
      {/if}
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          class={['wb-tool', wb.proposedPage && 'wb-tool-more']}
          title={t.move.otherTitle}
          aria-label={t.move.other}
        >
          {#if !wb.proposedPage}{t.move.other}{/if}
          <ChevronDown class="size-3 text-ink-muted" aria-hidden="true" />
        </DropdownMenu.Trigger>
        <MenuContent
          align="start"
          sideOffset={4}
          class="max-h-[60vh] min-w-44 overflow-y-auto"
          onclosed={() => wb.api?.focus()}
        >
          {#each targets as target (target.id ?? UNPLACED)}
            <MenuItem class="py-1" onSelect={() => wb.moveSelection(target.id)}>
              <span class="flex-1">{target.label}</span>
              {#if target.text}<span
                  class="text-xs text-ink-muted"
                  title={t.pages.hasText}
                  aria-label={t.pages.hasText}>●</span
                >{/if}
            </MenuItem>
          {/each}
        </MenuContent>
      </DropdownMenu.Root>
    </div>
  {/if}
</SelectionRow>

<style>
  /* The buttons of the row, those of the menus among them. */
  :global([data-selection-row] .wb-tool) {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    border-radius: 0.3rem;
    padding: 0.2rem 0.45rem;
    line-height: 1.3;
    white-space: nowrap;
    color: var(--color-ink);
  }

  :global([data-selection-row] .wb-tool-more) {
    padding-inline: 0.2rem;
  }

  :global([data-selection-row] .wb-tool:is(:hover, [data-state='open']):not(:disabled)) {
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
  }

  :global([data-selection-row] .wb-tool:disabled) {
    opacity: 0.45;
  }

  :global([data-selection-row] .wb-tool[aria-pressed='true']) {
    background: var(--color-accent-soft);
    color: var(--color-accent);
  }

  .wb-rule {
    width: 1px;
    height: 1rem;
    margin-inline: 0.15rem;
    background: var(--color-line);
  }

  /* One row also where the pane is narrow, as in a window of 1024 points. */
  @container (max-width: 40rem) {
    :global([data-selection-row]) {
      gap: 0;
      font-size: 0.76rem;
    }

    :global([data-selection-row] .wb-tool) {
      padding-inline: 0.3rem;
    }

    .wb-rule {
      margin-inline: 0.05rem;
    }
  }
</style>
