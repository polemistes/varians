<script lang="ts">
  /**
   * The row of commands over a selection, as both editors have it: where
   * `selectionBarAt` puts it, not while a selection is being made with the
   * pointer, nor after Escape until something else is done. For a moment
   * after it has come to a place it lets the clicks through to the text
   * (`letsThrough`), since they were meant for what was seen there before.
   */
  import { untrack, type Snippet } from 'svelte';
  import type { EditorApi } from '$lib/editor/editor';
  import { letsThrough, selectionBarAt, type Place } from '$lib/editor/selection-bar';

  interface Props {
    api: EditorApi | null;
    /** The element the row is placed in (position: relative), in which the selection is made. */
    container: HTMLElement | null | undefined;
    /** Another value whenever the selection or the scroll may have moved. */
    moved: unknown;
    /** Kept away by its owner, as while a window is open. */
    hidden?: boolean;
    label: string;
    class?: string;
    children: Snippet;
  }

  let {
    api,
    container,
    moved,
    hidden = false,
    label,
    class: className = '',
    children,
  }: Props = $props();

  /** The size of the row as it was last shown; before that, about what it is. */
  let width = $state(560);
  let height = $state(34);
  let at = $state.raw<Place | null>(null);
  let takesClicks = $state(false);
  /** A selection is being made with the pointer. */
  let selecting = $state(false);
  let dismissed = $state(false);

  let row = $state<HTMLElement | null>(null);
  let pointer = { x: -1, y: -1 };
  let timer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    void moved;
    const size = { width, height };
    const rect = hidden || selecting || dismissed ? null : api?.selectionRect();
    const place = rect && api && selectionBarAt(rect, api.paneRect(), size);
    if (!place || !container) {
      at = null;
      return;
    }
    const box = container.getBoundingClientRect();
    const next = { top: place.top - box.top, left: place.left - box.left };
    untrack(() => {
      if (at && at.top === next.top && at.left === next.left) return;
      at = next;
      takesClicks = false;
      clearTimeout(timer);
      timer = setTimeout(() => (takesClicks = true), letsThrough(place, size, pointer));
    });
  });
  $effect(() => () => clearTimeout(timer));

  function pointerdown(event: PointerEvent) {
    const { target } = event;
    pointer = { x: event.clientX, y: event.clientY };
    if (!(target instanceof Node) || !container?.contains(target) || row?.contains(target)) return;
    selecting = true;
    dismissed = false;
  }

  function keydown(event: KeyboardEvent) {
    // An Escape that closed a list or a window is not for the row.
    if (event.key === 'Escape') dismissed ||= !event.defaultPrevented;
    else if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) dismissed = false;
  }
</script>

<svelte:window
  onpointermovecapture={(event) => (pointer = { x: event.clientX, y: event.clientY })}
  onpointerdowncapture={pointerdown}
  onpointerup={() => (selecting = false)}
  onpointercancel={() => (selecting = false)}
  onkeydown={keydown}
/>

{#if at}
  <div
    bind:this={row}
    data-selection-row
    class={[
      'absolute z-30 flex w-max max-w-[calc(100%-1rem)] flex-wrap items-center rounded-md border border-line bg-surface font-sans shadow-pop animate-fade-in',
      !takesClicks && 'pointer-events-none',
      className,
    ]}
    style:top="{at.top}px"
    style:left="{at.left}px"
    bind:offsetWidth={width}
    bind:offsetHeight={height}
    role="toolbar"
    aria-label={label}
  >
    {@render children()}
  </div>
{/if}
