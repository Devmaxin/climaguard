import { closestValidPoint, selectNewestRun } from '@/lib/climate/snapshot'
import { requireSupabase } from '@/lib/supabase/client'
import type {
  CityKey,
  ClimateUnit,
  ClimateVariable,
} from '@/lib/supabase/database.types'

export { STALE_AFTER_HOURS, isStale } from '@/lib/climate/freshness'

export type ClimatePoint = {
  variable: ClimateVariable
  unit: ClimateUnit
  value: number
  validTime: string
  forecastStep: number
}

export type ClimateSnapshot = {
  cityKey: CityKey
  referenceTime: string
  fetchedAt: string
  source: string
  licence: string
  points: ClimatePoint[]
}

export class ClimateError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ClimateError'
  }
}

type ForecastRow = {
  variable: ClimateVariable
  unit: ClimateUnit
  value: number
  valid_time: string
  forecast_step: number
  forecast_reference_time: string
  fetched_at: string
  source: string
  source_licence: string
}

function climateReadError(error: { code?: string }): ClimateError {
  return new ClimateError(
    error.code === '42501' || error.code === 'PGRST301'
      ? 'Forecast data is not readable right now. Try again shortly.'
      : 'Forecast data could not be loaded.',
  )
}

function snapshotFromRows(
  cityKey: CityKey,
  rows: ForecastRow[],
): ClimateSnapshot | null {
  const latestRun = selectNewestRun(rows)
  if (!latestRun) return null

  const { referenceTime, rows: latest } = latestRun

  return {
    cityKey,
    referenceTime,
    fetchedAt: latest[0].fetched_at,
    source: latest[0].source,
    licence: latest[0].source_licence,
    points: latest.map((row) => ({
      variable: row.variable,
      unit: row.unit,
      value: row.value,
      validTime: row.valid_time,
      forecastStep: row.forecast_step,
    })),
  }
}

/**
 * Reads the newest stored model run for one city. Returns null when nothing
 * has been ingested yet — the caller renders an honest "no data" state rather
 * than inventing a forecast.
 */
export async function fetchClimateSnapshot(cityKey: CityKey): Promise<ClimateSnapshot | null> {
  const supabase = requireSupabase()

  const { data, error } = await supabase
    .from('climate_forecasts')
    .select(
      'variable, unit, value, valid_time, forecast_step, forecast_reference_time, fetched_at, source, source_licence',
    )
    .eq('city_key', cityKey)
    .order('forecast_reference_time', { ascending: false })
    .order('valid_time', { ascending: true })
    .limit(2000)

  if (error) throw climateReadError(error)

  return snapshotFromRows(cityKey, (data ?? []) as ForecastRow[])
}

/**
 * Reads only the newest stored cycle for one city: one reference-time lookup,
 * then the rows belonging to that run. The landing preview uses this instead of
 * downloading every retained cycle and filtering in the browser.
 */
export async function fetchLatestClimateSnapshot(
  cityKey: CityKey,
): Promise<ClimateSnapshot | null> {
  const supabase = requireSupabase()

  const { data: runRows, error: runError } = await supabase
    .from('climate_forecasts')
    .select('forecast_reference_time')
    .eq('city_key', cityKey)
    .order('forecast_reference_time', { ascending: false })
    .limit(1)

  if (runError) throw climateReadError(runError)

  const referenceTime = runRows?.[0]?.forecast_reference_time
  if (!referenceTime) return null

  const { data, error } = await supabase
    .from('climate_forecasts')
    .select(
      'variable, unit, value, valid_time, forecast_step, forecast_reference_time, fetched_at, source, source_licence',
    )
    .eq('city_key', cityKey)
    .eq('forecast_reference_time', referenceTime)
    .order('valid_time', { ascending: true })
    .limit(200)

  if (error) throw climateReadError(error)

  return snapshotFromRows(cityKey, (data ?? []) as ForecastRow[])
}

/** The point for one variable whose valid time is closest to `at`. */
export function closestPoint(
  points: ClimatePoint[],
  variable: ClimateVariable,
  at: Date = new Date(),
): ClimatePoint | null {
  return closestValidPoint(points, variable, at.getTime())
}

/** The series for one variable, ordered by valid time, limited to a window. */
export function seriesFrom(
  points: ClimatePoint[],
  variable: ClimateVariable,
  from: Date = new Date(),
): ClimatePoint[] {
  return points
    .filter((point) => point.variable === variable && Date.parse(point.validTime) >= from.getTime())
    .sort((a, b) => Date.parse(a.validTime) - Date.parse(b.validTime))
}
