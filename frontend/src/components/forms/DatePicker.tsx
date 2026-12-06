import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import * as RP from '@radix-ui/react-popover'
import { cn } from '@/utils/cn'
import { todayPkt } from '@/utils/format'
import { Icon } from '@/components/ui/Icon'
import { controlClasses, popSurface } from './Select'

// Dates are plain YYYY-MM-DD strings handled in UTC so the browser time zone never shifts a day
const pad = (n: number) => String(n).padStart(2, '0')
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`
const parts = (s: string) => { const [y, m, d] = s.split('-').map(Number) as [number, number, number]; return { y, m: m - 1, d } }
const utc = (s: string) => { const { y, m, d } = parts(s); return new Date(Date.UTC(y, m, d)) }
const fromUtc = (dt: Date) => iso(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate())
const shiftDays = (s: string, n: number) => { const dt = utc(s); dt.setUTCDate(dt.getUTCDate() + n); return fromUtc(dt) }
function shiftMonths(s: string, n: number) {
  const { y, m, d } = parts(s)
  const target = new Date(Date.UTC(y, m + n, 1))
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  return iso(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d, last))
}
const weekdayMon = (s: string) => (utc(s).getUTCDay() + 6) % 7
const fmtLabel = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const fmtMonth = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const fmtFull = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']

interface DatePickerProps {
  id?: string; value: string; onChange: (v: string) => void; onBlur?: () => void
  min?: string; max?: string; placeholder?: string; disabled?: boolean; className?: string; clearable?: boolean
  'aria-label'?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string
}

// Custom calendar popover: month grid, arrow-key navigation, min/max, PKT "today"
export function DatePicker({ id, value, onChange, onBlur, min, max, placeholder = 'Select date', disabled, className, clearable, ...aria }: DatePickerProps) {
  const today = todayPkt()
  const [open, setOpen] = useState(false)
  const [focusDate, setFocusDate] = useState(value || today)
  const gridRef = useRef<HTMLDivElement>(null)
  const moveFocus = useRef(false)

  const inRange = (d: string) => (!min || d >= min) && (!max || d <= max)
  const clamp = (d: string) => (min && d < min ? min : max && d > max ? max : d)

  useEffect(() => {
    if (!open || !moveFocus.current) return
    moveFocus.current = false
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${focusDate}"]`)?.focus()
  }, [focusDate, open])

  const { y, m } = parts(focusDate)
  const monthStart = iso(y, m, 1)
  const weeks = useMemo(() => {
    const lead = weekdayMon(monthStart)
    const count = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
    const cells: Array<string | null> = [...Array<null>(lead).fill(null), ...Array.from({ length: count }, (_, i) => iso(y, m, i + 1))]
    while (cells.length % 7) cells.push(null)
    return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7))
  }, [monthStart, y, m])

  const go = (next: string) => { if (!inRange(next)) return; moveFocus.current = true; setFocusDate(next) }
  const onKey = (e: KeyboardEvent) => {
    const map: Record<string, string> = {
      ArrowLeft: shiftDays(focusDate, -1), ArrowRight: shiftDays(focusDate, 1), ArrowUp: shiftDays(focusDate, -7), ArrowDown: shiftDays(focusDate, 7),
      PageUp: shiftMonths(focusDate, -1), PageDown: shiftMonths(focusDate, 1),
      Home: shiftDays(focusDate, -weekdayMon(focusDate)), End: shiftDays(focusDate, 6 - weekdayMon(focusDate)),
    }
    const next = map[e.key]
    if (next) { e.preventDefault(); go(next) }
  }
  const pick = (d: string) => { onChange(d); setOpen(false) }
  const prevDisabled = Boolean(min && shiftDays(monthStart, -1) < min)
  const nextDisabled = Boolean(max && shiftMonths(monthStart, 1) > max)

  return (
    <RP.Root open={open} onOpenChange={(o) => { if (o) setFocusDate(clamp(value || today)); setOpen(o); if (!o) onBlur?.() }}>
      <RP.Trigger asChild>
        <button
          id={id} type="button" disabled={disabled} {...aria}
          className={cn(controlClasses, 'group flex items-center justify-between gap-2 text-left', !value && 'text-muted', className)}
        >
          <span className="min-w-0 flex-1 truncate tnum">{value ? fmtLabel.format(utc(value)) : placeholder}</span>
          <Icon name="calendar" size={16} className="shrink-0 text-muted transition-colors group-hover:text-ink" />
        </button>
      </RP.Trigger>
      <RP.Portal>
        <RP.Content
          align="start" sideOffset={4} collisionPadding={12} aria-label="Choose date"
          onOpenAutoFocus={(e) => { e.preventDefault(); requestAnimationFrame(() => gridRef.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus()) }}
          className={cn(popSurface, 'w-[19rem] max-w-[calc(100vw-1.5rem)] p-3')}
        >
          <div className="mb-2 flex items-center justify-between">
            <button type="button" aria-label="Previous month" disabled={prevDisabled} onClick={() => { moveFocus.current = false; setFocusDate(clamp(shiftMonths(focusDate, -1))) }}
              className="flex size-8 items-center justify-center rounded-sm text-ink transition-colors hover:bg-accent disabled:opacity-35 disabled:hover:bg-transparent"><Icon name="chevronLeft" size={18} /></button>
            <p className="display text-[1.05rem] font-semibold" aria-live="polite">{fmtMonth.format(utc(monthStart))}</p>
            <button type="button" aria-label="Next month" disabled={nextDisabled} onClick={() => { moveFocus.current = false; setFocusDate(clamp(shiftMonths(focusDate, 1))) }}
              className="flex size-8 items-center justify-center rounded-sm text-ink transition-colors hover:bg-accent disabled:opacity-35 disabled:hover:bg-transparent"><Icon name="chevronRight" size={18} /></button>
          </div>
          <div ref={gridRef} role="grid" aria-label={fmtMonth.format(utc(monthStart))} onKeyDown={onKey}>
            <div role="row" className="grid grid-cols-7 border-b border-line pb-1">
              {WEEKDAYS.map((w) => <span key={w} role="columnheader" className="text-center text-[0.7rem] font-semibold uppercase tracking-wider text-muted">{w}</span>)}
            </div>
            {weeks.map((week, wi) => (
              <div role="row" key={wi} className="grid grid-cols-7">
                {week.map((d, di) => d === null ? <span key={di} role="gridcell" aria-hidden="true" /> : (
                  <span key={d} role="gridcell" aria-selected={d === value} className="p-0.5">
                    <button
                      type="button" data-date={d} tabIndex={d === focusDate ? 0 : -1} disabled={!inRange(d)} onClick={() => pick(d)}
                      aria-label={fmtFull.format(utc(d))} aria-current={d === today ? 'date' : undefined}
                      className={cn(
                        'tnum relative flex h-8 w-full items-center justify-center rounded-sm text-sm transition-colors',
                        d === value ? 'bg-action font-semibold text-surface' : 'hover:bg-accent',
                        d === today && d !== value && 'font-semibold text-ink after:absolute after:bottom-1 after:h-0.5 after:w-3 after:bg-action',
                        !inRange(d) && 'cursor-not-allowed text-line-strong opacity-45 hover:bg-transparent',
                      )}
                    >{parts(d).d}</button>
                  </span>
                ))}
              </div>
            ))}
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
            <button type="button" disabled={!inRange(today)} onClick={() => pick(today)} className="rounded-sm px-2 py-1 text-sm font-semibold text-action underline-offset-4 hover:underline disabled:opacity-40">Today</button>
            {clearable && value ? <button type="button" onClick={() => { onChange(''); setOpen(false) }} className="rounded-sm px-2 py-1 text-sm text-muted underline-offset-4 hover:text-ink hover:underline">Clear</button> : null}
          </div>
        </RP.Content>
      </RP.Portal>
    </RP.Root>
  )
}
