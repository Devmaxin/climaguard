/**
 * Server-side receipt protocol primitives.
 *
 * This module is only imported by the Edge Function and tests. It must never
 * be imported by browser code: the HMAC secret must stay in the Edge runtime.
 */

import { POLICY_ID, POLICY_VERSION, canonicalJson } from './policy.ts'

export const RECEIPT_REQUEST_SCHEMA = 'climaguard.receipt-request.v1'
export const MAX_REQUEST_BYTES = 4096
export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000
export const RECEIPT_EVENT_TOPIC =
  '0xf85ff5f0ad93914746b3a9d271b74646a07f4dd4a418de96b5b934c07317894b'
/**
 * `keccak256("climaguard.wind_alert.v1")`, the frozen on-chain policy identity
 * and the second indexed topic of `ReceiptRecorded`. Recomputed with
 * `cast keccak` when the policy id was frozen; it must never move without a
 * policy version bump and a new contract.
 */
export const POLICY_ID_TOPIC =
  '0x175c4e23520adb2e8c78b03e6720caf0ba604d43031f94fbe467f8bd27d8e3dc'

export type ReceiptRequestPayload = {
  schema: typeof RECEIPT_REQUEST_SCHEMA
  policyId: typeof POLICY_ID
  policyVersion: typeof POLICY_VERSION
  processor: string
  circuitId: number
  inputs: string
  evidenceHash: string
  timestamp: string
  nonce: string
  idempotencyKey: string
}

export type ReceiptRequest = ReceiptRequestPayload & {
  signature: string
}

export type ReceiptValidationCode =
  | 'ok'
  | 'invalid_schema'
  | 'too_large'
  | 'invalid_policy'
  | 'invalid_processor'
  | 'invalid_circuit'
  | 'invalid_inputs'
  | 'invalid_evidence'
  | 'stale_timestamp'
  | 'invalid_nonce'
  | 'replay'
  | 'invalid_signature'

export type ReceiptValidation =
  | { ok: true }
  | { ok: false; code: Exclude<ReceiptValidationCode, 'ok'> }

export type ReceiptTransactionState = 'pending' | 'confirmed' | 'failed' | 'unknown'

export type TransactionVerification = {
  state: ReceiptTransactionState
  txHash: string
  blockNumber?: number
  code?: string
}

/** One decoded `ReceiptRecorded` log. */
export type ReceiptEvent = {
  receiptId: bigint
  policyId: string
  processor: string
  circuitId: bigint
  decision: boolean
  inputs: string
  evidenceHash: string
  netlistHash: string
  blockNumber: bigint
  recordedAt: bigint
}

const ADDRESS = /^0x[0-9a-fA-F]{40}$/
const BYTES3 = /^0x[0-9a-fA-F]{6}$/
const BYTES32 = /^0x[0-9a-fA-F]{64}$/
const NONCE = /^0x[0-9a-fA-F]{32}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

function isCircuitId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 0xffffffff
}

function bytesLength(value: string): number {
  return (value.length - 2) / 2
}

function hexToBytes(value: string): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(bytesLength(value))
  const bytes = new Uint8Array(buffer)
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(2 + index * 2, 4 + index * 2), 16)
  }
  return bytes
}

function bytesToHex(value: Uint8Array): string {
  return `0x${Array.from(value, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return bytesToHex(new Uint8Array(digest))
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}

export async function signReceiptRequest(
  payload: ReceiptRequestPayload,
  secret: string,
): Promise<string> {
  const key = await hmacKey(secret)
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(canonicalJson(payload)),
  )
  return bytesToHex(new Uint8Array(signature))
}

async function verifySignature(
  payload: ReceiptRequestPayload,
  signature: string,
  secret: string,
): Promise<boolean> {
  if (!BYTES32.test(signature)) return false

  const key = await hmacKey(secret)
  return crypto.subtle.verify(
    'HMAC',
    key,
    hexToBytes(signature),
    new TextEncoder().encode(canonicalJson(payload)),
  )
}

export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return bytesToHex(bytes)
}

export async function idempotencyKeyFor(inputs: string, evidenceHash: string): Promise<string> {
  return sha256Hex(canonicalJson({ policyId: POLICY_ID, policyVersion: POLICY_VERSION, inputs, evidenceHash }))
}

export async function createReceiptRequest(args: {
  processor: string
  circuitId: number
  inputs: string
  evidenceHash: string
  secret: string
  now?: Date
  nonce?: string
  idempotencyKey?: string
}): Promise<ReceiptRequest> {
  const payload: ReceiptRequestPayload = {
    schema: RECEIPT_REQUEST_SCHEMA,
    policyId: POLICY_ID,
    policyVersion: POLICY_VERSION,
    processor: args.processor,
    circuitId: args.circuitId,
    inputs: args.inputs,
    evidenceHash: args.evidenceHash,
    timestamp: (args.now ?? new Date()).toISOString(),
    nonce: args.nonce ?? createNonce(),
    idempotencyKey: args.idempotencyKey ?? (await idempotencyKeyFor(args.inputs, args.evidenceHash)),
  }

  return { ...payload, signature: await signReceiptRequest(payload, args.secret) }
}

/**
 * Relayer-side validation. This is implemented locally so the protocol can be
 * tested even though the relayer service is not in this repository.
 */
export async function verifyReceiptRequest(
  value: unknown,
  secret: string,
  options: {
    now?: Date
    seenNonces?: Set<string>
    expectedProcessor?: string
    expectedCircuitId?: number
  } = {},
): Promise<ReceiptValidation> {
  if (!isRecord(value)) return { ok: false, code: 'invalid_schema' }

  const keys = Object.keys(value).sort()
  const expected = [
    'circuitId',
    'evidenceHash',
    'idempotencyKey',
    'inputs',
    'nonce',
    'policyId',
    'policyVersion',
    'processor',
    'schema',
    'signature',
    'timestamp',
  ]
  if (keys.join(',') !== expected.join(',')) return { ok: false, code: 'invalid_schema' }

  if (new TextEncoder().encode(JSON.stringify(value)).length > MAX_REQUEST_BYTES) {
    return { ok: false, code: 'too_large' }
  }

  if (value.schema !== RECEIPT_REQUEST_SCHEMA) return { ok: false, code: 'invalid_schema' }
  if (value.policyId !== POLICY_ID || value.policyVersion !== POLICY_VERSION) {
    return { ok: false, code: 'invalid_policy' }
  }
  if (typeof value.processor !== 'string' || !ADDRESS.test(value.processor)) {
    return { ok: false, code: 'invalid_processor' }
  }
  if (options.expectedProcessor && value.processor.toLowerCase() !== options.expectedProcessor.toLowerCase()) {
    return { ok: false, code: 'invalid_processor' }
  }
  if (!isCircuitId(value.circuitId)) return { ok: false, code: 'invalid_circuit' }
  if (options.expectedCircuitId !== undefined && value.circuitId !== options.expectedCircuitId) {
    return { ok: false, code: 'invalid_circuit' }
  }
  if (typeof value.inputs !== 'string' || !BYTES3.test(value.inputs)) {
    return { ok: false, code: 'invalid_inputs' }
  }

  const inputTail = Number.parseInt(value.inputs.slice(6, 8), 16)
  if ((inputTail & 0xfe) !== 0 || (inputTail & 0x01) !== 1) {
    return { ok: false, code: 'invalid_inputs' }
  }

  if (
    typeof value.evidenceHash !== 'string' ||
    !BYTES32.test(value.evidenceHash) ||
    value.evidenceHash.toLowerCase() === `0x${'00'.repeat(32)}`
  ) {
    return { ok: false, code: 'invalid_evidence' }
  }
  if (!isTimestamp(value.timestamp)) return { ok: false, code: 'invalid_schema' }

  const now = (options.now ?? new Date()).getTime()
  if (Math.abs(now - Date.parse(value.timestamp)) > MAX_CLOCK_SKEW_MS) {
    return { ok: false, code: 'stale_timestamp' }
  }

  if (typeof value.nonce !== 'string' || !NONCE.test(value.nonce)) {
    return { ok: false, code: 'invalid_nonce' }
  }
  if (options.seenNonces?.has(value.nonce.toLowerCase())) return { ok: false, code: 'replay' }
  if (typeof value.idempotencyKey !== 'string' || !BYTES32.test(value.idempotencyKey)) {
    return { ok: false, code: 'invalid_schema' }
  }
  if (typeof value.signature !== 'string' || !BYTES32.test(value.signature)) {
    return { ok: false, code: 'invalid_signature' }
  }

  const payload = {
    schema: value.schema,
    policyId: value.policyId,
    policyVersion: value.policyVersion,
    processor: value.processor,
    circuitId: value.circuitId,
    inputs: value.inputs,
    evidenceHash: value.evidenceHash,
    timestamp: value.timestamp,
    nonce: value.nonce,
    idempotencyKey: value.idempotencyKey,
  } as ReceiptRequestPayload

  if (!(await verifySignature(payload, value.signature, secret))) {
    return { ok: false, code: 'invalid_signature' }
  }

  options.seenNonces?.add(value.nonce.toLowerCase())
  return { ok: true }
}

/** Best-effort per-isolate rate limiter. The relayer must enforce the durable limit. */
export class ReceiptRateLimiter {
  private hits = new Map<string, number[]>()
  private max: number
  private windowMs: number
  private maxKeys: number

  constructor(max = 5, windowMs = 60_000, maxKeys = 1000) {
    this.max = max
    this.windowMs = windowMs
    this.maxKeys = maxKeys
  }

  check(key: string, now = Date.now()): boolean {
    const cutoff = now - this.windowMs
    const recent = (this.hits.get(key) ?? []).filter((time) => time > cutoff)

    if (recent.length >= this.max) {
      this.hits.set(key, recent)
      return false
    }

    recent.push(now)
    this.hits.set(key, recent)

    if (this.hits.size > this.maxKeys) {
      const oldest = this.hits.keys().next().value
      if (oldest !== undefined) this.hits.delete(oldest)
    }

    return true
  }
}

async function rpcCall(
  rpcUrl: string,
  method: string,
  params: unknown[],
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetchImpl(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: controller.signal,
    })

    if (!response.ok) throw new Error(`rpc_http_${response.status}`)
    const body = (await response.json()) as { result?: unknown; error?: { code?: number } }
    if (body.error) throw new Error('rpc_error')
    return body.result
  } finally {
    clearTimeout(timer)
  }
}

/** Read one 32-byte head word as a big-endian hex string. */
function word(data: string, index: number): string | null {
  const start = 2 + index * 64
  const end = start + 64
  if (data.length < end) return null
  return `0x${data.slice(start, end)}`
}

function wordToNumber(value: string | null): bigint | null {
  if (!value) return null
  try {
    return BigInt(value)
  } catch {
    return null
  }
}

/**
 * Decode the non-indexed part of `ReceiptRecorded`.
 *
 * `receiptId`, `policyId` and `processor` are indexed (topics 1..3). The data
 * head is `(circuitId, decision, offset(inputs), evidenceHash, netlistHash,
 * blockNumber, recordedAt)`; `inputs` is the only dynamic field, so the
 * evidence hash is always head word 3.
 */
export function decodeReceiptEvent(log: {
  address?: string
  topics?: string[]
  data?: string
}): ReceiptEvent | null {
  const topics = log.topics ?? []
  const data = log.data ?? '0x'
  if (topics.length < 4) return null
  if (topics[0]?.toLowerCase() !== RECEIPT_EVENT_TOPIC) return null

  // RPC providers return 0x-prefixed topics; tests sometimes omit it.
  const topicBody = (topic: string | undefined): string =>
    (topic ?? '').replace(/^0x/i, '').toLowerCase().padStart(64, '0').slice(-64)

  const receiptId = wordToNumber(topics[1] ?? null)
  const circuitId = wordToNumber(word(data, 0))
  const decisionWord = wordToNumber(word(data, 1))
  const evidenceHash = word(data, 3)
  const netlistHash = word(data, 4)
  const blockNumber = wordToNumber(word(data, 5))
  const recordedAt = wordToNumber(word(data, 6))

  if (
    receiptId === null ||
    circuitId === null ||
    decisionWord === null ||
    !evidenceHash ||
    !netlistHash ||
    blockNumber === null ||
    recordedAt === null
  ) {
    return null
  }

  // Head word 2 is the byte offset of the dynamic `inputs` tail.
  const offsetWord = wordToNumber(word(data, 2))
  if (offsetWord === null || offsetWord > BigInt(data.length)) return null
  const tailStart = 2 + Number(offsetWord) * 2
  if (tailStart + 64 > data.length) return null
  const lengthWord = data.slice(tailStart, tailStart + 64)
  if (lengthWord.length !== 64) return null
  const length = Number(BigInt(`0x${lengthWord}`))
  const bodyStart = tailStart + 64
  const body = data.slice(bodyStart, bodyStart + length * 2)
  if (body.length !== length * 2) return null

  return {
    receiptId,
    policyId: `0x${topicBody(topics[2])}`,
    processor: `0x${topicBody(topics[3]).slice(24)}`,
    circuitId,
    decision: decisionWord === 1n,
    inputs: `0x${body}`.toLowerCase(),
    evidenceHash: evidenceHash.toLowerCase(),
    netlistHash: netlistHash.toLowerCase(),
    blockNumber,
    recordedAt,
  }
}

export type ReceiptExpectation = {
  evidenceHash?: string
  inputs?: string
  processor?: string
  circuitId?: number
  policyId?: string
}

/**
 * Confirmation requires a successful receipt, the configured destination, the
 * `ReceiptRecorded` event, and — when expectations are supplied — a matching
 * circuit input, evidence commitment, processor and circuit id. A missing,
 * replaced or mismatched hash is never "confirmed".
 */
export async function verifyReceiptTransaction(
  txHash: string,
  options: {
    rpcUrl: string
    receiptContract: string
    fetchImpl?: typeof fetch
    timeoutMs?: number
    expected?: ReceiptExpectation
  },
): Promise<TransactionVerification> {
  if (!BYTES32.test(txHash)) return { state: 'unknown', txHash, code: 'invalid_hash' }

  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? 5000

  try {
    const receipt = (await rpcCall(
      options.rpcUrl,
      'eth_getTransactionReceipt',
      [txHash],
      fetchImpl,
      timeoutMs,
    )) as {
      status?: string
      to?: string | null
      blockNumber?: string
      logs?: Array<{ address?: string; topics?: string[]; data?: string }>
    } | null

    if (!receipt) {
      const tx = await rpcCall(options.rpcUrl, 'eth_getTransactionByHash', [txHash], fetchImpl, timeoutMs)
      return tx
        ? { state: 'pending', txHash }
        : { state: 'unknown', txHash, code: 'not_found_or_replaced' }
    }

    if (receipt.status === '0x0') return { state: 'failed', txHash, code: 'reverted' }
    if (receipt.status !== '0x1') return { state: 'unknown', txHash, code: 'unexpected_status' }
    if (receipt.to?.toLowerCase() !== options.receiptContract.toLowerCase()) {
      return { state: 'unknown', txHash, code: 'wrong_destination' }
    }

    const event = (receipt.logs ?? [])
      .filter((log) => log.address?.toLowerCase() === options.receiptContract.toLowerCase())
      .map(decodeReceiptEvent)
      .find((decoded): decoded is ReceiptEvent => decoded !== null)

    if (!event) return { state: 'unknown', txHash, code: 'missing_event' }

    const expected = options.expected ?? {}
    if (expected.evidenceHash && event.evidenceHash !== expected.evidenceHash.toLowerCase()) {
      return { state: 'unknown', txHash, code: 'evidence_mismatch' }
    }
    if (expected.inputs && event.inputs !== expected.inputs.toLowerCase()) {
      return { state: 'unknown', txHash, code: 'inputs_mismatch' }
    }
    if (expected.processor && event.processor !== expected.processor.toLowerCase()) {
      return { state: 'unknown', txHash, code: 'processor_mismatch' }
    }
    if (expected.circuitId !== undefined && event.circuitId !== BigInt(expected.circuitId)) {
      return { state: 'unknown', txHash, code: 'circuit_mismatch' }
    }
    if (expected.policyId && event.policyId !== expected.policyId.toLowerCase()) {
      return { state: 'unknown', txHash, code: 'policy_mismatch' }
    }

    return {
      state: 'confirmed',
      txHash,
      blockNumber: receipt.blockNumber ? Number.parseInt(receipt.blockNumber, 16) : undefined,
    }
  } catch {
    return { state: 'unknown', txHash, code: 'rpc_unavailable' }
  }
}
