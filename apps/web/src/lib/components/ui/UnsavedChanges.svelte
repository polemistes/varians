<script lang="ts">
  /**
   * Asks before a page is left whose changes have not been saved. Whether
   * there are any is asked when one leaves. Going to another view of the same
   * page (its search, its choices) is not leaving it, and leaving the site
   * itself is asked by the browser.
   */
  import { beforeNavigate, goto } from '$app/navigation';
  import { page } from '$app/state';
  import { s } from '$lib/strings';
  import Button from './Button.svelte';
  import Dialog from './Dialog.svelte';

  let { dirty }: { dirty: () => boolean } = $props();

  let open = $state(false);
  let target: string | null = null;
  let leaving = false;

  beforeNavigate((navigation) => {
    if (leaving || !dirty()) return;
    if (navigation.to && navigation.to.url.pathname === page.url.pathname) return;
    navigation.cancel();
    if (navigation.type === 'leave' || !navigation.to) return;
    target = navigation.to.url.pathname + navigation.to.url.search + navigation.to.url.hash;
    open = true;
  });

  function leave() {
    leaving = true;
    open = false;
    if (target) void goto(target);
  }
</script>

<Dialog bind:open title={s.leave.title} description={s.leave.body} size="sm">
  {#snippet footer()}
    <Button variant="ghost" onclick={() => (open = false)}>{s.leave.stay}</Button>
    <Button variant="danger" onclick={leave}>{s.leave.leave}</Button>
  {/snippet}
</Dialog>
