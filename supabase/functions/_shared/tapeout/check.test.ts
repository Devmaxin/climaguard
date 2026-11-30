import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { assessRisk } from '../risk/risk-engine.ts'
import { DEFAULT_THRESHOLDS, type RiskThresholds } from '../risk/thresholds.ts'
import type { ClimatePoint, ClimateSnapshot } from '../risk/types.ts'
import type { HazardInterest } from '../../../../src/lib/supabase/database.types.ts'
import { composeDeterministicBrief } from '../../daily-brief/brief-core.ts'
import { evaluateWindCheck, isTapeoutEnabled } from './check.ts'
import { SELECTORS, type TapeoutTransport } from './comparator.ts'

const NOW = new Date('2026-11-29T12:00:00.000Z')
const HOUR = 60 * 60 * 1000
const CITY = 'lagos' as const
const NETLIST =
  '000000020000020000000a000006000000070000070000000300000c000000030000030000000c' +
  '00000c0000000e00000f0000000b0000100000000d000011000000080000080000000400001300' +
  '000004000004000000130000130000001500001600000012000017000000140000180000000900' +
  '00090000000500001a000000050000050000001a00001a0000001c00001d0000001900001e0000' +
  '001b00001f0000002000002000000021000021'

const word = (value: number | bigint): string => BigInt(value).toString(16).padStart(64, '0')
const bytesReturn = (body: string): string =>
  `0x${word(32)}${word(body.length / 2)}${body.padEnd(Math.ceil(body.length / 64) * 64, '0')}`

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

function snapshot(wind: number, overrides: Partial<ClimateSnapshot> = {}, windCount = 8): ClimateSnapshot {
  return {
    cityKey: CITY,
    referenceTime: '2026-11-29T06:00:00.000Z',
    fetchedAt: '2026-11-29T11:00:00.000Z',
    source: 'ECMWF Open Data',
    licence: 'CC BY 4.0',
    points: [
      ...pointsFor('temperature_2m', 28),
      ...pointsFor('wind_speed', wind, windCount),
      ...pointsFor('wind_direction', 180),
      ...pointsFor('precipitation', 0.2),
      ...pointsFor('pressure_msl', 1010),
    ],
    ...overrides,
  }
}

function assessmentAt(wind: number, hazards?: HazardInterest[], overrides: Partial<ClimateSnapshot> = {}) {
  return assessRisk(CITY, snapshot(wind, overrides), { now: NOW, hazards })
}

type Fake = { transport: TapeoutTransport; calls: string[] }

/** A transport whose circuit answer follows the deployed comparator's logic. */
function fakeTransport(): Fake {
  const calls: string[] = []

  const transport: TapeoutTransport = async (_url, init) => {
    const body = JSON.parse(init.body) as { method: string; params: unknown[] }
    const data = body.method === 'eth_call' ? (body.params[0] as { data: string }).data : ''
    if (data) calls.push(data.slice(0, 10))

    let result = `0x${NOW.getTime()}` // unused for eth_blockNumber path below
    if (body.method === 'eth_blockNumber') {
      result = '0x4d2'
    } else {
      switch (data.slice(0, 10)) {
        case SELECTORS.nextId:
          result = `0x${word(3)}`
          break
        case SELECTORS.circuitInfo:
          result = `0x${word(8)}${word(1)}${word(0)}${word(25)}`
          break
        case SELECTORS.netlist:
          result = bytesReturn(NETLIST)
          break
        case SELECTORS.eval: {
          const byte = Number.parseInt(data.slice(202, 204), 16)
          result = bytesReturn((byte & 0x0f) >= byte >> 4 ? '01' : '00')
          break
        }
        default:
          throw new Error(`unexpected selector ${data.slice(0, 10)}`)
      }
    }

    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result }),
    }
  }

  return { transport, calls }
}

describe('wind check eligibility', () => {
  it('evaluates an eligible alert assessment and encodes level 6', async () => {
    const { transport, calls } = fakeTransport()
    const evidence = await evaluateWindCheck(assessmentAt(52), { transport, identityTtlMs: 0 })

    assert.equal(evidence.status, 'match')
    assert.equal(evidence.windLevel, 7)
    assert.equal(evidence.alertLevel, 6)
    assert.equal(evidence.encodedInput, '0x67')
    assert.equal(evidence.localDecision, true)
    assert.equal(evidence.circuitOutput, 1)
    assert.equal(evidence.blockNumber, 1234)
    assert.ok(calls.includes(SELECTORS.eval))
  })

  it('evaluates a below-threshold assessment and agrees on "no alert"', async () => {
    const { transport } = fakeTransport()
    const evidence = await evaluateWindCheck(assessmentAt(30), { transport, identityTtlMs: 0 })

    assert.equal(evidence.status, 'match')
    assert.equal(evidence.windLevel, 5)
    assert.equal(evidence.encodedInput, '0x65')
    assert.equal(evidence.localDecision, false)
    assert.equal(evidence.circuitOutput, 0)
  })

  it('uses floored km/h, so 38.99 km/h is below the alert level', async () => {
    const { transport } = fakeTransport()
    const evidence = await evaluateWindCheck(assessmentAt(38.99), { transport, identityTtlMs: 0 })

    assert.equal(evidence.windLevel, 5)
    assert.equal(evidence.localDecision, false)
    assert.equal(evidence.status, 'match')
  })

  it('skips stale forecasts without touching the network', async () => {
    const { transport, calls } = fakeTransport()
    const stale = assessmentAt(60, undefined, { referenceTime: '2026-11-20T00:00:00.000Z' })
    const evidence = await evaluateWindCheck(stale, { transport })

    assert.equal(stale.status, 'stale')
    assert.equal(evidence.status, 'not_eligible')
    assert.deepEqual(calls, [])
  })

  it('skips incomplete wind coverage', async () => {
    const { transport, calls } = fakeTransport()
    const incomplete = assessRisk(CITY, snapshot(60, {}, 3), { now: NOW })
    const evidence = await evaluateWindCheck(incomplete, { transport })

    assert.equal(incomplete.status, 'incomplete')
    assert.equal(evidence.status, 'not_eligible')
    assert.deepEqual(calls, [])
  })

  it('skips no-data assessments', async () => {
    const { transport, calls } = fakeTransport()
    const empty = assessRisk(CITY, null, { now: NOW })
    const evidence = await evaluateWindCheck(empty, { transport })

    assert.equal(evidence.status, 'not_eligible')
    assert.deepEqual(calls, [])
  })

  it('never lets a heat-only assessment become a wind check', async () => {
    const { transport, calls } = fakeTransport()
    const heatOnly = assessmentAt(80, ['heat'])
    assert.equal(heatOnly.verdicts.storm, undefined)

    const evidence = await evaluateWindCheck(heatOnly, { transport })

    assert.equal(evidence.status, 'not_eligible')
    assert.deepEqual(calls, [])
  })

  it('skips an assessment whose storm verdict is unclassified', async () => {
    const { transport, calls } = fakeTransport()
    const withFloodOnly = assessmentAt(80, ['flood', 'air_quality'])

    const evidence = await evaluateWindCheck(withFloodOnly, { transport })

    assert.equal(evidence.status, 'not_eligible')
    assert.deepEqual(calls, [])
  })

  it('reports a disabled check without making a call', async () => {
    const { transport, calls } = fakeTransport()
    const evidence = await evaluateWindCheck(assessmentAt(60), { transport, enabled: false })

    assert.equal(evidence.status, 'disabled')
    assert.equal(evidence.localDecision, null)
    assert.deepEqual(calls, [])
  })

  it('refuses to encode when the policy has drifted from the frozen version', async () => {
    const { transport, calls } = fakeTransport()
    const drifted: RiskThresholds = {
      ...DEFAULT_THRESHOLDS,
      wind: { ...DEFAULT_THRESHOLDS.wind, notableFromBeaufort: 7 },
    }

    const evidence = await evaluateWindCheck(assessmentAt(70), { transport, thresholds: drifted })

    assert.equal(evidence.status, 'unavailable')
    assert.equal(evidence.reason, 'mapping-mismatch')
    assert.deepEqual(calls, [])
  })

  it('refuses to encode when the level rule and the policy predicate disagree', async () => {
    const { transport, calls } = fakeTransport()
    // A lower tier that also starts at 39 km/h would make the level mapping
    // report "below alert" for a speed the policy calls an alert.
    const inconsistent: RiskThresholds = {
      ...DEFAULT_THRESHOLDS,
      wind: {
        ...DEFAULT_THRESHOLDS.wind,
        tiers: [...DEFAULT_THRESHOLDS.wind.tiers, { id: 'shadow', beaufort: 4, minKmh: 39, label: 'x' }],
      },
    }

    const evidence = await evaluateWindCheck(assessmentAt(45), { transport, thresholds: inconsistent })

    assert.equal(evidence.status, 'unavailable')
    assert.equal(evidence.reason, 'mapping-mismatch')
    assert.deepEqual(calls, [])
  })
})

describe('TapeOut failure isolation', () => {
  it('reports unavailable when the RPC is down, never a verdict', async () => {
    const transport: TapeoutTransport = async () => {
      throw new Error('offline')
    }
    const evidence = await evaluateWindCheck(assessmentAt(60), { transport, retries: 0 })

    assert.equal(evidence.status, 'unavailable')
    assert.equal(evidence.circuitOutput, null)
    assert.equal(evidence.localDecision, true)
  })

  it('leaves the deterministic brief untouched', async () => {
    const assessment = assessmentAt(60)
    const transport: TapeoutTransport = async () => {
      throw new Error('offline')
    }

    const evidence = await evaluateWindCheck(assessment, { transport, retries: 0 })
    const brief = composeDeterministicBrief(assessment)

    assert.equal(evidence.status, 'unavailable')
    assert.equal(assessment.verdicts.storm?.kind, 'classified')
    assert.ok(brief.headline.length > 0)
    assert.ok(brief.actions.length > 0)
    assert.equal(brief.source, 'deterministic')
  })

  it('never retries, even when the caller asks for retries', async () => {
    let calls = 0
    const transport: TapeoutTransport = async () => {
      calls += 1
      throw new Error('offline')
    }

    const evidence = await evaluateWindCheck(assessmentAt(60), { transport, retries: 5 })

    assert.equal(evidence.status, 'unavailable')
    assert.equal(calls, 1)
  })

  it('returns unavailable on timeout and still yields a normal brief', async () => {
    const assessment = assessmentAt(60)
    const transport: TapeoutTransport = async (_url, init) => {
      await new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')))
      })
      throw new Error('unreachable')
    }

    const started = Date.now()
    const evidence = await evaluateWindCheck(assessment, { transport, deadlineMs: 80 })
    const elapsed = Date.now() - started
    const brief = composeDeterministicBrief(assessment)

    assert.equal(evidence.status, 'unavailable')
    assert.equal(evidence.reason, 'timeout')
    assert.ok(elapsed < 80 + 250, `elapsed ${elapsed} ms`)
    assert.ok(brief.summary.length > 0)
  })
})

describe('feature switch', () => {
  it('enables the check only for the exact string true', () => {
    for (const value of ['true']) assert.equal(isTapeoutEnabled(value), true, value)

    for (const value of [
      'TRUE',
      'True',
      ' true',
      'true ',
      '1',
      'yes',
      'on',
      '',
      'false',
      'FALSE',
      undefined,
      null,
    ]) {
      assert.equal(isTapeoutEnabled(value), false, String(value))
    }
  })

  it('makes no RPC call and reports disabled when switched off', async () => {
    const { transport, calls } = fakeTransport()
    const evidence = await evaluateWindCheck(assessmentAt(60), {
      transport,
      enabled: isTapeoutEnabled('false'),
    })

    assert.equal(evidence.status, 'disabled')
    assert.equal(evidence.blockNumber, null)
    assert.equal(evidence.identityBlock, null)
    assert.deepEqual(calls, [])
  })
})
