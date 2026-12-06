import { useMemo, useState } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { PageHeader } from '@/components/ui/Cards'
import { EmptyState, ErrorState, SkeletonRows, StatusBadge } from '@/components/feedback/Feedback'
import { DatePicker, Select } from '@/components/forms/Fields'
import { AppointmentFormDialog } from '@/features/appointments/AppointmentForm'
import { AppointmentDrawer } from '@/features/appointments/AppointmentDrawer'
import { useAppointments, useStaffLookup } from '@/services/queries'
import { useDocumentTitle, useMediaQuery } from '@/hooks'
import { addDays, formatMoney, formatTime, formatTimeRange, pktDayName, pktRange, pktTime, todayPkt } from '@/utils/format'
import { cn } from '@/utils/cn'
import { useAuth } from '@/features/auth/AuthProvider'
import { clockToMinutes, DEFAULT_WORK_END, DEFAULT_WORK_START } from '@/utils/hours'
import type { Appointment } from '@/types/api'

const HOUR_PX = 64
const minutesOfDay = (iso: string) => { const [h, m] = pktTime(iso).split(':').map(Number) as [number, number]; return h * 60 + m }
// An appointment that ends at midnight reads 00:00; treat it as the end of the day
const endMinutesOfDay = (a: Appointment) => { const s = minutesOfDay(a.startAtUtc), e = minutesOfDay(a.endAtUtc); return e <= s ? e + 24 * 60 : e }

const blockTone: Record<Appointment['status'], string> = {
  confirmed: 'border-action bg-accent text-ink',
  completed: 'border-line-strong bg-blush text-ink',
  noShow: 'border-warning bg-warning-soft text-ink',
  cancelled: 'border-dashed border-danger bg-surface text-muted',
}

function Block({ a, half, side, firstHour, onOpen }: { a: Appointment; half: boolean; side: 'left' | 'right'; firstHour: number; onOpen: () => void }) {
  const top = ((minutesOfDay(a.startAtUtc) - firstHour * 60) / 60) * HOUR_PX
  const height = Math.max(28, ((endMinutesOfDay(a) - minutesOfDay(a.startAtUtc)) / 60) * HOUR_PX - 2)
  return (
    <button
      type="button" onClick={onOpen} style={{ top, height }}
      aria-label={`${a.customerName}, ${a.serviceName}, ${formatTimeRange(a.startAtUtc, a.endAtUtc)}, ${a.status}`}
      className={cn('absolute overflow-hidden rounded-md border-l-4 px-2 py-1 text-left text-xs shadow-sm transition-shadow hover:shadow-md', blockTone[a.status], half ? (side === 'left' ? 'left-1 right-[52%]' : 'left-[50%] right-1') : 'inset-x-1', a.status === 'cancelled' && 'border-l-4')}
    >
      <span className={cn('block truncate font-semibold', a.status === 'cancelled' && 'line-through')}>{a.customerName}</span>
      <span className="block truncate">{a.serviceName}</span>
      <span className="tnum block truncate text-muted">{formatTime(a.startAtUtc)}</span>
    </button>
  )
}

export default function CalendarPage() {
  useDocumentTitle('Calendar')
  const wide = useMediaQuery('(min-width: 768px)')
  const [date, setDate] = useState(todayPkt())
  const [staffId, setStaffId] = useState('')
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState<Appointment | null>(null)
  const staff = useStaffLookup()
  const range = pktRange(date, addDays(date, 1))
  const { data, isPending, error, refetch } = useAppointments({ ...range, pageSize: 100, staffId: staffId || undefined })

  const columns = useMemo(() => {
    const active = (staff.data?.items ?? []).filter((s) => s.isActive && (!staffId || s.id === staffId))
    return active.map((s) => ({ staff: s, items: (data?.items ?? []).filter((a) => a.staffId === s.id) }))
  }, [staff.data, data, staffId])
  const items = data?.items ?? []
  // The grid follows the business's working hours, widened so no booked appointment (made under older hours) falls outside it
  const { session } = useAuth()
  const workStart = clockToMinutes(session?.business.workStart ?? DEFAULT_WORK_START)
  const workEnd = clockToMinutes(session?.business.workEnd ?? DEFAULT_WORK_END)
  const firstHour = Math.floor(Math.min(workStart, ...items.map((a) => minutesOfDay(a.startAtUtc))) / 60)
  const lastHour = Math.ceil(Math.max(workEnd, ...items.map(endMinutesOfDay)) / 60)
  const hours = Array.from({ length: Math.max(1, lastHour - firstHour) }, (_, i) => firstHour + i)

  return (
    <>
      <PageHeader title="Calendar" description={pktDayName(date)} eyebrow="Pakistan Standard Time"
        actions={<Button icon="plus" onClick={() => setCreating(true)}>New appointment</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <IconButton icon="chevronLeft" label="Previous day" variant="secondary" onClick={() => setDate(addDays(date, -1))} />
        <Button variant="secondary" onClick={() => setDate(todayPkt())} disabled={date === todayPkt()}>Today</Button>
        <IconButton icon="chevronRight" label="Next day" variant="secondary" onClick={() => setDate(addDays(date, 1))} />
        <div className="w-52"><DatePicker aria-label="Choose date" value={date} onChange={(v) => v && setDate(v)} /></div>
        <div className="w-52"><Select aria-label="Filter by team member" value={staffId} onValueChange={setStaffId}
          options={[{ value: '', label: 'All team members' }, ...(staff.data?.items.filter((s) => s.isActive) ?? []).map((s) => ({ value: s.id, label: s.name }))]} /></div>
      </div>

      {isPending ? <SkeletonRows rows={5} /> : error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !wide ? (
        items.length === 0 ? <EmptyState title="Nothing booked this day" description="Book an appointment to see it here." action={<Button icon="plus" onClick={() => setCreating(true)}>New appointment</Button>} /> : (
          <ul aria-label="Agenda" className="flex flex-col gap-3">
            {items.map((a) => (
              <li key={a.id}>
                <button type="button" onClick={() => setSelected(a)} className="flex w-full items-start gap-3 rounded-lg border border-line bg-surface p-4 text-left shadow-sm">
                  <span className="tnum w-20 shrink-0 text-sm font-semibold">{formatTime(a.startAtUtc)}</span>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate font-semibold', a.status === 'cancelled' && 'line-through')}>{a.customerName}</span>
                    <span className="block truncate text-sm text-muted">{a.serviceName} · {a.staffName} · {formatMoney(a.price)}</span>
                  </span>
                  <StatusBadge status={a.status} />
                </button>
              </li>
            ))}
          </ul>
        )
      ) : columns.length === 0 ? (
        <EmptyState icon="user" title="Add a team member first" description="The calendar shows one column per active team member." />
      ) : (
        <div className="scroll-x rounded-lg border border-line bg-surface shadow-sm" role="group" aria-label={`Schedule for ${pktDayName(date)}`}>
          <div className="grid min-w-[40rem]" style={{ gridTemplateColumns: `4rem repeat(${columns.length}, minmax(10rem, 1fr))` }}>
            <div className="sticky left-0 z-10 border-b border-line bg-blush" />
            {columns.map((c) => <div key={c.staff.id} className="border-b border-l border-line bg-blush px-3 py-2 text-sm font-semibold">{c.staff.name}</div>)}
            <div className="relative sticky left-0 z-10 bg-surface" style={{ height: hours.length * HOUR_PX }}>
              {hours.map((h, i) => <span key={h} className="tnum absolute right-2 -translate-y-1/2 text-xs text-muted" style={{ top: i * HOUR_PX + (i === 0 ? 8 : 0) }}>{h % 12 === 0 ? 12 : h % 12} {h % 24 >= 12 ? 'PM' : 'AM'}</span>)}
            </div>
            {columns.map((c) => (
              <div key={c.staff.id} className="relative border-l border-line" style={{ height: hours.length * HOUR_PX }}>
                {hours.map((h, i) => <div key={h} className="absolute inset-x-0 border-t border-line" style={{ top: i * HOUR_PX }} />)}
                {c.items.map((a) => {
                  const overlapping = c.items.some((o) => o.id !== a.id && o.startAtUtc < a.endAtUtc && o.endAtUtc > a.startAtUtc && (o.status === 'cancelled') !== (a.status === 'cancelled'))
                  return <Block key={a.id} a={a} half={overlapping} side={a.status === 'cancelled' ? 'left' : 'right'} firstHour={firstHour} onOpen={() => setSelected(a)} />
                })}
              </div>
            ))}
          </div>
        </div>
      )}
      {!isPending && !error && wide && columns.length > 0 && items.length === 0 ? <p className="mt-3 text-sm text-muted">Nothing booked this day.</p> : null}
      {creating ? <AppointmentFormDialog open onOpenChange={setCreating} defaultDate={date < todayPkt() ? todayPkt() : date} defaultStaffId={staffId || undefined} /> : null}
      <AppointmentDrawer appointment={selected} onClose={() => setSelected(null)} />
    </>
  )
}
