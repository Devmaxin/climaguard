import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { RiskAssessment } from '../risk/types.ts'
import {
  buildEvidenceSummary,
  encodePolicyInput,
  hashEvidenceSummary,
  preparePolicyInput,
} from './policy.ts'
import { maybeRecordDecision, type ReceiptEnv } from './receipt-client.ts'
import { POLICY_ID_TOPIC, RECEIPT_EVENT_TOPIC, ReceiptRateLimiter } from './receipt-protocol.ts'

const PROCESSOR = `0x${'11'.repeat(20)}`
const CONTRACT = `0x${'22'.repeat(20)}`
const TX_HASH = `0x${'ab'.repeat(32)}`
const FIXED_NOW = new Date('2026-11-29T12:00:00.000Z')

const CONFIG: ReceiptEnv = {
  CLIMAGUARD_RECEIPTS_ENABLED: 'true',
  CLIMAGUARD_RECEIPTS_RELAYER_URL: 'https://relay.test/receipt',
  CLIMAGUARD_RECEIPTS_HMAC_SECRET: 'test-hmac-secret-at-least-16-bytes',
  CLIMAGUARD_RECEIPTS_PROCESSOR: PROCESSOR,
  CLIMAGUARD_RECEIPTS_CIRCUIT_ID: '1',
  CLIMAGUARD_RECEIPTS_CONTRACT: CONTRACT,
  CLIMAGUARD_RECEIPTS_RPC_URL: 'https://rpc.test',
}

function assessment(overrides: Partial<RiskAssessment> = {}): RiskAssessment {
  return {
    cityKey: 'lagos',
    status: 'ready',
    forecastReferenceTime: '2026-11-29T06:00:00.000Z',
    fetchedAt: '2026-11-29T11:00:00.000Z',
    source: 'ECMWF Open Data (IFS 0.25°)',
    licence: 'CC BY 4.0',
    evidence: {
      windowHours: 24,
      windowStart: '2026-11-29T12:00:00.000Z',
      windowEnd: '2026-11-30T12:00:00.000Z',
      maxTemperatureC: 28,
      minTemperatureC: 24,
      maxWindSpeedKmh: 39,
      windDirectionDeg: 180,
      precipitationTotalMm: 0,
      temperatureTrendC: 0,
      windSpeedTrendKmh: 0,
      pressureTrendHpa: 0,
      coverage: { wind_speed: { observed: 8, expected: 8 } },
    },
    verdicts: {
      storm: {
        kind: 'below-threshold',
        hazard: 'storm',
        observedKmh: 39,
        thresholdKmh: 39,
        source: 'WMO Beaufort wind scale',
      },
    },
    ...overrides,
  }
}

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function noCallFetch(): { impl: typeof fetch; calls: () => number } {
  let calls = 0
  return {
    calls: () => calls,
    impl: (async () => {
      calls += 1
      return response({})
    }) as typeof fetch,
  }
}

describe('disabled receipt client', () => {
  it('does nothing and makes no request when unset', async () => {
    const fetch = noCallFetch()

    assert.deepEqual(await maybeRecordDecision(assessment(), {}, fetch.impl), {
      status: 'disabled',
    })
    assert.equal(fetch.calls(), 0)
  })

  it('requires the exact true flag', async () => {
    const fetch = noCallFetch()

    const result = await maybeRecordDecision(
      assessment(),
      { ...CONFIG, CLIMAGUARD_RECEIPTS_ENABLED: 'TRUE' },
      fetch.impl,
    )

    assert.deepEqual(result, { status: 'disabled' })
    assert.equal(fetch.calls(), 0)
  })

  it('reports not_configured without every required server setting', async () => {
    const fetch = noCallFetch()

    const result = await maybeRecordDecision(
      assessment(),
      { ...CONFIG, CLIMAGUARD_RECEIPTS_HMAC_SECRET: undefined },
      fetch.impl,
    )

    assert.deepEqual(result, { status: 'not_configured' })
    assert.equal(fetch.calls(), 0)

    const badProcessor = await maybeRecordDecision(
      assessment(),
      { ...CONFIG, CLIMAGUARD_RECEIPTS_PROCESSOR: '0x1234' },
      fetch.impl,
    )
    assert.deepEqual(badProcessor, { status: 'not_configured' })
    assert.equal(fetch.calls(), 0)
  })
})

describe('enabled receipt client', () => {
  it('signs and forwards only the derived policy input and evidence commitment', async () => {
    let requestBody: Record<string, unknown> | null = null
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>
      return response({ txHash: TX_HASH })
    }) as typeof fetch

    const subject = assessment()
    const result = await maybeRecordDecision(subject, CONFIG, fetchImpl, {
      now: FIXED_NOW,
      nonce: `0x${'cd'.repeat(16)}`,
      idempotencyKey: `0x${'ef'.repeat(32)}`,
      verifyTransaction: false,
    })

    assert.equal(result.status, 'submitted')
    if (result.status !== 'submitted') return
    assert.equal(result.txHash, TX_HASH)
    assert.equal(result.transactionState, 'unknown')
    assert.ok(requestBody)

    const input = preparePolicyInput(subject)
    assert.ok(input)
    const expectedHash = await hashEvidenceSummary(buildEvidenceSummary(subject, input))

    assert.equal(result.evidenceHash, expectedHash)
    const body = requestBody as unknown as Record<string, unknown>
    assert.deepEqual(body, {
      schema: 'climaguard.receipt-request.v1',
      policyId: 'climaguard.wind_alert.v1',
      policyVersion: 1,
      processor: PROCESSOR,
      circuitId: 1,
      inputs: '0x270001',
      evidenceHash: expectedHash,
      timestamp: FIXED_NOW.toISOString(),
      nonce: `0x${'cd'.repeat(16)}`,
      idempotencyKey: `0x${'ef'.repeat(32)}`,
      signature: body.signature,
    })
    assert.match(String(body.signature), /^0x[0-9a-f]{64}$/)

    const serialized = JSON.stringify(body)
    for (const forbidden of ['lagos', 'userId', 'email', 'coordinates', 'points', 'forecast']) {
      assert.equal(serialized.includes(forbidden), false, forbidden)
    }
  })

  it('does not submit when the storm verdict is absent', async () => {
    const fetch = noCallFetch()

    const result = await maybeRecordDecision(
      assessment({ verdicts: {} }),
      CONFIG,
      fetch.impl,
      { verifyTransaction: false },
    )

    assert.deepEqual(result, { status: 'not_eligible' })
    assert.equal(fetch.calls(), 0)
  })

  it('does not submit when the assessment is not ready', async () => {
    const fetch = noCallFetch()

    const result = await maybeRecordDecision(
      assessment({ status: 'stale' }),
      CONFIG,
      fetch.impl,
      { verifyTransaction: false },
    )

    assert.deepEqual(result, { status: 'not_eligible' })
    assert.equal(fetch.calls(), 0)
  })

  it('rejects an invalid assessment without submitting', async () => {
    const fetch = noCallFetch()
    const invalid = assessment()
    invalid.evidence.maxWindSpeedKmh = Number.NaN

    const result = await maybeRecordDecision(invalid, CONFIG, fetch.impl, {
      verifyTransaction: false,
    })

    assert.deepEqual(result, { status: 'invalid_assessment' })
    assert.equal(fetch.calls(), 0)
  })

  it('returns rate_limited before any network access', async () => {
    const fetch = noCallFetch()

    const result = await maybeRecordDecision(assessment(), CONFIG, fetch.impl, {
      rateLimitKey: 'user',
      rateLimiter: new ReceiptRateLimiter(0),
      verifyTransaction: false,
    })

    assert.deepEqual(result, { status: 'rate_limited' })
    assert.equal(fetch.calls(), 0)
  })

  it('times out a slow relayer without delaying indefinitely', async () => {
    const fetchImpl = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        })
      })) as typeof fetch

    const result = await maybeRecordDecision(
      assessment(),
      { ...CONFIG, CLIMAGUARD_RECEIPTS_TIMEOUT_MS: '1000' },
      fetchImpl,
      { verifyTransaction: false },
    )

    assert.deepEqual(result, { status: 'timeout' })
  })

  it('reports HTTP, malformed and dropped relayer failures without throwing', async () => {
    const httpError = (async () => response({}, 503)) as typeof fetch
    assert.deepEqual(
      await maybeRecordDecision(assessment(), CONFIG, httpError, { verifyTransaction: false }),
      { status: 'error', code: 'http_503' },
    )

    const malformed = (async () => response({ txHash: '0x1234' })) as typeof fetch
    assert.deepEqual(
      await maybeRecordDecision(assessment(), CONFIG, malformed, { verifyTransaction: false }),
      { status: 'error', code: 'invalid_response' },
    )

    const notJson = (async () => new Response('not json', { status: 200 })) as typeof fetch
    assert.deepEqual(
      await maybeRecordDecision(assessment(), CONFIG, notJson, { verifyTransaction: false }),
      { status: 'error', code: 'invalid_response' },
    )

    const dropped = (async () => {
      throw new Error('boom')
    }) as typeof fetch
    assert.deepEqual(
      await maybeRecordDecision(assessment(), CONFIG, dropped, { verifyTransaction: false }),
      { status: 'error', code: 'network' },
    )
  })

  it('requires destination, success status and event before confirming', async () => {
    function rpcFetch(receipt: unknown, tx: unknown = null): typeof fetch {
      return (async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).includes('relay')) return response({ txHash: TX_HASH })
        const body = JSON.parse(String(init?.body)) as { method: string }
        if (body.method === 'eth_getTransactionReceipt') return response({ result: receipt })
        if (body.method === 'eth_getTransactionByHash') return response({ result: tx })
        return response({ error: { code: -32601 } })
      }) as typeof fetch
    }

    // The confirmation path now demands the event carry this request's own
    // inputs and evidence commitment, so build the log from the real values.
    const input = preparePolicyInput(assessment())
    assert.ok(input)
    const expectedInputs = encodePolicyInput(input)
    const expectedEvidence = await hashEvidenceSummary(buildEvidenceSummary(assessment(), input))

    function word(value: bigint | string): string {
      return typeof value === 'string'
        ? value.replace(/^0x/, '').padStart(64, '0')
        : value.toString(16).padStart(64, '0')
    }

    const inputsBody = expectedInputs.replace(/^0x/, '')
    const data = `0x${[
      word(1n),
      word(1n),
      word(0xe0n),
      word(expectedEvidence),
      word(`0x${'77'.repeat(32)}`),
      word(16n),
      word(1_765_000_000n),
      word(BigInt(inputsBody.length / 2)),
      inputsBody.padEnd(64, '0'),
    ].join('')}`

    const eventLog = {
      address: CONTRACT,
      topics: [
        RECEIPT_EVENT_TOPIC,
        `0x${word(1n)}`,
        POLICY_ID_TOPIC,
        `0x${word(PROCESSOR)}`,
      ],
      data,
    }

    const confirmed = await maybeRecordDecision(assessment(), CONFIG, rpcFetch({
      status: '0x1',
      to: CONTRACT,
      blockNumber: '0x10',
      logs: [eventLog],
    }), { verifyTransaction: true })
    assert.equal(confirmed.status, 'submitted')
    if (confirmed.status === 'submitted') assert.equal(confirmed.transactionState, 'confirmed')

    const failed = await maybeRecordDecision(assessment(), CONFIG, rpcFetch({ status: '0x0' }), {
      verifyTransaction: true,
    })
    if (failed.status === 'submitted') assert.equal(failed.transactionState, 'failed')

    const wrongDestination = await maybeRecordDecision(
      assessment(),
      CONFIG,
      rpcFetch({ status: '0x1', to: `0x${'33'.repeat(20)}`, logs: [] }),
      { verifyTransaction: true },
    )
    if (wrongDestination.status === 'submitted') {
      assert.equal(wrongDestination.transactionState, 'unknown')
    }

    const missingEvent = await maybeRecordDecision(
      assessment(),
      CONFIG,
      rpcFetch({ status: '0x1', to: CONTRACT, logs: [] }),
      { verifyTransaction: true },
    )
    if (missingEvent.status === 'submitted') assert.equal(missingEvent.transactionState, 'unknown')

    const replaced = await maybeRecordDecision(assessment(), CONFIG, rpcFetch(null, null), {
      verifyTransaction: true,
    })
    if (replaced.status === 'submitted') assert.equal(replaced.transactionState, 'unknown')
  })
})
