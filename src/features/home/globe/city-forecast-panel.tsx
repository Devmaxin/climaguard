import {
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Database,
  Loader2,
  Wind,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cityByKey } from '@/lib/cities'
import {
  fetchLatestClimateSnapshot,
  ClimateError,
  type ClimateSnapshot,
} from '@/lib/climate/climate-api'
import {
  forecastPanelState,
  sourceLabel,
  type ForecastPhase,
} from '@/lib/climate/city-forecast'
import { formatReference } from '@/lib/climate/format'
import type { CityKey } from '@/lib/supabase/database.types'
import { cn } from '@/lib/utils'

const snapshotCache = new Map<CityKey, ClimateSnapshot | null>()
const inFlight = new Map<CityKey, Promise<ClimateSnapshot | null>>()

function loadSnapshot(cityKey: CityKey): Promise<ClimateSnapshot | null> {
  const existing = inFlight.get(cityKey)
  if (existing) return existing

  const request = fetchLatestClimateSnapshot(cityKey).finally(() => {
    inFlight.delete(cityKey)
  })

  inFlight.set(cityKey, request)
  return request
}

function initialPhase(cityKey: CityKey): ForecastPhase {
  if (cacheHas(cityKey)) {
    return { kind: 'loaded', snapshot: snapshotCache.get(cityKey) ?? null }
  }

  return { kind: 'loading' }
}

function cacheHas(cityKey: CityKey): boolean {
  return snapshotCache.has(cityKey)
}

/**
 * Public forecast context for one selected city. It reuses the dashboard's
 * snapshot, freshness and source rules, and never renders a value that is not in
 * the stored cycle.
 */
function CityForecastPanel({ cityKey }: { cityKey: CityKey }) {
  const [now] = useState(() => Date.now())
  const [attempt, setAttempt] = useState(0)
  const [phase, setPhase] = useState<ForecastPhase>(() => initialPhase(cityKey))

  useEffect(() => {
    if (cacheHas(cityKey)) return

    let cancelled = false

    loadSnapshot(cityKey)
      .then((snapshot) => {
        snapshotCache.set(cityKey, snapshot)
        if (!cancelled) setPhase({ kind: 'loaded', snapshot })
      })
      .catch((error: unknown) => {
        if (cancelled) return

        setPhase({
          kind: 'error',
          message:
            error instanceof ClimateError
              ? error.message
              : 'Forecast data could not be loaded. Check your connection and try again.',
        })
      })

    return () => {
      cancelled = true
    }
  }, [attempt, cityKey])

  const state = forecastPanelState(cityKey, phase, now)
  const city = cityByKey.get(cityKey)

  if (!city || state.kind === 'idle') return null

  function retry() {
    snapshotCache.delete(cityKey)
    setPhase({ kind: 'loading' })
    setAttempt((current) => current + 1)
  }

  return (
    <section
      id="city-forecast-panel"
      aria-labelledby="city-forecast-heading"
      aria-live="polite"
      aria-busy={state.kind === 'loading'}
      className="mt-3 rounded-2xl border border-hairline bg-surface/90 p-4 text-left shadow-[0_18px_50px_-40px_rgba(53,198,217,0.7)] backdrop-blur-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div>
          <p className="eyebrow">Stored forecast context</p>
          <h3
            id="city-forecast-heading"
            className="mt-1.5 font-display text-base font-semibold tracking-[-0.02em] text-foreground"
          >
            {city.name}
          </h3>
          <p className="mt-0.5 text-[0.7rem] text-haze">
            {city.country} · {city.region}
          </p>
        </div>

        {state.kind === 'ready' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={state.view.stale ? 'heat' : 'outline'}>
              {state.view.stale ? 'Stale stored run' : 'Latest stored run'}
            </Badge>
            {state.view.age ? <Badge variant="muted">{state.view.age} old</Badge> : null}
          </div>
        ) : null}
      </div>

      {state.kind === 'loading' ? (
        <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-hairline bg-veil px-3 py-3" role="status">
          <Loader2 aria-hidden="true" className="size-4 animate-spin text-cyan-ink" />
          <div>
            <p className="text-xs font-medium text-foreground">Loading the latest stored cycle…</p>
            <p className="mt-0.5 text-[0.7rem] text-haze">
              Checking the selected city only.
            </p>
          </div>
        </div>
      ) : null}

      {state.kind === 'empty' ? (
        <div className="mt-4 rounded-xl border border-hairline bg-veil px-3 py-3">
          <p className="text-xs leading-relaxed text-fog">
            No stored forecast is available for {city.name} yet. Nothing has been estimated or
            substituted.
          </p>
          <AccountCta className="mt-3" />
        </div>
      ) : null}

      {state.kind === 'error' ? (
        <div className="mt-4 rounded-xl border border-danger/25 bg-danger/[0.06] px-3 py-3" role="alert">
          <p className="text-xs leading-relaxed text-danger-ink">{state.message}</p>
          <Button className="mt-3" size="sm" variant="secondary" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : null}

      {state.kind === 'ready' ? (
        <>
          {state.view.stale ? (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-heat/25 bg-heat/[0.06] px-3 py-2.5">
              <AlertTriangle
                aria-hidden="true"
                className="mt-0.5 size-3.5 shrink-0 text-heat-ink"
              />
              <p className="text-[0.7rem] leading-relaxed text-fog">
                {state.view.age
                  ? `This stored run is ${state.view.age} old. `
                  : 'This stored run has a future or unreadable reference time. '}
                It is not current; treat it as stale until a newer cycle is ingested.
              </p>
            </div>
          ) : null}

          {state.view.wind ? (
            <dl className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-hairline bg-veil px-3 py-2.5">
                <dt className="flex items-center gap-1.5 text-[0.62rem] font-medium uppercase tracking-[0.12em] text-haze">
                  <Wind aria-hidden="true" className="size-3.5" />
                  Wind speed
                </dt>
                <dd className="mt-1 text-lg font-medium tabular-nums text-foreground">
                  {state.view.wind.speed.value.toFixed(0)}{' '}
                  <span className="text-xs font-normal text-fog">
                    {state.view.wind.speed.unit}
                  </span>
                </dd>
                <dd className="mt-0.5 text-[0.65rem] text-haze">
                  for {formatReference(state.view.wind.speed.validTime)}
                </dd>
              </div>

              <div className="rounded-xl border border-hairline bg-veil px-3 py-2.5">
                <dt className="text-[0.62rem] font-medium uppercase tracking-[0.12em] text-haze">
                  Direction
                </dt>
                <dd className="mt-1 text-lg font-medium text-foreground">
                  {state.view.wind.direction ? (
                    <>
                      {state.view.wind.direction.compass}{' '}
                      <span className="text-xs font-normal text-fog">
                        {state.view.wind.direction.degrees.toFixed(0)}°
                      </span>
                    </>
                  ) : (
                    <span className="text-xs font-normal text-fog">Not available</span>
                  )}
                </dd>
                <dd className="mt-0.5 text-[0.65rem] text-haze">
                  {state.view.wind.direction ? 'wind from' : 'no direction value stored'}
                </dd>
              </div>
            </dl>
          ) : (
            <div className="mt-3 rounded-xl border border-hairline bg-veil px-3 py-3">
              <p className="text-xs leading-relaxed text-fog">
                This stored cycle has no usable wind speed value. No placeholder figure is shown.
              </p>
            </div>
          )}

          <div className="mt-3 space-y-1.5 border-t border-hairline pt-3 text-[0.68rem] leading-relaxed text-haze">
            <p className="flex items-start gap-1.5">
              <Clock aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
              <span>
                Model run {formatReference(state.view.referenceTime)}
                {state.view.age ? ` · ${state.view.age} old` : ' · age unavailable'}
              </span>
            </p>
            <p className="flex items-start gap-1.5">
              <Database aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
              <span>
                Source: {sourceLabel(state.view.source)} · {state.view.licence || 'Licence not stated'}
              </span>
            </p>
          </div>

          <p className="mt-3 text-[0.68rem] leading-relaxed text-haze">
            This is forecast context for the selected city, not a personalized account
            assessment. Viewing a city here does not change your account location.
          </p>

          <AccountCta className="mt-3" />
        </>
      ) : null}
    </section>
  )
}

function AccountCta({ className }: { className?: string }) {
  return (
    <Button asChild size="sm" className={cn(className)}>
      <Link to="/signup">
        Create an account
        <ArrowUpRight aria-hidden="true" />
      </Link>
    </Button>
  )
}

export { CityForecastPanel }
