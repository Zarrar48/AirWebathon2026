import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import * as RD from '@radix-ui/react-dialog'
import { motion } from 'motion/react'
import { cn } from '@/utils/cn'
import { Icon } from '@/components/ui/Icon'
import { Button, IconButton } from '@/components/ui/Button'
import { controlClasses } from './Select'

const pad = (n: number) => String(n).padStart(2, '0')
const toMinutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number) as [number, number]; return h * 60 + m }
export function formatHHMM(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number) as [number, number]
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`
}

const SIZE = 248
const C = SIZE / 2
const R = 94
const polar = (deg: number, r: number) => ({ x: C + r * Math.sin((deg * Math.PI) / 180), y: C - r * Math.cos((deg * Math.PI) / 180) })
const shortest = (from: number, to: number) => from + ((((to - from) % 360) + 540) % 360) - 180

interface TimePickerProps {
  id?: string; value: string; onChange: (v: string) => void; onBlur?: () => void
  min?: string; max?: string; stepMinutes?: number; placeholder?: string; disabled?: boolean; className?: string
  'aria-label'?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string
}

// Analog clock picker in a modal popup: choose the hour on the dial, then the minute, then confirm. Only times inside min/max on the step grid are selectable.
export function TimePicker({ id, value, onChange, onBlur, min = '00:00', max = '23:45', stepMinutes = 15, placeholder = 'Select time', disabled, className, ...aria }: TimePickerProps) {
  const allowed = useMemo(() => {
    const set = new Set<string>()
    for (let t = toMinutes(min); t <= toMinutes(max); t += stepMinutes) set.add(`${pad(Math.floor(t / 60))}:${pad(t % 60)}`)
    if (value) set.add(value) // an off-grid stored value stays selectable so edits never lose data
    return set
  }, [min, max, stepMinutes, value])

  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'hour' | 'minute'>('hour')
  const [hour12, setHour12] = useState(9)
  const [period, setPeriod] = useState<'AM' | 'PM'>('AM')
  const [minute, setMinute] = useState(0)
  const [hand, setHand] = useState(0)
  const dialRef = useRef<HTMLDivElement>(null)

  const h24 = (h: number, p: 'AM' | 'PM') => (h % 12) + (p === 'PM' ? 12 : 0)
  const hourOk = (h: number, p: 'AM' | 'PM') => [...allowed].some((t) => t.startsWith(`${pad(h24(h, p))}:`))
  const minuteOk = (m: number, h = hour12, p = period) => allowed.has(`${pad(h24(h, p))}:${pad(m)}`)
  const firstMinute = (h: number, p: 'AM' | 'PM') => [...allowed].filter((t) => t.startsWith(`${pad(h24(h, p))}:`)).map((t) => Number(t.slice(3))).sort((a, b) => a - b)[0] ?? 0

  const handFor = (m: 'hour' | 'minute', h: number, mi: number) => (m === 'hour' ? (h % 12) * 30 : mi * 6)
  const aim = (target: number) => setHand((cur) => shortest(cur, target))

  const onOpenChange = (o: boolean) => {
    if (o) {
      const base = value && allowed.has(value) ? value : [...allowed].sort()[0] ?? '09:00'
      const [bh, bm] = base.split(':').map(Number) as [number, number]
      const p: 'AM' | 'PM' = bh < 12 ? 'AM' : 'PM'
      const h = bh % 12 === 0 ? 12 : bh % 12
      setPeriod(p); setHour12(h); setMinute(bm); setMode('hour'); setHand((h % 12) * 30)
    } else onBlur?.()
    setOpen(o)
  }

  // The dial buttons remount when the mode changes, so keyboard focus is handed to the new selection explicitly
  const focusDial = (n: number) => requestAnimationFrame(() => dialRef.current?.querySelector<HTMLButtonElement>(`[data-n="${n}"]`)?.focus())

  const pickHour = (h: number) => {
    if (!hourOk(h, period)) return
    const mi = minuteOk(minute, h) ? minute : firstMinute(h, period)
    setHour12(h); setMinute(mi); setMode('minute'); aim(mi * 6); focusDial(mi)
  }
  const pickMinute = (m: number) => {
    if (!minuteOk(m)) return
    setMinute(m); aim(m * 6)
  }
  const confirm = () => {
    onChange(`${pad(h24(hour12, period))}:${pad(minute)}`)
    setOpen(false); onBlur?.()
  }
  const switchMode = (m: 'hour' | 'minute') => { setMode(m); aim(handFor(m, hour12, minute)) }
  const switchPeriod = (p: 'AM' | 'PM') => {
    if (p === period) return
    let h = hour12
    if (!hourOk(h, p)) h = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].find((x) => hourOk(x, p)) ?? h
    const mi = minuteOk(minute, h, p) ? minute : firstMinute(h, p)
    setPeriod(p); setHour12(h); setMinute(mi); aim(handFor(mode, h, mi))
  }

  const numbers = mode === 'hour' ? [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]
  const selected = mode === 'hour' ? hour12 : minute
  const isOk = (n: number) => (mode === 'hour' ? hourOk(n, period) : minuteOk(n))
  const select = (n: number) => (mode === 'hour' ? pickHour(n) : pickMinute(n))

  // Pointer anywhere on the dial picks the nearest number, so the whole face is a generous touch target
  const onDialPointer = (e: PointerEvent<HTMLDivElement>) => {
    const rect = dialRef.current?.getBoundingClientRect()
    if (!rect) return
    const dx = e.clientX - rect.left - rect.width / 2
    const dy = e.clientY - rect.top - rect.height / 2
    const deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360
    const idx = Math.round(deg / 30) % 12
    const n = mode === 'hour' ? (idx === 0 ? 12 : idx) : idx * 5
    if (isOk(n)) select(n)
  }
  const onDialKey = (e: KeyboardEvent) => {
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!dir) return
    e.preventDefault()
    const current = Number((document.activeElement as HTMLElement | null)?.dataset.n ?? selected)
    let i = numbers.indexOf(current)
    for (let step = 0; step < 12; step += 1) {
      i = (i + dir + 12) % 12
      const n = numbers[i]!
      if (isOk(n)) { dialRef.current?.querySelector<HTMLButtonElement>(`[data-n="${n}"]`)?.focus(); break }
    }
  }

  const tip = polar(hand, R)
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Trigger asChild>
        <button id={id} type="button" disabled={disabled} {...aria} className={cn(controlClasses, 'group flex items-center justify-between gap-2 text-left', !value && 'text-muted', className)}>
          <span className="min-w-0 flex-1 truncate tnum">{value ? formatHHMM(value) : placeholder}</span>
          <Icon name="clock" size={16} className="shrink-0 text-muted transition-colors group-hover:text-ink" />
        </button>
      </RD.Trigger>
      <RD.Portal>
        <RD.Overlay className="nf-overlay fixed inset-0 z-[80] bg-ink/50" />
        <RD.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => { e.preventDefault(); requestAnimationFrame(() => dialRef.current?.querySelector<HTMLButtonElement>(`[data-n="${selected}"]`)?.focus()) }}
          className="nf-dialog fixed inset-0 z-[80] m-auto h-fit w-[min(21.5rem,calc(100vw-2rem))] border border-line-strong bg-surface shadow-lg"
        >
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3">
            <RD.Title className="display text-lg font-semibold">Select time</RD.Title>
            <RD.Close asChild><IconButton icon="x" label="Close time picker" className="-mr-2 -mt-1.5 shrink-0" /></RD.Close>
          </div>
          <div className="flex items-center justify-between bg-blush px-5 py-3.5">
            <div className="display tnum flex items-baseline text-[2.6rem] font-semibold leading-none" role="group" aria-label="Selected time">
              <button type="button" aria-pressed={mode === 'hour'} onClick={() => switchMode('hour')} className={cn('px-1.5 transition-colors', mode === 'hour' ? 'bg-accent' : 'text-muted hover:text-ink')}>{hour12}</button>
              <span className="px-0.5 text-muted">:</span>
              <button type="button" aria-pressed={mode === 'minute'} onClick={() => switchMode('minute')} className={cn('px-1.5 transition-colors', mode === 'minute' ? 'bg-accent' : 'text-muted hover:text-ink')}>{pad(minute)}</button>
            </div>
            <div role="group" aria-label="AM or PM" className="flex flex-col border border-line-strong">
              {(['AM', 'PM'] as const).map((p) => (
                <button key={p} type="button" aria-pressed={period === p} disabled={![12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].some((h) => hourOk(h, p))} onClick={() => switchPeriod(p)}
                  className={cn('px-3 py-1.5 text-sm font-semibold transition-colors disabled:opacity-35', period === p ? 'bg-action text-surface' : 'bg-surface hover:bg-accent')}>{p}</button>
              ))}
            </div>
          </div>
          <p className="px-5 pt-3 text-xs font-semibold uppercase tracking-[0.12em] text-muted" aria-live="polite">{mode === 'hour' ? 'Choose the hour' : 'Choose the minute'}</p>
          <div className="flex justify-center px-5 pb-4 pt-2">
            <div ref={dialRef} className="relative touch-none select-none rounded-full bg-blush" style={{ width: SIZE, height: SIZE }} onPointerDown={onDialPointer} onKeyDown={onDialKey} role="group" aria-label={mode === 'hour' ? 'Hours' : 'Minutes'}>
              <span aria-hidden="true" className="absolute size-2 rounded-full bg-action" style={{ left: C - 4, top: C - 4 }} />
              <motion.span aria-hidden="true" className="absolute w-0.5 bg-action" initial={false} animate={{ rotate: hand }} transition={{ type: 'spring', stiffness: 380, damping: 34 }} style={{ left: C - 1, top: C - R, height: R, transformOrigin: '50% 100%' }} />
              <motion.span aria-hidden="true" className="absolute size-10 rounded-full bg-action/15" initial={false} animate={{ left: tip.x - 20, top: tip.y - 20 }} transition={{ type: 'spring', stiffness: 380, damping: 34 }} />
              {numbers.map((n, i) => {
                const p = polar(i * 30, R)
                const ok = isOk(n)
                const on = n === selected
                return (
                  <button
                    key={`${mode}-${n}`} type="button" data-n={n} disabled={!ok} tabIndex={on ? 0 : -1} aria-pressed={on}
                    aria-label={mode === 'hour' ? `${n} o'clock` : `${n} minutes`}
                    onClick={(e) => { if (e.detail === 0) select(n) }}
                    className={cn('tnum absolute flex size-9 items-center justify-center rounded-full text-[0.95rem] font-medium transition-colors', on ? 'bg-action text-surface' : 'text-ink hover:bg-accent', !ok && 'cursor-not-allowed opacity-30 hover:bg-transparent')}
                    style={{ left: p.x - 18, top: p.y - 18 }}
                  >{mode === 'hour' ? n : pad(n)}</button>
                )
              })}
            </div>
          </div>
          <div className="flex justify-end gap-3 border-t border-line bg-porcelain px-5 py-3">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={confirm}>OK</Button>
          </div>
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  )
}
