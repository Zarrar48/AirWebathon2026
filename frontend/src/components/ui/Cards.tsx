import type { ReactNode } from 'react'
import { cn } from '@/utils/cn'
import { Skeleton } from '@/components/feedback/Feedback'

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: string; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-line pb-4">
      <div className="min-w-0">
        {eyebrow ? <p className="eyebrow eyebrow-rule mb-1.5">{eyebrow}</p> : null}
        <h1 className="display text-[clamp(1.5rem,1.2rem+1vw,2.1rem)] font-semibold leading-tight">{title}</h1>
        {description ? <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-3">{actions}</div> : null}
    </header>
  )
}

interface MetricProps { label: string; value: string; note?: string; tone?: 'default' | 'brand' | 'success'; testId?: string; badge?: string; loading?: boolean }
export function MetricCard({ label, value, note, tone = 'default', testId, badge, loading }: MetricProps) {
  return (
    <div className={cn('relative overflow-hidden rounded-md border border-t-2 p-4 transition-shadow hover:shadow-md', tone === 'brand' ? 'border-rose border-t-ink bg-accent' : tone === 'success' ? 'border-line border-t-success bg-success-soft' : 'border-line border-t-line-strong bg-surface')}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted">{label}</p>
        {badge ? <span className="rounded-sm border border-line-strong px-1.5 py-px text-[0.65rem] font-semibold uppercase tracking-wide text-muted">{badge}</span> : null}
      </div>
      {loading ? <Skeleton className="mt-3 h-8 w-32" /> : <p data-testid={testId} className="display tnum mt-2 text-[clamp(1.4rem,1.1rem+0.9vw,1.9rem)] font-semibold leading-none">{value}</p>}
      {note ? <p className="mt-2 text-sm text-muted">{note}</p> : null}
    </div>
  )
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn('rounded-md border border-line bg-surface p-5 shadow-sm', className)}>{children}</section>
}
