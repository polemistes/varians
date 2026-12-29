<script lang="ts">
  /**
   * The list of every menu, in the shared `Menu` and in the menus that have a
   * button of their own. What is chosen in it is done once it has closed and
   * given the focus back, and while it is still going off the screen it is
   * inert, so that it cannot take the focus from what was opened: the library
   * gives a list the focus whenever the pointer leaves one of its items.
   */
  import type { Snippet } from 'svelte';
  import { DropdownMenu } from 'bits-ui';
  import { provideWhenClosed } from './menu';

  interface Props {
    /** The items: MenuItem, MenuCheckItem, MenuSeparator, MenuLabel. */
    children: Snippet;
    align?: 'start' | 'center' | 'end';
    side?: 'top' | 'right' | 'bottom' | 'left';
    sideOffset?: number;
    /** Give the focus to something other than the menu's button, as the text it acts on. */
    onclosed?: () => void;
    class?: string;
  }

  let {
    children,
    align = 'end',
    side = 'bottom',
    sideOffset = 6,
    onclosed,
    class: className = 'min-w-44',
  }: Props = $props();

  let chosen: (() => void) | null = null;
  provideWhenClosed((act) => (chosen = act));

  function closed(event: Event) {
    if (onclosed) {
      event.preventDefault();
      onclosed();
    }
    const act = chosen;
    chosen = null;
    // After the library has given the focus back, which it does when this returns.
    if (act) queueMicrotask(act);
  }
</script>

<DropdownMenu.Portal>
  <DropdownMenu.Content
    {align}
    {side}
    {sideOffset}
    onCloseAutoFocus={closed}
    class={[
      'z-50 rounded-md border border-line bg-surface p-1 font-sans text-sm shadow-pop outline-none animate-fade-in',
      className,
    ]}
  >
    {#snippet child({ props, wrapperProps, open })}
      <div {...wrapperProps}>
        <div {...props} inert={!open}>{@render children()}</div>
      </div>
    {/snippet}
  </DropdownMenu.Content>
</DropdownMenu.Portal>
