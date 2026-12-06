import { motion } from 'motion/react'
import { Icon, type IconName } from '@/components/ui/Icon'

// Illustrative only: sample numbers, not real results
const stages: Array<{ icon: IconName; label: string; title: string; body: React.ReactNode; tone: string }> = [
  { icon: 'x', label: 'Cancelled', title: 'Hair Styling · 2:00 PM', body: <span className="line-through decoration-danger/70">PKR 3,000 slot is empty</span>, tone: 'border-line-strong bg-surface' },
  { icon: 'recovery', label: 'Matched', title: 'Best waitlist match ranked', body: <span className="flex flex-wrap gap-1.5">{['Service match +50', 'Fits whole slot +20', 'High priority +10'].map((r) => <span key={r} className="rounded-full bg-blush px-2 py-0.5 text-xs font-medium">{r}</span>)}</span>, tone: 'border-line-strong bg-surface' },
  { icon: 'check', label: 'Claimed', title: 'Slot refilled in one tap', body: <span>Booked once, never twice. <strong className="tnum">PKR 3,000</strong> estimated recovered.</span>, tone: 'border-rose bg-accent' },
]

export function RecoveryPanel() {
  return (
    <figure className="relative rounded-lg border border-line bg-blush p-4 shadow-md sm:p-6" aria-label="Illustration of a cancelled slot being matched and claimed">
      <ol className="relative flex flex-col gap-4">
        <span aria-hidden="true" className="absolute bottom-8 left-[1.4rem] top-8 w-px bg-line-strong" />
        {stages.map((s, i) => (
          <motion.li key={s.label} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 + i * 0.35, duration: 0.45, ease: [0.22, 0.61, 0.36, 1] }} className="relative flex gap-4">
            <span className={`z-10 flex size-11 shrink-0 items-center justify-center rounded-full border ${i === 2 ? 'border-action bg-action text-surface' : 'border-line-strong bg-surface text-ink'}`}><Icon name={s.icon} size={20} /></span>
            <div className={`min-w-0 flex-1 rounded-md border p-3.5 ${s.tone}`}>
              <p className="eyebrow">{s.label}</p>
              <p className="mt-1 font-semibold">{s.title}</p>
              <div className="mt-1 text-sm text-ink">{s.body}</div>
            </div>
          </motion.li>
        ))}
      </ol>
      <figcaption className="mt-4 text-center text-xs text-muted">Illustration with sample numbers. Not real results.</figcaption>
    </figure>
  )
}
