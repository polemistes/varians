<script lang="ts" module>
  /** Where a long list stands, kept by its host for when the list is shown again. */
  export class LongListPlace {
    top = 0;
    /** The key of the row the keyboard is at, and the cell in it. */
    current = $state<string | null>(null);
    cell = $state(0);
    /** The heights of the rows drawn so far, by their keys, at the width they were drawn. */
    readonly heights = new Map<string, number>();
    width = 0;
    /** The row the page was at when the list was last brought to it. */
    followed: string | null = null;
  }
</script>

<script lang="ts" generics="T">
  /**
   * A list of any length, of which only the rows in view are drawn, at their
   * places: rows have the heights their contents give them, estimated until
   * they are drawn. It is a grid to the keyboard and to screen readers: one
   * stop of Tab, ↑ and ↓ from row to row, ← and → between the cells of one,
   * Page Up and Page Down, Home and End. A row draws its cells; the control
   * of each that takes the focus says which it is (`data-cell`) and takes its
   * `tabindex` from `tab`.
   */
  import { flushSync, onMount, tick, untrack, type Snippet } from 'svelte';
  import { heldRow, offsetsOf, rowAt, rowsInView, scrollToRow } from '$lib/layout/rows';

  interface Props {
    items: readonly T[];
    keyOf: (item: T) => string;
    /** The height of a row not yet drawn, at a width of the list. */
    estimate: (item: T, width: number) => number;
    row: Snippet<[item: T, tab: (cell: number) => 0 | -1]>;
    /** How many cells of a row take the focus. */
    cells: number;
    label: string;
    /** The key of the row the page is at: marked, and brought into view when it changes. */
    active?: string | null;
    place: LongListPlace;
    /** Another list than before where this changes: it is shown from its beginning. */
    subject?: unknown;
    /** The focus was on a row, and the last one has gone. */
    onempty?: () => void;
    class?: string;
  }

  let {
    items,
    keyOf,
    estimate,
    row,
    cells,
    label,
    active = null,
    place,
    subject,
    onempty,
    class: className,
  }: Props = $props();

  /** Rows are drawn this far above and below the view, so that a turn of the wheel does not show empty space. */
  const MARGIN = 400;

  let scroller = $state<HTMLElement | null>(null);
  let top = $state(untrack(() => place.top));
  let height = $state(0);
  let width = $state(untrack(() => place.width));
  /** Bumped when rows have been measured. */
  let measured = $state(0);

  const keys = $derived(items.map(keyOf));
  const indexOf = $derived(new Map(keys.map((key, i) => [key, i] as const)));
  const estimates = $derived(items.map((item) => estimate(item, width)));
  const offsets = $derived.by(() => {
    void measured;
    return offsetsOf(items.length, (i) => place.heights.get(keys[i]!) ?? estimates[i]!);
  });
  /** The row Tab comes to: the one the keyboard was at, or the first. */
  const at = $derived(place.current === null ? 0 : (indexOf.get(place.current) ?? 0));
  /** The rows drawn, in order: those in view and near it, and the one Tab comes to, wherever it is. */
  const drawn = $derived.by(() => {
    const [from, to] = rowsInView(offsets, top, height, MARGIN);
    const out = Array.from({ length: to - from }, (_, k) => from + k);
    if (items.length === 0) return out;
    if (at < from) out.unshift(at);
    else if (at >= to) out.push(at);
    return out;
  });

  /** The row last brought into view, by its key: it is kept there while the rows about it are measured, until somebody scrolls. */
  let brought: string | null = null;

  function scrollTo(y: number) {
    if (!scroller) return;
    if (Math.abs(scroller.scrollTop - y) >= 1) scroller.scrollTop = y;
    place.top = top = scroller.scrollTop;
  }

  function bringIntoView(index: number) {
    brought = keys[index] ?? null;
    scrollTo(scrollToRow(offsets, index, top, height));
  }

  function onscroll() {
    const now = scroller!.scrollTop;
    // A scroll of the list's own has been taken in already.
    if (Math.abs(now - top) < 1) return;
    brought = null;
    place.top = top = now;
  }

  // The heights of the rows drawn, and the width they are drawn at.

  function onResize(entries: ResizeObserverEntry[]) {
    if (!scroller || scroller.clientHeight === 0) return;
    height = scroller.clientHeight;
    const narrower = scroller.clientWidth !== width;
    let changed = narrower;
    const held = heldRow(keys, offsets, top, indexOf);
    if (narrower) {
      width = place.width = scroller.clientWidth;
      place.heights.clear();
      for (const node of scroller.querySelectorAll<HTMLElement>('[data-row]'))
        place.heights.set(node.dataset.row!, node.getBoundingClientRect().height);
    }
    for (const { target } of entries) {
      const key = (target as HTMLElement).dataset.row;
      if (key === undefined || !target.isConnected) continue;
      const now = target.getBoundingClientRect().height;
      if (Math.abs((place.heights.get(key) ?? -1) - now) < 0.5) continue;
      place.heights.set(key, now);
      changed = true;
    }
    if (!changed) return;
    measured++;
    flushSync();
    // The row at the top of the view stays there, whatever those above it turned out to be.
    if (held) scrollTo(offsets[held.index]! - held.below);
    const index = brought === null ? undefined : indexOf.get(brought);
    if (index !== undefined) scrollTo(scrollToRow(offsets, index, top, height));
  }

  function measure(node: HTMLElement) {
    observer?.observe(node);
    return { destroy: () => observer?.unobserve(node) };
  }

  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize);
  onMount(() => {
    observer!.observe(scroller!);
    height = scroller!.clientHeight;
    if (scroller!.clientWidth !== width) {
      place.heights.clear();
      width = place.width = scroller!.clientWidth;
    }
    flushSync();
    scrollTo(place.top);
    return () => observer!.disconnect();
  });

  // Rows that go or come leave the view where it was, and the keyboard and the focus in the list.

  let before: { keys: string[]; offsets: Float64Array } = {
    keys: [],
    offsets: new Float64Array(1),
  };
  let hadFocus = false;
  $effect.pre(() => {
    void items;
    const on = document.activeElement;
    hadFocus = !!scroller && on !== scroller && scroller.contains(on);
  });
  $effect(() => {
    const [nowKeys, now, places] = [keys, indexOf, offsets];
    untrack(() => {
      if (scroller && before.keys !== nowKeys && before.keys.length) {
        const held = heldRow(before.keys, before.offsets, top, now);
        if (held) scrollTo(places[held.index]! - held.below);
        else top = scroller.scrollTop;
        // The row the keyboard was at has gone: it is at the next that is still there, or at the last.
        if (place.current !== null && !now.has(place.current)) {
          const after = before.keys.slice(before.keys.indexOf(place.current) + 1);
          place.current = after.find((key) => now.has(key)) ?? nowKeys.at(-1) ?? null;
        }
        if (hadFocus && !scroller.contains(document.activeElement)) {
          if (nowKeys.length) void focusRow();
          else onempty?.();
        }
      }
      before = { keys: nowKeys, offsets: places };
    });
  });
  let shownSubject = untrack(() => subject);
  $effect(() => {
    if (subject === shownSubject) return;
    shownSubject = subject;
    untrack(() => {
      place.current = null;
      brought = null;
      scrollTo(0);
    });
  });
  $effect(() => {
    if (active === place.followed) return;
    place.followed = active;
    const index = active === null ? undefined : untrack(() => indexOf.get(active));
    if (index !== undefined) untrack(() => bringIntoView(index));
  });

  // The keyboard

  /** Put the focus on a row, in the cell the keyboard is in. */
  export async function focusRow(index = at) {
    if (index < 0 || index >= items.length) return;
    place.current = keys[index]!;
    bringIntoView(index);
    await tick();
    const node = scroller?.querySelector(`[data-row="${CSS.escape(keys[index] ?? '')}"]`);
    node?.querySelector<HTMLElement>(`[data-cell="${place.cell}"]`)?.focus({ preventScroll: true });
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const page = () => rowAt(offsets, top + Math.max(height - 40, 0)) - rowAt(offsets, top) || 1;
    const last = items.length - 1;
    const to = {
      ArrowDown: () => Math.min(at + 1, last),
      ArrowUp: () => Math.max(at - 1, 0),
      PageDown: () => Math.min(at + page(), last),
      PageUp: () => Math.max(at - page(), 0),
      Home: () => 0,
      End: () => last,
    }[event.key];
    if (to) void focusRow(to());
    else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      place.cell = Math.min(
        Math.max(place.cell + (event.key === 'ArrowRight' ? 1 : -1), 0),
        cells - 1,
      );
      void focusRow();
    } else return;
    event.preventDefault();
  }

  function onfocusin(event: FocusEvent) {
    const cell = (event.target as HTMLElement).closest<HTMLElement>('[data-cell]');
    const key = cell?.closest<HTMLElement>('[data-row]')?.dataset.row;
    if (!cell || key === undefined) return;
    place.current = key;
    place.cell = Number(cell.dataset.cell);
  }
</script>

<div
  bind:this={scroller}
  class={['relative overflow-y-auto [overflow-anchor:none]', className]}
  role="grid"
  tabindex="-1"
  aria-label={label}
  aria-rowcount={items.length}
  {onscroll}
  {onkeydown}
  {onfocusin}
>
  <div role="presentation" style:height="{offsets[items.length]}px">
    {#each drawn as index (keys[index])}
      {@const key = keys[index]!}
      <div
        class="absolute inset-x-0 top-0"
        role="row"
        aria-rowindex={index + 1}
        aria-current={key === active ? 'true' : undefined}
        data-row={key}
        style:transform="translateY({offsets[index]}px)"
        use:measure
      >
        {@render row(items[index]!, (cell) => (index === at && cell === place.cell ? 0 : -1))}
      </div>
    {/each}
  </div>
</div>
