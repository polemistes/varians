/**
 * Whether the forms of a page hold what is saved. What a form would send is
 * compared with what it would have sent when the page was opened or the form
 * last saved, so that a row taken out of a list counts as a letter typed
 * does, and a change that is taken back does not.
 */
import { tick } from 'svelte';

const contents = (form: HTMLFormElement): string =>
  JSON.stringify(
    [...new FormData(form)].map(([name, value]) => [
      name,
      typeof value === 'string' ? value : [value.name, value.size],
    ]),
  );

export class UnsavedForms {
  private readonly saved = new Map<HTMLFormElement, string>();

  /** An attachment for each form of the page: what it holds now is saved. */
  readonly watch = (form: HTMLFormElement) => {
    void this.settle(form);
    return () => {
      this.saved.delete(form);
    };
  };

  /** What the form holds, once its fields have what was saved, is saved. */
  async settle(form: HTMLFormElement): Promise<void> {
    await tick();
    if (form.isConnected) this.saved.set(form, contents(form));
  }

  /** A form of the page holds something that is not saved. */
  readonly dirty = (): boolean => [...this.saved].some(([form, saved]) => contents(form) !== saved);
}
