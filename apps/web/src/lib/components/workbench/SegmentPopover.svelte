<script lang="ts">
  /**
   * Setting the segment that begins at a word, in a small
   * popover at the word: the label (the one shown, else the one after the
   * previous start), the work (that of the segment before, else the one
   * chosen last in this visit, else the first the text is assigned to, else
   * none, and Set waits for one to be chosen), and
   * the two other answers, "unassigned from here" and "remove this start".
   * Asked for the lines of a selection, it gives each of them a segment at
   * its first word, the labels counting on from the one given, as Number
   * Lines does. It stands at the word, kept within the visible text.
   */
  import { untrack } from 'svelte';
  import { Popover } from 'bits-ui';
  import { nextLabel, parseLabel, segmentStartOf, type Id } from '@varians/core';
  import { Button, Field, Input, toasts } from '$lib/components/ui';
  import { labelSequence, numberingOps } from '$lib/workbench/numbering';
  import { otherRuns, partFor, proposeLabel, segmentOp } from '$lib/workbench/segments';
  import { workbench as t } from '$lib/strings/workbench';
  import WorkField from './WorkField.svelte';
  import type { Workbench } from './workbench.svelte';

  interface Props {
    wb: Workbench;
    /**
     * The word asked about, and the first word of each line where several
     * selected lines are asked about; null when closed.
     */
    request: { tokenId: Id; current: string | null; lines?: Id[] } | null;
    /** Where the editor's words are, to anchor the popover at the word. */
    root: HTMLElement | undefined;
    onclose: () => void;
  }

  let { wb, request, root, onclose }: Props = $props();

  let label = $state('');
  let workId = $state('');
  let part = $state<number | null>(null);
  let error = $state<string | null>(null);
  let busy = $state(false);
  /** True while a work just chosen is being learnt: Set waits for its scheme. */
  let loadingWork = $state(false);
  let anchor = $state<HTMLElement | { getBoundingClientRect: () => DOMRect } | null>(null);

  const open = $derived(request !== null);
  /** The first word of each selected line, where several are asked about. */
  const lines = $derived(request?.lines && request.lines.length > 1 ? request.lines : null);
  const token = $derived(
    request ? wb.stream.items.find((i) => i.id === request.tokenId) : undefined,
  );
  const hasStart = $derived(token ? Boolean(segmentStartOf(token)) : false);
  const scheme = $derived(workId ? wb.schemeOf(workId) : undefined);
  const example = $derived(
    scheme
      ? scheme.levels
          .map((l, i) => (i === 0 ? '' : l.separator) + (l.type === 'number' ? '1' : 'a'))
          .join('')
      : '',
  );
  /** The segment the label names, when the workbench knows it already: for the part number. */
  const known = $derived(
    Object.entries(wb.segments).find(
      ([, s]) => s.workId === workId && s.label === label.trim(),
    )?.[0] ?? null,
  );
  const elsewhere = $derived(
    known && request && !lines ? otherRuns(wb.stream, known, request.tokenId).length > 0 : false,
  );
  /** The labels the selected lines get, from the one typed, where it is one of the work's. */
  const sequence = $derived.by(() => {
    const first = label.trim();
    if (!lines || !scheme || !first || !parseLabel(scheme, first)) return [];
    return labelSequence(first, lines.length, (l) => nextLabel(scheme, l));
  });
  const linesHint = $derived(
    lines
      ? sequence.length
        ? t.segment.linesHint(lines.length, sequence[0]!, sequence[sequence.length - 1]!)
        : t.segment.linesHintStart(lines.length)
      : undefined,
  );

  // Fill the form when a word is asked about (and only then: later edits leave what is typed alone).
  $effect(() => {
    const asked = request;
    if (!asked) return;
    untrack(() => {
      const proposal = proposeLabel(wb.stream, asked.tokenId, wb.segments, wb.schemeOf);
      label = proposal.label;
      workId = proposal.workId ?? wb.workId ?? wb.works[0]?.id ?? '';
      error = null;
      busy = false;
      part = null;
      anchor = findAnchor(asked.tokenId);
    });
  });

  $effect(() => {
    if (known && request && elsewhere && part === null)
      part = partFor(wb.stream, known, request.tokenId) ?? null;
  });

  /**
   * Where the popover stands: the word, kept within the part of the text that
   * is in view, so that a word scrolled out of sight (the first of a long
   * selection) does not carry the popover off the screen.
   */
  function findAnchor(tokenId: Id) {
    const element = root?.querySelector<HTMLElement>(`[data-token="${CSS.escape(tokenId)}"]`);
    if (element)
      return {
        contextElement: element,
        getBoundingClientRect: () => withinView(element.getBoundingClientRect()),
      };
    const rect = wb.api?.selectionRect();
    if (rect)
      return {
        getBoundingClientRect: () =>
          withinView(
            new DOMRect(rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top),
          ),
      };
    // Nothing to stand at: the top of the text in view.
    return {
      getBoundingClientRect: () => {
        const area = root?.getBoundingClientRect();
        return withinView(new DOMRect(area?.left ?? 0, -1, 0, 0));
      },
    };
  }

  /** A rectangle moved, where it lies outside it, to the edge of the text in view. */
  function withinView(rect: DOMRect): DOMRect {
    const area = root?.getBoundingClientRect();
    const top = Math.max(area?.top ?? 0, 0);
    const bottom = Math.min(area?.bottom ?? window.innerHeight, window.innerHeight);
    if (rect.bottom < top) return new DOMRect(rect.left, top, rect.width, 0);
    if (rect.top > bottom) return new DOMRect(rect.left, bottom, rect.width, 0);
    return rect;
  }

  function close() {
    onclose();
    queueMicrotask(() => wb.api?.focus());
  }

  async function submit(event: Event) {
    event.preventDefault();
    if (!request || busy) return;
    const text = label.trim();
    if (!text || !workId || loadingWork) return;
    if (!scheme || !parseLabel(scheme, text)) {
      error = t.segment.invalid(text);
      return;
    }
    if (lines) {
      const labels = labelSequence(text, lines.length, (l) => nextLabel(scheme, l));
      busy = true;
      const resolved = await wb.resolveLabels(workId, labels);
      busy = false;
      if (!resolved.ok) {
        error = resolved.message || t.segment.failed;
        return;
      }
      wb.workId = workId;
      wb.apply(numberingOps(lines, resolved.ids));
      if (labels.length < lines.length)
        toasts.info(t.numbering.stopped(labels[labels.length - 1]!));
      close();
      return;
    }
    busy = true;
    const resolved = await wb.resolveLabels(workId, [text]);
    busy = false;
    if (!resolved.ok) {
      error = resolved.message || t.segment.failed;
      return;
    }
    wb.workId = workId;
    const segmentId = resolved.ids[0]!;
    const number =
      elsewhere && part !== null ? part : partFor(wb.stream, segmentId, request.tokenId);
    wb.apply([segmentOp(request.tokenId, segmentId, number)]);
    close();
  }

  function unassign() {
    if (!request) return;
    wb.apply([segmentOp(request.tokenId, null)]);
    close();
  }

  function remove() {
    if (!request) return;
    wb.apply([segmentOp(request.tokenId, undefined)]);
    close();
  }
</script>

<Popover.Root
  {open}
  onOpenChange={(next) => {
    if (!next) close();
  }}
>
  <Popover.Portal>
    <Popover.Content
      customAnchor={anchor}
      side="bottom"
      align="start"
      sideOffset={8}
      onCloseAutoFocus={(event) => event.preventDefault()}
      class="z-50 w-80 rounded-md border border-line bg-surface p-4 font-sans text-sm text-ink shadow-pop outline-none animate-fade-in"
    >
      <form class="flex flex-col gap-3" onsubmit={submit} aria-label={t.segment.title}>
        <p class="font-medium">{t.segment.title}</p>
        <Field
          label={t.segment.label}
          hint={linesHint ?? (example ? t.segment.hint(example) : undefined)}
          {error}
        >
          {#snippet children(control)}
            <Input
              {...control}
              bind:value={label}
              autocomplete="off"
              spellcheck="false"
              class="font-serif"
            />
          {/snippet}
        </Field>
        <WorkField {wb} bind:value={workId} bind:loading={loadingWork} />
        {#if elsewhere}
          <Field label={t.segment.part} hint={t.segment.partHint(part ?? 2)}>
            {#snippet children(control)}
              <Input {...control} type="number" min="1" bind:value={part} class="w-20" />
            {/snippet}
          </Field>
        {/if}
        <div class="flex flex-wrap items-center gap-2">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            loading={busy || loadingWork}
            disabled={!label.trim() || !workId || loadingWork}>{t.segment.set}</Button
          >
          <Button size="sm" variant="ghost" onclick={close}>{t.segment.cancel}</Button>
        </div>
        <div class="flex flex-col items-start gap-1 border-t border-line pt-2">
          <button type="button" class="text-accent hover:underline" onclick={unassign}>
            {t.segment.unassign}
          </button>
          {#if hasStart}
            <button type="button" class="text-danger hover:underline" onclick={remove}
              >{t.segment.remove}</button
            >
          {/if}
        </div>
      </form>
    </Popover.Content>
  </Popover.Portal>
</Popover.Root>
