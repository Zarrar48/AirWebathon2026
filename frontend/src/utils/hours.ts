import type { SelectOption } from '@/components/forms/Select'

export const clockToMinutes = (hhmm: string): number => { const [h = 0, m = 0] = hhmm.split(':').map(Number); return h * 60 + m }
export const minutesToClock = (min: number): string => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
export const DEFAULT_WORK_START = '09:00'
export const DEFAULT_WORK_END = '21:00'

/** Quarter-hour choices 00:00 ... 24:00 with a 12-hour label */
export function workingHoursOptions(): SelectOption[] {
  const out: SelectOption[] = []
  for (let m = 0; m <= 24 * 60; m += 15) {
    const h = Math.floor(m / 60), mm = m % 60
    const label = m === 24 * 60 ? '12:00 AM (midnight)' : `${h % 12 === 0 ? 12 : h % 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
    out.push({ value: minutesToClock(m), label })
  }
  return out
}
