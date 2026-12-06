import { useEffect, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Icon, type IconName } from '@/components/ui/Icon'
import { cn } from '@/utils/cn'

// Illustrative only: a sample day with sample numbers. Not real results.
const ROW = 56
const HOURS = ['12 PM', '1 PM', '2 PM', '3 PM', '4 PM']
const STEP_MS = 3400

const phases: Array<{ id: string; tab: string; icon: IconName }> = [
  { id: 'cancelled', tab: 'Cancelled', icon: 'x' },
  { id: 'matched', tab: 'Matched', icon: 'recovery' },
  { id: 'claimed', tab: 'Claimed', icon: 'check' },
]

function Detail({ phase }: { phase: number }) {
  if (phase === 0) {
    return (
      <div>
        <p className="eyebrow !text-danger">Step 1 · Cancellation recorded</p>
        <p className="mt-1.5 font-semibold">Zoya cancelled her 2:00 PM Hair Styling.</p>
        <p className="mt-0.5 text-sm text-muted">A recovery case opens at once. <span className="tnum font-semibold text-ink">PKR 3,000</span> is now at risk.</p>
      </div>
    )
  }
  if (phase === 1) {
    const rows = [{ n: 'Mariam', s: 90, note: 'Service +50 · fits slot +20 · prefers Ayesha +10 · high +10' }, { n: 'Hania', s: 70, note: 'Service +50 · fits slot +20' }]
    return (
      <div>
        <p className="eyebrow">Step 2 · Waitlist ranked</p>
        <ul className="mt-2 flex flex-col gap-2">
          {rows.map((r, i) => (
            <li key={r.n} className="grid grid-cols-[4.2rem_1fr_1.6rem] items-center gap-x-2 gap-y-0.5 text-sm">
              <span className="font-semibold">{r.n}</span>
              <span aria-hidden="true" className="h-1.5 bg-blush"><motion.span className={cn('block h-full', i === 0 ? 'bg-action' : 'bg-rose')} initial={{ width: 0 }} animate={{ width: `${r.s}%` }} transition={{ duration: 0.6, delay: 0.1 + i * 0.12, ease: [0.22, 0.61, 0.36, 1] }} /></span>
              <span className="tnum text-right font-semibold">{r.s}</span>
              <span className="col-span-3 text-xs text-muted">{r.note}</span>
            </li>
          ))}
        </ul>
      </div>
    )
  }
  return (
    <div>
      <p className="eyebrow !text-success">Step 3 · Slot claimed</p>
      <p className="mt-1.5 font-semibold">Mariam accepted the offer link. Booked once, never twice.</p>
      <p className="mt-0.5 text-sm text-muted"><span className="display tnum text-lg font-semibold text-ink">+PKR 3,000</span> estimated booking value recovered.</p>
    </div>
  )
}

export function HeroSchedule() {
  const reduce = useReducedMotion()
  const [phase, setPhase] = useState(reduce ? 2 : 0)
  const [paused, setPaused] = useState(false)
  const [hover, setHover] = useState(false)
  const playing = !reduce && !paused && !hover

  useEffect(() => {
    if (!playing) return
    const t = setTimeout(() => setPhase((p) => (p + 1) % 3), STEP_MS)
    return () => clearTimeout(t)
  }, [phase, playing])

  const claimed = phase === 2
  return (
    <figure
      className="relative" aria-label="Illustration: a cancelled slot is matched to the waitlist and claimed"
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
    >
      {/* Offset block behind the panel gives the hero depth without rounded gimmicks */}
      <span aria-hidden="true" className="absolute -bottom-3 -right-3 h-full w-full bg-accent" />
      <span aria-hidden="true" className="grid-lines absolute -left-6 -top-6 hidden h-32 w-32 sm:block" />
      <div className="relative border border-ink bg-surface">
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <p className="flex items-center gap-2 text-sm font-semibold"><Icon name="calendar" size={16} />Sample day · Tuesday</p>
          <span className="rounded-sm border border-line-strong px-1.5 py-px text-[0.65rem] font-semibold uppercase tracking-wider text-muted">Illustration</span>
        </div>

        <div className="relative px-4 pt-3" style={{ height: HOURS.length * ROW + 12 }} aria-hidden="true">
          {HOURS.map((h, i) => (
            <div key={h} className="absolute inset-x-4 flex items-start gap-3 border-t border-line" style={{ top: 12 + i * ROW }}>
              <span className="tnum -mt-2 w-10 shrink-0 bg-surface pr-1 text-[0.7rem] text-muted">{h}</span>
            </div>
          ))}
          {/* Other bookings */}
          <div className="absolute left-[3.75rem] right-4 border-l-4 border-line-strong bg-blush px-2.5 py-1 text-xs" style={{ top: 14, height: ROW - 4 }}>
            <p className="font-semibold">Sara · Facial</p><p className="text-muted">12:00 – 12:45 PM</p>
          </div>
          <div className="absolute left-[3.75rem] right-4 border-l-4 border-line-strong bg-blush px-2.5 py-1 text-xs" style={{ top: 12 + 3 * ROW + 2, height: ROW - 10 }}>
            <p className="font-semibold">Noor · Blow-dry</p><p className="text-muted">3:00 – 3:45 PM</p>
          </div>
          {/* The slot being recovered: two crossfading layers keep the layout perfectly still */}
          <div className="absolute left-[3.75rem] right-4" style={{ top: 12 + 2 * ROW + 2, height: ROW - 4 }}>
            <motion.div className="hatch absolute inset-0 overflow-hidden border border-dashed border-danger bg-surface px-2.5 py-1 text-xs" animate={{ opacity: claimed ? 0 : 1 }} transition={{ duration: 0.35 }}>
              <p className="font-semibold text-muted line-through">Zoya · Hair Styling</p>
              <p className="font-semibold text-danger">{phase === 1 ? 'Offer ready · 15 min' : 'Cancelled · PKR 3,000 at risk'}</p>
            </motion.div>
            <motion.div className="absolute inset-0 overflow-hidden border-l-4 border-success bg-success-soft px-2.5 py-1 text-xs" animate={{ opacity: claimed ? 1 : 0, scaleY: claimed ? 1 : 0.9 }} style={{ originY: 0 }} transition={{ duration: 0.4, ease: [0.22, 0.61, 0.36, 1] }}>
              <p className="flex items-center gap-1 font-semibold"><Icon name="check" size={13} strokeWidth={3} className="text-success" />Mariam · Hair Styling</p>
              <p className="text-success">Refilled · PKR 3,000</p>
            </motion.div>
          </div>
        </div>

        <div className="min-h-[7.75rem] border-t border-line bg-porcelain px-4 py-3" aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={phase} initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={reduce ? undefined : { opacity: 0, y: -4 }} transition={{ duration: 0.22 }}>
              <Detail phase={phase} />
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="flex items-stretch border-t border-ink">
          {phases.map((p, i) => (
            <button
              key={p.id} type="button" aria-pressed={phase === i} onClick={() => { setPhase(i) }}
              className={cn('relative flex min-h-11 flex-1 items-center justify-center gap-1.5 border-r border-line text-sm font-semibold transition-colors last:border-r-0', phase === i ? 'bg-ink text-porcelain' : 'text-muted hover:bg-blush hover:text-ink')}
            >
              <Icon name={p.icon} size={15} />{p.tab}
              {phase === i && playing ? <motion.span key={`${phase}-bar`} className="absolute bottom-0 left-0 h-0.5 bg-accent" initial={{ width: 0 }} animate={{ width: '100%' }} transition={{ duration: STEP_MS / 1000, ease: 'linear' }} /> : null}
            </button>
          ))}
          {!reduce ? (
            <button type="button" aria-label={paused ? 'Play animation' : 'Pause animation'} aria-pressed={paused} onClick={() => setPaused((v) => !v)}
              className="flex w-11 items-center justify-center border-l border-ink text-muted transition-colors hover:bg-blush hover:text-ink"><Icon name={paused ? 'play' : 'pause'} size={14} /></button>
          ) : null}
        </div>
      </div>
      <figcaption className="relative mt-5 text-xs text-muted">Sample names and numbers for illustration. Not real results.</figcaption>
    </figure>
  )
}
