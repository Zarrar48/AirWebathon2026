import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Logo } from './Logo'

const COLD_MS = 1900          // a new app instance: hard refresh, new tab, reopened installed app
const RESUME_MS = 1300        // coming back after a long absence
const IDLE_MS = 10 * 60_000   // away (tab hidden or no interaction) for this long counts as a new session

// Welcome screen with the animated mark. It covers the app while the workspace mounts and loads underneath, so by the time it fades
// the first screen is usually ready. A hard refresh or new tab starts a fresh JS context, which is what makes it show once per instance.
// Public offer links skip it: those offers are time-limited and the customer should reach Accept immediately.
export function SplashGate({ children }: { children: ReactNode }) {
  const skip = typeof window !== 'undefined' && window.location.pathname.startsWith('/offer/')
  const [show, setShow] = useState(!skip)
  const [duration, setDuration] = useState(COLD_MS)
  const lastActive = useRef(Date.now())

  useEffect(() => {
    if (!show) return
    const t = setTimeout(() => setShow(false), duration)
    return () => clearTimeout(t)
  }, [show, duration])

  useEffect(() => {
    if (skip) return
    const touch = () => {
      const now = Date.now()
      if (now - lastActive.current > IDLE_MS && document.visibilityState !== 'hidden') { setDuration(RESUME_MS); setShow(true) }
      lastActive.current = now
    }
    // visibilitychange covers returning to a hidden tab; the others cover a tab left open and idle
    const events = ['visibilitychange', 'pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel'] as const
    for (const e of events) window.addEventListener(e, touch, { passive: true })
    document.addEventListener('visibilitychange', touch)
    return () => { for (const e of events) window.removeEventListener(e, touch); document.removeEventListener('visibilitychange', touch) }
  }, [skip])

  return (
    <>
      {children}
      <AnimatePresence>
        {show ? (
          <motion.div
            key="splash" role="status" aria-live="polite" aria-label="NafaFlow is starting" data-testid="splash"
            className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-ink px-6 text-center text-porcelain"
            initial={{ opacity: 1 }} exit={{ opacity: 0, scale: 1.03 }} transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="relative grid place-items-center">
              <span aria-hidden="true" className="nf-splash-ring" />
              <span aria-hidden="true" className="nf-splash-ring nf-splash-ring-2" />
              <Logo variant="mark" dark alt="" className="nf-splash-mark relative h-24 w-auto sm:h-28" />
            </div>
            <p className="nf-splash-word display mt-8 text-3xl font-semibold tracking-tight">NafaFlow</p>
            <p className="nf-splash-tag mt-2 text-sm text-porcelain/70">Keep your revenue flowing</p>
            <span aria-hidden="true" className="nf-splash-bar" />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  )
}
