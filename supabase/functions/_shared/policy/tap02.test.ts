import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  decodePolicyInput,
  encodePolicyInput,
  policyThresholdKmh,
  type PolicyInput,
} from './policy.ts'
import {
  decodeNandNetlist,
  encodeNandNetlist,
  evaluateWindAlertReference,
  generateWindAlertCircuit,
  policyInputBits,
  simulateCircuit,
  simulateWindAlert,
  type Circuit,
} from './tap02.ts'

const THRESHOLD = policyThresholdKmh()
const CIRCUIT = generateWindAlertCircuit(THRESHOLD)

function policyInput(windInputKmh: number, eligible: boolean): PolicyInput {
  return {
    maxWindSpeedKmh: windInputKmh,
    thresholdKmh: THRESHOLD,
    windInputKmh,
    eligible,
  }
}

describe('TAP-02 wind-alert circuit', () => {
  it('is a combinational 17-input, 1-output NAND circuit', () => {
    assert.equal(CIRCUIT.nIn, 17)
    assert.equal(CIRCUIT.nOut, 1)
    assert.equal(CIRCUIT.nState, 0)
    assert.equal(CIRCUIT.thresholdKmh, 39)
    assert.equal(CIRCUIT.gateCount, decodeNandNetlist(CIRCUIT.netlist).length)
    assert.equal(CIRCUIT.outputSignal, 2 + CIRCUIT.nIn + CIRCUIT.gateCount - 1)
  })

  it('encodes and decodes the exact NAND record stream', () => {
    const records = [
      { a: 0, b: 1 },
      { a: 2, b: 3 },
      { a: 4, b: 4 },
    ]

    assert.equal(encodeNandNetlist(records), '0x000000000000010000000200000300000004000004')
    assert.deepEqual(decodeNandNetlist(encodeNandNetlist(records)), records)
  })

  it('simulates the exact threshold boundary, including decimal-policy inputs', () => {
    const boundaries: Array<[number, boolean, boolean]> = [
      [0, true, false],
      [38, true, false],
      [39, true, true],
      [39, false, false],
      [40, true, true],
      [50, true, true],
      [65535, true, true],
    ]

    for (const [wind, eligible, expected] of boundaries) {
      assert.equal(simulateWindAlert(CIRCUIT, policyInput(wind, eligible)), expected, `${wind}/${eligible}`)
    }
  })

  it('exhaustively agrees with the reference predicate on all 2^17 inputs', () => {
    let checked = 0

    for (let wind = 0; wind <= 0xffff; wind += 1) {
      for (const eligible of [false, true]) {
        const actual = simulateWindAlert(CIRCUIT, policyInput(wind, eligible))
        const expected = evaluateWindAlertReference(wind, eligible, THRESHOLD)

        if (actual !== expected) {
          assert.fail(`Mismatch at wind=${wind}, eligible=${eligible}: ${actual} !== ${expected}`)
        }
        checked += 1
      }
    }

    assert.equal(checked, 131_072)
  })

  it('keeps packed bytes and simulator bits in the same order', () => {
    for (const wind of [0, 38, 39, 255, 256, 65535]) {
      const input = policyInput(wind, true)
      const decoded = decodePolicyInput(encodePolicyInput(input))
      const bits = policyInputBits(input)

      assert.equal(decoded.windInputKmh, wind)
      assert.equal(decoded.eligible, true)
      assert.equal(bits[0], (wind & 1) === 1)
      assert.equal(bits[1], (wind & 2) === 2)
      assert.equal(bits[15], (wind & 0x8000) === 0x8000)
      assert.equal(bits[16], true)
    }
  })

  it('rejects malformed input lengths and unsupported records', () => {
    assert.throws(() => simulateCircuit(CIRCUIT, [true]))
    assert.throws(() => decodeNandNetlist('0x01'))
    assert.throws(() => decodeNandNetlist('0x0000000000'))
  })

  it('keeps the generated netlist stable and compact', () => {
    assert.ok(CIRCUIT.gateCount > 0)
    assert.ok(CIRCUIT.gateCount < 300)
    assert.match(CIRCUIT.netlist, /^0x(?:00[0-9a-f]{12})+$/)
    assert.deepEqual(policyInputBits(policyInput(39, true)).slice(0, 7), [
      true,
      true,
      true,
      false,
      false,
      true,
      false,
    ])
  })
})

// Keep the exported type visible to the test file's type checker without
// changing runtime behavior.
const _typecheck: Circuit = CIRCUIT
void _typecheck
