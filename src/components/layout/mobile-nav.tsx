import { useEffect, useRef, useState } from 'react'
import { Menu, X } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'

import { wrapFocusIndex } from '@/components/layout/focus-cycle'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/use-auth'
import { isNavigationItemActive, productNavigation } from '@/lib/navigation'
import { cn } from '@/lib/utils'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

function focusableWithin(root: HTMLElement | null): HTMLElement[] {
  if (!root) return []

  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => !element.hasAttribute('disabled') && element.getAttribute('aria-hidden') !== 'true',
  )
}

function MobileNav() {
  const { status } = useAuth()
  const location = useLocation()
  const signedIn = status === 'authenticated'
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return

    const trigger = buttonRef.current
    const panel = panelRef.current
    const previousBodyOverflow = document.body.style.overflow
    const previousHtmlOverflow = document.documentElement.style.overflow

    // The panel is a disclosure, but while it covers the page it behaves
    // modally: background scrolling stops and focus stays inside it.
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'

    const firstPanelItem = focusableWithin(panel)[0]
    ;(firstPanelItem ?? panel)?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        trigger?.focus()
        return
      }

      if (event.key !== 'Tab') return

      const items = [...(trigger ? [trigger] : []), ...focusableWithin(panel)]
      if (items.length === 0) return

      const active = document.activeElement as HTMLElement | null
      const current = active ? items.indexOf(active) : -1
      const next = wrapFocusIndex(items.length, current, event.shiftKey)

      event.preventDefault()
      items[next]?.focus()
    }

    document.addEventListener('keydown', onKeyDown)

    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousBodyOverflow
      document.documentElement.style.overflow = previousHtmlOverflow

      const active = document.activeElement
      if (trigger && (active === document.body || panel?.contains(active))) {
        trigger.focus()
      }
    }
  }, [open])

  return (
    <div className="md:hidden">
      <button
        ref={buttonRef}
        type="button"
        aria-label={open ? 'Close navigation' : 'Open navigation'}
        aria-expanded={open}
        aria-controls="mobile-navigation"
        onClick={() => setOpen((current) => !current)}
        className="inline-flex size-11 items-center justify-center rounded-full border border-hairline bg-veil text-fog transition-colors hover:bg-veil-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-ink focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none"
      >
        {open ? (
          <X aria-hidden="true" className="size-4" />
        ) : (
          <Menu aria-hidden="true" className="size-4" />
        )}
      </button>

      <div
        ref={panelRef}
        id="mobile-navigation"
        hidden={!open}
        tabIndex={-1}
        className="absolute inset-x-0 top-full border-b border-hairline bg-surface-strong px-5 py-4 shadow-float backdrop-blur-xl focus:outline-none motion-reduce:transition-none"
      >
        <nav aria-label="Mobile">
          <ul className="flex flex-col gap-1">
            {productNavigation.map((item) => {
              const active = isNavigationItemActive(item, location)

              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setOpen(false)}
                    className={cn(
                      'flex min-h-11 items-center rounded-xl px-3 py-2 text-sm text-fog',
                      'transition-colors hover:bg-veil hover:text-foreground',
                      active && 'text-foreground',
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="mt-3 grid gap-2 border-t border-hairline pt-3">
          {signedIn ? (
            <Button asChild>
              <Link to="/app" onClick={() => setOpen(false)} className="min-h-11">
                Open app
              </Link>
            </Button>
          ) : (
            <>
              <Button asChild>
                <Link to="/signup" onClick={() => setOpen(false)} className="min-h-11">
                  Create account
                </Link>
              </Button>
              <Button asChild variant="secondary">
                <Link to="/login" onClick={() => setOpen(false)} className="min-h-11">
                  Sign in
                </Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export { MobileNav }
