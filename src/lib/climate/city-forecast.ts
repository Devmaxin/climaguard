/**
 * Pure view mapping for the landing globe's public forecast preview.
 *
 * Everything here is derived from a stored snapshot and the selected city. It
 * deliberately returns null rather than a placeholder when a wind value is
 * missing, so the panel can say what is unavailable instead of inventing it.
 */

import { cityByKey, type City } from '../cities.ts'
import { forecastAge } from './format.ts'
import { isStale } from './freshness.ts'
import { closestValidPoint } from './snapshot.ts'
import type { ClimatePoint, ClimateSnapshot } from './climate-api.ts'
import type { CityKey, ClimateUnit } from '../supabase/database.types.ts'

const COMPASS = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSW',
  'SW',
  'WSW',
  'W',
  'WNW',
  'NW',
  'NNW',
] as const

export function compassDirection(degrees: number): string | null {
  if (!Number.isFinite(degrees)) return null

  const normalised = ((degrees % 360) + 360) % 360
  return COMPASS[Math.round(normalised / 22.5) % 16]
}

export function windUnitLabel(unit: ClimateUnit): string {
  switch (unit) {
    case 'kmh':
      return 'km/h'
    case 'degC':
      return '°C'
    case 'deg':
      return '°'
    case 'mm':
      return 'mm'
    case 'hPa':
      return 'hPa'
  }
}

export function sourceLabel(source: string): string {
  const trimmed = source.trim()
  if (!trimmed) return 'Source not stated'

  if (trimmed.toLowerCase() === 'ecmwf-opendata') return 'ECMWF Open Data'
  return trimmed
}

export type WindReading = {
  speed: {
    value: number
    unit: string
    validTime: string
  }
  direction: {
    degrees: number
    compass: string
    validTime: string
  } | null
}

export type CityForecastView = {
  city: City
  referenceTime: string
  age: string | null
  stale: boolean
  wind: WindReading | null
  source: string
  licence: string
}

function finitePoint(
  points: ClimatePoint[],
  variable: 'wind_speed' | 'wind_direction',
  now: number,
): ClimatePoint | null {
  const point = closestValidPoint(points, variable, now)
  if (!point || !Number.isFinite(point.value)) return null
  return point
}

export function buildCityForecastView(
  cityKey: CityKey,
  snapshot: ClimateSnapshot,
  now: number,
): CityForecastView {
  const city = cityByKey.get(cityKey)
  if (!city) {
    throw new Error(`Unsupported city: ${cityKey}`)
  }

  const speed = finitePoint(snapshot.points, 'wind_speed', now)
  const direction = finitePoint(snapshot.points, 'wind_direction', now)
  const compass = direction ? compassDirection(direction.value) : null

  return {
    city,
    referenceTime: snapshot.referenceTime,
    age: forecastAge(snapshot.referenceTime, now),
    stale: isStale(snapshot.referenceTime, now),
    wind: speed
      ? {
          speed: {
            value: speed.value,
            unit: windUnitLabel(speed.unit),
            validTime: speed.validTime,
          },
          direction:
            direction && compass
              ? {
                  degrees: direction.value,
                  compass,
                  validTime: direction.validTime,
                }
              : null,
        }
      : null,
    source: snapshot.source,
    licence: snapshot.licence,
  }
}

export type ForecastPhase =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'loaded'; snapshot: ClimateSnapshot | null }

export type ForecastPanelState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; view: CityForecastView }
  | { kind: 'empty' }
  | { kind: 'error'; message: string }

/**
 * The single state mapping used by the panel. Keeping loading, empty and error
 * distinct is what stops an absent or stale snapshot being styled as current.
 */
export function forecastPanelState(
  cityKey: CityKey | null,
  phase: ForecastPhase,
  now: number,
): ForecastPanelState {
  if (!cityKey) return { kind: 'idle' }

  if (phase.kind === 'loading') return { kind: 'loading' }

  if (phase.kind === 'error') {
    return {
      kind: 'error',
      message: phase.message.trim() || 'Forecast data could not be loaded.',
    }
  }

  if (!phase.snapshot) return { kind: 'empty' }

  return {
    kind: 'ready',
    view: buildCityForecastView(cityKey, phase.snapshot, now),
  }
}
