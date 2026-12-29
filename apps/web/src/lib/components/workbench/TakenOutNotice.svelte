<script lang="ts">
  /**
   * At the foot of the text, while an act of unassigning has left whole
   * segments without words: how many, and Undo. It stays, on whatever page one
   * goes to, until the segments have words again or it is dismissed. The text
   * gives way to it at its foot, so that no line moves.
   */
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import X from '@lucide/svelte/icons/x';
  import { Button, IconButton } from '$lib/components/ui';
  import { workbench as t } from '$lib/strings/workbench';
  import type { Workbench } from './workbench.svelte';

  let { wb }: { wb: Workbench } = $props();
</script>

{#if wb.leftOut}
  <div
    class="flex items-center gap-3 border-t border-warning/40 bg-warning-soft px-4 py-2 font-sans text-sm text-ink animate-fade-in"
    role="alert"
  >
    <TriangleAlert class="size-4 shrink-0 text-warning" aria-hidden="true" />
    <p class="min-w-0 flex-1">{t.unassign.out(wb.leftOut.words, wb.leftOut.segments)}</p>
    <Button size="sm" variant="secondary" onclick={() => wb.undoTakenOut()}
      >{t.unassign.undo}</Button
    >
    <IconButton label={t.unassign.dismiss} size="sm" onclick={() => wb.dismissTakenOut()}>
      <X aria-hidden="true" />
    </IconButton>
  </div>
{/if}
