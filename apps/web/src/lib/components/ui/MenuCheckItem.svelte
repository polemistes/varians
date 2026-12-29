<script lang="ts">
  /**
   * An item of a menu that says of something whether it is so, with a tick,
   * what it is for, and its key. Choosing it is for the menu's owner to act
   * on, once the menu has closed: the tick shows `checked` and nothing else.
   */
  import { DropdownMenu } from 'bits-ui';
  import Check from '@lucide/svelte/icons/check';
  import { whenMenuClosed } from './menu';

  interface Props {
    label: string;
    hint: string;
    /** The key that does the same. */
    key?: string;
    checked: boolean;
    disabled?: boolean;
    onSelect: () => void;
  }

  let { label, hint, key, checked, disabled = false, onSelect }: Props = $props();

  const whenClosed = whenMenuClosed();
</script>

<DropdownMenu.CheckboxItem
  class="flex w-full cursor-default items-start gap-2 rounded px-2 py-1.5 text-left text-ink outline-none select-none data-highlighted:bg-sunken data-disabled:pointer-events-none data-disabled:opacity-50"
  closeOnSelect
  {disabled}
  bind:checked={() => checked, () => {}}
  onSelect={() => whenClosed(onSelect)}
>
  <span class="mt-0.5 w-4 shrink-0 text-accent">
    {#if checked}<Check class="size-4" aria-hidden="true" />{/if}
  </span>
  <span class="flex min-w-0 flex-1 flex-col">
    <span class="flex items-baseline justify-between">
      {label}
      {#if key}<kbd class="font-sans text-xs text-ink-muted">{key}</kbd>{/if}
    </span>
    <span class="text-xs text-ink-muted">{hint}</span>
  </span>
</DropdownMenu.CheckboxItem>
