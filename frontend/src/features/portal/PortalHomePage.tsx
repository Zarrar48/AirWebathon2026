import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable'
import { Icon } from '@/components/ui/Icon'
import { BrandLoader } from '@/components/brand/Logo'
import { EmptyState, ErrorState, InlineError, SkeletonRows, StatusBadge } from '@/components/feedback/Feedback'
import { useToast } from '@/components/feedback/Toast'
import { FormField, Textarea } from '@/components/forms/Fields'
import { useCancelPortalAppointment, usePortalAppointments, usePortalSession, usePortalSignOut } from '@/services/portal'
import { ApiError } from '@/services/http'
import { formatDayTime, formatMoney, formatTimeRange } from '@/utils/format'
import { useDocumentTitle } from '@/hooks'
import type { PortalAppointment, PortalScope } from '@/types/api'
import { PortalShell } from './PortalShell'

const REASON_MAX = 450

// Custom confirm dialog: a reason is required, the salon sees it as "Cancelled by customer: ..."
function CancelDialog({ appointment, onClose }: { appointment: PortalAppointment; onClose: () => void }) {
  const cancel = useCancelPortalAppointment()
  const toast = useToast()
  const [reason, setReason] = useState('')
  const [fieldError, setFieldError] = useState<string | undefined>()
  const [formError, setFormError] = useState<unknown>(null)

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault()
    const trimmed = reason.trim()
    if (!trimmed) { setFieldError('Please tell the salon why you are cancelling.'); return }
    if (trimmed.length > REASON_MAX) { setFieldError(`Use at most ${REASON_MAX} characters.`); return }
    setFieldError(undefined); setFormError(null)
    try {
      await cancel.mutateAsync({ id: appointment.id, reason: trimmed })
      toast.success('Appointment cancelled. The salon can see your reason.')
      onClose()
    } catch (e) {
      const serverReason = e instanceof ApiError ? e.fieldErrors.reason?.[0] : undefined
      if (serverReason) setFieldError(serverReason); else setFormError(e)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !cancel.isPending) onClose() }} title="Cancel this appointment?"
      description={`${appointment.serviceName} at ${appointment.businessName} · ${formatDayTime(appointment.startAtUtc)}`}
      footer={<><Button variant="secondary" onClick={onClose} disabled={cancel.isPending}>Keep appointment</Button><Button type="submit" form="portal-cancel-form" variant="danger" loading={cancel.isPending} data-testid="portal-cancel-confirm">Cancel appointment</Button></>}>
      <p className="mb-4 flex gap-2 rounded-md bg-blush p-3 text-sm"><Icon name="info" size={18} className="mt-0.5 shrink-0 text-action" />{appointment.businessName} will see that you cancelled and your reason, and may offer this time to someone else.</p>
      <form id="portal-cancel-form" onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
        <InlineError error={formError} />
        <FormField label="Reason for cancelling" error={fieldError} hint={`${reason.trim().length}/${REASON_MAX}`} required>
          {(p) => <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={REASON_MAX + 50} data-testid="portal-cancel-reason" {...p} />}
        </FormField>
      </form>
    </Dialog>
  )
}

export default function PortalHomePage() {
  useDocumentTitle('My appointments')
  const session = usePortalSession()
  const signOut = usePortalSignOut()
  const [scope, setScope] = useState<PortalScope>('upcoming')
  const [page, setPage] = useState(1)
  const [cancelling, setCancelling] = useState<PortalAppointment | null>(null)
  const list = usePortalAppointments(scope, page, !!session.data)

  if (session.isPending) return <BrandLoader label="Opening your appointments" />
  if (!session.data) return <Navigate to="/portal/login" replace />

  const columns: Column<PortalAppointment>[] = [
    { key: 'when', header: 'When', primary: true, cell: (a) => <><span className="font-semibold">{formatDayTime(a.startAtUtc)}</span><span className="block text-sm text-muted tnum">{formatTimeRange(a.startAtUtc, a.endAtUtc)} PKT</span></> },
    { key: 'business', header: 'Salon', cell: (a) => a.businessName },
    { key: 'service', header: 'Service', cell: (a) => a.serviceName },
    { key: 'staff', header: 'With', cell: (a) => a.staffFirstName },
    { key: 'price', header: 'Price', className: 'tnum', cell: (a) => formatMoney(a.price) },
    { key: 'status', header: 'Status', cell: (a) => <><StatusBadge status={a.status} />{a.paymentStatus === 'paid' ? <span className="mt-1 block text-xs text-muted">Marked paid by the salon</span> : null}</> },
    { key: 'actions', header: 'Actions', actions: true, className: 'text-right', cell: (a) => a.canCancel
      ? <Button size="sm" variant="secondary" onClick={() => setCancelling(a)} aria-label={`Cancel ${a.serviceName} on ${formatDayTime(a.startAtUtc)}`} data-testid="portal-cancel">Cancel</Button>
      : <span className="text-sm text-muted">—</span> },
  ]

  return (
    <PortalShell wide>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow">{session.data.businesses.map((b) => b.name).join(' · ')}</p>
          <h1 className="display mt-2 text-3xl font-semibold leading-tight">Your appointments</h1>
          <p className="mt-1 text-sm text-muted">Signed in as {session.data.email}. You only see your own bookings.</p>
        </div>
        <Button variant="secondary" icon="logout" loading={signOut.isPending} onClick={() => signOut.mutate()} data-testid="portal-logout">Log out</Button>
      </div>

      <div role="group" aria-label="Show" className="mt-6 mb-4 flex gap-2">
        {(['upcoming', 'past'] as const).map((s) => (
          <Button key={s} size="sm" variant={scope === s ? 'primary' : 'secondary'} aria-pressed={scope === s} onClick={() => { setScope(s); setPage(1) }}>{s === 'upcoming' ? 'Upcoming' : 'Past and cancelled'}</Button>
        ))}
      </div>

      {list.isPending ? <SkeletonRows /> : list.error ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : list.data.items.length === 0 ? (
        <EmptyState icon="calendar" title={scope === 'upcoming' ? 'No upcoming appointments' : 'Nothing here yet'} description={scope === 'upcoming' ? 'When a salon books you in, it appears here.' : 'Past and cancelled appointments will appear here.'} />
      ) : (
        <>
          <DataTable caption="Your appointments" columns={columns} rows={list.data.items} rowKey={(a) => a.id} />
          <Pagination page={list.data.page} pageSize={list.data.pageSize} totalCount={list.data.totalCount} onPage={setPage} />
        </>
      )}
      {cancelling ? <CancelDialog key={cancelling.id} appointment={cancelling} onClose={() => setCancelling(null)} /> : null}
    </PortalShell>
  )
}
