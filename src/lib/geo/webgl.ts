/**
 * MapLibre needs a WebGL2 context. Checking before the lazy import keeps the
 * dashboard usable on devices where the map would fail during construction.
 */
export function supportsWebGL2(): boolean {
  if (typeof document === 'undefined') return false

  try {
    const canvas = document.createElement('canvas')
    return Boolean(canvas.getContext('webgl2'))
  } catch {
    return false
  }
}
