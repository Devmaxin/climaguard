import { Loader2, MapPin } from 'lucide-react'
import { useState } from 'react'

import { AccountError, type SavedLocation } from '@/lib/account/account-api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cityByKey } from '@/lib/cities'
import { useAccount } from '@/hooks/use-account'
import type { CityKey } from '@/lib/supabase/database.types'
import { LocationMap } from '@/features/app/dashboard/location-map'

type LocationMapPanelProps = {
  locations: SavedLocation[]
  primaryLocation: SavedLocation | null
}

/**
 * The geographic view of the locations already saved on the account. It adds
 * no places, and a marker's colour says which location is primary — never how
 * risky that place is.
 */
function LocationMapPanel({ locations, primaryLocation }: LocationMapPanelProps) {
  const { setPrimary } = useAccount()
  const [selectedKey, setSelectedKey] = useState<CityKey | null>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [changingPrimary, setChangingPrimary] = useState(false)
  const [changeError, setChangeError] = useState<string | null>(null)

  const selectedLocation =
    locations.find((location) => location.city_key === selectedKey) ?? primaryLocation
  const selectedCity = selectedLocation ? cityByKey.get(selectedLocation.city_key) : null
  const primaryCity = primaryLocation ? cityByKey.get(primaryLocation.city_key) : null

  function selectLocation(key: CityKey) {
    setSelectedKey(key)
    setConfirmingId(null)
    setChangeError(null)
  }

  async function confirmMakePrimary() {
    if (!selectedLocation || changingPrimary) return

    setChangingPrimary(true)
    setChangeError(null)

    try {
      await setPrimary(selectedLocation.id)
      setConfirmingId(null)
    } catch (error) {
      setChangeError(
        error instanceof AccountError
          ? error.message
          : 'The primary location could not be changed. Check your connection and try again.',
      )
    } finally {
      setChangingPrimary(false)
    }
  }

  return (
    <section
      aria-labelledby="location-map-heading"
      className="mt-6 rounded-3xl border border-hairline bg-surface p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <p className="eyebrow flex items-center gap-1.5">
            <MapPin aria-hidden="true" className="size-3.5" />
            Your locations
          </p>
          <h2
            id="location-map-heading"
            className="mt-2 font-display text-lg font-semibold tracking-[-0.02em] text-foreground"
          >
            The places you follow
          </h2>
        </div>
        <Badge variant="outline">
          {locations.length} {locations.length === 1 ? 'saved location' : 'saved locations'}
        </Badge>
      </div>

      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-fog">
        Markers show locations saved to your account. The primary location is highlighted; no
        marker colour represents risk.
      </p>

      <div className="relative mt-4 aspect-[720/340] min-h-[220px] overflow-hidden rounded-2xl border border-hairline bg-surface-strong sm:min-h-0">
        <LocationMap
          locations={locations}
          selectedKey={selectedLocation?.city_key ?? null}
          primaryKey={primaryLocation?.city_key ?? null}
          onSelect={selectLocation}
        />
      </div>

      <p className="sr-only" aria-live="polite">
        {selectedCity
          ? `Selected ${selectedCity.name}, ${
              selectedLocation?.is_primary ? 'primary location' : 'saved location'
            }.`
          : ''}
      </p>

      {selectedCity && selectedLocation ? (
        <div className="mt-4 rounded-2xl border border-hairline bg-veil px-4 py-4">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div>
              <p className="eyebrow">Selected location</p>
              <h3 className="mt-1.5 font-display text-base font-semibold text-foreground">
                {selectedCity.name}
              </h3>
              <p className="mt-0.5 text-xs text-haze">
                {selectedCity.country} · {selectedCity.region}
              </p>
            </div>
            <Badge variant={selectedLocation.is_primary ? 'signal' : 'outline'}>
              {selectedLocation.is_primary ? 'Primary location' : 'Saved location'}
            </Badge>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-fog">{selectedCity.summary}</p>

          <p className="mt-3 text-xs leading-relaxed text-haze">
            {selectedLocation.is_primary
              ? 'The Daily Brief below is assessed for this city.'
              : `This marker is a location, not a risk assessment. The Daily Brief below remains for ${
                  primaryCity?.name ?? 'your primary location'
                }.`}
          </p>

          {!selectedLocation.is_primary ? (
            <div className="mt-4 border-t border-hairline pt-4">
              {confirmingId === selectedLocation.id ? (
                <div role="group" aria-label="Confirm primary location">
                  <p className="text-sm leading-relaxed text-foreground">
                    Make {selectedCity.name} your primary location?
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-fog">
                    The Daily Brief and forecast below will be assessed for this city. This
                    changes which city is assessed, not how it is classified.
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="signal"
                      disabled={changingPrimary}
                      onClick={confirmMakePrimary}
                    >
                      {changingPrimary ? (
                        <Loader2 aria-hidden="true" className="animate-spin" />
                      ) : null}
                      {changingPrimary ? 'Changing…' : 'Confirm primary'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={changingPrimary}
                      onClick={() => setConfirmingId(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setConfirmingId(selectedLocation.id)
                    setChangeError(null)
                  }}
                >
                  Make primary
                </Button>
              )}

              {changeError ? (
                <p className="mt-3 text-xs leading-relaxed text-danger-ink" role="alert">
                  {changeError}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

export { LocationMapPanel }
