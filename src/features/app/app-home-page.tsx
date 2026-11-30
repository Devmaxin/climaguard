import { Building2, Home, Loader2, LogOut, MapPin } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { Container } from '@/components/layout/container'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { cityByKey } from '@/lib/cities'
import type { HazardInterest } from '@/lib/supabase/database.types'
import { useAccount } from '@/hooks/use-account'
import { useAuth } from '@/hooks/use-auth'
import { useDocumentTitle } from '@/hooks/use-document-title'
import { ClimateForecastCard } from '@/features/app/climate-forecast-card'
import { DailyBriefCard } from '@/features/app/daily-brief-card'
import { DetailsDisclosure } from '@/features/app/dashboard/details-disclosure'
import { LocationMapPanel } from '@/features/app/dashboard/location-map-panel'

const hazardLabels: Record<HazardInterest, string> = {
  flood: 'Flood',
  heat: 'Heat',
  storm: 'Wind and storms',
  air_quality: 'Air quality',
  drought: 'Drought',
  coastal: 'Coastal risks',
}

const digestLabels = {
  daily: 'Daily digest',
  weekly: 'Weekly digest',
  off: 'No digest',
} as const

function AppHomePage() {
  const { session, signOut } = useAuth()
  const { profile, preferences, locations } = useAccount()
  const navigate = useNavigate()
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const displayName = profile?.display_name?.trim() || null
  const isBusiness = profile?.user_mode === 'business'
  const primaryLocation = locations.find((location) => location.is_primary) ?? locations[0] ?? null
  const primaryCity = primaryLocation ? cityByKey.get(primaryLocation.city_key) : null
  const hazards = preferences?.hazard_interests ?? []
  const otherLocations = locations.filter((location) => location.id !== primaryLocation?.id)

  useDocumentTitle(primaryCity ? `Today in ${primaryCity.name}` : 'Your dashboard')

  async function handleSignOut() {
    if (signingOut) return

    setSigningOut(true)
    setError(null)

    const result = await signOut()

    if (result.error) {
      setError(result.error)
      setSigningOut(false)
      return
    }

    navigate('/login', { replace: true })
  }

  return (
    <Container className="py-8 sm:py-12">
      <div className="mx-auto w-full max-w-4xl">
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <p className="eyebrow flex items-center gap-1.5">
              <MapPin aria-hidden="true" className="size-3.5" />
              Primary location
            </p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl">
              {primaryCity ? primaryCity.name : 'Your dashboard'}
            </h1>
            {primaryCity ? (
              <p className="mt-1 text-sm text-haze">
                {primaryCity.country} · {primaryCity.region}
              </p>
            ) : null}

            {otherLocations.length > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="text-xs uppercase tracking-[0.12em] text-haze">
                  Also monitoring
                </span>
                {otherLocations.map((location) => (
                  <span
                    key={location.id}
                    className="rounded-full border border-hairline bg-veil px-2.5 py-1 text-xs text-fog"
                  >
                    {cityByKey.get(location.city_key)?.name ?? location.label}
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={isBusiness ? 'signal' : 'default'}>
              {isBusiness ? (
                <Building2 aria-hidden="true" className="size-3.5" />
              ) : (
                <Home aria-hidden="true" className="size-3.5" />
              )}
              {isBusiness ? 'Business' : 'Personal'}
            </Badge>
            {profile?.onboarding_completed ? <Badge variant="outline">Setup complete</Badge> : null}
          </div>
        </header>

        {locations.length > 0 ? (
          <LocationMapPanel locations={locations} primaryLocation={primaryLocation} />
        ) : null}

        {primaryLocation && primaryCity ? (
          <>
            <DailyBriefCard cityKey={primaryLocation.city_key} />
            <ClimateForecastCard cityKey={primaryLocation.city_key} cityName={primaryCity.name} />
          </>
        ) : (
          <Card className="mt-6 rounded-3xl p-6">
            <h2 className="font-display text-lg font-semibold text-foreground">
              No location selected
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-fog">
              A location is needed before ClimaGuard can show a forecast or a daily brief.
            </p>
          </Card>
        )}

        <DetailsDisclosure
          className="mt-6"
          title="Your account and preferences"
          description="Name, locations, hazards and update settings"
        >
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-[0.12em] text-haze">Name</dt>
              <dd className="mt-1 text-sm text-fog">{displayName ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-[0.12em] text-haze">Email</dt>
              <dd className="mt-1 break-words text-sm text-fog">
                {session?.user.email ?? 'No email on this account'}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-[0.12em] text-haze">Locations</dt>
              <dd className="mt-1 flex flex-wrap gap-1.5">
                {locations.length === 0 ? (
                  <span className="text-sm text-fog">None</span>
                ) : (
                  locations.map((location) => (
                    <span
                      key={location.id}
                      className="rounded-full border border-hairline bg-veil px-2.5 py-1 text-xs text-fog"
                    >
                      {cityByKey.get(location.city_key)?.name ?? location.label}
                      {location.is_primary ? ' · primary' : ''}
                    </span>
                  ))
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-[0.12em] text-haze">Hazards</dt>
              <dd className="mt-1 flex flex-wrap gap-1.5">
                {hazards.length === 0 ? (
                  <span className="text-sm text-fog">None selected</span>
                ) : (
                  hazards.map((hazard) => (
                    <span
                      key={hazard}
                      className="rounded-full border border-hairline bg-veil px-2.5 py-1 text-xs text-fog"
                    >
                      {hazardLabels[hazard]}
                    </span>
                  ))
                )}
              </dd>
              <p className="mt-2 text-xs leading-relaxed text-haze">
                Wind risk is the only hazard assessed today. Other interests are saved for future
                coverage and shown as not yet assessed on the dashboard.
              </p>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs uppercase tracking-[0.12em] text-haze">Updates</dt>
              <dd className="mt-1 text-sm text-fog">
                {preferences ? digestLabels[preferences.digest_frequency] : 'Not configured'}
                {preferences
                  ? ` · ${
                      [
                        preferences.notify_in_app ? 'In-app' : null,
                        preferences.notify_email ? 'Email' : null,
                      ]
                        .filter(Boolean)
                        .join(' + ') || 'No channels'
                    }`
                  : ''}
              </dd>
              <p className="mt-1 text-xs leading-relaxed text-haze">
                Saved preferences only — alerts, digests and email delivery are not enabled yet.
              </p>
            </div>
          </dl>
        </DetailsDisclosure>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-hairline pt-6">
          <p className="text-xs text-haze">
            Forecast data from ECMWF Open Data. Wind risk only; other hazards are not assessed.
          </p>

          <Button variant="secondary" onClick={handleSignOut} disabled={signingOut}>
            {signingOut ? (
              <>
                <Loader2 aria-hidden="true" className="animate-spin" />
                Signing out…
              </>
            ) : (
              <>
                <LogOut aria-hidden="true" />
                Sign out
              </>
            )}
          </Button>
        </div>

        {error ? (
          <p role="alert" className="mt-4 text-xs text-danger-ink">
            {error}
          </p>
        ) : null}
      </div>
    </Container>
  )
}

export { AppHomePage }
