import {
  ArrowLeft,
  Accessibility,
  Eye,
  ExternalLink,
  Keyboard,
  Layers,
  Wind,
  Cpu,
  Globe,
  BellRing,
} from 'lucide-react'
import { Link } from 'react-router-dom'

import { Container } from '@/components/layout/container'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { SectionHeading } from '@/components/ui/section-heading'
import { FoundationStatus } from '@/features/home/components/foundation-status'
import { useDocumentTitle } from '@/hooks/use-document-title'
import { useTheme } from '@/hooks/use-theme'
import { colorTokens } from '@/lib/design-tokens'

const accessibilityPrinciples = [
  {
    icon: Keyboard,
    title: 'Keyboard first',
    description:
      'A skip link, visible cyan focus rings and a logical reading order on every route.',
  },
  {
    icon: Accessibility,
    title: 'Motion with respect',
    description:
      'Animations are decorative and collapse automatically under reduced-motion preferences.',
  },
  {
    icon: Layers,
    title: 'Semantic structure',
    description:
      'Landmarks, heading hierarchy and navigation labels carry meaning before styling does.',
  },
  {
    icon: Eye,
    title: 'Contrast aware',
    description:
      'Primary and secondary text pairings are selected toward WCAG 2.2 AA on dark surfaces.',
  },
] as const

const TAPEOUT_PROCESSOR_ADDRESS = '0x523db7bacD35a6EFc384367D66AEC1CBA07a4A05'
const TAPEOUT_PROCESSOR_EXPLORER_URL = `https://web3.okx.com/explorer/xlayer/address/${TAPEOUT_PROCESSOR_ADDRESS}`
const TAPEOUT_NETLIST_HASH =
  '0x19adccef7c7b0e6661f36ff9dde8a54d662ce21d5b86207b8e8e2a9005f23a32'
const TAPEOUT_REPRODUCTION_COMMANDS = [
  `cast call ${TAPEOUT_PROCESSOR_ADDRESS} "circuitInfo(uint256)((uint32,uint32,uint32,uint32))" 2 --rpc-url https://rpc.xlayer.tech`,
  `cast call ${TAPEOUT_PROCESSOR_ADDRESS} "eval(uint256,bytes)(bytes)" 2 0x66 --rpc-url https://rpc.xlayer.tech`,
].join('\n\n')

function DesignSystemPage() {
  useDocumentTitle('Architecture')
  const { theme } = useTheme()

  return (
    <>
      <section className="border-b border-hairline pb-12 pt-12 sm:pb-16 sm:pt-16">
        <Container>
          <div className="flex flex-col gap-8 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-3xl">
              <Badge
                variant="outline"
                className="uppercase tracking-[0.16em]"
              >
                Architecture
              </Badge>
              <h1 className="mt-5 text-4xl leading-[1.02] sm:text-5xl">
                How ClimaGuard works.
              </h1>
              <p className="mt-4 max-w-2xl text-sm leading-relaxed text-fog sm:text-base">
                Climate data becomes a deterministic risk assessment, practical
                guidance and an independently checked threshold comparison through
                TapeOut on X Layer.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="ghost" size="sm" className="w-fit">
                <Link to="/receipts">TapeOut Verification</Link>
              </Button>
              <Button asChild variant="ghost" size="sm" className="w-fit">
                <Link to="/">
                  <ArrowLeft aria-hidden="true" />
                  Back to overview
                </Link>
              </Button>
            </div>
          </div>
        </Container>
      </section>

      <section
        aria-labelledby="architecture-heading"
        className="py-14 sm:py-20"
      >
        <Container>
          <SectionHeading
            id="architecture-heading"
            eyebrow="System overview"
            title="Architecture overview"
            description="Stored ECMWF forecasts become a deterministic wind-risk assessment, practical guidance and an independently checked threshold comparison."
          />

          <div className="mt-10 grid gap-6 lg:grid-cols-2">
            <section aria-labelledby="climaguard-role-heading" className="rounded-2xl border border-hairline bg-surface p-5 sm:p-6">
              <h3 id="climaguard-role-heading" className="font-display text-lg font-medium tracking-tight text-foreground">
                ClimaGuard
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-fog">
                Retrieves stored ECMWF forecast data, applies its deterministic
                wind-risk assessment, determines the expected threshold result,
                and presents the risk outlook and practical guidance.
              </p>
              <ul className="mt-4 space-y-2 text-xs leading-relaxed text-fog">
                <li className="flex items-start gap-2">
                  <Wind aria-hidden="true" className="size-3.5 text-cyan-ink shrink-0" strokeWidth={1.75} />
                  <span>Retrieves ECMWF forecast data for three launch cities</span>
                </li>
                <li className="flex items-start gap-2">
                  <Wind aria-hidden="true" className="size-3.5 text-cyan-ink shrink-0" strokeWidth={1.75} />
                  <span>Applies deterministic wind-risk assessment against WMO Beaufort scale</span>
                </li>
                <li className="flex items-start gap-2">
                  <Wind aria-hidden="true" className="size-3.5 text-cyan-ink shrink-0" strokeWidth={1.75} />
                  <span>Determines expected threshold result (alert / no alert)</span>
                </li>
                <li className="flex items-start gap-2">
                  <Wind aria-hidden="true" className="size-3.5 text-cyan-ink shrink-0" strokeWidth={1.75} />
                  <span>Presents risk outlook, practical action, and evidence</span>
                </li>
              </ul>
            </section>

            <section aria-labelledby="tapeout-role-heading" className="rounded-2xl border border-hairline bg-surface p-5 sm:p-6">
              <h3 id="tapeout-role-heading" className="font-display text-lg font-medium tracking-tight text-foreground">
                TapeOut
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-fog">
                Provides the circuit-processing and evaluation mechanism. It
                executes the selected circuit and returns its output for
                comparison.
              </p>
              <ul className="mt-4 space-y-2 text-xs leading-relaxed text-fog">
                <li className="flex items-start gap-2">
                  <Cpu aria-hidden="true" className="size-3.5 text-cyan-ink shrink-0" strokeWidth={1.75} />
                  <span>Executes the TapeOut comparator circuit (Atropyle #440)</span>
                </li>
                <li className="flex items-start gap-2">
                  <Cpu aria-hidden="true" className="size-3.5 text-cyan-ink shrink-0" strokeWidth={1.75} />
                  <span>Returns circuit output (0 or 1) for the encoded threshold comparison</span>
                </li>
              </ul>
            </section>

            <section aria-labelledby="xlayer-role-heading" className="rounded-2xl border border-hairline bg-surface p-5 sm:p-6 lg:col-span-2">
              <h3 id="xlayer-role-heading" className="font-display text-lg font-medium tracking-tight text-foreground">
                X Layer
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-fog">
                Hosts the relevant TapeOut processor contract on X Layer Mainnet.
                It provides the blockchain infrastructure through which the
                circuit evaluation is requested and executed via read-only{' '}
                <code>eth_call</code>.
              </p>
              <ul className="mt-4 space-y-2 text-xs leading-relaxed text-fog">
                <li className="flex items-start gap-2">
                  <Globe aria-hidden="true" className="size-3.5 text-cyan-ink shrink-0" strokeWidth={1.75} />
                  <span>Network: X Layer Mainnet (Chain ID: 196)</span>
                </li>
                <li className="flex items-start gap-2">
                  <Globe aria-hidden="true" className="size-3.5 text-cyan-ink shrink-0" strokeWidth={1.75} />
                  <span>Processor: <code>0x523db7bacD35a6EFc384367D66AEC1CBA07a4A05</code></span>
                </li>
                <li className="flex items-start gap-2">
                  <Globe aria-hidden="true" className="size-3.5 text-cyan-ink shrink-0" strokeWidth={1.75} />
                  <span>Circuit ID: 2 (Atropyle #440)</span>
                </li>
                <li className="flex items-start gap-2">
                  <Globe aria-hidden="true" className="size-3.5 text-cyan-ink shrink-0" strokeWidth={1.75} />
                  <span>Evaluation method: read-only <code>eth_call</code>, no transaction sent</span>
                </li>
              </ul>
            </section>

            <section aria-labelledby="evaluation-flow-heading" className="rounded-2xl border border-hairline bg-surface p-5 sm:p-6 lg:col-span-2">
              <h3 id="evaluation-flow-heading" className="font-display text-lg font-medium tracking-tight text-foreground">
                Evaluation flow
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-fog">
                A simple visual sequence of how the wind-risk decision is
                cross-checked when verification is enabled:
              </p>
              <ol className="mt-4 space-y-3 text-sm leading-relaxed text-fog">
                <li className="flex gap-3">
                  <span className="flex shrink-0 items-center justify-center size-7 rounded-full border border-cyan/20 bg-cyan/10 text-cyan-ink text-xs font-semibold">1</span>
                  <span>Forecast input: ECMWF forecast data is retrieved.</span>
                </li>
                <li className="flex gap-3">
                  <span className="flex shrink-0 items-center justify-center size-7 rounded-full border border-cyan/20 bg-cyan/10 text-cyan-ink text-xs font-semibold">2</span>
                  <span>Risk assessment: ClimaGuard's deterministic engine evaluates wind conditions.</span>
                </li>
                <li className="flex gap-3">
                  <span className="flex shrink-0 items-center justify-center size-7 rounded-full border border-cyan/20 bg-cyan/10 text-cyan-ink text-xs font-semibold">3</span>
                  <span>Circuit evaluation: Forecast wind level and threshold are encoded into the circuit input.</span>
                </li>
                <li className="flex gap-3">
                  <span className="flex shrink-0 items-center justify-center size-7 rounded-full border border-cyan/20 bg-cyan/10 text-cyan-ink text-xs font-semibold">4</span>
                  <span>X Layer execution: When enabled, the TapeOut processor evaluates the circuit via read-only <code>eth_call</code>.</span>
                </li>
                <li className="flex gap-3">
                  <span className="flex shrink-0 items-center justify-center size-7 rounded-full border border-cyan/20 bg-cyan/10 text-cyan-ink text-xs font-semibold">5</span>
                  <span>Comparison: ClimaGuard compares circuit output against its expected threshold result.</span>
                </li>
                <li className="flex gap-3">
                  <span className="flex shrink-0 items-center justify-center size-7 rounded-full border border-cyan/20 bg-cyan/10 text-cyan-ink text-xs font-semibold">6</span>
                  <span>User result: App presents the weather-risk outlook and verification status.</span>
                </li>
              </ol>
            </section>

            <section aria-labelledby="circuit-details-heading" className="rounded-2xl border border-hairline bg-surface p-5 sm:p-6 lg:col-span-2">
              <h3 id="circuit-details-heading" className="font-display text-lg font-medium tracking-tight text-foreground">
                Technical implementation details
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-fog">
                Metadata and netlist were verified against live X Layer chain
                state at implementation time. When enabled, the circuit performs
                the comparison <code>(input &amp; 0x0f) &gt;= (input &gt;&gt; 4)</code> over a single input byte.
              </p>
              <dl className="mt-4 grid gap-2 text-xs text-fog sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">Network</dt>
                  <dd className="mt-0.5 font-mono">X Layer Mainnet</dd>
                </div>
                <div>
                  <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">Chain ID</dt>
                  <dd className="mt-0.5 font-mono">196</dd>
                </div>
                <div>
                  <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">Processor</dt>
                  <dd className="mt-0.5 font-mono text-wrap">0x523db7bacD35a6EFc384367D66AEC1CBA07a4A05</dd>
                </div>
                <div>
                  <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">Circuit ID</dt>
                  <dd className="mt-0.5 font-mono">2 (Atropyle #440)</dd>
                </div>
                <div>
                  <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">Circuit</dt>
                  <dd className="mt-0.5 font-mono"><code>(input &amp; 0x0f) &gt;= (input &gt;&gt; 4)</code></dd>
                </div>
                <div>
                  <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">Method</dt>
                  <dd className="mt-0.5">read-only <code>eth_call</code></dd>
                </div>
                <div>
                  <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">Test vectors</dt>
                  <dd className="mt-0.5 font-mono"><code>0x66 &rarr; 1</code>, <code>0x65 &rarr; 0</code>, <code>0x6c &rarr; 1</code></dd>
                </div>
                <div>
                  <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">Verification</dt>
                  <dd className="mt-0.5">Metadata + netlist hash confirmed</dd>
                </div>
              </dl>
            </section>

            <section
              aria-labelledby="verify-independently-heading"
              className="rounded-2xl border border-cyan/30 bg-surface p-5 sm:p-6 lg:col-span-2"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-3xl">
                  <h3
                    id="verify-independently-heading"
                    className="font-display text-lg font-medium tracking-tight text-foreground"
                  >
                    Verify independently
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-fog">
                    This is an existing third-party Atropyle circuit on X Layer.
                    ClimaGuard supplies the threshold nibble; the circuit performs
                    only the comparison. Every call below is read-only: no
                    transaction, receipt or state change is produced.
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className="shrink-0 uppercase tracking-[0.14em]"
                >
                  Read-only
                </Badge>
              </div>

              <dl className="mt-5 grid gap-3 text-xs text-fog sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">Network</dt>
                  <dd className="mt-0.5 font-mono">X Layer Mainnet</dd>
                </div>
                <div>
                  <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">Chain ID</dt>
                  <dd className="mt-0.5 font-mono">196</dd>
                </div>
                <div>
                  <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">Circuit</dt>
                  <dd className="mt-0.5 font-mono">Atropyle #440 · ID 2</dd>
                </div>
                <div>
                  <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">RPC endpoint</dt>
                  <dd className="mt-0.5 break-all font-mono">https://rpc.xlayer.tech</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">Processor</dt>
                  <dd className="mt-0.5 break-all font-mono">{TAPEOUT_PROCESSOR_ADDRESS}</dd>
                  <dd className="mt-1">
                    <a
                      href={TAPEOUT_PROCESSOR_EXPLORER_URL}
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
                  <dt className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">Metadata</dt>
                  <dd className="mt-0.5 font-mono">
                    8 inputs · 1 output · 0 state · 25 gates
                  </dd>
                </div>
              </dl>

              <div className="mt-5 grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-hairline bg-midnight/40 p-4">
                  <h4 className="text-xs font-medium uppercase tracking-[0.14em] text-haze">
                    Input encoding
                  </h4>
                  <code className="mt-2 block break-words font-mono text-xs text-foreground">
                    input = (alertLevel &lt;&lt; 4) | windLevel
                  </code>
                  <p className="mt-2 text-xs leading-relaxed text-fog">
                    High nibble = alert threshold. Low nibble = forecast wind
                    level. Alert threshold: Beaufort level 6, corresponding to
                    39 km/h.
                  </p>
                </div>

                <div className="rounded-xl border border-hairline bg-midnight/40 p-4">
                  <h4 className="text-xs font-medium uppercase tracking-[0.14em] text-haze">
                    Test vectors
                  </h4>
                  <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-xs text-fog sm:grid-cols-3">
                    <li><code>0x65 → 0</code></li>
                    <li><code>0x66 → 1</code></li>
                    <li><code>0x67 → 1</code></li>
                    <li><code>0x68 → 1</code></li>
                    <li><code>0x6c → 1</code></li>
                  </ul>
                </div>
              </div>

              <div className="mt-4 rounded-xl border border-hairline bg-midnight/40 p-4">
                <h4 className="text-xs font-medium uppercase tracking-[0.14em] text-haze">
                  Netlist identity
                </h4>
                <p className="mt-2 text-xs leading-relaxed text-fog">
                  Keccak-256 of the netlist returned by the processor:
                </p>
                <code className="mt-2 block break-all font-mono text-xs text-foreground">
                  {TAPEOUT_NETLIST_HASH}
                </code>
              </div>

              <div className="mt-4 rounded-xl border border-hairline bg-midnight/40 p-4">
                <h4 className="text-xs font-medium uppercase tracking-[0.14em] text-haze">
                  Reproduce with Foundry cast
                </h4>
                <p className="mt-2 text-xs leading-relaxed text-fog">
                  The repository already uses these read-only commands; no extra
                  dependency is required.
                </p>
                <pre className="mt-2 whitespace-pre-wrap break-all font-mono text-[0.7rem] leading-relaxed text-foreground">
                  <code>{TAPEOUT_REPRODUCTION_COMMANDS}</code>
                </pre>
              </div>

              <p className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-xs leading-relaxed text-fog">
                <strong className="text-foreground">Read-only by design.</strong>{' '}
                The live per-assessment result appears in Decision Verification on
                the dashboard. This verifies only the threshold comparison, not the
                forecast, forecast authenticity or the entire risk model.
              </p>
            </section>

            <section aria-labelledby="verification-boundary-heading" className="rounded-2xl border border-amber-500/40 bg-amber-500/5 px-4 py-3 lg:col-span-2">
              <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                <BellRing aria-hidden="true" className="size-4 text-amber-500" />
                What this check covers
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-fog">
                The TapeOut check verifies the <strong>threshold comparison only</strong> — whether the
                forecast wind level meets the alert threshold. It does <strong>not</strong> verify the
                entire forecasting pipeline, the forecast authenticity, the risk engine's other
                logic, or any hazard beyond wind. The deterministic assessment remains the
                authoritative source for the user's risk outlook.
              </p>
            </section>
          </div>
        </Container>
      </section>

      <details className="group border-t border-hairline">
        <summary className="cursor-pointer list-none py-10 marker:content-none sm:py-12 [&::-webkit-details-marker]:hidden">
          <Container>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-2xl">
                <Badge variant="outline" className="uppercase tracking-[0.16em]">
                  Design reference
                </Badge>
                <h2 className="mt-4 font-display text-3xl tracking-tight sm:text-4xl">
                  Foundation, made visible.
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-fog">
                  The shared tokens, typography, primitives and accessibility
                  commitments behind the product. Open this reference when you need
                  the design details; the architecture above is the primary view.
                </p>
              </div>
              <span className="inline-flex items-center gap-2 rounded-full border border-hairline px-3 py-1.5 text-[0.62rem] uppercase tracking-[0.14em] text-haze">
                <Layers aria-hidden="true" className="size-3.5" />
                Expand
              </span>
            </div>
          </Container>
        </summary>

        <FoundationStatus />

      <section
        aria-labelledby="palette-heading"
        className="py-14 sm:py-20"
      >
        <Container>
          <SectionHeading
            id="palette-heading"
            eyebrow="Palette"
            title="Color carries the signal."
            description="Midnight and navy hold the interface steady. Cyan marks intent; lime, heat and danger are reserved for state — never decoration."
          />

          <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {colorTokens.map((token) => (
              <div
                key={token.token}
                className="overflow-hidden rounded-2xl border border-hairline bg-surface"
              >
                <div
                  aria-hidden="true"
                  className="h-24 w-full border-b border-hairline"
                  style={{ backgroundColor: `var(${token.token})` }}
                />
                <div className="p-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="font-display text-sm font-medium tracking-tight">
                      {token.name}
                    </h3>
                    <span className="text-[0.68rem] tabular-nums tracking-[0.08em] text-fog">
                      {theme === 'light' ? token.lightValue : token.value}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-haze">{token.role}</p>
                  <p className="mt-3 text-[0.62rem] tracking-[0.06em] text-haze">
                    var({token.token})
                  </p>
                </div>
              </div>
            ))}
          </div>
        </Container>
      </section>

      <section
        aria-labelledby="type-heading"
        className="border-y border-hairline bg-surface py-14 sm:py-20"
      >
        <Container>
          <SectionHeading
            id="type-heading"
            eyebrow="Typography"
            title="Two voices, one hierarchy."
            description="Space Grotesk gives headlines a technical edge. Inter keeps longer passages and interface text effortless to read."
          />

          <div className="mt-10 divide-y divide-hairline overflow-hidden rounded-2xl border border-hairline bg-surface-strong">
            <div className="grid gap-2 p-6 sm:grid-cols-[9rem_1fr] sm:items-baseline sm:gap-6">
              <div>
                <p className="text-[0.62rem] uppercase tracking-[0.18em] text-haze">
                  Display
                </p>
                <p className="mt-1 text-[0.6rem] text-haze/80">Space Grotesk</p>
              </div>
              <p className="font-display text-3xl leading-tight tracking-[-0.03em] sm:text-4xl">
                Know what&apos;s coming.
              </p>
            </div>
            <div className="grid gap-2 p-6 sm:grid-cols-[9rem_1fr] sm:items-baseline sm:gap-6">
              <div>
                <p className="text-[0.62rem] uppercase tracking-[0.18em] text-haze">
                  Heading
                </p>
                <p className="mt-1 text-[0.6rem] text-haze/80">Space Grotesk</p>
              </div>
              <p className="font-display text-xl font-medium tracking-tight">
                Clarity before conditions change.
              </p>
            </div>
            <div className="grid gap-2 p-6 sm:grid-cols-[9rem_1fr] sm:items-baseline sm:gap-6">
              <div>
                <p className="text-[0.62rem] uppercase tracking-[0.18em] text-haze">
                  Body
                </p>
                <p className="mt-1 text-[0.6rem] text-haze/80">Inter</p>
              </div>
              <p className="max-w-xl text-sm leading-relaxed text-fog">
                A quiet, legible base for the details that matter. Body copy
                stays close to a comfortable measure and never competes with
                the signal.
              </p>
            </div>
            <div className="grid gap-2 p-6 sm:grid-cols-[9rem_1fr] sm:items-baseline sm:gap-6">
              <div>
                <p className="text-[0.62rem] uppercase tracking-[0.18em] text-haze">
                  Metric
                </p>
                <p className="mt-1 text-[0.6rem] text-haze/80">Inter</p>
              </div>
              <div>
                <p className="text-3xl tracking-tight tabular-nums text-foreground">
                  0123456789
                </p>
                <p className="mt-1 text-xs text-haze">
                  Tabular numerals keep metric columns aligned.
                </p>
              </div>
            </div>
          </div>
        </Container>
      </section>

      <section
        aria-labelledby="components-heading"
        className="py-14 sm:py-20"
      >
        <Container>
          <SectionHeading
            id="components-heading"
            eyebrow="Primitives"
            title="Accessible by construction."
            description="Small, composable pieces with consistent focus behavior, sizing and variants. Product modules assemble from these — they do not reinvent them."
          />

          <div className="mt-10 grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
            <Card className="p-6">
              <h3 className="font-display text-lg font-medium tracking-tight">
                Actions
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-fog">
                One primary action per view. Everything else steps back.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Button type="button">Primary</Button>
                <Button type="button" variant="secondary">
                  Secondary
                </Button>
                <Button type="button" variant="outline">
                  Outline
                </Button>
                <Button type="button" variant="signal">
                  Signal
                </Button>
                <Button type="button" variant="ghost">
                  Ghost
                </Button>
                <Button type="button" variant="danger">
                  Danger
                </Button>
                <Button type="button" disabled>
                  Disabled
                </Button>
              </div>

              <h3 className="mt-8 font-display text-lg font-medium tracking-tight">
                States
              </h3>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Badge>Foundation</Badge>
                <Badge variant="signal">Ready</Badge>
                <Badge variant="heat">Attention</Badge>
                <Badge variant="danger">Critical</Badge>
                <Badge variant="outline">Preview</Badge>
                <Badge variant="muted">Deferred</Badge>
              </div>
            </Card>

            <Card className="relative overflow-hidden p-6">
              <div
                aria-hidden="true"
                className="absolute -right-16 -top-20 size-48 rounded-full bg-cyan/10 blur-3xl"
              />
              <div className="relative">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-display text-lg font-medium tracking-tight">
                    Surface sample
                  </h3>
                  <Badge variant="signal">Stable</Badge>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-fog">
                  Elevated navy surfaces use a hairline border, a soft blur and
                  restrained glow. Depth should clarify hierarchy, not demand
                  attention.
                </p>
                <div className="mt-6 rounded-xl border border-hairline bg-surface-strong p-4">
                  <p className="text-[0.62rem] uppercase tracking-[0.18em] text-haze">
                    Foundation rule
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-foreground">
                    If a number cannot be trusted or explained, it does not
                    appear on screen.
                  </p>
                </div>
              </div>
            </Card>
          </div>
        </Container>
      </section>

      <section
        aria-labelledby="accessibility-heading"
        className="border-t border-hairline bg-surface py-14 sm:py-20"
      >
        <Container>
          <SectionHeading
            id="accessibility-heading"
            eyebrow="Accessibility"
            title="Built in, not bolted on."
            description="These are baseline commitments for the foundation, not a claim of complete conformance. Each product module is expected to extend them."
          />

          <div className="mt-10 grid gap-4 sm:grid-cols-2">
            {accessibilityPrinciples.map((principle) => {
              const Icon = principle.icon

              return (
                <div
                  key={principle.title}
                  className="flex gap-4 rounded-2xl border border-hairline bg-surface-strong p-5"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-cyan/15 bg-cyan/[0.06] text-cyan-ink">
                    <Icon
                      aria-hidden="true"
                      className="size-4"
                      strokeWidth={1.75}
                    />
                  </span>
                  <div>
                    <h3 className="font-display text-base font-medium tracking-tight">
                      {principle.title}
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-fog">
                      {principle.description}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        </Container>
      </section>
      </details>
    </>
  )
}

export { DesignSystemPage }
