# ClimaGuard

**Know what's coming. Know what to do.**

ClimaGuard is a climate-intelligence and daily-action companion. It reads the
latest ECMWF forecast for the city you follow, decides — deterministically, with
a published threshold — whether the wind in the next 24 hours reaches a notable
level, and turns that verdict into a short daily brief with concrete actions.

It is built for people who make day-to-day decisions about weather they cannot
control: small-business owners, logistics and field-operations teams, and
households in exposed coastal cities who need one clear answer rather than a
dashboard of numbers.

ClimaGuard does **not** forecast every hazard, does **not** issue official
warnings, and never invents a risk band to look complete.

---

## Current scope

| Area | Status |
| --- | --- |
| Launch cities | **Lagos** (Nigeria), **Metro Manila** (Philippines), **Dhaka** (Bangladesh) |
| Forecast source | ECMWF Open Data, IFS 0.25° (CC BY 4.0), bilinear sampling at the city point |
| Hazards classified | **Wind only** |
| Hazards shown but not assessed | Flood, heat, air quality, drought, coastal |
| Brief | Deterministic brief, with optional AI restatement |
| X Layer | Read-only TapeOut cross-check, opt-in and off by default |
| Receipts / notifications | **Not implemented** |

The three cities are fixed: the database constrains `monitored_locations.city_key`
to these keys, and the ingestion job samples exactly these points.

---

## How the assessment works

1. **Ingestion.** A scheduled GitHub Actions job downloads the newest published
   ECMWF cycle, samples it at each city, and upserts normalised rows into
   `climate_forecasts` (temperature, wind speed and direction, precipitation,
   pressure) for the next five days in three-hour steps.
2. **Evidence.** For the 24-hour window ahead, the engine computes the maximum
   wind speed, the direction, rainfall total and the trends, and records the
   model run it came from.
3. **Classification.** The engine floors the maximum wind speed and looks it up
   in the WMO Beaufort tiers held in
   [`thresholds.ts`](supabase/functions/_shared/risk/thresholds.ts). The notable
   tier begins at Beaufort 6, i.e. **39 km/h**. Flooring first is deliberate:
   the standard scale starts Beaufort 6 at 38.88 km/h, while ClimaGuard alerts
   at 39. See [wind alert policy](docs/policy/climaguard-wind-alert-v1.md).
4. **Brief.** The brief text and its actions are generated from the engine's own
   verdict. An optional AI model may only restate that verdict in prose; it is
   checked against the evidence and discarded if it disagrees, exaggerates or
   makes emergency, medical or certainty claims.

### Deterministic assessment vs. optional AI prose

The classification, every number and every threshold come from the
deterministic engine. AI is a presentation layer only, and it is optional: with
`GROQ_API_KEY` or `GROQ_MODEL` unset, the same brief is returned and labelled
`deterministic`. The browser displays which source produced the text.

### Forecast data and freshness

ECMWF publishes a run 7–9 hours after each 00/06/12/18 UTC initialisation, and
ClimaGuard looks for a newer cycle about every six hours. A healthy forecast can
therefore be close to sixteen hours old just before the next ingest.

- Age is measured from the **model run's reference time**, not the last ingest —
  re-storing an old cycle refreshes `fetched_at` and must not make it look new.
- A run older than **18 hours** is treated as stale: the UI says so and no
  classification is emitted.
- If no forecast has been ingested for a city, the UI says so plainly. No
  placeholder numbers are shown.

---

## The X Layer / TapeOut cross-check

ClimaGuard's wind verdict reduces to one comparison: is the wind level at or
above the alert level? That decision-bearing step can also be evaluated by a
deployed TapeOut circuit on **X Layer mainnet** (chain ID 196), through a
read-only call.

| Fact | Value |
| --- | --- |
| Processor | `0x523db7bacD35a6EFc384367D66AEC1CBA07a4A05` (Atropyle's TapeOut processor) |
| Circuit ID | 2 |
| Call | `eval()`, `eth_call` only, pinned to a block number |
| What the circuit does | An unsigned four-bit comparison of `windLevel` against `alertLevel` |
| What it does not do | It never sees km/h, never checks the forecast's authenticity and never decides the verdict on its own |

Properties that matter:

- **Optional and off by default.** The check runs only when
  `CLIMAGUARD_TAPEOUT_ENABLED` is exactly the string `true`. Unset, `false`,
  `TRUE` or anything else disables it with no RPC call; the dashboard then shows
  a disabled-state Decision Verification notice rather than a result.
- **Read-only.** No wallet, no key, no write path. **No transaction is signed and
  no receipt is produced** — a read-only evaluation leaves no state, no log and
  no transaction hash. The UI says so wherever a check result appears.
- **Bounded.** The whole check shares one 3,000 ms deadline, issues no retries,
  and reports `unavailable` rather than a guess. A failure shows that unavailable
  state; it never affects the brief.
- **Verified identity.** The processor's metadata and netlist hash are checked
  before any evaluation, and the evidence discloses the block the evaluation was
  pinned to plus the block the circuit's identity was checked at.

Full detail, including how the encoding and the 256-input verification work:
[TapeOut cross-check](docs/policy/climaguard-tapeout-crosscheck.md). The open
eligibility question for event organisers is drafted in
[organiser question](docs/policy/tapeout-organiser-question.md).

**The receipt contract is a separate, undeployed feature.** The Solidity
contract and the relayer function exist in the repository, but no ClimaGuard
circuit or receipt contract has been deployed, the receipt tables are not in the
production database, and the relayer function is not deployed. The `/receipts`
page is a **preview**: it renders clearly labelled fixture data and states on the
page that nothing has been deployed.

---

## What is implemented, planned, and not supported

**Implemented and working**

- Account signup, sign-in, route guards and onboarding (location, mode,
  preferences)
- Dashboard: primary location, saved locations, map, risk verdict, evidence,
  daily brief, forecast card
- Deterministic wind-risk engine with the shared Beaufort thresholds
- Daily Brief Edge Function, with optional AI restatement and pattern checks
- ECMWF ingestion: scheduled workflow, unit tests, durable run log
- Public landing page with a city explorer over stored forecasts, and an
  interactive Beaufort explorer
- Read-only TapeOut cross-check against X Layer (opt-in)
- Read-only receipt viewer UI, in fixture/preview mode

**Planned, not live**

- Receipt recording on X Layer: contract and relayer written and tested, not
  deployed, and the migration has not been applied
- Forecast and brief delivery by email or in-app notification
- Frontend deployment automation

**Not supported at all**

- Any hazard beyond wind: flood, heat, air quality, drought and coastal hazards
  are displayed as *not assessed*, because no cited threshold or data source is
  wired in
- Official warnings, emergency guidance or any claim of certainty
- Heat index, UTCI or anything needing humidity, radiation or climatological
  normals, none of which are ingested
- Any transaction, token, mint, wallet or payment

**Honest gaps**

- Notification preferences (`email`, `in-app`, digest frequency) are stored and
  shown, but **no delivery mechanism exists**: no mail provider is configured and
  nothing is sent.
- Pattern-based AI checks describe what the function always tries to enforce;
  they are not a guarantee of exhaustiveness.

---

## Architecture

```
Browser (Vite/React SPA)
  ├─ Supabase Auth (JWT)
  ├─ PostgREST read-only reads (RLS-scoped)
  │    profiles · user_preferences · monitored_locations · climate_forecasts
  └─ Edge Function  POST /functions/v1/daily-brief
        ├─ deterministic risk engine  (shared with the browser)
        ├─ optional Groq restatement   (opt-in, optional)
        └─ optional TapeOut eval()     eth_call → X Layer mainnet

GitHub Actions  →  ECMWF Open Data  →  Supabase (service_role)  →  climate_forecasts
```

The risk engine and its thresholds live in `supabase/functions/_shared/` and are
imported by both the Edge Function and the browser, so the two cannot drift. The
brief wire contract is deliberately *restated* in the browser
(`src/lib/brief/brief-contract.ts`) rather than imported, so the client bundle
never pulls in server code; a strict validator there rejects anything that does
not match exactly.

### Repository structure

```
src/
├─ app/                     # Router and app root
├─ components/              # brand · layout · motion · ui primitives
├─ features/
│  ├─ app/                  # Dashboard shell, dashboard/ components, brief card
│  ├─ auth/                 # Sign-in, sign-up, guards, layout
│  ├─ onboarding/           # Location · mode · preferences steps
│  ├─ receipts/             # Read-only receipt viewer (fixture mode)
│  ├─ home/                 # Landing page, globe, Beaufort explorer, sections
│  ├─ design-system/        # /system reference page
│  ├─ errors/ not-found/
├─ hooks/  lib/             # account · auth · brief · climate · risk · geo · globe
└─ styles/globals.css       # Theme tokens (dark + light), base layer

supabase/
├─ functions/
│  ├─ daily-brief/          # Deployed Edge Function
│  ├─ record-receipt/       # Receipt relayer — written, NOT deployed
│  └─ _shared/              # risk · policy · tapeout — shared, unit tested
├─ migrations/              # 0001 accounts · 0002 climate · 0003 receipts (unapplied)
└─ tests/

contracts/                  # Foundry: ClimaGuardReceipt + TapeOut compatibility tests
ingest/                     # Python ECMWF ingestion job + unit tests
docs/policy/                # Wind alert policy · TapeOut cross-check · organiser question
.github/workflows/          # ingest-climate.yml · ci.yml
```

### Routes

| Route | Access | Purpose |
| --- | --- | --- |
| `/` | Public | Landing page, city explorer over stored forecasts |
| `/system` | Public | Design-system reference |
| `/receipts` | Public | Read-only receipt viewer (fixture preview) |
| `/login`, `/signup` | Public | Authentication |
| `/onboarding` | Signed in | Location, mode and preferences |
| `/app` | Signed in + onboarded | Dashboard and Daily Brief |
| `*` | Public | Branded 404 |

---

## Local setup

Requirements: **Node.js 22.18+ or Node 24** and npm. The TypeScript test suite
runs through `node --test`, which needs type stripping (default from Node 22.18).

```bash
npm install
cp .env.example .env.local     # then fill in the Supabase URL and anon key
npm run dev
```

`npm run dev` prints the URL, typically `http://localhost:5173`. The landing
page, `/receipts` and `/system` work without a session; `/app` redirects to
`/login` until you sign in.

`.env.local` holds two **public** values only: `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY`. What a user can read or write is decided by Row Level
Security, not by the key. Never put a service-role key in a frontend bundle.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite development server |
| `npm run build` | Type-check (`tsc -b`) and build to `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run typecheck` | TypeScript project checks only |
| `npm run lint` | Oxlint |
| `npm test` | Full TypeScript suite (risk engine, brief, policy, TapeOut, receipts, UI helpers) |

### Other test suites

```bash
cd ingest && python -m unittest discover -p 'test_*.py' -v     # ingestion
cd contracts && forge test                                      # Solidity
XLAYER_RPC_URL=https://rpc.xlayer.tech node --test \
  supabase/functions/_shared/tapeout/live.test.ts               # live X Layer
```

The live TapeOut test is the only suite that leaves the machine; it performs
`eth_call` reads against X Layer mainnet and signs nothing.

---

## Configuration

**Browser build** — `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and optionally
`VITE_CLIMAGUARD_RECEIPT_CONTRACT`, `VITE_CLIMAGUARD_RECEIPT_PROCESSOR`,
`VITE_CLIMAGUARD_RECEIPT_RPC_URL` (only for the undeployed receipt viewer).

**`daily-brief` Edge Function** — `APP_ORIGIN` (exact allowed browser origin;
falls back to `*`, which is for local development only), `GROQ_API_KEY` and
`GROQ_MODEL` (optional), `CLIMAGUARD_TAPEOUT_ENABLED`,
`CLIMAGUARD_TAPEOUT_DEADLINE_MS` (default 3000) and `CLIMAGUARD_TAPEOUT_RPC_URL`.
`SUPABASE_URL` and `SUPABASE_ANON_KEY` are supplied by the runtime.

**Ingestion workflow** — GitHub Actions secrets `SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY`. The service-role key exists only there and in the
undeployed relayer; it is never used by `daily-brief` and never reaches a
browser.

Receipt-related variables (`CLIMAGUARD_RECEIPTS_*`) exist only for the
undeployed relayer and are unused in production.

---

## Deployment architecture

The intended shape is a static frontend on **Cloudflare Pages** in front of the
existing **Supabase** project (Postgres + PostgREST + Auth + Edge Functions +
GitHub Actions ingestion). Nothing in this repository deploys automatically.

| Piece | Where it runs | In this repo |
| --- | --- | --- |
| SPA (`dist/`) | Cloudflare Pages, built from this repository | No Pages/wrangler config is committed — the project is configured in Cloudflare itself |
| SPA routing | Pages must serve `index.html` for unknown paths (SPA fallback) so client routes resolve | Documented here, not enforced by config |
| Database + auth + REST | Supabase project (RLS-scoped) | `supabase/migrations/` |
| Edge Functions | Supabase Edge Functions (`daily-brief`) | `supabase/functions/` |
| Ingestion | GitHub Actions, 4 scheduled runs/day | `.github/workflows/ingest-climate.yml` |

Before a release: build with the production `VITE_*` values, set `APP_ORIGIN` on
the function to the Pages origin, confirm `CLIMAGUARD_TAPEOUT_ENABLED` is unset
(or `true`, deliberately), and leave the receipt variables unset.

Migrations are applied only with explicit approval: authoring a migration is not
approval to apply it. `supabase/migrations/0002_phase3_climate.sql` is applied in
production but is not yet recorded in the remote migration history — that
divergence must be reconciled deliberately, never by re-running a `db push`
blindly.

---

## Accessibility

Semantic landmarks, a skip link, visible focus rings, keyboard-safe controls,
decorative SVG hidden from assistive technology, reduced-motion support, and a
dark and light theme with contrast-aware text. This is a baseline, not a claim of
full WCAG conformance.

---

## Further reading

- [Wind alert policy v1](docs/policy/climaguard-wind-alert-v1.md) — thresholds, what is in and out of scope
- [TapeOut cross-check](docs/policy/climaguard-tapeout-crosscheck.md) — circuit, encoding, budget, cache
- [TapeOut organiser question](docs/policy/tapeout-organiser-question.md) — eligibility of a read-only integration
- [Supabase operations](supabase/README.md) — migrations, safety rules, conventions
- [Receipt relayer](supabase/functions/record-receipt/README.md) — written and tested, not deployed
- [Contracts](contracts/README.md) — receipt contract and TapeOut compatibility suite
