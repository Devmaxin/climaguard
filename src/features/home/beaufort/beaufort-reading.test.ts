import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { assessRisk } from '../../../../supabase/functions/_shared/risk/risk-engine.ts'
import { DEFAULT_THRESHOLDS } from '../../../../supabase/functions/_shared/risk/thresholds.ts'
import {
  MAX_WIND_KMH,
  MIN_WIND_KMH,
  readBeaufort,
} from './beaufort-reading.ts'

const NOW = Date.parse('2026-11-29T12:00:00.000Z')
const STEP_MS = 3 * 60 * 60 * 1000

function snapshot(maxKmh: number) {
  const points = []

  for (let step = 1; step <= 8; step += 1) {
    const validTime = new Date(NOW + step * STEP_MS).toISOString()
    const common = { validTime, forecastStep: step * 3 }

    points.push(
      { ...common, variable: 'wind_speed' as const, unit: 'kmh' as const, value: maxKmh },
      { ...common, variable: 'temperature_2m' as const, unit: 'degC' as const, value: 24 },
      { ...common, variable: 'precipitation' as const, unit: 'mm' as const, value: 0 },
    )
  }

  return {
    cityKey: 'lagos' as const,
    referenceTime: new Date(NOW - 60 * 60 * 1000).toISOString(),
    fetchedAt: new Date(NOW - 30 * 60 * 1000).toISOString(),
    source: 'ecmwf-opendata',
    licence: 'CC BY 4.0',
    points,
  }
}

const boundaries = [
  { kmh: 0, id: null },
  { kmh: 38, id: null },
  { kmh: 39, id: 'wind_beaufort_6' },
  { kmh: 49, id: 'wind_beaufort_6' },
  { kmh: 50, id: 'wind_beaufort_7' },
  { kmh: 61, id: 'wind_beaufort_7' },
  { kmh: 62, id: 'wind_beaufort_8' },
  { kmh: 74, id: 'wind_beaufort_8' },
  { kmh: 75, id: 'wind_beaufort_9' },
  { kmh: 88, id: 'wind_beaufort_9' },
  { kmh: 89, id: 'wind_beaufort_10' },
  { kmh: 102, id: 'wind_beaufort_10' },
  { kmh: 103, id: 'wind_beaufort_11' },
  { kmh: 117, id: 'wind_beaufort_11' },
  { kmh: 118, id: 'wind_beaufort_12' },
  { kmh: 150, id: 'wind_beaufort_12' },
] as const

describe('Beaufort explorer boundaries', () => {
  for (const { kmh, id } of boundaries) {
    it(`classifies ${kmh} km/h as ${id ?? 'below threshold'}`, () => {
      const reading = readBeaufort(kmh)

      assert.ok(reading)
      assert.equal(reading.valueKmh, kmh)
      assert.equal(reading.tier?.id ?? null, id)
    })
  }

  it('uses inclusive lower bounds at every tier', () => {
    for (const tier of DEFAULT_THRESHOLDS.wind.tiers) {
      const at = readBeaufort(tier.minKmh)
      const below = readBeaufort(tier.minKmh - 0.01)
      const above = readBeaufort(tier.minKmh + 0.01)

      assert.equal(at?.tier?.id, tier.id)
      assert.notEqual(below?.tier?.id, tier.id)
      assert.equal(above?.tier?.id, tier.id)
    }
  })

  it('reports the crossed and next thresholds', () => {
    const reading = readBeaufort(62)

    assert.equal(reading?.thresholdKmh, 62)
    assert.equal(reading?.nextTier?.minKmh, 75)
    assert.equal(readBeaufort(38)?.thresholdKmh, 39)
    assert.equal(readBeaufort(0)?.nextTier?.minKmh, 39)
    assert.equal(readBeaufort(118)?.nextTier, null)
  })
})

describe('Beaufort explorer input handling', () => {
  it('clamps finite values to the visible slider range', () => {
    const low = readBeaufort(-40)
    const high = readBeaufort(999)

    assert.equal(MIN_WIND_KMH, 0)
    assert.equal(MAX_WIND_KMH, 150)
    assert.equal(low?.valueKmh, MIN_WIND_KMH)
    assert.equal(low?.tier, null)
    assert.equal(high?.valueKmh, MAX_WIND_KMH)
    assert.equal(high?.tier?.id, 'wind_beaufort_12')
  })

  it('rejects non-finite input instead of inventing a classification', () => {
    assert.equal(readBeaufort(Number.NaN), null)
    assert.equal(readBeaufort(Number.POSITIVE_INFINITY), null)
    assert.equal(readBeaufort(Number.NEGATIVE_INFINITY), null)
  })

  it('explains that the classification is conditional on fresh, complete data', () => {
    const reading = readBeaufort(75)

    assert.match(reading?.explanation ?? '', /inclusive 75 km\/h boundary/)
    assert.match(reading?.explanation ?? '', /fresh and complete/)
  })
})

describe('frontend and Edge Function consistency', () => {
  for (const { kmh, id } of boundaries) {
    it(`agrees with assessRisk at ${kmh} km/h`, () => {
      const reading = readBeaufort(kmh)
      const assessment = assessRisk('lagos', snapshot(kmh), {
        now: new Date(NOW),
        hazards: ['storm'],
      })
      const verdict = assessment.verdicts.storm

      assert.ok(reading)
      assert.ok(verdict)

      if (id === null) {
        assert.equal(verdict.kind, 'below-threshold')
        assert.equal(reading.tier, null)
      } else {
        assert.equal(verdict.kind, 'classified')
        assert.equal(verdict.kind === 'classified' ? verdict.severityId : null, id)
        assert.equal(reading.tier?.id, id)
      }
    })
  }
})
