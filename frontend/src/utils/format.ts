// Money and PKT (UTC+05:00, no DST) date helpers. The workspace always renders in Asia/Karachi.
const PKT_MS = 5 * 3600 * 1000
const DAY_MS = 86_400_000
const pad = (n: number) => String(n).padStart(2, '0')

const fmt = (opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', ...opts })
const timeFmt = fmt({ hour: 'numeric', minute: '2-digit', hour12: true })
const dayFmt = fmt({ weekday: 'short', day: 'numeric', month: 'short' })
const longDayFmt = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

export function formatMoney(value: number): string {
  const hasFraction = Math.abs(value % 1) > 0
  return `PKR ${value.toLocaleString('en-US', { minimumFractionDigits: hasFraction ? 2 : 0, maximumFractionDigits: 2 })}`
}

export const formatTime = (iso: string) => timeFmt.format(new Date(iso)).replace(/\s?([ap])m/i, (_m, p: string) => ` ${p.toUpperCase()}M`)
export const formatDay = (iso: string) => dayFmt.format(new Date(iso))
export const formatLongDay = (iso: string) => longDayFmt.format(new Date(iso))
export const formatDayTime = (iso: string) => `${formatDay(iso)}, ${formatTime(iso)}`
export const formatTimeRange = (a: string, b: string) => `${formatTime(a)} – ${formatTime(b)}`

/** YYYY-MM-DD of an instant as seen in PKT */
export function pktDate(iso: string | Date): string {
  const d = new Date((typeof iso === 'string' ? new Date(iso) : iso).getTime() + PKT_MS)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}
/** HH:mm of an instant as seen in PKT */
export function pktTime(iso: string | Date): string {
  const d = new Date((typeof iso === 'string' ? new Date(iso) : iso).getTime() + PKT_MS)
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}
/** PKT wall-clock date + time to a UTC ISO string with Z */
export function pktToIso(date: string, time: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const [h, min] = time.split(':').map(Number) as [number, number]
  return new Date(Date.UTC(y, m - 1, d, h, min) - PKT_MS).toISOString().replace('.000Z', 'Z')
}
export const todayPkt = () => pktDate(new Date())

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const t = new Date(Date.UTC(y, m - 1, d) + days * DAY_MS)
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}
/** Monday of the week containing the PKT date */
export function weekStart(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return addDays(date, -((dow + 6) % 7))
}
/** [fromUtc, toUtc) covering whole PKT days: startDate inclusive, endDate exclusive */
export function pktRange(startDate: string, endDateExclusive: string) {
  return { fromUtc: pktToIso(startDate, '00:00'), toUtc: pktToIso(endDateExclusive, '00:00') }
}
export const pktDayName = (date: string) => longDayFmt.format(new Date(pktToIso(date, '12:00')))
export const pktShortDay = (date: string) => dayFmt.format(new Date(pktToIso(date, '12:00')))

export function countdown(expiresIso: string, nowMs: number): string {
  const s = Math.max(0, Math.floor((new Date(expiresIso).getTime() - nowMs) / 1000))
  return `${Math.floor(s / 60)}:${pad(s % 60)}`
}
/** "1 appointment" / "3 appointments" */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export const phoneDisplay = (p: string | null) => p ?? ''
