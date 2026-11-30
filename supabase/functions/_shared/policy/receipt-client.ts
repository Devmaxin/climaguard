/**
 * Disabled-by-default backend hand-off to the receipt relayer.
 *
 * This module never holds a private key and never signs or sends a chain
 * transaction itself. A separately deployed relayer owns the recorder key and
 * submits ClimaGuardReceipt.record(...). The edge function signs the derived
 * policy input and evidence commitment with a server-side HMAC secret.
 */

import type { RiskAssessment } from '../risk/types.ts'
import {
  buildEvidenceSummary,
  encodePolicyInput,
  hashEvidenceSummary,
  preparePolicyInput,
} from './policy.ts'
import {
  MAX_REQUEST_BYTES,
  POLICY_ID_TOPIC,
  createReceiptRequest,
  verifyReceiptTransaction,
  type ReceiptRateLimiter,
  type ReceiptRequest,
  type ReceiptTransactionState,
} from './receipt-protocol.ts'

export type ReceiptEnv = {
  CLIMAGUARD_RECEIPTS_ENABLED?: string
  CLIMAGUARD_RECEIPTS_RELAYER_URL?: string
  CLIMAGUARD_RECEIPTS_HMAC_SECRET?: string
  CLIMAGUARD_RECEIPTS_PROCESSOR?: string
  CLIMAGUARD_RECEIPTS_CIRCUIT_ID?: string
  CLIMAGUARD_RECEIPTS_CONTRACT?: string
  CLIMAGUARD_RECEIPTS_RPC_URL?: string
  CLIMAGUARD_RECEIPTS_TIMEOUT_MS?: string
}

export type ReceiptAttempt =
  | { status: 'disabled' }
  | { status: 'not_configured' }
  | { status: 'not_eligible' }
  | { status: 'invalid_assessment' }
  | { status: 'rate_limited' }
  | { status: 'timeout' }
  | {
      status: 'submitted'
      txHash: string
      evidenceHash: string
      transactionState: ReceiptTransactionState
    }
  | { status: 'error'; code: string }

export type ReceiptOptions = {
  now?: Date
  nonce?: string
  idempotencyKey?: string
  rateLimitKey?: string
  rateLimiter?: ReceiptRateLimiter
  verifyTransaction?: boolean
}

function configuredCircuitId(value: string | undefined): number | null {
  if (!value) return null
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 0xffffffff ? parsed : null
}

function timeoutFrom(value: string | undefined): number {
  const parsed = value ? Number(value) : 5000
  if (!Number.isFinite(parsed)) return 5000
  return Math.min(Math.max(Math.trunc(parsed), 1000), 15_000)
}

/**
 * The flag must be exactly `true`; anything else leaves the path disabled.
 * When disabled this function performs no network access, no HMAC work and no
 * rate-limit accounting.
 */
export async function maybeRecordDecision(
  assessment: RiskAssessment,
  env: ReceiptEnv,
  fetchImpl: typeof fetch = fetch,
  options: ReceiptOptions = {},
): Promise<ReceiptAttempt> {
  if (env.CLIMAGUARD_RECEIPTS_ENABLED !== 'true') return { status: 'disabled' }

  const relayerUrl = env.CLIMAGUARD_RECEIPTS_RELAYER_URL
  const secret = env.CLIMAGUARD_RECEIPTS_HMAC_SECRET
  const processor = env.CLIMAGUARD_RECEIPTS_PROCESSOR
  const circuitId = configuredCircuitId(env.CLIMAGUARD_RECEIPTS_CIRCUIT_ID)

  if (
    !relayerUrl ||
    !secret ||
    secret.length < 16 ||
    !processor ||
    !/^0x[0-9a-fA-F]{40}$/.test(processor) ||
    !circuitId
  ) {
    return { status: 'not_configured' }
  }

  if (
    options.rateLimiter &&
    options.rateLimitKey &&
    !options.rateLimiter.check(options.rateLimitKey, (options.now ?? new Date()).getTime())
  ) {
    return { status: 'rate_limited' }
  }

  let input: ReturnType<typeof preparePolicyInput>
  try {
    input = preparePolicyInput(assessment)
  } catch {
    return { status: 'invalid_assessment' }
  }

  if (!input) return { status: 'not_eligible' }

  let evidenceHash: string
  try {
    evidenceHash = await hashEvidenceSummary(buildEvidenceSummary(assessment, input))
  } catch {
    return { status: 'invalid_assessment' }
  }

  let request: ReceiptRequest
  try {
    request = await createReceiptRequest({
      processor,
      circuitId,
      inputs: encodePolicyInput(input),
      evidenceHash,
      secret,
      now: options.now,
      nonce: options.nonce,
      idempotencyKey: options.idempotencyKey,
    })
  } catch {
    return { status: 'error', code: 'protocol' }
  }

  if (new TextEncoder().encode(JSON.stringify(request)).length > MAX_REQUEST_BYTES) {
    return { status: 'error', code: 'request_too_large' }
  }

  const timeoutMs = timeoutFrom(env.CLIMAGUARD_RECEIPTS_TIMEOUT_MS)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  let txHash: string
  try {
    const response = await fetchImpl(relayerUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      signal: controller.signal,
    })

    if (!response.ok) return { status: 'error', code: `http_${response.status}` }

    let payload: { txHash?: unknown }
    try {
      payload = (await response.json()) as { txHash?: unknown }
    } catch {
      return { status: 'error', code: 'invalid_response' }
    }

    if (typeof payload.txHash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(payload.txHash)) {
      return { status: 'error', code: 'invalid_response' }
    }
    txHash = payload.txHash
  } catch {
    if (controller.signal.aborted) return { status: 'timeout' }
    return { status: 'error', code: 'network' }
  } finally {
    clearTimeout(timer)
  }

  const rpcUrl = env.CLIMAGUARD_RECEIPTS_RPC_URL
  const contract = env.CLIMAGUARD_RECEIPTS_CONTRACT
  if (options.verifyTransaction === false || !rpcUrl || !contract) {
    return { status: 'submitted', txHash, evidenceHash, transactionState: 'unknown' }
  }

  // Confirm against this request's own inputs and evidence commitment, not
  // just "some receipt event exists".
  const verification = await verifyReceiptTransaction(txHash, {
    rpcUrl,
    receiptContract: contract,
    fetchImpl,
    timeoutMs,
    expected: {
      inputs: request.inputs,
      evidenceHash: request.evidenceHash,
      processor: request.processor,
      circuitId: request.circuitId,
      policyId: POLICY_ID_TOPIC,
    },
  })

  return {
    status: 'submitted',
    txHash,
    evidenceHash,
    transactionState: verification.state,
  }
}
