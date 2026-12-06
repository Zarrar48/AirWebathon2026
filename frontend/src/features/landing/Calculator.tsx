import { useEffect, useId, useState } from 'react'
import { animate, useMotionValue, useReducedMotion } from 'motion/react'
import { FormField, Input } from '@/components/forms/Fields'
import { formatMoney } from '@/utils/format'

const PLAN_PRICE = 2999
const clamp = (n: number, min: number, max: number) => (Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min)

// Eases the headline figure toward its new value instead of jumping
function useEased(target: number) {
  const reduce = useReducedMotion()
  const mv = useMotionValue(target)
  const [shown, setShown] = useState(target)
  useEffect(() => {
    if (reduce) { setShown(target); return }
    const controls = animate(mv, target, { duration: 0.45, ease: [0.22, 0.61, 0.36, 1], onUpdate: (v) => setShown(v) })
    return () => controls.stop()
  }, [target, reduce, mv])
  return shown
}

// Illustrative maths only: cancellations x average value x assumed recovery %
export function Calculator() {
  const [cancellations, setCancellations] = useState(20)
  const [value, setValue] = useState(3000)
  const [rate, setRate] = useState(25)
  const rangeId = useId()
  const recoverable = cancellations * value * (rate / 100)
  const multiple = recoverable / PLAN_PRICE
  const shown = useEased(recoverable)

  return (
    <div className="grid border border-ink bg-surface lg:grid-cols-[1.15fr_1fr]">
      <div className="flex flex-col gap-5 p-5 sm:p-7">
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label="Cancellations per month" hint="Slots that open at short notice">
            {(p) => <Input type="number" inputMode="numeric" min={0} max={1000} {...p} value={cancellations} onChange={(e) => setCancellations(clamp(e.target.valueAsNumber, 0, 1000))} />}
          </FormField>
          <FormField label="Average appointment value (PKR)">
            {(p) => <Input type="number" inputMode="numeric" min={0} max={1_000_000} step={100} {...p} value={value} onChange={(e) => setValue(clamp(e.target.valueAsNumber, 0, 1_000_000))} />}
          </FormField>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={rangeId} className="flex justify-between text-sm font-semibold"><span>Assumed share you could refill</span><span className="tnum">{rate}%</span></label>
          <input id={rangeId} type="range" min={0} max={100} step={5} value={rate} onChange={(e) => setRate(Number(e.target.value))} className="nf-range" style={{ ['--fill' as string]: `${rate}%` }} />
          <p className="text-sm text-muted">This is an assumption you control, not a promise.</p>
        </div>
      </div>
      <div className="flex flex-col justify-center bg-ink p-6 text-porcelain sm:p-8" aria-live="polite">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent/80">Illustrative estimate per month</p>
        <p className="display tnum mt-3 text-[clamp(2.2rem,1.6rem+2.4vw,3.4rem)] font-semibold leading-none">{formatMoney(Math.round(shown))}</p>
        <p className="mt-2 text-sm text-accent/80">possible booking value recovered</p>
        <p className="mt-5 border-t border-porcelain/20 pt-4 text-sm text-accent/90">At these inputs that is about <strong className="tnum text-porcelain">{multiple.toFixed(1)}×</strong> the proposed plan price of {formatMoney(PLAN_PRICE)} a month.</p>
        <p className="mt-3 text-xs text-accent/70">Illustrative only, based entirely on the numbers you enter. Results are not guaranteed.</p>
      </div>
    </div>
  )
}
