import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  buildCityForecastView,
  compassDirection,
  forecastPanelState,
  sourceLabel,
} from './city-forecast.ts'
import { isStale } from './freshness.ts'
import type { ClimateSnapshot } from './climate-api.ts'

const NOW = Date.parse('2026-11-25T12:00:00.000Z')
const REFERENCE = '2026-11-25T06:00:00.000Z'

function point(
  variable: 'wind_speed' | 'wind_direction',
  value: number,
  validTime: string,
  unit: 'kmh' | 'deg' = variable === 'wind_speed' ? 'kmh' : 'deg',
) {
  return { variable, unit, value, validTime, forecastStep: 3 }
}

function snapshot(overrides: Partial<ClimateSnapshot> = {}): ClimateSnapshot {
  return {
    cityKey: 'lagos',
    referenceTime: REFERENCE,
    fetchedAt: '2026-11-25T07:10:00.000Z',
    source: 'ecmwf-opendata',
    licence: 'CC BY 4.0',
    points: [
      point('wind_speed', 14, '2026-11-25T09:00:00.000Z'),
      point('wind_speed', 22, '2026-11-25T15:00:00.000Z'),
      point('wind_direction', 45, '2026-11-25T09:00:00.000Z'),
      point('wind_direction', 90, '2026-11-25T15:00:00.000Z'),
    ],
    ...overrides,
  }
}

describe('city forecast mapping', () => {
  it('maps the closest wind values and their units', () => {
    const view = buildCityForecastView('lagos', snapshot(), NOW)

    assert.equal(view.city.name, 'Lagos')
    assert.equal(view.wind?.speed.value, 14)
    assert.equal(view.wind?.speed.unit, 'km/h')
    assert.equal(view.wind?.speed.validTime, '2026-11-25T09:00:00.000Z')
    assert.equal(view.wind?.direction?.compass, 'NE')
    assert.equal(view.wind?.direction?.degrees, 45)
    assert.equal(view.source, 'ecmwf-opendata')
    assert.equal(view.licence, 'CC BY 4.0')
  })

  it('returns null wind data instead of inventing missing values', () => {
    const view = buildCityForecastView(
      'lagos',
      snapshot({
        points: [point('wind_direction', 180, '2026-11-25T09:00:00.000Z')],
      }),
      NOW,
    )

    assert.equal(view.wind, null)
  })

  it('ignores a malformed wind timestamp', () => {
    const view = buildCityForecastView(
      'lagos',
      snapshot({
        points: [point('wind_speed', 30, 'not-a-timestamp')],
      }),
      NOW,
    )

    assert.equal(view.wind, null)
  })

  it('marks a run stale from its reference time and reports its age', () => {
    const view = buildCityForecastView(
      'lagos',
      snapshot({ referenceTime: '2026-11-24T16:00:00.000Z' }),
      NOW,
    )

    assert.equal(view.stale, true)
    assert.equal(view.age, '20 h')
  })

  it('keeps a recent run current', () => {
    const view = buildCityForecastView('lagos', snapshot(), NOW)

    assert.equal(view.stale, false)
    assert.equal(view.age, '6 h')
  })

  it('treats an unreadable reference as stale with no age', () => {
    const view = buildCityForecastView(
      'lagos',
      snapshot({ referenceTime: 'not-a-timestamp' }),
      NOW,
    )

    assert.equal(view.stale, true)
    assert.equal(view.age, null)
    assert.equal(isStale('not-a-timestamp', NOW), true)
  })
})

describe('forecast labels', () => {
  it('maps compass degrees to a stable direction label', () => {
    assert.equal(compassDirection(0), 'N')
    assert.equal(compassDirection(45), 'NE')
    assert.equal(compassDirection(200), 'SSW')
    assert.equal(compassDirection(359), 'N')
    assert.equal(compassDirection(Number.NaN), null)
  })

  it('humanises known source metadata without inventing an unknown one', () => {
    assert.equal(sourceLabel('ecmwf-opendata'), 'ECMWF Open Data')
    assert.equal(sourceLabel('  '), 'Source not stated')
    assert.equal(sourceLabel('custom-source'), 'custom-source')
  })
})

describe('forecast panel states', () => {
  it('stays idle until a city is selected', () => {
    assert.deepEqual(forecastPanelState(null, { kind: 'loading' }, NOW), {
      kind: 'idle',
    })
  })

  it('shows loading separately from empty', () => {
    assert.deepEqual(forecastPanelState('lagos', { kind: 'loading' }, NOW), {
      kind: 'loading',
    })

    assert.deepEqual(
      forecastPanelState('lagos', { kind: 'loaded', snapshot: null }, NOW),
      { kind: 'empty' },
    )
  })

  it('maps fetch failures to an error state with a useful message', () => {
    assert.deepEqual(
      forecastPanelState(
        'lagos',
        { kind: 'error', message: 'Forecast data could not be loaded.' },
        NOW,
      ),
      { kind: 'error', message: 'Forecast data could not be loaded.' },
    )

    assert.deepEqual(forecastPanelState('lagos', { kind: 'error', message: ' ' }, NOW), {
      kind: 'error',
      message: 'Forecast data could not be loaded.',
    })
  })

  it('maps a loaded snapshot to a ready view for only the selected city', () => {
    const state = forecastPanelState(
      'metro_manila',
      { kind: 'loaded', snapshot: snapshot({ cityKey: 'metro_manila' }) },
      NOW,
    )

    assert.equal(state.kind, 'ready')
    assert.equal(state.kind === 'ready' ? state.view.city.key : null, 'metro_manila')
  })
})
