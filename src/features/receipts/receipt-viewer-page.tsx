import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCheck,
  Cpu,
  ExternalLink,
  ShieldCheck,
  Wind,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { Container } from '@/components/layout/container'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SectionHeading } from '@/components/ui/section-heading'
import { useDocumentTitle } from '@/hooks/use-document-title'

const CHAIN_ID = 196
const PROCESSOR_ADDRESS = '0x523db7bacD35a6EFc384367D66AEC1CBA07a4A05'
const PROCESSOR_EXPLORER_URL = `https://web3.okx.com/explorer/xlayer/address/${PROCESSOR_ADDRESS}`
const NETLIST_HASH =
  '0x19adccef7c7b0e6661f36ff9dde8a54d662ce21d5b86207b8e8e2a9005f23a32'
const RPC_ENDPOINT = 'https://rpc.xlayer.tech'
const REPRODUCTION_COMMANDS = [
  `cast call ${PROCESSOR_ADDRESS} "circuitInfo(uint256)((uint32,uint32,uint32,uint32))" 2 --rpc-url ${RPC_ENDPOINT}`,
  `cast call ${PROCESSOR_ADDRESS} "eval(uint256,bytes)(bytes)" 2 0x66 --rpc-url ${RPC_ENDPOINT}`,
].join('\n\n')

const steps = [
  {
    icon: Wind,
    title: '1 · Deterministic decision',
    body: 'ClimaGuard turns the stored ECMWF wind forecast into a deterministic alert or no-alert decision. The risk engine remains the authoritative source for the user-facing outlook.',
  },
  {
    icon: Cpu,
    title: '2 · Encode the levels',
    body: 'The forecast wind level and the alert threshold are packed into a single byte: (alertLevel << 4) | windLevel. The threshold is Beaufort 6, or 39 km/h.',
  },
  {
    icon: ShieldCheck,
    title: '3 · TapeOut circuit',
    body: 'The existing Atropyle processor evaluates (input & 0x0f) >= (input >> 4) on X Layer Mainnet. The call is read-only: eth_call, no transaction and no state change.',
  },
  {
    icon: CheckCheck,
    title: '4 · Compare the output',
    body: 'ClimaGuard compares the circuit’s 0/1 output with its local decision and reports Match, Disagreement or Unavailable. A disagreement never overrides the local assessment.',
  },
] as const

const evidenceFields = [
  'Local decision',
  'Wind level',
  'Alert level',
  'Circuit output',
  'Comparison',
  'Evaluation block',
] as const

function IdentityTerm({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">{label}</dt>
      <dd className="mt-0.5 break-all font-mono text-xs text-foreground">{children}</dd>
    </div>
  )
}

function ReceiptViewerPage() {
  useDocumentTitle('TapeOut Verification')

  return (
    <div className="pb-24">
      <section className="border-b border-hairline pb-12 pt-12 sm:pb-16 sm:pt-16">
        <Container>
          <div className="flex flex-col gap-8 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-3xl">
              <Badge variant="signal" className="uppercase tracking-[0.16em]">
                Live read-only integration
              </Badge>
              <h1 className="mt-5 text-4xl leading-[1.02] sm:text-5xl">TapeOut Verification</h1>
              <p className="mt-4 max-w-2xl text-sm leading-relaxed text-fog sm:text-base">
                Independent verification of ClimaGuard wind-risk decisions on X Layer Mainnet.
              </p>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-fog">
                ClimaGuard compares its deterministic wind-risk decision with the output of an
                existing Atropyle TapeOut circuit. The evaluation is read-only: it calls the
                processor with <code>eth_call</code>, submits no transaction and writes no record.
              </p>
            </div>
            <Button asChild variant="ghost" size="sm" className="w-fit">
              <Link to="/system">
                <ArrowLeft aria-hidden="true" />
                View architecture
              </Link>
            </Button>
          </div>
        </Container>
      </section>

      <section aria-labelledby="how-it-works-heading" className="py-14 sm:py-20">
        <Container>
          <SectionHeading
            id="how-it-works-heading"
            eyebrow="How it works"
            title="The decision-bearing comparison runs twice."
            description="ClimaGuard evaluates the wind-risk threshold locally, then asks an independent circuit on X Layer to evaluate the same encoded comparison."
          />

          <div className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {steps.map((step) => {
              const Icon = step.icon

              return (
                <div key={step.title} className="rounded-2xl border border-hairline bg-surface p-5">
                  <span className="grid size-9 place-items-center rounded-xl border border-cyan/15 bg-cyan/[0.06] text-cyan-ink">
                    <Icon aria-hidden="true" className="size-4" strokeWidth={1.75} />
                  </span>
                  <h3 className="mt-4 font-display text-base font-medium tracking-tight text-foreground">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-fog">{step.body}</p>
                </div>
              )
            })}
          </div>
        </Container>
      </section>

      <section
        aria-labelledby="evidence-heading"
        className="border-y border-hairline bg-surface py-14 sm:py-20"
      >
        <Container>
          <SectionHeading
            id="evidence-heading"
            eyebrow="Verification evidence"
            title="Live results appear in your dashboard."
            description="This public page explains the integration but does not run a fresh evaluation. A real result is produced per assessment inside Decision Verification."
          />

          <div className="mt-10 grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
            <div className="rounded-2xl border border-cyan/30 bg-surface-strong p-5 sm:p-6">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-cyan/20 bg-cyan/10 text-cyan-ink">
                  <ShieldCheck aria-hidden="true" className="size-5" strokeWidth={1.75} />
                </span>
                <div>
                  <h3 className="font-display text-lg font-medium tracking-tight text-foreground">
                    No live result on this page
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-fog">
                    Open your ClimaGuard dashboard to run a live TapeOut verification. The actual
                    evaluation appears in Decision Verification after a supported wind assessment is
                    available.
                  </p>
                  <Button asChild className="mt-4">
                    <Link to="/app">
                      Open dashboard
                      <ArrowRight aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              </div>
              <p className="mt-5 text-xs leading-relaxed text-haze">
                No evaluation block, timestamp, wind speed, circuit output or transaction hash is
                shown here unless a real check produced it.
              </p>
            </div>

            <div className="rounded-2xl border border-hairline bg-surface-strong p-5 sm:p-6">
              <h3 className="font-display text-lg font-medium tracking-tight text-foreground">
                What Decision Verification shows
              </h3>
              <dl className="mt-4 space-y-2 text-sm">
                {evidenceFields.map((field) => (
                  <div
                    key={field}
                    className="flex items-center justify-between gap-4 border-b border-hairline/60 py-2 last:border-b-0"
                  >
                    <dt className="text-fog">{field}</dt>
                    <dd className="font-mono text-haze">—</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-xs leading-relaxed text-haze">
                The dashes are placeholders, not results. Each value is populated only by a live
                check, and the block is the block the evaluation was pinned to.
              </p>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-hairline bg-surface-strong p-5 sm:p-6">
            <h3 className="font-display text-lg font-medium tracking-tight text-foreground">
              Verified integration identity
            </h3>
            <dl className="mt-4 grid gap-4 text-xs text-fog sm:grid-cols-2 lg:grid-cols-4">
              <IdentityTerm label="Network">X Layer Mainnet</IdentityTerm>
              <IdentityTerm label="Chain ID">{CHAIN_ID}</IdentityTerm>
              <IdentityTerm label="Circuit ID">2 · Atropyle #440</IdentityTerm>
              <IdentityTerm label="Method">read-only eth_call</IdentityTerm>
              <div className="sm:col-span-2">
                <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">
                  Processor
                </dt>
                <dd className="mt-0.5 break-all font-mono text-xs text-foreground">
                  {PROCESSOR_ADDRESS}
                </dd>
                <dd className="mt-1">
                  <a
                    href={PROCESSOR_EXPLORER_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-sm text-cyan-ink underline decoration-cyan-ink/40 underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-ink"
                  >
                    View processor on X Layer explorer
                    <ExternalLink aria-hidden="true" className="size-3" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">Writes</dt>
                <dd className="mt-0.5 text-xs text-foreground">
                  None — no transaction, no receipt, no state change
                </dd>
              </div>
            </dl>
          </div>
        </Container>
      </section>

      <section aria-labelledby="verify-independently-heading" className="py-14 sm:py-20">
        <Container>
          <SectionHeading
            id="verify-independently-heading"
            eyebrow="Verify independently"
            title="The circuit is third-party and already deployed."
            description="ClimaGuard supplies the encoded threshold nibble; the Atropyle circuit performs only the comparison. Every call below is read-only and can be reproduced without the app."
          />

          <div className="mt-10 grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
            <div className="space-y-4">
              <div className="rounded-2xl border border-hairline bg-surface p-5">
                <h3 className="font-display text-base font-medium tracking-tight text-foreground">
                  Verified circuit metadata
                </h3>
                <dl className="mt-4 grid gap-3 text-xs text-fog sm:grid-cols-2">
                  <IdentityTerm label="Inputs">8</IdentityTerm>
                  <IdentityTerm label="Outputs">1</IdentityTerm>
                  <IdentityTerm label="State">0</IdentityTerm>
                  <IdentityTerm label="Gates">25</IdentityTerm>
                </dl>
                <p className="mt-3 text-xs leading-relaxed text-fog">
                  Metadata and the netlist hash were verified against live X Layer chain state. The
                  circuit evaluates a single-byte comparison; it does not verify the forecast.
                </p>
              </div>

              <div className="rounded-2xl border border-hairline bg-surface p-5">
                <h3 className="font-display text-base font-medium tracking-tight text-foreground">
                  Input encoding
                </h3>
                <code className="mt-3 block break-words rounded-lg bg-midnight/40 p-3 font-mono text-xs text-foreground">
                  input = (alertLevel &lt;&lt; 4) | windLevel
                </code>
                <p className="mt-3 text-xs leading-relaxed text-fog">
                  High nibble: alert threshold. Low nibble: forecast wind level. The circuit returns
                  1 when the wind level meets or exceeds the threshold, otherwise 0.
                </p>
                <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-xs text-fog sm:grid-cols-3">
                  <li><code>0x65 → 0</code></li>
                  <li><code>0x66 → 1</code></li>
                  <li><code>0x67 → 1</code></li>
                  <li><code>0x68 → 1</code></li>
                  <li><code>0x6c → 1</code></li>
                </ul>
              </div>

              <div className="rounded-2xl border border-hairline bg-surface p-5">
                <h3 className="font-display text-base font-medium tracking-tight text-foreground">
                  Netlist identity
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-fog">
                  Keccak-256 of the netlist returned by the processor:
                </p>
                <code className="mt-2 block break-all font-mono text-xs text-foreground">
                  {NETLIST_HASH}
                </code>
              </div>
            </div>

            <div className="rounded-2xl border border-cyan/30 bg-surface p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-medium tracking-tight text-foreground">
                    Reproduce with Foundry cast
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-fog">
                    These commands call the deployed processor directly. They are read-only and
                    require no ClimaGuard deployment, key or transaction.
                  </p>
                </div>
                <Badge variant="outline" className="shrink-0 uppercase tracking-[0.14em]">
                  Read-only
                </Badge>
              </div>

              <dl className="mt-4 grid gap-3 text-xs text-fog sm:grid-cols-2">
                <IdentityTerm label="RPC endpoint">{RPC_ENDPOINT}</IdentityTerm>
                <IdentityTerm label="Behaviour">(input &amp; 0x0f) &gt;= (input &gt;&gt; 4)</IdentityTerm>
              </dl>

              <pre className="mt-4 whitespace-pre-wrap break-all rounded-xl border border-hairline bg-midnight/50 p-4 font-mono text-[0.7rem] leading-relaxed text-foreground">
                <code>{REPRODUCTION_COMMANDS}</code>
              </pre>

              <p className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-xs leading-relaxed text-fog">
                <strong className="text-foreground">Scope.</strong> This verifies only the threshold
                comparison, not the forecast, its authenticity or the entire risk model. The
                deterministic assessment remains authoritative for the user&apos;s risk outlook.
              </p>
            </div>
          </div>
        </Container>
      </section>

      <section aria-labelledby="future-heading" className="pb-8">
        <Container>
          <div className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-amber-500/40 bg-amber-500/5 text-amber-500">
                <AlertTriangle aria-hidden="true" className="size-5" strokeWidth={1.75} />
              </span>
              <div>
                <h2
                  id="future-heading"
                  className="font-display text-lg font-medium tracking-tight text-foreground"
                >
                  Permanent receipt recording is not deployed
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-fog">
                  Permanent ClimaGuard on-chain receipt recording is planned but has not yet been
                  deployed. Current verification is a read-only TapeOut circuit evaluation and does
                  not submit a transaction.
                </p>
                <p className="mt-2 text-xs leading-relaxed text-haze">
                  The ClimaGuardReceipt contract, the record-receipt relayer and the receipt
                  migration exist in the repository as future work. They are not part of the live
                  demo, and no receipt tables are applied in production.
                </p>
              </div>
            </div>
          </div>
        </Container>
      </section>
    </div>
  )
}

export { ReceiptViewerPage }
