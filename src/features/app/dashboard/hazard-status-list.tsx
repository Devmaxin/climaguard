import { Badge } from '@/components/ui/badge'
import type { HazardKey, HazardVerdictView } from '@/lib/brief/brief-contract'

const hazardOrder: HazardKey[] = ['storm', 'flood', 'heat', 'air_quality', 'drought', 'coastal']

const hazardLabels: Record<HazardKey, string> = {
  storm: 'Wind and storms',
  flood: 'Flood',
  heat: 'Heat',
  air_quality: 'Air quality',
  drought: 'Drought',
  coastal: 'Coastal',
}

const unsupportedDetail =
  'Not yet assessed — no data source or published threshold is wired in for this hazard.'

function stormStatus(verdict: HazardVerdictView | undefined): {
  label: string
  detail: string
  variant: 'signal' | 'heat' | 'danger' | 'muted'
} {
  if (!verdict) {
    return { label: 'Not assessed', detail: 'No wind verdict was returned.', variant: 'muted' }
  }

  if (verdict.kind === 'classified') {
    return {
      label: verdict.label,
      detail: `${verdict.observedKmh.toFixed(0)} km/h against a ${verdict.thresholdKmh.toFixed(0)} km/h threshold. ${verdict.source}.`,
      variant: 'danger',
    }
  }

  if (verdict.kind === 'below-threshold') {
    return {
      label: 'No notable wind risk',
      detail: `${verdict.observedKmh.toFixed(0)} km/h, below the ${verdict.thresholdKmh.toFixed(0)} km/h threshold. ${verdict.source}.`,
      variant: 'signal',
    }
  }

  return { label: 'Not assessed', detail: verdict.detail, variant: 'muted' }
}

function HazardStatusList({
  verdicts,
}: {
  verdicts: Partial<Record<HazardKey, HazardVerdictView>>
}) {
  return (
    <section aria-labelledby="hazard-status-heading" className="rounded-3xl border border-hairline bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="eyebrow">Hazards</p>
          <h2
            id="hazard-status-heading"
            className="mt-2 font-display text-lg font-semibold tracking-[-0.02em] text-foreground"
          >
            What is assessed today
          </h2>
        </div>
        <Badge variant="outline">Wind only</Badge>
      </div>

      <p className="mt-2 text-sm leading-relaxed text-fog">
        Wind risk is the only hazard ClimaGuard classifies in this build. The others are shown so
        the gap is clear, not hidden.
      </p>

      <ul className="mt-4 divide-y divide-hairline border-t border-hairline">
        {hazardOrder.map((hazard) => {
          const isStorm = hazard === 'storm'
          const status = isStorm
            ? stormStatus(verdicts.storm)
            : {
                label: 'Not yet assessed',
                detail: unsupportedDetail,
                variant: 'muted' as const,
              }

          return (
            <li
              key={hazard}
              className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3.5"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{hazardLabels[hazard]}</p>
                <p className="mt-1 max-w-xl text-sm leading-relaxed text-fog">
                  {status.detail}
                </p>
              </div>
              <Badge variant={status.variant}>{status.label}</Badge>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export { HazardStatusList }
