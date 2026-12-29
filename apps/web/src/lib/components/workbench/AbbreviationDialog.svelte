<script lang="ts">
  /**
   * What an abbreviation stands for: the letters written, which become the
   * word's diplomatic form, and the word they are read as, which becomes its
   * normalized form.
   */
  import { Button, Dialog } from '$lib/components/ui';
  import type { Abbreviation } from '$lib/editor/abbreviation';
  import { fieldWords } from '$lib/editor/correction';
  import { workbench } from '$lib/strings/workbench';
  import WordPair from './WordPair.svelte';

  interface Props {
    open: boolean;
    /** The word as it is, `noted` where it is marked as an abbreviation already. */
    initial: (Abbreviation & { noted: boolean }) | null;
    onsave: (given: Abbreviation) => void;
    onremove: () => void;
    oncancel: () => void;
  }

  let { open = $bindable(false), initial, onsave, onremove, oncancel }: Props = $props();

  const t = workbench.abbreviation;

  let written = $state('');
  let standsFor = $state('');

  $effect(() => {
    if (!open || !initial) return;
    written = initial.written;
    standsFor = initial.standsFor;
  });

  const given = $derived({ written: fieldWords(written), standsFor: fieldWords(standsFor) });
  /** What is written is one word of the text; what it stands for may be several. */
  const ready = $derived(
    given.standsFor !== '' && given.standsFor !== given.written && !given.written.includes(' '),
  );

  function save(event: Event) {
    event.preventDefault();
    if (!ready) return;
    onsave(given);
    open = false;
  }
</script>

<Dialog
  bind:open
  title={t.title}
  size="sm"
  onOpenChange={(next) => {
    if (!next) oncancel();
  }}
>
  <form id="wb-abbreviation" class="flex flex-col gap-4" onsubmit={save}>
    <WordPair
      labels={[t.written, t.standsFor]}
      bind:first={written}
      bind:second={standsFor}
      hint={t.signHint}
    />
  </form>
  {#snippet footer()}
    <Button
      variant="ghost"
      onclick={() => {
        oncancel();
        open = false;
      }}>{t.cancel}</Button
    >
    {#if initial?.noted}
      <Button
        variant="danger"
        onclick={() => {
          onremove();
          open = false;
        }}>{t.remove}</Button
      >
    {/if}
    <Button type="submit" form="wb-abbreviation" variant="primary" disabled={!ready}
      >{t.save}</Button
    >
  {/snippet}
</Dialog>
