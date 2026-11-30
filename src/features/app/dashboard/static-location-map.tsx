import { MapPin } from 'lucide-react'
import { useId } from 'react'

import type { SavedLocation } from '@/lib/account/account-api'
import { cityByKey } from '@/lib/cities'
import {
  LAUNCH_MAP_HEIGHT,
  LAUNCH_MAP_WIDTH,
  projectPoint,
} from '@/lib/geo/projection'
import type { CityKey } from '@/lib/supabase/database.types'
import { cn } from '@/lib/utils'

type StaticLocationMapProps = {
  locations: SavedLocation[]
  selectedKey: CityKey | null
  onSelect: (key: CityKey) => void
  className?: string
}

const LATITUDE_LINES = [-30, -15, 0, 15, 30, 45]
const LONGITUDE_LINES = [-20, 0, 20, 40, 60, 80, 100, 120, 140]

const REGION_LABELS = [
  { label: 'West Africa', latitude: 9, longitude: 4 },
  { label: 'South Asia', latitude: 18, longitude: 79 },
  { label: 'Southeast Asia', latitude: 7, longitude: 116 },
] as const

function toPercent(value: number, total: number): string {
  return `${(value / total) * 100}%`
}

/**
 * Dependency-free locator. It deliberately shows only a graticule and the
 * saved locations: no coastlines, hazard areas or invented readings. Marker
 * colour identifies the primary location, never risk.
 */
function StaticLocationMap({
  locations,
  selectedKey,
  onSelect,
  className,
}: StaticLocationMapProps) {
  const gradientId = `locator-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

  const markers = locations.flatMap((location) => {
    const city = cityByKey.get(location.city_key)
    if (!city) return []

    return [
      {
        location,
        city,
        point: projectPoint(city.latitude, city.longitude),
      },
    ]
  })

  if (markers.length === 0) {
    return (
      <div
        className={cn(
          'flex min-h-44 flex-col items-center justify-center gap-2 rounded-2xl border border-hairline bg-surface-strong px-6 py-10 text-center',
          className,
        )}
        role="status"
      >
        <MapPin aria-hidden="true" className="size-5 text-haze" />
        <p className="text-sm font-medium text-foreground">No saved location to map</p>
        <p className="max-w-sm text-xs leading-relaxed text-fog">
          A location is added during onboarding. Until then there is nothing to place on the map.
        </p>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'relative isolate w-full overflow-hidden rounded-2xl border border-hairline bg-surface-strong',
        className,
      )}
      style={{ aspectRatio: `${LAUNCH_MAP_WIDTH} / ${LAUNCH_MAP_HEIGHT}` }}
    >
      <svg
        aria-hidden="true"
        className="absolute inset-0 size-full"
        preserveAspectRatio="none"
        viewBox={`0 0 ${LAUNCH_MAP_WIDTH} ${LAUNCH_MAP_HEIGHT}`}
      >
        <defs>
          <radialGradient id={gradientId} cx="58%" cy="40%" r="72%">
            <stop offset="0%" stopColor="var(--cg-cyan)" stopOpacity="0.14" />
            <stop offset="58%" stopColor="var(--cg-cyan)" stopOpacity="0.03" />
            <stop offset="100%" stopColor="var(--cg-cyan)" stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width={LAUNCH_MAP_WIDTH} height={LAUNCH_MAP_HEIGHT} fill={`url(#${gradientId})`} />

        {LONGITUDE_LINES.map((longitude) => {
          const x = projectPoint(0, longitude).x
          return (
            <line
              key={`lon-${longitude}`}
              x1={x}
              x2={x}
              y1={0}
              y2={LAUNCH_MAP_HEIGHT}
              stroke="var(--cg-hairline)"
              strokeWidth="1"
            />
          )
        })}

        {LATITUDE_LINES.map((latitude) => {
          const y = projectPoint(latitude, 0).y
          const isEquator = latitude === 0
          return (
            <line
              key={`lat-${latitude}`}
              x1={0}
              x2={LAUNCH_MAP_WIDTH}
              y1={y}
              y2={y}
              stroke={isEquator ? 'var(--cg-cyan)' : 'var(--cg-hairline)'}
              strokeDasharray={isEquator ? undefined : '3 7'}
              strokeOpacity={isEquator ? 0.25 : 1}
              strokeWidth="1"
            />
          )
        })}

        <g className="hidden sm:block">
          {REGION_LABELS.map((region) => {
            const point = projectPoint(region.latitude, region.longitude)
            return (
              <text
                key={region.label}
                x={point.x}
                y={point.y}
                fill="var(--cg-haze)"
                fontFamily="var(--font-sans)"
                fontSize="10"
                letterSpacing="2"
                opacity="0.72"
                textAnchor="middle"
              >
                {region.label.toUpperCase()}
              </text>
            )
          })}
        </g>
      </svg>

      {markers.map(({ location, city, point }) => {
        const selected = selectedKey === city.key
        const primary = location.is_primary
        const labelOnLeft = point.x / LAUNCH_MAP_WIDTH > 0.76

        return (
          <button
            key={location.id}
            type="button"
            aria-label={`${city.name}, ${primary ? 'primary location' : 'saved location'}`}
            aria-pressed={selected}
            className="group absolute z-10 flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full"
            style={{
              left: toPercent(point.x, LAUNCH_MAP_WIDTH),
              top: toPercent(point.y, LAUNCH_MAP_HEIGHT),
            }}
            onClick={() => onSelect(city.key)}
          >
            <span
              aria-hidden="true"
              className={cn(
                'relative flex size-3.5 items-center justify-center rounded-full border-2 transition-transform duration-200 group-hover:scale-125 motion-reduce:transition-none',
                primary ? 'border-lime bg-lime/15' : 'border-cyan bg-cyan/10',
                selected && 'scale-125 ring-4 ring-cyan/25',
              )}
            >
              <span
                className={cn('size-1.5 rounded-full', primary ? 'bg-lime' : 'bg-cyan')}
              />
            </span>

            <span
              aria-hidden="true"
              className={cn(
                'absolute top-1/2 hidden -translate-y-1/2 whitespace-nowrap rounded-full border px-2 py-1 text-[0.65rem] font-medium leading-none sm:inline-flex',
                labelOnLeft ? 'right-full mr-1' : 'left-full ml-1',
                selected
                  ? 'border-cyan/40 bg-surface-strong text-foreground'
                  : 'border-hairline bg-surface/90 text-fog',
              )}
            >
              {city.name}
              {primary ? ' · primary' : ''}
            </span>
          </button>
        )
      })}

      <span className="pointer-events-none absolute bottom-2 left-3 rounded-full border border-hairline bg-surface/85 px-2 py-1 text-[0.6rem] uppercase tracking-[0.12em] text-haze backdrop-blur-sm">
        Schematic locator
      </span>
    </div>
  )
}

export { StaticLocationMap }
