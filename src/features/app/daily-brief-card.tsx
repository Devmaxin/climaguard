import {
  AlertTriangle,
  CloudRain,
  Gauge,
  Loader2,
  Link2,
  RotateCw,
  Sparkles,
  Thermometer,
  Wind,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ActionPanel } from '@/features/app/dashboard/action-panel'
import { DetailsDisclosure } from '@/features/app/dashboard/details-disclosure'
import { HazardStatusList } from '@/features/app/dashboard/hazard-status-list'
import { RiskVerdictHero } from '@/features/app/dashboard/risk-verdict-hero'
import { requestDailyBrief } from '@/lib/brief/brief-api'
import type {
  BriefFallbackReason,
  DailyBriefResponse,
  RiskAssessmentStatus,
  RiskEvidenceView,
  TapeoutCheckView,
} from '@/lib/brief/brief-contract'
import type { CityKey } from '@/lib/supabase/database.types'

const statusLabels: Record<RiskAssessmentStatus, string> = {
  ready: 'Assessment complete',
  incomplete: 'Partial data',
  stale: 'Outdated forecast',
  'no-data': 'No forecast',
}

/**
 * Explanations of why the engine's own text was used instead of model text.
 * Kept inside the expandable detail so the reading order stays decision-first.
 */
const fallbackNotes: Record<BriefFallbackReason, string> = {
  'not-configured': 'No AI model is configured, so this brief was composed from the assessment alone.',
  'no-data': 'There was no forecast to brief from, so this text comes from the assessment alone.',
  'stale-data': 'The forecast is out of date, so this text comes from the assessment alone.',
  'incomplete-data': 'Some forecast inputs are incomplete, so this text comes from the assessment alone.',
  timeout: 'The AI brief did not arrive in time, so this text comes from the assessment alone.',
  'network-error': 'The AI service could not be reached, so this text comes from the assessment alone.',
  'rate-limited': 'The AI service was busy, so this text comes from the assessment alone.',
  'provider-error': 'The AI service returned an error, so this text comes from the assessment alone.',
  'invalid-response': 'The AI reply could not be validated, so it was discarded in favour of the assessment.',
  'unsafe-content': 'The AI reply broke the safety rules, so it was discarded in favour of the assessment.',
  'unsupported-figures': 'The AI reply cited figures the assessment does not contain, so it was discarded.',
}

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; data: DailyBriefResponse }
  | { kind: 'error'; message: string }

function formatTime(iso: string | null): string {
  if (!iso) return '—'

  const date = new Date(iso)
  // A timestamp the engine could not parse is shown as absent rather than as
  // the literal text "Invalid Date".
  if (Number.isNaN(date.getTime())) return '—'

  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatValue(value: number | null, digits: number, unit: string): string {
  return value === null ? '—' : `${value.toFixed(digits)} ${unit}`
}

function formatTrend(value: number | null, unit: string): string {
  if (value === null) return '—'
  const sign = value > 0 ? '+' : ''
  return `${sign}${value.toFixed(1)} ${unit}`
}

function DailyBriefCard({ cityKey }: { cityKey: CityKey }) {
  const [attempt, setAttempt] = useState(0)
  const [entry, setEntry] = useState<{ key: string; value: State } | null>(null)

  const requestKey = `${cityKey}:${attempt}`

  useEffect(() => {
    let cancelled = false

    requestDailyBrief()
      .then((result) => {
        if (cancelled) return
        setEntry({
          key: requestKey,
          value: result.ok
            ? { kind: 'ready', data: result.data }
            : { kind: 'error', message: result.message },
        })
      })
      .catch(() => {
        if (cancelled) return
        setEntry({
          key: requestKey,
          value: {
            kind: 'error',
            message: 'The brief could not be loaded. Check your connection and retry.',
          },
        })
      })

    return () => {
      cancelled = true
    }
  }, [requestKey])

  // Derived, not assigned: a retry or a location change must never show the
  // previous city's brief while the new request is still in flight.
  const state: State = entry && entry.key === requestKey ? entry.value : { kind: 'loading' }

  if (state.kind === 'loading') {
    return (
      <Card className="mt-4 rounded-3xl p-5 sm:p-6" aria-busy="true">
        <p className="flex items-center gap-2 text-sm text-fog" role="status">
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          Preparing your brief…
        </p>
        <div aria-hidden="true" className="mt-5 space-y-3">
          <div className="h-4 w-40 animate-pulse rounded-full bg-veil-strong" />
          <div className="h-8 w-3/4 animate-pulse rounded-2xl bg-veil" />
          <div className="h-16 w-full animate-pulse rounded-2xl bg-veil" />
        </div>
      </Card>
    )
  }

  if (state.kind === 'error') {
    return (
      <Card className="mt-4 rounded-3xl p-5 sm:p-6">
        <div className="rounded-2xl border border-danger/25 bg-danger/[0.06] px-4 py-3.5">
          <p className="flex items-center gap-2 text-sm text-danger-ink" role="alert">
            <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
            {state.message}
          </p>
          <Button
            className="mt-3"
            size="sm"
            variant="secondary"
            onClick={() => setAttempt((current) => current + 1)}
          >
            <RotateCw aria-hidden="true" />
            Retry
          </Button>
        </div>
      </Card>
    )
  }

  return <BriefDashboard data={state.data} />
}

function BriefDashboard({ data }: { data: DailyBriefResponse }) {
  const { brief, assessment } = data

  const fallbackNote =
    brief.fallbackReason && fallbackNotes[brief.fallbackReason]
      ? fallbackNotes[brief.fallbackReason]
      : 'This text comes from the assessment alone.'

  const sourceNote =
    brief.source === 'groq'
      ? 'The wording is written by a language model from the assessment below. It is not allowed to add figures or classifications of its own.'
      : fallbackNote

  return (
    <div className="mt-4 flex flex-col gap-4">
      <RiskVerdictHero data={data} />
      <ActionPanel actions={brief.actions} />

      <section
        aria-labelledby="brief-summary-heading"
        className="rounded-3xl border border-hairline bg-surface p-5 sm:p-6"
      >
        <p className="eyebrow">The brief</p>
        <h2
          id="brief-summary-heading"
          className="mt-2 font-display text-lg font-semibold tracking-[-0.02em] text-foreground"
        >
          Summary
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-fog sm:text-base">{brief.summary}</p>
      </section>

      <HazardStatusList verdicts={assessment.verdicts} />

      <DetailsDisclosure
        title="How this was assessed"
        description="Measurements, model run and data provenance"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {brief.source === 'groq' ? (
            <Badge variant="default">
              <Sparkles aria-hidden="true" className="size-3" />
              AI-written from the assessment
            </Badge>
          ) : (
            <Badge variant="outline">Deterministic brief</Badge>
          )}
          <Badge variant="outline">{statusLabels[assessment.status]}</Badge>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-fog">
          {sourceNote}
          {brief.source === 'groq' && brief.model ? ` Model: ${brief.model}.` : ''}
        </p>

        <EvidenceGrid evidence={assessment.evidence} />

        <dl className="mt-4 grid gap-2 text-sm text-fog sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase tracking-[0.12em] text-haze">Window</dt>
            <dd className="mt-0.5">Next {assessment.evidence.windowHours} hours</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-[0.12em] text-haze">Model run</dt>
            <dd className="mt-0.5">{formatTime(assessment.forecastReferenceTime)}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-[0.12em] text-haze">Fetched</dt>
            <dd className="mt-0.5">{formatTime(assessment.fetchedAt)}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-[0.12em] text-haze">Source</dt>
            <dd className="mt-0.5">
              {assessment.source ?? 'Stored forecast'}
              {assessment.licence ? ` · ${assessment.licence}` : ''}
            </dd>
          </div>
        </dl>

        <TapeoutCheckRow check={data.tapeout} />

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-hairline pt-4">
          <Link
            to="/system"
            className="inline-flex items-center gap-1.5 rounded-sm text-fog underline decoration-hairline underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-ink"
          >
            <Link2 aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
            Read the technical architecture
          </Link>
        </div>

        <p className="mt-4 border-t border-hairline pt-4 text-xs leading-relaxed text-haze">
          Modelled values, not observations; no warranty and no implied endorsement by the data
          provider. Wind is the only classified hazard in this build; flood, heat, air quality,
          drought and coastal risk are not assessed.
        </p>
      </DetailsDisclosure>
    </div>
  )
}

function EvidenceGrid({ evidence }: { evidence: RiskEvidenceView }) {
  return (
    <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Metric
        icon={<Thermometer aria-hidden="true" className="size-4" />}
        label="Temperature"
        value={
          evidence.minTemperatureC !== null && evidence.maxTemperatureC !== null
            ? `${evidence.minTemperatureC.toFixed(0)}–${evidence.maxTemperatureC.toFixed(0)} °C`
            : '—'
        }
      />
      <Metric
        icon={<Wind aria-hidden="true" className="size-4" />}
        label="Peak wind"
        value={formatValue(evidence.maxWindSpeedKmh, 0, 'km/h')}
      />
      <Metric
        icon={<CloudRain aria-hidden="true" className="size-4" />}
        label="Rainfall total"
        value={formatValue(evidence.precipitationTotalMm, 1, 'mm')}
      />
      <Metric
        icon={<Gauge aria-hidden="true" className="size-4" />}
        label="Pressure trend"
        value={formatTrend(evidence.pressureTrendHpa, 'hPa')}
      />
    </dl>
  )
}

/**
 * Why a read-only check is shown at all: the wind verdict is the one thing a
 * user may act on, so an independent evaluation of the same threshold is worth
 * one line. It is explicitly not a receipt — nothing was sent to the chain.
 */
const tapeoutReasons: Record<string, string> = {
  'rpc-unavailable': 'The X Layer RPC could not be reached',
  timeout: 'The X Layer RPC did not answer within the time allowed',
  'invalid-response': 'The circuit returned an unexpected response',
  'metadata-mismatch': 'The processor no longer reports the expected circuit',
  'netlist-mismatch': 'The circuit on chain no longer matches the expected logic',
  'mapping-mismatch': 'The encoded level did not match the local rule',
  'internal-error': 'The check could not run',
}

/** Identity may be reused for a short window, so name the block it was checked at. */
function identitySuffix(check: TapeoutCheckView): string {
  if (check.identityBlock === null) return ''
  if (check.blockNumber === null || check.identityBlock === check.blockNumber) return ''
  return ` · circuit identity checked at block ${check.identityBlock}`
}

function shortAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address
}

function TapeoutCheckRow({ check }: { check?: TapeoutCheckView }) {
  // A disabled or skipped check makes no claim, so it earns no row.
  if (!check || check.status === 'disabled' || check.status === 'not_eligible') return null

  const subject = `Processor ${shortAddress(check.processor)} · circuit ${check.circuitId}`
  const levelLine =
    check.windLevel !== null && check.alertLevel !== null
      ? `Wind level ${check.windLevel} against alert level ${check.alertLevel}.`
      : null

  if (check.status === 'disagreement') {
    return (
      <div className="mt-4 rounded-2xl border border-amber-500/40 bg-amber-500/5 px-4 py-3">
        <p className="flex items-center gap-2 text-sm font-medium text-foreground">
          <AlertTriangle aria-hidden="true" className="size-4 text-amber-500" />
          The X Layer circuit disagreed
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-fog">
          A read-only evaluation returned {check.circuitOutput === 1 ? 'alert' : 'no alert'}, while
          ClimaGuard&apos;s local rule says{' '}
          {check.localDecision === null ? '—' : check.localDecision ? 'alert' : 'no alert'}. The
          local assessment stands; this is a signal that the encoding or the circuit needs
          attention.{' '}
          {levelLine}
        </p>
        <p className="mt-1 text-[0.7rem] leading-relaxed text-haze">
          {subject}
          {check.blockNumber !== null ? ` · block ${check.blockNumber}` : ''}
        </p>
      </div>
    )
  }

  if (check.status === 'unavailable') {
    return (
      <div className="mt-4 rounded-2xl border border-hairline bg-veil px-4 py-3">
        <p className="text-sm font-medium text-foreground">X Layer check not completed</p>
        <p className="mt-1.5 text-xs leading-relaxed text-fog">
          {tapeoutReasons[check.reason ?? ''] ?? 'The check could not run'}. The wind verdict above
          is unaffected — it comes from ClimaGuard&apos;s own deterministic assessment.
        </p>
        <p className="mt-1 text-[0.7rem] leading-relaxed text-haze">
          {subject} · read-only evaluation, no transaction sent
        </p>
      </div>
    )
  }

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-hairline bg-veil px-4 py-3">
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <Gauge aria-hidden="true" className="size-4 text-haze" />
          X Layer check agreed
        </p>
        <p className="mt-1 text-xs leading-relaxed text-fog">
          {levelLine} The circuit independently compares the encoded wind-risk level rather than
          rounding km/h, so it confirms the threshold boundary, not the forecast itself.
        </p>
        <p className="mt-1 text-[0.7rem] leading-relaxed text-haze">
          {subject}
          {check.blockNumber !== null ? ` · block ${check.blockNumber}` : ''}
          {identitySuffix(check)} · read-only evaluation, no transaction sent
        </p>
      </div>
      <Badge variant="outline">Same answer</Badge>
    </div>
  )
}

function Metric({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode
  label: string
  value: string
}) {
  return (
    <div className="rounded-2xl border border-hairline bg-veil px-3 py-3">
      <div className="flex items-center gap-1.5 text-haze">
        {icon}
        <span className="text-[0.68rem] uppercase tracking-[0.1em]">{label}</span>
      </div>
      <p className="mt-1.5 font-display text-base font-semibold text-foreground">{value}</p>
    </div>
  )
}

export { DailyBriefCard }
