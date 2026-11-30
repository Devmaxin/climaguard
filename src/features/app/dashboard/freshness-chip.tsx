import { Clock3 } from 'lucide-react'
import { useState } from 'react'

import { forecastAge } from '@/lib/climate/format'
import type { RiskAssessmentStatus } from '@/lib/brief/brief-contract'
import { cn } from '@/lib/utils'

type FreshnessChipProps = {
  referenceTime: string | null
  status?: RiskAssessmentStatus
  className?: string
}

/**
 * The forecast's own age, not the last write time. A stale or missing run is
 * never allowed to read as fresh.
 */
function FreshnessChip({ referenceTime, status, className }: FreshnessChipProps) {
  // Captured once per mount so the label does not change on unrelated renders.
  const [now] = useState(() => Date.now())
  const age = referenceTime ? forecastAge(referenceTime, now) : null

  const stale = status === 'stale' || (referenceTime !== null && age === null)
  const muted = status === 'no-data' || referenceTime === null

  const label = muted
    ? 'No forecast data'
    : stale && age
      ? `${age} old · outdated`
      : stale
        ? 'Timestamp unavailable'
        : `Updated ${age} ago`

  return (
    <span
      className={cn(
        'inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium leading-none',
        muted && 'border-hairline bg-veil text-fog',
        stale && !muted && 'border-heat/35 bg-heat/10 text-heat-ink',
        !muted && !stale && 'border-cyan/30 bg-cyan/10 text-cyan-ink',
        className,
      )}
    >
      <Clock3 aria-hidden="true" className="size-3.5" />
      {label}
    </span>
  )
}

export { FreshnessChip }
