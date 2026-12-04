import {
  AlertTriangle,
  CheckCheck,
  Cpu,
  Link as LinkIcon,
  Wind,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'
import type { TapeoutCheckView } from '@/lib/brief/brief-contract'
import { DetailsDisclosure } from '@/features/app/dashboard/details-disclosure'
import {
  DISABLED_VERIFICATION_COPY,
  MISSING_VERIFICATION_COPY,
  circuitOutputDetail,
  circuitOutputLabel,
  localDecisionLabel,
  statusDescription,
  statusLabel,
} from './decision-verification-view'

function getStatusIcon(status: TapeoutCheckView['status']) {
  switch (status) {
    case 'match':
      return <CheckCheck aria-hidden="true" className="size-4 text-lime-ink" />
    case 'disagreement':
      return <AlertTriangle aria-hidden="true" className="size-4 text-amber-500" />
    case 'unavailable':
      return <AlertTriangle aria-hidden="true" className="size-4 text-heat-ink" />
    case 'disabled':
      return <Cpu aria-hidden="true" className="size-4 text-haze" />
    case 'not_eligible':
      return <AlertTriangle aria-hidden="true" className="size-4 text-haze" />
    default:
      return <AlertTriangle aria-hidden="true" className="size-4 text-haze" />
  }
}

interface VerificationCardProps {
  title: string
  value: string
  icon: React.ReactNode
  description: string
}

function VerificationCard({ title, value, icon, description }: VerificationCardProps) {
  return (
    <div className="rounded-2xl border border-hairline bg-surface p-4">
      <div className="flex items-center gap-2">
        <span className="flex shrink-0 items-center justify-center size-8 rounded-xl border border-cyan/20 bg-cyan/10 text-cyan-ink">
          {icon}
        </span>
        <h4 className="font-display text-sm font-medium tracking-tight text-foreground">{title}</h4>
      </div>
      <p className="mt-1 font-display text-xl font-semibold text-foreground">{value}</p>
      <p className="mt-1 text-xs leading-relaxed text-fog">{description}</p>
    </div>
  )
}

interface AssessmentSummary {
  evidence: { maxWindSpeedKmh: number | null; windowHours: number }
  verdicts?: { storm?: { kind: string } }
  status: string
}

interface DecisionVerificationProps {
  check: TapeoutCheckView | undefined
  assessment: AssessmentSummary
}

export function DecisionVerification({ check, assessment }: DecisionVerificationProps) {
  // No check in the response is not the same as a disabled feature: say which.
  if (!check) {
    return (
      <section
        aria-labelledby="decision-verification-heading"
        className="mt-6 rounded-3xl border border-hairline bg-surface p-5 sm:p-6"
      >
        <div className="flex items-center gap-3">
          <Cpu aria-hidden="true" className="size-5 text-cyan-ink shrink-0" strokeWidth={1.75} />
          <div>
            <h3 id="decision-verification-heading" className="font-display text-lg font-medium tracking-tight text-foreground">
              Decision Verification
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-fog">{MISSING_VERIFICATION_COPY}</p>
          </div>
        </div>
      </section>
    )
  }

  if (check.status === 'disabled') {
    return (
      <section
        aria-labelledby="decision-verification-heading"
        className="mt-6 rounded-3xl border border-hairline bg-surface p-5 sm:p-6"
      >
        <div className="flex items-center gap-3">
          <Cpu aria-hidden="true" className="size-5 text-cyan-ink shrink-0" strokeWidth={1.75} />
          <div>
            <h3 id="decision-verification-heading" className="font-display text-lg font-medium tracking-tight text-foreground">
              Decision Verification
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-fog">{DISABLED_VERIFICATION_COPY}</p>
          </div>
        </div>
      </section>
    )
  }

  if (check.status === 'not_eligible') {
    return (
      <section
        aria-labelledby="decision-verification-heading"
        className="mt-6 rounded-3xl border border-hairline bg-surface p-5 sm:p-6"
      >
        <div className="flex items-start gap-3">
          <div className="flex shrink-0 items-center justify-center size-10 rounded-xl border border-amber-500/40 bg-amber-500/5 text-amber-500">
            <AlertTriangle aria-hidden="true" className="size-5" strokeWidth={1.75} />
          </div>
          <div>
            <h3 id="decision-verification-heading" className="font-display text-lg font-medium tracking-tight text-foreground">
              Decision Verification
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-fog">
              This assessment is not eligible for independent verification. TapeOut checks are only performed for assessments with a complete, ready wind-risk verdict.
            </p>
            <p className="mt-2 text-xs leading-relaxed text-haze">
              Status: {assessment.status === 'stale' ? 'Forecast is stale' : assessment.status === 'incomplete' ? 'Incomplete wind data' : assessment.status === 'no-data' ? 'No forecast data available' : 'No usable wind verdict'}
            </p>
          </div>
        </div>
      </section>
    )
  }

  // For eligible checks (match, disagreement, unavailable)
  const isMatch = check.status === 'match'
  const isDisagreement = check.status === 'disagreement'
  const stormKind = assessment.verdicts?.storm?.kind

  return (
    <section aria-labelledby="decision-verification-heading" className="mt-6 rounded-3xl border border-hairline bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex shrink-0 items-center justify-center size-10 rounded-xl border border-cyan/20 bg-cyan/10 text-cyan-ink">
            <Cpu aria-hidden="true" className="size-5" strokeWidth={1.75} />
          </div>
          <div>
            <h3 id="decision-verification-heading" className="font-display text-lg font-medium tracking-tight text-foreground">
              Decision Verification
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-fog">
              ClimaGuard independently verifies the wind-risk threshold comparison using a read-only TapeOut circuit evaluation on X Layer.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className={cn(
            'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium',
            check.status === 'match' && 'border-lime/30 bg-lime/10 text-lime-ink',
            check.status === 'disagreement' && 'border-amber-500/40 bg-amber-500/5 text-amber-500',
            check.status === 'unavailable' && 'border-heat/30 bg-heat/10 text-heat-ink',
          )}>
            {getStatusIcon(check.status)}
            <span className="font-medium">{statusLabel(check.status)}</span>
          </span>
        </div>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <VerificationCard
          title="ClimaGuard Decision"
          value={localDecisionLabel(check.localDecision, stormKind)}
          icon={<Wind aria-hidden="true" className="size-4 text-cyan-ink" />}
          description="Local deterministic assessment, using the backend-provided decision when the check ran."
        />
        <VerificationCard
          title="TapeOut Result"
          value={circuitOutputLabel(check.circuitOutput)}
          icon={<Cpu aria-hidden="true" className="size-4 text-heat-ink" />}
          description="Read-only circuit evaluation on X Layer Mainnet (eth_call, no transaction submitted)."
        />
        <VerificationCard
          title="Verification Outcome"
          value={statusLabel(check.status)}
          icon={getStatusIcon(check.status)}
          description={statusDescription(check.status)}
        />
        <VerificationCard
          title="Threshold"
          value={`${39} km/h`}
          icon={<AlertTriangle aria-hidden="true" className="size-4 text-amber-500" />}
          description="Wind speed threshold (Beaufort 6) for notable wind risk alert."
        />
      </div>

      {(isMatch || isDisagreement) && (
        <VerificationEvidence check={check} assessment={assessment} />
      )}

      <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-hairline pt-4">
        <Link
          to="/system"
          className="inline-flex items-center gap-1.5 rounded-sm text-fog underline decoration-hairline underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-ink"
        >
          <LinkIcon aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
          View technical architecture
        </Link>
      </div>
    </section>
  )
}

interface VerificationEvidenceProps {
  check: TapeoutCheckView | undefined
  assessment: AssessmentSummary
}

function VerificationEvidence({ check, assessment }: VerificationEvidenceProps) {
  if (!check || check.status === 'disabled' || check.status === 'not_eligible') return null

  const stormKind = assessment.verdicts?.storm?.kind

  return (
    <DetailsDisclosure
      title="Verification Evidence"
      description="Circuit levels, output, and identity details"
      className="mt-4"
    >
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-xs uppercase tracking-[0.12em] text-haze">Wind Level</dt>
          <dd className="mt-0.5 font-display text-base font-semibold text-foreground">{check.windLevel ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-[0.12em] text-haze">Alert Level</dt>
          <dd className="mt-0.5 font-display text-base font-semibold text-foreground">{check.alertLevel ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-[0.12em] text-haze">Circuit Output</dt>
          <dd className="mt-0.5 font-display text-base font-semibold text-foreground">{circuitOutputDetail(check.circuitOutput)}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-[0.12em] text-haze">Local Decision</dt>
          <dd className="mt-0.5 font-display text-base font-semibold text-foreground">{localDecisionLabel(check.localDecision, stormKind)}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-[0.12em] text-haze">Comparison</dt>
          <dd className="mt-0.5 font-display text-base font-semibold text-foreground">
            {check.status === 'match' ? 'Match' : check.status === 'disagreement' ? 'Disagreement' : '—'}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-[0.12em] text-haze">Processor</dt>
          <dd className="mt-0.5 font-mono text-xs text-foreground">{check.processor}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-[0.12em] text-haze">Chain ID</dt>
          <dd className="mt-0.5 font-mono text-xs text-foreground">{check.chainId}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-[0.12em] text-haze">Circuit ID</dt>
          <dd className="mt-0.5 font-mono text-xs text-foreground">{check.circuitId}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-[0.12em] text-haze">Block</dt>
          <dd className="mt-0.5 font-mono text-xs text-foreground">{check.blockNumber !== null ? `#${check.blockNumber}` : '—'}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-[0.12em] text-haze">Identity Block</dt>
          <dd className="mt-0.5 font-mono text-xs text-foreground">{check.identityBlock !== null ? `#${check.identityBlock}` : '—'}</dd>
        </div>
        <div className="lg:col-span-4">
          <dt className="text-xs uppercase tracking-[0.12em] text-haze">Assessment Context</dt>
          <dd className="mt-1 text-xs leading-relaxed text-fog">
            Peak wind: {assessment.evidence.maxWindSpeedKmh ?? '—'} km/h · Window: {assessment.evidence.windowHours}h · Threshold: 39 km/h (Beaufort 6)
          </dd>
        </div>
      </dl>
    </DetailsDisclosure>
  )
}
