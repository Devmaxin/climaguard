import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { cities, cityByKey } from './cities.ts'

describe('launch city coordinates', () => {
  it('pins the exact points the climate ingestion samples', () => {
    assert.deepEqual(
      cities.map(({ key, latitude, longitude }) => ({ key, latitude, longitude })),
      [
        { key: 'lagos', latitude: 6.45, longitude: 3.39 },
        { key: 'metro_manila', latitude: 14.6, longitude: 120.98 },
        { key: 'dhaka', latitude: 23.81, longitude: 90.41 },
      ],
    )
  })

  it('resolves each selectable launch city and no others', () => {
    assert.deepEqual(
      [...cityByKey.keys()],
      ['lagos', 'metro_manila', 'dhaka'],
    )
    assert.equal(cityByKey.get('lagos')?.name, 'Lagos')
    assert.equal(cityByKey.get('metro_manila')?.name, 'Metro Manila')
    assert.equal(cityByKey.get('dhaka')?.name, 'Dhaka')
    assert.equal(cityByKey.get('unknown' as never), undefined)
  })

  it('keeps every launch city inside the locator map bounds', () => {
    for (const city of cities) {
      assert.ok(
        city.latitude >= -90 && city.latitude <= 90,
        `${city.key} has an invalid latitude`,
      )
      assert.ok(
        city.longitude >= -180 && city.longitude <= 180,
        `${city.key} has an invalid longitude`,
      )
    }
  })
})
