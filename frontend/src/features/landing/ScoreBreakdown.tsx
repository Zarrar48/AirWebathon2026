import { motion, useReducedMotion } from 'motion/react'

// Mirrors the documented, deterministic ranking rule. Sample candidate, sample numbers.
const parts = [
  { label: 'Service match', why: 'Waitlisted for this exact service', pts: 50, tone: 'bg-accent' },
  { label: 'Fits the whole slot', why: 'Available window covers 2:00 to 3:00 PM', pts: 20, tone: 'bg-rose' },
  { label: 'Preferred team member', why: 'Asked for Ayesha, who owns the slot', pts: 10, tone: 'bg-porcelain' },
  { label: 'High priority', why: 'Marked high by your team', pts: 10, tone: 'bg-accent/70' },
  { label: 'Time on waitlist', why: 'Up to 10 points, one per day waiting', pts: 0, tone: 'bg-rose/70' },
]

export function ScoreBreakdown() {
  const reduce = useReducedMotion()
  const total = parts.reduce((n, p) => n + p.pts, 0)
  let offset = 0
  return (
    <div className="border border-porcelain/25 bg-porcelain/5 p-5 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 border-b border-porcelain/20 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent/80">Why Mariam ranks first</p>
          <p className="mt-1 text-sm text-accent/70">Sample candidate for a 2:00 PM Hair Styling slot</p>
        </div>
        <p className="display tnum text-5xl font-semibold leading-none text-porcelain">{total}<span className="text-xl text-accent/70"> / 100</span></p>
      </div>

      <div className="mt-5 flex h-3 w-full overflow-hidden bg-porcelain/10" role="img" aria-label={`Score ${total} out of 100, built from ${parts.filter((p) => p.pts).map((p) => `${p.label} ${p.pts}`).join(', ')}`}>
        {parts.filter((p) => p.pts > 0).map((p, i) => {
          const left = offset; offset += p.pts
          return (
            <motion.span
              key={p.label} className={`${p.tone} h-full border-r border-ink last:border-0`}
              initial={reduce ? false : { width: 0 }} whileInView={{ width: `${p.pts}%` }} viewport={{ once: true }}
              transition={{ duration: 0.7, delay: 0.15 + i * 0.12, ease: [0.22, 0.61, 0.36, 1] }} data-left={left}
            />
          )
        })}
      </div>

      <ul className="mt-5 divide-y divide-porcelain/15">
        {parts.map((p) => (
          <li key={p.label} className="grid grid-cols-[0.9rem_1fr_auto] items-baseline gap-x-3 py-2.5">
            <span aria-hidden="true" className={`${p.tone} size-2.5 translate-y-px`} />
            <span><span className="font-semibold text-porcelain">{p.label}</span><span className="block text-sm text-accent/75">{p.why}</span></span>
            <span className="tnum font-semibold text-porcelain">{p.pts > 0 ? `+${p.pts}` : '+0'}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 border-t border-porcelain/20 pt-3 text-xs leading-relaxed text-accent/75">
        Ties are broken by who joined the waitlist first. No sensitive personal traits are used, and nothing here is a trained model.
      </p>
    </div>
  )
}
