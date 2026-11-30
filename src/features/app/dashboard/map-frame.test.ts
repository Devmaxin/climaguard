import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { MAP_FRAME_CLASS } from './map-frame.ts'

const classes = MAP_FRAME_CLASS.split(/\s+/).filter(Boolean)

describe('dashboard map frame', () => {
  it('pins the width so the aspect ratio cannot derive it', () => {
    // Regression: with `aspect-ratio` and a definite `min-height` but an `auto`
    // width, CSS computes width from the ratio (220px × 720/340 = 466px). That
    // overflowed a 320px viewport by 202px and scrolled the dashboard sideways.
    assert.ok(classes.includes('aspect-[720/340]'), 'keeps the desktop proportion')
    assert.ok(classes.includes('min-h-[220px]'), 'keeps the mobile minimum height')
    assert.ok(
      classes.includes('w-full'),
      'a definite width is required whenever min-height makes the height definite',
    )
    assert.ok(classes.includes('max-w-full'), 'never exceeds the parent card')
  })

  it('keeps the map clipped to its own rounded card', () => {
    assert.ok(classes.includes('overflow-hidden'), 'the canvas must not escape the card')
    assert.ok(classes.includes('rounded-2xl'))
  })

  it('restores the pure aspect ratio from the small breakpoint up', () => {
    assert.ok(
      classes.includes('sm:min-h-0'),
      'desktop height must stay 846 × 340/720 = 400px, unchanged by the mobile fix',
    )
  })

  it('does not reintroduce a fixed pixel width', () => {
    assert.equal(
      classes.filter((name) => /^w-\[\d+px\]$/.test(name)).length,
      0,
      'a fixed width defeats a fluid map',
    )
  })
})
