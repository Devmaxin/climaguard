import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createReceiptRequest } from '../_shared/policy/receipt-protocol.ts'
import {
  handleReceiptRequest,
  type ClaimOutcome,
  type RelayerConfig,
  type RelayerDeps,
} from './relayer-core.ts'

const SECRET = 'relayer-test-hmac-secret-32-bytes'
const PROCESSOR = `0x${'11'.repeat(20)}`
const CONTRACT = `0x${'22'.repeat(20)}`
const EVIDENCE = `0x${'ab'.repeat(32)}`
const NOW = new Date('2026-11-29T12:00:00.000Z')

const CONFIG: RelayerConfig = {
  hmacSecret: SECRET,
  expectedProcessor: PROCESSOR,
  expectedCircuitId: 1,
  receiptContract: CONTRACT,
  maxRequestsPerWindow: 30,
}

type Call = { name: string; args?: unknown }

function deps(overrides: Partial<RelayerDeps> = {}): RelayerDeps & { calls: Call[] } {
  const calls: Call[] = []

  const base: RelayerDeps = {
    now: NOW,
    preflight: async () => {
      calls.push({ name: 'preflight' })
      return { ok: true }
    },
    consumeRateLimit: async (bucket, limit) => {
      calls.push({ name: 'rateLimit', args: { bucket, limit } })
      return true
    },
    claim: async (request) => {
      calls.push({ name: 'claim', args: request })
      return { outcome: 'claimed' } as ClaimOutcome
    },
    submit: async (inputs, evidenceHash) => {
      calls.push({ name: 'submit', args: { inputs, evidenceHash } })
      return `0x${'cd'.repeat(32)}`
    },
    recordOutcome: async (args) => {
      calls.push({ name: 'recordOutcome', args })
    },
    verifyTransaction: async (txHash, expected) => {
      calls.push({ name: 'verifyTransaction', args: { txHash, expected } })
      return { state: 'confirmed' }
    },
    ...overrides,
  }

  return Object.assign(base, { calls })
}

async function signedBody(
  overrides: Partial<{
    processor: string
    circuitId: number
    inputs: string
    evidenceHash: string
    now: Date
    nonce: string
  }> = {},
): Promise<string> {
  const request = await createReceiptRequest({
    processor: overrides.processor ?? PROCESSOR,
    circuitId: overrides.circuitId ?? 1,
    inputs: overrides.inputs ?? '0x270001',
    evidenceHash: overrides.evidenceHash ?? EVIDENCE,
    secret: SECRET,
    now: overrides.now ?? NOW,
    nonce: overrides.nonce,
  })

  return JSON.stringify(request)
}

function post(body: string, headers: Record<string, string> = {}): Request {
  return new Request('https://relay.test/receipt', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  })
}

function names(calls: Call[]): string[] {
  return calls.map((call) => call.name)
}

describe('receipt relayer', () => {
  it('signs one transaction for a valid request and reports confirmation', async () => {
    const d = deps()

    const response = await handleReceiptRequest(post(await signedBody()), CONFIG, d)

    assert.equal(response.status, 200)
    assert.deepEqual(response.body, { txHash: `0x${'cd'.repeat(32)}`, transactionState: 'confirmed' })
    assert.deepEqual(names(d.calls), [
      'rateLimit',
      'preflight',
      'claim',
      'submit',
      'recordOutcome',
      'verifyTransaction',
      'recordOutcome',
    ])

    const verify = d.calls.find((call) => call.name === 'verifyTransaction')
    assert.deepEqual(verify?.args, {
      txHash: `0x${'cd'.repeat(32)}`,
      expected: { inputs: '0x270001', evidenceHash: EVIDENCE },
    })
  })

  it('rejects a stale timestamp before claiming or signing', async () => {
    const d = deps()
    const stale = new Date(NOW.getTime() - 10 * 60 * 1000)

    const response = await handleReceiptRequest(post(await signedBody({ now: stale })), CONFIG, d)

    assert.equal(response.status, 400)
    assert.deepEqual(response.body, { error: 'stale_timestamp' })
    assert.equal(names(d.calls).includes('claim'), false)
    assert.equal(names(d.calls).includes('submit'), false)
  })

  it('rejects a tampered signature', async () => {
    const d = deps()
    const body = JSON.parse(await signedBody()) as Record<string, unknown>
    body.inputs = '0x270101'

    const response = await handleReceiptRequest(post(JSON.stringify(body)), CONFIG, d)

    assert.equal(response.status, 401)
    assert.deepEqual(response.body, { error: 'invalid_signature' })
    assert.equal(names(d.calls).includes('submit'), false)
  })

  it('rejects the wrong policy, processor and circuit before signing', async () => {
    for (const [mutation, expected] of [
      [{ processor: `0x${'33'.repeat(20)}` }, 'invalid_processor'],
      [{ circuitId: 2 }, 'invalid_circuit'],
    ] as const) {
      const d = deps()
      const response = await handleReceiptRequest(post(await signedBody(mutation)), CONFIG, d)
      assert.equal(response.status, 400, expected)
      assert.deepEqual(response.body, { error: expected })
      assert.equal(names(d.calls).includes('submit'), false)
    }
  })

  it('rejects an ineligible input tail', async () => {
    const d = deps()

    const response = await handleReceiptRequest(post(await signedBody({ inputs: '0x270000' })), CONFIG, d)

    assert.equal(response.status, 400)
    assert.deepEqual(response.body, { error: 'invalid_inputs' })
    assert.equal(names(d.calls).includes('submit'), false)
  })

  it('rejects an oversized body without parsing it', async () => {
    const d = deps()
    const response = await handleReceiptRequest(
      post(JSON.stringify({ padding: 'x'.repeat(5000) })),
      CONFIG,
      d,
    )

    assert.equal(response.status, 413)
    assert.deepEqual(d.calls, [])
  })

  it('rejects a duplicate nonce reported by the database', async () => {
    const d = deps({ claim: async () => ({ outcome: 'replay' }) })

    const response = await handleReceiptRequest(post(await signedBody()), CONFIG, d)

    assert.equal(response.status, 409)
    assert.deepEqual(response.body, { error: 'replay' })
    assert.equal(names(d.calls).includes('submit'), false)
  })

  it('replays the recorded hash for an idempotent duplicate instead of signing again', async () => {
    const txHash = `0x${'ef'.repeat(32)}`
    const d = deps({
      claim: async () => ({ outcome: 'duplicate', status: 'confirmed', txHash }),
    })

    const response = await handleReceiptRequest(post(await signedBody()), CONFIG, d)

    assert.equal(response.status, 200)
    assert.deepEqual(response.body, { txHash, transactionState: 'confirmed', duplicate: true })
    assert.equal(names(d.calls).includes('submit'), false)
  })

  it('refuses an in-flight duplicate that has no hash yet', async () => {
    const d = deps({
      claim: async () => ({ outcome: 'duplicate', status: 'submitting', txHash: null }),
    })

    const response = await handleReceiptRequest(post(await signedBody()), CONFIG, d)

    assert.equal(response.status, 409)
    assert.deepEqual(response.body, { error: 'in_progress' })
    assert.equal(names(d.calls).includes('submit'), false)
  })

  it('rejects a reused idempotency key with a different payload', async () => {
    const d = deps({ claim: async () => ({ outcome: 'idempotency_conflict' }) })

    const response = await handleReceiptRequest(post(await signedBody()), CONFIG, d)

    assert.equal(response.status, 409)
    assert.deepEqual(response.body, { error: 'idempotency_conflict' })
  })

  it('returns 503 when the durable limiter is unavailable', async () => {
    const d = deps({
      consumeRateLimit: async () => {
        throw new Error('db down')
      },
    })

    const response = await handleReceiptRequest(post(await signedBody()), CONFIG, d)

    assert.equal(response.status, 503)
    assert.deepEqual(response.body, { error: 'rate_limit_unavailable' })
    assert.equal(names(d.calls).includes('claim'), false)
  })

  it('returns 429 when the limiter denies the request', async () => {
    const d = deps({ consumeRateLimit: async () => false })

    const response = await handleReceiptRequest(post(await signedBody()), CONFIG, d)

    assert.equal(response.status, 429)
    assert.deepEqual(response.body, { error: 'rate_limited' })
    assert.equal(names(d.calls).includes('claim'), false)
  })

  it('records a failed submission and never reports success', async () => {
    const d = deps({
      submit: async () => {
        throw new Error('rpc down')
      },
    })

    const response = await handleReceiptRequest(post(await signedBody()), CONFIG, d)

    assert.equal(response.status, 502)
    assert.deepEqual(response.body, { error: 'submit_failed' })
    const recorded = d.calls.filter((call) => call.name === 'recordOutcome')
    assert.deepEqual(recorded[0]?.args, {
      idempotencyKey: recorded[0] && (recorded[0].args as { idempotencyKey: string }).idempotencyKey,
      status: 'unknown',
      txHash: null,
      error: 'submit_failed',
    })
  })

  it('reports a reverted transaction as failed, never confirmed', async () => {
    const d = deps({ verifyTransaction: async () => ({ state: 'failed', code: 'reverted' }) })

    const response = await handleReceiptRequest(post(await signedBody()), CONFIG, d)

    assert.equal(response.status, 200)
    assert.equal(response.body.transactionState, 'failed')
    const recorded = d.calls.filter((call) => call.name === 'recordOutcome').at(-1)
    assert.ok(recorded)
    assert.equal((recorded.args as { status: string }).status, 'failed')
  })

  it('reports an unverifiable transaction as unknown, never confirmed', async () => {
    const d = deps({ verifyTransaction: async () => ({ state: 'unknown', code: 'rpc_unavailable' }) })

    const response = await handleReceiptRequest(post(await signedBody()), CONFIG, d)

    assert.equal(response.status, 200)
    assert.deepEqual(response.body, {
      txHash: `0x${'cd'.repeat(32)}`,
      transactionState: 'unknown',
      code: 'rpc_unavailable',
    })
    const recorded = d.calls.filter((call) => call.name === 'recordOutcome')
    assert.equal(recorded.length, 1) // only the 'submitted' write
  })

  it('never lets an unauthenticated request consume the authenticated allowance', async () => {
    const rateLimited = deps({ consumeRateLimit: async () => false })
    const body = JSON.parse(await signedBody()) as Record<string, unknown>
    body.inputs = '0x270101' // signature no longer matches

    const response = await handleReceiptRequest(post(JSON.stringify(body)), CONFIG, rateLimited)

    assert.equal(response.status, 401)
    assert.deepEqual(response.body, { error: 'invalid_signature' })
    assert.equal(names(rateLimited.calls).includes('rateLimit'), false, 'HMAC must run before the limiter')
    assert.equal(names(rateLimited.calls).includes('claim'), false)
  })

  it('does not charge the allowance for a stale or malformed request either', async () => {
    const stale = deps()
    await handleReceiptRequest(
      post(await signedBody({ now: new Date(NOW.getTime() - 10 * 60 * 1000) })),
      CONFIG,
      stale,
    )
    assert.equal(names(stale.calls).includes('rateLimit'), false)

    const malformed = deps()
    await handleReceiptRequest(post('{ not json'), CONFIG, malformed)
    assert.equal(names(malformed.calls).includes('rateLimit'), false)
  })

  it('signs exactly once when the same idempotency key arrives concurrently', async () => {
    // Mirrors what the unique constraints do in Postgres: the first claim wins,
    // the second observes the row and must not sign again.
    const rows = new Map<string, { nonce: string; status: string; txHash: string | null }>()
    let submits = 0

    const concurrent = deps({
      claim: async ({ idempotencyKey, nonce }) => {
        const existing = rows.get(idempotencyKey)
        if (existing) {
          return { outcome: 'duplicate', status: existing.status, txHash: existing.txHash }
        }
        for (const row of rows.values()) {
          if (row.nonce === nonce) return { outcome: 'replay' }
        }
        rows.set(idempotencyKey, { nonce, status: 'submitting', txHash: null })
        return { outcome: 'claimed' }
      },
      submit: async () => {
        submits += 1
        const hash = `0x${'cd'.repeat(32)}`
        const row = [...rows.values()][0]
        if (row) {
          row.status = 'submitted'
          row.txHash = hash
        }
        return hash
      },
    })

    const body = await signedBody()
    const [first, second] = await Promise.all([
      handleReceiptRequest(post(body), CONFIG, concurrent),
      handleReceiptRequest(post(body), CONFIG, concurrent),
    ])

    assert.equal(submits, 1, 'one request body must produce at most one transaction')
    assert.deepEqual([first.status, second.status], [200, 200])
    assert.equal(first.body.txHash, `0x${'cd'.repeat(32)}`)
    assert.equal(second.body.txHash, `0x${'cd'.repeat(32)}`, 'the loser replays the winner hash')
    assert.equal(second.body.duplicate, true)
  })

  it('treats the same nonce under a different key as a replay', async () => {
    const usedNonces = new Set<string>()
    const concurrent = deps({
      claim: async ({ nonce }) => {
        if (usedNonces.has(nonce)) return { outcome: 'replay' }
        usedNonces.add(nonce)
        return { outcome: 'claimed' }
      },
    })

    const nonce = `0x${'12'.repeat(16)}`
    const first = await handleReceiptRequest(post(await signedBody({ nonce })), CONFIG, concurrent)
    const second = await handleReceiptRequest(
      post(await signedBody({ nonce, evidenceHash: `0x${'cd'.repeat(32)}` })),
      CONFIG,
      concurrent,
    )

    assert.equal(first.status, 200)
    assert.equal(second.status, 409)
    assert.deepEqual(second.body, { error: 'replay' })
  })

  it('fails closed when the processor no longer matches the configuration', async () => {
    const d = deps({ preflight: async () => ({ ok: false, code: 'metadata_mismatch' }) })

    const response = await handleReceiptRequest(post(await signedBody()), CONFIG, d)

    assert.equal(response.status, 503)
    assert.deepEqual(response.body, { error: 'processor_metadata_mismatch' })
    assert.equal(names(d.calls).includes('claim'), false)
    assert.equal(names(d.calls).includes('submit'), false)
  })

  it('rejects an oversized streamed body that hides its length', async () => {
    const d = deps()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const chunk = new TextEncoder().encode('x'.repeat(1024))
        for (let index = 0; index < 8; index += 1) controller.enqueue(chunk)
        controller.close()
      },
    })

    const request = new Request('https://relay.test/receipt', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: stream,
      // `duplex` is required by undici for a streaming request body.
      duplex: 'half',
    } as RequestInit & { duplex: 'half' })

    const response = await handleReceiptRequest(request, CONFIG, d)

    assert.equal(response.status, 413)
    assert.deepEqual(d.calls, [])
  })

  it('rejects the wrong method and media type', async () => {
    const d = deps()

    const get = await handleReceiptRequest(
      new Request('https://relay.test/receipt', { method: 'GET' }),
      CONFIG,
      d,
    )
    assert.equal(get.status, 405)

    const text = await handleReceiptRequest(
      new Request('https://relay.test/receipt', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: '{}',
      }),
      CONFIG,
      d,
    )
    assert.equal(text.status, 415)
    assert.deepEqual(d.calls, [])
  })
})
