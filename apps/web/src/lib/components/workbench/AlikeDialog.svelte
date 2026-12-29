<script lang="ts">
  /**
   * The words written as one that was just unassigned, or assigned again: each
   * place in the transcript, on whatever page, in its line, with a tick. A
   * name may also be a word of the text, so the editor looks before all are
   * done as one change.
   */
  import { untrack } from 'svelte';
  import { Button, Dialog } from '$lib/components/ui';
  import type { WordPlace } from '$lib/workbench/unassigned';
  import { workbench as t } from '$lib/strings/workbench';
  import type { AlikeWords, Workbench } from './workbench.svelte';

  interface Props {
    wb: Workbench;
    /** The word the others are written as, and what was done to it. */
    alike: AlikeWords | null;
    open: boolean;
  }

  let { wb, alike, open = $bindable(false) }: Props = $props();

  /** The list stays as it was when the window opened. */
  let places = $state.raw<WordPlace[]>([]);
  let chosen = $state<Record<string, boolean>>({});

  $effect(() => {
    if (!open || !alike) return;
    const asked = alike;
    untrack(() => {
      places = wb.placesAlike(asked);
      setAll(true);
    });
  });

  const unassign = $derived(alike?.unassign ?? true);
  const selected = $derived(places.filter((place) => chosen[place.tokenIds[0]!]));

  function setAll(value: boolean) {
    chosen = Object.fromEntries(places.map((place) => [place.tokenIds[0]!, value]));
  }

  function run() {
    if (selected.length === 0) return;
    wb.setUnassigned(
      selected.flatMap((place) => place.tokenIds),
      unassign,
    );
    close();
  }

  function close() {
    open = false;
    queueMicrotask(() => wb.api?.focus());
  }

  const where = (place: WordPlace) =>
    (place.segmentId && wb.segmentLabels[place.segmentId]) || t.unassign.line(place.line);
</script>

<Dialog
  bind:open
  title={t.unassign.title}
  description={alike ? t.unassign.description(alike.form, unassign) : undefined}
  size="lg"
>
  <div class="flex flex-col gap-2">
    <div class="flex justify-end gap-2 text-sm">
      <button type="button" class="text-accent hover:underline" onclick={() => setAll(true)}
        >{t.unassign.all}</button
      >
      <button type="button" class="text-accent hover:underline" onclick={() => setAll(false)}
        >{t.unassign.none}</button
      >
    </div>
    <div class="max-h-[50vh] overflow-y-auto rounded-md border border-line">
      <table class="w-full border-collapse text-sm">
        <thead class="sticky top-0 bg-sunken text-left text-xs text-ink-soft">
          <tr>
            <th class="w-8 px-2 py-1.5"
              ><span class="sr-only">{t.unassign.run(0, unassign)}</span></th
            >
            {#if wb.pages.length > 0}<th class="px-2 py-1.5 font-medium">{t.unassign.page}</th>{/if}
            <th class="px-2 py-1.5 font-medium">{t.unassign.segment}</th>
            <th class="w-full px-2 py-1.5 font-medium">{t.unassign.words}</th>
          </tr>
        </thead>
        <tbody>
          {#each places as place (place.tokenIds[0])}
            {@const id = `alike-${place.tokenIds[0]}`}
            <tr class="border-t border-line">
              <td class="px-2 py-1">
                <input
                  type="checkbox"
                  class="size-4"
                  {id}
                  bind:checked={chosen[place.tokenIds[0]!]}
                />
              </td>
              {#if wb.pages.length > 0}<td class="px-2 py-1 whitespace-nowrap text-ink-soft"
                  >{wb.viewLabel(place.view)}</td
                >{/if}
              <td class="px-2 py-1 whitespace-nowrap text-ink-soft">{where(place)}</td>
              <td class="px-2 py-1">
                <label for={id} class="block font-serif text-base" dir="auto"
                  >{place.before}
                  <mark class="rounded bg-accent-soft px-0.5 text-ink">{place.word}</mark>
                  {place.after}</label
                >
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>
  {#snippet footer()}
    <Button variant="ghost" onclick={close}>{t.unassign.cancel}</Button>
    <Button variant="primary" disabled={selected.length === 0} onclick={run}
      >{t.unassign.run(selected.length, unassign)}</Button
    >
  {/snippet}
</Dialog>
