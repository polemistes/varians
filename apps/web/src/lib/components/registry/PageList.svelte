<script lang="ts">
  /**
   * The pages of a witness as one gives them in a description: their labels
   * as ranges, and which of them lack an image. The pages themselves are on
   * the Pages screen and in the workbench.
   */
  import { labelRuns } from '$lib/components/pages/labels';
  import type { PageRow } from '$lib/registry/types';
  import { registry } from '$lib/strings/registry';

  interface Props {
    pages: PageRow[];
  }

  let { pages }: Props = $props();

  const s = registry.witness;
  /** How many ranges or single labels are named; the pages after them are counted. */
  const SHOWN = 20;

  function ranges(rows: PageRow[]): string {
    const runs = labelRuns(rows.map((p) => p.label));
    const more = runs.slice(SHOWN).reduce((n, run) => n + run.count, 0);
    return s.pageRanges(
      runs.slice(0, SHOWN).map((run) => run.text),
      more,
    );
  }

  const bare = $derived(pages.filter((p) => !p.hasImage));
</script>

<p class="max-w-reading font-serif text-base text-ink">
  {ranges(pages)}.
  <span class="font-sans text-sm text-ink-soft">
    {#if bare.length === 0}
      {s.allWithImages(pages.length)}
    {:else if bare.length === pages.length}
      {s.noneWithImages(pages.length)}
    {:else}
      {s.withoutImage} <span class="font-serif text-base">{ranges(bare)}</span>.
    {/if}
  </span>
</p>
