import { useId } from 'react'

import { cities } from '@/lib/cities'
import { projectOrthographic } from '@/lib/globe/projection'
import type { CityKey } from '@/lib/supabase/database.types'
import { cn } from '@/lib/utils'

const CENTER_LATITUDE = 12
const CENTER_LONGITUDE = 58

const LATITUDE_ARCS = [-45, -20, 5, 30, 55] as const

/**
 * A static, dependency-free globe for browsers without WebGL or when the
 * visitor asked to save data. It uses the same city coordinates and keeps the
 * same neutral marker language; it makes no weather claims.
 */
function GlobeFallback({
  selectedCityKey,
  onSelectCity,
}: {
  selectedCityKey: CityKey | null
  onSelectCity: (cityKey: CityKey) => void
}) {
  const gradientId = `globe-ocean-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

  const markers = cities.map((city) => {
    const point = projectOrthographic(
      city.latitude,
      city.longitude,
      CENTER_LATITUDE,
      CENTER_LONGITUDE,
    )

    return {
      city,
      left: 50 + point.x * 41,
      top: 50 - point.y * 41,
      visible: point.visible,
    }
  })

  return (
    <div className="relative size-full overflow-hidden">
      <div
        aria-hidden="true"
        className="absolute inset-[14%] rounded-full bg-cyan/10 blur-3xl"
      />

      <svg
        aria-hidden="true"
        viewBox="0 0 200 200"
        className="absolute inset-0 size-full"
      >
        <defs>
          <radialGradient id={gradientId} cx="34%" cy="28%" r="78%">
            <stop offset="0%" stopColor="#194760" />
            <stop offset="46%" stopColor="#0d2639" />
            <stop offset="100%" stopColor="#06111b" />
          </radialGradient>
          <radialGradient id={`${gradientId}-rim`} cx="50%" cy="50%" r="50%">
            <stop offset="76%" stopColor="var(--cg-cyan)" stopOpacity="0" />
            <stop offset="94%" stopColor="var(--cg-cyan)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--cg-cyan)" stopOpacity="0" />
          </radialGradient>
          <clipPath id={`${gradientId}-clip`}>
            <circle cx="100" cy="100" r="82" />
          </clipPath>
        </defs>

        <circle cx="100" cy="100" r="94" fill={`url(#${gradientId}-rim)`} />
        <circle
          cx="100"
          cy="100"
          r="82"
          fill={`url(#${gradientId})`}
          stroke="var(--cg-cyan)"
          strokeOpacity="0.32"
          strokeWidth="0.6"
        />

        <g clipPath={`url(#${gradientId}-clip)`} stroke="var(--cg-cyan)" strokeOpacity="0.13" strokeWidth="0.45">
          {LATITUDE_ARCS.map((latitude) => {
            const lat = (latitude * Math.PI) / 180
            const center = (CENTER_LATITUDE * Math.PI) / 180
            const cy = 100 - 82 * Math.cos(center) * Math.sin(lat)
            const rx = 82 * Math.cos(lat)
            const ry = 82 * Math.sin(center) * Math.cos(lat)

            return <ellipse key={latitude} cx="100" cy={cy} rx={rx} ry={ry} fill="none" />
          })}
          <line x1="100" y1="18" x2="100" y2="182" />
          <line x1="18" y1="100" x2="182" y2="100" strokeDasharray="2 6" />
        </g>

        <circle
          cx="100"
          cy="100"
          r="89"
          fill="none"
          stroke="var(--cg-cyan)"
          strokeOpacity="0.12"
          strokeWidth="0.6"
        />
      </svg>

      {markers.map(({ city, left, top, visible }) => {
        if (!visible) return null

        const selected = selectedCityKey === city.key

        return (
          <button
            key={city.key}
            type="button"
            aria-label={`Explore ${city.name} forecast`}
            aria-pressed={selected}
            onClick={() => onSelectCity(city.key)}
            className="group absolute z-10 flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-ink focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            style={{ left: `${left}%`, top: `${top}%` }}
          >
            <span
              aria-hidden="true"
              className={cn(
                'flex size-6 items-center justify-center rounded-full transition-colors',
                selected
                  ? 'bg-cyan/30 ring-2 ring-cyan/40'
                  : 'bg-cyan/15 group-hover:bg-cyan/25',
              )}
            >
              <span
                className={cn(
                  'size-1.5 rounded-full',
                  selected ? 'bg-foreground' : 'bg-cyan',
                )}
              />
            </span>
            <span
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute left-1/2 top-1/2 whitespace-nowrap rounded-full border px-2 py-1 text-[0.55rem] font-medium uppercase tracking-[0.12em] backdrop-blur-sm',
                selected
                  ? 'border-cyan/50 bg-cyan/10 text-foreground'
                  : 'border-hairline bg-surface-strong/85 text-fog',
              )}
              style={{
                transform: `${
                  left > 66
                    ? 'translate(calc(-100% - 10px), -50%)'
                    : 'translate(10px, -50%)'
                } translateY(${
                  city.key === 'metro_manila' ? 16 : city.key === 'dhaka' ? -16 : 0
                }px)`,
              }}
            >
              {city.name}
            </span>
          </button>
        )
      })}
    </div>
  )
}

export { GlobeFallback }
