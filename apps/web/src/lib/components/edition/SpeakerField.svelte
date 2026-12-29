<script lang="ts">
  /**
   * The small field that puts a speaker into the edition, or changes one,
   * where the caret stands. It lists the persons the edition has, numbered,
   * and proposes one; a number or Enter puts the person in, and typing
   * narrows the list. It can stay open for the next place, and stands above
   * the line, so that the words that follow can be read and clicked. It goes
   * with its word when the text is scrolled, and out of sight with it.
   */
  import { tick, untrack } from 'svelte';
  import { Popover } from 'bits-ui';
  import { Button, Checkbox } from '$lib/components/ui';
  import { controlClasses } from '$lib/components/ui/Input.svelte';
  import { matchSpeakers, personByNumber, type SpeakerPlace } from '$lib/edition/speakers';
  import { undoKey } from '$lib/editor/undo-key';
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
    /** The text, which a click in keeps the field open. */
    root: HTMLElement | null;
    /** Where the place stands on screen; null where it is too far away to be drawn. */
    placeRect: () => { top: number; bottom: number; left: number; right: number } | null;
    /** The place is in view: out of sight, the field is not seen either. */
    seen: boolean;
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
    seen,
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
    void tick().then(focus);
  });

  /** The caret in the field, and what is proposed there selected; not so once something is typed, which the next letter would replace. */
  export function focus() {
    input?.focus();
    if (!typed) input?.select();
  }

  /** A key pressed in the text while the field is open: it is the field's, which has the keyboard from then on. */
  export function takeKey(event: KeyboardEvent) {
    event.stopPropagation();
    if (!input) event.preventDefault();
    // A letter goes to what has the focus when the key has been dealt with, the other keys are dealt with here.
    focus();
    onkeydown(event);
  }

  /** Text that was put in where the words of the edition are, without a key. */
  export function takeText(text: string) {
    focus();
    value = typed ? value + text : text;
    typed = true;
    row = null;
  }

  /** What the text is scrolled in. */
  const scroller = () => root?.querySelector<HTMLElement>('.cm-scroller') ?? null;

  /** The place on screen: it moves when what holds the words is scrolled. */
  const anchor = $derived.by(() => {
    void request;
    const words = root?.querySelector('.cm-content');
    return {
      ...(words ? { contextElement: words } : {}),
      getBoundingClientRect: () => {
        const rect = placeRect();
        if (rect)
          return new DOMRect(rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top);
        const { left, top } = root?.getBoundingClientRect() ?? new DOMRect();
        return new DOMRect(left, top, 0, 0);
      },
    };
  });

  /** The wheel over the field scrolls the text it stands in, unless the list of persons has more to show that way. */
  function onwheel(event: WheelEvent) {
    const pane = scroller();
    if (!pane || event.ctrlKey) return;
    const list = event.target instanceof Element ? event.target.closest('[role=listbox]') : null;
    if (list) {
      const left = list.scrollHeight - list.clientHeight - list.scrollTop;
      if (event.deltaY < 0 ? list.scrollTop > 0 : left > 1) return;
    }
    // A wheel may count in pixels, in lines or in pages.
    const unit = [1, 20, pane.clientHeight][event.deltaMode] ?? 1;
    pane.scrollBy({ top: event.deltaY * unit });
  }

  function take(name: string | undefined | null) {
    if (name) onput(name, everywhere);
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.isComposing) return;
    const undo = typed ? null : undoKey(event);
    if (undo) {
      event.preventDefault();
      onundo(undo === 'redo');
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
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
        focus();
      }}
      onCloseAutoFocus={(event) => event.preventDefault()}
      onInteractOutside={onoutside}
      onFocusOutside={(event) => event.preventDefault()}
      role="dialog"
      aria-label={t.title}
      {onwheel}
      class={[
        'speaker-field z-50 flex w-md max-w-[calc(100vw-2rem)] flex-col gap-2 rounded-md border border-line bg-surface p-3 font-sans text-sm text-ink shadow-pop outline-none animate-fade-in',
        // Not `invisible`, which would take the caret from the field.
        !seen && 'pointer-events-none! opacity-0',
      ]}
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
