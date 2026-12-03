import { ArrowRight, MapPin, Sparkles, Wind, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const steps = [
  {
    icon: MapPin,
    title: 'Choose a location',
    description:
      'ClimaGuard covers three launch cities — Lagos, Metro Manila and Dhaka. Select one to explore its stored forecast and wind-risk outlook.',
  },
  {
    icon: Wind,
    title: 'Understand the wind-risk outlook',
    description:
      'The main card shows the wind verdict in plain language: what is expected, what it means for you, and what practical action to take.',
  },
  {
    icon: Sparkles,
    title: 'See the evidence',
    description:
      'Every verdict comes with the forecast source, model run age, and an optional independent check via TapeOut on X Layer.',
  },
] as const

function FirstVisitIntro({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0)
  const dialogRef = useRef<HTMLDivElement>(null)
  const previousActiveElement = useRef<HTMLElement | null>(null)
  const focusableElementsRef = useRef<HTMLElement[]>([])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }

      if (event.key !== 'Tab') return

      const focusable = focusableElementsRef.current
      if (focusable.length === 0) return

      const active = document.activeElement as HTMLElement | null
      const currentIndex = active ? focusable.indexOf(active) : -1

      if (event.shiftKey) {
        const nextIndex = currentIndex <= 0 ? focusable.length - 1 : currentIndex - 1
        focusable[nextIndex]?.focus()
        event.preventDefault()
      } else {
        const nextIndex = currentIndex >= focusable.length - 1 ? 0 : currentIndex + 1
        focusable[nextIndex]?.focus()
        event.preventDefault()
      }
    }

    document.addEventListener('keydown', handleKeyDown)

    // Capture the element that had focus before the dialog opened
    previousActiveElement.current = document.activeElement as HTMLElement

    // Focus the dialog or first focusable element
    const dialog = dialogRef.current
    if (dialog) {
      const firstFocusable = focusableElementsRef.current[0]
      ;(firstFocusable ?? dialog).focus()
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      // Restore focus to the element that had it before
      const previous = previousActiveElement.current
      if (previous && typeof previous.focus === 'function') {
        previous.focus()
      }
    }
  }, [onClose])

  // Update focusable elements when step changes
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    const selector = [
      'a[href]',
      'button:not([disabled])',
      'input:not([disabled])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])',
    ].join(',')

    focusableElementsRef.current = Array.from(
      dialog.querySelectorAll<HTMLElement>(selector)
    ).filter(
      (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true'
    )
  }, [step])

  const next = () => {
    if (step < steps.length - 1) {
      setStep((current) => current + 1)
    } else {
      onClose()
    }
  }

  const prev = () => {
    if (step > 0) {
      setStep((current) => current - 1)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade motion-reduce:animate-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="intro-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-md animate-rise rounded-3xl border border-hairline bg-surface-strong p-6 shadow-float backdrop-blur-xl motion-reduce:animate-none"
      >
        <div className="flex items-center justify-between">
          <h2 id="intro-title" className="font-display text-xl font-semibold tracking-[-0.02em] text-foreground">
            Welcome to ClimaGuard
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-haze transition-colors hover:bg-veil hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-ink"
            aria-label="Close introduction"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>

        <div className="mt-6">
          {steps.map((s, index) => (
            <div key={index} className={index === step ? 'block' : 'hidden'}>
              <div className="flex items-center gap-3">
                <span
                  className="flex shrink-0 items-center justify-center size-10 rounded-xl border border-cyan/20 bg-cyan/10 text-cyan-ink"
                >
                  <s.icon aria-hidden="true" className="size-5" strokeWidth={1.75} />
                </span>
                <div>
                  <h3 className="text-lg font-medium text-foreground">{s.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-fog">{s.description}</p>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-between">
                <div className="flex gap-1.5" role="tablist" aria-label="Introduction steps">
                  {steps.map((_, i) => (
                    <button
                      key={i}
                      type="button"
                      role="tab"
                      aria-selected={i === step}
                      aria-label={`Step ${i + 1}`}
                      className={cn(
                        'size-2 rounded-full transition-colors',
                        i === step
                          ? 'bg-cyan'
                          : 'bg-hairline hover:bg-cyan/30',
                      )}
                    />
                  ))}
                </div>

                <div className="flex gap-2">
                  {step > 0 && (
                    <Button variant="ghost" size="sm" onClick={prev}>
                      <ArrowRight aria-hidden="true" className="size-4 rotate-180" />
                      <span className="sr-only">Previous</span>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    onClick={next}
                    className={cn('min-w-[8rem]', step === steps.length - 1 && 'bg-lime')}
                  >
                    {step === steps.length - 1
                      ? 'Get started'
                      : (
                        <>
                          Next
                          <ArrowRight aria-hidden="true" className="size-4" />
                        </>
                      )}
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function FirstVisitIntroWrapper() {
  const [show, setShow] = useState(false)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    try {
      const seen = localStorage.getItem('climaguard-intro-seen')
      if (!seen) {
        setShow(true)
      }
    } catch {
      // localStorage unavailable (e.g., private browsing); show intro by default
      setShow(true)
    }
  }, [])

  const handleClose = () => {
    try {
      localStorage.setItem('climaguard-intro-seen', 'true')
    } catch {
      // Ignore localStorage errors
    }
    setShow(false)
  }

  if (!mounted) return null
  if (!show) return null

  return <FirstVisitIntro onClose={handleClose} />
}