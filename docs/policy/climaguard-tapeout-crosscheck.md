# ClimaGuard — read-only TapeOut cross-check (Phase 1.3)

Status: **read-only client implemented; runtime feature flag disabled.** The
read-only TapeOut client/integration is implemented in the repository. No custom
ClimaGuard contract or processor has been deployed. The existing third-party
Atropyle processor and circuit 2 are already deployed on X Layer and can be
called independently. No transaction, no mint, no migration, no spend.
Everything below was verified against X Layer mainnet with `eth_call` only.

## Why this circuit

ClimaGuard's wind verdict is a threshold test: floor the maximum wind speed and
compare it with 39 km/h. Atropyle's TapeOut processor already has a deployed
circuit that performs an unsigned four-bit comparison, so the *decision-bearing
step* can run on X Layer through infrastructure somebody else paid to deploy.
That is the whole point: the integration exercises the real predicate, not a
decorative hash or an unrelated circuit.

| Fact | Value |
| --- | --- |
| Chain | X Layer mainnet, chain ID `196` |
| RPC | `https://rpc.xlayer.tech` (overridable) |
| Processor | `0x523db7bacD35a6EFc384367D66AEC1CBA07a4A05` ("Atropyle", index 440) |
| Circuit ID | `2` |
| Metadata | `nIn = 8`, `nOut = 1`, `nState = 0`, `gateCount = 25` |
| Netlist | 175 bytes, Keccak-256 `0x19adccef7c7b0e6661f36ff9dde8a54d662ce21d5b86207b8e8e2a9005f23a32` |
| Behaviour | `(input & 0x0f) >= (input >> 4)` over one input byte |

The behaviour was established by reading the netlist, simulating it as NAND
gates, and comparing that simulation with live `eval` for **all 256 input
bytes**: no mismatches.

## How the input is encoded

```
input byte = (alertLevel << 4) | windLevel
alertLevel = 6            (the frozen notable Beaufort tier)
windLevel  = policy tier reached by floor(maxWindKmh)   (0–12)
```

So `0x65` is "level 5 against alert level 6" (no alert), `0x66` is exactly at
the boundary (alert), and `0x6c` is a hurricane-force level (alert).

The mapping is derived from `DEFAULT_THRESHOLDS`, never from a hand-written
Beaufort table, because the standard scale disagrees with ClimaGuard at the
boundary: Beaufort 6 starts at 10.8 m/s = 38.88 km/h, while ClimaGuard floors to
an integer and alerts at 39. The module therefore floors first and looks the
level up in the policy's own tiers, which makes these hold:

- 38.99 km/h → 38 → below the 39 km/h tier → level 5 → no alert
- 39.00 km/h → 39 → the 39 km/h tier → level 6 → alert
- 49.00 → 6, 50.00 → 7, 61.00 → 7, 62.00 → 8, …, 118.00 → 12

`levelDecision()` is then checked against `referenceDecision()` *before* any
call: if the encoding and the policy predicate disagree, no request is made and
the result is `unavailable / mapping-mismatch`.

## What runs on TapeOut, and what does not

On TapeOut: the four-bit comparison `windLevel >= alertLevel`, evaluated by the
deployed circuit.

Off-chain: everything else. Reading the forecast, computing the window maximum,
flooring, the Beaufort-tier lookup, and the choice of the alert level are all
ClimaGuard's. **The circuit never sees km/h and cannot check the conversion.**
It confirms the boundary of the decision the app made, not the authenticity of
the ECMWF data behind it.

## Why read-only `eth_call`

ClimaGuard has no mainnet budget: `deployFee`, `mint` and `TAPEOUT_FEE` are all
paid in BEM/OKB, and minting a circuit of our own is not possible at zero cost.
`eval` is reachable as a `view` call, so the whole integration is one pinned
`eth_call` per brief. Nothing is signed, nothing is mined, nothing is recorded.

The client therefore holds no wallet, no key and no write path. It also fails
closed: processor metadata is compared with the expected tuple, the netlist is
hashed with a dependency-free Keccak-256 and compared with the expected hash,
and the ABI output must be exactly one byte of `0x00` or `0x01`. A decision is
never cached — only the (static) identity check is — and every result carries
the block number it was evaluated at.

## Limitations

- **Third-party circuit.** It belongs to Atropyle, not to ClimaGuard. Its purpose
  was inferred from its behaviour; the behaviour is verified, the intent is not.
- **Four-bit comparison.** It compares levels, not km/h. Two speeds inside one
  tier are indistinguishable to it.
- **No transaction, no receipt.** A read-only evaluation produces no state, no
  log and no transaction hash. Nothing here is "on-chain confirmed" in the sense
  a receipt would be, and the UI says so.
- **No proof of data authenticity.** The circuit says nothing about where the
  forecast came from.
- **Threshold supplied by the caller.** The high nibble is our alert level; the
  circuit enforces the comparison, not the constant.

## Zero-cost assumptions and risks

- The processor must stay registered with the factory and must keep circuit 2
  with the same netlist. If the netlist changes, the hash check fails and the
  evidence shows "not completed" rather than a wrong answer.
- The public RPC must answer. The check has one strict 3 s total budget, no
  retries, and an opt-in switch
  (`CLIMAGUARD_TAPEOUT_ENABLED`, see below) that reports `disabled`, never a fake
  success.
- Any failure is isolated: the brief text and AI prose are generated independently
  of the check, and a failure shows an unavailable state rather than changing the
  brief.

## Configuration

| Variable | Effect |
| --- | --- |
| `CLIMAGUARD_TAPEOUT_ENABLED` | Opt-in: only the exact string `true` enables the check. Unset, `false`, `TRUE`, `1` and anything else disable it, with no RPC call; the dashboard shows a disabled-state Decision Verification notice |
| `CLIMAGUARD_TAPEOUT_DEADLINE_MS` | Overrides the total budget (default 3000 ms) |
| `CLIMAGUARD_TAPEOUT_RPC_URL` | Alternate X Layer endpoint |

## Budget and execution

The whole check — `eth_blockNumber`, the identity read, and `eval` — shares a
single **3 000 ms** deadline that starts before the first RPC operation. Every
request is given only the time that is left, so neither sequential calls nor a
retry can extend it; retries are disabled outright for this optional check.
`nextId`, `circuitInfo` and `netlist` are independent, so they are issued
concurrently. The check runs alongside the model call rather than after it, so
it adds no wall-clock time to the brief when the model is slower. A deadline
miss reports `unavailable` with a timeout reason, and a response that arrives
after the deadline is discarded rather than turned into a verdict.

## Identity cache

A verified identity (processor bound, `(8, 1, 0, 25)` metadata, netlist hash)
is reused for at most ten minutes, because a cold identity check costs about
1.1 s of the 3 s budget. The evidence carries **both** blocks: `identityBlock`
is where the circuit's identity was actually checked, `blockNumber` is where
the evaluation was pinned. When they differ the UI says so, so a cached
identity is never presented as though it had just been re-checked.

## Reproduce

```powershell
cast call 0x523db7bacD35a6EFc384367D66AEC1CBA07a4A05 "circuitInfo(uint256)((uint32,uint32,uint32,uint32))" 2 --rpc-url https://rpc.xlayer.tech
```

```powershell
cast call 0x523db7bacD35a6EFc384367D66AEC1CBA07a4A05 "eval(uint256,bytes)(bytes)" 2 0x66 --rpc-url https://rpc.xlayer.tech
```

```powershell
XLAYER_RPC_URL=https://rpc.xlayer.tech node --test supabase/functions/_shared/tapeout/live.test.ts
```
