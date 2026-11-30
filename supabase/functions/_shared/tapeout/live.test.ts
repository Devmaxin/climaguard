/**
 * Read-only integration test against X Layer mainnet.
 *
 * It runs only when XLAYER_RPC_URL is set, because CI has no chain access. It
 * never signs anything: every call is `eth_call`, so running it costs nothing
 * and changes nothing on-chain.
 *
 *   XLAYER_RPC_URL=https://rpc.xlayer.tech node --test .../live.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  ATROPYLE_CIRCUIT_ID,
  ATROPYLE_PROCESSOR,
  EXPECTED_CIRCUIT_INFO,
  EXPECTED_NETLIST_HASH,
  evaluateComparator,
  resetTapeoutIdentityCache,
} from './comparator.ts'

const RPC_URL = process.env.XLAYER_RPC_URL
const skip = RPC_URL ? false : 'XLAYER_RPC_URL is not set'

describe('live X Layer comparator', { skip }, () => {
  // A generous deadline here: this test exercises the real network, while the
  // production default remains the strict three-second budget.
  const config = { rpcUrl: RPC_URL, deadlineMs: 20_000, identityTtlMs: 0 }

  it('confirms the processor, circuit metadata and netlist hash', async () => {
    resetTapeoutIdentityCache()
    const evidence = await evaluateComparator({ encodedInput: '0x66', localDecision: true }, config)

    assert.equal(evidence.status, 'match')
    assert.equal(evidence.verification, 'metadata-and-netlist-confirmed')
    assert.equal(evidence.processor, ATROPYLE_PROCESSOR)
    assert.equal(evidence.circuitId, ATROPYLE_CIRCUIT_ID)
    assert.equal(evidence.netlistHash, EXPECTED_NETLIST_HASH)
    assert.equal(EXPECTED_CIRCUIT_INFO.gateCount, 25)
    assert.ok(evidence.blockNumber !== null && evidence.blockNumber > 0)
  })

  it('reproduces the verified boundary vectors', async () => {
    // 0x65 → level 5 against alert level 6 → no alert
    const below = await evaluateComparator(
      { encodedInput: '0x65', localDecision: false, windLevel: 5, alertLevel: 6 },
      config,
    )
    assert.equal(below.status, 'match')
    assert.equal(below.circuitOutput, 0)

    // 0x66 → level 6 against alert level 6 → alert
    const atBoundary = await evaluateComparator(
      { encodedInput: '0x66', localDecision: true, windLevel: 6, alertLevel: 6 },
      config,
    )
    assert.equal(atBoundary.status, 'match')
    assert.equal(atBoundary.circuitOutput, 1)

    // 0x6c → level 12 → alert
    const strong = await evaluateComparator(
      { encodedInput: '0x6c', localDecision: true, windLevel: 12, alertLevel: 6 },
      config,
    )
    assert.equal(strong.status, 'match')
    assert.equal(strong.circuitOutput, 1)
  })

  it('reports disagreement rather than hiding it', async () => {
    const evidence = await evaluateComparator(
      { encodedInput: '0x65', localDecision: true, windLevel: 5, alertLevel: 6 },
      config,
    )

    assert.equal(evidence.status, 'disagreement')
    assert.equal(evidence.circuitOutput, 0)
    assert.equal(evidence.localDecision, true)
  })
})
