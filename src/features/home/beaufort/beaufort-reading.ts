/**
 * Pure reading for the landing Beaufort explorer.
 *
 * It imports the same threshold table and inclusive `windTierFor` used by the
 * Edge Function. There is no second classification rule here.
 */

import {
  DEFAULT_THRESHOLDS,
  windTierFor,
  type RiskThresholds,
  type WindTier,
} from '../../../../supabase/functions/_shared/risk/thresholds.ts'

/** The explorer's own control range. These are UI bounds, not new tiers. */
export const MIN_WIND_KMH = 0
export const MAX_WIND_KMH = 150
export const DEFAULT_WIND_KMH = 44

export type BeaufortReading = {
  valueKmh: number
  tier: WindTier | null
  /** The tier whose lower bound was crossed, or the first tier when none was. */
  thresholdKmh: number | null
  nextTier: WindTier | null
  source: string
  explanation: string
}

function formatKmh(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

/**
 * Returns null for a non-finite input. Finite values outside the control range
 * are clamped so callers cannot produce a tier from impossible input while the
 * native slider still exposes the visible 0–150 km/h bounds.
 */
export function readBeaufort(
  value: number,
  thresholds: RiskThresholds = DEFAULT_THRESHOLDS,
): BeaufortReading | null {
  if (!Number.isFinite(value)) return null

  const valueKmh = Math.min(MAX_WIND_KMH, Math.max(MIN_WIND_KMH, value))
  const tier = windTierFor(valueKmh, thresholds)
  const first = thresholds.wind.tiers[0] ?? null
  const nextTier =
    thresholds.wind.tiers.find((entry) => entry.minKmh > valueKmh) ?? null
  const thresholdKmh = tier?.minKmh ?? first?.minKmh ?? null

  const explanation = tier
    ? `At ${formatKmh(valueKmh)} km/h, the wind reaches the inclusive ${tier.minKmh} km/h boundary for ${tier.label}. A real tier also requires fresh and complete data.`
    : `At ${formatKmh(valueKmh)} km/h, the wind stays below ${
        first ? `${first.label} at ${first.minKmh} km/h` : 'the first reported tier'
      }. ClimaGuard reports below threshold, not a storm tier.`

  return {
    valueKmh,
    tier,
    thresholdKmh,
    nextTier,
    source: thresholds.wind.source,
    explanation,
  }
}
