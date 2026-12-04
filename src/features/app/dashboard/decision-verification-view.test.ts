import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  DISABLED_VERIFICATION_COPY,
  MISSING_VERIFICATION_COPY,
  circuitOutputDetail,
  circuitOutputLabel,
  localDecisionLabel,
  statusDescription,
  statusLabel,
} from './decision-verification-view.ts'

describe('decision verification status labels', () => {
  it('names every backend status', () => {
    assert.equal(statusLabel('match'), 'Match')
    assert.equal(statusLabel('disagreement'), 'Disagreement')
    assert.equal(statusLabel('unavailable'), 'Unavailable')
    assert.equal(statusLabel('disabled'), 'Disabled')
    assert.equal(statusLabel('not_eligible'), 'Not eligible')
  })

  it('falls back to a neutral label for an unknown status', () => {
    assert.equal(statusLabel('something-new'), 'Unknown')
  })

  it('describes the disabled state without implying a live check', () => {
    assert.match(statusDescription('disabled'), /disabled/i)
    assert.doesNotMatch(statusDescription('disabled'), /agree|match/i)
  })
})

describe('circuit output labels', () => {
  it('maps the circuit 0/1 output to a readable value', () => {
    assert.equal(circuitOutputLabel(1), 'Alert')
    assert.equal(circuitOutputLabel(0), 'No alert')
    assert.equal(circuitOutputLabel(null), '—')
  })

  it('keeps the raw 0/1 value in the evidence detail', () => {
    assert.equal(circuitOutputDetail(1), '1 (alert)')
    assert.equal(circuitOutputDetail(0), '0 (no alert)')
    assert.equal(circuitOutputDetail(null), '—')
  })
})

describe('local decision label', () => {
  it('prefers the backend-provided local decision', () => {
    assert.equal(localDecisionLabel(true, undefined), 'Alert')
    assert.equal(localDecisionLabel(false, undefined), 'No alert')
  })

  it('falls back to the assessment storm verdict when the check did not carry one', () => {
    assert.equal(localDecisionLabel(null, 'classified'), 'Alert')
    assert.equal(localDecisionLabel(undefined, 'below-threshold'), 'No alert')
  })

  it('never invents a decision without evidence', () => {
    assert.equal(localDecisionLabel(null, null), '—')
    assert.equal(localDecisionLabel(undefined, 'unknown'), '—')
  })
})

describe('disabled and missing copy', () => {
  it('states the evaluation is read-only and submits no transaction', () => {
    assert.match(DISABLED_VERIFICATION_COPY, /read-only/i)
    assert.match(DISABLED_VERIFICATION_COPY, /X Layer/)
    assert.match(DISABLED_VERIFICATION_COPY, /No transaction is submitted/i)
    assert.match(DISABLED_VERIFICATION_COPY, /disabled for this environment/i)
  })

  it('avoids on-chain settlement wording', () => {
    assert.doesNotMatch(DISABLED_VERIFICATION_COPY, /on-chain verification/i)
  })

  it('distinguishes a missing check from a disabled check', () => {
    assert.match(MISSING_VERIFICATION_COPY, /not available/i)
    assert.match(MISSING_VERIFICATION_COPY, /not a result/i)
    assert.notEqual(MISSING_VERIFICATION_COPY, DISABLED_VERIFICATION_COPY)
  })
})
