<script lang="ts" module>
  /** What a card shows while something happens to its page. */
  export type CardBusy =
    | { kind: 'uploading'; progress: number }
    | { kind: 'processing' }
    | { kind: 'working' };

  /**
   * The type of the drag of a card's image, which a card knows apart from an
   * image file dropped on it from outside the page. Lower case, as browsers
   * give types.
   */
  export const IMAGE_DRAG = 'application/x-varians-page-image';
</script>

<script lang="ts">
  /**
   * One page as a card: its image (or the place for one), its label and its
   * position, and the menu of what can be done to it. A click on the frame
   * opens the page: the parent says what that means (view the image, or go
   * to the page in the text). An image file dropped on the card becomes the
   * page's image, and the image of another card dragged onto it goes to its
   * page. Read only, the card just shows the page.
   */
  import { tick } from 'svelte';
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import ImageOff from '@lucide/svelte/icons/image-off';
  import ImageUp from '@lucide/svelte/icons/image-up';
  import Pencil from '@lucide/svelte/icons/pencil';
  import X from '@lucide/svelte/icons/x';
  import { RecordActions, Spinner, toasts } from '$lib/components/ui';
  import { s } from '$lib/strings';
  import { pageStrings as t } from '$lib/strings/pages';
  import { pageActions } from './actions';
  import { actionUrl, failureMessage } from './client';
  import type { PageView } from './types';

  interface Props {
    page: PageView;
    /** How many pages the witness has, to know the last. */
    count: number;
    /** What the card says of the page's text in the transcript shown, in place of what refers to it. */
    text?: string | null;
    busy?: CardBusy | null;
    /** The page shown in the text: marked. */
    current?: boolean;
    /** Nothing may be changed: no menu, no renaming, no dropping of images. */
    readonly?: boolean;
    /** The pages screen whose form actions receive the changes; the current page when empty. */
    base?: string;
    /** After a change: the list is loaded again. */
    onchanged?: () => Promise<void> | void;
    /** The frame was clicked: show the page. */
    onopen: (page: PageView) => void;
    /** What the menu's View does when the parent distinguishes it from opening; absent, View is not offered. */
    onview?: (page: PageView) => void;
    /** Move to a position from 1. */
    onmove: (page: PageView, to: number) => void;
    onmoveto: (page: PageView) => void;
    onreplaceimage: (page: PageView) => void;
    onmoveimage: (page: PageView) => void;
    onshiftimages: (page: PageView) => void;
    /** The properties of the page's image: its own rights, credit line and source. */
    onproperties: (page: PageView) => void;
    onremoveimage: (page: PageView) => void;
    onremove: (page: PageView) => void;
    /** The page whose image is being dragged over the cards, if any. */
    dragged?: PageView | null;
    /** The card's image is picked up (the page) or put down (null). */
    onimagedrag?: (page: PageView | null) => void;
    /** Image files were dropped on the card. */
    ondropfiles: (page: PageView, files: File[]) => void;
    /** The image of the page with this id was dropped on the card. */
    ondropimage: (page: PageView, fromId: string) => void;
  }

  let {
    page,
    count,
    text = null,
    busy = null,
    current = false,
    readonly = false,
    base = '',
    onchanged = invalidateAll,
    onopen,
    onview,
    onmove,
    onmoveto,
    onreplaceimage,
    onmoveimage,
    onshiftimages,
    onproperties,
    onremoveimage,
    onremove,
    dragged = null,
    onimagedrag,
    ondropfiles,
    ondropimage,
  }: Props = $props();

  let editing = $state(false);
  let saving = $state(false);
  let draft = $state('');
  let renameError = $state<string | null>(null);
  let input = $state<HTMLInputElement | null>(null);
  let form = $state<HTMLFormElement | null>(null);
  let labelButton = $state<HTMLButtonElement | null>(null);
  let thumbFailed = $state(false);
  /** What is being dragged over the card: an image file from outside, or another card's image. */
  let over = $state<'file' | 'image' | null>(null);
  /** Set by Escape, so that the blur of the closing input does not save. */
  let cancelled = false;

  const meta = $derived.by(() => {
    const parts: string[] = [];
    if (page.width && page.height) parts.push(t.card.size(page.width, page.height));
    if (page.imageKind === 'iiif') parts.push(t.card.iiif);
    return parts.join(' · ');
  });
  const references = $derived.by(() => {
    const parts: string[] = [];
    if (page.zones > 0) parts.push(t.card.zones(page.zones));
    if (page.transcriptions > 0) parts.push(t.card.breaks(page.transcriptions));
    return parts.join(', ');
  });
  const percent = $derived(busy?.kind === 'uploading' ? Math.round(busy.progress * 100) : 0);
  const openLabel = $derived(onview ? t.card.open(page.label) : t.card.view(page.label));

  $effect(() => {
    // A new thumbnail (a replaced image) gets a fresh chance to load.
    void page.thumbnail;
    thumbFailed = false;
  });

  const menu = $derived(
    pageActions({
      index: page.index,
      count,
      hasImage: page.imageKind !== null,
      canView: !!onview && !!page.source,
      busy: !!busy,
    }),
  );

  /** What the menu's items do: the card renames in place, its grid does the rest. */
  function act(id: string) {
    // Let the menu close and hand focus back before a window takes it.
    setTimeout(() => {
      if (id === 'view') onview?.(page);
      else if (id === 'rename') void startEditing();
      else if (id === 'moveUp') onmove(page, page.index - 1);
      else if (id === 'moveDown') onmove(page, page.index + 1);
      else if (id === 'moveTo') onmoveto(page);
      else if (id === 'image') onreplaceimage(page);
      else if (id === 'moveImage') onmoveimage(page);
      else if (id === 'imageProperties') onproperties(page);
      else if (id === 'removeImage') onremoveimage(page);
      else if (id === 'shiftImages') onshiftimages(page);
      else if (id === 'remove') onremove(page);
    }, 0);
  }

  async function startEditing() {
    if (readonly) return;
    draft = page.label;
    renameError = null;
    cancelled = false;
    editing = true;
    await tick();
    input?.focus();
    input?.select();
  }

  /** Closes the field; `refocus` puts the focus back on the label, for a keyboard that was in the field. */
  async function stopEditing(refocus: boolean) {
    cancelled = true;
    editing = false;
    renameError = null;
    if (refocus) {
      await tick();
      labelButton?.focus();
    }
  }

  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      stopEditing(true);
    }
  }

  function blur() {
    if (cancelled || saving || !editing) return;
    // Leaving the field keeps the change, as Enter does; focus has moved on, so it stays where it went.
    if (draft.trim() === page.label) stopEditing(false);
    else form?.requestSubmit();
  }

  // An image file dropped on the card, or another card's image

  const carriesImage = (event: DragEvent) => !!event.dataTransfer?.types.includes(IMAGE_DRAG);
  const canDrop = $derived(!readonly && !busy);

  /** This card's image is picked up: it carries its page, and nothing else a browser would add. */
  function imagedragstart(event: DragEvent) {
    if (!canDrop || !event.dataTransfer) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.clearData();
    event.dataTransfer.setData(IMAGE_DRAG, page.id);
    event.dataTransfer.setData('text/plain', page.label);
    event.dataTransfer.effectAllowed = 'move';
    onimagedrag?.(page);
  }

  function dragover(event: DragEvent) {
    if (!canDrop) return;
    if (carriesImage(event)) {
      // Another card's image may be put here; the card's own may not.
      if (!dragged || dragged.id === page.id) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = 'move';
      over = 'image';
      return;
    }
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    over = 'file';
  }

  function dragleave(event: DragEvent) {
    const next = event.relatedTarget as Node | null;
    if (!next || !(event.currentTarget as Node).contains(next)) over = null;
  }

  function drop(event: DragEvent) {
    over = null;
    if (!canDrop) return;
    if (carriesImage(event)) {
      event.preventDefault();
      const from = event.dataTransfer!.getData(IMAGE_DRAG);
      if (from && from !== page.id) ondropimage(page, from);
      return;
    }
    event.preventDefault();
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length > 0) ondropfiles(page, files);
  }

  /** The thumbnail is a button for the keyboard, though not a `button` element: a browser will not drag an image out of one. */
  function activate(event: KeyboardEvent) {
    if (event.target !== event.currentTarget) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onopen(page);
  }
</script>

<article
  class={[
    'group relative flex h-full flex-col overflow-hidden rounded-md border bg-surface font-sans transition-colors',
    over
      ? 'border-accent ring-2 ring-accent/30'
      : busy
        ? 'border-accent/40'
        : current
          ? 'border-accent'
          : 'border-line hover:border-line-strong',
    current && !over && 'ring-2 ring-accent/30',
  ]}
  aria-label={page.label}
  aria-current={current ? 'true' : undefined}
  data-page-id={page.id}
  ondragenter={dragover}
  ondragover={dragover}
  ondragleave={dragleave}
  ondrop={drop}
>
  <div class="relative aspect-[3/4] bg-sunken">
    {#if page.thumbnail && !thumbFailed}
      <div
        role="button"
        tabindex="0"
        class="absolute inset-0 flex cursor-pointer items-center justify-center p-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        onclick={() => onopen(page)}
        onkeydown={activate}
        aria-label={openLabel}
        title={openLabel}
      >
        <img
          src={page.thumbnail}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={canDrop}
          ondragstart={imagedragstart}
          ondragend={() => onimagedrag?.(null)}
          class={[
            'max-h-full max-w-full object-contain shadow-sm',
            dragged?.id === page.id && 'opacity-50',
          ]}
          onerror={() => (thumbFailed = true)}
        />
      </div>
    {:else}
      <button
        type="button"
        class="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-ink-muted hover:text-ink-soft"
        onclick={() => onopen(page)}
        aria-label={openLabel}
        title={openLabel}
      >
        <ImageOff class="size-5" aria-hidden="true" />
        <span class="text-xs">{t.card.noImage}</span>
      </button>
      {#if !readonly}
        <button
          type="button"
          class="absolute inset-x-2 bottom-2 inline-flex h-7 items-center justify-center gap-1.5 rounded-md border border-line bg-surface px-2 text-xs font-medium text-ink shadow-sm transition-colors hover:border-line-strong hover:bg-sunken disabled:pointer-events-none disabled:opacity-50"
          onclick={() => onreplaceimage(page)}
          disabled={!!busy}
        >
          <ImageUp class="size-3.5" aria-hidden="true" />
          {t.card.addImage}
        </button>
      {/if}
    {/if}
    <span
      class="pointer-events-none absolute top-1.5 left-1.5 rounded bg-surface/85 px-1.5 py-0.5 text-[11px] leading-none font-medium text-ink-soft tabular-nums"
      title={t.card.position(page.index)}
    >
      {page.index}
    </span>
    {#if over}
      <div
        class="pointer-events-none absolute inset-0 flex items-center justify-center bg-accent-soft/90 px-3 text-center text-xs font-medium text-accent"
      >
        {#if over === 'image' && dragged}
          {page.imageKind ? t.card.dropSwap(dragged.label) : t.card.dropMove(dragged.label)}
        {:else}
          {t.card.dropHere}
        {/if}
      </div>
    {:else if busy}
      <div
        class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface/80 px-4 text-xs text-ink-soft"
        role="status"
      >
        {#if busy.kind === 'uploading'}
          <div class="h-1.5 w-full overflow-hidden rounded-full bg-line" aria-hidden="true">
            <div
              class="h-full rounded-full bg-accent transition-[width]"
              style:width="{percent}%"
            ></div>
          </div>
          <span>{t.card.uploading(percent)}</span>
        {:else}
          <Spinner size="sm" />
          <span>{busy.kind === 'processing' ? t.card.processing : t.card.working}</span>
        {/if}
      </div>
    {/if}
  </div>

  <div class="flex items-start gap-1 border-t border-line px-2.5 pt-2 pb-2.5">
    <div class="min-w-0 flex-1">
      {#if editing}
        <form
          method="post"
          action={actionUrl('rename', base)}
          bind:this={form}
          use:enhance={() => {
            // Enter in the field, rather than leaving it, is answered by focus back on the label.
            const fromField = document.activeElement === input;
            saving = true;
            return async ({ result }) => {
              saving = false;
              if (result.type === 'success') {
                const message = (result.data as { message?: string } | undefined)?.message;
                if (message) toasts.success(message);
                await onchanged();
                await stopEditing(fromField);
              } else {
                renameError = failureMessage(result);
                input?.focus();
              }
            };
          }}
        >
          <input type="hidden" name="pageId" value={page.id} />
          <label class="sr-only" for="label-{page.id}">{t.card.renameField}</label>
          <div class="flex items-center gap-1">
            <input
              bind:this={input}
              bind:value={draft}
              id="label-{page.id}"
              name="label"
              autocomplete="off"
              spellcheck="false"
              title={t.rename.cancel}
              aria-invalid={renameError ? 'true' : undefined}
              aria-describedby={renameError ? `label-error-${page.id}` : undefined}
              class="h-7 w-full min-w-0 rounded border border-accent bg-surface px-1.5 text-sm font-medium text-ink focus:ring-2 focus:ring-accent/20 focus:outline-none aria-invalid:border-danger"
              onkeydown={keydown}
              onblur={blur}
              disabled={saving}
            />
            {#if saving}
              <Spinner size="sm" class="shrink-0 text-ink-muted" />
            {:else}
              <button
                type="button"
                class="inline-flex size-6 shrink-0 items-center justify-center rounded text-ink-muted hover:bg-sunken hover:text-ink"
                aria-label={s.common.cancel}
                onmousedown={(event) => event.preventDefault()}
                onclick={() => stopEditing(true)}
              >
                <X class="size-3.5" aria-hidden="true" />
              </button>
            {/if}
          </div>
          {#if renameError}
            <p id="label-error-{page.id}" class="mt-1 text-xs text-danger" role="alert">
              {renameError}
            </p>
          {/if}
        </form>
      {:else if readonly}
        <p class="truncate text-sm font-medium text-ink" title={page.label}>{page.label}</p>
      {:else}
        <button
          bind:this={labelButton}
          type="button"
          class="-mx-1 flex max-w-full items-center gap-1 rounded px-1 text-left text-sm font-medium text-ink hover:bg-sunken"
          onclick={startEditing}
          title={t.card.rename(page.label)}
          aria-label={t.card.rename(page.label)}
        >
          <span class="truncate">{page.label}</span>
          <Pencil
            class="size-3 shrink-0 text-ink-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
            aria-hidden="true"
          />
        </button>
      {/if}
      {#if meta}
        <p class="mt-0.5 truncate text-xs text-ink-muted tabular-nums">{meta}</p>
      {/if}
      {#if text}
        <p class="mt-0.5 truncate text-xs text-ink-muted">{text}</p>
      {:else if references}
        <p class="mt-0.5 truncate text-xs text-ink-muted" title={t.card.referencedTitle}>
          {references}
        </p>
      {/if}
    </div>

    {#if !readonly}
      <RecordActions actions={menu} label={t.card.menu(page.label)} onaction={act} class="gap-0" />
    {/if}
  </div>
</article>
