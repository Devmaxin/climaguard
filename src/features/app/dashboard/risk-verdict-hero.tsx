import { AlertTriangle, Wind } from 'lucide-react'

import { FreshnessChip } from '@/features/app/dashboard/freshness-chip'
import type { DailyBriefResponse } from '@/lib/brief/brief-contract'
import { cn } from '@/lib/utils'

type Tone = 'calm' | 'attention' | 'caution' | 'muted'

type Verdict = {
  eyebrow: string
  title: string
  detail: string
  tone: Tone
  icon?: boolean
}

const toneClasses: Record<Tone, string> = {
  calm: 'border-cyan/30 bg-[radial-gradient(120%_120%_at_85%_-10%,rgba(53,198,217,0.18),transparent_60%)] bg-surface',
  attention:
    'border-heat/35 bg-[radial-gradient(120%_120%_at_85%_-10%,rgba(255,159,67,0.2),transparent_60%)] bg-surface',
  caution:
    'border-heat/30 bg-[radial-gradient(120%_120%_at_85%_-10%,rgba(255,159,67,0.14),transparent_60%)] bg-surface',
  muted: 'border-hairline bg-surface',
}

function verdictFor(data: DailyBriefResponse): Verdict {
  const { assessment } = data
  const city = data.brief.cityName
  const storm = assessment.verdicts.storm
  const hours = assessment.evidence.windowHours

  if (assessment.status === 'stale') {
    return {
      eyebrow: 'Forecast out of date',
      title: `No current risk verdict for ${city}`,
      detail:
        'The newest stored forecast is too old to classify safely. ClimaGuard withholds the verdict until fresh data arrives rather than showing a reassuring one.',
      tone: 'caution',
      icon: true,
    }
  }

  if (assessment.status === 'no-data') {
    return {
      eyebrow: 'No forecast yet',
      title: `No forecast for ${city}`,
      detail:
        'Nothing has been ingested for this location, so there is no verdict. This is not a forecast of calm conditions.',
      tone: 'muted',
      icon: true,
    }
  }

  if (storm?.kind === 'classified') {
    return {
      eyebrow: `Wind risk · next ${hours} hours`,
      title: `${storm.label} expected in ${city}`,
      detail: `Peak wind is ${storm.observedKmh.toFixed(0)} km/h, above the ${storm.thresholdKmh.toFixed(0)} km/h threshold. ${
        assessment.status === 'incomplete'
          ? 'Other forecast inputs are incomplete, so other hazards are withheld.'
          : 'Wind is the only hazard ClimaGuard classifies today.'
      }`,
      tone: 'attention',
    }
  }

  if (assessment.status === 'incomplete') {
    return {
      eyebrow: `Wind risk · next ${hours} hours`,
      title: 'Risk verdict withheld',
      detail:
        'The forecast is missing samples needed to describe this window. ClimaGuard does not estimate a verdict from incomplete data.',
      tone: 'caution',
      icon: true,
    }
  }

  if (storm?.kind === 'below-threshold') {
    return {
      eyebrow: `Wind risk · next ${hours} hours`,
      title: 'No strong wind expected',
      detail: `Peak wind is ${storm.observedKmh.toFixed(0)} km/h over the next ${hours} hours, below the ${storm.thresholdKmh.toFixed(0)} km/h level for a notable wind risk. Wind is the only hazard ClimaGuard classifies today.`,
      tone: 'calm',
    }
  }

  return {
    eyebrow: `Wind risk · next ${hours} hours`,
    title: 'Wind risk not available',
    detail:
      storm?.kind === 'unclassified'
        ? storm.detail
        : 'The assessment did not return a wind verdict for this window.',
    tone: 'muted',
    icon: true,
  }
}

function RiskVerdictHero({ data }: { data: DailyBriefResponse }) {
  const verdict = verdictFor(data)
  const { assessment } = data

  return (
    <section
      aria-labelledby="risk-verdict-heading"
      className={cn(
        'relative overflow-hidden rounded-3xl border p-5 shadow-float sm:p-7',
        toneClasses[verdict.tone],
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="eyebrow flex items-center gap-2">
          {verdict.icon ? (
            <AlertTriangle aria-hidden="true" className="size-3.5 text-heat-ink" />
          ) : (
            <Wind aria-hidden="true" className="size-3.5 text-cyan-ink" />
          )}
          {verdict.eyebrow}
        </p>
        <FreshnessChip
          referenceTime={assessment.forecastReferenceTime}
          status={assessment.status}
        />
      </div>

      <h2
        id="risk-verdict-heading"
        className="mt-4 max-w-2xl font-display text-[1.75rem] font-semibold leading-[1.08] tracking-[-0.035em] text-foreground sm:text-4xl"
      >
        {verdict.title}
      </h2>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-fog sm:text-base">
        {verdict.detail}
      </p>
    </section>
  )
}

export { RiskVerdictHero }
