import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '@/components/brand/Logo'

// Decorative: a day of slots where a cancelled slot is refilled
function SlotsArt() {
  const rows = [
    { t: '10:00', w: 'w-3/5', tone: 'bg-accent/30' },
    { t: '11:00', w: 'w-2/5', tone: 'bg-accent/20' },
    { t: '12:00', w: 'w-4/5', tone: 'bg-accent/30' },
  ]
  return (
    <div aria-hidden="true" className="mt-10 flex flex-col gap-3">
      {rows.map((r) => (
        <div key={r.t} className="flex items-center gap-3 text-xs text-accent">
          <span className="w-10 tnum">{r.t}</span>
          <span className={`h-9 rounded-md ${r.w} ${r.tone}`} />
        </div>
      ))}
      <div className="flex items-center gap-3 text-xs text-accent">
        <span className="w-10 tnum">14:00</span>
        <span className="relative flex h-9 w-3/4 items-center rounded-md border border-dashed border-accent/70 px-3 text-porcelain/80">
          <span className="line-through decoration-accent/70">Cancelled</span>
          <span className="ml-auto rounded bg-accent px-2 py-0.5 font-semibold text-ink">Recovered</span>
        </span>
      </div>
    </div>
  )
}

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="grain relative hidden flex-col justify-between bg-ink p-12 text-porcelain lg:flex">
        <Link to="/" aria-label="NafaFlow home"><Logo variant="horizontal" dark className="h-10" /></Link>
        <div>
          <p className="eyebrow !text-accent">Keep your revenue flowing</p>
          <p className="display mt-3 max-w-md text-4xl leading-tight">A cancellation is not a lost hour. It is a slot waiting for the right person.</p>
          <SlotsArt />
        </div>
        <p className="text-sm text-accent/90">Turn cancellations into opportunities.</p>
      </aside>
      <main className="flex flex-col px-5 py-8 sm:px-10">
        <Link to="/" className="mb-8 inline-block lg:hidden" aria-label="NafaFlow home"><Logo variant="horizontal" /></Link>
        <div className="m-auto w-full max-w-md">
          <h1 className="display text-3xl font-semibold">{title}</h1>
          <p className="mt-2 text-muted">{subtitle}</p>
          <div className="mt-8">{children}</div>
          <div className="mt-6 text-sm text-muted">{footer}</div>
        </div>
      </main>
    </div>
  )
}
