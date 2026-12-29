<script lang="ts">
  import Plus from '@lucide/svelte/icons/plus';
  import EditionCard from '$lib/components/home/EditionCard.svelte';
  import { PageFrame } from '$lib/components/shell';
  import { Button } from '$lib/components/ui';
  import { site } from '$lib/strings/site';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = site.editions;
</script>

<PageFrame title={t.title}>
  {#snippet actions()}
    {#if data.user}
      <Button href="/editions/new" variant="secondary" size="sm"
        ><Plus class="size-4" aria-hidden="true" />{t.newEdition}</Button
      >
    {/if}
  {/snippet}
  {#if data.editions.length}
    <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {#each data.editions as edition (edition.id)}
        <li><EditionCard {...edition} /></li>
      {/each}
    </ul>
  {:else}
    <p class="font-sans text-sm text-ink-soft">{t.none}</p>
  {/if}
</PageFrame>
