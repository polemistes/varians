<script lang="ts">
  /**
   * Two forms of the words selected, one under the other, of which one
   * changes what differs: the first has the focus when the window opens, with
   * its text selected.
   */
  import { Field, Input } from '$lib/components/ui';

  interface Props {
    labels: [string, string];
    first: string;
    second: string;
    hint: string;
  }

  let { labels, first = $bindable(), second = $bindable(), hint }: Props = $props();

  const select = (event: FocusEvent) => (event.currentTarget as HTMLInputElement).select();
</script>

<Field label={labels[0]}>
  {#snippet children(control)}
    <Input
      {...control}
      bind:value={first}
      onfocus={select}
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      dir="auto"
      class="font-serif text-base"
    />
  {/snippet}
</Field>
<Field label={labels[1]} {hint}>
  {#snippet children(control)}
    <Input
      {...control}
      bind:value={second}
      onfocus={select}
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      dir="auto"
      class="font-serif text-base"
    />
  {/snippet}
</Field>
