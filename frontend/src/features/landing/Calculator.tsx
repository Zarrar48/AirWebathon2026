import { useId, useState } from 'react'
import { FormField, Input } from '@/components/forms/Fields'
import { formatMoney } from '@/utils/format'

const PLAN_PRICE = 2999
const clamp = (n: number, min: number, max: number) => (Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min)

// Illustrative maths only: cancellations x average value x assumed recovery %
export function Calculator() {
  const [cancellations, setCancellations] = useState(20)
  const [value, setValue] = useState(3000)
  const [rate, setRate] = useState(25)
  const rangeId = useId()
  const recoverable = cancellations * value * (rate / 100)
  const multiple = recoverable / PLAN_PRICE

  return (
    <div className="grid gap-8 rounded-lg border border-line bg-surface p-6 shadow-sm lg:grid-cols-[1.2fr_1fr] lg:p-8">
      <div className="flex flex-col gap-5">
        <FormField label="Cancellations per month" hint="Slots that open up at short notice">
          {(p) => <Input type="number" inputMode="numeric" min={0} max={1000} {...p} value={cancellations} onChange={(e) => setCancellations(clamp(e.target.valueAsNumber, 0, 1000))} />}
        </FormField>
        <FormField label="Average appointment value (PKR)">
          {(p) => <Input type="number" inputMode="numeric" min={0} max={1_000_000} step={100} {...p} value={value} onChange={(e) => setValue(clamp(e.target.valueAsNumber, 0, 1_000_000))} />}
        </FormField>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={rangeId} className="flex justify-between text-sm font-semibold"><span>Assumed share you could refill</span><span className="tnum">{rate}%</span></label>
          <input id={rangeId} type="range" min={0} max={100} step={5} value={rate} onChange={(e) => setRate(Number(e.target.value))} className="h-11 w-full accent-action" />
          <p className="text-sm text-muted">This is an assumption you control, not a promise.</p>
        </div>
      </div>
      <div className="flex flex-col justify-center rounded-md bg-accent p-6" aria-live="polite">
        <p className="eyebrow">Illustrative estimate</p>
        <p className="display tnum mt-2 text-[clamp(1.9rem,1.4rem+2vw,2.8rem)] font-semibold leading-none">{formatMoney(Math.round(recoverable))}</p>
        <p className="mt-1 text-sm">possible booking value recovered per month</p>
        <p className="mt-4 text-sm">At these inputs that is about <strong className="tnum">{multiple.toFixed(1)}×</strong> the proposed plan price of {formatMoney(PLAN_PRICE)} a month.</p>
        <p className="mt-4 text-xs text-muted">Illustrative only, based entirely on the numbers you enter. Results are not guaranteed.</p>
      </div>
    </div>
  )
}
