<script lang="ts">
  /**
   * The small field that puts a speaker into the edition, or changes one,
   * where the caret stands. It lists the persons the edition has, numbered,
   * and proposes one; a number or Enter puts the person in, and typing
   * narrows the list. It can stay open for the next place, and stands above
   * the line, so that the words that follow can be read and clicked.
   */
  import { tick, untrack } from 'svelte';
  import { Popover } from 'bits-ui';
  import { Button, Checkbox } from '$lib/components/ui';
  import { controlClasses } from '$lib/components/ui/Input.svelte';
  import { matchSpeakers, personByNumber, type SpeakerPlace } from '$lib/edition/speakers';
  import { editor } from '$lib/strings/editor';

  const t = editor.dialogs.speaker;

  export interface SpeakerRequest {
    place: SpeakerPlace;
    /** The persons of the edition, in the order they first speak. */
    persons: string[];
    /** Who is likely to speak here; null where nobody is proposed. */
    proposal: string | null;
    /** Who speaks here now, where a speaker is changed, and at how many places. */
    current: { name: string; places: number } | null;
    /** The word that gives way to the speaker. */
    instead: string | null;
  }

  interface Props {
    /** What is asked; null when the field is closed. Each request asks anew. */
    request: SpeakerRequest | null;
    /** The field stays for the next place once a speaker is put in. */
    keepOpen: boolean;
    /** The text, which the field stays within, and which a click in keeps it open. */
    root: HTMLElement | null;
    /** Where the place stands on screen. */
    placeRect: () => { top: number; bottom: number; left: number; right: number } | null;
    onput: (name: string, everywhere: boolean) => void;
    onremove: () => void;
    /** Undo and redo of the text, asked for in the field before anything is typed in it. */
    onundo: (redo: boolean) => void;
    onclose: () => void;
  }

  let {
    request,
    keepOpen = $bindable(),
    root,
    placeRect,
    onput,
    onremove,
    onundo,
    onclose,
  }: Props = $props();

  let value = $state('');
  /** Something has been typed: until then the field holds what is proposed and lists everyone. */
  let typed = $state(false);
  /** The row the arrow keys have gone to; null for the one the field takes by itself. */
  let row = $state<number | null>(null);
  let everywhere = $state(false);
  let input = $state<HTMLInputElement | null>(null);

  const open = $derived(request !== null);
  const matches = $derived(
    matchSpeakers(request?.persons ?? [], typed ? value : '', request?.current?.name ?? null),
  );
  const rows = $derived([
    ...matches.persons.map((name) => ({ name, fresh: false })),
    ...(matches.fresh === null ? [] : [{ name: matches.fresh, fresh: true }]),
  ]);
  const own = $derived(
    rows.findIndex((r) => r.name === (typed ? matches.first : value.trim()) && value !== ''),
  );
  const at = $derived(row ?? own);

  $effect(() => {
    const asked = request;
    if (!asked) return;
    untrack(() => {
      value = asked.current?.name ?? asked.proposal ?? '';
      typed = false;
      row = null;
      everywhere = false;
    });
    void tick().then(focusField);
  });

  /** The caret in the field, and what is proposed there selected; not so once something is typed, which the next letter would replace. */
  function focusField() {
    if (typed) return;
    input?.focus();
    input?.select();
  }

  /** The place on screen, kept within the part of the text that is in view. */
  const anchor = $derived.by(() => {
    void request;
    const area = root;
    return {
      ...(area ? { contextElement: area } : {}),
      getBoundingClientRect: () => {
        const view = area?.getBoundingClientRect() ?? new DOMRect();
        const rect = placeRect();
        if (!rect) return new DOMRect(view.left, view.top, 0, 0);
        const top = Math.min(Math.max(rect.top, view.top), view.bottom);
        const bottom = Math.min(Math.max(rect.bottom, view.top), view.bottom);
        return new DOMRect(rect.left, top, rect.right - rect.left, bottom - top);
      },
    };
  });

  function take(name: string | undefined | null) {
    if (name) onput(name, everywhere);
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.isComposing) return;
    const mod = event.ctrlKey || event.metaKey;
    if (mod && !event.altKey && !typed && (event.code === 'KeyZ' || event.code === 'KeyY')) {
      event.preventDefault();
      onundo(event.shiftKey || event.code === 'KeyY');
      return;
    }
    if (mod || event.altKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      take(rows[at]?.name ?? (typed ? matches.first : value.trim()));
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (rows.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      row = at < 0 ? (step > 0 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length;
      document.getElementById(`speaker-person-${row}`)?.scrollIntoView({ block: 'nearest' });
    } else if (/^[1-9]$/u.test(event.key)) {
      const person = personByNumber(matches.persons, typed ? value : '', Number(event.key));
      if (!person) return;
      event.preventDefault();
      take(person);
    }
  }

  /** While the field stays open a click in the text takes it there, and does not close it. */
  function onoutside(event: Event) {
    const { target } = event;
    if (keepOpen && target instanceof Node && root?.contains(target)) event.preventDefault();
  }
</script>

<Popover.Root
  {open}
  onOpenChange={(next) => {
    if (!next) onclose();
  }}
>
  <Popover.Portal>
    <Popover.Content
      customAnchor={anchor}
      side="top"
      align="start"
      sideOffset={6}
      trapFocus={false}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        focusField();
      }}
      onCloseAutoFocus={(event) => event.preventDefault()}
      onInteractOutside={onoutside}
      onFocusOutside={(event) => event.preventDefault()}
      role="dialog"
      aria-label={t.title}
      class="speaker-field z-50 flex w-md max-w-[calc(100vw-2rem)] flex-col gap-2 rounded-md border border-line bg-surface p-3 font-sans text-sm text-ink shadow-pop outline-none animate-fade-in"
    >
      <div class="flex items-center gap-4">
        <input
          bind:this={input}
          bind:value
          type="text"
          role="combobox"
          class={[controlClasses, 'h-9 min-w-0 flex-1 px-3 font-serif text-base!']}
          aria-label={t.title}
          aria-expanded="true"
          aria-controls="speaker-persons"
          aria-activedescendant={at >= 0 ? `speaker-person-${at}` : undefined}
          autocomplete="off"
          spellcheck="false"
          dir="auto"
          oninput={() => {
            typed = true;
            row = null;
          }}
          {onkeydown}
        />
        <Checkbox bind:checked={keepOpen} class="shrink-0">{t.keepOpen}</Checkbox>
      </div>
      {#if request?.instead}
        <p class="text-ink-soft">
          {t.instead} <span class="font-serif text-base">{request.instead}</span>
        </p>
      {/if}
      <ul
        id="speaker-persons"
        role="listbox"
        aria-label={t.persons}
        class="flex max-h-40 flex-wrap gap-x-1 gap-y-0.5 overflow-y-auto"
      >
        {#each rows as { name, fresh }, k (`${fresh}${name}`)}
          <!-- The keyboard reaches a person through the field, which names the one it is at. -->
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <li
            id="speaker-person-{k}"
            role="option"
            aria-selected={k === at}
            class={[
              'flex cursor-pointer items-baseline gap-1.5 rounded px-2 py-0.5 hover:bg-sunken',
              k === at && 'bg-accent-soft',
            ]}
            onpointerdown={(event) => event.preventDefault()}
            onclick={() => take(name)}
          >
            <span class="text-xs text-ink-muted">{fresh ? t.fresh : k < 9 ? k + 1 : ''}</span>
            <span class="font-serif text-base">{name}</span>
          </li>
        {/each}
      </ul>
      {#if request?.current}
        <div class="flex items-center justify-between gap-4 border-t border-line pt-2">
          <Checkbox bind:checked={everywhere}>{t.everywhere(request.current.places)}</Checkbox>
          <Button size="sm" variant="danger" onclick={onremove}>{t.remove}</Button>
        </div>
      {/if}
    </Popover.Content>
  </Popover.Portal>
</Popover.Root>
