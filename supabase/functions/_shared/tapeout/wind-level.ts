/**
 * Policy-aligned wind-level mapping for the TapeOut comparator.
 *
 * WHY THIS EXISTS
 *   The deployed TapeOut circuit compares two four-bit unsigned numbers:
 *   `(input & 0x0f) >= (input >> 4)`. To use it as a wind check, ClimaGuard has
 *   to reduce its wind evidence to a four-bit level. That reduction is the one
 *   place where a mistake would let the circuit disagree with the frozen
 *   policy, so it is derived from `DEFAULT_THRESHOLDS` — never from a
 *   hand-written Beaufort table — and every boundary is asserted against the
 *   policy threshold.
 *
 * WHY NOT STANDARD BEAUFORT
 *   The standard scale starts Beaufort 6 at 10.8 m/s, which is 38.88 km/h. The
 *   frozen policy compares the *floored integer* km/h against 39, so 38.99 km/h
 *   is below threshold while a literal Beaufort conversion would call it level
 *   6. ClimaGuard therefore floors first (`Math.floor`, matching
 *   `preparePolicyInput`) and only then looks the level up in the policy's own
 *   tiers. The two tests then agree at every boundary:
 *     38.99 → 38 → below the 39 km/h tier → level < alert level
 *     39.00 → 39 → the 39 km/h tier        → level = alert level
 *
 * WHAT THE CIRCUIT DOES NOT DO
 *   The circuit receives two encoded four-bit levels. It never sees km/h and it
 *   cannot check the off-chain conversion. If the conversion is wrong, the
 *   circuit will faithfully return the wrong comparison.
 */

import { DEFAULT_THRESHOLDS, type RiskThresholds } from '../risk/thresholds.ts'
import { MAX_WIND_KMH, POLICY_V1_THRESHOLD_KMH, policyThresholdKmh } from '../policy/policy.ts'

/** Bits available in each nibble of the comparator input byte. */
export const LEVEL_NIBBLE_BITS = 4
export const MAX_LEVEL = (1 << LEVEL_NIBBLE_BITS) - 1

export type WindLevelErrorCode =
  | 'not-finite'
  | 'negative'
  | 'out-of-range'
  | 'invalid-threshold'
  | 'invalid-level'
  | 'level-out-of-range'

export class WindLevelError extends Error {
  readonly code: WindLevelErrorCode

  constructor(code: WindLevelErrorCode, message: string) {
    super(message)
    this.name = 'WindLevelError'
    this.code = code
  }
}

/**
 * The Beaufort number the frozen policy treats as notable, taken from the
 * configured tiers rather than restated. Version 1 is permanently bound to
 * Beaufort 6 == 39 km/h; a divergence is a new policy version, not a silent
 * remap under the same identity.
 */
export function policyAlertLevel(thresholds: RiskThresholds = DEFAULT_THRESHOLDS): number {
  // Throws unless the configured tier still starts at the frozen 39 km/h.
  policyThresholdKmh(thresholds)

  const alertLevel = thresholds.wind.notableFromBeaufort
  if (!Number.isInteger(alertLevel) || alertLevel < 1 || alertLevel > MAX_LEVEL) {
    throw new WindLevelError(
      'invalid-threshold',
      `The notable Beaufort number (${alertLevel}) does not fit the comparator's four-bit level.`,
    )
  }

  return alertLevel
}

/**
 * Wind level for the comparator: the highest configured tier the floored wind
 * speed reaches. Anything below the lowest tier maps to `alertLevel - 1`,
 * which is the strongest statement the four-bit level can make about "below
 * alert" without inventing a band the policy does not define.
 */
export function policyWindLevel(
  maxWindSpeedKmh: number,
  thresholds: RiskThresholds = DEFAULT_THRESHOLDS,
): number {
  if (typeof maxWindSpeedKmh !== 'number' || !Number.isFinite(maxWindSpeedKmh)) {
    throw new WindLevelError('not-finite', 'Wind speed must be a finite number.')
  }
  if (maxWindSpeedKmh < 0) {
    throw new WindLevelError('negative', 'Wind speed must be non-negative.')
  }
  if (maxWindSpeedKmh > MAX_WIND_KMH) {
    throw new WindLevelError(
      'out-of-range',
      `Wind speed ${maxWindSpeedKmh} km/h is outside the policy range.`,
    )
  }

  // The policy floors before comparing, so the level must floor too.
  const floored = Math.floor(Object.is(maxWindSpeedKmh, -0) ? 0 : maxWindSpeedKmh)

  let level: number | null = null
  for (const tier of thresholds.wind.tiers) {
    if (floored >= tier.minKmh) level = tier.beaufort
  }

  if (level === null) {
    const below = policyAlertLevel(thresholds) - 1
    if (below < 0) {
      throw new WindLevelError('invalid-threshold', 'No level is available below the alert tier.')
    }
    return below
  }

  if (!Number.isInteger(level) || level < 0 || level > MAX_LEVEL) {
    throw new WindLevelError(
      'level-out-of-range',
      `Tier Beaufort number ${level} does not fit the comparator's four-bit level.`,
    )
  }

  return level
}

/**
 * Encode the comparator input byte: high nibble is the alert level, low nibble
 * is the observed level. Both nibbles are range-checked so a mapping bug can
 * never silently wrap into the other nibble.
 */
export function encodeLevelComparatorInput(
  windLevel: number,
  thresholds: RiskThresholds = DEFAULT_THRESHOLDS,
): string {
  const alertLevel = policyAlertLevel(thresholds)

  for (const [name, value] of [
    ['wind level', windLevel],
    ['alert level', alertLevel],
  ] as const) {
    if (!Number.isInteger(value) || value < 0 || value > MAX_LEVEL) {
      throw new WindLevelError(
        'level-out-of-range',
        `The ${name} (${value}) does not fit in a four-bit nibble.`,
      )
    }
  }

  const byte = (alertLevel << LEVEL_NIBBLE_BITS) | windLevel

  return `0x${byte.toString(16).padStart(2, '0')}`
}

/** Split an encoded comparator input back into its two nibbles. */
export function decodeLevelComparatorInput(encoded: string): { windLevel: number; alertLevel: number } {
  if (!/^0x[0-9a-fA-F]{2}$/.test(encoded)) {
    throw new WindLevelError('invalid-level', 'A comparator input must be exactly one byte.')
  }

  const byte = Number.parseInt(encoded.slice(2), 16)

  return {
    windLevel: byte & 0x0f,
    alertLevel: byte >> LEVEL_NIBBLE_BITS,
  }
}

/**
 * The level-level decision the circuit is expected to compute. Used to prove,
 * before any call, that the encoding agrees with the policy predicate.
 */
export function levelDecision(
  windLevel: number,
  thresholds: RiskThresholds = DEFAULT_THRESHOLDS,
): boolean {
  return windLevel >= policyAlertLevel(thresholds)
}

/** The frozen 39 km/h boundary, re-exported so callers need not restate it. */
export const POLICY_ALERT_THRESHOLD_KMH = POLICY_V1_THRESHOLD_KMH
