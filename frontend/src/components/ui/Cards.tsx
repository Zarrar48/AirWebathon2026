import type { ReactNode } from 'react'
import { cn } from '@/utils/cn'
import { Skeleton } from '@/components/feedback/Feedback'

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: string; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? <p className="eyebrow mb-1">{eyebrow}</p> : null}
        <h1 className="display text-[clamp(1.6rem,1.2rem+1.6vw,2.4rem)] font-semibold leading-tight">{title}</h1>
        {description ? <p className="mt-1 max-w-2xl text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-3">{actions}</div> : null}
    </header>
  )
}

interface MetricProps { label: string; value: string; note?: string; tone?: 'default' | 'brand' | 'success'; testId?: string; badge?: string; loading?: boolean }
export function MetricCard({ label, value, note, tone = 'default', testId, badge, loading }: MetricProps) {
  return (
    <div className={cn('rounded-lg border p-5', tone === 'brand' ? 'border-rose bg-accent' : tone === 'success' ? 'border-line bg-success-soft' : 'border-line bg-surface')}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-muted">{label}</p>
        {badge ? <span className="rounded-full border border-line-strong px-2 py-0.5 text-[0.7rem] font-semibold uppercase tracking-wide text-muted">{badge}</span> : null}
      </div>
      {loading ? <Skeleton className="mt-3 h-9 w-32" /> : <p data-testid={testId} className="display tnum mt-2 text-[clamp(1.5rem,1.1rem+1.2vw,2rem)] font-semibold leading-none">{value}</p>}
      {note ? <p className="mt-2 text-sm text-muted">{note}</p> : null}
    </div>
  )
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn('rounded-lg border border-line bg-surface p-5 shadow-sm', className)}>{children}</section>
}
