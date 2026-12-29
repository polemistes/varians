<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Dialog } from 'bits-ui';
  import X from '@lucide/svelte/icons/x';
  import { s } from '$lib/strings';

  interface Props {
    open?: boolean;
    title: string;
    description?: string;
    size?: 'sm' | 'md' | 'lg';
    /** Renders the element that opens the dialog; spread the props onto it. */
    trigger?: Snippet<[{ props: Record<string, unknown> }]>;
    children?: Snippet;
    /** Buttons, aligned to the end. */
    footer?: Snippet;
    onOpenChange?: (open: boolean) => void;
  }

  let {
    open = $bindable(false),
    title,
    description,
    size = 'md',
    trigger,
    children,
    footer,
    onOpenChange,
  }: Props = $props();

  let body = $state<HTMLElement | null>(null);

  const FIELDS = ['input:not([type=hidden])', 'select', 'textarea', '[contenteditable=true]']
    .map((field) => `${field}:not(:disabled)`)
    .join(', ');

  /**
   * The window opens with the focus on its first field, or the one marked
   * `autofocus`, so that one can type at once; of radio buttons, on the one
   * chosen. Left to itself, Bits UI takes the first control, which is the cross
   * that closes the window: it does so where the window has no field.
   *
   * While the window is open the focus that is taken from it goes back to
   * where it was last. A field that took it as it appeared did so before the
   * window was listening, so the window is told of it here.
   */
  function focusField(event: Event) {
    if (!body) return;
    const on = document.activeElement;
    if (on && body.contains(on)) {
      event.preventDefault();
      on.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      return;
    }
    const fields = [...body.querySelectorAll<HTMLElement>(FIELDS)].filter(
      (field) => field.getClientRects().length > 0,
    );
    const first = fields.find((field) => field.hasAttribute('autofocus')) ?? fields[0];
    if (!first) return;
    event.preventDefault();
    const group = first instanceof HTMLInputElement && first.type === 'radio' ? first.name : null;
    const chosen =
      group === null
        ? undefined
        : fields.find(
            (field) => field instanceof HTMLInputElement && field.name === group && field.checked,
          );
    (chosen ?? first).focus();
  }

  const sizes = { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-2xl' };
</script>

<Dialog.Root bind:open {onOpenChange}>
  {#if trigger}
    <Dialog.Trigger>
      {#snippet child({ props })}
        {@render trigger({ props })}
      {/snippet}
    </Dialog.Trigger>
  {/if}
  <Dialog.Portal>
    <Dialog.Overlay class="fixed inset-0 z-50 bg-ink/30 animate-fade-in" />
    <Dialog.Content
      onOpenAutoFocus={focusField}
      class={[
        // Never taller than the window: the title and the buttons stay, and what is between them scrolls.
        'fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-line bg-surface p-6 font-sans shadow-pop outline-none animate-rise-in',
        sizes[size],
      ]}
    >
      <div class="flex shrink-0 items-start justify-between gap-4">
        <div class="min-w-0">
          <Dialog.Title class="text-base font-semibold text-ink">{title}</Dialog.Title>
          {#if description}
            <Dialog.Description class="mt-1 text-sm text-ink-soft">{description}</Dialog.Description
            >
          {/if}
        </div>
        <Dialog.Close
          class="-mt-1 -mr-2 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-ink-soft transition-colors hover:bg-sunken hover:text-ink"
          aria-label={s.common.close}
        >
          <X class="size-4" aria-hidden="true" />
        </Dialog.Close>
      </div>
      {#if children}
        <div bind:this={body} class="-mx-1 mt-4 min-h-0 overflow-y-auto px-1 pb-1 text-sm text-ink">
          {@render children()}
        </div>
      {/if}
      {#if footer}
        <div class="mt-6 flex shrink-0 flex-wrap justify-end gap-2">{@render footer()}</div>
      {/if}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
