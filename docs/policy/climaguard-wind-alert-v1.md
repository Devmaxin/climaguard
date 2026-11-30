# ClimaGuard wind-alert policy v1

Status: **frozen for Phase 1 local development**. Not deployed, not active.

## Identity

- Policy ID: `climaguard.wind_alert.v1`
- Version: `1`
- Frozen threshold: `39 km/h` (Beaufort 6)
- Scope: one city assessment, one deterministic wind decision
- Decision: `eligible AND (maxWindKmh >= 39)`

Version 1 is permanently bound to 39 km/h. A changed source threshold is a
**new policy version and a new circuit**, never a silent update under the same
ID. The code throws `policy-version-mismatch` if the current risk threshold is
not 39, and the circuit generator refuses any other threshold.

## Threshold source

The threshold is not a new constant. It is read from the existing
deterministic risk policy:

- `DEFAULT_THRESHOLDS.wind.notableFromBeaufort = 6`
- the first Beaufort 6 tier has `minKmh = 39`
- `assessStorm()` already emits a classified storm verdict at that boundary

The policy layer looks the threshold up by Beaufort number from
`supabase/functions/_shared/risk/thresholds.ts`. If that policy changes, this
policy needs a new circuit and a new policy version; it must never silently
follow a changed threshold.

## Eligibility

`eligible` is true **only** when `assessment.status === 'ready'` **and** the
assessment contains a usable `verdicts.storm`:

- `classified` or `below-threshold` is usable.
- `unclassified` is not usable.
- An omitted storm verdict is not usable. This happens when the user’s
  selected hazard interests exclude storm; no receipt is produced.
- `incomplete`, `stale`, and `no-data` produce no receipt. There is no
  validated evidence to evaluate.
- A `ready` assessment with a null or non-finite `maxWindSpeedKmh` is an
  invalid input and raises an error rather than producing a decision.

The receipt is therefore aligned with the storm verdict the user actually
received. A heat-only preference cannot create a wind receipt.

## Numeric representation

The circuit receives a 16-bit unsigned integer wind value, in km/h:

```
windInputKmh = floor(maxWindSpeedKmh)
```

Why flooring is exact here:

- `maxWindSpeedKmh` is non-negative.
- Every policy boundary is an integer km/h (`39`, `50`, `62`, `75`, `89`,
  `103`, `118`).
- For non-negative `x` and integer `k`, `floor(x) >= k` iff `x >= k`.

So floor preserves the engine's classification at every existing boundary,
including `38.999 -> 38` (no alert) and `39.000 -> 39` (alert). Rounding is
forbidden because it would turn `38.6` into `39` and cross the threshold.

A 16-bit integer is used instead of 8 bits so that values above 255 km/h are
representable. The policy layer rejects negative, non-finite, or
greater-than-65535 values explicitly. It never clamps or wraps silently.

A wider fixed-point representation was evaluated. Tenths-of-a-km/h would need
a larger comparator and adds no classification accuracy for the current
integer thresholds. A 16-bit integer is the smallest representation that keeps
exact threshold semantics and avoids a practical 8-bit range failure.

## Circuit input layout

`nIn = 17`, `nOut = 1`, `nState = 0` (combinational; `eval` works).

Input bits, LSB-first in the TAP-02 packed byte string:

| Bit | Meaning |
| --- | --- |
| 0..15 | `windInputKmh`, least-significant bit first |
| 16 | `eligible` (1 = ready, 0 = not eligible) |

Output bit 0 is the policy decision:

- `1`: alert
- `0`: no alert

The circuit computes `eligible AND (windInputKmh >= 39)` using only NAND
records. It has no latch, so it is evaluated through the read-only `eval`
function, not `step`.

The Phase 1 generator emits **71 NAND records** and a **497-byte** netlist
for this policy. The local simulator exhaustively checks all 131,072 supported
inputs against the reference predicate.

## Evidence summary

The public evidence summary is a derived, non-personal object. It contains:

- schema and policy identity/version
- public launch `cityKey`
- forecast reference time, fetch time, source, licence
- assessment status and window length
- `maxWindSpeedKmh` as a fixed six-decimal string
- `windInputKmh`, `eligible`, threshold
- wind coverage counts
- engine version

It never contains user IDs, email addresses, account IDs, private coordinates,
raw forecast rows, AI prompts, or AI output.

Canonicalization is deterministic: object keys sorted lexicographically, no
insignificant whitespace, strings quoted with JSON rules. The hash is
`SHA-256` over the UTF-8 canonical JSON, returned as a `0x`-prefixed 32-byte
hex string. SHA-256 is used off-chain and the same bytes32 is stored on-chain;
the receipt contract does not need to parse JSON.

The raw forecast rows stay in Supabase. The summary can be published or served
to an authenticated verifier; recomputing its SHA-256 must reproduce the
on-chain `evidenceHash`.

**Evidence trust boundary:** the receipt contract stores the evidence hash but
does not verify that it corresponds to the summary or the raw rows. A receipt
proves that the pinned processor/circuit returned the stored decision for the
stored inputs. It does not prove that the evidence summary is true, that
ingestion was honest, or that the relayer selected the right evidence. That is
an explicit off-chain trust boundary.

## Evaluator trust boundary

The receipt pins the processor registration, `circuitInfo` pin counts
`(nIn=17, nOut=1, nState=0)`, the circuit ID, and the netlist bytes. It does
**not** pin the beacon implementation behind a processor proxy:

- the live processor does not expose `implementation()`;
- the ERC-1967 beacon slot points to the official beacon, but a Solidity
  contract cannot read arbitrary storage from another contract;
- a proxy runtime code hash is not an implementation hash.

The evaluator implementation is therefore a trusted TapeOut beacon upgrade
boundary. The receipt guarantees “this processor returned this byte for these
inputs at this block,” not “this immutable evaluator semantics produced it.”
Mainnet review must include the factory/beacon admin and upgrade process.

## Relayer protocol

When enabled, the Edge Function sends a signed request with:

- `policyId` / `policyVersion`
- processor and circuit ID
- 3-byte policy input
- evidence hash
- ISO timestamp and random nonce
- idempotency key
- HMAC-SHA256 signature

The HMAC secret is server-side only. The relayer must validate the schema,
policy identity, processor/circuit identity, timestamp window, nonce replay,
signature, body size, idempotency, and durable rate limits. The Edge Function
adds a best-effort per-isolate rate limit and a bounded timeout, but Edge
isolates are not shared. The repository does not contain a deployed relayer.

## Phase 1 boundaries

Phase 1 is local only:

- no wallet generation, private keys, mainnet transactions, OKB spending,
  deployments, or production recorder activation
- no change to existing risk classification behavior or Daily Brief output
- backend receipt client is disabled by default with
  `CLIMAGUARD_RECEIPTS_ENABLED=false`
- no frontend claim that chain verification is live

## Phase 2, not approved yet

Phase 2 would create a processor/transistors on X Layer, tape out this circuit,
deploy `ClimaGuardReceipt`, fund a relayer, and enable the flag. It requires
separate approval, a funded mainnet wallet, and an explicit deployment
transaction review.
