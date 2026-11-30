/**
 * Read-only receipt contract client.
 *
 * The app ships no Ethereum library, so this module encodes the four calls the
 * viewer needs by hand and decodes the fixed-shape return data. It never signs
 * anything: every call is `eth_call`.
 */

import type { ReceiptRecord } from './receipt-types'

export const SELECTOR_GET_RECEIPT = '0xb63e6ac3' // getReceipt(uint256)
export const SELECTOR_CIRCUIT_INFO = '0x084d60f1' // circuitInfo(uint256)
export const SELECTOR_EVAL = '0x934d06ea' // eval(uint256,bytes)

export type CircuitInfo = { nIn: number; nOut: number; nState: number; gateCount: bigint }

function word(value: bigint | string): string {
  return typeof value === 'string'
    ? value.replace(/^0x/, '').padStart(64, '0').slice(-64)
    : value.toString(16).padStart(64, '0')
}

function readWord(data: string, index: number, base = 0): string | null {
  const start = base + index * 64
  const end = start + 64
  if (data.length < end) return null
  return data.slice(start, end)
}

function wordToBigInt(value: string | null): bigint | null {
  if (!value) return null
  try {
    return BigInt(`0x${value}`)
  } catch {
    return null
  }
}

export function encodeGetReceipt(receiptId: bigint): string {
  return `${SELECTOR_GET_RECEIPT}${word(receiptId)}`
}

export function encodeCircuitInfo(circuitId: bigint): string {
  return `${SELECTOR_CIRCUIT_INFO}${word(circuitId)}`
}

/** `eval(uint256 id, bytes inputs)` with the dynamic argument in the tail. */
export function encodeEval(circuitId: bigint, inputs: string): string {
  const body = inputs.replace(/^0x/, '')
  const padded = body.padEnd(Math.ceil(body.length / 64) * 64, '0')
  return `${SELECTOR_EVAL}${word(circuitId)}${word(64n)}${word(BigInt(body.length / 2))}${padded}`
}

export function decodeReceiptResult(data: string, receiptId: bigint): ReceiptRecord | null {
  if (!data.startsWith('0x')) return null
  const body = data.slice(2)

  // The function returns a single tuple, so the outer offset is 0x20.
  const outerOffset = wordToBigInt(readWord(body, 0))
  if (outerOffset === null) return null
  const base = Number(outerOffset) * 2

  const policyId = readWord(body, 0, base)
  const policyVersion = wordToBigInt(readWord(body, 1, base))
  const processor = readWord(body, 2, base)
  const circuitId = wordToBigInt(readWord(body, 3, base))
  const decision = wordToBigInt(readWord(body, 4, base))
  const inputsOffset = wordToBigInt(readWord(body, 5, base))
  const evidenceHash = readWord(body, 6, base)
  const netlistHash = readWord(body, 7, base)
  const blockNumber = wordToBigInt(readWord(body, 8, base))
  const recordedAt = wordToBigInt(readWord(body, 9, base))

  if (
    !policyId ||
    policyVersion === null ||
    !processor ||
    circuitId === null ||
    decision === null ||
    inputsOffset === null ||
    !evidenceHash ||
    !netlistHash ||
    blockNumber === null ||
    recordedAt === null
  ) {
    return null
  }

  const inputsStart = base + Number(inputsOffset) * 2
  const inputsLength = wordToBigInt(readWord(body, 0, inputsStart))
  if (inputsLength === null) return null
  const inputsBody = body.slice(inputsStart + 64, inputsStart + 64 + Number(inputsLength) * 2)
  if (inputsBody.length !== Number(inputsLength) * 2) return null

  return {
    receiptId,
    policyId: `0x${policyId}`,
    policyVersion: Number(policyVersion),
    processor: `0x${processor.slice(24)}`.toLowerCase(),
    circuitId,
    decision: decision === 1n,
    inputs: `0x${inputsBody}`.toLowerCase(),
    evidenceHash: `0x${evidenceHash}`,
    netlistHash: `0x${netlistHash}`,
    blockNumber,
    recordedAt,
  }
}

/** Decode the single `bytes` returned by `eval` into its first byte. */
export function decodeEvalResult(data: string): number | null {
  if (!data.startsWith('0x')) return null
  const body = data.slice(2)
  const offset = wordToBigInt(readWord(body, 0))
  if (offset === null) return null
  const base = Number(offset) * 2
  const length = wordToBigInt(readWord(body, 0, base))
  if (length === null || length === 0n) return null
  const bodyHex = body.slice(base + 64, base + 64 + Number(length) * 2)
  if (bodyHex.length !== Number(length) * 2) return null
  return Number.parseInt(bodyHex.slice(0, 2), 16)
}

export function decodeCircuitInfo(data: string): CircuitInfo | null {
  if (!data.startsWith('0x')) return null
  const body = data.slice(2)
  const nIn = wordToBigInt(readWord(body, 0))
  const nOut = wordToBigInt(readWord(body, 1))
  const nState = wordToBigInt(readWord(body, 2))
  const gateCount = wordToBigInt(readWord(body, 3))
  if (nIn === null || nOut === null || nState === null || gateCount === null) return null
  return { nIn: Number(nIn), nOut: Number(nOut), nState: Number(nState), gateCount }
}

export type RpcResult<T> = { ok: true; value: T } | { ok: false; error: string }

async function ethCall(
  rpcUrl: string,
  to: string,
  data: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<RpcResult<string>> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetchImpl(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }),
      signal: controller.signal,
    })

    if (!response.ok) return { ok: false, error: `rpc_http_${response.status}` }

    const payload = (await response.json()) as { result?: unknown; error?: { message?: string } }
    if (typeof payload.result !== 'string') return { ok: false, error: 'rpc_error' }
    return { ok: true, value: payload.result }
  } catch {
    return { ok: false, error: 'rpc_unavailable' }
  } finally {
    clearTimeout(timer)
  }
}

export async function readReceipt(args: {
  rpcUrl: string
  contract: string
  receiptId: bigint
  fetchImpl?: typeof fetch
  timeoutMs?: number
}): Promise<RpcResult<ReceiptRecord>> {
  const result = await ethCall(
    args.rpcUrl,
    args.contract,
    encodeGetReceipt(args.receiptId),
    args.fetchImpl ?? fetch,
    args.timeoutMs ?? 6000,
  )
  if (!result.ok) return result

  const record = decodeReceiptResult(result.value, args.receiptId)
  if (!record || record.policyId === `0x${'00'.repeat(32)}`) {
    return { ok: false, error: 'not_found' }
  }
  return { ok: true, value: record }
}

export async function readCircuitInfo(args: {
  rpcUrl: string
  processor: string
  circuitId: bigint
  fetchImpl?: typeof fetch
  timeoutMs?: number
}): Promise<RpcResult<CircuitInfo>> {
  const result = await ethCall(
    args.rpcUrl,
    args.processor,
    encodeCircuitInfo(args.circuitId),
    args.fetchImpl ?? fetch,
    args.timeoutMs ?? 6000,
  )
  if (!result.ok) return result

  const info = decodeCircuitInfo(result.value)
  return info ? { ok: true, value: info } : { ok: false, error: 'decode_failed' }
}

export async function evaluateCircuit(args: {
  rpcUrl: string
  processor: string
  circuitId: bigint
  inputs: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
}): Promise<RpcResult<number>> {
  const result = await ethCall(
    args.rpcUrl,
    args.processor,
    encodeEval(args.circuitId, args.inputs),
    args.fetchImpl ?? fetch,
    args.timeoutMs ?? 6000,
  )
  if (!result.ok) return result

  const value = decodeEvalResult(result.value)
  return value === null ? { ok: false, error: 'decode_failed' } : { ok: true, value }
}
