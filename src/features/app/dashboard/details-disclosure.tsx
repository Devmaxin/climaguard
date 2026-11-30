import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

type DetailsDisclosureProps = {
  title: string
  description?: string
  children: ReactNode
  className?: string
}

/** A native disclosure so technical detail stays available but out of the way. */
function DetailsDisclosure({
  title,
  description,
  children,
  className,
}: DetailsDisclosureProps) {
  return (
    <details
      className={cn(
        'group rounded-2xl border border-hairline bg-surface [&::-webkit-details-marker]:hidden',
        className,
      )}
    >
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-ink [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          {title}
          {description ? (
            <span className="mt-0.5 block text-xs font-normal leading-relaxed text-fog">
              {description}
            </span>
          ) : null}
        </span>
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 text-haze transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="border-t border-hairline px-4 py-4">{children}</div>
    </details>
  )
}

export { DetailsDisclosure }
