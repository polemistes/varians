<script lang="ts">
  /**
   * What a transcriber can say of how the selected words or letters stand in
   * the witness: each mark with what it is for and its key, and a tick by
   * those the selected words have. Choosing one that is ticked takes it away.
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
  }

  let { wb, tick }: Props = $props();

  const t = workbench.marks;

  /** The marks the selected words have, read again whenever the selection or the text moves. */
  const had = $derived.by(() => {
    void tick;
    void wb.stream;
    void wb.selection;
    return new Set(t.kinds.filter(({ kind }) => wb.api?.hasMark(kind)).map(({ kind }) => kind));
  });

  const itemClass =
    'flex w-full cursor-default items-start gap-2 rounded px-2 py-1.5 text-left text-ink outline-none select-none data-highlighted:bg-sunken';
</script>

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
            <span class="mt-0.5 w-4 shrink-0 text-accent">
              {#if checked}<Check class="size-4" aria-hidden="true" />{/if}
            </span>
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="flex items-baseline justify-between">
                {mark.label}
                {#if mark.key}<kbd class="font-sans text-xs text-ink-muted">{mark.key}</kbd>{/if}
              </span>
              <span class="text-xs text-ink-muted">{mark.hint}</span>
            </span>
          {/snippet}
        </DropdownMenu.CheckboxItem>
      {/each}
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
</DropdownMenu.Root>
