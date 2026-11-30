/**
 * Small spherical helpers shared by the interactive globe, its static
 * fallback and their tests. They place real coordinates on a unit sphere;
 * nothing here models weather, risk or activity.
 */

const DEG_TO_RAD = Math.PI / 180

export type GlobeVector = {
  x: number
  y: number
  z: number
}

export type OrthographicPoint = {
  x: number
  y: number
  visible: boolean
}

/** Three.js convention: +Y is north, the camera looks down -Z. */
export function latLonToVector(
  latitude: number,
  longitude: number,
  radius = 1,
): GlobeVector {
  const phi = (90 - latitude) * DEG_TO_RAD
  const theta = (longitude + 180) * DEG_TO_RAD
  const sinPhi = Math.sin(phi)

  return {
    x: -radius * sinPhi * Math.cos(theta),
    y: radius * Math.cos(phi),
    z: radius * sinPhi * Math.sin(theta),
  }
}

/** Yaw and pitch that bring one coordinate to the centre of the view. */
export function orientationForCenter(
  latitude: number,
  longitude: number,
): { yaw: number; pitch: number } {
  const point = latLonToVector(latitude, longitude)

  return {
    yaw: Math.atan2(-point.x, point.z),
    pitch: Math.atan2(point.y, Math.hypot(point.x, point.z)),
  }
}

/**
 * Orthographic projection for the static fallback. Values are in the unit
 * disc; the caller scales them to the SVG viewport.
 */
export function projectOrthographic(
  latitude: number,
  longitude: number,
  centerLatitude: number,
  centerLongitude: number,
): OrthographicPoint {
  const lat = latitude * DEG_TO_RAD
  const lon = (longitude - centerLongitude) * DEG_TO_RAD
  const centerLat = centerLatitude * DEG_TO_RAD

  const cosLat = Math.cos(lat)
  const x = cosLat * Math.sin(lon)
  const y =
    Math.cos(centerLat) * Math.sin(lat) -
    Math.sin(centerLat) * cosLat * Math.cos(lon)
  const z =
    Math.sin(centerLat) * Math.sin(lat) +
    Math.cos(centerLat) * cosLat * Math.cos(lon)

  return { x, y, visible: z > 0 }
}
