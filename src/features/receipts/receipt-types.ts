/**
 * Receipt viewer types and fixture data.
 *
 * Every fixture below is invented for layout work. None of it describes a real
 * transaction, and no ClimaGuard circuit or receipt contract has been deployed
 * yet. The viewer must always label fixture data as such.
 */

export type ReceiptRecord = {
  receiptId: bigint
  policyId: string
  policyVersion: number
  processor: string
  circuitId: bigint
  decision: boolean
  inputs: string
  evidenceHash: string
  netlistHash: string
  blockNumber: bigint
  recordedAt: bigint
}

export type ReceiptTransaction = {
  txHash: string
  blockNumber: number | null
  /**
   * `confirmed` is reserved for a transaction whose receipt succeeded, targeted
   * the receipt contract, and emitted a matching `ReceiptRecorded`. A plain
   * storage read is `unverified`: it proves a receipt exists, not that a
   * transaction was checked.
   */
  status: 'confirmed' | 'pending' | 'failed' | 'unknown' | 'unverified'
}

export type ReceiptView = {
  record: ReceiptRecord
  transaction: ReceiptTransaction
}

export type ReceiptFixture = {
  id: string
  label: string
  description: string
  view: ReceiptView
}

export const FIXTURE_NOTICE =
  'Fixture data. These values are shape-only examples: no ClimaGuard circuit, receipt contract or transaction exists on X Layer.'

/** A receipt as the viewer would render it after a live read. */
export type ReceiptDisplay = {
  processor: string
  circuitId: string
  policyId: string
  policyVersion: number
  txHash: string
  blockNumber: string
  inputs: string
  decision: string
  evidenceHash: string
  verification: 'confirmed' | 'pending' | 'failed' | 'unknown' | 'unverified' | 'fixture'
}

const FIXTURE_POLICY_ID = '0x175c4e23520adb2e8c78b03e6720caf0ba604d43031f94fbe467f8bd27d8e3dc'
const FIXTURE_NETLIST_HASH = `0x${'4c46'.padEnd(64, '0')}`

function fixture(
  id: string,
  label: string,
  description: string,
  overrides: {
    decision: boolean
    inputs: string
    evidenceHash: string
    recordedAt: bigint
  },
): ReceiptFixture {
  return {
    id,
    label,
    description,
    view: {
      record: {
        receiptId: 1n,
        policyId: FIXTURE_POLICY_ID,
        policyVersion: 1,
        processor: `0x${'00'.repeat(20)}`,
        circuitId: 1n,
        decision: overrides.decision,
        inputs: overrides.inputs,
        evidenceHash: overrides.evidenceHash,
        netlistHash: FIXTURE_NETLIST_HASH,
        blockNumber: 0n,
        recordedAt: overrides.recordedAt,
      },
      transaction: { txHash: `0x${'00'.repeat(32)}`, blockNumber: null, status: 'pending' },
    },
  }
}

export const FIXTURE_RECEIPTS: ReceiptFixture[] = [
  fixture(
    'eligible-wind-alert',
    'Eligible · wind alert',
    'A complete storm assessment above the 39 km/h threshold. The circuit returns 1.',
    {
      decision: true,
      inputs: '0x270001',
      evidenceHash: `0x${'ab'.repeat(32)}`,
      recordedAt: 1_765_000_000n,
    },
  ),
  fixture(
    'eligible-no-alert',
    'Eligible · no alert',
    'A complete storm assessment below the threshold. The circuit returns 0.',
    {
      decision: false,
      inputs: '0x000001',
      evidenceHash: `0x${'cd'.repeat(32)}`,
      recordedAt: 1_765_000_000n,
    },
  ),
]

/** Format a bigint timestamp for display without locale surprises in tests. */
export function formatTimestamp(seconds: bigint): string {
  if (seconds <= 0n) return '—'
  return new Date(Number(seconds) * 1000).toISOString().replace('.000Z', 'Z')
}

export function shortHex(value: string, head = 10, tail = 8): string {
  if (value.length <= head + tail + 1) return value
  return `${value.slice(0, head)}…${value.slice(-tail)}`
}

export const X_LAYER_EXPLORER_TX = 'https://web3.okx.com/explorer/xlayer/tx/'

/**
 * Build an explorer link only for a real 32-byte transaction hash. Fixture rows,
 * storage reads and placeholder values must never produce a bare `/tx/` URL.
 */
export function explorerTransactionUrl(
  txHash: string,
  verification: ReceiptDisplay['verification'],
): string | null {
  if (verification === 'fixture') return null
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) return null
  if (/^0+$/.test(txHash.slice(2))) return null

  return `${X_LAYER_EXPLORER_TX}${txHash.toLowerCase()}`
}

/**
 * Wrap a record that was read straight from contract storage.
 *
 * It carries no transaction and cannot be `confirmed`: only
 * `verifyReceiptTransaction` — receipt status, destination, event topic and
 * matching event fields — may set that status.
 */
export function storageReadView(record: ReceiptRecord): ReceiptView {
  return {
    record,
    transaction: {
      txHash: '—',
      blockNumber: Number(record.blockNumber),
      status: 'unverified',
    },
  }
}

/** Map a decoded record + transaction state into the viewer's display model. */
export function toDisplay(view: ReceiptView, source: 'fixture' | 'live'): ReceiptDisplay {
  const { record, transaction } = view

  return {
    processor: record.processor,
    circuitId: record.circuitId.toString(),
    policyId: record.policyId,
    policyVersion: record.policyVersion,
    txHash: transaction.txHash,
    blockNumber: transaction.blockNumber === null ? '—' : transaction.blockNumber.toString(),
    inputs: record.inputs,
    decision: record.decision ? '1 — alert' : '0 — no alert',
    evidenceHash: record.evidenceHash,
    verification: source === 'fixture' ? 'fixture' : transaction.status,
  }
}
