# ClimaGuardReceipt

Phase 1 local contract and tests. Nothing here is deployed.

## Test

```bash
cd contracts
forge test
```

The tests use a mock TapeOut processor and factory. They do not touch X Layer.

## Configuration the contract pins

- Processor factory: `0x1f09DAeFA827f02CBb40967cc91b259763760761`
- Processor: the processor created for ClimaGuard, or a verified existing one
- Circuit ID: returned by `nextId()` before tape-out and by `circuitInfo(id)` after
- Circuit metadata: exactly `(nIn = 17, nOut = 1, nState = 0)`, checked at
  construction and before every receipt
- Policy ID: `keccak256(bytes("climaguard.wind_alert.v1"))`
- Policy version: `1`
- Netlist hash: `keccak256(netlistBytes)`
- Recorder: relayer address; it can call `record`, the owner can rotate it
- Input: exactly 3 bytes, high bits clear, eligibility bit 16 set
- Evidence: nonzero bytes32 commitment

## Evaluator trust boundary

The contract pins registration, pin metadata, circuit ID, and netlist bytes.
It **cannot** pin the beacon implementation behind a processor proxy. The live
processor does not expose `implementation()`; the ERC-1967 beacon slot points
to the official beacon, but a Solidity contract cannot read arbitrary storage
from another contract. A proxy runtime code hash is not an implementation hash.

A receipt therefore proves that the configured processor returned the stored
decision for the stored inputs at that block. It does not prove immutable
evaluator semantics. The TapeOut factory/beacon upgrade authority is a trusted
boundary and must be reviewed before mainnet use.

## Phase 2 deployment checklist — not approved, not executed

1. Create a processor through the official X Layer factory and mint the NAND
   transistors needed by the 71-gate circuit.
2. Tape out the generated netlist with `nIn = 17`, `nOut = 1` (combinational,
   `nState = 0`). Record the returned circuit ID.
3. Read back `circuitInfo(id)` and `netlist(id)`; compute
   `keccak256(netlist(id))`.
4. Deploy `ClimaGuardReceipt(factory, processor, circuitId, policyId, 1,
   netlistHash, recorder)` on X Layer mainnet.
5. Fund the relayer with OKB and configure the edge function:
   `CLIMAGUARD_RECEIPTS_RELAYER_URL`, `CLIMAGUARD_RECEIPTS_HMAC_SECRET`,
   `CLIMAGUARD_RECEIPTS_PROCESSOR`, `CLIMAGUARD_RECEIPTS_CIRCUIT_ID`,
   `CLIMAGUARD_RECEIPTS_CONTRACT`, and `CLIMAGUARD_RECEIPTS_RPC_URL`. Set
   `CLIMAGUARD_RECEIPTS_ENABLED=true` only after deployment and a confirmed
   end-to-end receipt test.
6. Verify the factory registration, `circuitInfo`, netlist hash, policy ID and
   recorder on OKLink before enabling the flag.

`record` calls `processor.eval` itself. It never accepts a caller-supplied
decision. It re-checks registration, pin metadata, netlist bytes, input
encoding and a nonzero evidence hash on every record.

The relayer must validate the HMAC-signed request schema, policy identity,
processor/circuit identity, timestamp window, nonce replay, signature, body
size, idempotency and durable rate limits. The Edge Function's limiter is
best-effort per isolate; the durable limiter belongs in the relayer.
