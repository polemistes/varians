<script lang="ts">
  /**
   * The reader's header, kept in view: the edition and the state shown,
   * search, the gear, the panels (variants, witnesses, facsimile, dictionary),
   * the Versions menu (and in it, for its editors, the draft), then Edit and
   * the edition's menu.
   */
  import Eye from '@lucide/svelte/icons/eye';
  import ImageIcon from '@lucide/svelte/icons/image';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import ScrollText from '@lucide/svelte/icons/scroll-text';
  import Split from '@lucide/svelte/icons/split';
  import { Button, MenuItem } from '$lib/components/ui';
  import VersionsMenu from '$lib/components/version/VersionsMenu.svelte';
  import type { ReaderSettings } from '$lib/reader/settings';
  import type { ReaderData } from '$lib/reader/types';
  import { reader as r } from '$lib/strings/reader';
  import { versions as v } from '$lib/strings/versions';
  import ReaderGear from './ReaderGear.svelte';
  import ReaderSearch from './ReaderSearch.svelte';
  import EditionActions from '$lib/components/edition/EditionActions.svelte';

  interface Props {
    data: Pick<
      ReaderData,
      'edition' | 'mode' | 'versions' | 'exports' | 'links' | 'rights' | 'published'
    >;
    settings: ReaderSettings;
    onsettings: (settings: ReaderSettings) => void;
    query: string;
    hits: number;
    hit: number;
    onsearch: (query: string) => void;
    onstep: (direction: 1 | -1) => void;
    variantsOpen: boolean;
    witnessOpen: boolean;
    facsimileOpen: boolean;
    /** Present for a Greek text: the dictionary can be opened. */
    dictionaryOpen?: boolean;
    hasDictionary?: boolean;
    /** The title is shown here once the page's own title has scrolled away. */
    showTitle?: boolean;
  }

  let {
    data,
    settings,
    onsettings,
    query,
    hits,
    hit,
    onsearch,
    onstep,
    variantsOpen = $bindable(),
    witnessOpen = $bindable(),
    facsimileOpen = $bindable(),
    dictionaryOpen = $bindable(false),
    hasDictionary = false,
    showTitle = true,
  }: Props = $props();

  const shown = $derived.by(() => {
    const mode = data.mode;
    switch (mode.kind) {
      case 'published':
      case 'version':
        return v.version(mode.number);
      case 'draft':
        return r.draft;
      case 'preview':
        return r.preview;
    }
  });
</script>

{#snippet draftItems()}
  {#if data.mode.kind === 'preview'}
    <MenuItem href={data.links.current}>
      {#snippet icon()}<Eye aria-hidden="true" />{/snippet}
      {r.menu.published}
    </MenuItem>
  {:else if data.links.preview}
    <MenuItem href={data.links.preview}>
      {#snippet icon()}<Eye aria-hidden="true" />{/snippet}
      {r.menu.preview}
    </MenuItem>
  {/if}
{/snippet}

<!-- A panel's button: its picture, and its name beside it where the window is wide enough for them all. -->
{#snippet panelButton(label: string, Icon: typeof Split, open: boolean, toggle: () => void)}
  <Button
    variant="ghost"
    size="sm"
    class={['px-2 max-xl:w-8 max-xl:px-0', open && 'bg-sunken']}
    aria-label={label}
    title={label}
    aria-pressed={open}
    onclick={toggle}
  >
    <Icon class={['size-4', open ? 'text-ink' : 'text-ink-soft']} aria-hidden="true" />
    <span class={['hidden xl:inline', open ? 'text-ink' : 'text-ink-soft']}>{label}</span>
  </Button>
{/snippet}

<div class="reader-bar reader-bar-root">
  <!-- In a small window the search field gives way, so that every button can be pressed. -->
  <div class="mx-auto flex h-12 w-full max-w-page items-center gap-0.5 px-3 sm:gap-2 sm:px-8">
    <p
      class={['min-w-0 flex-1 truncate transition-opacity duration-200', !showTitle && 'opacity-0']}
      aria-hidden={!showTitle || undefined}
    >
      <span class="font-serif text-[1.05rem] text-ink">{data.edition.title}</span>
      <span class="ml-2 hidden font-sans text-xs text-ink-muted sm:inline">{shown}</span>
    </p>
    <ReaderSearch {query} count={hits} current={hit} oninput={onsearch} {onstep} />
    <ReaderGear {settings} onchange={onsettings} />
    {@render panelButton(r.toolbar.variants, Split, variantsOpen, () => {
      variantsOpen = !variantsOpen;
    })}
    {@render panelButton(r.toolbar.witnesses, ScrollText, witnessOpen, () => {
      witnessOpen = !witnessOpen;
    })}
    {@render panelButton(r.toolbar.facsimile, ImageIcon, facsimileOpen, () => {
      facsimileOpen = !facsimileOpen;
    })}
    {#if hasDictionary}
      {@render panelButton(r.toolbar.dictionary, BookOpen, dictionaryOpen, () => {
        dictionaryOpen = !dictionaryOpen;
      })}
    {/if}
    <VersionsMenu
      versions={data.versions}
      after={data.links.preview || data.mode.kind === 'preview' ? draftItems : undefined}
    />
    <EditionActions
      edition={{
        id: data.edition.id,
        slug: data.edition.slug,
        title: data.edition.title,
        published: data.published,
      }}
      rights={data.rights}
      place="reader"
      downloads={data.exports}
      class="ml-1"
    />
  </div>
</div>

<style>
  .reader-bar {
    position: sticky;
    top: 0;
    z-index: 30;
    border-bottom: 1px solid var(--color-line);
    background: color-mix(in srgb, var(--color-page) 94%, transparent);
    backdrop-filter: blur(6px);
  }

  @media print {
    .reader-bar {
      display: none;
    }
  }
</style>
