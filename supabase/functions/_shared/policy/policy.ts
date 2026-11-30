/**
 * Frozen ClimaGuard wind-alert policy, Phase 1.
 *
 * The policy is deliberately pure: preparation, bit packing and evidence
 * hashing do not call a model, the network, a database or the clock. The
 * threshold is read from the existing risk policy, never restated here.
 */

import { DEFAULT_THRESHOLDS, type RiskThresholds } from '../risk/thresholds.ts'
import type { RiskAssessment } from '../risk/types.ts'

export const POLICY_ID = 'climaguard.wind_alert.v1'
export const POLICY_VERSION = 1
/**
 * Version 1 is permanently bound to the Beaufort 6 boundary. A source risk
 * change that moves this value is a new policy version and a new circuit, not
 * a silent update under the same identity.
 */
export const POLICY_V1_THRESHOLD_KMH = 39
export const ENGINE_VERSION = 'climaguard-risk-engine/v1'
export const WIND_BITS = 16
export const ELIGIBLE_BIT = WIND_BITS
export const POLICY_INPUT_BITS = WIND_BITS + 1
export const POLICY_INPUT_BYTES = Math.ceil(POLICY_INPUT_BITS / 8)
export const MAX_WIND_KMH = (1 << WIND_BITS) - 1

export type PolicyInput = {
  /** The engine's unmodified evidence value. */
  maxWindSpeedKmh: number
  /** Exact threshold from the existing risk policy, in km/h. */
  thresholdKmh: number
  /** floor(maxWindSpeedKmh), preserving every integer threshold boundary. */
  windInputKmh: number
  eligible: boolean
}

export type EvidenceSummary = {
  schema: 'climaguard.evidence.v1'
  policyId: typeof POLICY_ID
  policyVersion: typeof POLICY_VERSION
  engineVersion: typeof ENGINE_VERSION
  cityKey: RiskAssessment['cityKey']
  forecastReferenceTime: string | null
  fetchedAt: string | null
  source: string | null
  licence: string | null
  status: RiskAssessment['status']
  windowHours: number
  maxWindSpeedKmh: string
  windInputKmh: number
  eligible: boolean
  thresholdKmh: number
  coverage: {
    wind_speed: {
      observed: number
      expected: number
    }
  }
}

export class PolicyInputError extends Error {
  readonly code:
    | 'not-ready'
    | 'missing-wind'
    | 'not-finite'
    | 'negative'
    | 'out-of-range'
    | 'invalid-threshold'
    | 'policy-version-mismatch'

  constructor(code: PolicyInputError['code'], message: string) {
    super(message)
    this.name = 'PolicyInputError'
    this.code = code
  }
}

/**
 * The threshold is the lower bound of the tier the existing engine treats as
 * notable (Beaufort 6 by default). Looking it up by Beaufort number means a
 * changed threshold cannot drift away from the frozen policy unnoticed.
 */
export function policyThresholdKmh(thresholds: RiskThresholds = DEFAULT_THRESHOLDS): number {
  const tier = thresholds.wind.tiers.find(
    (candidate) => candidate.beaufort === thresholds.wind.notableFromBeaufort,
  )

  if (!tier || !Number.isInteger(tier.minKmh) || tier.minKmh < 0 || tier.minKmh > MAX_WIND_KMH) {
    throw new PolicyInputError(
      'invalid-threshold',
      'The configured notable wind tier has no valid integer km/h boundary.',
    )
  }

  if (tier.minKmh !== POLICY_V1_THRESHOLD_KMH) {
    throw new PolicyInputError(
      'policy-version-mismatch',
      `Policy v${POLICY_VERSION} is frozen at ${POLICY_V1_THRESHOLD_KMH} km/h, but the risk policy now reports ${tier.minKmh} km/h. Create a new policy version and circuit.`,
    )
  }

  return tier.minKmh
}

/**
 * Only a classified or below-threshold storm verdict counts as a usable
 * assessment. An omitted storm verdict (hazard preferences excluded it) or an
 * unclassified verdict (stale/missing evidence) must not produce a receipt.
 */
function hasUsableStormVerdict(assessment: RiskAssessment): boolean {
  const verdict = assessment.verdicts?.storm
  if (!verdict || verdict.kind === 'unclassified') return false

  return Number.isFinite(verdict.observedKmh) && Number.isFinite(verdict.thresholdKmh)
}

/** Returns null when there is no validated evidence to evaluate. */
export function preparePolicyInput(
  assessment: RiskAssessment,
  thresholds: RiskThresholds = DEFAULT_THRESHOLDS,
): PolicyInput | null {
  if (assessment.status !== 'ready') return null
  if (!hasUsableStormVerdict(assessment)) return null

  const maxWindSpeedKmh = assessment.evidence.maxWindSpeedKmh

  if (maxWindSpeedKmh === null) {
    throw new PolicyInputError('missing-wind', 'A ready assessment has no maximum wind speed.')
  }
  if (!Number.isFinite(maxWindSpeedKmh)) {
    throw new PolicyInputError('not-finite', 'Wind speed must be finite.')
  }
  if (maxWindSpeedKmh < 0) {
    throw new PolicyInputError('negative', 'Wind speed must be non-negative.')
  }
  if (maxWindSpeedKmh > MAX_WIND_KMH) {
    throw new PolicyInputError(
      'out-of-range',
      `Wind speed ${maxWindSpeedKmh} km/h is outside the 16-bit policy range.`,
    )
  }

  const thresholdKmh = policyThresholdKmh(thresholds)
  const windInputKmh = Math.floor(Object.is(maxWindSpeedKmh, -0) ? 0 : maxWindSpeedKmh)

  return {
    maxWindSpeedKmh,
    thresholdKmh,
    windInputKmh,
    eligible: true,
  }
}

/** The exact predicate the circuit must reproduce. */
export function referenceDecision(input: PolicyInput): boolean {
  return input.eligible && input.windInputKmh >= input.thresholdKmh
}

/**
 * Pack the policy input LSB-first: bits 0..15 are the wind value, bit 16 is
 * eligibility. This matches TAP-02 §5 and the generated netlist.
 */
export function encodePolicyInput(input: PolicyInput): string {
  const bytes = new Uint8Array(POLICY_INPUT_BYTES)
  const setBit = (bit: number, value: boolean) => {
    if (value) bytes[Math.floor(bit / 8)] |= 1 << (bit % 8)
  }

  for (let bit = 0; bit < WIND_BITS; bit += 1) {
    setBit(bit, ((input.windInputKmh >>> bit) & 1) === 1)
  }
  setBit(ELIGIBLE_BIT, input.eligible)

  return `0x${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

export function decodePolicyInput(hex: string): { windInputKmh: number; eligible: boolean } {
  if (!/^0x[0-9a-fA-F]{6}$/.test(hex)) {
    throw new PolicyInputError('out-of-range', 'Policy input must be exactly 3 bytes.')
  }

  const bytes = new Uint8Array(3)
  for (let index = 0; index < 3; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(2 + index * 2, 4 + index * 2), 16)
  }

  let windInputKmh = 0
  for (let bit = 0; bit < WIND_BITS; bit += 1) {
    if ((bytes[Math.floor(bit / 8)] & (1 << (bit % 8))) !== 0) {
      windInputKmh |= 1 << bit
    }
  }

  return {
    windInputKmh: windInputKmh >>> 0,
    eligible: (bytes[Math.floor(ELIGIBLE_BIT / 8)] & (1 << (ELIGIBLE_BIT % 8))) !== 0,
  }
}

/** Build the public, non-personal summary committed to by evidenceHash. */
export function buildEvidenceSummary(
  assessment: RiskAssessment,
  input: PolicyInput,
): EvidenceSummary {
  const windCoverage = assessment.evidence.coverage.wind_speed ?? { observed: 0, expected: 0 }
  const maxWindSpeedKmh = assessment.evidence.maxWindSpeedKmh

  if (maxWindSpeedKmh === null || !Number.isFinite(maxWindSpeedKmh)) {
    throw new PolicyInputError('missing-wind', 'Cannot summarise evidence without a wind maximum.')
  }

  return {
    schema: 'climaguard.evidence.v1',
    policyId: POLICY_ID,
    policyVersion: POLICY_VERSION,
    engineVersion: ENGINE_VERSION,
    cityKey: assessment.cityKey,
    forecastReferenceTime: assessment.forecastReferenceTime,
    fetchedAt: assessment.fetchedAt,
    source: assessment.source,
    licence: assessment.licence,
    status: assessment.status,
    windowHours: assessment.evidence.windowHours,
    maxWindSpeedKmh: maxWindSpeedKmh.toFixed(6),
    windInputKmh: input.windInputKmh,
    eligible: input.eligible,
    thresholdKmh: input.thresholdKmh,
    coverage: {
      wind_speed: {
        observed: windCoverage.observed,
        expected: windCoverage.expected,
      },
    },
  }
}

/**
 * Deterministic JSON for hashing: sorted object keys, no whitespace, JSON
 * string escaping, and no non-finite numbers or undefined values.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null'

  switch (typeof value) {
    case 'string':
      return JSON.stringify(value)
    case 'boolean':
      return value ? 'true' : 'false'
    case 'number':
      if (!Number.isFinite(value)) {
        throw new TypeError('Canonical JSON does not allow non-finite numbers.')
      }
      return JSON.stringify(value)
    case 'object': {
      if (Array.isArray(value)) {
        return `[${value.map((item) => canonicalJson(item)).join(',')}]`
      }

      const record = value as Record<string, unknown>
      const keys = Object.keys(record).sort()
      return `{${keys
        .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
        .join(',')}}`
    }
    default:
      throw new TypeError(`Canonical JSON does not allow ${typeof value}.`)
  }
}

/** SHA-256 over UTF-8 canonical JSON, as a 0x-prefixed 32-byte hex string. */
export async function hashEvidenceSummary(summary: EvidenceSummary): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(summary))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')

  return `0x${hex}`
}
