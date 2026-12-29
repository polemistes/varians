<script lang="ts">
  /**
   * A correction as whole words: what was first written, what it was
   * corrected to, where that stands, the hand that did it and the layer of
   * correction it belongs to. Either field may be empty: the words were then
   * added, or deleted. The place is of whole words added; while there are none,
   * the window says that a place chosen is not kept.
   */
  import type { WitnessHand } from '@varians/db';
  import { Button, Dialog, Field, Input, Select } from '$lib/components/ui';
  import { fieldWords, type CorrectedWords, type CorrectionWords } from '$lib/editor/correction';
  import { placeOptions } from '$lib/editor/places';
  import { handOptions, handValue } from '$lib/workbench/hands';
  import { workbench as t } from '$lib/strings/workbench';
  import WordPair from './WordPair.svelte';

  interface Props {
    open: boolean;
    hands: WitnessHand[];
    /** What the selected words carry. */
    initial: CorrectedWords | null;
    /** The hand chosen last, with which a new correction begins. */
    lastHand: string;
    onsave: (given: CorrectionWords) => void;
    oncancel: () => void;
  }

  let { open = $bindable(false), hands, initial, lastHand, onsave, oncancel }: Props = $props();

  let first = $state('');
  let second = $state('');
  let place = $state('');
  let hand = $state('');
  let stage = $state('');

  $effect(() => {
    if (!open || !initial) return;
    first = initial.first;
    second = initial.second;
    place = initial.place ?? '';
    // The words carry a correction already, of the whole or of letters: its hand, also where it names none.
    const carried = initial.plain.length === 0 || initial.letters;
    hand = initial.hand ?? (carried ? '' : lastHand);
    stage = initial.seq !== undefined ? String(initial.seq) : '';
  });

  const options = $derived(handOptions(hands, t.hands, initial?.hand));
  const places = $derived(placeOptions(t.correction.placeNotStated, initial?.place));
  const words = $derived({ first: fieldWords(first), second: fieldWords(second) });
  /** Marks on single letters can be given a hand while the words stay as they are. */
  const lettersOnly = $derived(
    !!initial?.letters && words.first === initial.first && words.second === initial.second,
  );
  const ready = $derived(words.first !== words.second || lettersOnly);
  /** A place chosen that saving would not keep: of words only deleted, or of single letters, which keep the one they have. */
  const placeLost = $derived(
    lettersOnly ? place !== (initial?.place ?? '') : words.second === '' && place !== '',
  );

  function save(event: Event) {
    event.preventDefault();
    if (!ready) return;
    const given: CorrectionWords = { ...words };
    if (place) given.place = place;
    const chosen = handValue(hand, hands);
    if (chosen) given.hand = chosen;
    const n = Number.parseInt(stage, 10);
    if (Number.isInteger(n) && n >= 1) given.seq = n;
    onsave(given);
    open = false;
  }
</script>

<Dialog
  bind:open
  title={t.correction.title}
  size="sm"
  onOpenChange={(next) => {
    if (!next) oncancel();
  }}
>
  <form id="wb-correction" class="flex flex-col gap-4" onsubmit={save}>
    <WordPair
      labels={[t.correction.first, t.correction.second]}
      bind:first
      bind:second
      hint={t.correction.emptyHint}
    />
    <Field label={t.correction.place} hint={t.correction.placeNotKept} hintHidden={!placeLost}>
      {#snippet children(control)}
        <Select {...control} bind:value={place} options={places} />
      {/snippet}
    </Field>
    <Field label={t.correction.hand}>
      {#snippet children(control)}
        <Select {...control} bind:value={hand} {options} />
      {/snippet}
    </Field>
    <Field label={t.correction.stage} hint={t.correction.stageHint}>
      {#snippet children(control)}
        <Input {...control} type="number" min="1" max="9" bind:value={stage} class="w-24" />
      {/snippet}
    </Field>
  </form>
  {#snippet footer()}
    <Button
      variant="ghost"
      onclick={() => {
        oncancel();
        open = false;
      }}>{t.correction.cancel}</Button
    >
    <Button type="submit" form="wb-correction" variant="primary" disabled={!ready}
      >{t.correction.save}</Button
    >
  {/snippet}
</Dialog>
