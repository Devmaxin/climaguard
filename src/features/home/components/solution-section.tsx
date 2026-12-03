import {
  Clock3,
  Database,
  ListChecks,
  MapPinned,
  ShieldCheck,
  Wind,
} from 'lucide-react'

import { Container } from '@/components/layout/container'
import { SectionHeading } from '@/components/ui/section-heading'

const capabilities = [
{
icon: Clock3,
title: 'A daily weather brief',
description:
'A short, source-labelled brief for the day ahead, built from the stored ECMWF forecast.',
},
{
icon: Wind,
title: 'Wind risk, in plain language',
description:
'Wind is the only hazard classified today, against the published WMO Beaufort scale, and every verdict names the threshold it crossed.',
},
{
icon: ListChecks,
title: 'One practical next step',
description:
'Each brief suggests the next useful action, taken from the same assessment as the verdict.',
},
{
icon: ShieldCheck,
title: 'Honest about gaps',
description:
'Flood, heat, air quality, drought and coastal risk are marked not yet assessed, never guessed.',
},
{
icon: MapPinned,
title: 'Three launch cities',
description:
'Lagos, Metro Manila and Dhaka, each with its own stored forecast, freshness state and wind verdict.',
},
{
icon: Database,
title: 'Traceable data',
description:
'Every brief carries its model run, source and licence, available under "How this was assessed".',
},
] as const

function SolutionSection() {
  return (
    <section
      aria-labelledby="solution-heading"
      className="border-t border-hairline bg-surface py-20 sm:py-24"
    >
      <Container>
        <SectionHeading
          id="solution-heading"
          eyebrow="The solution"
          title="Intelligence you can act on."
          description="ClimaGuard turns a stored weather forecast into a clear wind verdict, one practical action and the evidence behind them — without claiming hazards it cannot assess."
        />

        <div className="mt-10 grid gap-px overflow-hidden rounded-2xl border border-hairline bg-hairline sm:grid-cols-2 lg:grid-cols-3">
          {capabilities.map(({ icon: Icon, title, description }) => (
            <div
              key={title}
              className="bg-surface-strong p-6 transition-colors hover:bg-surface-strong motion-reduce:transition-none"
            >
              <Icon
                aria-hidden="true"
                className="size-5 text-cyan-ink"
                strokeWidth={1.75}
              />
              <h3 className="mt-5 text-base text-foreground">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-fog">
                {description}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-12">
          <p className="text-center text-sm leading-relaxed text-fog max-w-2xl mx-auto">
            The current active assessment is <strong className="text-foreground">wind risk</strong>.
            Flood, heat, air quality, drought and coastal hazards are explicitly
            out of scope and marked as not yet assessed.
          </p>
        </div>
      </Container>
    </section>
  )
}

export { SolutionSection }
