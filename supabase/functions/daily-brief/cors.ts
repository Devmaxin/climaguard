/**
 * CORS decision for the Daily Brief, kept free of Deno globals so it can be
 * exercised by the ordinary test runner.
 *
 * Only the configured application origins are ever echoed back. An origin that
 * does not match exactly — and a request that sends no `Origin` at all — gets
 * `null`, which means no `access-control-allow-origin` header is emitted and
 * the browser refuses to hand the response to the page.
 */

export const ALLOW_HEADERS = 'authorization, content-type, apikey, x-client-info'
export const ALLOW_METHODS = 'POST, OPTIONS'

export function corsHeaders(origin: string | null): Record<string, string> {
  return {
    ...(origin ? { 'access-control-allow-origin': origin } : {}),
    'access-control-allow-headers': ALLOW_HEADERS,
    'access-control-allow-methods': ALLOW_METHODS,
    vary: 'Origin',
  }
}

/**
 * `APP_ORIGIN` unset or empty is the local-development case and falls back to
 * `*`. Once configured, it may hold one or more exact origins separated by
 * commas or newlines. Only an exact match against one listed origin is
 * granted; anything else returns `null` and no origin header is emitted.
 */

export function parseAllowedOrigins(
  configured: string | undefined | null,
): string[] {
  const raw = configured?.trim()
  if (!raw) return []
  return raw
    .split(/[,\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean)
}

/**
 * Resolve the origin to echo back for a CORS response.
 *
 * Returns `'*'` only when `APP_ORIGIN` is unset or empty (local development).
 * Once configured, only an exact match against one of the listed origins is
 * granted; anything else returns `null`.
 */
export function resolveOrigin(
  configured: string | undefined | null,
  requestOrigin: string | null,
): string | null {
  const raw = configured?.trim()

  // Genuinely unset or empty: local-development wildcard fallback.
  if (!raw) return '*'

  const allowed = parseAllowedOrigins(raw)

  // Non-empty but malformed (no valid origins): fail closed rather than
  // falling back to a wildcard.
  if (allowed.length === 0) return null

  const incoming = requestOrigin?.trim() ?? ''
  return allowed.includes(incoming) ? incoming : null
}
