import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { assessRisk } from '../risk/risk-engine.ts'
import { DEFAULT_THRESHOLDS } from '../risk/thresholds.ts'
import type { ClimatePoint, ClimateSnapshot, RiskAssessment } from '../risk/types.ts'
import {
  POLICY_ID,
  POLICY_INPUT_BYTES,
  POLICY_V1_THRESHOLD_KMH,
  POLICY_VERSION,
  buildEvidenceSummary,
  canonicalJson,
  decodePolicyInput,
  encodePolicyInput,
  hashEvidenceSummary,
  policyThresholdKmh,
  preparePolicyInput,
  referenceDecision,
} from './policy.ts'
import { generateWindAlertCircuit } from './tap02.ts'

const NOW = new Date('2026-11-29T12:00:00.000Z')
const HOUR = 60 * 60 * 1000
const CITY = 'lagos' as const

function pointsFor(variable: ClimatePoint['variable'], value: number, count = 8): ClimatePoint[] {
  const unit: ClimatePoint['unit'] =
    variable === 'wind_speed'
      ? 'kmh'
      : variable === 'temperature_2m'
        ? 'degC'
        : variable === 'wind_direction'
          ? 'deg'
          : variable === 'pressure_msl'
            ? 'hPa'
            : 'mm'

  return Array.from({ length: count }, (_, index) => ({
    variable,
    unit,
    value,
    validTime: new Date(NOW.getTime() + (index + 1) * 3 * HOUR).toISOString(),
    forecastStep: (index + 1) * 3,
  }))
}

function snapshotWithWind(wind: number, count = 8): ClimateSnapshot {
  return {
    cityKey: CITY,
    referenceTime: '2026-11-29T06:00:00.000Z',
    fetchedAt: '2026-11-29T11:00:00.000Z',
    source: 'ECMWF Open Data (IFS 0.25°)',
    licence: 'CC BY 4.0',
    points: [
      ...pointsFor('temperature_2m', 28),
      ...pointsFor('wind_speed', wind, count),
      ...pointsFor('wind_direction', 180),
      ...pointsFor('precipitation', 0.2),
      ...pointsFor('pressure_msl', 1010),
    ],
  }
}

function assessmentAt(wind: number): RiskAssessment {
  return assessRisk(CITY, snapshotWithWind(wind), { now: NOW })
}

describe('frozen wind policy threshold', () => {
  it('reads the existing Beaufort 6 boundary rather than a new constant', () => {
    const tier = DEFAULT_THRESHOLDS.wind.tiers.find(
      (candidate) => candidate.beaufort === DEFAULT_THRESHOLDS.wind.notableFromBeaufort,
    )

    assert.equal(policyThresholdKmh(), 39)
    assert.equal(policyThresholdKmh(), tier?.minKmh)
    assert.equal(POLICY_V1_THRESHOLD_KMH, 39)
  })

  it('keeps the policy identity frozen', () => {
    assert.equal(POLICY_ID, 'climaguard.wind_alert.v1')
    assert.equal(POLICY_VERSION, 1)
  })

  it('refuses a changed source threshold without a new policy version', () => {
    const changed = {
      ...DEFAULT_THRESHOLDS,
      wind: {
        ...DEFAULT_THRESHOLDS.wind,
        tiers: DEFAULT_THRESHOLDS.wind.tiers.map((tier) =>
          tier.beaufort === DEFAULT_THRESHOLDS.wind.notableFromBeaufort
            ? { ...tier, minKmh: 50 }
            : tier,
        ),
      },
    }

    assert.throws(
      () => policyThresholdKmh(changed),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        error.code === 'policy-version-mismatch',
    )
  })

  it('refuses an arbitrary circuit threshold under the frozen policy ID', () => {
    assert.throws(
      () => generateWindAlertCircuit(50),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        error.code === 'policy-version-mismatch',
    )
  })
})

describe('policy input quantization', () => {
  it('floors non-negative km/h and preserves integer thresholds', () => {
    const cases: Array<[number, number, boolean]> = [
      [0, 0, false],
      [38, 38, false],
      [38.6, 38, false],
      [38.9, 38, false],
      [38.999999, 38, false],
      [39, 39, true],
      [39.000001, 39, true],
      [39.1, 39, true],
      [39.999, 39, true],
      [40, 40, true],
      [50, 50, true],
      [65535, 65535, true],
    ]

    for (const [wind, expectedInput, expectedDecision] of cases) {
      const assessment = assessmentAt(wind)
      const input = preparePolicyInput(assessment)

      assert.ok(input, `expected a policy input for ${wind}`)
      assert.equal(input.windInputKmh, expectedInput, `wind ${wind}`)
      assert.equal(referenceDecision(input), expectedDecision, `wind ${wind}`)
    }
  })

  it('matches the engine at and around every boundary, including decimals', () => {
    const cases: Array<[number, boolean]> = [
      [38.4, false],
      [38.999999, false],
      [39, true],
      [39.000001, true],
      [49.9, true],
      [50, true],
      [50.000001, true],
      [61.999, true],
      [62, true],
      [117.999, true],
      [118, true],
    ]

    for (const [wind, expected] of cases) {
      const assessment = assessmentAt(wind)
      const input = preparePolicyInput(assessment)

      assert.ok(input)
      assert.equal(referenceDecision(input), expected, `wind ${wind}`)

      const verdict = assessment.verdicts.storm
      const engineAlert =
        verdict?.kind === 'classified' && verdict.beaufort >= DEFAULT_THRESHOLDS.wind.notableFromBeaufort
      assert.equal(engineAlert, expected, `engine wind ${wind}`)
    }
  })

  it('rejects invalid values instead of clamping or wrapping', () => {
    const invalid: Array<number> = [-0.1, Number.NaN, Number.POSITIVE_INFINITY, 65536]

    for (const wind of invalid) {
      const assessment = assessmentAt(0)
      assessment.evidence.maxWindSpeedKmh = wind

      assert.throws(
        () => preparePolicyInput(assessment),
        (error: unknown) =>
          error instanceof Error &&
          (error.name === 'PolicyInputError' || error.name === 'RangeError'),
        `wind ${wind}`,
      )
    }
  })

  it('returns null when the assessment is not ready', () => {
    assert.equal(preparePolicyInput(assessRisk(CITY, null, { now: NOW })), null)

    const stale = assessRisk(
      CITY,
      { ...snapshotWithWind(60), referenceTime: '2026-11-27T00:00:00.000Z' },
      { now: NOW },
    )
    assert.equal(stale.status, 'stale')
    assert.equal(preparePolicyInput(stale), null)

    const incomplete = assessRisk(CITY, snapshotWithWind(60, 4), { now: NOW })
    assert.equal(incomplete.status, 'incomplete')
    assert.equal(preparePolicyInput(incomplete), null)
  })

  it('returns null when a ready assessment has no wind maximum', () => {
    const assessment = assessmentAt(39)
    assessment.evidence.maxWindSpeedKmh = null

    assert.throws(
      () => preparePolicyInput(assessment),
      (error: unknown) => error instanceof Error && error.name === 'PolicyInputError',
    )
  })

  it('requires a usable storm verdict, not just a ready status', () => {
    const assessment = assessmentAt(60)
    assessment.verdicts.storm = {
      kind: 'unclassified',
      hazard: 'storm',
      reason: 'missing-data',
      detail: 'test',
    }

    assert.equal(preparePolicyInput(assessment), null)
  })

  it('does not issue a receipt when selected hazards omit storm', () => {
    const heatOnly = assessRisk(CITY, snapshotWithWind(60), { now: NOW, hazards: ['heat'] })
    const unsupportedOnly = assessRisk(CITY, snapshotWithWind(60), { now: NOW, hazards: ['flood'] })
    const windEnabled = assessRisk(CITY, snapshotWithWind(60), { now: NOW, hazards: ['storm'] })

    assert.equal(heatOnly.status, 'ready')
    assert.equal(heatOnly.verdicts.storm, undefined)
    assert.equal(preparePolicyInput(heatOnly), null)

    assert.equal(unsupportedOnly.status, 'ready')
    assert.equal(unsupportedOnly.verdicts.storm, undefined)
    assert.equal(preparePolicyInput(unsupportedOnly), null)

    assert.ok(windEnabled.verdicts.storm)
    assert.ok(preparePolicyInput(windEnabled))
  })
})

describe('policy input packing', () => {
  it('packs wind bits LSB-first and eligibility at bit 16', () => {
    const assessment = assessmentAt(39)
    const input = preparePolicyInput(assessment)
    assert.ok(input)

    assert.equal(POLICY_INPUT_BYTES, 3)
    assert.equal(encodePolicyInput(input), '0x270001')
    assert.deepEqual(decodePolicyInput('0x270001'), {
      windInputKmh: 39,
      eligible: true,
    })

    input.eligible = false
    assert.equal(encodePolicyInput(input), '0x270000')
    assert.equal(decodePolicyInput('0x270000').eligible, false)
  })

  it('round-trips the supported wind range', () => {
    for (const wind of [0, 1, 38, 39, 255, 256, 65535]) {
      const assessment = assessmentAt(wind)
      const input = preparePolicyInput(assessment)
      assert.ok(input)
      assert.deepEqual(decodePolicyInput(encodePolicyInput(input)), {
        windInputKmh: wind,
        eligible: true,
      })
    }
  })

  it('rejects malformed packed inputs', () => {
    for (const value of ['0x00', '0x2700', '0x27000100', 'not-hex']) {
      assert.throws(() => decodePolicyInput(value))
    }
  })
})

describe('evidence summary and hash', () => {
  function summaryFor(wind: number) {
    const assessment = assessmentAt(wind)
    const input = preparePolicyInput(assessment)
    assert.ok(input)
    return buildEvidenceSummary(assessment, input)
  }

  it('contains only derived, non-personal fields', () => {
    const summary = summaryFor(39)

    assert.deepEqual(Object.keys(summary).sort(), [
      'cityKey',
      'coverage',
      'eligible',
      'engineVersion',
      'fetchedAt',
      'forecastReferenceTime',
      'licence',
      'maxWindSpeedKmh',
      'policyId',
      'policyVersion',
      'schema',
      'source',
      'status',
      'thresholdKmh',
      'windInputKmh',
      'windowHours',
    ])
    assert.equal(summary.maxWindSpeedKmh, '39.000000')
    assert.equal(summary.windInputKmh, 39)
    assert.equal('userId' in summary, false)
    assert.equal('email' in summary, false)
    assert.equal('coordinates' in summary, false)
  })

  it('canonicalizes object key order and whitespace deterministically', () => {
    const first = { b: 2, a: 1, nested: { z: 'x', y: true } }
    const second = { nested: { y: true, z: 'x' }, a: 1, b: 2 }

    assert.equal(canonicalJson(first), '{"a":1,"b":2,"nested":{"y":true,"z":"x"}}')
    assert.equal(canonicalJson(first), canonicalJson(second))
  })

  it('reproduces the same SHA-256 from independently rebuilt summaries', async () => {
    const summary = summaryFor(39)
    const reordered = JSON.parse(
      JSON.stringify({
        windowHours: summary.windowHours,
        thresholdKmh: summary.thresholdKmh,
        windInputKmh: summary.windInputKmh,
        status: summary.status,
        source: summary.source,
        schema: summary.schema,
        policyVersion: summary.policyVersion,
        policyId: summary.policyId,
        maxWindSpeedKmh: summary.maxWindSpeedKmh,
        licence: summary.licence,
        forecastReferenceTime: summary.forecastReferenceTime,
        fetchedAt: summary.fetchedAt,
        eligible: summary.eligible,
        engineVersion: summary.engineVersion,
        coverage: summary.coverage,
        cityKey: summary.cityKey,
      }),
    )

    const first = await hashEvidenceSummary(summary)
    const second = await hashEvidenceSummary(reordered)

    assert.match(first, /^0x[0-9a-f]{64}$/)
    assert.equal(
      first,
      '0x73e7130176bbd4f2f49cc43e471f7f230c8cd08cc093ac3e877fa127a40aa545',
    )
    assert.equal(first, second)
    assert.notEqual(first, await hashEvidenceSummary(summaryFor(40)))
  })

  it('does not include raw forecast points', () => {
    const summary = summaryFor(39)
    assert.equal(JSON.stringify(summary).includes('points'), false)
    assert.equal(JSON.stringify(summary).includes('forecast_reference_time'), false)
  })
})
