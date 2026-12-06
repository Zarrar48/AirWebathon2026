import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, buttonClasses } from '@/components/ui/Button'
import { Drawer } from '@/components/ui/Dialog'
import { StatusBadge, InlineError } from '@/components/feedback/Feedback'
import { useToast } from '@/components/feedback/Toast'
import { useAppointmentStatus, useSetPayment } from '@/services/queries'
import { CancelAppointmentDialog } from './CancelDialog'
import { formatDayTime, formatMoney, formatTimeRange } from '@/utils/format'
import type { Appointment } from '@/types/api'

interface Props { appointment: Appointment | null; onClose: () => void }

export function AppointmentDrawer({ appointment, onClose }: Props) {
  const [override, setOverride] = useState<Appointment | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const status = useAppointmentStatus()
  const payment = useSetPayment()
  const toast = useToast()
  const current = override && override.id === appointment?.id ? override : appointment
  const started = current ? new Date(current.startAtUtc).getTime() <= Date.now() : false

  const run = async (action: 'complete' | 'noShow') => {
    if (!current) return
    try {
      const updated = await status.mutateAsync({ id: current.id, action })
      setOverride(updated)
      toast.success(action === 'complete' ? 'Marked as completed.' : 'Marked as no-show.')
    } catch { /* surfaced via status.error */ }
  }

  // Records what staff say happened. Nothing is processed or verified, so the wording is "Marked paid".
  const togglePaid = async () => {
    if (!current) return
    const paid = current.paymentStatus !== 'paid'
    try {
      const updated = await payment.mutateAsync({ id: current.id, paid })
      setOverride(updated)
      toast.success(paid ? 'Marked paid.' : 'Marked not paid.')
    } catch { /* surfaced via payment.error */ }
  }

  return (
    <>
      <Drawer open={current !== null} onOpenChange={(o) => { if (!o) { setOverride(null); status.reset(); payment.reset(); onClose() } }} title="Appointment"
        description={current ? `${current.serviceName} with ${current.staffName}` : undefined}>
        {current ? (
          <div className="flex flex-col gap-5">
            <div className="flex items-center justify-between gap-3"><StatusBadge status={current.status} /><p className="display tnum text-xl font-semibold">{formatMoney(current.price)}</p></div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
              <dt className="text-muted">Customer</dt><dd className="font-semibold">{current.customerName}</dd>
              <dt className="text-muted">When</dt><dd>{formatDayTime(current.startAtUtc)} <span className="text-muted">({formatTimeRange(current.startAtUtc, current.endAtUtc)})</span></dd>
              <dt className="text-muted">Service</dt><dd>{current.serviceName}</dd>
              <dt className="text-muted">Team member</dt><dd>{current.staffName}</dd>
              <dt className="text-muted">Payment</dt><dd data-testid="payment-status">{current.paymentStatus === 'paid' ? 'Marked paid' : 'Not paid'}</dd>
              {current.notes ? <><dt className="text-muted">Notes</dt><dd className="whitespace-pre-wrap">{current.notes}</dd></> : null}
              {current.status === 'cancelled' ? <><dt className="text-muted">Reason</dt><dd className="whitespace-pre-wrap">{current.cancelReason ?? 'No reason recorded'}</dd></> : null}
            </dl>
            <InlineError error={status.error ?? payment.error} />
            <div className="flex flex-col gap-2">
              {current.status !== 'cancelled' || current.paymentStatus === 'paid'
                ? <Button variant="secondary" loading={payment.isPending} onClick={() => void togglePaid()} data-testid="toggle-paid">{current.paymentStatus === 'paid' ? 'Mark as not paid' : 'Mark as paid'}</Button>
                : null}
              {current.recoveryCaseId ? <Link to={`/app/recovery/${current.recoveryCaseId}`} className={buttonClasses('secondary')} onClick={onClose}>View recovery case</Link> : null}
              {current.status === 'confirmed' && started ? (
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" loading={status.isPending} onClick={() => void run('complete')}>Mark completed</Button>
                  <Button variant="secondary" loading={status.isPending} onClick={() => void run('noShow')}>Mark no-show</Button>
                </div>
              ) : null}
              {current.status === 'confirmed' ? <Button variant="danger" onClick={() => setCancelling(true)}>Cancel appointment…</Button> : null}
            </div>
          </div>
        ) : null}
      </Drawer>
      {current && cancelling ? (
        <CancelAppointmentDialog appointment={current} open onOpenChange={setCancelling} onCancelled={(r) => setOverride(r.appointment)} />
      ) : null}
    </>
  )
}
