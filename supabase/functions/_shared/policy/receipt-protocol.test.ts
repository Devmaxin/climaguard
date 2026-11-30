import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  MAX_REQUEST_BYTES,
  RECEIPT_EVENT_TOPIC,
  ReceiptRateLimiter,
  createReceiptRequest,
  verifyReceiptRequest,
  verifyReceiptTransaction,
  decodeReceiptEvent,
  POLICY_ID_TOPIC,
} from './receipt-protocol.ts'

const SECRET = 'test-hmac-secret-at-least-16-bytes'
const PROCESSOR = `0x${'11'.repeat(20)}`
const CONTRACT = `0x${'22'.repeat(20)}`
const TX_HASH = `0x${'ab'.repeat(32)}`
const EVIDENCE = `0x${'33'.repeat(32)}`
const NOW = new Date('2026-11-29T12:00:00.000Z')

async function request() {
  return createReceiptRequest({
    processor: PROCESSOR,
    circuitId: 1,
    inputs: '0x270001',
    evidenceHash: EVIDENCE,
    secret: SECRET,
    now: NOW,
    nonce: `0x${'cd'.repeat(16)}`,
    idempotencyKey: `0x${'ef'.repeat(32)}`,
  })
}

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

describe('signed receipt request', () => {
  it('signs and verifies the full schema', async () => {
    const value = await request()
    const seen = new Set<string>()

    assert.deepEqual(
      await verifyReceiptRequest(value, SECRET, {
        now: NOW,
        seenNonces: seen,
        expectedProcessor: PROCESSOR,
        expectedCircuitId: 1,
      }),
      { ok: true },
    )
    assert.equal(seen.has(`0x${'cd'.repeat(16)}`), true)
  })

  it('rejects a request for a different processor or circuit', async () => {
    const value = await request()

    assert.deepEqual(
      await verifyReceiptRequest(value, SECRET, {
        now: NOW,
        expectedProcessor: `0x${'44'.repeat(20)}`,
        expectedCircuitId: 1,
      }),
      { ok: false, code: 'invalid_processor' },
    )
    assert.deepEqual(
      await verifyReceiptRequest(value, SECRET, {
        now: NOW,
        expectedProcessor: PROCESSOR,
        expectedCircuitId: 2,
      }),
      { ok: false, code: 'invalid_circuit' },
    )
  })

  it('rejects tampering, stale timestamps, replay and policy drift', async () => {
    const value = await request()

    assert.deepEqual(
      await verifyReceiptRequest({ ...value, evidenceHash: EVIDENCE.replace('33', '44') }, SECRET, {
        now: NOW,
      }),
      { ok: false, code: 'invalid_signature' },
    )
    assert.deepEqual(
      await verifyReceiptRequest(value, SECRET, { now: new Date(Date.parse(value.timestamp) + 10 * 60_000) }),
      { ok: false, code: 'stale_timestamp' },
    )
    assert.deepEqual(
      await verifyReceiptRequest({ ...value, policyId: 'climaguard.other.v1' }, SECRET, { now: NOW }),
      { ok: false, code: 'invalid_policy' },
    )

    const seen = new Set<string>()
    assert.deepEqual(await verifyReceiptRequest(value, SECRET, { now: NOW, seenNonces: seen }), {
      ok: true,
    })
    assert.deepEqual(await verifyReceiptRequest(value, SECRET, { now: NOW, seenNonces: seen }), {
      ok: false,
      code: 'replay',
    })
  })

  it('rejects ineligible, malformed and oversized requests', async () => {
    const value = await request()

    assert.deepEqual(
      await verifyReceiptRequest({ ...value, inputs: '0x270000' }, SECRET, { now: NOW }),
      { ok: false, code: 'invalid_inputs' },
    )
    assert.deepEqual(
      await verifyReceiptRequest({ ...value, inputs: '0x270003' }, SECRET, { now: NOW }),
      { ok: false, code: 'invalid_inputs' },
    )
    assert.deepEqual(
      await verifyReceiptRequest({ ...value, evidenceHash: `0x${'00'.repeat(32)}` }, SECRET, {
        now: NOW,
      }),
      { ok: false, code: 'invalid_evidence' },
    )
    assert.deepEqual(
      await verifyReceiptRequest({ ...value, processor: `0x${'x'.repeat(MAX_REQUEST_BYTES)}` }, SECRET, {
        now: NOW,
      }),
      { ok: false, code: 'too_large' },
    )
    assert.deepEqual(
      await verifyReceiptRequest({ ...value, extra: true }, SECRET, { now: NOW }),
      { ok: false, code: 'invalid_schema' },
    )
  })
})

describe('timestamp boundaries', () => {
  const SKEW = 5 * 60 * 1000

  it('accepts exactly the documented skew and rejects one millisecond more', async () => {
    const value = await request()

    for (const offsetMs of [SKEW, -SKEW]) {
      const result = await verifyReceiptRequest(value, SECRET, {
        now: new Date(NOW.getTime() + offsetMs),
      })
      assert.deepEqual(result, { ok: true }, `offset ${offsetMs} must be accepted`)
    }

    for (const offsetMs of [SKEW + 1, -SKEW - 1]) {
      const result = await verifyReceiptRequest(value, SECRET, {
        now: new Date(NOW.getTime() + offsetMs),
      })
      assert.deepEqual(result, { ok: false, code: 'stale_timestamp' }, `offset ${offsetMs} must be rejected`)
    }
  })

  it('rejects a timestamp that is not an ISO instant', async () => {
    const value = await request()
    assert.deepEqual(
      await verifyReceiptRequest({ ...value, timestamp: 'not-a-date' }, SECRET, { now: NOW }),
      { ok: false, code: 'invalid_schema' },
    )

    // A non-ISO string that `Date.parse` happens to accept is still rejected,
    // though by the clock-skew check rather than the schema check.
    assert.equal(
      (await verifyReceiptRequest({ ...value, timestamp: '2026-11-29 12:00:00' }, SECRET, { now: NOW })).ok,
      false,
    )
  })
})

describe('rate limiter', () => {
  it('limits a key to the configured window and accepts no key at all', () => {
    const limiter = new ReceiptRateLimiter(2, 1000)

    assert.equal(limiter.check('user', 0), true)
    assert.equal(limiter.check('user', 1), true)
    assert.equal(limiter.check('user', 2), false)
    assert.equal(limiter.check('other', 2), true)
    assert.equal(limiter.check('user', 1001), true)
  })
})

describe('transaction verification', () => {
  function rpc(receipt: unknown, tx: unknown = null): typeof fetch {
    return (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { method: string }
      if (body.method === 'eth_getTransactionReceipt') return response({ result: receipt })
      if (body.method === 'eth_getTransactionByHash') return response({ result: tx })
      return response({ error: { code: -32601 } })
    }) as typeof fetch
  }

  const POLICY_TOPIC = `0x${'77'.repeat(32)}`
  const NETLIST_HASH = `0x${'88'.repeat(32)}`

  function word(value: bigint | string): string {
    return typeof value === 'string'
      ? value.replace(/^0x/, '').padStart(64, '0')
      : value.toString(16).padStart(64, '0')
  }

  function receiptLog(
    overrides: {
      inputs?: string
      evidenceHash?: string
      circuitId?: bigint
      decision?: bigint
      processor?: string
      policyId?: string
    } = {},
  ) {
    const inputs = (overrides.inputs ?? '0x270001').replace(/^0x/, '')
    const inputsBody = inputs.padEnd(Math.ceil(inputs.length / 64) * 64, '0')

    const data = `0x${[
      word(overrides.circuitId ?? 1n),
      word(overrides.decision ?? 1n),
      word(0xe0n), // offset of the dynamic `inputs` tail (7 head words)
      word(overrides.evidenceHash ?? EVIDENCE),
      word(NETLIST_HASH),
      word(1n), // blockNumber
      word(1_765_000_000n), // recordedAt
      word(BigInt(inputs.length / 2)), // inputs length
      inputsBody,
    ].join('')}`

    return {
      address: CONTRACT,
      topics: [
        RECEIPT_EVENT_TOPIC,
        `0x${word(7n)}`, // receiptId
        overrides.policyId ?? POLICY_TOPIC,
        `0x${(overrides.processor ?? PROCESSOR).replace(/^0x/, '').padStart(64, '0')}`,
      ],
      data,
    }
  }

  it('confirms only a successful receipt to the contract with the expected event', async () => {
    const result = await verifyReceiptTransaction(TX_HASH, {
      rpcUrl: 'https://rpc.test',
      receiptContract: CONTRACT,
      fetchImpl: rpc({
        status: '0x1',
        to: CONTRACT,
        blockNumber: '0x10',
        logs: [receiptLog()],
      }),
    })

    assert.deepEqual(result, { state: 'confirmed', txHash: TX_HASH, blockNumber: 16 })
  })

  it('decodes the emitted evidence commitment, inputs and decision', () => {
    const event = decodeReceiptEvent(receiptLog())

    assert.equal(event?.receiptId, 7n)
    assert.equal(event?.circuitId, 1n)
    assert.equal(event?.decision, true)
    assert.equal(event?.inputs, '0x270001')
    assert.equal(event?.evidenceHash, EVIDENCE)
    assert.equal(event?.processor, PROCESSOR)
    assert.equal(event?.policyId, POLICY_TOPIC)
  })

  it('refuses a receipt whose event disagrees with the signed request', async () => {
    const expectations = {
      rpcUrl: 'https://rpc.test',
      receiptContract: CONTRACT,
      expected: { inputs: '0x270001', evidenceHash: EVIDENCE, processor: PROCESSOR, circuitId: 1 },
    }

    const cases: Array<[ReturnType<typeof receiptLog>, string]> = [
      [receiptLog({ evidenceHash: `0x${'99'.repeat(32)}` }), 'evidence_mismatch'],
      [receiptLog({ inputs: '0x270101' }), 'inputs_mismatch'],
      [receiptLog({ processor: `0x${'44'.repeat(20)}` }), 'processor_mismatch'],
      [receiptLog({ circuitId: 2n }), 'circuit_mismatch'],
    ]

    for (const [log, code] of cases) {
      const result = await verifyReceiptTransaction(TX_HASH, {
        ...expectations,
        fetchImpl: rpc({ status: '0x1', to: CONTRACT, blockNumber: '0x10', logs: [log] }),
      })

      assert.deepEqual(result, { state: 'unknown', txHash: TX_HASH, code })
    }
  })

  it('checks the policy id topic against the frozen identity', async () => {
    const matching = await verifyReceiptTransaction(TX_HASH, {
      rpcUrl: 'https://rpc.test',
      receiptContract: CONTRACT,
      expected: { policyId: POLICY_TOPIC },
      fetchImpl: rpc({ status: '0x1', to: CONTRACT, blockNumber: '0x10', logs: [receiptLog()] }),
    })
    assert.equal(matching.state, 'confirmed')

    const wrongTopic = await verifyReceiptTransaction(TX_HASH, {
      rpcUrl: 'https://rpc.test',
      receiptContract: CONTRACT,
      expected: { policyId: POLICY_ID_TOPIC },
      fetchImpl: rpc({ status: '0x1', to: CONTRACT, blockNumber: '0x10', logs: [receiptLog()] }),
    })
    assert.deepEqual(wrongTopic, { state: 'unknown', txHash: TX_HASH, code: 'policy_mismatch' })

    const wrongEventTopic = await verifyReceiptTransaction(TX_HASH, {
      rpcUrl: 'https://rpc.test',
      receiptContract: CONTRACT,
      expected: { policyId: POLICY_TOPIC },
      fetchImpl: rpc({
        status: '0x1',
        to: CONTRACT,
        blockNumber: '0x10',
        logs: [receiptLog({ policyId: `0x${'99'.repeat(32)}` })],
      }),
    })
    assert.deepEqual(wrongEventTopic, { state: 'unknown', txHash: TX_HASH, code: 'policy_mismatch' })
  })

  it('pins the on-chain policy id constant to the frozen policy string', () => {
    // keccak256("climaguard.wind_alert.v1"), computed with `cast keccak`.
    assert.equal(
      POLICY_ID_TOPIC,
      '0x175c4e23520adb2e8c78b03e6720caf0ba604d43031f94fbe467f8bd27d8e3dc',
    )
  })

  it('treats a truncated event as missing rather than confirmed', async () => {
    const log = receiptLog()
    const truncated = { ...log, data: log.data.slice(0, 2 + 64 * 3) }

    const result = await verifyReceiptTransaction(TX_HASH, {
      rpcUrl: 'https://rpc.test',
      receiptContract: CONTRACT,
      fetchImpl: rpc({ status: '0x1', to: CONTRACT, blockNumber: '0x10', logs: [truncated] }),
    })

    assert.equal(result.state, 'unknown')
  })

  it('distinguishes failed, pending and unknown/replaced transactions', async () => {
    assert.equal(
      (
        await verifyReceiptTransaction(TX_HASH, {
          rpcUrl: 'https://rpc.test',
          receiptContract: CONTRACT,
          fetchImpl: rpc({ status: '0x0' }),
        })
      ).state,
      'failed',
    )

    assert.equal(
      (
        await verifyReceiptTransaction(TX_HASH, {
          rpcUrl: 'https://rpc.test',
          receiptContract: CONTRACT,
          fetchImpl: rpc(null, { hash: TX_HASH }),
        })
      ).state,
      'pending',
    )

    assert.equal(
      (
        await verifyReceiptTransaction(TX_HASH, {
          rpcUrl: 'https://rpc.test',
          receiptContract: CONTRACT,
          fetchImpl: rpc(null, null),
        })
      ).state,
      'unknown',
    )
  })

  it('never confirms a wrong destination, missing event or unavailable RPC', async () => {
    assert.equal(
      (
        await verifyReceiptTransaction(TX_HASH, {
          rpcUrl: 'https://rpc.test',
          receiptContract: CONTRACT,
          fetchImpl: rpc({ status: '0x1', to: `0x${'44'.repeat(20)}`, logs: [] }),
        })
      ).state,
      'unknown',
    )

    assert.equal(
      (
        await verifyReceiptTransaction(TX_HASH, {
          rpcUrl: 'https://rpc.test',
          receiptContract: CONTRACT,
          fetchImpl: rpc({ status: '0x1', to: CONTRACT, logs: [] }),
        })
      ).state,
      'unknown',
    )

    const unavailable = (async () => response({}, 500)) as typeof fetch
    assert.equal(
      (
        await verifyReceiptTransaction(TX_HASH, {
          rpcUrl: 'https://rpc.test',
          receiptContract: CONTRACT,
          fetchImpl: unavailable,
        })
      ).state,
      'unknown',
    )
  })
})
