<script lang="ts">
  /**
   * Language…, in the workbench and in the edition editor: the language of
   * the selected words, else of every word of the text, which the line
   * under the title says. It offers No Language, the languages already in
   * the text, those Varians names, and Other with a BCP 47 tag, and stands
   * on the language the words share where they share one. Choosing gives
   * the words the language, or with No Language takes theirs away.
   */
  import { Button, Dialog, Field, Input } from '$lib/components/ui';
  import { LANGUAGE_CODE, LANGUAGES, languageName } from '$lib/registry/languages';
  import { editor } from '$lib/strings/editor';
  import type { EditorLanguage } from './language.svelte';

  const t = editor.language;
  /** The choices that are no language tag. */
  const NONE = '-none';
  const OTHER = '-other';

  interface Props {
    language: EditorLanguage;
  }

  let { language }: Props = $props();

  const uid = $props.id();
  const formId = `language-${uid}`;
  /** The choice: a language tag, NONE, OTHER for one typed, null for none yet. */
  let choice = $state<string | null>(null);
  let code = $state('');
  let error = $state<string | null>(null);

  $effect(() => {
    if (!language.open) return;
    const current = language.current;
    choice = current === undefined ? null : current === null ? NONE : current;
    code = '';
    error = null;
  });

  /** Those Varians names that are not in the text already. */
  const named = $derived(LANGUAGES.filter((l) => !language.inText.includes(l.code)));
  const scope = $derived(
    language.selection ? t.scopeSelection(language.words.length) : t.scopeText,
  );
  const typing = $derived(choice === OTHER);
  const ready = $derived(choice !== null && (!typing || code.trim() !== ''));

  function submit(event: Event) {
    event.preventDefault();
    if (choice === null) return;
    if (choice === NONE) {
      language.open = false;
      language.choose(null);
      return;
    }
    const lang = typing ? code.trim() : choice;
    if (!LANGUAGE_CODE.test(lang)) {
      error = t.codeInvalid;
      return;
    }
    language.open = false;
    language.choose(lang);
  }

  function onOpenChange(next: boolean) {
    if (!next) language.focus();
  }

  const optionClass =
    'flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-sunken has-checked:bg-sunken';
</script>

<Dialog bind:open={language.open} title={t.title} description={scope} size="sm" {onOpenChange}>
  <form id={formId} class="flex flex-col gap-3" onsubmit={submit}>
    <div class="flex max-h-[50vh] flex-col overflow-y-auto" role="radiogroup" aria-label={t.title}>
      <label class={optionClass}>
        <input type="radio" name="{formId}-choice" value={NONE} bind:group={choice} />
        <span class="flex-1">{t.none}</span>
      </label>
      <hr class="my-1 border-line" />
      {#each language.inText as lang (lang)}
        <label class={optionClass}>
          <input type="radio" name="{formId}-choice" value={lang} bind:group={choice} />
          <span class="flex-1">{languageName(lang)}</span>
          <span class="font-mono text-xs text-ink-muted">{lang}</span>
        </label>
      {/each}
      {#if language.inText.length}<hr class="my-1 border-line" />{/if}
      {#each named as other (other.code)}
        <label class={optionClass}>
          <input type="radio" name="{formId}-choice" value={other.code} bind:group={choice} />
          <span class="flex-1">{other.name}</span>
          <span class="font-mono text-xs text-ink-muted">{other.code}</span>
        </label>
      {/each}
      <label class={optionClass}>
        <input type="radio" name="{formId}-choice" value={OTHER} bind:group={choice} />
        <span class="flex-1">{t.other}</span>
      </label>
    </div>
    {#if typing}
      <Field label={t.code} hint={t.codeHint} {error}>
        {#snippet children(control)}
          <Input
            {...control}
            bind:value={code}
            autocomplete="off"
            spellcheck="false"
            class="w-48 font-mono text-xs"
            oninput={() => (error = null)}
          />
        {/snippet}
      </Field>
    {/if}
  </form>
  {#snippet footer()}
    <Button
      variant="ghost"
      onclick={() => {
        language.open = false;
        language.focus();
      }}>{t.cancel}</Button
    >
    <Button type="submit" form={formId} variant="primary" disabled={!ready}>{t.set}</Button>
  {/snippet}
</Dialog>
