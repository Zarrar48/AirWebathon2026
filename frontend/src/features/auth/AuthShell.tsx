import { useEffect, useState, type ReactNode } from 'react'
import { Link, Outlet } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Logo } from '@/components/brand/Logo'
import { Icon } from '@/components/ui/Icon'
import { cn } from '@/utils/cn'

const EASE = [0.22, 0.61, 0.36, 1] as const
const SLOTS = [
  { t: '10:00', name: 'Noor', what: 'Blow-dry', w: '62%' },
  { t: '11:00', name: 'Sara', what: 'Facial', w: '48%' },
  { t: '12:00', name: 'Zoya', what: 'Hair Styling', w: '78%', target: true },
  { t: '1:00', name: 'Hania', what: 'Manicure', w: '54%' },
]

// Decorative loop: book, cancel, offer, claim. Static (final state) under reduced motion.
function SlotsArt() {
  const reduce = useReducedMotion()
  const [phase, setPhase] = useState(reduce ? 3 : 0)
  useEffect(() => {
    if (reduce) return
    const t = setTimeout(() => setPhase((p) => (p + 1) % 4), phase === 0 ? 1900 : 2300)
    return () => clearTimeout(t)
  }, [phase, reduce])
  const label = ['Confirmed', 'Cancelled', 'Offer ready', 'Refilled'][phase]!
  return (
    <div aria-hidden="true" className="relative mt-10 max-w-md">
      <div className="relative border border-porcelain/25 bg-porcelain/[0.06] p-4 backdrop-blur-[1px]">
        <div className="mb-3 flex items-center justify-between text-[0.7rem] font-semibold uppercase tracking-[0.16em] text-accent/80">
          <span>Sample day</span>
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={label} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }} className={cn('px-1.5 py-px', phase === 1 ? 'bg-danger text-porcelain' : phase === 3 ? 'bg-accent text-ink' : 'border border-accent/50')}>{label}</motion.span>
          </AnimatePresence>
        </div>
        <ul className="flex flex-col gap-2.5">
          {SLOTS.map((s, i) => (
            <motion.li key={s.t} className="grid grid-cols-[2.6rem_1fr] items-center gap-3 text-xs text-accent/80" initial={reduce ? false : { opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.12, duration: 0.5, ease: EASE }}>
              <span className="tnum">{s.t}</span>
              <div className="relative h-9" style={{ width: s.w }}>
                {s.target ? (
                  <>
                    <motion.div className="absolute inset-0 flex items-center gap-2 border border-dashed border-accent/70 px-2.5 text-porcelain/80 hatch" animate={{ opacity: phase === 1 || phase === 2 ? 1 : 0 }} transition={{ duration: 0.3 }}>
                      <span className="truncate line-through decoration-accent/80">{s.name} · {s.what}</span>
                    </motion.div>
                    <motion.div className="absolute inset-0 flex items-center gap-2 border-l-4 border-accent bg-accent/25 px-2.5 text-porcelain" animate={{ opacity: phase === 0 ? 1 : 0 }} transition={{ duration: 0.3 }}>
                      <span className="truncate font-semibold">{s.name} · {s.what}</span>
                    </motion.div>
                    <motion.div className="absolute inset-0 flex items-center gap-2 border-l-4 border-success bg-accent px-2.5 text-ink" animate={{ opacity: phase === 3 ? 1 : 0 }} transition={{ duration: 0.3 }}>
                      <Icon name="check" size={13} strokeWidth={3} className="shrink-0 text-success" /><span className="truncate font-semibold">Mariam · {s.what}</span>
                    </motion.div>
                    <AnimatePresence>
                      {phase === 2 ? (
                        <motion.span key="offer" className="absolute -right-2 -top-3 flex items-center gap-1 bg-porcelain px-2 py-0.5 text-[0.65rem] font-semibold text-ink shadow-md" initial={{ opacity: 0, y: 6, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.22, ease: EASE }}>
                          <Icon name="link" size={11} />Offer link · 15 min
                        </motion.span>
                      ) : null}
                    </AnimatePresence>
                  </>
                ) : (
                  <div className="flex h-full items-center border-l-4 border-accent/50 bg-porcelain/10 px-2.5 text-porcelain/80"><span className="truncate">{s.name} · {s.what}</span></div>
                )}
              </div>
            </motion.li>
          ))}
        </ul>
        {/* A "now" line sweeps down the day */}
        {!reduce ? <motion.span className="absolute left-[3.6rem] right-4 h-px bg-accent" initial={{ top: '18%' }} animate={{ top: ['18%', '88%'] }} transition={{ duration: 7, repeat: Infinity, repeatType: 'reverse', ease: 'easeInOut' }} /> : null}
      </div>
      <p className="mt-3 text-xs text-accent/70">Illustration with sample names. Not real results.</p>
    </div>
  )
}

// Drifting squares behind the art: slow, low-contrast depth
function Drift() {
  const reduce = useReducedMotion()
  const items = [
    { s: 'size-24', pos: 'right-10 top-24', d: 9, y: 14 },
    { s: 'size-14', pos: 'left-1/3 bottom-28', d: 11, y: -12 },
    { s: 'size-10', pos: 'right-1/4 bottom-16', d: 8, y: 10 },
  ]
  return (
    <>
      {items.map((it, i) => (
        <motion.span key={i} aria-hidden="true" className={`absolute ${it.s} ${it.pos} border border-accent/30 bg-accent/[0.07]`}
          animate={reduce ? undefined : { y: [0, it.y, 0], rotate: [0, 4, 0] }} transition={{ duration: it.d, repeat: Infinity, ease: 'easeInOut' }} />
      ))}
    </>
  )
}

// Persistent layout: the brand panel stays mounted while login and register swap on the right
export function AuthLayout() {
  const reduce = useReducedMotion()
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="grain relative hidden flex-col justify-between overflow-hidden bg-ink p-12 text-porcelain lg:flex">
        <Drift />
        <motion.div initial={reduce ? false : { opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE }} className="relative">
          <Link to="/" aria-label="NafaFlow home"><Logo variant="horizontal" dark className="h-9" /></Link>
        </motion.div>
        <div className="relative">
          <motion.p className="eyebrow eyebrow-rule !text-accent" initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.15, duration: 0.5 }}>Keep your revenue flowing</motion.p>
          <motion.p className="display mt-4 max-w-md text-[2.2rem] font-semibold leading-[1.12]" initial={reduce ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25, duration: 0.6, ease: EASE }}>
            A cancellation is not a lost hour. It is a slot <em>waiting for the right person.</em>
          </motion.p>
          <SlotsArt />
        </div>
        <p className="relative text-sm text-accent/85">Turn cancellations into opportunities.</p>
      </aside>
      <main className="relative flex flex-col overflow-hidden px-5 py-8 sm:px-10">
        <div aria-hidden="true" className="grid-lines pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_top_right,black,transparent_65%)]" />
        <Link to="/" className="relative mb-8 inline-block lg:hidden" aria-label="NafaFlow home"><Logo variant="horizontal" className="h-8" /></Link>
        <Outlet />
      </main>
    </div>
  )
}
export default AuthLayout

// Right-hand card: heading, then each field rises in sequence
export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer: ReactNode }) {
  return (
    <div className="relative m-auto w-full max-w-md nf-route">
      <div className="mb-5 h-0.5 w-10 origin-left bg-action [animation:nf-rise_0.5s_var(--nf-ease-out)_both]" />
      <h1 className="display text-[2rem] font-semibold leading-tight">{title}</h1>
      <p className="mt-1.5 text-muted">{subtitle}</p>
      <div className="mt-7 border border-line bg-surface/90 p-5 shadow-sm sm:p-6 [&_form]:nf-stagger">{children}</div>
      <div className="mt-5 text-sm text-muted">{footer}</div>
    </div>
  )
}
