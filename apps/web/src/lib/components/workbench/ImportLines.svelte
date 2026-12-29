<script lang="ts">
  /**
   * The lines of a text as the import will number them, where a verse may run
   * over several of them: the label of each verse stands beside its first
   * line. A click in the column of numbers says that a line goes on with the
   * one above it, or takes that back.
   */
  import type { NumberedLine } from '@varians/core';
  import { workbench } from '$lib/strings/workbench';

  interface Props {
    lines: NumberedLine[];
    /** The line, by its place in the text, goes on with the one above, or no longer. */
    ontoggle: (line: number, continues: boolean) => void;
  }

  let { lines, ontoggle }: Props = $props();

  const t = workbench.importer.text;
</script>

<ol
  class="max-h-72 overflow-y-auto rounded-md border border-line bg-surface py-1"
  aria-label={t.asNumbered}
>
  {#each lines as line, i (line.line)}
    <li
      class={['flex items-stretch', !line.continues && i > 0 && 'border-t border-line/60']}
      data-continues={line.continues}
    >
      <button
        type="button"
        class="w-16 shrink-0 px-2 text-right text-xs text-ink-muted tabular-nums enabled:hover:bg-sunken enabled:hover:text-ink"
        aria-label={t.goesOnLabel(i + 1)}
        aria-pressed={line.continues}
        title={i === 0 ? undefined : line.continues ? t.takeBack : t.goesOn}
        disabled={i === 0}
        onclick={() => ontoggle(line.line, !line.continues)}>{line.label ?? ''}</button
      >
      <span class="min-w-0 py-0.5 pr-2 pl-3 font-serif text-base" dir="auto">{line.text}</span>
    </li>
  {/each}
</ol>
