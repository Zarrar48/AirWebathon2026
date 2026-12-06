import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link } from 'react-router-dom'
import { Button, buttonClasses } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Icon } from '@/components/ui/Icon'
import { InlineError } from '@/components/feedback/Feedback'
import { FormField, Textarea } from '@/components/forms/Fields'
import { useCancelAppointment } from '@/services/queries'
import { cancelSchema, type CancelForm } from '@/schemas/appointments'
import { applyServerErrors } from '@/utils/forms'
import { formatDayTime, formatMoney } from '@/utils/format'
import type { Appointment, CancelResult } from '@/types/api'

interface Props { appointment: Appointment; open: boolean; onOpenChange: (o: boolean) => void; onCancelled: (r: CancelResult) => void }

export function CancelAppointmentDialog({ appointment, open, onOpenChange, onCancelled }: Props) {
  const cancel = useCancelAppointment()
  const [result, setResult] = useState<CancelResult | null>(null)
  const [formError, setFormError] = useState<unknown>(null)
  const { register, handleSubmit, setError, formState: { errors } } = useForm<CancelForm>({ resolver: zodResolver(cancelSchema), defaultValues: { reason: '' } })

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null)
    try {
      const r = await cancel.mutateAsync({ id: appointment.id, reason: v.reason })
      setResult(r); onCancelled(r)
    } catch (e) { if (!applyServerErrors(e, setError, ['reason'])) setFormError(e) }
  })

  if (result) {
    const started = result.recoveryCase.status === 'expired'
    return (
      <Dialog open={open} onOpenChange={onOpenChange} title="Appointment cancelled"
        footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Done</Button><Link to={`/app/recovery/${result.recoveryCase.id}`} className={buttonClasses('primary')} onClick={() => onOpenChange(false)}>Open recovery case<Icon name="arrowRight" size={18} /></Link></>}>
        <div className="flex gap-3 rounded-md bg-success-soft p-4 text-ink">
          <Icon name="check" className="mt-0.5 shrink-0 text-success" />
          <div>
            <p className="font-semibold">{appointment.customerName} · {formatDayTime(appointment.startAtUtc)}</p>
            <p className="mt-1 text-sm">{started
              ? 'This slot has already started, so it cannot be offered to the waitlist. The case is recorded as expired.'
              : <>A recovery case was created. <strong className="tnum">{formatMoney(result.recoveryCase.price)}</strong> is at risk until the slot is refilled.</>}</p>
          </div>
        </div>
      </Dialog>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Cancel appointment"
      description={`${appointment.customerName} · ${appointment.serviceName} · ${formatDayTime(appointment.startAtUtc)}`}
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)} disabled={cancel.isPending}>Keep appointment</Button><Button type="submit" form="cancel-form" variant="danger" data-testid="appointment-cancel" loading={cancel.isPending}>Cancel appointment</Button></>}>
      <p className="mb-4 flex gap-2 rounded-md bg-blush p-3 text-sm"><Icon name="recovery" size={18} className="mt-0.5 shrink-0 text-action" />Cancelling starts recovery: NafaFlow ranks waitlisted customers who can take this slot, and you can offer it to them.</p>
      <form id="cancel-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <InlineError error={formError} />
        <FormField label="Reason for cancelling" error={errors.reason?.message} required>{(p) => <Textarea {...p} {...register('reason')} />}</FormField>
      </form>
    </Dialog>
  )
}
