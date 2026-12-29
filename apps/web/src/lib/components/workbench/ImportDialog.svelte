<script lang="ts">
  /**
   * Import: TEI by file, URL or CTS URN with the
   * structure mapped onto the work's scheme; plain text with its numbering;
   * Leiden notation; PAGE XML or ALTO with pages and zones. Every import is
   * one change in the history; what is pending is saved first.
   */
  import type { SubmitFunction } from '@sveltejs/kit';
  import { enhance } from '$app/forms';
  import {
    detectNumbering,
    nextLabel,
    numberLines,
    parseLabel,
    proposeContinuing,
    startOfMargin,
  } from '@varians/core';
  import { untrack } from 'svelte';
  import { keepWithLines, labelsThere, proposeFirstLabel } from '$lib/workbench/importing';
  import { UNPLACED } from '$lib/workbench/pages';
  import {
    Button,
    buttonClasses,
    Checkbox,
    Dialog,
    Field,
    Input,
    Notice,
    Select,
    Spinner,
    TabPanel,
    Tabs,
    Textarea,
    toasts,
  } from '$lib/components/ui';
  import { workbench as t } from '$lib/strings/workbench';
  import ImportLines from './ImportLines.svelte';
  import WorkField from './WorkField.svelte';
  import type { Workbench } from './workbench.svelte';

  interface Props {
    wb: Workbench;
    open: boolean;
  }

  let { wb, open = $bindable(false) }: Props = $props();

  interface TeiPreviewData {
    units: { unit: string; count: number; example: string }[];
    mapping: Record<string, string>;
    resolved: number;
    unresolved: number;
    examples: string[];
    words: number;
    pageBreaks: number;
    title: string | null;
    warnings: string[];
  }

  let tab = $state('tei');
  let replace = $state(false);
  /** Where text without pages of its own goes: Staging, to be moved to its pages from there, or the page shown. */
  let placement = $state<string>(UNPLACED);
  const placements = $derived([
    { value: UNPLACED, label: t.importer.placementUnplaced },
    ...(wb.onPage && wb.page
      ? [{ value: wb.page, label: t.importer.placementPage(wb.pageLabel) }]
      : []),
  ]);
  $effect(() => {
    if (!placements.some((p) => p.value === placement)) placement = UNPLACED;
  });
  /** Where a transcript of this witness was made, to be recorded with the transcription's sources. A text to start from has no source. */
  let source = $state('');
  let workId = $state('');
  /** True while a work just chosen is being learnt; the buttons wait for it. */
  let loadingWork = $state(false);
  let busy = $state(false);
  let error = $state<string | null>(null);
  let done = $state<{ summary: string; warnings: string[] } | null>(null);

  // TEI
  let teiForm = $state<HTMLFormElement>();
  let teiPreviewButton = $state<HTMLButtonElement>();
  let teiSource = $state('');
  let teiFiles = $state<FileList | undefined>();
  /** What the TEI file is: a text to start from, or a transcript of this witness. Nothing is read before it is said. */
  let teiAs = $state<'' | 'text' | 'transcript'>('');
  /** Plain text is a text to start from; the other formats are transcripts of the witness. */
  const transcript = $derived(
    tab === 'leiden' || tab === 'layout' || (tab === 'tei' && teiAs === 'transcript'),
  );
  let preview = $state.raw<TeiPreviewData | null>(null);
  let mapping = $state<Record<string, string>>({});

  // Plain text
  let text = $state('');
  let pattern = $state('');
  let startLabel = $state('');
  let paragraphs = $state(false);
  let hyphenJoins = $state(true);
  /** With every line a segment: a verse may run over several lines, as where it is divided between speakers. */
  let overLines = $state(false);
  /** What was said by hand of a line, by its place in the text: that it goes on with the one above, or does not. */
  let said = $state.raw<ReadonlyMap<number, boolean>>(new Map());
  const patterns = $derived(text.trim() ? detectNumbering(text) : []);

  // Leiden
  let leiden = $state('');

  // PAGE and ALTO
  let layoutFiles = $state<FileList | undefined>();

  const levels = $derived(wb.works.find((w) => w.id === workId)?.levels ?? []);
  const empty = $derived(wb.stream.items.length === 0);

  $effect(() => {
    if (!open) return;
    workId = wb.workId ?? wb.works[0]?.id ?? '';
    placement = UNPLACED;
    error = null;
    done = null;
    busy = false;
  });

  // Offer the best numbering found, and keep the choice while it is still found.
  $effect(() => {
    if (pattern && !patterns.some((p) => p.kind === pattern)) pattern = patterns[0]?.kind ?? '';
    else if (!pattern && patterns.length) pattern = patterns[0]!.kind;
  });

  const scheme = $derived(wb.schemeOf(workId));

  /** The first label proposed: by the numbers in the margin where there are any, else by what is in the transcript. */
  const proposed = $derived.by(() => {
    const margin = patterns.find((p) => p.kind === 'margin-every-n');
    if (pattern === 'margin-every-n' && margin) return startOfMargin(text, margin) ?? '';
    return proposeFirstLabel(
      wb.stream,
      { place: placement, replace, pageOrder: wb.pageOrder },
      workId,
      wb.segments,
      scheme,
    );
  });

  // It is proposed anew when the window opens and when where the text goes is changed, whatever was typed before.
  $effect(() => {
    void placement;
    void replace;
    void workId;
    void pattern;
    if (open) startLabel = proposed;
  });

  // What was said of a line stays with it when the text is changed around it.
  let saidOf = '';
  $effect(() => {
    const now = text;
    untrack(() => (said = keepWithLines(said, saidOf, now)));
    saidOf = now;
  });

  /** The lines that go on with the one above: those proposed, but for what was said of them by hand. */
  const continuing = $derived.by(() => {
    if (!overLines || pattern !== 'every-line') return [];
    const all = new Set(proposeContinuing(text));
    for (const [line, continues] of said) {
      if (continues) all.add(line);
      else all.delete(line);
    }
    return [...all];
  });

  /** The lines as the import will number them; without labels where no work, or no label of the work, is given. */
  const numbered = $derived.by(() => {
    if (pattern !== 'every-line') return [];
    const given = startLabel.trim();
    const start = scheme && parseLabel(scheme, given) ? given : undefined;
    return numberLines(text, {
      ...(start === undefined ? {} : { startLabel: start }),
      nextLabel: (label) => (scheme ? nextLabel(scheme, label) : null),
      continuing,
    });
  });
  const beginning = $derived(numbered.filter((line) => !line.continues).length);
  const labels = $derived(numbered.flatMap((line) => (line.label === null ? [] : [line.label])));
  const there = $derived(
    replace || !workId ? [] : labelsThere(labels, wb.stream, workId, wb.segments),
  );

  // A new source needs a new reading.
  $effect(() => {
    void teiSource;
    void teiFiles;
    void workId;
    void teiAs;
    preview = null;
  });

  async function loadInto(files: FileList | null, set: (value: string) => void) {
    const file = files?.[0];
    if (file) set(await file.text());
  }

  /** Save what is pending, then send the form against the version the server has. */
  const submit: SubmitFunction = async ({ formData, action, cancel }) => {
    error = null;
    done = null;
    const isPreview = action.search.includes('teiPreview');
    if (!isPreview) {
      busy = true;
      await wb.flush();
      if (wb.pending > 0 || wb.saveError) {
        busy = false;
        error = wb.saveError ?? t.importer.conflict;
        cancel();
        return;
      }
    }
    formData.set('fromVersion', String(wb.version));
    formData.set('workId', workId);
    formData.set('replace', replace && !empty ? 'true' : 'false');
    formData.set('placement', placement);
    if (!isPreview && transcript) formData.set('source', source);
    if (action.search.includes('Tei') || isPreview) formData.set('as', teiAs);
    // Before the first reading the server proposes the mapping; afterwards it is the one chosen here.
    if ((action.search.includes('Tei') || isPreview) && preview)
      formData.set('mapping', JSON.stringify(mapping));
    busy = true;
    return async ({ result }) => {
      busy = false;
      if (result.type === 'success') {
        const data = result.data as {
          teiPreview?: TeiPreviewData;
          imported?: Parameters<Workbench['applyImport']>[0] & {
            outcome: {
              segments: number;
              pagesMatched: number;
              pagesCreated: number;
              zones: number;
              unplaced: number;
              warnings: string[];
            };
          };
        };
        if (data.teiPreview) {
          preview = data.teiPreview;
          mapping = { ...data.teiPreview.mapping };
          for (const unit of data.teiPreview.units)
            if (!(unit.unit in mapping)) mapping[unit.unit] = '';
          return;
        }
        if (data.imported) {
          wb.applyImport(data.imported);
          if (workId) wb.workId = workId;
          const summary = t.importer.summary(data.imported.outcome);
          done = { summary: summary || t.importer.done, warnings: data.imported.outcome.warnings };
          toasts.success(summary ? `${t.importer.done} ${summary}.` : t.importer.done);
          preview = null;
          text = '';
          leiden = '';
          replace = false;
          if (done.warnings.length === 0) open = false;
        }
      } else if (result.type === 'failure') {
        const data = result.data as { message?: string; conflict?: boolean } | undefined;
        error = data?.message ?? t.importer.failed('');
        if (data?.conflict) await wb.reload();
      } else if (result.type === 'error') {
        error = t.importer.failed(result.error?.message ?? '');
      }
    };
  };

  function remap(unit: string, level: string) {
    mapping = { ...mapping, [unit]: level };
    if (teiPreviewButton) teiForm?.requestSubmit(teiPreviewButton);
  }

  const uid = $props.id();
  const formOf = (panel: string) => `import-${panel}-${uid}`;

  /** The tab shown has what its import needs. */
  const ready = $derived.by(() => {
    if (busy) return false;
    if (tab === 'tei') return !loadingWork && !!preview;
    if (tab === 'text') return !loadingWork && !!text.trim();
    if (tab === 'leiden') return !!leiden.trim();
    return !!layoutFiles?.length;
  });

  const tabs = [
    { value: 'tei', label: t.importer.tabs.tei },
    { value: 'text', label: t.importer.tabs.text },
    { value: 'leiden', label: t.importer.tabs.leiden },
    { value: 'layout', label: t.importer.tabs.layout },
  ];
</script>

{#snippet common(panel: string)}
  {#if tab !== 'leiden' && tab !== 'layout'}
    <WorkField {wb} bind:value={workId} bind:loading={loadingWork} none={t.importer.noWork} />
  {/if}
  {#if wb.pages.length > 0 && tab !== 'layout'}
    <Field
      label={t.importer.placement}
      hint={tab === 'tei' && teiAs === 'transcript'
        ? t.importer.placementTei
        : placement === UNPLACED
          ? t.importer.placementHint
          : undefined}
    >
      {#snippet children(control)}
        <Select {...control} bind:value={placement} options={placements} />
      {/snippet}
    </Field>
  {/if}
  {#if !empty}
    <Checkbox bind:checked={replace} hint={t.importer.replaceHint}>{t.importer.replace}</Checkbox>
  {/if}
  {#if transcript}
    <Field label={t.importer.source} hint={t.importer.sourceHint}>
      {#snippet children(control)}
        <Input {...control} bind:value={source} maxlength={1000} />
      {/snippet}
    </Field>
  {/if}
{/snippet}

{#snippet outcome()}
  {#if error}<Notice kind="error" class="w-full">{error}</Notice>{/if}
  {#if done}
    <Notice kind="success" title={done.summary} class="max-h-40 w-full overflow-y-auto">
      {#if done.warnings.length}
        <p class="font-medium">{t.importer.warnings}</p>
        <ul class="mt-1 list-disc pl-5">
          {#each done.warnings as warning, i (i)}<li>{warning}</li>{/each}
        </ul>
      {/if}
    </Notice>
  {/if}
{/snippet}

<Dialog bind:open title={t.importer.title} description={t.importer.description} size="lg">
  <Tabs {tabs} bind:value={tab} label={t.importer.title}>
    <TabPanel value="tei">
      <form
        bind:this={teiForm}
        id={formOf('tei')}
        method="post"
        action="?/importTei"
        enctype="multipart/form-data"
        use:enhance={submit}
        class="flex flex-col gap-4"
      >
        <div class="grid gap-4 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
          <Field label={t.importer.file}>
            {#snippet children(control)}
              <input
                {...control}
                type="file"
                name="file"
                accept=".xml,.tei,application/xml,text/xml"
                bind:files={teiFiles}
                class="text-sm text-ink-soft file:mr-3 file:h-8 file:cursor-pointer file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:text-sm file:font-medium file:text-ink hover:file:bg-sunken"
              />
            {/snippet}
          </Field>
          <span class="pb-2 text-center text-xs text-ink-muted">{t.importer.or}</span>
          <Field label={t.importer.tei.source}>
            {#snippet children(control)}
              <Input {...control} name="source" bind:value={teiSource} autocomplete="off" />
            {/snippet}
          </Field>
        </div>
        <p class="-mt-2 text-xs text-ink-soft">{t.importer.tei.sourceHint}</p>
        <fieldset class="flex flex-col gap-2">
          <legend class="mb-1 text-sm font-medium text-ink">{t.importer.kind}</legend>
          {#each [{ value: 'text', label: t.importer.kindText, hint: t.importer.kindTextHint }, { value: 'transcript', label: t.importer.kindTranscript, hint: t.importer.kindTranscriptHint }] as const as kind (kind.value)}
            <label class="flex items-start gap-2 text-sm">
              <input type="radio" class="mt-1" value={kind.value} bind:group={teiAs} />
              <span>
                <span class="text-ink">{kind.label}</span>
                <span class="block text-xs text-ink-soft">{kind.hint}</span>
              </span>
            </label>
          {/each}
        </fieldset>
        {@render common('tei')}
        <div>
          <button
            type="submit"
            class={buttonClasses('secondary', 'sm')}
            formaction="?/teiPreview"
            bind:this={teiPreviewButton}
            disabled={busy || loadingWork || !teiAs || (!teiSource.trim() && !teiFiles?.length)}
          >
            {#if busy && !preview}<Spinner size="sm" />{t.importer.tei.reading}{:else}{t.importer
                .tei.preview}{/if}
          </button>
        </div>
        {#if preview}
          <div class="flex flex-col gap-3 rounded-md border border-line p-3">
            <p class="text-sm text-ink-soft">
              {[
                preview.title ? t.importer.tei.titleFound(preview.title) : null,
                t.importer.tei.words(preview.words),
                t.importer.tei.pageBreaks(preview.pageBreaks),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {#if preview.units.length && levels.length}
              <table class="w-full text-sm">
                <caption class="mb-1 text-left text-xs font-medium text-ink-soft"
                  >{t.importer.tei.structure}</caption
                >
                <thead class="text-left text-xs text-ink-muted">
                  <tr>
                    <th class="py-1 font-medium">{t.importer.tei.unit}</th>
                    <th class="py-1 font-medium">{t.importer.tei.count}</th>
                    <th class="py-1 font-medium">{t.importer.tei.example}</th>
                    <th class="py-1 font-medium">{t.importer.tei.level}</th>
                  </tr>
                </thead>
                <tbody>
                  {#each preview.units as unit (unit.unit)}
                    <tr class="border-t border-line">
                      <td class="py-1 font-mono text-xs">{unit.unit}</td>
                      <td class="py-1">{unit.count}</td>
                      <td class="py-1 font-serif">{unit.example}</td>
                      <td class="py-1">
                        <select
                          class="h-8 rounded-md border border-line bg-surface px-2 text-sm"
                          aria-label={`${t.importer.tei.level}: ${unit.unit}`}
                          value={mapping[unit.unit] ?? ''}
                          onchange={(event) => remap(unit.unit, event.currentTarget.value)}
                        >
                          <option value="">{t.importer.tei.ignore}</option>
                          {#each levels as level (level.key)}
                            <option value={level.key}>{level.label}</option>
                          {/each}
                        </select>
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
              <p class="text-sm">
                {t.importer.tei.resolved(
                  preview.resolved,
                  preview.resolved + preview.unresolved,
                )}{#if preview.examples.length}, {t.importer.tei.examples(
                    preview.examples.join(', '),
                  )}{/if}
              </p>
            {/if}
            {#if preview.warnings.length}
              <ul class="list-disc pl-5 text-xs text-ink-soft">
                {#each preview.warnings.slice(0, 8) as warning, i (i)}<li>{warning}</li>{/each}
              </ul>
            {/if}
          </div>
        {/if}
      </form>
    </TabPanel>

    <TabPanel value="text">
      <form
        id={formOf('text')}
        method="post"
        action="?/importText"
        use:enhance={submit}
        class="flex flex-col gap-4"
      >
        <Field label={t.importer.text.text}>
          {#snippet children(control)}
            <Textarea {...control} name="text" rows={8} serif bind:value={text} />
          {/snippet}
        </Field>
        <input
          type="file"
          accept=".txt,text/plain"
          class="text-sm text-ink-soft file:mr-3 file:h-8 file:cursor-pointer file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:text-sm file:font-medium file:text-ink hover:file:bg-sunken"
          aria-label={t.importer.file}
          onchange={(e) => loadInto(e.currentTarget.files, (v) => (text = v))}
        />
        <fieldset class="flex flex-col gap-1.5">
          <legend class="mb-1 text-sm font-medium">{t.importer.text.numbering}</legend>
          <label class="flex items-center gap-2 text-sm">
            <input type="radio" name="pattern" value="" bind:group={pattern} />
            {t.importer.text.none}
          </label>
          {#each patterns as option (option.kind)}
            <label class="flex items-baseline gap-2 text-sm">
              <input type="radio" name="pattern" value={option.kind} bind:group={pattern} />
              <span>{t.importer.text.kinds[option.kind] ?? option.kind}</span>
              <span class="text-xs text-ink-soft">
                {#if option.kind === 'every-line' && pattern === 'every-line'}
                  {t.importer.text.lines(beginning, labels)}
                {:else}
                  {t.importer.text.matches(option.matches, option.sample)}
                {/if}
              </span>
            </label>
            {#if option.kind === 'every-line' && there.length}
              <p class="pl-6 text-xs text-warning" role="status">{t.importer.text.there(there)}</p>
            {/if}
          {/each}
        </fieldset>
        {#if pattern === 'every-line'}
          <Checkbox bind:checked={overLines} hint={t.importer.text.overLinesHint}
            >{t.importer.text.overLines}</Checkbox
          >
          {#if overLines}
            <div class="flex flex-col gap-1">
              <ImportLines
                lines={numbered}
                ontoggle={(line, continues) => (said = new Map(said).set(line, continues))}
              />
              <p class="text-xs text-ink-soft" role="status">
                {t.importer.text.segments(beginning, labels)}
              </p>
            </div>
          {/if}
          <input type="hidden" name="continuing" value={continuing.join(' ')} />
        {/if}
        {#if pattern === 'every-line' || pattern === 'margin-every-n'}
          <Field label={t.importer.text.start} hint={t.importer.text.startHint}>
            {#snippet children(control)}
              <Input
                {...control}
                name="startLabel"
                bind:value={startLabel}
                autocomplete="off"
                class="w-40 font-serif"
              />
            {/snippet}
          </Field>
        {/if}
        <div class="flex flex-wrap gap-x-6 gap-y-2">
          <Checkbox name="paragraphs" bind:checked={paragraphs}
            >{t.importer.text.paragraphs}</Checkbox
          >
          <Checkbox name="hyphenJoins" bind:checked={hyphenJoins}
            >{t.importer.text.hyphens}</Checkbox
          >
        </div>
        {@render common('text')}
      </form>
    </TabPanel>

    <TabPanel value="leiden">
      <form
        id={formOf('leiden')}
        method="post"
        action="?/importLeiden"
        use:enhance={submit}
        class="flex flex-col gap-4"
      >
        <Field label={t.importer.leiden.text} hint={t.importer.leiden.hint}>
          {#snippet children(control)}
            <Textarea {...control} name="text" rows={8} serif bind:value={leiden} />
          {/snippet}
        </Field>
        <input
          type="file"
          accept=".txt,text/plain"
          class="text-sm text-ink-soft file:mr-3 file:h-8 file:cursor-pointer file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:text-sm file:font-medium file:text-ink hover:file:bg-sunken"
          aria-label={t.importer.file}
          onchange={(e) => loadInto(e.currentTarget.files, (v) => (leiden = v))}
        />
        {@render common('leiden')}
      </form>
    </TabPanel>

    <TabPanel value="layout">
      <form
        id={formOf('layout')}
        method="post"
        action="?/importLayout"
        enctype="multipart/form-data"
        use:enhance={submit}
        class="flex flex-col gap-4"
      >
        <Field label={t.importer.layout.file} hint={t.importer.layout.hint}>
          {#snippet children(control)}
            <input
              {...control}
              type="file"
              name="file"
              accept=".xml,application/xml,text/xml"
              bind:files={layoutFiles}
              class="text-sm text-ink-soft file:mr-3 file:h-8 file:cursor-pointer file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:text-sm file:font-medium file:text-ink hover:file:bg-sunken"
            />
          {/snippet}
        </Field>
        <p class="text-xs text-ink-soft">
          {wb.canMaintainWitness ? t.importer.layout.createPages : t.importer.layout.noCreatePages}
        </p>
        {@render common('layout')}
      </form>
    </TabPanel>
  </Tabs>
  <!-- One foot for the forms of all the tabs, which stays in view however long the form is. -->
  {#snippet footer()}
    {@render outcome()}
    <Button variant="ghost" onclick={() => (open = false)}>{t.importer.cancel}</Button>
    <Button
      type="submit"
      form={formOf(tab)}
      variant="primary"
      loading={busy && (tab !== 'tei' || !!preview)}
      disabled={!ready}>{t.importer.run}</Button
    >
  {/snippet}
</Dialog>
