import 'maplibre-gl/dist/maplibre-gl.css'

import * as maplibregl from 'maplibre-gl'
// MapLibre derives its worker URL from import.meta.url, which does not survive
// Vite's dependency pre-bundling. The worker is self-contained, so emitting it
// as an asset and pointing MapLibre at that URL works in dev and in the build.
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { useEffect, useRef } from 'react'

import type { SavedLocation } from '@/lib/account/account-api'
import { cityByKey } from '@/lib/cities'
import type { Theme } from '@/lib/theme-context'
import type { CityKey } from '@/lib/supabase/database.types'
import { cn } from '@/lib/utils'

type LocationMapCanvasProps = {
  locations: SavedLocation[]
  selectedKey: CityKey | null
  primaryKey: CityKey | null
  onSelect: (key: CityKey) => void
  onFailure: (message: string) => void
  theme: Theme
}

type MarkerEntry = {
  key: CityKey
  name: string
  marker: maplibregl.Marker
  element: HTMLButtonElement
  dot: HTMLSpanElement
  coordinates: [number, number]
}

const STYLE_BY_THEME: Record<Theme, string> = {
  dark: 'https://tiles.openfreemap.org/styles/dark',
  light: 'https://tiles.openfreemap.org/styles/positron',
}

const ATTRIBUTION = 'OpenFreeMap · © OpenStreetMap contributors'

maplibregl.setWorkerUrl(mapWorkerUrl)

function dotClasses(primary: boolean, selected: boolean): string {
  return cn(
    'relative flex size-3.5 items-center justify-center rounded-full border-2 transition-transform duration-200 motion-reduce:transition-none',
    primary ? 'border-lime bg-lime/15' : 'border-cyan bg-cyan/10',
    selected && 'scale-125 ring-4 ring-cyan/25',
  )
}

function popupContent(entry: MarkerEntry, primary: boolean): HTMLElement {
  const wrapper = document.createElement('div')
  wrapper.className = 'cg-map-popup'

  const name = document.createElement('p')
  name.className = 'cg-map-popup-title'
  name.textContent = entry.name

  const role = document.createElement('p')
  role.className = 'cg-map-popup-role'
  role.textContent = primary ? 'Primary location' : 'Saved location'

  const note = document.createElement('p')
  note.className = 'cg-map-popup-note'
  note.textContent = 'Location marker, not a risk assessment.'

  wrapper.append(name, role, note)

  return wrapper
}

/**
 * The interactive map. Markers are ordinary buttons so keyboard users can
 * select a location without operating the canvas. Selecting only updates local
 * state; changing the primary location happens elsewhere, behind confirmation.
 */
function LocationMapCanvas({
  locations,
  selectedKey,
  primaryKey,
  onSelect,
  onFailure,
  theme,
}: LocationMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const markersRef = useRef<MarkerEntry[]>([])
  const onSelectRef = useRef(onSelect)
  const onFailureRef = useRef(onFailure)
  const themeRef = useRef(theme)
  const selectedKeyRef = useRef(selectedKey)
  const primaryKeyRef = useRef(primaryKey)

  useEffect(() => {
    onSelectRef.current = onSelect
  }, [onSelect])

  useEffect(() => {
    onFailureRef.current = onFailure
  }, [onFailure])

  useEffect(() => {
    selectedKeyRef.current = selectedKey
    primaryKeyRef.current = primaryKey
  }, [primaryKey, selectedKey])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const initialSelected = selectedKeyRef.current
    const initialPrimary = primaryKeyRef.current

    const markers = locations.flatMap((location) => {
      const city = cityByKey.get(location.city_key)
      if (!city) return []

      const element = document.createElement('button')
      element.type = 'button'
      element.className =
        'cg-map-marker flex size-11 items-center justify-center rounded-full border-0 bg-transparent p-0'

      const dot = document.createElement('span')
      dot.className = dotClasses(location.is_primary, location.city_key === initialSelected)
      dot.setAttribute('aria-hidden', 'true')

      element.append(dot)

      return [
        {
          key: city.key,
          name: city.name,
          element,
          dot,
          coordinates: [city.longitude, city.latitude] as [number, number],
          marker: new maplibregl.Marker({ element, anchor: 'center' }),
        },
      ]
    })

    if (markers.length === 0) return

    let disposed = false
    let loaded = false
    let userInteracted = false
    let tileErrors = 0
    let loadTimer: number | undefined

    const fail = (message: string) => {
      if (disposed) return
      disposed = true
      window.clearTimeout(loadTimer)
      onFailureRef.current(message)
    }

    const map = new maplibregl.Map({
      container,
      style: STYLE_BY_THEME[themeRef.current],
      center: [50, 15],
      zoom: 1.5,
      // The three launch cities span ~118° of longitude; on a narrow phone
      // map fitting them needs a zoom below 1.
      minZoom: 0,
      maxZoom: 8,
      attributionControl: {
        compact: false,
        customAttribution: ATTRIBUTION,
      },
      cooperativeGestures: true,
      scrollZoom: false,
      dragRotate: false,
      pitchWithRotate: false,
    })

    mapRef.current = map

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')

    for (const entry of markers) {
      entry.element.setAttribute('aria-pressed', String(entry.key === initialSelected))
      entry.element.setAttribute(
        'aria-label',
        `${entry.name}, ${
          entry.key === initialPrimary ? 'primary location' : 'saved location'
        }`,
      )

      entry.element.addEventListener('click', () => {
        onSelectRef.current(entry.key)
        focusEntry(entry)
      })

      const markerPopup = new maplibregl.Popup({
        offset: 18,
        closeButton: true,
        closeOnClick: true,
        className: 'cg-map-popup-shell',
      })
      markerPopup.setDOMContent(popupContent(entry, entry.key === primaryKeyRef.current))
      entry.marker.setPopup(markerPopup)

      entry.marker.setLngLat(entry.coordinates).addTo(map)
    }

    markersRef.current = markers

    const fitToLocations = () => {
      if (markers.length === 1) {
        map.jumpTo({ center: markers[0].coordinates, zoom: 5 })
        return
      }

      const bounds = markers.reduce(
        (current, entry) => current.extend(entry.coordinates),
        new maplibregl.LngLatBounds(markers[0].coordinates, markers[0].coordinates),
      )

      map.fitBounds(bounds, { padding: 52, maxZoom: 5.5, duration: 0 })
    }

    const focusEntry = (entry: (typeof markers)[number]) => {
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      map.easeTo({
        center: entry.coordinates,
        zoom: Math.max(map.getZoom(), 4),
        duration: reducedMotion ? 0 : 500,
      })
    }

    map.on('load', () => {
      loaded = true
      window.clearTimeout(loadTimer)
      map.resize()
      fitToLocations()
    })

    map.on('error', (event) => {
      const message = event.error instanceof Error ? event.error.message : ''
      const normalized = message.toLowerCase()

      if (!loaded) {
        fail('The map style could not load, so a locator is shown instead.')
        return
      }

      if (
        normalized.includes('failed to fetch') ||
        normalized.includes('networkerror') ||
        normalized.includes('403') ||
        normalized.includes('404') ||
        normalized.includes('tile')
      ) {
        tileErrors += 1
        if (tileErrors >= 4) {
          fail('Map tiles could not be loaded, so a locator is shown instead.')
        }
      }
    })

    const canvas = map.getCanvas()
    const handleContextLost = () => {
      fail('The map lost its graphics context, so a locator is shown instead.')
    }
    canvas.addEventListener('webglcontextlost', handleContextLost)

    const markInteracted = () => {
      userInteracted = true
    }
    container.addEventListener('pointerdown', markInteracted)
    container.addEventListener('wheel', markInteracted, { passive: true })
    container.addEventListener('keydown', markInteracted)

    const resizeObserver = new ResizeObserver(() => {
      if (disposed) return
      map.resize()

      // The first layout pass can happen before the map knows its size (a
      // scrollbar appearing is enough), which would leave the initial fit
      // centred on the wrong extent. Refit as the box settles, until the
      // reader starts moving the map themselves.
      if (loaded && !userInteracted) fitToLocations()
    })
    resizeObserver.observe(container)

    loadTimer = window.setTimeout(() => {
      if (!loaded) {
        fail('The map took too long to load, so a locator is shown instead.')
      }
    }, 12_000)

    return () => {
      disposed = true
      window.clearTimeout(loadTimer)
      resizeObserver.disconnect()
      container.removeEventListener('pointerdown', markInteracted)
      container.removeEventListener('wheel', markInteracted)
      container.removeEventListener('keydown', markInteracted)
      canvas.removeEventListener('webglcontextlost', handleContextLost)
      markers.forEach((entry) => entry.marker.remove())
      map.remove()

      markersRef.current = []
      mapRef.current = null
    }
  }, [locations])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    if (themeRef.current !== theme) {
      themeRef.current = theme
      map.setStyle(STYLE_BY_THEME[theme], { diff: true })
    }
  }, [theme])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    for (const entry of markersRef.current) {
      const selected = entry.key === selectedKey
      entry.element.setAttribute('aria-pressed', String(selected))
      entry.element.setAttribute(
        'aria-label',
        `${entry.name}, ${
          entry.key === primaryKey ? 'primary location' : 'saved location'
        }`,
      )
      entry.dot.setAttribute('class', dotClasses(entry.key === primaryKey, selected))
      entry.marker
        .getPopup()
        ?.setDOMContent(popupContent(entry, entry.key === primaryKey))
    }
  }, [primaryKey, selectedKey])

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="Map of your saved locations"
      className="size-full bg-surface-strong"
    />
  )
}

export { LocationMapCanvas }
