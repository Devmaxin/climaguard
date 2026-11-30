import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  LAUNCH_MAP_BOUNDS,
  LAUNCH_MAP_HEIGHT,
  LAUNCH_MAP_WIDTH,
  isWithinBounds,
  projectPoint,
} from './projection.ts'

describe('projectPoint', () => {
  it('maps the top-left and bottom-right corners of the bounds', () => {
    const topLeft = projectPoint(45, -20)
    const bottomRight = projectPoint(-30, 140)

    assert.deepEqual(topLeft, { x: 0, y: 0 })
    assert.deepEqual(bottomRight, { x: LAUNCH_MAP_WIDTH, y: LAUNCH_MAP_HEIGHT })
  })

  it('inverts the latitude axis so north is up', () => {
    const north = projectPoint(30, 60)
    const south = projectPoint(0, 60)

    assert.ok(north.y < south.y)
  })

  it('moves east with longitude and leaves latitude unchanged on that axis', () => {
    const west = projectPoint(10, 0)
    const east = projectPoint(10, 100)

    assert.ok(east.x > west.x)
    assert.equal(east.y, west.y)
  })

  it('honours padding on both axes', () => {
    const topLeft = projectPoint(45, -20, LAUNCH_MAP_BOUNDS, 720, 340, 24)
    const bottomRight = projectPoint(-30, 140, LAUNCH_MAP_BOUNDS, 720, 340, 24)

    assert.deepEqual(topLeft, { x: 24, y: 24 })
    assert.deepEqual(bottomRight, { x: 696, y: 316 })
  })

  it('rejects malformed input instead of producing NaN positions', () => {
    assert.throws(() => projectPoint(Number.NaN, 0), TypeError)
    assert.throws(() => projectPoint(0, 0, LAUNCH_MAP_BOUNDS, 0, 340), RangeError)
    assert.throws(
      () =>
        projectPoint(0, 0, {
          minLat: 10,
          maxLat: 10,
          minLon: 0,
          maxLon: 10,
        }),
      RangeError,
    )
  })
})

describe('isWithinBounds', () => {
  it('includes the edges and excludes points outside the viewport', () => {
    assert.equal(isWithinBounds(45, -20), true)
    assert.equal(isWithinBounds(-30, 140), true)
    assert.equal(isWithinBounds(46, 0), false)
    assert.equal(isWithinBounds(0, 141), false)
  })
})
