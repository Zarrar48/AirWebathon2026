import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { PageHeader } from '@/components/ui/Cards'
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable'
import { EmptyState, ErrorState, SkeletonRows, StatusBadge } from '@/components/feedback/Feedback'
import { DatePicker, FormField, Select, SearchInput } from '@/components/forms/Fields'
import { useAppointments, useStaffLookup } from '@/services/queries'
import { AppointmentFormDialog } from './AppointmentForm'
import { AppointmentDrawer } from './AppointmentDrawer'
import { addDays, formatDay, formatMoney, formatTimeRange, pktRange } from '@/utils/format'
import { useDebounced, useDocumentTitle } from '@/hooks'
import type { Appointment, AppointmentStatus } from '@/types/api'

export default function AppointmentsPage() {
  useDocumentTitle('Appointments')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<AppointmentStatus | ''>('')
  const [staffId, setStaffId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState<Appointment | null>(null)
  const dq = useDebounced(q)
  const staff = useStaffLookup()
  const range = from || to ? pktRange(from || '2000-01-01', addDays(to || '2100-01-01', 1)) : {}
  const { data, isPending, error, refetch } = useAppointments({ page, pageSize: 20, q: dq, status: status || undefined, staffId: staffId || undefined, ...range })
  const reset = () => setPage(1)
  const filtered = Boolean(dq || status || staffId || from || to)

  const columns: Column<Appointment>[] = [
    { key: 'when', header: 'When', primary: true, cell: (a) => <><span className="font-semibold">{formatDay(a.startAtUtc)}</span> <span className="tnum text-muted">{formatTimeRange(a.startAtUtc, a.endAtUtc)}</span></> },
    { key: 'customer', header: 'Customer', cell: (a) => a.customerName },
    { key: 'service', header: 'Service', cell: (a) => a.serviceName },
    { key: 'staff', header: 'Team member', cell: (a) => a.staffName },
    { key: 'price', header: 'Price', className: 'tnum', cell: (a) => formatMoney(a.price) },
    { key: 'status', header: 'Status', cell: (a) => <StatusBadge status={a.status} /> },
    { key: 'actions', header: 'Actions', actions: true, className: 'text-right', cell: (a) => <Button size="sm" variant="secondary" aria-label={`Details for ${a.customerName} on ${formatDay(a.startAtUtc)}`} onClick={() => setSelected(a)}>Details</Button> },
  ]

  return (
    <>
      <PageHeader title="Appointments" description="Every booking in one list. Search, filter and open any appointment for actions." actions={<Button icon="plus" onClick={() => setCreating(true)}>New appointment</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))]">
        <div className="col-span-2 flex items-end lg:col-span-1 [&>div]:max-w-none"><SearchInput value={q} onChange={(v) => { setQ(v); reset() }} label="Search appointments" placeholder="Customer, service or team member" /></div>
        <FormField label="Status">{(p) => <Select {...p} value={status} onValueChange={(v) => { setStatus(v as AppointmentStatus | ''); reset() }} options={[{ value: '', label: 'All statuses' }, { value: 'confirmed', label: 'Confirmed' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'completed', label: 'Completed' }, { value: 'noShow', label: 'No-show' }]} />}</FormField>
        <FormField label="Team member">{(p) => <Select {...p} value={staffId} onValueChange={(v) => { setStaffId(v); reset() }} options={[{ value: '', label: 'Everyone' }, ...(staff.data?.items ?? []).map((s) => ({ value: s.id, label: s.name }))]} />}</FormField>
        <FormField label="From">{(p) => <DatePicker {...p} value={from} clearable placeholder="Any date" onChange={(v) => { setFrom(v); reset() }} />}</FormField>
        <FormField label="To">{(p) => <DatePicker {...p} value={to} min={from || undefined} clearable placeholder="Any date" onChange={(v) => { setTo(v); reset() }} />}</FormField>
      </div>
      {isPending ? <SkeletonRows /> : error ? <ErrorState error={error} onRetry={() => void refetch()} /> : data.items.length === 0 ? (
        <EmptyState title={filtered ? 'No appointments match these filters' : 'No appointments yet'} description={filtered ? 'Try clearing a filter.' : 'Create a service, a team member and a customer, then book your first appointment.'}
          action={filtered ? <Button variant="secondary" onClick={() => { setQ(''); setStatus(''); setStaffId(''); setFrom(''); setTo(''); reset() }}>Clear filters</Button> : <Button icon="plus" onClick={() => setCreating(true)}>New appointment</Button>} />
      ) : (
        <>
          <DataTable caption="Appointments" columns={columns} rows={data.items} rowKey={(a) => a.id} />
          <Pagination page={data.page} pageSize={data.pageSize} totalCount={data.totalCount} onPage={setPage} />
        </>
      )}
      {creating ? <AppointmentFormDialog open onOpenChange={setCreating} /> : null}
      <AppointmentDrawer appointment={selected} onClose={() => setSelected(null)} />
    </>
  )
}
