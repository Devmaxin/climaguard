import { Component, Suspense, lazy, useState, type ReactNode } from 'react'

import type { SavedLocation } from '@/lib/account/account-api'
import { supportsWebGL2 } from '@/lib/geo/webgl'
import { useTheme } from '@/hooks/use-theme'
import type { CityKey } from '@/lib/supabase/database.types'
import { StaticLocationMap } from '@/features/app/dashboard/static-location-map'

const LazyLocationMap = lazy(() =>
  import('@/features/app/dashboard/location-map-canvas').then((module) => ({
    default: module.LocationMapCanvas,
  })),
)

type LocationMapProps = {
  locations: SavedLocation[]
  selectedKey: CityKey | null
  primaryKey: CityKey | null
  onSelect: (key: CityKey) => void
}

type MapErrorBoundaryProps = {
  fallback: ReactNode
  children: ReactNode
}

type MapErrorBoundaryState = {
  failed: boolean
}

/** A render failure inside MapLibre must not take the dashboard down. */
class MapErrorBoundary extends Component<MapErrorBoundaryProps, MapErrorBoundaryState> {
  state: MapErrorBoundaryState = { failed: false }

  static getDerivedStateFromError(): MapErrorBoundaryState {
    return { failed: true }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

/**
 * Loads MapLibre only after the dashboard has mounted, after WebGL2 has been
 * confirmed, and in its own chunk. Every unavailable path falls back to the
 * dependency-free locator with the same locations and selection.
 */
function LocationMap({ locations, selectedKey, primaryKey, onSelect }: LocationMapProps) {
  const { theme } = useTheme()
  const [hasWebGL2] = useState(supportsWebGL2)
  const [mode, setMode] = useState<'interactive' | 'static'>(() =>
    hasWebGL2 ? 'interactive' : 'static',
  )
  const [fallbackNote, setFallbackNote] = useState<string | null>(() =>
    hasWebGL2 ? null : 'This browser cannot draw the interactive map, so a locator is shown.',
  )

  const fallback = (
    <div className="relative size-full">
      <StaticLocationMap
        locations={locations}
        selectedKey={selectedKey}
        onSelect={onSelect}
        className="size-full rounded-none border-0"
      />
      {fallbackNote ? (
        <p
          className="pointer-events-none absolute left-2 top-2 z-20 rounded-full border border-hairline bg-surface/90 px-2 py-1 text-[0.6rem] uppercase tracking-[0.12em] text-haze backdrop-blur-sm"
          role="status"
          title={fallbackNote}
        >
          Locator mode
        </p>
      ) : null}
    </div>
  )

  if (mode !== 'interactive') return fallback

  return (
    <MapErrorBoundary fallback={fallback}>
      <Suspense
        fallback={
          <StaticLocationMap
            locations={locations}
            selectedKey={selectedKey}
            onSelect={onSelect}
            className="size-full rounded-none border-0"
          />
        }
      >
        <LazyLocationMap
          locations={locations}
          selectedKey={selectedKey}
          primaryKey={primaryKey}
          onSelect={onSelect}
          theme={theme}
          onFailure={(message) => {
            setFallbackNote(message)
            setMode('static')
          }}
        />
      </Suspense>
    </MapErrorBoundary>
  )
}

export { LocationMap }
