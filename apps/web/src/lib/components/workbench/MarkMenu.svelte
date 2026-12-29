<script lang="ts">
  /**
   * What a transcriber can say of how the selected words or letters stand in
   * the witness: each mark with what it is for and its key, and a tick by
   * those the selected words have. Choosing one that is ticked takes it away.
   * Where a diplomatic form is kept, a word may be an abbreviation, and a
   * window asks what it stands for.
   */
  import { DropdownMenu } from 'bits-ui';
  import Check from '@lucide/svelte/icons/check';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import { workbench } from '$lib/strings/workbench';
  import type { Workbench } from './workbench.svelte';

  interface Props {
    wb: Workbench;
    /** Bumped by the owner whenever the selection may have moved. */
    tick: number;
    /** Ask what the selected word stands for. */
    onabbreviation: () => void;
  }

  let { wb, tick, onabbreviation }: Props = $props();

  const t = workbench.marks;

  /** The marks the selected words have, read again whenever the selection or the text moves. */
  const had = $derived.by(() => {
    void tick;
    void wb.stream;
    void wb.selection;
    return new Set(t.kinds.filter(({ kind }) => wb.api?.hasMark(kind)).map(({ kind }) => kind));
  });

  /** One word is selected, which can be an abbreviation, and whether it is one. */
  const abbreviation = $derived.by(() => {
    void tick;
    void wb.stream;
    void wb.selection;
    const one = wb.selection.ids.length === 1;
    return { one, noted: one && (wb.api?.hasMark('abbr') ?? false) };
  });
  /** Its window opens once the list is gone, which would else take the focus from the window's first field. */
  let asks = false;

  const itemClass =
    'flex w-full cursor-default items-start gap-2 rounded px-2 py-1.5 text-left text-ink outline-none select-none data-highlighted:bg-sunken data-disabled:pointer-events-none data-disabled:opacity-50';
</script>

{#snippet row(checked: boolean, label: string, hint: string, key?: string)}
  <span class="mt-0.5 w-4 shrink-0 text-accent">
    {#if checked}<Check class="size-4" aria-hidden="true" />{/if}
  </span>
  <span class="flex min-w-0 flex-1 flex-col">
    <span class="flex items-baseline justify-between">
      {label}
      {#if key}<kbd class="font-sans text-xs text-ink-muted">{key}</kbd>{/if}
    </span>
    <span class="text-xs text-ink-muted">{hint}</span>
  </span>
{/snippet}

<DropdownMenu.Root>
  <DropdownMenu.Trigger class="wb-tool" title={t.title}>
    {t.label}
    <ChevronDown class="size-3 text-ink-muted" aria-hidden="true" />
  </DropdownMenu.Trigger>
  <DropdownMenu.Portal>
    <DropdownMenu.Content
      align="start"
      sideOffset={4}
      class="z-50 w-[21rem] rounded-md border border-line bg-surface p-1 font-sans text-sm shadow-pop outline-none animate-fade-in"
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        if (asks) {
          asks = false;
          setTimeout(onabbreviation);
          return;
        }
        wb.api?.focus();
      }}
    >
      {#each t.kinds as mark (mark.kind)}
        <DropdownMenu.CheckboxItem
          class={itemClass}
          closeOnSelect
          bind:checked={() => had.has(mark.kind), () => wb.api?.toggleMark(mark.kind)}
        >
          {#snippet children({ checked })}
            {@render row(checked, mark.label, mark.hint, mark.key)}
          {/snippet}
        </DropdownMenu.CheckboxItem>
      {/each}
      {#if wb.keepsWrittenForm}
        <DropdownMenu.Separator class="my-1 h-px bg-line" />
        <DropdownMenu.CheckboxItem
          class={itemClass}
          closeOnSelect
          disabled={!abbreviation.one}
          bind:checked={() => abbreviation.noted, () => (asks = true)}
        >
          {#snippet children({ checked })}
            {@render row(
              checked,
              t.abbreviation,
              abbreviation.one ? t.abbreviationHint : t.abbreviationOne,
              t.abbreviationKey,
            )}
          {/snippet}
        </DropdownMenu.CheckboxItem>
      {/if}
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
</DropdownMenu.Root>
