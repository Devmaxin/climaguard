/**
 * Receipt relayer — transport-independent core.
 *
 * The relayer is the only component that holds the recorder key. It accepts a
 * request that the Daily Brief Edge Function already signed with the shared
 * HMAC secret, claims a durable nonce + idempotency row, submits one
 * `ClimaGuardReceipt.record(...)` transaction and reports what the chain says.
 *
 * Everything here is pure transport logic with injected side effects, so the
 * whole decision table is unit tested without a database, a key or a network.
 * The caller (index.ts) supplies Postgres and the signer.
 */

import {
  MAX_REQUEST_BYTES,
  verifyReceiptRequest,
  type ReceiptTransactionState,
} from '../_shared/policy/receipt-protocol.ts'

export type RelayerConfig = {
  hmacSecret: string
  expectedProcessor: string
  expectedCircuitId: number
  receiptContract: string
  maxRequestsPerWindow: number
}

export type ClaimOutcome =
  | { outcome: 'claimed' }
  | { outcome: 'duplicate'; status: string; txHash: string | null }
  | { outcome: 'idempotency_conflict' }
  | { outcome: 'replay' }

export type RelayerDeps = {
  now?: Date
  /**
   * Read-only chain check that the configured processor is still registered and
   * still exposes the configured circuit. Cached by the caller per isolate so
   * this is one RPC round trip, not one per request.
   */
  preflight: () => Promise<{ ok: true } | { ok: false; code: string }>
  consumeRateLimit: (bucket: string, limit: number) => Promise<boolean>
  claim: (request: {
    idempotencyKey: string
    nonce: string
    inputs: string
    evidenceHash: string
  }) => Promise<ClaimOutcome>
  submit: (inputs: string, evidenceHash: string) => Promise<string>
  recordOutcome: (args: {
    idempotencyKey: string
    status: 'submitting' | 'submitted' | 'confirmed' | 'failed' | 'unknown'
    txHash: string | null
    error?: string
  }) => Promise<void>
  verifyTransaction: (
    txHash: string,
    expected: { inputs: string; evidenceHash: string },
  ) => Promise<{ state: ReceiptTransactionState; code?: string }>
}

export type RelayerResponse = {
  status: number
  body: Record<string, unknown>
}

const RATE_LIMIT_BUCKET = 'record-receipt:global'

function failure(status: number, error: string): RelayerResponse {
  return { status, body: { error } }
}

/**
 * Read the body with a hard byte ceiling while it streams in, so an oversized
 * or chunked request is abandoned before it is buffered. A missing
 * `content-length` is not evidence of a small body.
 */
async function readBoundedBody(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) return null

  if (!request.body) return ''

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue

      total += value.byteLength
      if (total > MAX_REQUEST_BYTES) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
  } catch {
    return null
  }

  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }

  return new TextDecoder().decode(merged)
}

export async function handleReceiptRequest(
  request: Request,
  config: RelayerConfig,
  deps: RelayerDeps,
): Promise<RelayerResponse> {
  if (request.method !== 'POST') return failure(405, 'method_not_allowed')

  const contentType = request.headers.get('content-type') ?? ''
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return failure(415, 'unsupported_media_type')
  }

  const text = await readBoundedBody(request)
  if (text === null) return failure(413, 'too_large')

  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    return failure(400, 'invalid_json')
  }

  // Signature first: HMAC-SHA256 over a bounded (<= 4 KiB) body is cheap, and
  // charging the shared durable allowance for unauthenticated garbage would let
  // anyone starve the real caller. Only a request that proves knowledge of the
  // secret may consume the authenticated allowance.
  const validation = await verifyReceiptRequest(payload, config.hmacSecret, {
    now: deps.now ?? new Date(),
    expectedProcessor: config.expectedProcessor,
    expectedCircuitId: config.expectedCircuitId,
  })

  if (!validation.ok) {
    const status = validation.code === 'invalid_signature' ? 401 : 400
    return failure(status, validation.code)
  }

  try {
    const allowed = await deps.consumeRateLimit(RATE_LIMIT_BUCKET, config.maxRequestsPerWindow)
    if (!allowed) return failure(429, 'rate_limited')
  } catch {
    return failure(503, 'rate_limit_unavailable')
  }

  // Fail closed if the configured processor or circuit is no longer the one the
  // contract will accept: a signature is not evidence that the chain still
  // agrees with our configuration.
  let preflight: { ok: true } | { ok: false; code: string }
  try {
    preflight = await deps.preflight()
  } catch {
    preflight = { ok: false, code: 'unavailable' }
  }
  if (!preflight.ok) return failure(503, `processor_${preflight.code}`)

  // Narrowed by the successful validation above.
  const request_ = payload as {
    idempotencyKey: string
    nonce: string
    inputs: string
    evidenceHash: string
  }

  let claim: ClaimOutcome
  try {
    claim = await deps.claim({
      idempotencyKey: request_.idempotencyKey.toLowerCase(),
      nonce: request_.nonce.toLowerCase(),
      inputs: request_.inputs.toLowerCase(),
      evidenceHash: request_.evidenceHash.toLowerCase(),
    })
  } catch {
    return failure(503, 'claim_unavailable')
  }

  if (claim.outcome === 'replay') return failure(409, 'replay')
  if (claim.outcome === 'idempotency_conflict') return failure(409, 'idempotency_conflict')

  if (claim.outcome === 'duplicate') {
    if (!claim.txHash) {
      // A previous attempt claimed the request but never recorded a hash. It may
      // still be in flight, so signing again could double-submit. Refuse.
      return failure(409, 'in_progress')
    }

    const state: ReceiptTransactionState =
      claim.status === 'confirmed' || claim.status === 'failed' || claim.status === 'unknown'
        ? claim.status
        : 'pending'

    return {
      status: 200,
      body: { txHash: claim.txHash, transactionState: state, duplicate: true },
    }
  }

  // Claimed. From here a failure must be recorded, because the nonce can never
  // be claimed again.
  let txHash: string
  try {
    txHash = await deps.submit(request_.inputs, request_.evidenceHash)
  } catch {
    await safeRecord(deps, request_.idempotencyKey, 'unknown', null, 'submit_failed')
    return failure(502, 'submit_failed')
  }

  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
    await safeRecord(deps, request_.idempotencyKey, 'unknown', null, 'invalid_tx_hash')
    return failure(502, 'submit_failed')
  }

  await safeRecord(deps, request_.idempotencyKey, 'submitted', txHash)

  const verification = await deps.verifyTransaction(txHash, {
    inputs: request_.inputs.toLowerCase(),
    evidenceHash: request_.evidenceHash.toLowerCase(),
  })

  if (verification.state === 'confirmed' || verification.state === 'failed') {
    await safeRecord(deps, request_.idempotencyKey, verification.state, txHash, verification.code)
  }

  return {
    status: 200,
    body: {
      txHash,
      transactionState: verification.state,
      ...(verification.code ? { code: verification.code } : {}),
    },
  }
}

async function safeRecord(
  deps: RelayerDeps,
  idempotencyKey: string,
  status: 'submitting' | 'submitted' | 'confirmed' | 'failed' | 'unknown',
  txHash: string | null,
  error?: string,
): Promise<void> {
  try {
    await deps.recordOutcome({ idempotencyKey, status, txHash, error })
  } catch {
    // Losing the bookkeeping write is not a reason to hide the on-chain result.
    console.error(JSON.stringify({ event: 'receipt_outcome_write_failed', status }))
  }
}

export { MAX_REQUEST_BYTES }
