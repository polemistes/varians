<script lang="ts">
  /**
   * The rights of an image, or of a witness's images, as a form gives them:
   * the statement, chosen from the listed ones after an empty choice that
   * says what applies without one, the credit line, and, where it belongs,
   * the address the image was obtained from. Nothing is required. The fields
   * post under `names`.
   */
  import { Field, Input, Select } from '$lib/components/ui';
  import { pageStrings as t } from '$lib/strings/pages';
  import { rightsCopyable, rightsOptions } from './rights';

  interface Props {
    rights: string;
    attribution: string;
    source?: string;
    /** Offer the source field. */
    withSource?: boolean;
    names?: { rights: string; attribution: string; source: string };
    rightsLabel?: string;
    /** The label of the empty choice, which names what then applies. */
    emptyLabel: string;
    /** The statement that applies while none is chosen, for the hint on copying. */
    inheritedRights?: string | null;
    disabled?: boolean;
    /** Messages by field name. */
    errors?: Record<string, string[] | string | null | undefined>;
  }

  let {
    rights = $bindable(''),
    attribution = $bindable(''),
    source = $bindable(''),
    withSource = true,
    names = { rights: 'rights', attribution: 'attribution', source: 'imageSource' },
    rightsLabel = t.rights.statement,
    emptyLabel,
    inheritedRights = null,
    disabled = false,
    errors = {},
  }: Props = $props();

  const options = $derived(rightsOptions(emptyLabel));
  const copyable = $derived(rightsCopyable(rights || inheritedRights));
</script>

<div class="flex flex-col gap-3">
  <Field
    label={rightsLabel}
    hint={t.rights.notCopyable}
    hintHidden={copyable}
    error={errors[names.rights]}
  >
    {#snippet children(control)}
      <Select {...control} name={names.rights} bind:value={rights} {options} {disabled} />
    {/snippet}
  </Field>
  <Field label={t.rights.credit} error={errors[names.attribution]}>
    {#snippet children(control)}
      <Input
        {...control}
        name={names.attribution}
        bind:value={attribution}
        maxlength={500}
        autocomplete="off"
        {disabled}
      />
    {/snippet}
  </Field>
  {#if withSource}
    <Field label={t.rights.source} hint={t.rights.sourceHint} error={errors[names.source]}>
      {#snippet children(control)}
        <Input
          {...control}
          name={names.source}
          type="url"
          inputmode="url"
          placeholder="https://"
          spellcheck="false"
          autocomplete="off"
          bind:value={source}
          {disabled}
        />
      {/snippet}
    </Field>
  {/if}
</div>
