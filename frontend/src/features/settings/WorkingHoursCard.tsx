import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Cards'
import { InlineError } from '@/components/feedback/Feedback'
import { useToast } from '@/components/feedback/Toast'
import { Select } from '@/components/forms/Fields'
import { useUpdateWorkingHours } from '@/services/queries'
import { clockToMinutes, minutesToClock, workingHoursOptions } from '@/utils/hours'
import type { Business } from '@/types/api'

// Owner edits the daily window; staff see it read-only. The server is authoritative (quarter hours, at least one hour).
export function WorkingHoursCard({ business, isOwner }: { business: Business; isOwner: boolean }) {
  const toast = useToast()
  const update = useUpdateWorkingHours()
  const [start, setStart] = useState(business.workStart)
  const [end, setEnd] = useState(business.workEnd)
  const [error, setError] = useState<unknown>(null)
  const opts = workingHoursOptions()
  const startOptions = opts.filter((o) => o.value !== '24:00')
  const tooShort = clockToMinutes(end) - clockToMinutes(start) < 60
  const dirty = start !== business.workStart || end !== business.workEnd

  const save = async () => {
    setError(null)
    try { await update.mutateAsync({ start, end }); toast.success('Working hours updated.') } catch (e) { setError(e) }
  }
  return (
    <Card>
      <h2 className="display text-xl font-semibold">Working hours</h2>
      <p className="mt-1 text-sm text-muted">New appointments must fit inside these hours (PKT){isOwner ? '' : '. Only the owner can change them'}. Existing bookings are not changed.</p>
      {isOwner ? (
        <div className="mt-4 flex flex-col gap-4">
          <InlineError error={error} />
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5"><label className="text-sm font-semibold" htmlFor="work-start">Opens</label>
              <Select id="work-start" value={start} onValueChange={setStart} options={startOptions} aria-label="Opening time" /></div>
            <div className="flex flex-col gap-1.5"><label className="text-sm font-semibold" htmlFor="work-end">Closes</label>
              <Select id="work-end" value={end} onValueChange={setEnd} options={opts} aria-label="Closing time" /></div>
          </div>
          {tooShort ? <p role="alert" className="text-sm font-medium text-danger">Closing time must be at least one hour after opening.</p> : null}
          <div><Button loading={update.isPending} disabled={!dirty || tooShort} onClick={() => void save()}>Save working hours</Button></div>
        </div>
      ) : (
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
          <dt className="text-muted">Opens</dt><dd className="tnum">{minutesToClock(clockToMinutes(business.workStart))}</dd>
          <dt className="text-muted">Closes</dt><dd className="tnum">{minutesToClock(clockToMinutes(business.workEnd))}</dd>
        </dl>
      )}
    </Card>
  )
}
