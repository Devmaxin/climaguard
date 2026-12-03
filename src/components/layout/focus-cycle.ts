/**
 * Returns the next focus index for a closed focus loop.
 *
 * `current` is the active element's index, or -1 when focus has escaped the
 * loop. The result always wraps inside `[0, count)`.
 */
export function wrapFocusIndex(count: number, current: number, shift: boolean): number {
  if (count <= 0) return -1
  if (current < 0 || current >= count) return shift ? count - 1 : 0

  return shift ? (current - 1 + count) % count : (current + 1) % count
}
