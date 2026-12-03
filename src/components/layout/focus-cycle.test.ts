import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { wrapFocusIndex } from './focus-cycle.ts'

describe('mobile navigation focus cycle', () => {
  it('advances and wraps forward', () => {
    assert.equal(wrapFocusIndex(3, 0, false), 1)
    assert.equal(wrapFocusIndex(3, 1, false), 2)
    assert.equal(wrapFocusIndex(3, 2, false), 0)
  })

  it('moves and wraps backward', () => {
    assert.equal(wrapFocusIndex(3, 2, true), 1)
    assert.equal(wrapFocusIndex(3, 1, true), 0)
    assert.equal(wrapFocusIndex(3, 0, true), 2)
  })

  it('recovers focus that escaped the loop', () => {
    assert.equal(wrapFocusIndex(3, -1, false), 0)
    assert.equal(wrapFocusIndex(3, 3, false), 0)
    assert.equal(wrapFocusIndex(3, -1, true), 2)
    assert.equal(wrapFocusIndex(3, 3, true), 2)
  })

  it('handles an empty loop', () => {
    assert.equal(wrapFocusIndex(0, 0, false), -1)
  })
})
