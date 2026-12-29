<script lang="ts">
  /**
   * The pages of a witness in order, as cards, and what can be done to one
   * of them: open it, rename it, move it, give it an image or take its image,
   * move its image to another page, change the image's properties, remove
   * it. An image is also moved by dragging it from one card to another.
   * Every change goes to a form action of the witness's pages screen
   * (`base` names it from elsewhere) and is followed by `onchanged`, which
   * loads the list again. Above the cards a slider sets how wide they are,
   * which the browser remembers, and on the pages screen a list beside it
   * goes to the card of a page. Read only, the grid only shows the pages and
   * opens them.
   */
  import { onMount } from 'svelte';
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { PaneSize } from '$lib/layout/pane-size.svelte';
  import { Button, ConfirmDialog, Dialog, Field, Input, Select, toasts } from '$lib/components/ui';
  import { s } from '$lib/strings';
  import { pageStrings as t } from '$lib/strings/pages';
  import { followingLabel } from './labels';
  import { actionUrl, failureMessage, megabytes, postAction, uploadToAction } from './client';
  import { isImageFile } from './files';
  import PageCard, { type CardBusy } from './PageCard.svelte';
  import PageImageDialog, { type ImageChoice, type ImageRequest } from './PageImageDialog.svelte';
  import PageViewerDialog from './PageViewerDialog.svelte';
  import RightsFields from './RightsFields.svelte';
  import { inheritedChoice } from './rights';
  import type { PageView } from './types';

  interface Props {
    pages: PageView[];
    maxUploadBytes: number;
    /** Nothing may be changed. */
    readonly?: boolean;
    /** The id of the page shown in the text, marked on its card. */
    current?: string | null;
    /** The list Go to Page beside the slider, for a screen that has no chooser of pages of its own. */
    chooser?: boolean;
    /** The pages screen whose form actions receive the changes; the current page when empty. */
    base?: string;
    /** After a change: load the list again. */
    onchanged?: () => Promise<void> | void;
    /**
     * What a click on a card does. Absent, a page with an image opens in the
     * viewer and a page without one asks for an image.
     */
    onopen?: (page: PageView) => void;
    /** In the workbench: what each card says of the page's text in the transcript shown, in place of what refers to it. */
    textOf?: (page: PageView) => string;
    /** Several image files were dropped on one card: the caller offers to add them, beginning with that page. */
    onbulk?: (page: PageView, files: File[]) => void;
  }

  let {
    pages,
    maxUploadBytes,
    readonly = false,
    current = null,
    chooser = false,
    base = '',
    onchanged = invalidateAll,
    onopen,
    textOf,
    onbulk,
  }: Props = $props();

  // How wide the cards are at least, from 6rem to 24rem; kept in the browser like the workbench's panes.
  const REM = 16;
  const cardWidth = new PaneSize('pages.cards', {
    min: 6 * REM,
    max: 24 * REM,
    fallback: 9.5 * REM,
  });
  onMount(() => cardWidth.restore());

  // Going to a page

  let list = $state<HTMLElement | null>(null);
  /** The page chosen in the list, as long as its card is in view: then the same page can be chosen again. */
  let gone = $state('');
  const cardOf = (id: string) => list?.querySelector(`[data-page-id="${id}"]`) ?? null;

  function goTo(id: string) {
    gone = id;
    cardOf(id)?.scrollIntoView({ block: 'center' });
  }

  function scrolled() {
    if (!gone) return;
    const box = cardOf(gone)?.getBoundingClientRect();
    if (!box || box.bottom < 0 || box.top > window.innerHeight) gone = '';
  }

  const viewable = $derived(pages.filter((p) => p.source));
  let viewing = $state<string | null>(null);
  let busy = $state<Record<string, CardBusy>>({});

  function succeeded(data: unknown) {
    const message = (data as { message?: string } | undefined)?.message;
    if (message) toasts.success(message);
  }

  function view(page: PageView) {
    if (page.source) viewing = page.id;
  }

  function open(page: PageView) {
    if (onopen) onopen(page);
    else if (page.source) view(page);
    else if (!readonly) requestImage(page, null);
  }

  // Moving up and down

  async function move(page: PageView, to: number) {
    busy[page.id] = { kind: 'working' };
    const result = await postAction('move', { pageId: page.id, to: String(to) }, base);
    if (result.type === 'success') {
      await onchanged();
      succeeded(result.data);
    } else {
      toasts.error(failureMessage(result));
    }
    delete busy[page.id];
  }

  // Moving to a position

  let moving = $state<PageView | null>(null);
  let moveTo = $state('');
  let moveError = $state<string | null>(null);
  let moveSubmitting = $state(false);

  function openMove(page: PageView) {
    moving = page;
    moveTo = String(page.index);
    moveError = null;
  }

  // Images

  /** A page waiting for its image to be chosen, or for the word on its zones. */
  let imageRequest = $state<ImageRequest | null>(null);

  /**
   * Give a page an image. A file dropped on it goes straight up unless zones
   * drawn on its present image are at stake; otherwise the dialog asks for
   * the file, or says what becomes of the zones, or both.
   */
  function requestImage(page: PageView, file: File | null) {
    if (file && !(page.imageKind && page.zones > 0)) {
      void sendImage(page, { file });
      return;
    }
    imageRequest = {
      id: page.id,
      label: page.label,
      imageKind: page.imageKind,
      zones: page.zones,
      file,
    };
  }

  /** Image files dropped on a card: one is its image; several are for it and the pages after it. */
  function dropFiles(page: PageView, files: File[]) {
    if (files.length > 1 && onbulk) onbulk(page, files);
    else requestImage(page, files[0]!);
  }

  async function sendImage(page: Pick<PageView, 'id'>, choice: ImageChoice) {
    const { file } = choice;
    if (!isImageFile(file)) {
      toasts.error(t.upload.notImage);
      return;
    }
    if (file.size > maxUploadBytes) {
      toasts.error(t.upload.tooLarge(megabytes(maxUploadBytes)));
      return;
    }
    const body = new FormData();
    body.append('pageId', page.id);
    body.append('file', file);
    busy[page.id] = { kind: 'uploading', progress: 0 };
    const upload = uploadToAction(
      'replaceImage',
      body,
      (fraction) => {
        busy[page.id] =
          fraction >= 1 ? { kind: 'processing' } : { kind: 'uploading', progress: fraction };
      },
      base,
    );
    const result = await upload.result;
    if (result.type === 'success') {
      await onchanged();
      succeeded(result.data);
    } else {
      toasts.error(failureMessage(result));
    }
    delete busy[page.id];
  }

  // Moving an image to another page

  let movingImage = $state<PageView | null>(null);
  let imageTarget = $state('');
  let moveImageError = $state<string | null>(null);
  let moveImageSubmitting = $state(false);

  const imageTargets = $derived(movingImage ? pages.filter((p) => p.id !== movingImage!.id) : []);
  const targetPage = $derived(imageTargets.find((p) => p.id === imageTarget) ?? null);

  /** Proposes the next page, where an image most often belongs when it sits on the wrong one; else the page before. */
  function openMoveImage(page: PageView) {
    movingImage = page;
    const at = pages.findIndex((p) => p.id === page.id);
    imageTarget = (pages[at + 1] ?? pages[at - 1])?.id ?? '';
    moveImageError = null;
  }

  // Dragging an image from one card to another

  /** The page whose image is being dragged. */
  let dragged = $state<PageView | null>(null);

  /**
   * The image of one card was dropped on another: it goes there, and the two
   * change places where that page has an image. Where zones are drawn on
   * either page the Move Image window opens filled in, since it says what
   * becomes of them, and nothing is done until it is confirmed.
   */
  function dropImage(target: PageView, fromId: string) {
    dragged = null;
    const source = pages.find((p) => p.id === fromId);
    if (!source || !source.imageKind || source.id === target.id) return;
    if (busy[source.id] || busy[target.id]) return;
    if (source.zones > 0 || target.zones > 0) {
      openMoveImage(source);
      imageTarget = target.id;
      return;
    }
    void moveImageNow(source, target);
  }

  async function moveImageNow(source: PageView, target: PageView) {
    busy[source.id] = { kind: 'working' };
    busy[target.id] = { kind: 'working' };
    const result = await postAction('moveImage', { pageId: source.id, toPageId: target.id }, base);
    if (result.type === 'success') {
      await onchanged();
      succeeded(result.data);
    } else {
      toasts.error(failureMessage(result));
    }
    delete busy[source.id];
    delete busy[target.id];
  }

  // Shifting the images from a page on

  let shifting = $state<PageView | null>(null);
  let shiftDirection = $state<'later' | 'earlier'>('later');
  let shiftError = $state<string | null>(null);
  let shiftSubmitting = $state(false);

  const shiftInfo = $derived.by(() => {
    if (!shifting) return null;
    const at = pages.findIndex((p) => p.id === shifting!.id);
    const tail = pages.slice(at);
    const before = at > 0 ? pages[at - 1]! : null;
    const last = pages[pages.length - 1]!;
    return {
      before,
      any: tail.some((p) => p.imageKind),
      adds: last.imageKind
        ? { last: last.label, next: followingLabel(last.label) ?? String(pages.length + 1) }
        : null,
      earlierProblem: !before
        ? t.shiftImages.firstPage
        : before.imageKind
          ? t.shiftImages.occupied(before.label)
          : null,
    };
  });

  function openShift(page: PageView) {
    shifting = page;
    shiftError = null;
    const at = pages.findIndex((p) => p.id === page.id);
    const before = at > 0 ? pages[at - 1] : null;
    // A run that began a page too late leaves the page before it bare: then earlier is what is wanted.
    shiftDirection = before && !before.imageKind && page.imageKind ? 'earlier' : 'later';
  }

  // The properties of a page's image: its own rights, credit line and source

  let propertiesOf = $state<PageView | null>(null);
  let rightsDraft = $state('');
  let attributionDraft = $state('');
  let sourceDraft = $state('');
  let propertiesErrors = $state<Record<string, string[] | undefined>>({});
  let propertiesSubmitting = $state(false);

  function openProperties(page: PageView) {
    propertiesOf = page;
    rightsDraft = page.rights ?? '';
    attributionDraft = page.attribution ?? '';
    sourceDraft = page.imageSource ?? '';
    propertiesErrors = {};
  }

  /** What the window says of the image itself: where it is kept, and its size. */
  function aboutImage(page: PageView): string {
    const parts = [page.imageKind === 'iiif' ? t.properties.iiif : t.properties.upload];
    if (page.width && page.height) parts.push(t.card.size(page.width, page.height));
    return parts.join(' · ');
  }

  // Taking an image away, and removing a page: each asks in the application's window.

  let unimaging = $state<PageView | null>(null);
  let removing = $state<PageView | null>(null);

  function openRemove(page: PageView) {
    removing = page;
  }

  /** Does what the window asked of the page; the refusal, if any, is shown in the window. */
  async function confirmed(action: 'removeImage' | 'remove', page: PageView | null) {
    if (!page) return null;
    const result = await postAction(action, { pageId: page.id }, base);
    if (result.type !== 'success') return failureMessage(result);
    await onchanged();
    succeeded(result.data);
    return null;
  }
</script>

<svelte:window onscroll={chooser ? scrolled : undefined} />

<!-- With the list the bar stays in view, so that one can go from page to page. -->
<div
  class={[
    'mb-3 flex flex-wrap items-center justify-end gap-2 font-sans text-xs text-ink-muted',
    chooser && 'sticky top-0 z-10 bg-page py-2',
  ]}
>
  {#if chooser}
    <label for="page-go-to">{t.goToPage}</label>
    <Select
      id="page-go-to"
      class="mr-4 w-44"
      options={[{ value: '', label: '' }, ...pages.map((p) => ({ value: p.id, label: p.label }))]}
      bind:value={() => gone, goTo}
    />
  {/if}
  <label for="page-card-width">{t.thumbnailSize}</label>
  <input
    id="page-card-width"
    type="range"
    min={cardWidth.min}
    max={cardWidth.max}
    step="8"
    value={cardWidth.value}
    oninput={(event) => cardWidth.set(Number(event.currentTarget.value))}
    class="w-32 accent-accent"
  />
</div>

<ol
  bind:this={list}
  class="grid gap-4"
  style:grid-template-columns="repeat(auto-fill, minmax(min(100%, {cardWidth.value / REM}rem), 1fr))"
  aria-label={t.gridLabel}
>
  {#each pages as page (page.id)}
    <li>
      <PageCard
        {page}
        count={pages.length}
        text={textOf ? textOf(page) : null}
        busy={busy[page.id] ?? null}
        current={page.id === (current ?? gone)}
        {readonly}
        {base}
        {onchanged}
        onopen={open}
        onview={onopen ? view : undefined}
        onmove={move}
        onmoveto={openMove}
        onreplaceimage={(p) => requestImage(p, null)}
        onmoveimage={openMoveImage}
        onshiftimages={openShift}
        onproperties={openProperties}
        onremoveimage={(p) => (unimaging = p)}
        onremove={openRemove}
        {dragged}
        onimagedrag={(p) => (dragged = p)}
        ondropfiles={dropFiles}
        ondropimage={dropImage}
      />
    </li>
  {/each}
</ol>

<PageViewerDialog pages={viewable} bind:current={viewing} />

{#if !readonly}
  <PageImageDialog
    bind:request={imageRequest}
    maxBytes={maxUploadBytes}
    onconfirm={(request, choice) => void sendImage(request, choice)}
  />

  <Dialog
    bind:open={
      () => propertiesOf !== null,
      (open) => {
        if (!open) propertiesOf = null;
      }
    }
    title={propertiesOf ? t.properties.title(propertiesOf.label) : ''}
    size="md"
  >
    {#if propertiesOf}
      {@const page = propertiesOf}
      <form
        id="properties-form"
        method="post"
        action={actionUrl('imageProperties', base)}
        novalidate
        class="flex flex-col gap-4"
        use:enhance={() => {
          propertiesSubmitting = true;
          return async ({ result }) => {
            propertiesSubmitting = false;
            if (result.type === 'success') {
              propertiesOf = null;
              await onchanged();
              succeeded(result.data);
            } else if (
              result.type === 'failure' &&
              (result.data as { errors?: Record<string, string[]> } | undefined)?.errors
            ) {
              propertiesErrors = (result.data as { errors: Record<string, string[]> }).errors;
            } else {
              propertiesOf = null;
              toasts.error(failureMessage(result));
            }
          };
        }}
      >
        <input type="hidden" name="pageId" value={page.id} />
        <p class="text-sm text-ink-soft tabular-nums" data-image-about>{aboutImage(page)}</p>
        <RightsFields
          bind:rights={rightsDraft}
          bind:attribution={attributionDraft}
          bind:source={sourceDraft}
          emptyLabel={inheritedChoice(page.inherited)}
          inheritedRights={page.inherited?.rights ?? null}
          errors={propertiesErrors}
        />
      </form>
    {/if}
    {#snippet footer()}
      <Button onclick={() => (propertiesOf = null)}>{s.common.cancel}</Button>
      <Button type="submit" form="properties-form" variant="primary" loading={propertiesSubmitting}
        >{t.properties.submit}</Button
      >
    {/snippet}
  </Dialog>

  <Dialog
    bind:open={
      () => moving !== null,
      (open) => {
        if (!open) moving = null;
      }
    }
    title={moving ? t.move.title(moving.label) : ''}
    description={t.move.description(pages.length)}
    size="sm"
  >
    {#if moving}
      {@const page = moving}
      <form
        id="move-form"
        method="post"
        action={actionUrl('move', base)}
        novalidate
        use:enhance={({ cancel }) => {
          const to = Number(moveTo);
          if (!Number.isInteger(to) || to < 1 || to > pages.length) {
            moveError = t.move.invalid(pages.length);
            cancel();
            return;
          }
          moveSubmitting = true;
          return async ({ result }) => {
            moveSubmitting = false;
            if (result.type === 'success') {
              moving = null;
              await onchanged();
              succeeded(result.data);
            } else {
              moveError = failureMessage(result);
            }
          };
        }}
      >
        <input type="hidden" name="pageId" value={page.id} />
        <Field label={t.move.position} error={moveError}>
          {#snippet children(control)}
            <Input
              {...control}
              name="to"
              type="number"
              min="1"
              max={pages.length}
              step="1"
              required
              bind:value={moveTo}
              class="w-32"
            />
          {/snippet}
        </Field>
      </form>
    {/if}
    {#snippet footer()}
      <Button onclick={() => (moving = null)}>{s.common.cancel}</Button>
      <Button type="submit" form="move-form" variant="primary" loading={moveSubmitting}
        >{t.move.submit}</Button
      >
    {/snippet}
  </Dialog>

  <Dialog
    bind:open={
      () => movingImage !== null,
      (open) => {
        if (!open) movingImage = null;
      }
    }
    title={movingImage ? t.moveImage.title(movingImage.label) : ''}
    description={t.moveImage.description}
    size="sm"
  >
    {#if movingImage}
      {@const page = movingImage}
      <form
        id="move-image-form"
        method="post"
        action={actionUrl('moveImage', base)}
        novalidate
        class="flex flex-col gap-3"
        use:enhance={({ cancel }) => {
          if (!targetPage) {
            moveImageError = t.moveImage.choose;
            cancel();
            return;
          }
          moveImageSubmitting = true;
          return async ({ result }) => {
            moveImageSubmitting = false;
            if (result.type === 'success') {
              movingImage = null;
              await onchanged();
              succeeded(result.data);
            } else {
              moveImageError = failureMessage(result);
            }
          };
        }}
      >
        <input type="hidden" name="pageId" value={page.id} />
        <Field label={t.moveImage.target} error={moveImageError}>
          {#snippet children(control)}
            <Select
              {...control}
              name="toPageId"
              bind:value={imageTarget}
              options={imageTargets.map((p) => ({
                value: p.id,
                label: p.imageKind ? t.moveImage.withImage(p.label) : p.label,
              }))}
            />
          {/snippet}
        </Field>
        {#if targetPage?.imageKind}
          <p class="text-ink-soft">{t.moveImage.swaps(targetPage.label)}</p>
        {/if}
        {#if page.zones > 0}
          <p class="text-ink-soft">{t.moveImage.zones(page.zones, page.label)}</p>
        {/if}
        {#if targetPage && targetPage.zones > 0}
          <p class="text-ink-soft">{t.moveImage.zones(targetPage.zones, targetPage.label)}</p>
        {/if}
      </form>
    {/if}
    {#snippet footer()}
      <Button onclick={() => (movingImage = null)}>{s.common.cancel}</Button>
      <Button type="submit" form="move-image-form" variant="primary" loading={moveImageSubmitting}
        >{t.moveImage.submit}</Button
      >
    {/snippet}
  </Dialog>

  <Dialog
    bind:open={
      () => shifting !== null,
      (open) => {
        if (!open) shifting = null;
      }
    }
    title={shifting ? t.shiftImages.title(shifting.label) : ''}
    description={t.shiftImages.description}
    size="md"
  >
    {#if shifting && shiftInfo}
      {@const page = shifting}
      {@const info = shiftInfo}
      <form
        id="shift-form"
        method="post"
        action={actionUrl('shiftImages', base)}
        novalidate
        class="flex flex-col gap-3"
        use:enhance={({ cancel }) => {
          const problem = !info.any
            ? t.shiftImages.nothing
            : shiftDirection === 'earlier'
              ? info.earlierProblem
              : null;
          if (problem) {
            shiftError = problem;
            cancel();
            return;
          }
          shiftSubmitting = true;
          return async ({ result }) => {
            shiftSubmitting = false;
            if (result.type === 'success') {
              shifting = null;
              await onchanged();
              succeeded(result.data);
            } else {
              shiftError = failureMessage(result);
            }
          };
        }}
      >
        <input type="hidden" name="pageId" value={page.id} />
        <fieldset class="flex flex-col gap-2.5">
          <label class="flex items-start gap-2">
            <input
              type="radio"
              name="direction"
              value="later"
              bind:group={shiftDirection}
              class="mt-1"
            />
            <span>
              <span class="font-medium text-ink">{t.shiftImages.later}</span>
              <span class="block text-ink-soft">{t.shiftImages.laterHint(page.label)}</span>
              {#if info.adds}<span class="block text-ink-soft"
                  >{t.shiftImages.laterAdds(info.adds.last, info.adds.next)}</span
                >{/if}
            </span>
          </label>
          <label class={['flex items-start gap-2', info.earlierProblem && 'opacity-60']}>
            <input
              type="radio"
              name="direction"
              value="earlier"
              bind:group={shiftDirection}
              disabled={!!info.earlierProblem}
              class="mt-1"
            />
            <span>
              <span class="font-medium text-ink">{t.shiftImages.earlier}</span>
              <span class="block text-ink-soft"
                >{info.earlierProblem ??
                  t.shiftImages.earlierHint(info.before?.label ?? '', page.label)}</span
              >
            </span>
          </label>
        </fieldset>
        <p class="text-ink-soft">{t.shiftImages.zones}</p>
        {#if shiftError || !info.any}
          <p class="text-danger" role="alert">{shiftError ?? t.shiftImages.nothing}</p>
        {/if}
      </form>
    {/if}
    {#snippet footer()}
      <Button onclick={() => (shifting = null)}>{s.common.cancel}</Button>
      <Button
        type="submit"
        form="shift-form"
        variant="primary"
        loading={shiftSubmitting}
        disabled={!shiftInfo?.any}>{t.shiftImages.submit}</Button
      >
    {/snippet}
  </Dialog>

  <ConfirmDialog
    bind:open={
      () => unimaging !== null,
      (open) => {
        if (!open) unimaging = null;
      }
    }
    title={t.removeImage.title}
    description={unimaging
      ? [
          t.removeImage.description(unimaging.label),
          ...(unimaging.zones > 0 ? [t.removeImage.zones(unimaging.zones)] : []),
        ].join(' ')
      : ''}
    confirmLabel={t.removeImage.verb}
    onconfirm={() => confirmed('removeImage', unimaging)}
  />

  <ConfirmDialog
    bind:open={
      () => removing !== null,
      (open) => {
        if (!open) removing = null;
      }
    }
    title={t.remove.title}
    description={removing
      ? t.remove.description(
          removing.label,
          removing.words,
          removing.transcriptions,
          removing.zones,
          removing.imageKind !== null,
        )
      : ''}
    confirmLabel={t.remove.verb}
    onconfirm={() => confirmed('remove', removing)}
  />
{/if}
