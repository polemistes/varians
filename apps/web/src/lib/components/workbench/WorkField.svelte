<script lang="ts">
  /**
   * The work text is assigned to, where segments are named, lines numbered
   * and text imported. A transcript has no works of its own: the select
   * offers first the works its text is already assigned to, in the order
   * they first occur, with those chosen during this visit, then every other
   * work of the registry by title. A work whose scheme the workbench does
   * not know yet is learnt from the server when it is chosen, and is then
   * proposed for the rest of the visit; the choice is stored nowhere: once
   * text is assigned to the work, the text brings it back.
   */
  import { Field, Select, toasts } from '$lib/components/ui';
  import { workbench as t } from '$lib/strings/workbench';
  import type { Workbench } from './workbench.svelte';

  interface Props {
    wb: Workbench;
    /** The id of the work chosen; empty for none. */
    value: string;
    /** The words of the first option, which means no work; empty where a work must be chosen. */
    none?: string;
    /** True while a work just chosen is being learnt from the server. */
    loading?: boolean;
  }

  let { wb, value = $bindable(''), none = '', loading = $bindable(false) }: Props = $props();

  const s = t.workField;

  const options = $derived.by(() => {
    const authors = new Map(wb.registry.map((w) => [w.id, w.author] as const));
    const own = new Set(wb.works.map((w) => w.id));
    return [
      { value: '', label: none },
      ...wb.works.map((w) => ({ value: w.id, label: s.option(w.title, authors.get(w.id)) })),
      ...wb.registry
        .filter((w) => !own.has(w.id))
        .map((w) => ({ value: w.id, label: s.option(w.title, w.author) })),
    ];
  });

  /** A work the workbench does not know is learnt at once, so that its scheme is there. */
  async function onchange(event: Event & { currentTarget: HTMLSelectElement }) {
    const id = event.currentTarget.value;
    if (!id || wb.works.some((w) => w.id === id)) return;
    loading = true;
    const work = await wb.chooseWork(id);
    loading = false;
    if (!work) {
      toasts.error(s.failed);
      if (value === id) value = '';
    }
  }
</script>

<Field label={s.label}>
  {#snippet children(control)}
    <Select {...control} bind:value {options} {onchange} />
  {/snippet}
</Field>
