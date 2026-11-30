/**
 * A small equirectangular projection for the dependency-free locator map.
 *
 * The dashboard's interactive map is MapLibre, but this projection lets the
 * same saved locations render as an SVG when that map cannot load. It is not a
 * navigation aid: it places launch-market markers accurately in the viewport,
 * without inventing coastlines or hazard areas.
 */
export type MapBounds = {
  minLat: number
  maxLat: number
  minLon: number
  maxLon: number
}

export type ProjectedPoint = {
  x: number
  y: number
}

/** Covers West Africa through Southeast Asia, with room for marker labels. */
export const LAUNCH_MAP_BOUNDS: MapBounds = {
  minLat: -30,
  maxLat: 45,
  minLon: -20,
  maxLon: 140,
}

export const LAUNCH_MAP_WIDTH = 720
export const LAUNCH_MAP_HEIGHT = 340

function assertBounds(bounds: MapBounds): void {
  const values = [bounds.minLat, bounds.maxLat, bounds.minLon, bounds.maxLon]

  if (!values.every(Number.isFinite)) {
    throw new TypeError('Map bounds must be finite numbers.')
  }

  if (bounds.maxLat <= bounds.minLat || bounds.maxLon <= bounds.minLon) {
    throw new RangeError('Map bounds must have a positive width and height.')
  }
}

/** Projects WGS84 coordinates into the SVG viewport. */
export function projectPoint(
  latitude: number,
  longitude: number,
  bounds: MapBounds = LAUNCH_MAP_BOUNDS,
  width: number = LAUNCH_MAP_WIDTH,
  height: number = LAUNCH_MAP_HEIGHT,
  padding = 0,
): ProjectedPoint {
  if (![latitude, longitude, width, height, padding].every(Number.isFinite)) {
    throw new TypeError('Coordinates and viewport dimensions must be finite numbers.')
  }

  assertBounds(bounds)

  if (width <= 0 || height <= 0) {
    throw new RangeError('The viewport must have a positive width and height.')
  }

  const inset = Math.max(0, Math.min(padding, width / 2, height / 2))
  const innerWidth = width - inset * 2
  const innerHeight = height - inset * 2

  return {
    x: inset + ((longitude - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * innerWidth,
    y: inset + ((bounds.maxLat - latitude) / (bounds.maxLat - bounds.minLat)) * innerHeight,
  }
}

/** True when a point falls inside the viewport bounds. */
export function isWithinBounds(
  latitude: number,
  longitude: number,
  bounds: MapBounds = LAUNCH_MAP_BOUNDS,
): boolean {
  return (
    latitude >= bounds.minLat &&
    latitude <= bounds.maxLat &&
    longitude >= bounds.minLon &&
    longitude <= bounds.maxLon
  )
}
