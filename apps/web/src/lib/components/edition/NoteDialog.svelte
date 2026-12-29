<script lang="ts">
  /** Write a note on a segment of the edition or on some of its words, or change one. */
  import CitationPicker from '$lib/components/bibliography/CitationPicker.svelte';
  import { Button, Dialog, Field, Textarea } from '$lib/components/ui';
  import type { CitationDraft } from '$lib/bibliography/types';
  import { editor as s } from '$lib/strings/editor';

  export interface NoteDraft {
    /** The note that is changed; null for a new one. */
    id: string | null;
    segmentId: string;
    tokenIds: string[];
    segmentLabel: string;
    /** The words it stands on; empty where it is on the segment. */
    words: string;
    text: string;
    citations: CitationDraft[];
  }

  interface Props {
    /** The note asked about; null when the window is closed. */
    draft: NoteDraft | null;
    busy?: boolean;
    onsubmit: (draft: NoteDraft, text: string, citations: CitationDraft[]) => void;
    oncancel: () => void;
  }

  let { draft, busy = false, onsubmit, oncancel }: Props = $props();
  let text = $state('');
  let citations = $state<CitationDraft[]>([]);
  $effect(() => {
    if (draft) {
      text = draft.text;
      citations = draft.citations.map((c) => ({ ...c }));
    }
  });
</script>

<Dialog
  open={draft !== null}
  title={draft ? s.noteTitle(draft.segmentLabel, draft.words) : ''}
  onOpenChange={(value) => {
    if (!value) oncancel();
  }}
>
  <Field label={s.conjecture.note}>
    {#snippet children(control)}
      <Textarea {...control} bind:value={text} rows={4} serif autofocus />
    {/snippet}
  </Field>
  <div class="mt-4"><CitationPicker bind:value={citations} /></div>
  {#snippet footer()}
    <Button variant="ghost" onclick={oncancel}>{s.conjecture.cancel}</Button>
    <Button
      variant="primary"
      loading={busy}
      disabled={!text.trim()}
      onclick={() =>
        draft && text.trim() && onsubmit(draft, text.trim(), $state.snapshot(citations))}
      >{draft?.id ? s.dialogs.save : s.noteSave}</Button
    >
  {/snippet}
</Dialog>
