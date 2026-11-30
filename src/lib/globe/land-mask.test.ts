import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  LAND_MASK_BYTES,
  LAND_MASK_HEIGHT,
  LAND_MASK_WIDTH,
  decodeLandMask,
  isLandCell,
} from './land-mask.ts'

function cellAt(latitude: number, longitude: number): { column: number; row: number } {
  return {
    column: Math.min(LAND_MASK_WIDTH - 1, Math.max(0, Math.floor(longitude + 180))),
    row: Math.min(LAND_MASK_HEIGHT - 1, Math.max(0, Math.floor(89.5 - latitude))),
  }
}

describe('land mask', () => {
  it('decodes exactly one bit per 1° cell', () => {
    const mask = decodeLandMask()

    assert.equal(mask.length, LAND_MASK_BYTES)
    assert.equal(mask.length * 8, LAND_MASK_WIDTH * LAND_MASK_HEIGHT)
  })

  it('marks continental interiors as land', () => {
    const mask = decodeLandMask()

    for (const [latitude, longitude] of [
      [0, 20],
      [40, 90],
      [-20, 135],
      [45, -100],
    ] as const) {
      const { column, row } = cellAt(latitude, longitude)
      assert.equal(isLandCell(mask, column, row), true, `${latitude},${longitude}`)
    }
  })

  it('marks open ocean as water', () => {
    const mask = decodeLandMask()

    for (const [latitude, longitude] of [
      [0, -30],
      [-40, -140],
      [30, -160],
    ] as const) {
      const { column, row } = cellAt(latitude, longitude)
      assert.equal(isLandCell(mask, column, row), false, `${latitude},${longitude}`)
    }
  })

  it('treats out-of-range cells as water', () => {
    const mask = decodeLandMask()

    assert.equal(isLandCell(mask, -1, 0), false)
    assert.equal(isLandCell(mask, 0, -1), false)
    assert.equal(isLandCell(mask, LAND_MASK_WIDTH, 0), false)
    assert.equal(isLandCell(mask, 0, LAND_MASK_HEIGHT), false)
  })
})
