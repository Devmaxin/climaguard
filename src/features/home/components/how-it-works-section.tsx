import { Activity, BellRing, Database, ShieldCheck, Link2 } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Container } from '@/components/layout/container'
import { Badge } from '@/components/ui/badge'
import { SectionHeading } from '@/components/ui/section-heading'
import { BeaufortExplorer } from '@/features/home/beaufort/beaufort-explorer'

const steps = [
{
icon: Database,
title: 'Trusted climate data',
description:
'Public climate and weather sources, with source and timestamp kept alongside every record.',
},
{
icon: ShieldCheck,
title: 'Validation & freshness',
description:
'Incoming information is checked for completeness and staleness before it is used.',
},
{
icon: Activity,
title: 'Deterministic risk rules',
description:
'Defined thresholds grade wind risk on the Beaufort scale — not a language model.',
},
{
icon: BellRing,
title: 'Action & transparency',
description:
'One practical next step, with the model run, source and thresholds available to inspect.',
},
] as const

function HowItWorksSection() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="border-t border-hairline py-20 sm:py-24"
    >
      <Container>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <SectionHeading
            id="how-it-works-heading"
            eyebrow="How it works"
            title="From raw signal to useful action."
            description="A deliberate pipeline keeps numerical risk decisions deterministic, with every explanation traceable to the same rules."
          />
          <Badge variant="muted" className="w-fit max-w-full whitespace-normal text-left leading-relaxed">
            Wind risk assessed · other hazards not assessed
          </Badge>
        </div>

        <ol className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(({ icon: Icon, title, description }, index) => (
            <li
              key={title}
              className="relative rounded-2xl border border-hairline bg-surface p-5"
            >
              <div className="flex items-center justify-between">
                <Icon
                  aria-hidden="true"
                  className="size-5 text-cyan-ink"
                  strokeWidth={1.75}
                />
                <span className="text-[0.65rem] font-medium tabular-nums tracking-[0.2em] text-haze">
                  {String(index + 1).padStart(2, '0')}
                </span>
              </div>
              <h3 className="mt-6 text-sm text-foreground">{title}</h3>
              <p className="mt-2 text-xs leading-relaxed text-fog">
                {description}
              </p>
            </li>
          ))}
        </ol>

        <BeaufortExplorer />

        <div className="mt-10 grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="tapeout-heading" className="rounded-2xl border border-hairline bg-surface p-5 sm:p-6">
            <h3 id="tapeout-heading" className="font-display text-lg font-medium tracking-tight text-foreground">
              Independent logic verification with TapeOut on X Layer
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-fog">
              ClimaGuard assesses forecast wind conditions using its deterministic
              risk engine. A TapeOut circuit deployed on X Layer independently
              evaluates the corresponding threshold comparison. ClimaGuard compares
              the circuit result with its own expected result.
            </p>
            <ul className="mt-4 space-y-2 text-xs leading-relaxed text-fog">
              <li className="flex items-start gap-2">
                <span aria-hidden="true" className="size-1.5 mt-1.5 shrink-0 rounded-full bg-cyan" />
                <span>ClimaGuard retrieves ECMWF data, applies deterministic assessment, determines expected threshold result.</span>
              </li>
              <li className="flex items-start gap-2">
                <span aria-hidden="true" className="size-1.5 mt-1.5 shrink-0 rounded-full bg-cyan" />
                <span>TapeOut provides the circuit-processing and evaluation mechanism on X Layer Mainnet.</span>
              </li>
              <li className="flex items-start gap-2">
                <span aria-hidden="true" className="size-1.5 mt-1.5 shrink-0 rounded-full bg-cyan" />
                <span>X Layer hosts the TapeOut processor contract (0x523db7...A05) and provides blockchain infrastructure.</span>
              </li>
              <li className="flex items-start gap-2">
                <span aria-hidden="true" className="size-1.5 mt-1.5 shrink-0 rounded-full bg-cyan" />
                <span>ClimaGuard compares the circuit output against its own expected result — an independent check of the threshold logic.</span>
              </li>
            </ul>
            <Link
              to="/system"
              className="mt-4 inline-flex items-center gap-1.5 rounded-sm text-fog underline decoration-hairline underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-ink"
            >
              <Link2 aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
              Read the technical architecture
            </Link>
          </section>

          <section aria-labelledby="evaluation-heading" className="rounded-2xl border border-hairline bg-surface p-5 sm:p-6">
            <h3 id="evaluation-heading" className="font-display text-lg font-medium tracking-tight text-foreground">
              Evaluation flow
            </h3>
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
                <span>X Layer execution: TapeOut processor evaluates the circuit via read-only <code>eth_call</code>.</span>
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
        </div>

        <p className="mt-6 text-xs leading-relaxed text-haze">
          Stored ECMWF forecasts, the deterministic wind-risk assessment and the
          daily brief are connected today. Flood, heat, air quality, drought and
          coastal hazards are left unassessed rather than estimated.
        </p>
        <p className="mt-3 text-xs leading-relaxed text-haze">
          <strong>Decision verification:</strong> A read-only check on X Layer
          independently re-evaluates the wind-risk threshold comparison using
          TapeOut. It is optional, switched off by default, and changes nothing:
          no transaction is sent, no record is written and your brief never
          depends on it.{' '}
          <Link
            to="/system"
            className="rounded-sm text-fog underline decoration-hairline underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-ink"
          >
            Read the technical architecture
          </Link>
          .
        </p>
        <p className="mt-2 text-xs leading-relaxed text-haze">
          On-chain receipts and emailed or in-app alerts are not available yet:
          notification choices are saved to your account, but nothing is sent.{' '}
          <Link
            to="/receipts"
            className="rounded-sm text-fog underline decoration-hairline underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-ink"
          >
            See the receipt preview
          </Link>
          .
        </p>
      </Container>
    </section>
  )
}

export { HowItWorksSection }
