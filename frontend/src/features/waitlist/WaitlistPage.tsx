import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '@/components/ui/Button'
import { PageHeader } from '@/components/ui/Cards'
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog'
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable'
import { Icon } from '@/components/ui/Icon'
import { EmptyState, ErrorState, InlineError, messageOf, SkeletonRows, StatusBadge } from '@/components/feedback/Feedback'
import { useToast } from '@/components/feedback/Toast'
import { Checkbox, FormField, Input, Select, SearchInput } from '@/components/forms/Fields'
import { useCustomerLookup, useSaveWaitlist, useServiceLookup, useStaffLookup, useWaitlist, useWithdrawWaitlist } from '@/services/queries'
import { waitlistSchema, type WaitlistForm } from '@/schemas/waitlist'
import { applyServerErrors } from '@/utils/forms'
import { addDays, formatDay, formatTimeRange, pktDate, pktTime, pktToIso, todayPkt } from '@/utils/format'
import { useDebounced, useDocumentTitle } from '@/hooks'
import type { WaitlistEntry, WaitlistStatus } from '@/types/api'

function WaitlistDialog({ entry, open, onOpenChange }: { entry: WaitlistEntry | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const save = useSaveWaitlist()
  const toast = useToast()
  const customers = useCustomerLookup()
  const services = useServiceLookup()
  const staff = useStaffLookup()
  const [formError, setFormError] = useState<unknown>(null)
  const tomorrow = addDays(todayPkt(), 1)
  const { register, handleSubmit, setError, formState: { errors } } = useForm<WaitlistForm>({
    resolver: zodResolver(waitlistSchema),
    defaultValues: entry ? {
      customerId: entry.customerId, serviceId: entry.serviceId, preferredStaffId: entry.preferredStaffId ?? '',
      fromDate: pktDate(entry.availableFromUtc), fromTime: pktTime(entry.availableFromUtc), toDate: pktDate(entry.availableToUtc), toTime: pktTime(entry.availableToUtc),
      priority: entry.priority, consentToContact: entry.consentToContact,
    } : { customerId: '', serviceId: '', preferredStaffId: '', fromDate: tomorrow, fromTime: '09:00', toDate: tomorrow, toTime: '18:00', priority: 'normal', consentToContact: false },
  })
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null)
    try {
      await save.mutateAsync({ id: entry?.id, body: {
        customerId: v.customerId, serviceId: v.serviceId, preferredStaffId: v.preferredStaffId || undefined,
        availableFromUtc: pktToIso(v.fromDate, v.fromTime), availableToUtc: pktToIso(v.toDate, v.toTime), consentToContact: v.consentToContact, priority: v.priority,
      } })
      toast.success(entry ? 'Waitlist entry updated.' : 'Added to the waitlist.')
      onOpenChange(false)
    } catch (e) { if (!applyServerErrors(e, setError, ['customerId', 'serviceId', 'priority', 'consentToContact'])) setFormError(e) }
  })
  const activeServices = services.data?.items.filter((s) => s.isActive) ?? []
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={entry ? 'Edit waitlist entry' : 'Add to waitlist'} description="Times are in Pakistan Standard Time (PKT)."
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="waitlist-form" data-testid="waitlist-create" loading={save.isPending}>{entry ? 'Save changes' : 'Add to waitlist'}</Button></>}>
      <form id="waitlist-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <InlineError error={formError} />
        <FormField label="Customer" error={errors.customerId?.message} required>{(p) => <Select {...p} {...register('customerId')}><option value="">Select a customer</option>{customers.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Service" error={errors.serviceId?.message} required>{(p) => <Select {...p} {...register('serviceId')}><option value="">Select a service</option>{activeServices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>}</FormField>
          <FormField label="Preferred team member" hint="Optional">{(p) => <Select {...p} {...register('preferredStaffId')}><option value="">Any team member</option>{staff.data?.items.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>}</FormField>
        </div>
        <fieldset className="rounded-md border border-line p-3">
          <legend className="px-1 text-sm font-semibold">Available between</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="From date" error={errors.fromDate?.message}>{(p) => <Input type="date" {...p} {...register('fromDate')} />}</FormField>
            <FormField label="From time" error={errors.fromTime?.message}>{(p) => <Input type="time" step={900} {...p} {...register('fromTime')} />}</FormField>
            <FormField label="To date" error={errors.toDate?.message}>{(p) => <Input type="date" {...p} {...register('toDate')} />}</FormField>
            <FormField label="To time" error={errors.toTime?.message}>{(p) => <Input type="time" step={900} {...p} {...register('toTime')} />}</FormField>
          </div>
          <p className="mt-2 text-sm text-muted">A cancelled slot is only offered if it fits entirely inside this window.</p>
        </fieldset>
        <FormField label="Priority">{(p) => <Select {...p} {...register('priority')}><option value="normal">Normal</option><option value="high">High</option></Select>}</FormField>
        <Checkbox label="Customer agreed to be contacted about cancelled slots" description="Without consent this customer will never be offered a slot." {...register('consentToContact')} />
      </form>
    </Dialog>
  )
}

export default function WaitlistPage() {
  useDocumentTitle('Waitlist')
  const toast = useToast()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<WaitlistStatus | ''>('')
  const [serviceId, setServiceId] = useState('')
  const [page, setPage] = useState(1)
  const dq = useDebounced(q)
  const services = useServiceLookup()
  const { data, isPending, error, refetch } = useWaitlist({ page, pageSize: 20, q: dq, status: status || undefined, serviceId: serviceId || undefined })
  const withdraw = useWithdrawWaitlist()
  const [editing, setEditing] = useState<WaitlistEntry | null>(null)
  const [open, setOpen] = useState(false)
  const [withdrawing, setWithdrawing] = useState<WaitlistEntry | null>(null)
  const [withdrawError, setWithdrawError] = useState<string | null>(null)
  const reset = () => setPage(1)
  const filtered = Boolean(dq || status || serviceId)

  const doWithdraw = async () => {
    if (!withdrawing) return
    setWithdrawError(null)
    try { await withdraw.mutateAsync(withdrawing.id); toast.success(`${withdrawing.customerName} was withdrawn from the waitlist.`); setWithdrawing(null) }
    catch (e) { setWithdrawError(messageOf(e)) }
  }

  const columns: Column<WaitlistEntry>[] = [
    { key: 'customer', header: 'Customer', primary: true, cell: (w) => <span className="font-semibold">{w.customerName}</span> },
    { key: 'service', header: 'Service', cell: (w) => <>{w.serviceName}{w.preferredStaffName ? <span className="text-muted"> · prefers {w.preferredStaffName}</span> : null}</> },
    { key: 'window', header: 'Available', cell: (w) => <span className="tnum">{pktDate(w.availableFromUtc) === pktDate(w.availableToUtc) ? <>{formatDay(w.availableFromUtc)}, {formatTimeRange(w.availableFromUtc, w.availableToUtc)}</> : <>{formatDay(w.availableFromUtc)} to {formatDay(w.availableToUtc)}</>}</span> },
    { key: 'priority', header: 'Priority', cell: (w) => <StatusBadge status={w.priority} /> },
    { key: 'consent', header: 'Matching', cell: (w) => w.status !== 'waiting' ? <span className="text-muted">Not active</span> : w.consentToContact
      ? <span className="inline-flex items-center gap-1 text-success"><Icon name="check" size={14} />Eligible</span>
      : <span className="inline-flex items-center gap-1 text-warning"><Icon name="alert" size={14} />No consent</span> },
    { key: 'status', header: 'Status', cell: (w) => <StatusBadge status={w.status} /> },
    { key: 'actions', header: 'Actions', actions: true, className: 'text-right', cell: (w) => w.status === 'waiting' ? (
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="secondary" icon="edit" aria-label={`Edit ${w.customerName}`} onClick={() => { setEditing(w); setOpen(true) }}>Edit</Button>
        <Button size="sm" variant="ghost" aria-label={`Withdraw ${w.customerName}`} onClick={() => { setWithdrawError(null); setWithdrawing(w) }}>Withdraw</Button>
      </div>
    ) : null },
  ]

  return (
    <>
      <PageHeader title="Waitlist" description="Customers who want an earlier slot. When a cancellation fits, the best match is offered first." actions={<Button icon="plus" onClick={() => { setEditing(null); setOpen(true) }}>Add to waitlist</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="col-span-2 flex items-end sm:col-span-1"><SearchInput value={q} onChange={(v) => { setQ(v); reset() }} label="Search waitlist" placeholder="Search customer" /></div>
        <FormField label="Status">{(p) => <Select {...p} value={status} onChange={(e) => { setStatus(e.target.value as WaitlistStatus | ''); reset() }}><option value="">All statuses</option><option value="waiting">Waiting</option><option value="booked">Booked</option><option value="withdrawn">Withdrawn</option></Select>}</FormField>
        <FormField label="Service">{(p) => <Select {...p} value={serviceId} onChange={(e) => { setServiceId(e.target.value); reset() }}><option value="">All services</option>{services.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>}</FormField>
      </div>
      {isPending ? <SkeletonRows /> : error ? <ErrorState error={error} onRetry={() => void refetch()} /> : data.items.length === 0 ? (
        <EmptyState icon="clock" title={filtered ? 'No waitlist entries match these filters' : 'Your waitlist is empty'} description={filtered ? 'Try clearing a filter.' : 'Add customers who would take an earlier slot. Only customers who agreed to be contacted are ever matched.'}
          action={filtered ? undefined : <Button icon="plus" onClick={() => { setEditing(null); setOpen(true) }}>Add to waitlist</Button>} />
      ) : (
        <>
          <DataTable caption="Waitlist" columns={columns} rows={data.items} rowKey={(w) => w.id} />
          <Pagination page={data.page} pageSize={data.pageSize} totalCount={data.totalCount} onPage={setPage} />
        </>
      )}
      {open ? <WaitlistDialog key={editing?.id ?? 'new'} entry={editing} open={open} onOpenChange={setOpen} /> : null}
      <ConfirmDialog open={withdrawing !== null} onOpenChange={(o) => !o && setWithdrawing(null)} title={`Withdraw ${withdrawing?.customerName ?? ''}?`}
        description="They will no longer be matched to cancelled slots. Any pending offer to them is revoked." confirmLabel="Withdraw" danger loading={withdraw.isPending} error={withdrawError} onConfirm={() => void doWithdraw()} />
    </>
  )
}
