/**
 * The additive step that runs after a deterministic assessment: map the wind
 * evidence to a four-bit level, encode it, evaluate the existing TapeOut
 * comparator at a pinned block, and record whether the circuit agreed.
 *
 * This never changes the assessment. It is a cross-check that can be missing
 * (RPC down, metadata changed) or can disagree; in both cases the deterministic
 * brief stands exactly as it was computed.
 */

import type { RiskAssessment } from '../risk/types.ts'
import { DEFAULT_THRESHOLDS, type RiskThresholds } from '../risk/thresholds.ts'
import {
  POLICY_ID,
  POLICY_VERSION,
  PolicyInputError,
  preparePolicyInput,
  referenceDecision,
} from '../policy/policy.ts'
import {
  ATROPYLE_CIRCUIT_ID,
  ATROPYLE_PROCESSOR,
  X_LAYER_CHAIN_ID,
  evaluateComparator,
  type TapeoutClientConfig,
  type TapeoutEvidence,
} from './comparator.ts'
import {
  encodeLevelComparatorInput,
  levelDecision,
  policyAlertLevel,
  policyWindLevel,
  WindLevelError,
} from './wind-level.ts'

/**
 * The feature switch. Only the exact string `true` enables the check: unset,
 * `false`, `TRUE`, `1` and anything else all disable it.
 */
export function isTapeoutEnabled(value: string | undefined | null): boolean {
  return value === 'true'
}

export type TapeoutCheckOptions = TapeoutClientConfig & {
  /** `false` disables the check entirely: no call, no evidence, no claim. */
  enabled?: boolean
  thresholds?: RiskThresholds
}

function notEligible(): TapeoutEvidence {
  return {
    schema: 'climaguard.tapeout-check.v1',
    status: 'not_eligible',
    chainId: X_LAYER_CHAIN_ID,
    processor: ATROPYLE_PROCESSOR,
    circuitId: ATROPYLE_CIRCUIT_ID,
    netlistHash: null,
    identityBlock: null,
    policyId: POLICY_ID,
    policyVersion: POLICY_VERSION,
    windLevel: null,
    alertLevel: null,
    encodedInput: null,
    circuitOutput: null,
    localDecision: null,
    blockNumber: null,
    verification: 'not-confirmed',
  }
}

export function disabledEvidence(): TapeoutEvidence {
  return {
    ...notEligible(),
    status: 'disabled',
  }
}

/** Evidence for a check that could not be completed, with the reason kept. */
export function unavailableEvidence(reason: TapeoutEvidence['reason']): TapeoutEvidence {
  return {
    ...notEligible(),
    status: 'unavailable',
    reason,
  }
}

/**
 * Run the cross-check for one assessment.
 *
 * Guard rails, in order:
 *   * Ineligible assessments (stale, incomplete, no data, no usable storm
 *     verdict — which includes heat-only preferences) are skipped outright and
 *     never reach the network.
 *   * Non-finite, negative or out-of-range wind cannot be encoded; it is
 *     skipped as ineligible rather than treated as "no alert".
 *   * The level mapping is re-checked against the policy predicate before any
 *     call, so a mapping bug can never produce a confident wrong answer.
 */
export async function evaluateWindCheck(
  assessment: RiskAssessment,
  options: TapeoutCheckOptions = {},
): Promise<TapeoutEvidence> {
  if (options.enabled === false) return disabledEvidence()

  const thresholds = options.thresholds ?? DEFAULT_THRESHOLDS

  let input
  try {
    input = preparePolicyInput(assessment, thresholds)
  } catch (error) {
    if (error instanceof PolicyInputError) {
      // A threshold that no longer matches the frozen policy is a configuration
      // fault, not an ineligible assessment: say so instead of skipping quietly.
      const drifted =
        error.code === 'policy-version-mismatch' || error.code === 'invalid-threshold'
      return drifted
        ? { ...notEligible(), status: 'unavailable', reason: 'mapping-mismatch' }
        : notEligible()
    }
    throw error
  }

  if (!input) return notEligible()

  let windLevel: number
  let alertLevel: number
  let encodedInput: string
  let localDecision: boolean

  try {
    alertLevel = policyAlertLevel(thresholds)
    windLevel = policyWindLevel(input.maxWindSpeedKmh, thresholds)
    encodedInput = encodeLevelComparatorInput(windLevel, thresholds)
    localDecision = referenceDecision(input)
  } catch (error) {
    if (error instanceof WindLevelError || error instanceof PolicyInputError) {
      return { ...notEligible(), status: 'unavailable', reason: 'mapping-mismatch' }
    }
    throw error
  }

  // The circuit compares levels. If those levels do not reproduce the policy
  // predicate, the encoding is wrong and no call should be made at all.
  if (levelDecision(windLevel, thresholds) !== localDecision) {
    return {
      ...notEligible(),
      status: 'unavailable',
      reason: 'mapping-mismatch',
      windLevel,
      alertLevel,
      encodedInput,
      localDecision,
    }
  }

  return evaluateComparator({ encodedInput, localDecision, windLevel, alertLevel }, {
    ...options,
    // Optional feature, strict budget: this check never retries.
    retries: 0,
  })
}
