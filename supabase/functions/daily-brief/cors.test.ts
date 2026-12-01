import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { corsHeaders, parseAllowedOrigins, resolveOrigin } from './cors.ts'

const APP = 'https://climaguard.example'

// Confirmed origins for the CORS allowlist.
const PRODUCTION = 'https://climaguard.pages.dev'
const PREVIEW = 'https://release-climaguard-preview-2.climaguard.pages.dev'
// Temporary deployment-hash URL: must remain rejected.
const DEPLOY_HASH = 'https://1214dcf0.climaguard.pages.dev'

describe('origin resolution', () => {
  it('grants the configured origin to an exact match', () => {
    assert.equal(resolveOrigin(APP, APP), APP)
    assert.equal(corsHeaders(resolveOrigin(APP, APP))['access-control-allow-origin'], APP)
  })

  it('grants nothing to a different origin', () => {
    assert.equal(resolveOrigin(APP, 'https://attacker.example'), null)
    assert.equal(
      corsHeaders(resolveOrigin(APP, 'https://attacker.example'))['access-control-allow-origin'],
      undefined,
    )
  })

  it('grants nothing to a lookalike or partial origin', () => {
    assert.equal(resolveOrigin(APP, `${APP}.attacker.example`), null)
    assert.equal(resolveOrigin(APP, 'https://climaguard.example:8443'), null)
    assert.equal(resolveOrigin(APP, 'http://climaguard.example'), null)
    assert.equal(resolveOrigin(APP, 'https://sub.climaguard.example'), null)
  })

  it('grants nothing when the request sends no origin', () => {
    assert.equal(resolveOrigin(APP, null), null)
    assert.equal(resolveOrigin(APP, ''), null)
  })

  it('never reflects an arbitrary origin back', () => {
    for (const origin of ['null', 'file://', 'https://evil.example', 'CAPITAL.example']) {
      assert.equal(resolveOrigin(APP, origin), null)
    }
  })

  it('tolerates surrounding whitespace on both sides of the comparison', () => {
    assert.equal(resolveOrigin(` ${APP} `, ` ${APP}`), APP)
  })

  it('falls back to a wildcard only when no origin is configured', () => {
    assert.equal(resolveOrigin(undefined, APP), '*')
    assert.equal(resolveOrigin('', APP), '*')
    assert.equal(resolveOrigin('   ', null), '*')
  })
})

describe('cors headers', () => {
  it('omits the origin grant entirely when the origin is not allowed', () => {
    const headers = corsHeaders(null)

    assert.equal('access-control-allow-origin' in headers, false)
    assert.equal(headers['access-control-allow-methods'], 'POST, OPTIONS')
    assert.equal(headers.vary, 'Origin')
  })

  it('advertises the methods and headers the function actually accepts', () => {
    const headers = corsHeaders(APP)

    assert.equal(headers['access-control-allow-methods'], 'POST, OPTIONS')
    assert.match(headers['access-control-allow-headers'], /authorization/)
    assert.match(headers['access-control-allow-headers'], /content-type/)
  })
})

describe('parseAllowedOrigins', () => {
  it('returns an empty list when APP_ORIGIN is unset', () => {
    assert.deepEqual(parseAllowedOrigins(undefined), [])
  })

  it('returns an empty list when APP_ORIGIN is empty or whitespace only', () => {
    assert.deepEqual(parseAllowedOrigins(''), [])
    assert.deepEqual(parseAllowedOrigins('   '), [])
  })

  it('parses a single origin', () => {
    assert.deepEqual(parseAllowedOrigins(PRODUCTION), [PRODUCTION])
  })

  it('parses comma-separated origins', () => {
    assert.deepEqual(parseAllowedOrigins(`${PRODUCTION},${PREVIEW}`), [
      PRODUCTION,
      PREVIEW,
    ])
  })

  it('parses newline-separated origins', () => {
    assert.deepEqual(parseAllowedOrigins(`${PRODUCTION}\n${PREVIEW}`), [
      PRODUCTION,
      PREVIEW,
    ])
  })

  it('parses mixed comma and newline separators', () => {
    assert.deepEqual(
      parseAllowedOrigins(`${PRODUCTION}, ${PREVIEW}\n`),
      [PRODUCTION, PREVIEW],
    )
  })

  it('trims whitespace around each entry', () => {
    assert.deepEqual(
      parseAllowedOrigins(` ${PRODUCTION} , ${PREVIEW} `),
      [PRODUCTION, PREVIEW],
    )
  })

  it('ignores empty entries', () => {
    assert.deepEqual(parseAllowedOrigins(`${PRODUCTION},,${PREVIEW}`), [
      PRODUCTION,
      PREVIEW,
    ])
    assert.deepEqual(parseAllowedOrigins(`${PRODUCTION}, ,${PREVIEW}`), [
      PRODUCTION,
      PREVIEW,
    ])
    assert.deepEqual(parseAllowedOrigins(`,${PRODUCTION},${PREVIEW},`), [
      PRODUCTION,
      PREVIEW,
    ])
  })
})

const ALLOWLIST = `${PRODUCTION},${PREVIEW}`

describe('resolveOrigin — multi-origin allowlist', () => {
  it('accepts the production origin', () => {
    assert.equal(resolveOrigin(ALLOWLIST, PRODUCTION), PRODUCTION)
  })

  it('accepts the stable preview origin', () => {
    assert.equal(resolveOrigin(ALLOWLIST, PREVIEW), PREVIEW)
  })

  it('rejects the temporary deployment-hash origin', () => {
    assert.equal(resolveOrigin(ALLOWLIST, DEPLOY_HASH), null)
  })

  it('rejects an unrelated origin', () => {
    assert.equal(resolveOrigin(ALLOWLIST, 'https://attacker.example'), null)
  })

  it('rejects lookalike origins', () => {
    assert.equal(resolveOrigin(ALLOWLIST, `${PRODUCTION}.attacker.example`), null)
    assert.equal(
      resolveOrigin(ALLOWLIST, 'https://climaguard-pages.dev'),
      null,
    )
    assert.equal(
      resolveOrigin(ALLOWLIST, 'https://sub.climaguard.pages.dev'),
      null,
    )
  })

  it('rejects different schemes', () => {
    assert.equal(
      resolveOrigin(ALLOWLIST, `http://${PRODUCTION.slice('https://'.length)}`),
      null,
    )
  })

  it('rejects different ports', () => {
    assert.equal(resolveOrigin(ALLOWLIST, `${PRODUCTION}:8443`), null)
  })

  it('rejects missing origins', () => {
    assert.equal(resolveOrigin(ALLOWLIST, null), null)
    assert.equal(resolveOrigin(ALLOWLIST, ''), null)
  })

  it('accepts both origins when empty entries are interleaved', () => {
    const messy = `${PRODUCTION}, ,${PREVIEW},`
    assert.equal(resolveOrigin(messy, PRODUCTION), PRODUCTION)
    assert.equal(resolveOrigin(messy, PREVIEW), PREVIEW)
  })
})

describe('resolveOrigin — fail-closed for malformed non-empty APP_ORIGIN', () => {
  it('returns null for a comma-only configuration', () => {
    assert.equal(resolveOrigin(',', PRODUCTION), null)
  })

  it('returns null for repeated comma separators', () => {
    assert.equal(resolveOrigin(',,,', PRODUCTION), null)
  })

  it('returns null for comma and newline separators with no valid origin', () => {
    assert.equal(resolveOrigin(',\n,', PRODUCTION), null)
    assert.equal(resolveOrigin(', \n ,', PRODUCTION), null)
  })

  it('returns null for whitespace-only entries between separators', () => {
    assert.equal(resolveOrigin(' , ', PRODUCTION), null)
    assert.equal(resolveOrigin(', , ,', PRODUCTION), null)
  })
})

describe('corsHeaders — allowlist', () => {
  it('emits only the exact matched origin for an allowed origin', () => {
    const headers = corsHeaders(resolveOrigin(ALLOWLIST, PREVIEW))
    assert.equal(headers['access-control-allow-origin'], PREVIEW)
    assert.equal(headers.vary, 'Origin')
  })

  it('omits the origin grant entirely when the origin is not allowed', () => {
    const headers = corsHeaders(resolveOrigin(ALLOWLIST, DEPLOY_HASH))
    assert.equal('access-control-allow-origin' in headers, false)
  })
})
