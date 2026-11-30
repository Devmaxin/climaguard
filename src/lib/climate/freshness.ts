/**
 * Pure freshness rules shared by the browser, the landing preview and tests.
 * Keeping this free of the Supabase client lets the public preview reuse the
 * exact same stale classification as the authenticated dashboard.
 */

/**
 * A forecast is treated as stale once its model run is this old. ECMWF starts a
 * run every six hours and publishes it 7-9 hours later; ClimaGuard then checks
 * for a newer cycle about every six hours. A healthy run can therefore be close
 * to sixteen hours old just before the next ingest, so a shorter threshold
 * would flag normal operation. Eighteen hours leaves room for publication and
 * scheduler delay while still catching a genuinely missed cycle.
 *
 * The age is measured from the model run's reference time, not from the last
 * ingest: re-storing an old cycle refreshes `fetched_at` and must not make that
 * run look current.
 */
export const STALE_AFTER_HOURS = 18

/** Mirrors the edge function's tolerance for a reference time slightly ahead. */
const REFERENCE_FUTURE_TOLERANCE_MS = 60 * 60 * 1000

/**
 * True when a stored run cannot be trusted as current: its reference time is
 * unparseable, in the future, or older than `STALE_AFTER_HOURS`.
 */
export function isStale(referenceTime: string, now: number = Date.now()): boolean {
  const reference = Date.parse(referenceTime)

  if (Number.isNaN(reference)) return true
  if (reference - now > REFERENCE_FUTURE_TOLERANCE_MS) return true

  return now - reference >= STALE_AFTER_HOURS * 60 * 60 * 1000
}
