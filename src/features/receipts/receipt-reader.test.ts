import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  SELECTOR_EVAL,
  decodeCircuitInfo,
  decodeEvalResult,
  decodeReceiptResult,
  encodeEval,
  encodeGetReceipt,
  evaluateCircuit,
  readReceipt,
} from './receipt-reader.ts'
import {
  explorerTransactionUrl,
  FIXTURE_RECEIPTS,
  shortHex,
  storageReadView,
  toDisplay,
  X_LAYER_EXPLORER_TX,
} from './receipt-types.ts'

const POLICY_ID = `0x${'11'.repeat(32)}`
const PROCESSOR = `0x${'22'.repeat(20)}`
const EVIDENCE = `0x${'33'.repeat(32)}`
const NETLIST = `0x${'44'.repeat(32)}`
const CONTRACT = `0x${'55'.repeat(20)}`

function word(value: bigint | string): string {
  return typeof value === 'string'
    ? value.replace(/^0x/, '').padStart(64, '0')
    : value.toString(16).padStart(64, '0')
}

function encodeReceipt(overrides: { inputs?: string; decision?: bigint } = {}): string {
  const inputs = (overrides.inputs ?? '270001').replace(/^0x/, '')
  const padded = inputs.padEnd(Math.ceil(inputs.length / 64) * 64, '0')

  const tuple = [
    POLICY_ID.replace(/^0x/, ''),
    word(1n),
    word(PROCESSOR),
    word(1n),
    word(overrides.decision ?? 1n),
    word(0x140n), // offset of `inputs` within the tuple (10 head words)
    EVIDENCE.replace(/^0x/, ''),
    NETLIST.replace(/^0x/, ''),
    word(16n),
    word(1_765_000_000n),
    word(BigInt(inputs.length / 2)),
    padded,
  ].join('')

  return `0x${word(0x20n)}${tuple}`
}

function rpcReturning(result: unknown, status = 200): typeof fetch {
  return (async () =>
    new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), {
      status,
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch
}

describe('receipt calldata', () => {
  it('encodes getReceipt and eval without an ABI library', () => {
    assert.equal(encodeGetReceipt(7n), `0xb63e6ac3${word(7n)}`)
    assert.equal(
      encodeEval(1n, '0x270001'),
      `${SELECTOR_EVAL}${word(1n)}${word(64n)}${word(3n)}270001${'0'.repeat(58)}`,
    )
  })
})

describe('receipt return data', () => {
  it('decodes a stored receipt', () => {
    const record = decodeReceiptResult(encodeReceipt(), 7n)

    assert.ok(record)
    assert.equal(record.receiptId, 7n)
    assert.equal(record.policyId, POLICY_ID)
    assert.equal(record.policyVersion, 1)
    assert.equal(record.processor, PROCESSOR)
    assert.equal(record.circuitId, 1n)
    assert.equal(record.decision, true)
    assert.equal(record.inputs, '0x270001')
    assert.equal(record.evidenceHash, EVIDENCE)
    assert.equal(record.netlistHash, NETLIST)
    assert.equal(record.blockNumber, 16n)
    assert.equal(record.recordedAt, 1_765_000_000n)
  })

  it('decodes a false decision', () => {
    const record = decodeReceiptResult(encodeReceipt({ decision: 0n, inputs: '000001' }), 1n)
    assert.equal(record?.decision, false)
    assert.equal(record?.inputs, '0x000001')
  })

  it('returns null for truncated or malformed data', () => {
    assert.equal(decodeReceiptResult('0x', 1n), null)
    assert.equal(decodeReceiptResult(encodeReceipt().slice(0, 200), 1n), null)
    assert.equal(decodeReceiptResult(`0x${word(0xffffn)}`, 1n), null)
  })

  it('decodes circuit metadata and the eval byte', () => {
    const info = `0x${word(17n)}${word(1n)}${word(0n)}${word(71n)}`
    assert.deepEqual(decodeCircuitInfo(info), { nIn: 17, nOut: 1, nState: 0, gateCount: 71n })

    const output = `0x${word(0x20n)}${word(1n)}01${'0'.repeat(62)}`
    assert.equal(decodeEvalResult(output), 1)
    assert.equal(decodeEvalResult(`0x${word(0x20n)}${word(0n)}`), null)
  })
})

describe('read-only reads', () => {
  it('reads and rejects receipts over eth_call', async () => {
    const found = await readReceipt({
      rpcUrl: 'https://rpc.test',
      contract: CONTRACT,
      receiptId: 7n,
      fetchImpl: rpcReturning(encodeReceipt()),
    })
    assert.equal(found.ok, true)

    const empty = await readReceipt({
      rpcUrl: 'https://rpc.test',
      contract: CONTRACT,
      receiptId: 8n,
      fetchImpl: rpcReturning(`0x${'00'.repeat(320)}`),
    })
    assert.deepEqual(empty, { ok: false, error: 'not_found' })

    const down = await readReceipt({
      rpcUrl: 'https://rpc.test',
      contract: CONTRACT,
      receiptId: 7n,
      fetchImpl: rpcReturning(null, 503),
    })
    assert.deepEqual(down, { ok: false, error: 'rpc_http_503' })

    const throws = (async () => {
      throw new Error('offline')
    }) as typeof fetch
    const offline = await readReceipt({
      rpcUrl: 'https://rpc.test',
      contract: CONTRACT,
      receiptId: 7n,
      fetchImpl: throws,
    })
    assert.deepEqual(offline, { ok: false, error: 'rpc_unavailable' })
  })

  it('evaluates a circuit over eth_call and never sends a transaction', async () => {
    let method: string | undefined
    const capture = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      method = (JSON.parse(String(init?.body)) as { method: string }).method
      return new Response(
        JSON.stringify({ jsonrpc: '2.0', id: 1, result: `0x${word(0x20n)}${word(1n)}01${'0'.repeat(62)}` }),
        { headers: { 'content-type': 'application/json' } },
      )
    }) as typeof fetch

    const result = await evaluateCircuit({
      rpcUrl: 'https://rpc.test',
      processor: PROCESSOR,
      circuitId: 1n,
      inputs: '0x270001',
      fetchImpl: capture,
    })

    assert.deepEqual(result, { ok: true, value: 1 })
    assert.equal(method, 'eth_call')
  })
})

describe('receipt fixtures', () => {
  it('are clearly labelled and never claim a real transaction', () => {
    for (const fixture of FIXTURE_RECEIPTS) {
      const display = toDisplay(fixture.view, 'fixture')

      assert.equal(display.verification, 'fixture')
      assert.equal(display.txHash, `0x${'00'.repeat(32)}`)
      assert.equal(display.processor, `0x${'00'.repeat(20)}`)
    }
  })

  it('model both eligible outcomes with a 3-byte input and an eligible bit', () => {
    for (const fixture of FIXTURE_RECEIPTS) {
      assert.match(fixture.view.record.inputs, /^0x[0-9a-f]{6}$/)
      const tail = Number.parseInt(fixture.view.record.inputs.slice(6, 8), 16)
      assert.equal(tail & 0x01, 1)
    }

    assert.deepEqual(
      FIXTURE_RECEIPTS.map((fixture) => fixture.view.record.decision),
      [true, false],
    )
  })

  it('never labels a storage read as confirmed', () => {
    const record = decodeReceiptResult(encodeReceipt(), 7n)
    assert.ok(record)

    const display = toDisplay(storageReadView(record), 'live')

    assert.equal(display.verification, 'unverified')
    assert.equal(display.txHash, '—')
    // Even a record that exists on chain cannot claim a verified transaction.
    assert.notEqual(display.verification, 'confirmed')
  })

  it('shortens hashes for display without losing the ends', () => {
    assert.equal(shortHex(`0x${'ab'.repeat(32)}`, 6, 4), '0xabab…abab')
  })
})

describe('explorer transaction links', () => {
  const hash = `0x${'ab'.repeat(32)}`

  it('builds a transaction URL for a real 32-byte hash', () => {
    assert.equal(
      explorerTransactionUrl(hash, 'confirmed'),
      `${X_LAYER_EXPLORER_TX}${hash}`,
    )
    assert.equal(explorerTransactionUrl(hash, 'pending'), `${X_LAYER_EXPLORER_TX}${hash}`)
  })

  it('never links a fixture, a storage read or a placeholder', () => {
    assert.equal(explorerTransactionUrl(hash, 'fixture'), null)
    assert.equal(explorerTransactionUrl('—', 'unverified'), null)
    assert.equal(explorerTransactionUrl(`0x${'00'.repeat(32)}`, 'pending'), null)
    assert.equal(explorerTransactionUrl(`0x${'ab'.repeat(31)}`, 'confirmed'), null)
    assert.equal(explorerTransactionUrl(`0x${'zz'.repeat(32)}`, 'confirmed'), null)
  })

  it('keeps every fixture row unlinked', () => {
    for (const fixture of FIXTURE_RECEIPTS) {
      const display = toDisplay(fixture.view, 'fixture')
      assert.equal(explorerTransactionUrl(display.txHash, display.verification), null)
    }
  })
})
