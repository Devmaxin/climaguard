# `record-receipt` — the ClimaGuard receipt relayer

The only component that ever holds the recorder key. It is not deployed.

```
Daily Brief (Edge)                Relayer (this function)                  X Layer
─────────────────                 ───────────────────────                  ───────
derive policy input
sign with HMAC secret  ────────▶  verify signature, policy, circuit
                                  rate-limit (durable)
                                  claim nonce + idempotency (durable)
                                  sign record(inputs, evidence)  ────────▶  ClimaGuardReceipt
                                  verify receipt + event  ◀───────────────  ReceiptRecorded
```

## Files

| File | Purpose |
| --- | --- |
| `index.ts` | Edge entry point: Postgres + viem wiring, config, CORS. |
| `relayer-core.ts` | Pure request handling and the full outcome table. Unit tested. |
| `relayer-core.test.ts` | Replay, duplicate, bad signature, stale time, wrong policy/circuit, ineligible input, oversized body, limiter failure, submit failure, reverted and unverifiable transactions. |

## Required secrets (server-side only)

| Secret | Meaning |
| --- | --- |
| `CLIMAGUARD_RECEIPTS_RECORDER_PRIVATE_KEY` | The EOA the receipt contract was constructed with. Never leaves this function. |
| `CLIMAGUARD_RECEIPTS_HMAC_SECRET` | Shared with `daily-brief`. Same value in both. |
| `CLIMAGUARD_RECEIPTS_PROCESSOR` | The TapeOut processor address holding the ClimaGuard circuit. |
| `CLIMAGUARD_RECEIPTS_CIRCUIT_ID` | The circuit id returned by `tapeout(...)`. |
| `CLIMAGUARD_RECEIPTS_CONTRACT` | The deployed `ClimaGuardReceipt` address. |
| `CLIMAGUARD_RECEIPTS_RPC_URL` | X Layer RPC (defaults to `https://rpc.xlayer.tech`). |

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by the Edge runtime.

## Durable state

`supabase/migrations/0003_phase1_receipts.sql` creates:

* `receipt_requests` — one row per idempotency key, unique nonce. The relayer
  only ever signs after `claim_receipt_request` returns `claimed`.
* `receipt_rate_windows` — fixed-window counter, incremented atomically.
* `claim_receipt_request(...)`, `consume_receipt_rate_limit(...)` — `service_role`
  only; RLS is enabled with no policies so `anon`/`authenticated` see nothing.

## Security properties

* The browser never receives a key or the HMAC secret; it does not talk to this
  function at all. Only `daily-brief` does, server to server.
* Nonce replay and idempotency are **database constraints**, not isolate memory.
  A duplicate idempotency key replays the recorded hash; a reused nonce is
  rejected.
* A claimed request with no recorded hash is treated as in flight and is never
  signed twice. The trade-off is deliberate: after a crash between signing and
  the hash write, the request fails closed and needs manual reconciliation.
* `confirmed` requires: status `0x1`, the configured destination, the
  `ReceiptRecorded` topic, and an event whose inputs, evidence hash, processor
  and circuit id match the signed request.
* The relayer never accepts a caller-supplied decision. The contract evaluates
  the circuit.

## Operator reconciliation (stuck `submitting` / `unknown`)

A request that was claimed but whose outcome is not recorded blocks every retry
of that key with `409 in_progress`. That is deliberate: signing again could
double-submit. Reconciling means **reading the chain first**, never clearing a
row to "try again".

1. Read the row (`select * from receipt_requests where idempotency_key = …`) and
   note `nonce`, `inputs`, `evidence_hash`, `created_at` and `tx_hash`.
2. Look for the transaction the relayer would have sent: from the recorder
   address to `CLIMAGUARD_RECEIPTS_CONTRACT`, around `created_at`, with calldata
   beginning `record(bytes,bytes32)` and these `inputs`/`evidence_hash`. The
   recorder's nonce on X Layer is the fastest index — the relayer sends strictly
   one transaction per claimed request.
3. If that transaction exists: run the same checks the relayer runs
   (`verifyReceiptTransaction` with the request's inputs, evidence hash,
   processor, circuit id and `POLICY_ID_TOPIC`). Only a successful receipt that
   targeted the contract and emitted a matching `ReceiptRecorded` may be written
   as `confirmed`; a reverted one as `failed`; a still-unmined one leaves
   `unknown`.
4. If no such transaction exists on chain **and** the recorder's nonce for that
   period is unchanged, the submission never left the relayer. The row may then
   be marked `failed`. A fresh receipt still requires a new request from the
   Daily Brief (new nonce), because the old nonce is spent by design.
5. Never delete the row to "unblock" a retry: the nonce would be reusable and
   the audit trail lost.

Duplicates are further blocked on chain: `ClimaGuardReceipt.record` rejects a
second receipt for the same `keccak256(abi.encode(policyId, inputs, evidenceHash))`,
so the worst case of a mistaken retry is wasted gas and a `DuplicateReceipt`
revert — not a second receipt.

## HMAC compromise — what it does and does not prove

The daily-brief function holds the same HMAC secret as this relayer. If it
leaks, an attacker can make this relayer sign **any** well-formed request: any
3-byte eligible input and any 32-byte evidence hash. The contract will still
enforce registration, circuit metadata, the frozen netlist hash, the input
shape and duplicate protection — but nothing on chain ties `evidenceHash` to
real weather data.

So a receipt proves: *this relayer asserted this policy input and this evidence
commitment at this time, and the circuit on chain evaluated that input*. It does
not prove: *the evidence hash was computed from authentic forecast data by an
honest engine*. That link lives entirely in `daily-brief` and in the ECMWF
source it reads. Rotate the secret if it is ever exposed; rotation invalidates
in-flight requests, which then fail the signature check harmlessly.

## Deployment prerequisites (all require founder approval)

1. Apply migration `0003_phase1_receipts.sql` to the hosted project
   (`npx supabase db push`).
2. Tape out the ClimaGuard circuit on X Layer (see `contracts/README.md`).
3. Deploy `ClimaGuardReceipt` with `recorder` = the relayer EOA.
4. Set the six secrets above on the `record-receipt` function, and the same HMAC
   secret on `daily-brief`.
5. Deploy the function (`npx supabase functions deploy record-receipt`).
6. Fund the recorder EOA with a small amount of OKB for gas.
7. Only then set `CLIMAGUARD_RECEIPTS_ENABLED=true` on `daily-brief`.
