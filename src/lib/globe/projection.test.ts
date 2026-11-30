import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { latLonToVector, orientationForCenter, projectOrthographic } from './projection.ts'

describe('latLonToVector', () => {
  it('places the north pole on +Y and the south pole on -Y', () => {
    assert.ok(Math.abs(latLonToVector(90, 0).y - 1) < 1e-12)
    assert.ok(Math.abs(latLonToVector(-90, 0).y + 1) < 1e-12)
  })

  it('keeps every point on the requested radius', () => {
    for (const [latitude, longitude] of [
      [6.45, 3.39],
      [14.6, 120.98],
      [23.81, 90.41],
      [-30, -120],
      [0, 0],
    ] as const) {
      const point = latLonToVector(latitude, longitude, 2)
      const length = Math.hypot(point.x, point.y, point.z)
      assert.ok(Math.abs(length - 2) < 1e-12)
    }
  })
})

describe('orientationForCenter', () => {
  it('returns finite angles for every launch city', () => {
    for (const [latitude, longitude] of [
      [6.45, 3.39],
      [14.6, 120.98],
      [23.81, 90.41],
    ] as const) {
      const { yaw, pitch } = orientationForCenter(latitude, longitude)

      assert.ok(Number.isFinite(yaw))
      assert.ok(Number.isFinite(pitch))
    }
  })
})

describe('projectOrthographic', () => {
  it('puts the centre of the view at the origin', () => {
    const point = projectOrthographic(12, 58, 12, 58)

    assert.ok(Math.abs(point.x) < 1e-12)
    assert.ok(Math.abs(point.y) < 1e-12)
    assert.equal(point.visible, true)
  })

  it('marks the opposite hemisphere as not visible', () => {
    const point = projectOrthographic(0, -122, 0, 58)

    assert.equal(point.visible, false)
  })

  it('moves east on the x axis and north on the y axis', () => {
    const west = projectOrthographic(0, 40, 0, 58)
    const east = projectOrthographic(0, 76, 0, 58)
    const north = projectOrthographic(20, 58, 0, 58)

    assert.ok(east.x > west.x)
    assert.ok(north.y > 0)
  })

  it('keeps visible points inside the unit disc', () => {
    for (const [latitude, longitude] of [
      [6.45, 3.39],
      [14.6, 120.98],
      [23.81, 90.41],
    ] as const) {
      const point = projectOrthographic(latitude, longitude, 12, 58)

      assert.equal(point.visible, true)
      assert.ok(Math.hypot(point.x, point.y) <= 1)
    }
  })
})
