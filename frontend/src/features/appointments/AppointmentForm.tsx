import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { InlineError } from '@/components/feedback/Feedback'
import { useToast } from '@/components/feedback/Toast'
import { FormField, RhfDate, RhfSelect, RhfTime, Textarea } from '@/components/forms/Fields'
import { useCreateAppointment, useCustomerLookup, useServiceLookup, useStaffLookup } from '@/services/queries'
import { ApiError } from '@/services/http'
import { appointmentSchema, type AppointmentForm } from '@/schemas/appointments'
import { useAuth } from '@/features/auth/AuthProvider'
import { clockToMinutes, minutesToClock, DEFAULT_WORK_END, DEFAULT_WORK_START } from '@/utils/hours'
import { applyServerErrors } from '@/utils/forms'
import { formatMoney, formatTime, pktTime, pktToIso, todayPkt } from '@/utils/format'

interface Props { open: boolean; onOpenChange: (o: boolean) => void; defaultDate?: string; defaultStaffId?: string }

export function AppointmentFormDialog({ open, onOpenChange, defaultDate, defaultStaffId }: Props) {
  const create = useCreateAppointment()
  const toast = useToast()
  const customers = useCustomerLookup()
  const services = useServiceLookup()
  const staff = useStaffLookup()
  const [formError, setFormError] = useState<unknown>(null)
  const { register, control, handleSubmit, setError, formState: { errors } } = useForm<AppointmentForm>({
    resolver: zodResolver(appointmentSchema),
    defaultValues: { customerId: '', serviceId: '', staffId: defaultStaffId ?? '', date: defaultDate ?? todayPkt(), time: '', notes: '' },
  })
  const { session } = useAuth()
  const WORK_START = session?.business.workStart ?? DEFAULT_WORK_START
  const WORK_END = session?.business.workEnd ?? DEFAULT_WORK_END
  const [serviceId, date, time] = useWatch({ control, name: ['serviceId', 'date', 'time'] })
  const service = services.data?.items.find((s) => s.id === serviceId)
  const endLabel = service && date && time ? formatTime(new Date(new Date(pktToIso(date, time)).getTime() + service.durationMinutes * 60_000).toISOString()) : null

  const activeServices = services.data?.items.filter((s) => s.isActive) ?? []
  const activeStaff = staff.data?.items.filter((s) => s.isActive) ?? []
  const lookupsReady = customers.data && services.data && staff.data
  const missing = lookupsReady && (customers.data.items.length === 0 || activeServices.length === 0 || activeStaff.length === 0)

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null)
    const svc = services.data?.items.find((s) => s.id === v.serviceId)
    const startIso = pktToIso(v.date, v.time)
    // Client-side hints; the server remains authoritative
    if (new Date(startIso).getTime() <= Date.now()) return setError('time', { message: 'Choose a time in the future' })
    const startMin = clockToMinutes(v.time)
    const rawEnd = svc ? clockToMinutes(pktTime(new Date(new Date(startIso).getTime() + svc.durationMinutes * 60_000))) : clockToMinutes(WORK_END)
    const endMin = rawEnd <= startMin ? rawEnd + 24 * 60 : rawEnd   // an end at 00:00 is midnight of the same working day
    if (startMin < clockToMinutes(WORK_START) || endMin > clockToMinutes(WORK_END)) return setError('time', { message: `Appointments run ${WORK_START}–${WORK_END} PKT and must finish by ${WORK_END}` })
    try {
      await create.mutateAsync({ customerId: v.customerId, serviceId: v.serviceId, staffId: v.staffId, startAtUtc: startIso, notes: v.notes || undefined })
      toast.success('Appointment booked.')
      onOpenChange(false)
    } catch (e) {
      // Input is preserved on conflict so the user can pick another slot
      if (e instanceof ApiError && e.fieldErrors.startAtUtc?.[0]) setError('time', { message: e.fieldErrors.startAtUtc[0] })
      else if (!applyServerErrors(e, setError, ['customerId', 'serviceId', 'staffId', 'notes'])) setFormError(e)
    }
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="New appointment" description="Times are in Pakistan Standard Time (PKT). Price comes from the service."
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="appointment-form" data-testid="appointment-create" loading={create.isPending} disabled={Boolean(missing)}>Book appointment</Button></>}>
      {missing ? (
        <p role="status" className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">Add at least one customer, one active service and one active team member before booking.</p>
      ) : (
        <form id="appointment-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <InlineError error={formError} />
          <FormField label="Customer" error={errors.customerId?.message} required>
            {(p) => <RhfSelect {...p} control={control} name="customerId" placeholder="Select a customer" loading={customers.isPending} emptyText="No customers yet. Add one on the Customers page." options={(customers.data?.items ?? []).map((c) => ({ value: c.id, label: c.name }))} />}
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Service" error={errors.serviceId?.message} required>
              {(p) => <RhfSelect {...p} control={control} name="serviceId" placeholder="Select a service" loading={services.isPending} emptyText="No active services. Add one on the Services page." options={activeServices.map((s) => ({ value: s.id, label: s.name, hint: `${s.durationMinutes} min` }))} />}
            </FormField>
            <FormField label="Team member" error={errors.staffId?.message} required>
              {(p) => <RhfSelect {...p} control={control} name="staffId" placeholder="Select team member" loading={staff.isPending} emptyText="No active team members. Add one on the Staff page." options={activeStaff.map((s) => ({ value: s.id, label: s.name }))} />}
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Date" error={errors.date?.message} required>{(p) => <RhfDate {...p} control={control} name="date" min={todayPkt()} />}</FormField>
            <FormField label="Start time" error={errors.time?.message} required>{(p) => <RhfTime {...p} control={control} name="time" min={WORK_START} max={minutesToClock(Math.max(clockToMinutes(WORK_START), clockToMinutes(WORK_END) - 15))} />}</FormField>
          </div>
          {service ? (
            <p className="rounded-md bg-blush px-3 py-2 text-sm" aria-live="polite">
              {endLabel ? <>Ends at <strong>{endLabel}</strong> · </> : null}<strong className="tnum">{formatMoney(service.price)}</strong> <span className="text-muted">(set by the service)</span>
            </p>
          ) : null}
          <FormField label="Notes" error={errors.notes?.message} hint="Optional, up to 500 characters">{(p) => <Textarea {...p} {...register('notes')} />}</FormField>
        </form>
      )}
    </Dialog>
  )
}
