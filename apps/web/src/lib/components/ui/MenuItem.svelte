<script lang="ts">
  import type { Snippet } from 'svelte';
  import { DropdownMenu } from 'bits-ui';
  import { whenMenuClosed } from './menu';

  interface Props {
    /** Renders the item as a link. */
    href?: string;
    /** The link is a file to fetch (a download), not a page: the browser loads it, not the app's router. */
    file?: boolean;
    /** The link opens in a new tab, so that the page one is on stays as it is. */
    newTab?: boolean;
    /** What the item does, once the menu has closed. */
    onSelect?: () => void;
    /** The item is come to, with the pointer or the keys. */
    onfocus?: () => void;
    disabled?: boolean;
    danger?: boolean;
    title?: string;
    /** A line under the item's name on what it does. */
    hint?: string;
    icon?: Snippet;
    children: Snippet;
    class?: string;
  }

  let {
    href,
    file = false,
    newTab = false,
    onSelect,
    onfocus,
    disabled = false,
    danger = false,
    title,
    hint,
    icon,
    children,
    class: className,
  }: Props = $props();

  const whenClosed = whenMenuClosed();

  const classes = $derived([
    'flex w-full cursor-default items-center gap-2 rounded px-2 py-1.5 text-left outline-none select-none transition-colors data-highlighted:bg-sunken data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:size-4 [&_svg]:text-ink-muted',
    danger ? 'text-danger' : 'text-ink',
    className,
  ]);

  function select() {
    if (onSelect) whenClosed(onSelect);
  }
</script>

{#snippet content()}
  {#if icon}{@render icon()}{/if}
  {#if hint}
    <span class="flex min-w-0 flex-col">
      <span>{@render children()}</span>
      <span class="text-xs text-ink-muted">{hint}</span>
    </span>
  {:else}
    {@render children()}
  {/if}
{/snippet}

{#if href}
  <DropdownMenu.Item {disabled} {title} {onfocus} onSelect={select} class={classes}>
    {#snippet child({ props })}
      <a
        {...props}
        {href}
        target={newTab ? '_blank' : undefined}
        data-sveltekit-reload={file ? '' : undefined}
      >
        {@render content()}
      </a>
    {/snippet}
  </DropdownMenu.Item>
{:else}
  <DropdownMenu.Item {disabled} {title} {onfocus} onSelect={select} class={classes}>
    {@render content()}
  </DropdownMenu.Item>
{/if}
