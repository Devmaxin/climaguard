import { MousePointer2, Wind } from 'lucide-react'

import { Globe } from '@/features/home/globe/globe'

/**
 * The hero's globe is a location view, not a live hazard map. Its three
 * markers are the launch cities; the caption repeats the product's current
 * hazard scope so the visual never overclaims.
 */
function HeroVisual() {
  return (
    <div className="relative mx-auto w-full max-w-[34rem] animate-rise [animation-delay:160ms] motion-reduce:animate-none">
      <Globe />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl border border-hairline bg-surface/80 px-4 py-3 backdrop-blur-sm">
        <span className="inline-flex items-center gap-2 text-[0.62rem] font-medium uppercase tracking-[0.14em] text-fog">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-cyan" />
          Three launch cities
        </span>
        <span className="inline-flex items-center gap-2 text-[0.62rem] font-medium uppercase tracking-[0.14em] text-haze">
          <Wind aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
          Wind risk only · other hazards not assessed
        </span>
      </div>

      <p className="mt-3 flex items-center gap-2 text-[0.6rem] uppercase tracking-[0.16em] text-haze">
        <MousePointer2 aria-hidden="true" className="size-3" strokeWidth={1.75} />
        Select a city to explore its stored forecast
      </p>
    </div>
  )
}

export { HeroVisual }
