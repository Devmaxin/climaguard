import type { TapeoutCheckView } from '@/lib/brief/brief-contract'

/** Human label for a TapeOut check status. */
export function statusLabel(status: string): string {
  switch (status) {
    case 'match':
      return 'Match'
    case 'disagreement':
      return 'Disagreement'
    case 'unavailable':
      return 'Unavailable'
    case 'disabled':
      return 'Disabled'
    case 'not_eligible':
      return 'Not eligible'
    default:
      return 'Unknown'
  }
}

/** One-line explanation for a TapeOut check status. */
export function statusDescription(status: string): string {
  switch (status) {
    case 'match':
      return 'Independent verification agrees with local decision.'
    case 'disagreement':
      return 'Independent result differs; local assessment stands.'
    case 'unavailable':
      return 'Check could not complete; local verdict stands.'
    case 'disabled':
      return 'Feature disabled for this environment.'
    case 'not_eligible':
      return 'Assessment not eligible for verification.'
    default:
      return 'Verification status unknown.'
  }
}

/** Short label for the circuit's 0/1 output. */
export function circuitOutputLabel(circuitOutput: TapeoutCheckView['circuitOutput']): string {
  if (circuitOutput === 1) return 'Alert'
  if (circuitOutput === 0) return 'No alert'
  return '—'
}

/** Detailed label for the evidence table, keeping the raw 0/1 value visible. */
export function circuitOutputDetail(circuitOutput: TapeoutCheckView['circuitOutput']): string {
  if (circuitOutput === 1) return '1 (alert)'
  if (circuitOutput === 0) return '0 (no alert)'
  return '—'
}

/**
 * The local decision label.
 *
 * Prefer the backend-provided `localDecision` from the TapeOut response rather
 * than re-deriving it from the wind speed. When the check did not get far
 * enough to carry that field (for example, the RPC was unavailable), fall back
 * to the deterministic assessment's own storm verdict — never to a restated
 * numeric threshold.
 */
export function localDecisionLabel(
  localDecision: boolean | null | undefined,
  stormKind: string | null | undefined,
): string {
  if (localDecision === true) return 'Alert'
  if (localDecision === false) return 'No alert'
  if (stormKind === 'classified') return 'Alert'
  if (stormKind === 'below-threshold') return 'No alert'
  return '—'
}

/**
 * The disabled-state copy. Kept here so the wording can be asserted in tests
 * and stays precise: the evaluation is read-only and submits no transaction.
 */
export const DISABLED_VERIFICATION_COPY =
  'The independent TapeOut circuit evaluation is currently disabled for this environment. When enabled, ClimaGuard runs a read-only evaluation on X Layer that re-checks the wind-risk threshold comparison. No transaction is submitted.'

/** Wording used when the brief did not include a TapeOut check at all. */
export const MISSING_VERIFICATION_COPY =
  'Verification details are not available for this brief. This is not a result: no TapeOut evaluation was included with the response.'
