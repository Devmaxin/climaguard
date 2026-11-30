import { Wind } from 'lucide-react'
import { useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { DEFAULT_THRESHOLDS } from '../../../../supabase/functions/_shared/risk/thresholds.ts'
import {
  DEFAULT_WIND_KMH,
  MAX_WIND_KMH,
  MIN_WIND_KMH,
  readBeaufort,
} from './beaufort-reading.ts'

const tiers = DEFAULT_THRESHOLDS.wind.tiers

/**
 * A single-card educational control inside the existing "How it works" story.
 * It uses the Edge Function's threshold table directly and never presents the
 * chosen value as a city, forecast time or personal assessment.
 */
function BeaufortExplorer() {
  const [value, setValue] = useState(DEFAULT_WIND_KMH)
  const reading = readBeaufort(value) ?? readBeaufort(DEFAULT_WIND_KMH)
  if (!reading) return null

  const active = reading.tier

  return (
    <div className="mt-8 overflow-hidden rounded-3xl border border-hairline bg-surface">
      <div className="grid gap-5 p-5 sm:p-7 lg:grid-cols-2 lg:gap-8">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="eyebrow">Interactive · Wind thresholds</p>
            <Badge variant="outline" className="hidden sm:inline-flex">
              Educational illustration
            </Badge>
          </div>
          <h3
            id="beaufort-heading"
            className="mt-3 font-display text-xl font-semibold tracking-[-0.02em] text-foreground sm:text-2xl"
          >
            Wind tiers, step by step.
          </h3>
          <p
            id="beaufort-disclaimer"
            className="mt-2 max-w-xl text-sm leading-relaxed text-fog"
          >
            Explore the WMO Beaufort wind thresholds. This is an educational
            illustration, not a forecast or your personal risk assessment.
          </p>

          <label
            htmlFor="beaufort-speed"
            className="mt-6 flex items-center gap-2 text-xs font-medium text-foreground"
          >
            <Wind aria-hidden="true" className="size-4 text-cyan-ink" />
            Illustrative wind speed
          </label>

          <div className="mt-3 flex items-center justify-between gap-4">
            <span className="text-[0.65rem] tabular-nums text-haze">
              {MIN_WIND_KMH} km/h
            </span>
            <output
              htmlFor="beaufort-speed"
              className="rounded-full border border-hairline bg-veil px-3 py-1 text-xs font-medium tabular-nums text-foreground"
            >
              {reading.valueKmh} km/h
            </output>
            <span className="text-[0.65rem] tabular-nums text-haze">
              {MAX_WIND_KMH} km/h
            </span>
          </div>

          <input
            id="beaufort-speed"
            type="range"
            min={MIN_WIND_KMH}
            max={MAX_WIND_KMH}
            step={1}
            value={reading.valueKmh}
            onChange={(event) => setValue(Number(event.target.value))}
            aria-describedby="beaufort-disclaimer beaufort-explanation"
            aria-valuetext={`${reading.valueKmh} kilometres per hour. ${
              active ? active.label : 'Below the first reported tier'
            }.`}
            className="mt-3 w-full cursor-pointer accent-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-ink focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          />

        </div>

        <div className="rounded-2xl border border-hairline bg-veil p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="eyebrow">Deterministic classification</p>
            <Badge variant={active ? 'signal' : 'outline'}>
              {active ? `Beaufort ${active.beaufort}` : 'Below first tier'}
            </Badge>
          </div>

          <p className="mt-4 font-display text-3xl font-semibold tracking-[-0.03em] text-foreground">
            {reading.valueKmh}
            <span className="ml-1.5 text-base font-normal text-fog">km/h</span>
          </p>
          <p className="mt-1 text-sm font-medium text-cyan-ink">
            {active ? active.label : 'No reported tier yet'}
          </p>

          <dl className="mt-4 space-y-1.5 border-t border-hairline pt-3 text-xs">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-haze">
                {active ? 'Threshold crossed' : 'Status'}
              </dt>
              <dd className="text-right text-foreground">
                {active
                  ? `${active.minKmh} km/h`
                  : reading.thresholdKmh !== null
                    ? `Below ${reading.thresholdKmh} km/h`
                    : 'Not configured'}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-haze">
                {active ? 'Next threshold' : 'First reported tier'}
              </dt>
              <dd className="text-right text-foreground">
                {reading.nextTier
                  ? `${reading.nextTier.minKmh} km/h`
                  : 'Highest tier reached'}
              </dd>
            </div>
          </dl>

          <p
            id="beaufort-explanation"
            className="mt-4 text-xs leading-relaxed text-fog"
          >
            {reading.explanation}
          </p>
        </div>
      </div>

      <div className="border-t border-hairline px-5 py-4 sm:px-7">
        <p className="text-[0.6rem] font-medium uppercase tracking-[0.12em] text-haze">
          Beaufort starts · km/h
        </p>

        <ul
          aria-label="WMO Beaufort thresholds used by ClimaGuard"
          className="mt-2 grid grid-cols-7 gap-1"
        >
          {tiers.map((tier) => {
            const current = active?.id === tier.id
            const crossed = active ? tier.minKmh <= active.minKmh : false

            return (
              <li
                key={tier.id}
                aria-current={current ? 'true' : undefined}
                aria-label={`${tier.label}, starting at ${tier.minKmh} kilometres per hour`}
                className={`rounded-lg border px-1 py-1.5 text-center transition-colors motion-reduce:transition-none ${
                  current
                    ? 'border-cyan/50 bg-cyan/15'
                    : crossed
                      ? 'border-cyan/20 bg-cyan/5'
                      : 'border-hairline bg-veil'
                }`}
              >
                <p className="text-[0.6rem] font-medium text-fog">
                  B{tier.beaufort}
                </p>
                <p className="mt-0.5 text-xs tabular-nums text-foreground">
                  {tier.minKmh}
                </p>
              </li>
            )
          })}
        </ul>

        <p className="mt-2 text-[0.6rem] leading-relaxed text-haze">
          {reading.source}
        </p>
        <p className="mt-2 text-[0.68rem] leading-relaxed text-haze">
          Wind only. Flood, heat, air quality, drought and coastal risk are not
          assessed.
        </p>
      </div>
    </div>
  )
}

export { BeaufortExplorer }
