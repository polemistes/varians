<script lang="ts">
  /**
   * The transcription text as a CodeMirror document. The parent owns the
   * stream: every edit arrives as operations through `onops` together with
   * the stream they produce, which the parent passes back as `stream`.
   */
  import { onMount, untrack } from 'svelte';
  import type { Id, Lineation, Op, Stream } from '@varians/core';
  import type { Form } from '$lib/editor/bridge';
  import {
    VariansEditor,
    type CutRecord,
    type Direction,
    type EditorApi,
  } from '$lib/editor/editor';
  import type { TokenClasses } from '$lib/editor/highlight';
  import type { MarginMark } from '$lib/editor/margin';
  import type { Step } from '$lib/editor/steps';

  interface Props {
    stream: Stream;
    form: Form;
    /** The words have two forms, of which `form` is the one shown. */
    twoForms?: boolean;
    readonly?: boolean;
    /** Show one page by its id, the text on no page (`'unplaced'`), or the whole stream (null). */
    page?: string | null;
    /** The witness's pages in order. */
    pageOrder?: readonly string[];
    direction?: Direction;
    lineNumbers?: boolean;
    segmentLabels?: Record<string, string>;
    pageLabels?: Record<string, string>;
    /** An edition's text: the kind of a paragraph that is not marked; absent for a transcript. */
    lineation?: Lineation | null;
    /** Classes to put on tokens, by token id: highlights the host decides. */
    tokenClasses?: TokenClasses;
    /** Marks in a margin between lines, each after the line of an item; no margin when absent. */
    marginMarks?: MarginMark[];
    /** The name of a hand as a mark records it, for tooltips. */
    handLabel?: (value: string) => string;
    onops?: (ops: Op[], next: Stream, step?: Step, undone?: boolean) => void;
    onselection?: (tokenIds: Id[], caretTokenId: Id | null) => void;
    ontokenhover?: (tokenId: Id | null) => void;
    onrequestsegment?: (tokenId: Id, current: string | null) => void;
    /** Something that is no word was clicked, in a text that can be edited. */
    onobject?: (id: Id) => void;
    /** Alt+L, for a transcript: the selected words are to be unassigned, or assigned again. */
    onunassign?: () => void;
    /** Ctrl+Shift+B in a transcript: what the word stands for is to be asked. */
    onabbreviation?: () => void;
    oncut?: (cut: CutRecord) => void;
    oncopy?: () => void;
    /** True when the parent put the pasted text in itself. */
    onpaste?: (text: string) => boolean;
    onworddblclick?: (tokenId: Id) => void;
    onmarginmark?: (key: string) => void;
    onready?: (api: EditorApi) => void;
    /** The editor's commands, available once mounted. */
    api?: EditorApi | null;
    class?: string;
  }

  let {
    stream,
    form,
    twoForms,
    readonly = false,
    page = null,
    pageOrder = [],
    direction = 'auto',
    lineNumbers = true,
    segmentLabels = {},
    pageLabels = {},
    lineation = null,
    tokenClasses = {},
    marginMarks,
    handLabel,
    onops,
    onselection,
    ontokenhover,
    onrequestsegment,
    onobject,
    onunassign,
    onabbreviation,
    oncut,
    oncopy,
    onpaste,
    onworddblclick,
    onmarginmark,
    onready,
    api = $bindable(null),
    class: className = '',
  }: Props = $props();

  let host: HTMLDivElement;
  let editor: VariansEditor | null = null;

  onMount(() => {
    editor = new VariansEditor(
      host,
      {
        stream,
        form,
        twoForms,
        readonly,
        page,
        pageOrder,
        direction,
        lineNumbers,
        segmentLabels,
        pageLabels,
        lineation,
        tokenClasses,
        marginMarks,
        handLabel,
      },
      {
        onops: (ops, next, step, undone) => onops?.(ops, next, step, undone),
        onselection: (ids, caret) => onselection?.(ids, caret),
        ontokenhover: (id) => ontokenhover?.(id),
        onrequestsegment: (id, current) => onrequestsegment?.(id, current),
        ...(onobject ? { onobject: (id: Id) => onobject(id) } : {}),
        ...(onunassign ? { onunassign: () => onunassign() } : {}),
        ...(onabbreviation ? { onabbreviation: () => onabbreviation() } : {}),
        oncut: (cut) => oncut?.(cut),
        oncopy: () => oncopy?.(),
        onpaste: (text) => onpaste?.(text) ?? false,
        onworddblclick: (id) => onworddblclick?.(id),
        onmarginmark: (key) => onmarginmark?.(key),
      },
    );
    api = editor;
    onready?.(editor);
    return () => {
      editor?.destroy();
      editor = null;
      api = null;
    };
  });

  $effect(() => {
    const props = {
      stream,
      form,
      twoForms,
      readonly,
      page,
      pageOrder,
      direction,
      lineNumbers,
      segmentLabels,
      pageLabels,
      lineation,
      tokenClasses,
      marginMarks,
      handLabel,
    };
    untrack(() => editor?.update(props));
  });
</script>

<div class="varians-editor {className}" class:readonly bind:this={host}></div>

<style>
  .varians-editor {
    --_text: var(--color-text, var(--color-ink, #1f1d1a));
    --_muted: var(--color-muted, var(--color-ink-muted, #6f6a62));
    --_accent: var(--color-accent, #2d4b86);
    --_surface: var(--color-surface, #ffffff);
    --_rule: var(--color-line, color-mix(in srgb, var(--_muted) 28%, transparent));
    --_tint: color-mix(in srgb, var(--_accent) 10%, transparent);
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    color: var(--_text);
    background: var(--_surface);
    font-family: var(--font-serif, Georgia, 'Times New Roman', serif);
  }

  .varians-editor :global(.cm-editor) {
    height: 100%;
    min-height: 0;
    outline: none;
  }

  .varians-editor :global(.cm-scroller) {
    overflow: auto;
    font-family: inherit;
    line-height: 1.7;
  }

  .varians-editor :global(.cm-content) {
    font-size: 1.1rem;
    /* The first line stands low enough for the row over a selection in it. */
    padding: 2.25rem 0 2rem;
    caret-color: var(--_accent);
  }

  .varians-editor :global(.cm-line) {
    padding: 0 1.5rem 0 0.75rem;
  }

  .varians-editor :global(.cm-cursor),
  .varians-editor :global(.cm-dropCursor) {
    border-left-color: var(--_accent);
    border-left-width: 1.5px;
  }

  /* CodeMirror's base theme paints the focused selection with a light-mode
     colour and a longer selector; these match its selectors and outrank
     them, so that selected text stays readable in dark mode too. */
  .varians-editor :global(.cm-editor > .cm-scroller > .cm-selectionLayer .cm-selectionBackground),
  .varians-editor
    :global(.cm-editor.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground),
  .varians-editor :global(.cm-content ::selection) {
    background: color-mix(in srgb, var(--_accent) 22%, transparent);
  }

  /* Gutters */
  .varians-editor :global(.cm-gutters) {
    background: transparent;
    border-right: none;
    color: var(--_muted);
    font-family: var(--font-sans, system-ui, sans-serif);
  }

  .varians-editor :global(.cm-segment-gutter .cm-gutterElement) {
    min-width: 3.5rem;
    padding: 0 0.5rem 0 0.75rem;
    text-align: right;
    font-size: 0.78rem;
    cursor: pointer;
  }

  .varians-editor :global(.cm-segment-gutter .cm-gutterElement:hover) {
    color: var(--_accent);
  }

  .varians-editor :global(.cm-segment-label) {
    font-weight: 500;
    color: var(--_text);
  }

  /* The segment a page's first line continues from the page before. */
  .varians-editor :global(.cm-segment-label.cm-segment-running) {
    font-weight: 400;
    font-style: italic;
    color: var(--_muted);
  }

  /* Marks between two lines, in a narrow margin beside the text: each stands
     at the foot of its line, over the boundary with the next. The margin keeps
     its width without marks, so that the text does not move when one comes. */
  .varians-editor :global(.cm-margin-gutter) {
    min-width: 1rem;
  }

  .varians-editor :global(.cm-margin-gutter .cm-gutterElement) {
    position: relative;
    width: 1rem;
  }

  .varians-editor :global(.cm-margin-marks) {
    position: absolute;
    left: 0;
    bottom: -0.6em;
    display: flex;
    gap: 0.1rem;
    z-index: 1;
  }

  .varians-editor :global(.cm-margin-mark) {
    font-family: var(--font-sans, system-ui, sans-serif);
    font-size: 0.85rem;
    line-height: 1;
    padding: 0 0.15rem;
    border-radius: 0.2rem;
    color: color-mix(in srgb, var(--_accent) 70%, transparent);
    cursor: pointer;
  }

  .varians-editor :global(.cm-margin-mark:hover),
  .varians-editor :global(.cm-margin-mark:focus-visible) {
    color: var(--_accent);
  }

  .varians-editor :global(.cm-margin-mark-active) {
    color: var(--_accent);
    background: var(--color-accent-soft, var(--_tint));
  }

  /* A segment the edition does not print, where the text before it is prose: a small caret in the
     space after the word before it, as the reader marks a point between two words. Its box is as
     wide as the space and the same width is taken off its margin, so that the words stay where
     they are. */
  .varians-editor :global(.cm-point-mark) {
    position: relative;
    display: inline-block;
    width: 0.32em;
    height: 0.8em;
    margin-inline-end: -0.32em;
    vertical-align: -0.3em;
    cursor: pointer;
    color: color-mix(in srgb, var(--_accent) 70%, transparent);
  }

  .varians-editor :global(.cm-point-mark::before) {
    content: '';
    position: absolute;
    bottom: 0.04em;
    inset-inline-start: 50%;
    width: 0.26em;
    height: 0.26em;
    border-top: 1px solid currentColor;
    border-inline-start: 1px solid currentColor;
    transform: translateX(-50%) rotate(45deg);
    transform-origin: center;
  }

  .varians-editor :global(.cm-point-mark:hover),
  .varians-editor :global(.cm-point-mark-active) {
    color: var(--_accent);
  }

  .varians-editor :global(.cm-point-mark-active) {
    background: var(--color-accent-soft, var(--_tint));
    border-radius: 0.2em;
  }

  .varians-editor :global(.cm-lineNumbers .cm-gutterElement) {
    min-width: 2rem;
    padding: 0 0.5rem 0 0.25rem;
    font-size: 0.68rem;
    opacity: 0.45;
  }

  /* Marks */
  .varians-editor :global(.cm-mark-unclear) {
    text-decoration: underline dotted;
    text-decoration-color: var(--_muted);
    text-underline-offset: 0.22em;
  }

  .varians-editor :global(.cm-mark-supplied) {
    background: var(--_tint);
  }

  /* The signs of what an editor supplies, deletes or despairs of. A transcript has those of the Leiden
     conventions; an edition gives its own (--sign-…), which are those the reader prints. */
  .varians-editor :global(.cm-sign-opens::before),
  .varians-editor :global(.cm-sign-closes::after) {
    color: var(--_muted);
    font-weight: 300;
  }

  .varians-editor :global(.cm-mark-supplied.cm-sign-opens::before) {
    content: var(--sign-supplied-open, '[');
  }

  .varians-editor :global(.cm-mark-supplied.cm-sign-closes::after) {
    content: var(--sign-supplied-close, ']');
  }

  .varians-editor :global(.cm-mark-surplus.cm-sign-opens::before) {
    content: var(--sign-deleted-open, '{');
  }

  .varians-editor :global(.cm-mark-surplus.cm-sign-closes::after) {
    content: var(--sign-deleted-close, '}');
  }

  .varians-editor :global(.cm-mark-crux.cm-sign-opens::before),
  .varians-editor :global(.cm-mark-crux.cm-sign-closes::after) {
    content: var(--sign-crux, '†');
  }

  .varians-editor :global(.cm-mark-del) {
    text-decoration: line-through;
    text-decoration-color: var(--_text);
  }

  .varians-editor :global(.cm-mark-add) {
    vertical-align: 0.3em;
    font-size: 0.85em;
    text-decoration: overline;
    text-decoration-thickness: 1px;
  }

  /* A dotted line close over the letters: an overline stands where the line above has its feet. */
  .varians-editor :global(.cm-mark-abbr) {
    background-image: repeating-linear-gradient(
      to right,
      var(--_muted) 0 1.5px,
      transparent 1.5px 4px
    );
    background-size: 100% 1.5px;
    background-repeat: no-repeat;
    background-position: 0 0.22em;
  }

  .varians-editor :global(.cm-mark-hi) {
    color: var(--_accent);
  }

  .varians-editor :global(.cm-mark-sic::after) {
    content: 'sic';
    font-family: var(--font-sans, system-ui, sans-serif);
    font-size: 0.55em;
    vertical-align: super;
    color: var(--_muted);
    margin-left: 0.15em;
  }

  .varians-editor :global(.cm-mark-damage) {
    text-decoration: underline dashed;
    text-decoration-color: var(--_muted);
    text-underline-offset: 0.22em;
    color: color-mix(in srgb, var(--_text) 70%, var(--_muted));
  }

  /* A variant noted in the carrier: a faint line under its words, a small sign after the last. */
  .varians-editor :global(.cm-mark-variant) {
    box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--_accent) 40%, transparent);
  }

  .varians-editor :global(.cm-mark-variant-end::after) {
    content: 'v.l.';
    font-family: var(--font-sans, system-ui, sans-serif);
    font-size: 0.55em;
    vertical-align: super;
    line-height: 0;
    color: var(--_accent);
    opacity: 0.8;
    margin-left: 0.15em;
  }

  .varians-editor :global(.cm-unchecked) {
    text-decoration: underline wavy;
    text-decoration-color: color-mix(in srgb, var(--_muted) 55%, transparent);
    text-decoration-thickness: from-font;
    text-underline-offset: 0.3em;
  }

  /* A word of no segment, which is not compared: grey, where text not yet assigned is as black as any. */
  .varians-editor :global(.cm-unassigned) {
    color: var(--color-ink-unassigned, #76716a);
  }

  /* Selected too: the page gives selected text the colour of the ink. A shade darker, on the selection's ground. */
  .varians-editor :global(.cm-unassigned::selection) {
    color: color-mix(in srgb, var(--color-ink-unassigned, #76716a) 80%, var(--_text));
  }

  .varians-editor :global(.cm-join-hyphen) {
    color: var(--_muted);
    user-select: none;
    margin-left: 0.04em;
  }

  /* Objects */
  .varians-editor :global(.cm-object) {
    display: inline-block;
    font-family: var(--font-sans, system-ui, sans-serif);
    font-size: 0.68em;
    line-height: 1.2;
    padding: 0.15em 0.45em;
    border: 1px solid var(--_rule);
    border-radius: 0.3em;
    color: var(--_muted);
    vertical-align: 0.15em;
    white-space: nowrap;
  }

  .varians-editor:not(.readonly) :global(.cm-object) {
    cursor: pointer;
  }

  .varians-editor :global(.cm-object-mark),
  .varians-editor :global(.cm-object-gap) {
    font-family: inherit;
    font-size: inherit;
    line-height: inherit;
    padding: 0;
    border: none;
    vertical-align: baseline;
  }

  /* Words, not brackets: set apart from the witness's letters by their slant. */
  .varians-editor :global(.cm-object-untranscribed) {
    font-style: italic;
  }

  /* Breaks. Block widgets and lines carry no vertical margins: CodeMirror's
     height map does not see margins, and positions below would drift. */
  .varians-editor :global(.cm-break-widget) {
    font-family: var(--font-sans, system-ui, sans-serif);
    font-size: 0.7rem;
    line-height: 1.4;
    letter-spacing: 0.04em;
    color: var(--_muted);
    padding: 0.9rem 1.5rem 0.3rem 0.75rem;
  }

  .varians-editor :global(.cm-break-label) {
    display: block;
    border-top: 1px solid var(--_rule);
    padding-top: 0.35rem;
  }

  /* In the whole text, a page's text stands under its label. */
  .varians-editor :global(.cm-break-page) {
    font-size: 0.78rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--_text);
    padding-top: 1.1rem;
  }

  .varians-editor :global(.cm-break-page .cm-break-label) {
    border-top: none;
    padding-top: 0;
  }

  .varians-editor :global(.cm-break-column) {
    font-size: 0.62rem;
    padding-top: 0.5rem;
  }

  .varians-editor :global(.cm-break-column .cm-break-label) {
    border-top-style: dashed;
  }

  .varians-editor :global(.cm-paragraph-start) {
    padding-top: 0.6em;
  }

  .varians-editor :global(.cm-paragraph-start::before) {
    content: '¶';
    color: var(--_rule);
    font-size: 0.75em;
    margin-right: 0.35em;
    user-select: none;
  }

  /* Where a break would go, shown while the breaks are offered: a dashed
     rule over the line, and what would begin there. Drawn inside the line,
     so the height map is not disturbed. */
  .varians-editor :global(.cm-break-preview) {
    position: relative;
    background-image: repeating-linear-gradient(
      to right,
      var(--_accent) 0 6px,
      transparent 6px 10px
    );
    background-size: 100% 2px;
    background-repeat: no-repeat;
    background-position: top left;
  }

  .varians-editor :global(.cm-break-preview::after) {
    content: attr(data-preview);
    position: absolute;
    top: 0;
    right: 0.5rem;
    transform: translateY(-50%);
    padding: 0 0.4rem;
    border-radius: 0.25rem;
    background: var(--_accent);
    color: var(--color-accent-ink, #fff);
    font-family: var(--font-sans, system-ui, sans-serif);
    font-size: 0.68rem;
    line-height: 1.5;
    pointer-events: none;
    white-space: nowrap;
  }

  /* Segment labels inside a line: raised without changing the line's height. */
  .varians-editor :global(.cm-segment-inline) {
    font-family: var(--font-sans, system-ui, sans-serif);
    font-size: 0.58em;
    font-weight: 500;
    line-height: 1;
    color: var(--_accent);
    vertical-align: baseline;
    position: relative;
    top: -0.7em;
    margin-right: 0.2em;
    cursor: pointer;
    user-select: none;
  }

  /* Tooltips */
  .varians-editor :global(.cm-tooltip) {
    background: var(--_surface);
    border: 1px solid var(--_rule);
    border-radius: 0.35rem;
    box-shadow: 0 2px 8px color-mix(in srgb, var(--_text) 12%, transparent);
    color: var(--_text);
  }

  .varians-editor :global(.cm-varians-tooltip) {
    font-family: var(--font-sans, system-ui, sans-serif);
    font-size: 0.8rem;
    padding: 0.4rem 0.65rem;
    max-width: 24rem;
  }

  .varians-editor :global(.cm-varians-tooltip-row) {
    display: flex;
    gap: 0.6rem;
    justify-content: space-between;
  }

  .varians-editor :global(.cm-varians-tooltip-label) {
    color: var(--_muted);
  }

  .varians-editor :global(.cm-varians-tooltip-detail) {
    font-family: var(--font-serif, Georgia, serif);
  }

  .readonly :global(.cm-content) {
    cursor: default;
  }
</style>
