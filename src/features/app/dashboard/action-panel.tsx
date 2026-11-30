import { ArrowRight } from 'lucide-react'

import { cn } from '@/lib/utils'

type ActionPanelProps = {
  actions: string[]
  className?: string
}

/** The practical steps the assessment supports, with the first one leading. */
function ActionPanel({ actions, className }: ActionPanelProps) {
  if (actions.length === 0) return null

  const [primary, ...secondary] = actions.slice(0, 3)

  return (
    <section
      aria-labelledby="action-panel-heading"
      className={cn('rounded-3xl border border-cyan/30 bg-surface p-5 sm:p-6', className)}
    >
      <h2
        id="action-panel-heading"
        className="font-display text-lg font-semibold tracking-[-0.02em] text-foreground"
      >
        What to do
      </h2>

      <div className="mt-4 flex items-start gap-3 rounded-2xl border border-cyan/30 bg-cyan/[0.08] px-3.5 py-3.5">
        <span
          aria-hidden="true"
          className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-cyan text-xs font-semibold text-on-accent"
        >
          1
        </span>
        <p className="text-base font-medium leading-relaxed text-foreground">{primary}</p>
      </div>

      {secondary.length > 0 ? (
        <ul className="mt-3 grid gap-2">
          {secondary.map((action, index) => (
            <li
              key={action}
              className="flex items-start gap-3 rounded-2xl border border-hairline bg-veil px-3.5 py-3"
            >
              <span
                aria-hidden="true"
                className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-hairline text-xs font-semibold text-fog"
              >
                {index + 2}
              </span>
              <p className="text-sm leading-relaxed text-fog">{action}</p>
            </li>
          ))}
        </ul>
      ) : null}

      <p className="mt-4 flex items-center gap-1.5 text-xs leading-relaxed text-haze">
        <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
        Actions come from the same stored forecast as the verdict.
      </p>
    </section>
  )
}

export { ActionPanel }
