/**
 * Receipt relayer — Supabase Edge Function entry point.
 *
 * SECURITY MODEL
 *   * The recorder private key exists only in this function's secrets. It is
 *     never sent to a browser, logged, or returned in a response.
 *   * The HMAC secret is shared with the Daily Brief function and stays
 *     server-side in both.
 *   * Nonce and idempotency are enforced by UNIQUE constraints in Postgres
 *     (`claim_receipt_request`), not by isolate memory.
 *   * The contract — not this service — evaluates the circuit. This service
 *     only forwards the already-derived policy input and evidence commitment.
 *   * A transaction is reported `confirmed` only when the receipt succeeded,
 *     targeted the configured contract, and emitted `ReceiptRecorded` with the
 *     same inputs and evidence hash.
 */

import { createClient } from 'jsr:@supabase/supabase-js@2'
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeFunctionData,
  http,
  isAddress,
} from 'npm:viem@2'
import { privateKeyToAccount } from 'npm:viem@2/accounts'

import { POLICY_ID_TOPIC, verifyReceiptTransaction } from '../_shared/policy/receipt-protocol.ts'
import {
  handleReceiptRequest,
  type ClaimOutcome,
  type RelayerConfig,
} from './relayer-core.ts'

const X_LAYER = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.xlayer.tech'] } },
})

const RECORD_ABI = [
  {
    type: 'function',
    name: 'record',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'inputs', type: 'bytes' },
      { name: 'evidenceHash', type: 'bytes32' },
    ],
    outputs: [{ name: 'receiptId', type: 'uint256' }],
  },
] as const

/** The frozen ClimaGuard circuit shape: 17 wind bits in, one decision out. */
const REQUIRED_N_IN = 17
const REQUIRED_N_OUT = 1
const REQUIRED_N_STATE = 0

const FACTORY_ABI = [
  { type: 'function', name: 'isCPU', stateMutability: 'view', inputs: [{ name: 'processor', type: 'address' }], outputs: [{ type: 'bool' }] },
] as const

const CIRCUIT_INFO_ABI = [
  {
    type: 'function',
    name: 'circuitInfo',
    stateMutability: 'view',
    inputs: [{ name: 'id', type: 'uint256' }],
    outputs: [
      { name: 'nIn', type: 'uint32' },
      { name: 'nOut', type: 'uint32' },
      { name: 'nState', type: 'uint32' },
      { name: 'gateCount', type: 'uint32' },
    ],
  },
] as const

const ALLOWED_ORIGINS = new Set<string>()

function corsHeaders(origin: string | null): HeadersInit {
  const allowed = origin && ALLOWED_ORIGINS.has(origin) ? origin : 'null'
  return {
    'access-control-allow-origin': allowed,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '600',
    vary: 'origin',
  }
}

function json(body: unknown, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

function readConfig(): RelayerConfig | null {
  const hmacSecret = Deno.env.get('CLIMAGUARD_RECEIPTS_HMAC_SECRET')
  const expectedProcessor = Deno.env.get('CLIMAGUARD_RECEIPTS_PROCESSOR')
  const circuitId = Number(Deno.env.get('CLIMAGUARD_RECEIPTS_CIRCUIT_ID'))
  const receiptContract = Deno.env.get('CLIMAGUARD_RECEIPTS_CONTRACT')

  if (!hmacSecret || hmacSecret.length < 16) return null
  if (!expectedProcessor || !isAddress(expectedProcessor)) return null
  if (!Number.isInteger(circuitId) || circuitId <= 0) return null
  if (!receiptContract || !isAddress(receiptContract)) return null

  return {
    hmacSecret,
    expectedProcessor,
    expectedCircuitId: circuitId,
    receiptContract,
    maxRequestsPerWindow: 30,
  }
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get('origin')

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) })
  }

  const config = readConfig()
  const rpcUrl = Deno.env.get('CLIMAGUARD_RECEIPTS_RPC_URL') ?? 'https://rpc.xlayer.tech'
  const privateKey = Deno.env.get('CLIMAGUARD_RECEIPTS_RECORDER_PRIVATE_KEY')
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!config || !privateKey || !/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
    console.error(JSON.stringify({ event: 'relayer_not_configured' }))
    return json({ error: 'not_configured' }, 503, origin)
  }
  if (!supabaseUrl || !serviceRoleKey) {
    console.error(JSON.stringify({ event: 'relayer_missing_database' }))
    return json({ error: 'not_configured' }, 503, origin)
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  let account: ReturnType<typeof privateKeyToAccount>
  try {
    account = privateKeyToAccount(privateKey as `0x${string}`)
  } catch {
    console.error(JSON.stringify({ event: 'relayer_invalid_key' }))
    return json({ error: 'not_configured' }, 503, origin)
  }

  const wallet = createWalletClient({
    account,
    chain: X_LAYER,
    transport: http(rpcUrl),
  })
  const reader = createPublicClient({ chain: X_LAYER, transport: http(rpcUrl) })

  // Read-only chain check, cached for the life of the isolate once it passes.
  // A failure is *not* cached, so a transient RPC outage does not pin this
  // isolate to "unavailable" for its whole lifetime.
  const factory = (Deno.env.get('CLIMAGUARD_RECEIPTS_FACTORY') ??
    '0x1f09DAeFA827f02CBb40967cc91b259763760761') as `0x${string}`
  let processorVerified = false

  async function preflight(): Promise<{ ok: true } | { ok: false; code: string }> {
    if (processorVerified) return { ok: true }

    try {
      const registered = await reader.readContract({
        address: factory,
        abi: FACTORY_ABI,
        functionName: 'isCPU',
        args: [config!.expectedProcessor as `0x${string}`],
      })
      if (!registered) return { ok: false, code: 'unregistered' }

      const [nIn, nOut, nState, gateCount] = await reader.readContract({
        address: config!.expectedProcessor as `0x${string}`,
        abi: CIRCUIT_INFO_ABI,
        functionName: 'circuitInfo',
        args: [BigInt(config!.expectedCircuitId)],
      })

      if (nIn !== REQUIRED_N_IN || nOut !== REQUIRED_N_OUT || nState !== REQUIRED_N_STATE || gateCount === 0) {
        return { ok: false, code: 'metadata_mismatch' }
      }
    } catch {
      return { ok: false, code: 'unavailable' }
    }

    processorVerified = true
    return { ok: true }
  }

  const response = await handleReceiptRequest(request, config, {
    preflight,
    consumeRateLimit: async (bucket, limit) => {
      const { data, error } = await supabase.rpc('consume_receipt_rate_limit', {
        p_bucket: bucket,
        p_limit: limit,
        p_window_seconds: 60,
      })
      if (error) throw new Error('rate_limit_failed')
      const row = Array.isArray(data) ? data[0] : data
      return row?.allowed === true
    },
    claim: async ({ idempotencyKey, nonce, inputs, evidenceHash }) => {
      const { data, error } = await supabase.rpc('claim_receipt_request', {
        p_idempotency_key: idempotencyKey,
        p_nonce: nonce,
        p_policy_id: 'climaguard.wind_alert.v1',
        p_policy_version: 1,
        p_processor: config.expectedProcessor,
        p_circuit_id: config.expectedCircuitId,
        p_inputs: inputs,
        p_evidence_hash: evidenceHash,
      })
      if (error) throw new Error('claim_failed')
      const row = (Array.isArray(data) ? data[0] : data) as
        | { outcome: string; request_status: string; request_tx_hash: string | null }
        | undefined
      if (!row) throw new Error('claim_empty')

      switch (row.outcome) {
        case 'claimed':
          return { outcome: 'claimed' }
        case 'duplicate':
          return {
            outcome: 'duplicate',
            status: row.request_status,
            txHash: row.request_tx_hash,
          } satisfies ClaimOutcome
        case 'idempotency_conflict':
          return { outcome: 'idempotency_conflict' }
        case 'replay':
          return { outcome: 'replay' }
        default:
          throw new Error('claim_unknown_outcome')
      }
    },
    submit: async (inputs, evidenceHash) => {
      const data = encodeFunctionData({
        abi: RECORD_ABI,
        functionName: 'record',
        args: [inputs as `0x${string}`, evidenceHash as `0x${string}`],
      })
      return wallet.sendTransaction({
        account,
        chain: X_LAYER,
        to: config.receiptContract as `0x${string}`,
        data,
      })
    },
    recordOutcome: async ({ idempotencyKey, status, txHash, error }) => {
      const { error: writeError } = await supabase
        .from('receipt_requests')
        .update({
          status,
          tx_hash: txHash,
          last_error: error ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('idempotency_key', idempotencyKey)
      if (writeError) throw new Error('outcome_write_failed')
    },
    verifyTransaction: async (txHash, expected) => {
      const verification = await verifyReceiptTransaction(txHash, {
        rpcUrl,
        receiptContract: config.receiptContract,
        expected: {
          ...expected,
          processor: config.expectedProcessor,
          circuitId: config.expectedCircuitId,
          policyId: POLICY_ID_TOPIC,
        },
        timeoutMs: 5000,
      })
      return { state: verification.state, code: verification.code }
    },
  })

  console.log(
    JSON.stringify({
      event: 'receipt_relayer',
      status: response.body.error ?? response.body.transactionState ?? 'ok',
    }),
  )

  return json(response.body, response.status, origin)
})
