<script lang="ts">
  /**
   * What can be said of a thing in the text that is no word: the text of a
   * note, a heading or a speaker, how many letters or lines a gap has. It
   * opens on a click on the thing, with Remove beside Save, and for Note…,
   * whose note is put in when it is saved.
   */
  import type { Obj } from '@varians/core';
  import { Button, Dialog, Field, Input, Select, Textarea } from '$lib/components/ui';
  import { autofocus } from '$lib/components/registry/focus';
  import {
    objectAsks,
    objectChange,
    objectName,
    signName,
    signOf,
    valuesOf,
    type ObjectValues,
  } from '$lib/editor/objects';
  import { objectStrings as t } from '$lib/strings/editor';

  interface Props {
    /** The thing asked about; null when the window is closed. */
    obj: Obj | null;
    /** It is not in the text yet: saving puts it in. */
    fresh?: boolean;
    onsave: (obj: Obj, fields: Record<string, unknown>) => void;
    onremove?: (obj: Obj) => void;
    /** Closed, whatever was done. */
    onclose: () => void;
  }

  let { obj, fresh = false, onsave, onremove, onclose }: Props = $props();

  let text = $state('');
  let quantity = $state<number | null>(null);
  let unit = $state<ObjectValues['unit']>('character');

  $effect(() => {
    if (obj) ({ text, quantity, unit } = valuesOf(obj));
  });

  const asks = $derived(obj ? objectAsks(obj) : 'nothing');
  /** A note, a heading or a speaker without words is nothing: Remove takes it away. */
  const needsText = $derived(obj?.type === 'note' || obj?.type === 'paratext');
  const valid = $derived(
    (!needsText || text.trim() !== '') &&
      (quantity === null || (Number.isInteger(quantity) && quantity > 0)),
  );

  function save(event: Event) {
    event.preventDefault();
    if (!obj || !valid) return;
    const fields = objectChange(obj, { text, quantity: quantity || null, unit });
    if (fields) onsave(obj, fields);
    onclose();
  }

  function remove() {
    if (obj) onremove?.(obj);
    onclose();
  }
</script>

<Dialog
  open={obj !== null}
  title={obj ? objectName(obj) : ''}
  size="sm"
  onOpenChange={(open) => {
    if (!open) onclose();
  }}
>
  {#if obj}
    <form id="object-window" class="flex flex-col gap-4" onsubmit={save}>
      {#if asks === 'text'}
        <Field
          label={obj.type === 'figure' ? t.description : obj.type === 'note' ? t.note : t.text}
        >
          {#snippet children(control)}
            {#if obj.type === 'note'}
              <Textarea
                {...control}
                bind:value={text}
                rows={4}
                serif
                dir="auto"
                {@attach autofocus}
              />
            {:else}
              <Input
                {...control}
                bind:value={text}
                autocomplete="off"
                class="font-serif"
                dir="auto"
                {@attach autofocus}
              />
            {/if}
          {/snippet}
        </Field>
      {:else if asks === 'lacuna'}
        <Field label={t.extent}>
          {#snippet children(control)}
            <Input {...control} bind:value={text} autocomplete="off" {@attach autofocus} />
          {/snippet}
        </Field>
      {:else if asks === 'extent'}
        <div class="flex items-end gap-3">
          <Field label={t.quantity}>
            {#snippet children(control)}
              <Input
                {...control}
                type="number"
                min="1"
                step="1"
                bind:value={quantity}
                class="w-28"
                {@attach autofocus}
              />
            {/snippet}
          </Field>
          <Field label={t.unit}>
            {#snippet children(control)}
              <Select
                {...control}
                bind:value={unit}
                options={[
                  { value: 'character', label: t.units.character },
                  { value: 'line', label: t.units.line },
                ]}
              />
            {/snippet}
          </Field>
        </div>
      {:else}
        <p>
          <span class="font-serif text-lg">{signOf(obj)}</span>
          {#if signName(obj) && signOf(obj) !== signName(obj)}
            <span class="ml-2 text-ink-soft">{signName(obj)}</span>
          {/if}
        </p>
      {/if}
    </form>
  {/if}
  {#snippet footer()}
    <Button variant="ghost" onclick={onclose}>{t.cancel}</Button>
    {#if !fresh}<Button variant="danger" onclick={remove}>{t.remove}</Button>{/if}
    {#if asks !== 'nothing'}
      <Button type="submit" form="object-window" variant="primary" disabled={!valid}
        >{t.save}</Button
      >
    {/if}
  {/snippet}
</Dialog>
