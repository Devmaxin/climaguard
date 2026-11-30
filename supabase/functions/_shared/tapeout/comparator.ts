/**
 * Read-only client for the deployed TapeOut comparator on X Layer.
 *
 * The circuit used here is a third-party one: Atropyle's circuit 2 computes
 * `(input & 0x0f) >= (input >> 4)` over a single input byte. ClimaGuard calls
 * it through `eval`, which is a `view`-style evaluation reached with
 * `eth_call`, so nothing is signed, mined or recorded. There is no wallet, no
 * key and no write path anywhere in this module.
 *
 * SAFETY RULES
 *   * One deadline for the whole check (`DEFAULT_DEADLINE_MS`). Every request
 *     is given only the time that is left, so five sequential calls and any
 *     retry can never add up to more than the budget.
 *   * No automatic retries. The check is optional; a slow node means "not
 *     completed", never a longer wait for the reader.
 *   * Every call is pinned to one block number, and the number travels back
 *     with the result.
 *   * Identity is verified against the live processor: the circuit must be
 *     minted, its metadata must match, and the Keccak hash of the netlist the
 *     processor reports must equal the expected hash. That verification is
 *     cached only for a bounded window and always reports the block it
 *     actually happened at (`identityBlock`), so a cached identity is never
 *     presented as though it had been re-checked at the evaluation block.
 *   * ABI output is decoded strictly. `bytes` return data is never treated as a
 *     left-padded integer: the offset, the length and the padding are all
 *     checked, and the single data byte must be exactly 0x00 or 0x01.
 *   * A transport failure is an `unavailable` result. It is never turned into a
 *     "no alert" verdict, and the caller always keeps its own decision.
 */

import { keccak256Hex } from './keccak.ts'
import { POLICY_ID, POLICY_VERSION } from '../policy/policy.ts'

export const X_LAYER_CHAIN_ID = 196
/** Public X Layer mainnet endpoint. Overridable for tests and for a proxy. */
export const DEFAULT_TAPEOUT_RPC_URL = 'https://rpc.xlayer.tech'

/** Atropyle — an existing, already-deployed TapeOut processor (index 440). */
export const ATROPYLE_PROCESSOR = '0x523db7bacD35a6EFc384367D66AEC1CBA07a4A05'
export const ATROPYLE_CIRCUIT_ID = 2

/** `circuitInfo(2)` on the processor above, confirmed against live chain state. */
export const EXPECTED_CIRCUIT_INFO = { nIn: 8, nOut: 1, nState: 0, gateCount: 25 } as const
/** Keccak-256 of the 175-byte netlist the processor reports for circuit 2. */
export const EXPECTED_NETLIST_HASH =
  '0x19adccef7c7b0e6661f36ff9dde8a54d662ce21d5b86207b8e8e2a9005f23a32'

export const SELECTORS = {
  nextId: '0x61b8ce8c',
  circuitInfo: '0x084d60f1',
  netlist: '0x3fc4be56',
  eval: '0x934d06ea',
} as const

/**
 * Total budget for the whole check, not per request. Observed live latency for
 * a cold identity check is about 1.1 s when the three independent reads run
 * concurrently, plus ~0.5 s for the evaluation; 3 s leaves room for a slow
 * node without ever reaching the reader's 15 s request timeout.
 */
export const DEFAULT_DEADLINE_MS = 3000
/** No retries: a retry would multiply the wait for an optional feature. */
export const DEFAULT_RETRIES = 0
/** How long a verified identity may be reused before it is re-checked. */
export const DEFAULT_IDENTITY_TTL_MS = 10 * 60 * 1000

export type TapeoutStatus = 'match' | 'disagreement' | 'unavailable' | 'not_eligible' | 'disabled'

export type TapeoutUnavailableReason =
  | 'rpc-unavailable'
  | 'timeout'
  | 'invalid-response'
  | 'metadata-mismatch'
  | 'netlist-mismatch'
  | 'mapping-mismatch'
  | 'internal-error'

export type TapeoutVerification = 'metadata-and-netlist-confirmed' | 'not-confirmed'

export type TapeoutEvidence = {
  schema: 'climaguard.tapeout-check.v1'
  status: TapeoutStatus
  chainId: number
  processor: string
  circuitId: number
  /** Keccak of the netlist read from the processor, or null. */
  netlistHash: string | null
  /** Block at which the processor, circuit metadata and netlist were checked. */
  identityBlock: number | null
  policyId: string
  policyVersion: number
  windLevel: number | null
  alertLevel: number | null
  encodedInput: string | null
  circuitOutput: 0 | 1 | null
  localDecision: boolean | null
  /** Block the evaluation itself was pinned to. */
  blockNumber: number | null
  verification: TapeoutVerification
  reason?: TapeoutUnavailableReason
}

export type TapeoutErrorCode =
  | 'timeout'
  | 'rpc-unavailable'
  | 'invalid-response'
  | 'metadata-mismatch'
  | 'netlist-mismatch'

export class TapeoutError extends Error {
  readonly code: TapeoutErrorCode

  constructor(code: TapeoutErrorCode, message: string) {
    super(message)
    this.name = 'TapeoutError'
    this.code = code
  }
}

/** The minimal transport shape this module needs; `fetch` satisfies it. */
export type TapeoutTransport = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>

export type TapeoutClientConfig = {
  rpcUrl?: string
  /** Total budget for the whole check, measured from the first RPC operation. */
  deadlineMs?: number
  /** Extra attempts after the first. Disabled for this optional check. */
  retries?: number
  /** How long a verified identity may be reused. 0 re-checks every call. */
  identityTtlMs?: number
  transport?: TapeoutTransport
  /** Injectable clock, for tests only. */
  now?: () => number
}

type VerifiedCircuit = {
  metadata: CircuitInfo
  netlistHash: string
  /** Block the identity check ran at. */
  identityBlock: number
  /** Epoch ms after which the entry must be re-checked. */
  expiresAt: number
}

/** Successful identity checks only, bounded by `identityTtlMs`. */
const identityCache = new Map<string, VerifiedCircuit>()

export function resetTapeoutIdentityCache(): void {
  identityCache.clear()
}

function paddedWord(value: number): string {
  return value.toString(16).padStart(64, '0')
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

type JsonRpcResponse = { jsonrpc?: unknown; id?: unknown; result?: unknown; error?: unknown }

class RpcClient {
  readonly url: string
  readonly retries: number
  readonly transport: TapeoutTransport
  private readonly deadline: number
  private readonly now: () => number

  constructor(config: TapeoutClientConfig, deadline: number) {
    this.url = config.rpcUrl ?? DEFAULT_TAPEOUT_RPC_URL
    this.retries = Math.max(0, config.retries ?? DEFAULT_RETRIES)
    this.deadline = deadline
    this.now = config.now ?? Date.now

    const transport = config.transport ?? (globalThis.fetch as unknown as TapeoutTransport)
    if (typeof transport !== 'function') {
      throw new TapeoutError('rpc-unavailable', 'No HTTP transport is available.')
    }
    this.transport = transport
  }

  /** Milliseconds left in the check's total budget. */
  remaining(): number {
    return this.deadline - this.now()
  }

  /**
   * One JSON-RPC request. The per-request timeout is whatever is left of the
   * total budget, so sequential calls cannot each take a full timeout, and an
   * aborted request cannot resolve into a usable result afterwards.
   */
  async request(method: string, params: unknown[]): Promise<unknown> {
    const attempts = this.retries + 1

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const remaining = this.remaining()
      if (remaining <= 0) {
        throw new TapeoutError('timeout', 'The X Layer check ran out of time.')
      }

      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), remaining)
      const startedAt = this.now()

      try {
        const response = await this.transport(this.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          signal: controller.signal,
        })

        // A transport that ignores the abort and answers late must not produce
        // a result once the budget is spent.
        if (this.now() - startedAt >= remaining || this.remaining() <= 0) {
          throw new TapeoutError('timeout', 'The X Layer check ran out of time.')
        }

        if (!response.ok) {
          if (response.status >= 500 && attempt < attempts) {
            await sleep(150 * attempt)
            continue
          }
          throw new TapeoutError('rpc-unavailable', `RPC responded with HTTP ${response.status}.`)
        }

        const text = await response.text()
        let payload: JsonRpcResponse
        try {
          payload = JSON.parse(text) as JsonRpcResponse
        } catch {
          // A proxy or captive page that is not JSON means the endpoint is not
          // answering as an X Layer node; never interpret the body.
          throw new TapeoutError('rpc-unavailable', 'RPC returned a non-JSON body.')
        }

        if (payload.error !== undefined && payload.error !== null) {
          throw new TapeoutError('rpc-unavailable', 'RPC returned an error for this call.')
        }
        if (typeof payload.result !== 'string') {
          throw new TapeoutError('invalid-response', 'RPC result was not a hex string.')
        }

        return payload.result
      } catch (error) {
        if (error instanceof TapeoutError) {
          if (error.code === 'timeout') throw error
          if (attempt < attempts && this.remaining() > 0) {
            await sleep(150 * attempt)
            continue
          }
          throw error
        }

        if (controller.signal.aborted || this.remaining() <= 0) {
          throw new TapeoutError('timeout', 'The X Layer check ran out of time.')
        }
        if (attempt < attempts) {
          await sleep(150 * attempt)
          continue
        }
        throw new TapeoutError('rpc-unavailable', 'The X Layer RPC could not be reached.')
      } finally {
        clearTimeout(timer)
      }
    }

    throw new TapeoutError('rpc-unavailable', 'The X Layer RPC could not be reached.')
  }

  async blockNumber(): Promise<number> {
    const result = (await this.request('eth_blockNumber', [])) as string
    if (!/^0x[0-9a-fA-F]{1,16}$/.test(result)) {
      throw new TapeoutError('invalid-response', 'eth_blockNumber was not a block number.')
    }
    return Number.parseInt(result.slice(2), 16)
  }

  async call(to: string, data: string, blockNumber: number): Promise<string> {
    const result = (await this.request('eth_call', [
      { to, data },
      `0x${blockNumber.toString(16)}`,
    ])) as string
    if (!/^0x([0-9a-fA-F]{2})*$/.test(result)) {
      throw new TapeoutError('invalid-response', 'eth_call returned malformed hex.')
    }
    return result.slice(2)
  }
}

function readWord(hex: string, index: number): string {
  return hex.slice(index * 64, index * 64 + 64)
}

function decodeUint(value: string): number {
  if (!/^[0-9a-fA-F]{64}$/.test(value)) {
    throw new TapeoutError('invalid-response', 'Expected a 32-byte word.')
  }
  const parsed = BigInt(`0x${value}`)
  if (parsed > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new TapeoutError('invalid-response', 'A uint256 was too large to represent.')
  }
  return Number(parsed)
}

/**
 * Strict `bytes` decode: the ABI head must be the canonical 0x20 offset, the
 * length must be present, and every padding byte must be zero. Returning the
 * raw bytes as hex keeps the caller from accidentally reading them as an
 * integer.
 */
function decodeBytesReturn(raw: string): string {
  const hex = raw.startsWith('0x') || raw.startsWith('0X') ? raw.slice(2) : raw

  if (hex.length < 128) {
    throw new TapeoutError('invalid-response', 'Return data was too short for `bytes`.')
  }

  const offset = decodeUint(readWord(hex, 0))
  if (offset !== 32) {
    throw new TapeoutError('invalid-response', 'Return data used a non-canonical bytes offset.')
  }

  const length = decodeUint(readWord(hex, 1))
  const paddedLength = Math.ceil(length / 32) * 32
  if (hex.length !== 128 + paddedLength * 2) {
    throw new TapeoutError('invalid-response', 'Return data length did not match its header.')
  }

  const data = hex.slice(128, 128 + length * 2)
  const padding = hex.slice(128 + length * 2)

  if (!/^0*$/.test(padding)) {
    throw new TapeoutError('invalid-response', 'Return data padding was not zero.')
  }

  return `0x${data}`
}

type CircuitInfo = { nIn: number; nOut: number; nState: number; gateCount: number }

function decodeCircuitInfo(hex: string): CircuitInfo {
  if (hex.length !== 256) {
    throw new TapeoutError('invalid-response', 'circuitInfo returned an unexpected shape.')
  }

  return {
    nIn: decodeUint(readWord(hex, 0)),
    nOut: decodeUint(readWord(hex, 1)),
    nState: decodeUint(readWord(hex, 2)),
    gateCount: decodeUint(readWord(hex, 3)),
  }
}

/** Exactly one byte, and it must be a boolean 0 or 1. */
export function decodeComparatorOutput(hex: string): 0 | 1 {
  const bytes = decodeBytesReturn(hex)
  if (bytes.length !== 4) {
    throw new TapeoutError('invalid-response', 'The circuit must return exactly one byte.')
  }

  switch (bytes) {
    case '0x00':
      return 0
    case '0x01':
      return 1
    default:
      throw new TapeoutError('invalid-response', 'The circuit returned neither 0x00 nor 0x01.')
  }
}

/**
 * Identity check at one pinned block. `nextId`, `circuitInfo` and `netlist` are
 * independent reads, so they go out together: sequentially they cost about
 * three times as much of a budget that is deliberately small.
 */
async function verifyIdentity(
  rpc: RpcClient,
  processor: string,
  circuitId: number,
  blockNumber: number,
): Promise<{ metadata: CircuitInfo; netlistHash: string }> {
  const [nextIdRaw, infoRaw, netlistRaw] = await Promise.all([
    rpc.call(processor, SELECTORS.nextId, blockNumber),
    rpc.call(processor, `${SELECTORS.circuitInfo}${paddedWord(circuitId)}`, blockNumber),
    rpc.call(processor, `${SELECTORS.netlist}${paddedWord(circuitId)}`, blockNumber),
  ])

  const nextId = decodeUint(nextIdRaw)
  if (!(circuitId >= 1 && circuitId < nextId)) {
    throw new TapeoutError(
      'metadata-mismatch',
      `Circuit ${circuitId} is not minted on this processor (nextId is ${nextId}).`,
    )
  }

  const metadata = decodeCircuitInfo(infoRaw)

  for (const [key, expected] of Object.entries(EXPECTED_CIRCUIT_INFO)) {
    if (metadata[key as keyof CircuitInfo] !== expected) {
      throw new TapeoutError(
        'metadata-mismatch',
        `Circuit ${circuitId} metadata does not match: ${key} is not ${expected}.`,
      )
    }
  }

  const netlistHash = keccak256Hex(decodeBytesReturn(netlistRaw))
  if (netlistHash !== EXPECTED_NETLIST_HASH) {
    throw new TapeoutError(
      'netlist-mismatch',
      `Circuit ${circuitId} netlist hashes to ${netlistHash}, not the expected circuit.`,
    )
  }

  return { metadata, netlistHash }
}

async function resolveIdentity(
  rpc: RpcClient,
  processor: string,
  circuitId: number,
  blockNumber: number,
  identityTtlMs: number,
  now: () => number,
): Promise<{ netlistHash: string; identityBlock: number }> {
  const cacheKey = `${X_LAYER_CHAIN_ID}:${processor.toLowerCase()}:${circuitId}`
  const cached = identityCache.get(cacheKey)

  // A cached identity is reused only inside its window, and it keeps reporting
  // the block it was actually confirmed at — never the evaluation block.
  if (cached && cached.expiresAt > now() && cached.identityBlock <= blockNumber) {
    return { netlistHash: cached.netlistHash, identityBlock: cached.identityBlock }
  }

  const verified = await verifyIdentity(rpc, processor, circuitId, blockNumber)

  if (identityTtlMs > 0) {
    identityCache.set(cacheKey, {
      ...verified,
      identityBlock: blockNumber,
      expiresAt: now() + identityTtlMs,
    })
  }

  return { netlistHash: verified.netlistHash, identityBlock: blockNumber }
}

function baseEvidence(
  overrides: Partial<TapeoutEvidence> & Pick<TapeoutEvidence, 'status'>,
): TapeoutEvidence {
  return {
    schema: 'climaguard.tapeout-check.v1',
    chainId: X_LAYER_CHAIN_ID,
    processor: ATROPYLE_PROCESSOR,
    circuitId: ATROPYLE_CIRCUIT_ID,
    netlistHash: null,
    identityBlock: null,
    policyId: POLICY_ID,
    policyVersion: POLICY_VERSION,
    windLevel: null,
    alertLevel: null,
    encodedInput: null,
    circuitOutput: null,
    localDecision: null,
    blockNumber: null,
    verification: 'not-confirmed',
    ...overrides,
  }
}

export type ComparatorRequest = {
  /** One-byte comparator input, `0x` plus two hex digits. */
  encodedInput: string
  /** The deterministic decision the circuit result is compared against. */
  localDecision: boolean
  windLevel?: number
  alertLevel?: number
}

/**
 * Evaluate the circuit and compare its answer with the local decision. Never
 * throws: every failure becomes an `unavailable` result carrying its reason,
 * and the whole check is bounded by `deadlineMs`.
 */
export async function evaluateComparator(
  request: ComparatorRequest,
  config: TapeoutClientConfig = {},
): Promise<TapeoutEvidence> {
  const now = config.now ?? Date.now
  // The budget starts before the first RPC operation.
  const deadline = now() + Math.max(1, config.deadlineMs ?? DEFAULT_DEADLINE_MS)

  const shared = {
    encodedInput: request.encodedInput,
    localDecision: request.localDecision,
    windLevel: request.windLevel ?? null,
    alertLevel: request.alertLevel ?? null,
  }

  if (!/^0x[0-9a-fA-F]{2}$/.test(request.encodedInput)) {
    return baseEvidence({ ...shared, status: 'unavailable', reason: 'internal-error' })
  }

  const rpc = new RpcClient(config, deadline)

  try {
    const blockNumber = await rpc.blockNumber()

    const identity = await resolveIdentity(
      rpc,
      ATROPYLE_PROCESSOR,
      ATROPYLE_CIRCUIT_ID,
      blockNumber,
      config.identityTtlMs ?? DEFAULT_IDENTITY_TTL_MS,
      now,
    )

    const returnData = await rpc.call(
      ATROPYLE_PROCESSOR,
      `${SELECTORS.eval}${paddedWord(ATROPYLE_CIRCUIT_ID)}${paddedWord(64)}${paddedWord(1)}${
        padByte(request.encodedInput)
      }`,
      blockNumber,
    )

    const circuitOutput = decodeComparatorOutput(returnData)
    const agrees = (circuitOutput === 1) === request.localDecision

    return baseEvidence({
      ...shared,
      status: agrees ? 'match' : 'disagreement',
      netlistHash: identity.netlistHash,
      identityBlock: identity.identityBlock,
      circuitOutput,
      blockNumber,
      verification: 'metadata-and-netlist-confirmed',
    })
  } catch (error) {
    if (error instanceof TapeoutError) {
      return baseEvidence({ ...shared, status: 'unavailable', reason: error.code })
    }
    return baseEvidence({ ...shared, status: 'unavailable', reason: 'internal-error' })
  }
}

/** Right-pad a one-byte hex value into a full ABI word. */
function padByte(hex: string): string {
  return hex.slice(2).padEnd(64, '0')
}
