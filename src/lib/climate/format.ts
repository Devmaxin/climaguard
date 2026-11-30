/** Human formatting for forecast timestamps, shared by the dashboard cards. */

/** The model run in the reader's own time zone, including the date. */
export function formatReference(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'unknown time'

  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** Whole hours since the model run, or null when that cannot be measured. */
export function forecastAge(iso: string, now: number): string | null {
  const reference = Date.parse(iso)
  if (!Number.isFinite(reference) || reference > now) return null

  const minutes = Math.floor((now - reference) / 60_000)
  if (minutes < 60) return `${Math.max(minutes, 1)} min`

  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours} h`

  return `${Math.floor(hours / 24)} days`
}
