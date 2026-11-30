/**
 * Zero-cost TapeOut integration: a read-only cross-check of the wind decision
 * against an existing deployed circuit on X Layer.
 */

export { keccak256, keccak256Hex } from './keccak.ts'
export {
  DEFAULT_TIMEOUT_MS,
  DEFAULT_RETRIES,
  DEFAULT_TAPEOUT_RPC_URL,
  ATROPYLE_CIRCUIT_ID,
  ATROPYLE_PROCESSOR,
  EXPECTED_CIRCUIT_INFO,
  EXPECTED_NETLIST_HASH,
  SELECTORS,
  X_LAYER_CHAIN_ID,
  TapeoutError,
  decodeComparatorOutput,
  evaluateComparator,
  resetTapeoutMetadataCache,
  type ComparatorRequest,
  type TapeoutClientConfig,
  type TapeoutErrorCode,
  type TapeoutEvidence,
  type TapeoutStatus,
  type TapeoutTransport,
  type TapeoutUnavailableReason,
  type TapeoutVerification,
} from './comparator.ts'
export {
  LEVEL_NIBBLE_BITS,
  MAX_LEVEL,
  POLICY_ALERT_THRESHOLD_KMH,
  WindLevelError,
  decodeLevelComparatorInput,
  encodeLevelComparatorInput,
  levelDecision,
  policyAlertLevel,
  policyWindLevel,
  type WindLevelErrorCode,
} from './wind-level.ts'
export {
  disabledEvidence,
  evaluateWindCheck,
  isTapeoutEnabled,
  unavailableEvidence,
  type TapeoutCheckOptions,
} from './check.ts'
