import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, buttonClasses } from '@/components/ui/Button'
import { Card, MetricCard, PageHeader } from '@/components/ui/Cards'
import { Icon } from '@/components/ui/Icon'
import { ErrorState } from '@/components/feedback/Feedback'
import { DatePicker, FormField } from '@/components/forms/Fields'
import { useAuth } from '@/features/auth/AuthProvider'
import { useDashboard } from '@/services/queries'
import { addDays, formatMoney, pktRange, pktShortDay, pktTime, plural, todayPkt, weekStart } from '@/utils/format'
import { useDocumentTitle } from '@/hooks'
import { cn } from '@/utils/cn'

type Preset = 'today' | 'week' | 'next7' | 'custom'
const presets: Array<{ id: Preset; label: string }> = [
  { id: 'today', label: 'Today' }, { id: 'next7', label: 'Next 7 days' }, { id: 'week', label: 'This week' }, { id: 'custom', label: 'Custom' },
]
const MAX_DAYS = 90

function resolve(preset: Preset, from: string, to: string) {
  const today = todayPkt()
  if (preset === 'today') return { start: today, end: addDays(today, 1) }
  if (preset === 'week') { const s = weekStart(today); return { start: s, end: addDays(s, 7) } }
  if (preset === 'next7') return { start: today, end: addDays(today, 7) }
  return { start: from, end: addDays(to, 1) }
}
const dayDiff = (a: string, b: string) => Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86_400_000)

function greeting() {
  const h = Number(pktTime(new Date()).slice(0, 2))
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

function FunnelRow({ label, count, max, tone }: { label: string; count: number; max: number; tone: string }) {
  return (
    <li className="grid grid-cols-[8.5rem_1fr_2rem] items-center gap-3 text-sm sm:grid-cols-[11rem_1fr_2.5rem]">
      <span className="text-muted">{label}</span>
      <span aria-hidden="true" className="h-3 rounded-sm bg-blush"><span className={cn('block h-3 rounded-sm transition-[width] duration-300', tone)} style={{ width: `${max ? Math.max(count ? 4 : 0, (count / max) * 100) : 0}%` }} /></span>
      <span className="tnum text-right font-semibold">{count}</span>
    </li>
  )
}

export default function DashboardPage() {
  useDocumentTitle('Dashboard')
  const { session } = useAuth()
  const [preset, setPreset] = useState<Preset>('next7')
  const today = todayPkt()
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(addDays(today, 6))
  const { start, end } = resolve(preset, from, to)
  const days = dayDiff(start, end)
  const customError = preset === 'custom' ? (!from || !to ? 'Choose both dates.' : days <= 0 ? 'The end date must be on or after the start date.' : days > MAX_DAYS ? `Choose a range of ${MAX_DAYS} days or fewer.` : null) : null
  const range = pktRange(start, end)
  const { data, isPending, error, refetch, isPlaceholderData } = useDashboard(range.fromUtc, range.toUtc, !customError)
  const loading = isPending || isPlaceholderData
  const label = `${pktShortDay(start)} – ${pktShortDay(addDays(end, -1))}`
  const max = Math.max(data?.cancelledCount ?? 0, data?.eligibleCaseCount ?? 0, 1)

  return (
    <>
      <PageHeader eyebrow={session?.business.name} title={`${greeting()}, ${session?.user.name.split(' ')[0] ?? ''}`} description={`Showing ${label} (PKT), by appointment start time.`} />
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div role="group" aria-label="Date range" className="grid w-full grid-cols-2 gap-1 rounded-lg border border-line bg-surface p-1 sm:flex sm:w-auto sm:flex-wrap sm:gap-1.5">
          {presets.map((p) => (
            <button key={p.id} type="button" aria-pressed={preset === p.id} onClick={() => setPreset(p.id)}
              className={cn('min-h-10 rounded-md px-3.5 text-center text-sm font-semibold transition-colors', preset === p.id ? 'bg-action text-surface' : 'text-ink hover:bg-blush')}>{p.label}</button>
          ))}
        </div>
        {preset === 'custom' ? (
          <div className="flex flex-wrap items-start gap-3">
            <FormField label="From">{(p) => <DatePicker {...p} value={from} onChange={setFrom} />}</FormField>
            <FormField label="To" error={customError ?? undefined}>{(p) => <DatePicker {...p} value={to} min={from} onChange={setTo} />}</FormField>
          </div>
        ) : null}
      </div>

      {error && !data ? <ErrorState error={error} onRetry={() => void refetch()} title="We could not load your metrics" /> : (
        <>
          {data && data.openCaseCount > 0 ? (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose bg-accent p-4">
              <p className="flex items-center gap-2 font-semibold"><Icon name="recovery" className="text-action" />{data.openCaseCount} open recovery {data.openCaseCount === 1 ? 'case' : 'cases'} · <span className="tnum">{formatMoney(data.atRiskValue)}</span> at risk</p>
              <Link to="/app/recovery?status=open" className={buttonClasses('primary', 'sm')}>Review cases<Icon name="arrowRight" size={16} /></Link>
            </div>
          ) : null}
          <section aria-label="Key metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard label="Confirmed booking value" value={formatMoney(data?.confirmedBookingValue ?? 0)} note={plural(data?.confirmedCount ?? 0, 'confirmed appointment')} loading={loading} testId="metric-confirmed" />
            <MetricCard label="At risk" value={formatMoney(data?.atRiskValue ?? 0)} note="Open or offered, still recoverable" tone="brand" loading={loading} testId="metric-at-risk" />
            <MetricCard label="Recovered booking value" value={formatMoney(data?.recoveredBookingValue ?? 0)} note={`${plural(data?.recoveredCaseCount ?? 0, 'slot')} refilled`} tone="success" badge="Estimated" loading={loading} testId="metric-recovered" />
            <MetricCard label="Realized recovered value" value={formatMoney(data?.realizedRecoveredValue ?? 0)} note="Recovered slots marked completed" badge="Realized" loading={loading} testId="metric-realized" />
          </section>
          <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Card>
              <h2 className="display text-xl font-semibold">Recovery funnel</h2>
              <p className="mt-1 text-sm text-muted">From cancellation to a refilled slot, counted by case.</p>
              <ul className="mt-5 flex flex-col gap-3" aria-label="Recovery funnel counts">
                <FunnelRow label="Cancellations" count={data?.cancelledCount ?? 0} max={max} tone="bg-line-strong" />
                <FunnelRow label="Eligible for recovery" count={data?.eligibleCaseCount ?? 0} max={max} tone="bg-action" />
                <FunnelRow label="Still open" count={data?.openCaseCount ?? 0} max={max} tone="bg-warning" />
                <FunnelRow label="Recovered" count={data?.recoveredCaseCount ?? 0} max={max} tone="bg-success" />
              </ul>
            </Card>
            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
              <MetricCard label="Recovery rate" value={`${data?.recoveryRate ?? 0}%`} note={`${data?.recoveredCaseCount ?? 0} of ${data?.eligibleCaseCount ?? 0} eligible cases`} loading={loading} testId="metric-rate" />
              <MetricCard label="Lost value" value={formatMoney(data?.lostValue ?? 0)} note="Expired or closed without a refill" loading={loading} testId="metric-lost" />
              <MetricCard label="Cancelled value (gross)" value={formatMoney(data?.cancelledValue ?? 0)} note="Every cancellation counted" loading={loading} testId="metric-cancelled" />
            </div>
          </div>
          <p className="mt-6 max-w-3xl text-sm text-muted">
            Recovered booking value is an <strong>estimate of rebooked revenue</strong>, not payment received. Realized value counts only recovered appointments marked completed.
            Recovery rate = recovered cases ÷ eligible cancellation cases (cancelled before the slot started, excluding replacement cancellations).
          </p>
          {data && data.cancelledCount === 0 && data.confirmedCount === 0 ? (
            <Card className="mt-6">
              <h2 className="display text-xl font-semibold">Nothing in this range yet</h2>
              <p className="mt-1 text-sm text-muted">Book appointments and keep a waitlist. When a customer cancels, NafaFlow turns the empty slot into a recovery case.</p>
              <div className="mt-4 flex flex-wrap gap-3"><Link to="/app/calendar" className={buttonClasses('primary')}>Open calendar</Link><Link to="/app/waitlist" className={buttonClasses('secondary')}>Manage waitlist</Link></div>
            </Card>
          ) : null}
          {error ? <div className="mt-4"><Button variant="secondary" size="sm" onClick={() => void refetch()}>Refresh failed, try again</Button></div> : null}
        </>
      )}
    </>
  )
}
