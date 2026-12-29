<script lang="ts">
  /**
   * The button that chooses files: the browser's own speaks the browser's
   * language, and says that no file is chosen also where the files are
   * listed. This one has the words of the site, and beside it the names of
   * the files the field holds, where it holds any. The browser's stands in
   * its place until the page is running.
   */
  import { onMount } from 'svelte';
  import type { HTMLInputAttributes } from 'svelte/elements';
  import { buttonClasses } from './Button.svelte';

  interface Props extends Omit<HTMLInputAttributes, 'type' | 'files'> {
    /** The words on the button. */
    label: string;
    files?: FileList | null;
    /** The field itself, to open the chooser from elsewhere. */
    input?: HTMLInputElement | null;
  }

  const uid = $props.id();
  let {
    label,
    files = $bindable(),
    input = $bindable(),
    id = `files-${uid}`,
    onchange,
    class: className,
    ...rest
  }: Props = $props();

  let running = $state(false);
  let names = $state<string[]>([]);

  const read = () => (names = [...(input?.files ?? [])].map((file) => file.name));

  onMount(() => {
    running = true;
    read();
    // A form that is reset lets go of its files a moment after it says so.
    const form = input?.form;
    const reset = () => setTimeout(read);
    form?.addEventListener('reset', reset);
    return () => form?.removeEventListener('reset', reset);
  });
</script>

<span class={['relative flex min-w-0 items-center gap-3', className]}>
  <input
    {...rest}
    {id}
    type="file"
    bind:this={input}
    bind:files
    class={running ? 'peer sr-only' : 'min-w-0 max-w-full text-sm text-ink-soft'}
    onchange={(event) => {
      onchange?.(event);
      // What the page has taken from the field is no longer in it.
      read();
    }}
  />
  {#if running}
    <label
      for={id}
      class={[
        buttonClasses('secondary', 'sm'),
        'cursor-pointer peer-disabled:pointer-events-none peer-disabled:opacity-50 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent',
      ]}>{label}</label
    >
    {#if names.length}
      <span class="min-w-0 truncate text-sm text-ink-soft">{names.join(', ')}</span>
    {/if}
  {/if}
</span>
