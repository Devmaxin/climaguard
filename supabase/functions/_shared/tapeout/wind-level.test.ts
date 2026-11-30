import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { DEFAULT_THRESHOLDS, type RiskThresholds } from '../risk/thresholds.ts'
import { POLICY_V1_THRESHOLD_KMH } from '../policy/policy.ts'
import {
  MAX_LEVEL,
  WindLevelError,
  decodeLevelComparatorInput,
  encodeLevelComparatorInput,
  levelDecision,
  policyAlertLevel,
  policyWindLevel,
} from './wind-level.ts'

const ALERT = policyAlertLevel()

describe('policy-aligned wind level', () => {
  it('takes the alert level from the configured Beaufort tier', () => {
    assert.equal(ALERT, 6)
    assert.equal(ALERT, DEFAULT_THRESHOLDS.wind.notableFromBeaufort)
    assert.equal(POLICY_V1_THRESHOLD_KMH, 39)
  })

  it('floors before leveling, matching the frozen integer comparison', () => {
    // The whole point of this mapping: a literal Beaufort conversion would put
    // 38.88 km/h at level 6 while the policy, which floors, calls it 38.
    assert.equal(policyWindLevel(38), 5)
    assert.equal(policyWindLevel(38.99), 5)
    assert.equal(policyWindLevel(39), 6)
    assert.equal(policyWindLevel(39.0), 6)
  })

  it('agrees with the policy at every tier boundary', () => {
    const cases: [number, number][] = [
      [0, 5],
      [38.0, 5],
      [38.99, 5],
      [39.0, 6],
      [49.0, 6],
      [49.99, 6],
      [50.0, 7],
      [61.0, 7],
      [61.99, 7],
      [62.0, 8],
      [75.0, 9],
      [89.0, 10],
      [103.0, 11],
      [118.0, 12],
      [200.0, 12],
    ]

    for (const [kmh, level] of cases) {
      assert.equal(policyWindLevel(kmh), level, `${kmh} km/h`)
      assert.equal(
        level >= ALERT,
        Math.floor(kmh) >= POLICY_V1_THRESHOLD_KMH,
        `${kmh} km/h must agree with the policy predicate`,
      )
    }
  })

  it('never lets the level contradict the policy between 0 and 400 km/h', () => {
    for (let kmh = 0; kmh <= 400; kmh += 0.25) {
      const level = policyWindLevel(kmh)
      assert.equal(
        level >= ALERT,
        Math.floor(kmh) >= POLICY_V1_THRESHOLD_KMH,
        `${kmh} km/h produced level ${level}`,
      )
    }
  })

  it('refuses values that could only ever become an alert', () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      assert.throws(() => policyWindLevel(value), WindLevelError)
    }
    assert.throws(() => policyWindLevel(-1), WindLevelError)
    assert.throws(() => policyWindLevel(65536), WindLevelError)
  })

  it('cannot drift away from the frozen policy', () => {
    const moved: RiskThresholds = {
      ...DEFAULT_THRESHOLDS,
      wind: {
        ...DEFAULT_THRESHOLDS.wind,
        tiers: DEFAULT_THRESHOLDS.wind.tiers.map((tier) =>
          tier.beaufort === 6 ? { ...tier, minKmh: 40 } : tier,
        ),
      },
    }

    assert.throws(() => policyAlertLevel(moved), /policy v1 is frozen/i)
    assert.throws(() => policyWindLevel(39, moved), /policy v1 is frozen/i)
  })

  it('refuses a notable level that has no configured tier', () => {
    const tooHigh: RiskThresholds = {
      ...DEFAULT_THRESHOLDS,
      wind: { ...DEFAULT_THRESHOLDS.wind, notableFromBeaufort: 16 },
    }

    // Either the tier lookup or the nibble check rejects it; both throw.
    assert.throws(() => policyAlertLevel(tooHigh))
  })
})

describe('comparator input encoding', () => {
  it('puts the alert level in the high nibble and the wind level in the low one', () => {
    assert.equal(encodeLevelComparatorInput(6), '0x66')
    assert.equal(encodeLevelComparatorInput(5), '0x65')
    assert.equal(encodeLevelComparatorInput(12), '0x6c')
    assert.deepEqual(decodeLevelComparatorInput('0x6c'), { windLevel: 12, alertLevel: 6 })
  })

  it('rejects a level that would spill into the other nibble', () => {
    for (const level of [-1, 16, 255, 1.5, Number.NaN]) {
      assert.throws(() => encodeLevelComparatorInput(level), WindLevelError)
    }
    assert.throws(() =>
      encodeLevelComparatorInput(0, {
        ...DEFAULT_THRESHOLDS,
        wind: { ...DEFAULT_THRESHOLDS.wind, notableFromBeaufort: 20 },
      }),
    )
  })

  it('rejects malformed encoded input', () => {
    for (const encoded of ['0x6', '0x666', '66', '0xzz']) {
      assert.throws(() => decodeLevelComparatorInput(encoded), WindLevelError)
    }
  })

  it('reports the alert boundary the circuit is expected to compute', () => {
    assert.equal(levelDecision(5), false)
    assert.equal(levelDecision(6), true)
    assert.equal(levelDecision(MAX_LEVEL), true)
  })
})
