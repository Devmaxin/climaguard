import {
  Component,
  Suspense,
  lazy,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { CityForecastPanel } from '@/features/home/globe/city-forecast-panel'
import { cities } from '@/lib/cities'
import { supportsWebGL2 } from '@/lib/geo/webgl'
import type { CityKey } from '@/lib/supabase/database.types'
import { cn } from '@/lib/utils'
import { GlobeFallback } from '@/features/home/globe/globe-fallback'

const LazyGlobeCanvas = lazy(() =>
  import('@/features/home/globe/globe-canvas').then((module) => ({
    default: module.GlobeCanvas,
  })),
)

type NetworkInformation = {
  saveData?: boolean
  effectiveType?: string
}

function staticReason(): string | null {
  if (!supportsWebGL2()) {
    return 'This browser cannot draw the interactive globe, so a static view of the three launch cities is shown.'
  }

  const connection = (navigator as Navigator & { connection?: NetworkInformation }).connection

  if (connection?.saveData) {
    return 'Data-saving mode is on, so a static view of the three launch cities is shown.'
  }

  if (connection?.effectiveType && /(^|-)2g$/.test(connection.effectiveType)) {
    return 'This connection is slow, so a static view of the three launch cities is shown.'
  }

  if (window.matchMedia('(prefers-reduced-data: reduce)').matches) {
    return 'Reduced-data mode is on, so a static view of the three launch cities is shown.'
  }

  return null
}

type GlobeErrorBoundaryProps = {
  fallback: ReactNode
  onError: () => void
  children: ReactNode
}

type GlobeErrorBoundaryState = {
  failed: boolean
}

class GlobeErrorBoundary extends Component<
  GlobeErrorBoundaryProps,
  GlobeErrorBoundaryState
> {
  state: GlobeErrorBoundaryState = { failed: false }

  static getDerivedStateFromError(): GlobeErrorBoundaryState {
    return { failed: true }
  }

  componentDidCatch() {
    this.props.onError()
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

/**
 * Loads Three.js in its own chunk and falls back to a static globe whenever
 * the interactive view cannot run. The figure stays readable either way.
 */
function Globe({ className }: { className?: string }) {
  const [reason] = useState(staticReason)
  const [mode, setMode] = useState<'interactive' | 'static'>(() =>
    reason ? 'static' : 'interactive',
  )
  const [note, setNote] = useState<string | null>(reason)
  const [selectedCityKey, setSelectedCityKey] = useState<CityKey | null>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  // Browsers without IntersectionObserver load immediately; everyone else
  // keeps the static globe until the canvas is close to the viewport.
  const [shouldLoad, setShouldLoad] = useState(
    () => typeof window === 'undefined' || !('IntersectionObserver' in window),
  )

  useEffect(() => {
    if (mode !== 'interactive' || shouldLoad) return

    const frame = frameRef.current
    if (!frame) return

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return
        setShouldLoad(true)
        observer.disconnect()
      },
      { rootMargin: '320px 0px' },
    )

    observer.observe(frame)
    return () => observer.disconnect()
  }, [mode, shouldLoad])

  const fallback = (
    <GlobeFallback
      selectedCityKey={selectedCityKey}
      onSelectCity={setSelectedCityKey}
    />
  )

  return (
    <figure className={cn('relative', className)}>
      <div
        ref={frameRef}
        role="group"
        aria-label="Interactive globe of ClimaGuard's three launch cities"
        aria-describedby="globe-city-hint"
        className="relative aspect-square overflow-hidden rounded-[2rem] border border-hairline bg-[radial-gradient(circle_at_50%_44%,rgba(53,198,217,0.13),transparent_62%)] shadow-[0_40px_120px_-50px_rgba(53,198,217,0.45)]"
      >
        {mode === 'interactive' && shouldLoad ? (
          <GlobeErrorBoundary
            fallback={fallback}
            onError={() => {
              setNote('The interactive globe could not load, so a static view is shown.')
              setMode('static')
            }}
          >
            <Suspense fallback={fallback}>
              <LazyGlobeCanvas
                selectedCityKey={selectedCityKey}
                onSelectCity={setSelectedCityKey}
                onFailure={(message) => {
                  setNote(message)
                  setMode('static')
                }}
              />
            </Suspense>
          </GlobeErrorBoundary>
        ) : (
          fallback
        )}
      </div>

      {note ? (
        <p className="mt-3 text-xs leading-relaxed text-haze" role="status">
          {note}
        </p>
      ) : null}

      <div className="mt-3">
        <p id="globe-city-hint" className="text-[0.62rem] uppercase tracking-[0.14em] text-haze">
          Select a city for its stored forecast
        </p>
        <div
          role="group"
          aria-label="Launch cities"
          className="mt-2 grid grid-cols-3 gap-1.5 rounded-2xl border border-hairline bg-surface/75 p-1.5 backdrop-blur-sm"
        >
          {cities.map((city) => {
            const selected = selectedCityKey === city.key

            return (
              <button
                key={city.key}
                type="button"
                aria-pressed={selected}
                onClick={() => setSelectedCityKey(city.key)}
                className={cn(
                  'rounded-xl px-1.5 py-2 text-[0.68rem] font-medium leading-tight transition-colors sm:text-xs',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-ink focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                  selected
                    ? 'bg-cyan/15 text-foreground ring-1 ring-inset ring-cyan/40'
                    : 'text-fog hover:bg-veil hover:text-foreground',
                )}
              >
                {city.name}
              </button>
            )
          })}
        </div>
      </div>

      {selectedCityKey ? (
        <CityForecastPanel key={selectedCityKey} cityKey={selectedCityKey} />
      ) : null}
    </figure>
  )
}

export { Globe }
