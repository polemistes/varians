<script lang="ts">
  /**
   * The frames around the words lit in a facsimile, over the image and with
   * nothing laid on the words: a dark line on a light one, so that it is
   * plain on parchment of any colour, whatever the theme of the page.
   */
  import { framesAround } from '$lib/facsimile/frames';
  import type { FacsimileApi, FacsimileZone } from '$lib/facsimile/types';

  interface Props {
    api: FacsimileApi;
    /** The zones that are lit. */
    zones: FacsimileZone[];
  }

  let { api, zones }: Props = $props();

  /** The letters stand clear of the line, in pixels on the screen. */
  const CLEAR = 4;

  // Bumped, at most once a frame, when the view moves.
  let tick = $state(0);
  $effect(() => {
    let frame = 0;
    const unsubscribe = api.onViewportChange(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        tick += 1;
      });
    });
    return () => {
      unsubscribe();
      if (frame) cancelAnimationFrame(frame);
    };
  });

  const frames = $derived(
    framesAround(
      zones.map((zone) => zone.geometry),
      api.imageSize,
    ),
  );
  /** The frames as they stand on the screen. */
  const drawn = $derived.by(() => {
    void tick;
    const { width, height } = api.imageSize;
    return frames.map((frame) => {
      const from = api.toElement([frame.x / width, frame.y / height]);
      const to = api.toElement([(frame.x + frame.w) / width, (frame.y + frame.h) / height]);
      const [w, h] = [to.x - from.x, to.y - from.y];
      return {
        x: from.x - CLEAR,
        y: from.y - CLEAR,
        width: w + 2 * CLEAR,
        height: h + 2 * CLEAR,
        rx: 3,
        transform: frame.rotate
          ? `rotate(${frame.rotate} ${from.x + w / 2} ${from.y + h / 2})`
          : undefined,
      };
    });
  });
</script>

<svg class="lit-frames" aria-hidden="true">
  {#each drawn as frame, k (k)}
    <rect class="ground" {...frame} />
    <rect class="line" {...frame} />
  {/each}
</svg>

<style>
  .lit-frames {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  rect {
    fill: none;
  }

  .ground {
    stroke: var(--color-frame-ground);
    stroke-width: 5;
  }

  .line {
    stroke: var(--color-frame);
    stroke-width: 2;
  }
</style>
