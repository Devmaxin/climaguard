/**
 * The frame that clips the dashboard map.
 *
 * `w-full` is load-bearing, not decoration. With `aspect-ratio` set and a
 * definite `min-height`, CSS derives the *width* from the ratio whenever the
 * width is `auto` — 220px × 720/340 = 466px — regardless of how narrow the
 * viewport is. On a 320px phone that pushed the map 202px past the card and
 * scrolled the entire dashboard sideways, clipping the header and every other
 * card with it. A definite width keeps the ratio driving height only, while
 * `sm:min-h-0` restores the plain aspect-ratio height from `sm` upwards.
 *
 * `max-w-full` is the belt-and-braces form of the same guarantee for any future
 * parent that makes this a flex or grid item.
 */
export const MAP_FRAME_CLASS =
  'relative mt-4 w-full max-w-full aspect-[720/340] min-h-[220px] overflow-hidden rounded-2xl border border-hairline bg-surface-strong sm:min-h-0'
