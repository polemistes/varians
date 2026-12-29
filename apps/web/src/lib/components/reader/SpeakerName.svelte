<script lang="ts">
  /**
   * The name of a speaker, set in small capitals, which in Greek have no
   * accents. What is shown is drawn over the name as the edition has it, which
   * is the text that is selected, copied, found and read aloud.
   */
  import { asCapitals } from '@varians/core';

  let { name }: { name: string } = $props();
</script>

<span class="name" data-shown={asCapitals(name)}><span class="written">{name}</span></span>

<style>
  .name {
    position: relative;
    display: inline-block;
    /* The name as written stands under what is shown, with what marks it as selected. */
    isolation: isolate;
    text-indent: 0;
    font-variant-caps: small-caps;
    letter-spacing: 0.03em;
  }

  .name::before {
    content: attr(data-shown);
    /* Not read aloud a second time. */
    content: attr(data-shown) / '';
    pointer-events: none;
  }

  .written {
    position: absolute;
    inset: 0;
    z-index: -1;
    overflow: hidden;
    color: transparent;
  }

  .written::selection {
    color: transparent;
  }
</style>
