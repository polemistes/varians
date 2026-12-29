<script lang="ts">
  /**
   * What a transcriber can say of how the selected words or letters stand in
   * the witness: each mark with what it is for and its key, and a tick by
   * those the selected words have. Choosing one that is ticked takes it away.
   * Where a diplomatic form is kept, a word may be an abbreviation, and a
   * window asks what it stands for.
   */
  import { DropdownMenu } from 'bits-ui';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import { MenuCheckItem, MenuContent, MenuSeparator } from '$lib/components/ui';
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
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger class="wb-tool" title={t.title}>
    {t.label}
    <ChevronDown class="size-3 text-ink-muted" aria-hidden="true" />
  </DropdownMenu.Trigger>
  <MenuContent align="start" sideOffset={4} class="w-[21rem]" onclosed={() => wb.api?.focus()}>
    {#each t.kinds as mark (mark.kind)}
      <MenuCheckItem
        label={mark.label}
        hint={mark.hint}
        key={mark.key}
        checked={had.has(mark.kind)}
        onSelect={() => wb.api?.toggleMark(mark.kind)}
      />
    {/each}
    {#if wb.keepsWrittenForm}
      <MenuSeparator />
      <MenuCheckItem
        label={t.abbreviation}
        hint={abbreviation.one ? t.abbreviationHint : t.abbreviationOne}
        key={t.abbreviationKey}
        checked={abbreviation.noted}
        disabled={!abbreviation.one}
        onSelect={onabbreviation}
      />
    {/if}
  </MenuContent>
</DropdownMenu.Root>
