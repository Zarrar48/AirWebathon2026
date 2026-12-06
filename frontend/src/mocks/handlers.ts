// DEV-ONLY stateful mock of the NafaFlow v1.0 contract. All data is synthetic.
// Implements cancellation -> ranking -> offer -> accept/decline -> metrics so the UI can be exercised without the API.
import { http, HttpResponse } from 'msw'
import type {
  AppUser, Appointment, Candidate, CaseStatus, Customer, Dashboard, OfferStatus, OfferSummary, Priority, RecoveryCase,
  Role, Service, SessionUser, Staff, WaitlistEntry, WaitlistStatus,
} from '@/types/api'
import { addDays, pktTime, pktToIso, todayPkt } from '@/utils/format'

const BASE = '/api/v1'
const MIN = 60_000
const uuid = () => crypto.randomUUID()
const nowMs = () => Date.now()
const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z')

interface ApptRow extends Omit<Appointment, 'customerName' | 'staffName' | 'serviceName'> { cancelledAt: number | null }
interface WaitRow { id: string; customerId: string; serviceId: string; preferredStaffId: string | null; from: number; to: number; created: number; consent: boolean; priority: Priority; status: WaitlistStatus }
interface CaseRow { id: string; originalId: string; replacementId: string | null; status: CaseStatus; closeReason: string | null; closeCode: string | null; created: number }
interface OfferRow { id: string; caseId: string; waitId: string; token: string; score: number; status: OfferStatus; expires: number; responded: number | null }

const business = { id: uuid(), name: 'Rose & Co Studio', timeZone: 'Asia/Karachi', currency: 'PKR' as const, workStart: '09:00', workEnd: '21:00' }
// Dev convenience: keep the mock session across hot reloads (synthetic data only)
let user: SessionUser | null = JSON.parse(sessionStorage.getItem('nf-mock-user') ?? 'null') as SessionUser | null
const setUser = (u: SessionUser | null) => { user = u; sessionStorage.setItem('nf-mock-user', JSON.stringify(u)) }

const services: Service[] = []
const staff: Staff[] = []
const customers: Customer[] = []
const appts: ApptRow[] = []
const waits: WaitRow[] = []
const cases: CaseRow[] = []
const offers: OfferRow[] = []

function seed() {
  const hair = { id: uuid(), name: 'Hair Styling', durationMinutes: 60, price: 3000, isActive: true }
  const makeup = { id: uuid(), name: 'Bridal Makeup', durationMinutes: 120, price: 12000, isActive: true }
  const mani = { id: uuid(), name: 'Manicure', durationMinutes: 45, price: 1800, isActive: true }
  services.push(hair, makeup, mani)
  const ayesha = { id: uuid(), name: 'Ayesha', isActive: true }
  const sana = { id: uuid(), name: 'Sana', isActive: true }
  staff.push(ayesha, sana)
  const mk = (name: string, phone: string) => { const c: Customer = { id: uuid(), name, email: null, phone, isActive: true }; customers.push(c); return c }
  const a = mk('Maryam Khan', '+923001110001')
  const b = mk('Hira Siddiqui', '+923001110002')
  const c = mk('Noor Fatima', '+923001110003')
  const d = mk('Zainab Ali', '+923001110004')
  const e = mk('Areeba Malik', '+923001110005')

  const tomorrow = addDays(todayPkt(), 1)
  const slot = (day: string, hhmm: string, svc: Service, st: Staff, cust: Customer) => {
    const start = new Date(pktToIso(day, hhmm)).getTime()
    appts.push({
      id: uuid(), customerId: cust.id, staffId: st.id, serviceId: svc.id,
      startAtUtc: iso(start), endAtUtc: iso(start + svc.durationMinutes * MIN), price: svc.price, status: 'confirmed',
      notes: null, cancelReason: null, cancelledAtUtc: null, recoveryCaseId: null, cancelledAt: null, paymentStatus: 'unpaid', paidAtUtc: null,
    })
  }
  slot(tomorrow, '14:00', hair, ayesha, a)
  slot(tomorrow, '11:00', mani, sana, e)
  slot(addDays(todayPkt(), 2), '10:00', makeup, sana, c)

  const wait = (cust: Customer, from: string, to: string, priority: Priority, consent: boolean, ageHours: number) =>
    waits.push({ id: uuid(), customerId: cust.id, serviceId: hair.id, preferredStaffId: null, from: new Date(pktToIso(tomorrow, from)).getTime(), to: new Date(pktToIso(tomorrow, to)).getTime(), created: nowMs() - ageHours * 3_600_000, consent, priority, status: 'waiting' })
  wait(b, '13:00', '17:00', 'high', true, 30)
  wait(c, '12:00', '18:00', 'normal', true, 5)
  wait(d, '13:00', '17:00', 'normal', false, 5)
}
seed()

// ---- helpers ----
const problem = (status: number, title: string, detail?: string, errors?: Record<string, string[]>) =>
  HttpResponse.json({ type: `https://httpstatuses.io/${status}`, title, status, detail, traceId: uuid(), errors }, { status, headers: { 'Content-Type': 'application/problem+json' } })
const guard = () => (user ? null : problem(401, 'Unauthorized', 'Sign in to continue.'))
const ownerOnly = () => (user?.role === 'owner' ? null : problem(403, 'Forbidden', 'Only the owner can change this.'))
const managerUp = () => (user?.role === 'owner' || user?.role === 'manager' ? null : problem(403, 'Forbidden', 'Only an owner or manager can change this.'))

// Mock logins: the demo owner plus one manager and one staff account (mock passwords are not checked)
const mockUsers: Array<Omit<AppUser, 'isCurrent'>> = [
  { id: uuid(), name: 'Rosa Owner', email: 'owner@example.test', role: 'owner', isActive: true, createdAtUtc: iso(nowMs() - 40 * 86_400_000) },
  { id: uuid(), name: 'Maha Manager', email: 'manager@example.test', role: 'manager', isActive: true, createdAtUtc: iso(nowMs() - 12 * 86_400_000) },
  { id: uuid(), name: 'Sana (staff)', email: 'staff@example.test', role: 'staff', isActive: true, createdAtUtc: iso(nowMs() - 3 * 86_400_000) },
]
const toAppUser = (u: Omit<AppUser, 'isCurrent'>): AppUser => ({ ...u, isCurrent: u.id === user?.id })

const svc = (id: string) => services.find((s) => s.id === id)
const stf = (id: string) => staff.find((s) => s.id === id)
const cus = (id: string) => customers.find((s) => s.id === id)
const startOf = (r: { startAtUtc: string }) => new Date(r.startAtUtc).getTime()
const endOf = (r: { endAtUtc: string }) => new Date(r.endAtUtc).getTime()

function toAppt(r: ApptRow): Appointment {
  const { cancelledAt: _c, ...rest } = r
  return { ...rest, customerName: cus(r.customerId)?.name ?? '', staffName: stf(r.staffId)?.name ?? '', serviceName: svc(r.serviceId)?.name ?? '' }
}
const occupies = (r: ApptRow) => r.status === 'confirmed' || r.status === 'completed'
const overlaps = (r: ApptRow, s: number, e: number) => occupies(r) && startOf(r) < e && endOf(r) > s

function paginate<T>(items: T[], url: URL) {
  const page = Math.max(1, Number(url.searchParams.get('page') ?? 1))
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') ?? 20)))
  return { items: items.slice((page - 1) * pageSize, page * pageSize), totalCount: items.length, page, pageSize }
}
const q = (url: URL) => (url.searchParams.get('q') ?? '').toLowerCase()
const byName = <T extends { name: string; id: string }>(a: T, b: T) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)

// ---- recovery engine ----
function lazyExpire() {
  const t = nowMs()
  for (const o of offers) {
    if (o.status === 'pending' && o.expires <= t) {
      o.status = 'expired'
      const c = cases.find((x) => x.id === o.caseId)
      if (c && c.status === 'offered') c.status = startOf(appts.find((a) => a.id === c.originalId)!) > t ? 'open' : 'expired'
    }
  }
  for (const c of cases) {
    const a = appts.find((x) => x.id === c.originalId)!
    if ((c.status === 'open' || c.status === 'offered') && startOf(a) <= t) {
      c.status = 'expired'
      offers.filter((o) => o.caseId === c.id && o.status === 'pending').forEach((o) => { o.status = 'revoked' })
    }
  }
}

function scoreEntry(w: WaitRow, a: ApptRow) {
  const reasons = ['Service match +50', 'Available for entire slot +20']
  let score = 70
  if (w.preferredStaffId && w.preferredStaffId === a.staffId) { score += 10; reasons.push('Preferred staff +10') }
  if (w.priority === 'high') { score += 10; reasons.push('High priority +10') }
  const age = Math.min(10, Math.floor((nowMs() - w.created) / 3_600_000 / 24))
  if (age > 0) { score += age; reasons.push(`Wait age +${age}`) }
  return { score, reasons }
}

function eligible(c: CaseRow): Array<{ w: WaitRow; score: number; reasons: string[] }> {
  const a = appts.find((x) => x.id === c.originalId)!
  const s = startOf(a), e = endOf(a)
  if (s <= nowMs()) return []
  const prior = new Set(offers.filter((o) => o.caseId === c.id).map((o) => o.waitId))
  return waits
    .filter((w) => w.status === 'waiting' && w.consent && w.serviceId === a.serviceId && w.from <= s && w.to >= e
      && (!w.preferredStaffId || w.preferredStaffId === a.staffId) && w.customerId !== a.customerId && !prior.has(w.id)
      && svc(a.serviceId)?.isActive && stf(a.staffId)?.isActive && cus(w.customerId)?.isActive
      && !appts.some((r) => r.customerId === w.customerId && overlaps(r, s, e)) && !appts.some((r) => r.staffId === a.staffId && r.id !== a.id && overlaps(r, s, e)))
    .map((w) => ({ w, ...scoreEntry(w, a) }))
    .sort((x, y) => y.score - x.score || x.w.created - y.w.created || x.w.id.localeCompare(y.w.id))
}

function toCase(c: CaseRow): RecoveryCase {
  const a = appts.find((x) => x.id === c.originalId)!
  const pending = offers.find((o) => o.caseId === c.id && o.status === 'pending')
  return {
    id: c.id, originalAppointmentId: c.originalId, replacementAppointmentId: c.replacementId,
    customerName: cus(a.customerId)?.name ?? '', serviceName: svc(a.serviceId)?.name ?? '', staffName: stf(a.staffId)?.name ?? '',
    startAtUtc: a.startAtUtc, endAtUtc: a.endAtUtc, price: a.price, status: c.status,
    activeOfferId: pending?.id ?? null, activeOfferExpiresAtUtc: pending ? iso(pending.expires) : null, closeReason: c.closeReason,
  }
}

function openCaseFor(a: ApptRow): CaseRow {
  const existing = cases.find((c) => c.originalId === a.id)
  if (existing) return existing
  const c: CaseRow = { id: uuid(), originalId: a.id, replacementId: null, status: startOf(a) > nowMs() ? 'open' : 'expired', closeReason: null, closeCode: null, created: nowMs() }
  cases.push(c)
  return c
}

function closeCase(c: CaseRow, code: string, reason: string, status: CaseStatus = 'closed') {
  c.status = status; c.closeCode = code; c.closeReason = reason
  offers.filter((o) => o.caseId === c.id && o.status === 'pending').forEach((o) => { o.status = 'revoked' })
}

// Staff filled the slot manually: close any open/offered case whose slot is now blocked
function reconcileManualFill() {
  for (const c of cases) {
    if (c.status !== 'open' && c.status !== 'offered') continue
    const a = appts.find((x) => x.id === c.originalId)!
    if (appts.some((r) => r.id !== a.id && r.staffId === a.staffId && overlaps(r, startOf(a), endOf(a)))) closeCase(c, 'manualFill', 'Slot was filled manually')
  }
}

function summarize(o: OfferRow): OfferSummary {
  const w = waits.find((x) => x.id === o.waitId)!
  return { id: o.id, waitlistEntryId: o.waitId, customerName: cus(w.customerId)?.name ?? '', score: o.score, status: o.status, expiresAtUtc: iso(o.expires), respondedAtUtc: o.responded ? iso(o.responded) : null }
}

function toWait(w: WaitRow): WaitlistEntry {
  return {
    id: w.id, customerId: w.customerId, serviceId: w.serviceId, customerName: cus(w.customerId)?.name ?? '', serviceName: svc(w.serviceId)?.name ?? '',
    preferredStaffId: w.preferredStaffId, preferredStaffName: w.preferredStaffId ? stf(w.preferredStaffId)?.name ?? null : null,
    availableFromUtc: iso(w.from), availableToUtc: iso(w.to), createdAtUtc: iso(w.created), consentToContact: w.consent, priority: w.priority, status: w.status,
  }
}

function publicOfferView(token: string) {
  lazyExpire()
  const o = offers.find((x) => x.token === token)
  if (!o) return { error: problem(404, 'Not found', 'This offer link is not valid.') }
  const c = cases.find((x) => x.id === o.caseId)!
  const a = appts.find((x) => x.id === c.originalId)!
  return { o, c, a }
}

const toMin = (hhmm: string) => { const [h = 0, m = 0] = hhmm.split(':').map(Number); return h * 60 + m }
const validHours = (s: number, e: number) => {
  const st = toMin(pktTime(new Date(s)))
  const rawEnd = toMin(pktTime(new Date(e))), en = rawEnd <= st ? rawEnd + 1440 : rawEnd
  return st >= toMin(business.workStart) && en <= toMin(business.workEnd) && en > st && (e - s) < 24 * 60 * MIN
}

export const handlers = [
  http.get(`${BASE}/health`, () => HttpResponse.json({ status: 'healthy' })),
  http.get(`${BASE}/auth/csrf`, () => HttpResponse.json({ csrfToken: 'mock-csrf-token' })),
  http.post(`${BASE}/auth/register`, async ({ request }) => {
    const b = (await request.json()) as { businessName: string; name: string; email: string; password: string }
    if (b.password.length < 10) return problem(400, 'Validation failed', undefined, { password: ['Use at least 10 characters.'] })
    business.name = b.businessName
    const owner = { id: uuid(), name: b.name, email: b.email, role: 'owner' as Role, isActive: true, createdAtUtc: iso(nowMs()) }
    mockUsers.splice(0, mockUsers.length, owner)
    setUser({ id: owner.id, name: owner.name, email: owner.email, role: 'owner' })
    return HttpResponse.json({ user, business }, { status: 201 })
  }),
  http.post(`${BASE}/auth/login`, async ({ request }) => {
    const b = (await request.json()) as { email: string; password: string }
    if (!b.password) return problem(401, 'Invalid credentials', 'Email or password is incorrect.')
    const email = b.email.trim().toLowerCase()
    const known = mockUsers.find((u) => u.email === email) ?? mockUsers.find((u) => u.role === (email.startsWith('staff') ? 'staff' : email.startsWith('manager') ? 'manager' : 'owner'))
    if (!known || !known.isActive) return problem(401, 'Invalid credentials', 'Email or password is incorrect.')
    setUser({ id: known.id, name: known.name, email: known.email, role: known.role })
    return HttpResponse.json({ user, business })
  }),
  http.get(`${BASE}/auth/me`, () => guard() ?? HttpResponse.json({ user, business })),
  http.post(`${BASE}/auth/logout`, () => { setUser(null); return new HttpResponse(null, { status: 204 }) }),
  http.post(`${BASE}/auth/change-password`, async ({ request }) => {
    const denied = guard(); if (denied) return denied
    const b = (await request.json()) as { currentPassword?: string; newPassword?: string }
    if (!b.currentPassword) return problem(400, 'Validation failed', undefined, { currentPassword: ['Enter your current password.'] })
    if ((b.newPassword ?? '').length < 10) return problem(400, 'Validation failed', undefined, { newPassword: ['Use at least 10 characters.'] })
    if (b.newPassword === b.currentPassword) return problem(400, 'Validation failed', undefined, { newPassword: ['Choose a password different from the current one.'] })
    if (b.currentPassword === 'wrong-password') return problem(400, 'Validation failed', undefined, { currentPassword: ['Current password is incorrect.'] })
    return new HttpResponse(null, { status: 204 })
  }),

  // User management (owner only)
  http.get(`${BASE}/users`, ({ request }) => {
    const denied = guard() ?? ownerOnly(); if (denied) return denied
    const url = new URL(request.url); const role = url.searchParams.get('role'); const active = url.searchParams.get('active')
    const rows = mockUsers.filter((u) => (!role || u.role === role) && (active === null || String(u.isActive) === active) && (!q(url) || `${u.name} ${u.email}`.toLowerCase().includes(q(url)))).sort(byName)
    return HttpResponse.json(paginate(rows.map(toAppUser), url))
  }),
  http.post(`${BASE}/users`, async ({ request }) => {
    const denied = guard() ?? ownerOnly(); if (denied) return denied
    const b = (await request.json()) as { name: string; email: string; role: Role; password: string }
    const errs: Record<string, string[]> = {}
    if ((b.name ?? '').trim().length < 2) errs.name = ['Enter at least 2 characters.']
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email ?? '')) errs.email = ['Enter a valid email address.']
    if (!['owner', 'manager', 'staff'].includes(b.role)) errs.role = ['Choose owner, manager or staff.']
    if ((b.password ?? '').length < 10) errs.password = ['Use at least 10 characters.']
    if (Object.keys(errs).length) return problem(400, 'Validation failed', undefined, errs)
    const email = b.email.trim().toLowerCase()
    if (mockUsers.some((u) => u.email === email)) return problem(409, 'Conflict', 'A user with this email already exists.')
    const created = { id: uuid(), name: b.name.trim(), email, role: b.role, isActive: true, createdAtUtc: iso(nowMs()) }
    mockUsers.push(created)
    return HttpResponse.json(toAppUser(created), { status: 201 })
  }),
  http.put(`${BASE}/users/:id`, async ({ request, params }) => {
    const denied = guard() ?? ownerOnly(); if (denied) return denied
    const u = mockUsers.find((x) => x.id === String(params.id)); if (!u) return problem(404, 'Not found')
    const b = (await request.json()) as { name?: string; role?: Role; isActive?: boolean }
    if (u.id === user?.id && ((b.role !== undefined && b.role !== u.role) || (b.isActive !== undefined && b.isActive !== u.isActive)))
      return problem(409, 'Conflict', 'You cannot change your own role or deactivate your own account. Ask another owner to do it.')
    if (b.name !== undefined && b.name.trim().length < 2) return problem(400, 'Validation failed', undefined, { name: ['Enter at least 2 characters.'] })
    const wasOwner = u.role === 'owner' && u.isActive
    const next = { ...u, ...(b.name !== undefined ? { name: b.name.trim() } : {}), ...(b.role ? { role: b.role } : {}), ...(b.isActive !== undefined ? { isActive: b.isActive } : {}) }
    if (wasOwner && !(next.role === 'owner' && next.isActive) && mockUsers.filter((x) => x.role === 'owner' && x.isActive).length < 2) return problem(409, 'Conflict', 'The business needs at least one active owner.')
    Object.assign(u, next)
    return HttpResponse.json(toAppUser(u))
  }),
  http.post(`${BASE}/users/:id/password`, async ({ request, params }) => {
    const denied = guard() ?? ownerOnly(); if (denied) return denied
    const u = mockUsers.find((x) => x.id === String(params.id)); if (!u) return problem(404, 'Not found')
    if (u.id === user?.id) return problem(409, 'Conflict', 'Use Change password in the account menu to change your own password.')
    const b = (await request.json()) as { password?: string }
    if ((b.password ?? '').length < 10) return problem(400, 'Validation failed', undefined, { password: ['Use at least 10 characters.'] })
    return new HttpResponse(null, { status: 204 })
  }),

  http.get(`${BASE}/business`, () => guard() ?? HttpResponse.json(business)),
  http.put(`${BASE}/business`, async ({ request }) => {
    const denied = guard() ?? ownerOnly(); if (denied) return denied
    const b = (await request.json()) as { name: string }
    if (b.name.trim().length < 2) return problem(400, 'Validation failed', undefined, { name: ['Enter at least 2 characters.'] })
    business.name = b.name.trim()
    return HttpResponse.json(business)
  }),

  http.put(`${BASE}/business/working-hours`, async ({ request }) => {
    const denied = guard() ?? ownerOnly(); if (denied) return denied
    const b = (await request.json()) as { start?: string; end?: string }
    const ok = (t?: string, end = false) => typeof t === 'string' && /^([01]\d|2[0-3]|24):[0-5]\d$/.test(t) && toMin(t) % 15 === 0 && (end || toMin(t) < 1440) && toMin(t) <= 1440
    const errs: Record<string, string[]> = {}
    if (!ok(b.start)) errs.start = ['Start must be a time like 09:00 on a quarter hour.']
    if (!ok(b.end, true)) errs.end = ['End must be a time like 21:00 on a quarter hour.']
    if (!errs.start && !errs.end && toMin(b.end!) - toMin(b.start!) < 60) errs.end = ['Working hours must cover at least one hour.']
    if (errs.start || errs.end) return problem(400, 'Validation failed', undefined, errs)
    business.workStart = b.start!; business.workEnd = b.end!
    return HttpResponse.json(business)
  }),

  // Catalog
  http.get(`${BASE}/services`, ({ request }) => {
    const denied = guard(); if (denied) return denied
    const url = new URL(request.url); const active = url.searchParams.get('active')
    return HttpResponse.json(paginate(services.filter((s) => (!q(url) || s.name.toLowerCase().includes(q(url))) && (active === null || String(s.isActive) === active)).sort(byName), url))
  }),
  http.post(`${BASE}/services`, async ({ request }) => {
    const denied = guard() ?? managerUp(); if (denied) return denied
    const b = (await request.json()) as Omit<Service, 'id'>
    const s = { ...b, id: uuid() }; services.push(s)
    return HttpResponse.json(s, { status: 201 })
  }),
  http.put(`${BASE}/services/:id`, async ({ request, params }) => {
    const denied = guard() ?? managerUp(); if (denied) return denied
    const s = svc(String(params.id)); if (!s) return problem(404, 'Not found')
    const b = (await request.json()) as Omit<Service, 'id'>
    if (!b.isActive && appts.some((a) => a.serviceId === s.id && a.status === 'confirmed' && startOf(a) > nowMs())) return problem(409, 'Conflict', 'This service has future confirmed appointments.')
    Object.assign(s, b)
    return HttpResponse.json(s)
  }),
  http.get(`${BASE}/staff`, ({ request }) => {
    const denied = guard(); if (denied) return denied
    const url = new URL(request.url); const active = url.searchParams.get('active')
    return HttpResponse.json(paginate(staff.filter((s) => (!q(url) || s.name.toLowerCase().includes(q(url))) && (active === null || String(s.isActive) === active)).sort(byName), url))
  }),
  http.post(`${BASE}/staff`, async ({ request }) => {
    const denied = guard() ?? managerUp(); if (denied) return denied
    const b = (await request.json()) as Omit<Staff, 'id'>
    const s = { ...b, id: uuid() }; staff.push(s)
    return HttpResponse.json(s, { status: 201 })
  }),
  http.put(`${BASE}/staff/:id`, async ({ request, params }) => {
    const denied = guard() ?? managerUp(); if (denied) return denied
    const s = stf(String(params.id)); if (!s) return problem(404, 'Not found')
    const b = (await request.json()) as Omit<Staff, 'id'>
    if (!b.isActive && appts.some((a) => a.staffId === s.id && a.status === 'confirmed' && startOf(a) > nowMs())) return problem(409, 'Conflict', 'This team member has future confirmed appointments.')
    Object.assign(s, b)
    return HttpResponse.json(s)
  }),
  http.get(`${BASE}/customers`, ({ request }) => {
    const denied = guard(); if (denied) return denied
    const url = new URL(request.url)
    const active = url.searchParams.get('active')
    return HttpResponse.json(paginate(customers.filter((c) => (active === null || c.isActive === (active === 'true')) && (!q(url) || `${c.name} ${c.email ?? ''} ${c.phone ?? ''}`.toLowerCase().includes(q(url)))).sort(byName), url))
  }),
  http.post(`${BASE}/customers`, async ({ request }) => {
    const denied = guard(); if (denied) return denied
    const b = (await request.json()) as { name: string; email?: string; phone?: string; isActive?: boolean }
    if (!b.email && !b.phone) return problem(400, 'Validation failed', undefined, { phone: ['Add a phone number or an email.'] })
    const c: Customer = { id: uuid(), name: b.name, email: b.email || null, phone: b.phone || null, isActive: b.isActive ?? true }; customers.push(c)
    return HttpResponse.json(c, { status: 201 })
  }),
  http.put(`${BASE}/customers/:id`, async ({ request, params }) => {
    const denied = guard(); if (denied) return denied
    const c = cus(String(params.id)); if (!c) return problem(404, 'Not found')
    const b = (await request.json()) as { name: string; email?: string; phone?: string; isActive?: boolean }
    const isActive = b.isActive ?? c.isActive
    if (c.isActive && !isActive && appts.some((r) => r.customerId === c.id && r.status === 'confirmed' && startOf(r) > nowMs())) return problem(409, 'Conflict', 'This customer has upcoming appointments. Cancel them before deactivating the customer.')
    Object.assign(c, { name: b.name, email: b.email || null, phone: b.phone || null, isActive })
    return HttpResponse.json(c)
  }),

  // Appointments
  http.get(`${BASE}/appointments`, ({ request }) => {
    const denied = guard(); if (denied) return denied
    lazyExpire()
    const url = new URL(request.url); const p = url.searchParams
    const from = p.get('fromUtc') ? new Date(p.get('fromUtc')!).getTime() : -Infinity
    const to = p.get('toUtc') ? new Date(p.get('toUtc')!).getTime() : Infinity
    const rows = appts.map(toAppt).filter((a) => startOf(a) >= from && startOf(a) < to
      && (!p.get('staffId') || a.staffId === p.get('staffId')) && (!p.get('status') || a.status === p.get('status'))
      && (!q(url) || `${a.customerName} ${a.serviceName} ${a.staffName}`.toLowerCase().includes(q(url))))
      .sort((x, y) => startOf(x) - startOf(y) || x.id.localeCompare(y.id))
    return HttpResponse.json(paginate(rows, url))
  }),
  http.get(`${BASE}/appointments/:id`, ({ params }) => {
    const denied = guard(); if (denied) return denied
    const a = appts.find((x) => x.id === params.id); return a ? HttpResponse.json(toAppt(a)) : problem(404, 'Not found')
  }),
  http.post(`${BASE}/appointments`, async ({ request }) => {
    const denied = guard(); if (denied) return denied
    const b = (await request.json()) as { customerId: string; staffId: string; serviceId: string; startAtUtc: string; notes?: string }
    const s = svc(b.serviceId), st = stf(b.staffId), cu = cus(b.customerId)
    if (!s || !st || !cu) return problem(404, 'Not found', 'Customer, staff or service was not found.')
    if (!cu.isActive) return problem(400, 'Validation failed', undefined, { customerId: ['This customer is inactive.'] })
    const start = new Date(b.startAtUtc).getTime(), end = start + s.durationMinutes * MIN
    if (!s.isActive || !st.isActive) return problem(409, 'Conflict', 'The service or team member is inactive.')
    if (start <= nowMs()) return problem(400, 'Validation failed', undefined, { startAtUtc: ['Choose a future time.'] })
    if (!validHours(start, end)) return problem(400, 'Validation failed', undefined, { startAtUtc: [`Appointments must fall within this business's working hours ${business.workStart}-${business.workEnd} PKT.`] })
    if (appts.some((r) => r.staffId === st.id && overlaps(r, start, end))) return problem(409, 'Conflict', `${st.name} already has an appointment in this time.`)
    if (appts.some((r) => r.customerId === cu.id && overlaps(r, start, end))) return problem(409, 'Conflict', `${cu.name} already has an appointment in this time.`)
    const row: ApptRow = { id: uuid(), customerId: cu.id, staffId: st.id, serviceId: s.id, startAtUtc: iso(start), endAtUtc: iso(end), price: s.price, status: 'confirmed', notes: b.notes?.trim() || null, cancelReason: null, cancelledAtUtc: null, recoveryCaseId: null, cancelledAt: null, paymentStatus: 'unpaid', paidAtUtc: null }
    appts.push(row)
    reconcileManualFill()
    return HttpResponse.json(toAppt(row), { status: 201 })
  }),
  http.post(`${BASE}/appointments/:id/payment`, async ({ request, params }) => {
    const denied = guard(); if (denied) return denied
    const a = appts.find((x) => x.id === params.id); if (!a) return problem(404, 'Not found')
    const b = (await request.json()) as { paid?: unknown }
    if (typeof b.paid !== 'boolean') return problem(400, 'Validation failed', undefined, { paid: ['Paid must be true or false.'] })
    if (b.paid && a.status === 'cancelled' && a.paymentStatus !== 'paid') return problem(409, 'Conflict', 'A cancelled appointment cannot be marked paid.')
    const target = b.paid ? 'paid' : 'unpaid'
    if (a.paymentStatus !== target) { a.paymentStatus = target; a.paidAtUtc = b.paid ? iso(nowMs()) : null }
    return HttpResponse.json(toAppt(a))
  }),
  http.post(`${BASE}/appointments/:id/cancel`, async ({ request, params }) => {
    const denied = guard(); if (denied) return denied
    lazyExpire()
    const a = appts.find((x) => x.id === params.id); if (!a) return problem(404, 'Not found')
    const b = (await request.json()) as { reason: string }
    if (a.status === 'cancelled') return HttpResponse.json({ appointment: toAppt(a), recoveryCase: toCase(openCaseFor(a)) })
    if (a.status !== 'confirmed') return problem(409, 'Conflict', 'Only confirmed appointments can be cancelled.')
    if (!b.reason?.trim()) return problem(400, 'Validation failed', undefined, { reason: ['Enter a reason.'] })
    // Cancelling a replacement closes the prior recovered case
    const prior = a.recoveryCaseId ? cases.find((c) => c.id === a.recoveryCaseId) : undefined
    if (prior) closeCase(prior, 'replacementCancelled', 'Replacement appointment was cancelled')
    a.status = 'cancelled'; a.cancelReason = b.reason.trim(); a.cancelledAt = nowMs(); a.cancelledAtUtc = iso(nowMs())
    const c = openCaseFor(a); a.recoveryCaseId = a.recoveryCaseId && prior ? a.recoveryCaseId : c.id
    return HttpResponse.json({ appointment: toAppt(a), recoveryCase: toCase(c) })
  }),
  http.post(`${BASE}/appointments/:id/complete`, ({ params }) => {
    const denied = guard(); if (denied) return denied
    const a = appts.find((x) => x.id === params.id); if (!a) return problem(404, 'Not found')
    if (a.status !== 'confirmed' || startOf(a) > nowMs()) return problem(409, 'Conflict', 'Only started, confirmed appointments can be completed.')
    a.status = 'completed'; return HttpResponse.json(toAppt(a))
  }),
  http.post(`${BASE}/appointments/:id/no-show`, ({ params }) => {
    const denied = guard(); if (denied) return denied
    const a = appts.find((x) => x.id === params.id); if (!a) return problem(404, 'Not found')
    if (a.status !== 'confirmed' || startOf(a) > nowMs()) return problem(409, 'Conflict', 'Only started, confirmed appointments can be marked no-show.')
    a.status = 'noShow'
    const prior = a.recoveryCaseId ? cases.find((c) => c.id === a.recoveryCaseId) : undefined
    if (prior) closeCase(prior, 'replacementNoShow', 'Replacement was a no-show')
    return HttpResponse.json(toAppt(a))
  }),

  // Waitlist
  http.get(`${BASE}/waitlist`, ({ request }) => {
    const denied = guard(); if (denied) return denied
    const url = new URL(request.url); const p = url.searchParams
    const rows = waits.map(toWait).filter((w) => (!p.get('status') || w.status === p.get('status')) && (!p.get('serviceId') || w.serviceId === p.get('serviceId')) && (!q(url) || w.customerName.toLowerCase().includes(q(url))))
      .sort((x, y) => x.createdAtUtc.localeCompare(y.createdAtUtc) || x.id.localeCompare(y.id))
    return HttpResponse.json(paginate(rows, url))
  }),
  http.post(`${BASE}/waitlist`, async ({ request }) => {
    const denied = guard(); if (denied) return denied
    const b = (await request.json()) as { customerId: string; serviceId: string; preferredStaffId?: string; availableFromUtc: string; availableToUtc: string; consentToContact: boolean; priority: Priority }
    if (new Date(b.availableToUtc) <= new Date(b.availableFromUtc)) return problem(400, 'Validation failed', undefined, { availableToUtc: ['End must be after start.'] })
    if (cus(b.customerId)?.isActive === false) return problem(400, 'Validation failed', undefined, { customerId: ['This customer is inactive.'] })
    const w: WaitRow = { id: uuid(), customerId: b.customerId, serviceId: b.serviceId, preferredStaffId: b.preferredStaffId ?? null, from: new Date(b.availableFromUtc).getTime(), to: new Date(b.availableToUtc).getTime(), created: nowMs(), consent: b.consentToContact, priority: b.priority, status: 'waiting' }
    waits.push(w)
    return HttpResponse.json(toWait(w), { status: 201 })
  }),
  http.put(`${BASE}/waitlist/:id`, async ({ request, params }) => {
    const denied = guard(); if (denied) return denied
    lazyExpire()
    const w = waits.find((x) => x.id === params.id); if (!w) return problem(404, 'Not found')
    if (w.status !== 'waiting' || offers.some((o) => o.waitId === w.id && o.status === 'pending')) return problem(409, 'Conflict', 'Only waiting entries without a pending offer can be edited.')
    const b = (await request.json()) as { customerId: string; serviceId: string; preferredStaffId?: string; availableFromUtc: string; availableToUtc: string; consentToContact: boolean; priority: Priority }
    Object.assign(w, { customerId: b.customerId, serviceId: b.serviceId, preferredStaffId: b.preferredStaffId ?? null, from: new Date(b.availableFromUtc).getTime(), to: new Date(b.availableToUtc).getTime(), consent: b.consentToContact, priority: b.priority })
    return HttpResponse.json(toWait(w))
  }),
  http.post(`${BASE}/waitlist/:id/withdraw`, ({ params }) => {
    const denied = guard(); if (denied) return denied
    const w = waits.find((x) => x.id === params.id); if (!w) return problem(404, 'Not found')
    w.status = 'withdrawn'
    for (const o of offers.filter((x) => x.waitId === w.id && x.status === 'pending')) {
      o.status = 'revoked'
      const c = cases.find((x) => x.id === o.caseId)!
      c.status = startOf(appts.find((a) => a.id === c.originalId)!) > nowMs() ? 'open' : 'expired'
    }
    return HttpResponse.json(toWait(w))
  }),

  // Recovery
  http.get(`${BASE}/recovery`, ({ request }) => {
    const denied = guard(); if (denied) return denied
    lazyExpire()
    const url = new URL(request.url); const p = url.searchParams
    const rows = cases.map(toCase).filter((c) => !p.get('status') || c.status === p.get('status')).sort((x, y) => startOf(x) - startOf(y))
    return HttpResponse.json(paginate(rows, url))
  }),
  http.get(`${BASE}/recovery/:id`, ({ params }) => {
    const denied = guard(); if (denied) return denied
    lazyExpire()
    const c = cases.find((x) => x.id === params.id); return c ? HttpResponse.json(toCase(c)) : problem(404, 'Not found')
  }),
  http.get(`${BASE}/recovery/:id/candidates`, ({ params }) => {
    const denied = guard(); if (denied) return denied
    lazyExpire()
    const c = cases.find((x) => x.id === params.id); if (!c) return problem(404, 'Not found')
    const out: Candidate[] = (c.status === 'open' || c.status === 'offered' ? eligible(c) : []).map(({ w, score, reasons }) => ({ waitlistEntryId: w.id, customerId: w.customerId, customerName: cus(w.customerId)?.name ?? '', score, reasons, createdAtUtc: iso(w.created) }))
    return HttpResponse.json(out)
  }),
  http.get(`${BASE}/recovery/:id/offers`, ({ params }) => {
    const denied = guard(); if (denied) return denied
    lazyExpire()
    return HttpResponse.json(offers.filter((o) => o.caseId === params.id).map(summarize))
  }),
  http.post(`${BASE}/recovery/:id/offers`, async ({ request, params }) => {
    const denied = guard(); if (denied) return denied
    lazyExpire()
    const c = cases.find((x) => x.id === params.id); if (!c) return problem(404, 'Not found')
    if (c.status === 'offered' || offers.some((o) => o.caseId === c.id && o.status === 'pending')) return problem(409, 'Conflict', 'This case already has a pending offer.')
    if (c.status !== 'open') return problem(409, 'Conflict', 'Offers can only be issued for open cases.')
    const body = (await request.json().catch(() => ({}))) as { waitlistEntryId?: string }
    const list = eligible(c)
    const pick = body.waitlistEntryId ? list.find((x) => x.w.id === body.waitlistEntryId) : list[0]
    if (!pick) return problem(409, 'Conflict', 'No eligible candidate is available for this slot.')
    const a = appts.find((x) => x.id === c.originalId)!
    const o: OfferRow = { id: uuid(), caseId: c.id, waitId: pick.w.id, token: `${uuid()}${uuid()}`.replace(/-/g, '').slice(0, 43), score: pick.score, status: 'pending', expires: Math.min(nowMs() + 15 * MIN, startOf(a)), responded: null }
    offers.push(o); c.status = 'offered'
    return HttpResponse.json({ offer: summarize(o), offerUrl: `${location.origin}/offer/${o.token}`, case: toCase(c) }, { status: 201 })
  }),
  http.post(`${BASE}/recovery/:id/close`, async ({ request, params }) => {
    const denied = guard(); if (denied) return denied
    lazyExpire()
    const c = cases.find((x) => x.id === params.id); if (!c) return problem(404, 'Not found')
    const b = (await request.json()) as { reason: string }
    if (!b.reason?.trim()) return problem(400, 'Validation failed', undefined, { reason: ['Enter a reason.'] })
    if (c.status !== 'open' && c.status !== 'offered') return problem(409, 'Conflict', 'Only open or offered cases can be closed.')
    closeCase(c, 'manualClose', b.reason.trim())
    return HttpResponse.json(toCase(c))
  }),

  // Public offer
  http.get(`${BASE}/public/offers/:token`, ({ params }) => {
    const r = publicOfferView(String(params.token)); if ('error' in r) return r.error
    const { o, a } = r
    if (o.status === 'expired') return problem(410, 'Gone', 'This offer has expired.')
    if (o.status === 'revoked') return problem(409, 'Conflict', 'This offer is no longer available.')
    return HttpResponse.json({ businessName: business.name, serviceName: svc(a.serviceId)?.name, staffName: stf(a.staffId)?.name, startAtUtc: a.startAtUtc, endAtUtc: a.endAtUtc, expiresAtUtc: iso(o.expires), price: a.price, currency: 'PKR', status: o.status })
  }),
  http.post(`${BASE}/public/offers/:token/accept`, ({ params }) => {
    const r = publicOfferView(String(params.token)); if ('error' in r) return r.error
    const { o, c, a } = r
    const decision = (id: string | null) => HttpResponse.json({ status: 'accepted', appointmentId: id, businessName: business.name, serviceName: svc(a.serviceId)?.name, startAtUtc: a.startAtUtc })
    if (o.status === 'accepted') return decision(c.replacementId)
    if (o.status === 'expired') return problem(410, 'Gone', 'This offer has expired.')
    if (o.status !== 'pending') return problem(409, 'Conflict', 'This offer is no longer available.')
    const w = waits.find((x) => x.id === o.waitId)!
    const s = startOf(a), e = endOf(a)
    if (c.status !== 'offered' || w.status !== 'waiting' || appts.some((r2) => r2.id !== a.id && (r2.staffId === a.staffId || r2.customerId === w.customerId) && overlaps(r2, s, e))) return problem(409, 'Conflict', 'Sorry, this slot is no longer available.')
    const rep: ApptRow = { id: uuid(), customerId: w.customerId, staffId: a.staffId, serviceId: a.serviceId, startAtUtc: a.startAtUtc, endAtUtc: a.endAtUtc, price: a.price, status: 'confirmed', notes: null, cancelReason: null, cancelledAtUtc: null, recoveryCaseId: c.id, cancelledAt: null, paymentStatus: 'unpaid', paidAtUtc: null }
    appts.push(rep)
    o.status = 'accepted'; o.responded = nowMs(); w.status = 'booked'; c.status = 'recovered'; c.replacementId = rep.id
    return decision(rep.id)
  }),
  http.post(`${BASE}/public/offers/:token/decline`, ({ params }) => {
    const r = publicOfferView(String(params.token)); if ('error' in r) return r.error
    const { o, c, a } = r
    const decision = () => HttpResponse.json({ status: 'declined', appointmentId: null, businessName: business.name, serviceName: svc(a.serviceId)?.name, startAtUtc: a.startAtUtc })
    if (o.status === 'declined') return decision()
    if (o.status === 'accepted') return problem(409, 'Conflict', 'This offer was already accepted.')
    if (o.status === 'expired') return problem(410, 'Gone', 'This offer has expired.')
    if (o.status !== 'pending') return problem(409, 'Conflict', 'This offer is no longer available.')
    o.status = 'declined'; o.responded = nowMs(); c.status = startOf(a) > nowMs() ? 'open' : 'expired'
    return decision()
  }),

  // Dashboard
  http.get(`${BASE}/dashboard`, ({ request }) => {
    const denied = guard(); if (denied) return denied
    lazyExpire()
    const p = new URL(request.url).searchParams
    const from = new Date(p.get('fromUtc')!).getTime(), to = new Date(p.get('toUtc')!).getTime()
    if (!(to > from)) return problem(400, 'Validation failed', undefined, { toUtc: ['End must be after start.'] })
    const inRange = (a: ApptRow) => startOf(a) >= from && startOf(a) < to
    const sum = (rows: ApptRow[]) => rows.reduce((t, r) => t + r.price, 0)
    const rangeCases = cases.filter((c) => inRange(appts.find((a) => a.id === c.originalId)!))
    const orig = (c: CaseRow) => appts.find((a) => a.id === c.originalId)!
    const rep = (c: CaseRow) => appts.find((a) => a.id === c.replacementId)
    const recovered = rangeCases.filter((c) => c.status === 'recovered' && rep(c) && ['confirmed', 'completed'].includes(rep(c)!.status))
    const eligibleCases = rangeCases.filter((c) => c.closeCode !== 'replacementCancelled' && (c.created < startOf(orig(c)) || c.status === 'recovered'))
    const out: Dashboard = {
      fromUtc: iso(from), toUtc: iso(to), currency: 'PKR',
      confirmedBookingValue: sum(appts.filter((a) => inRange(a) && a.status === 'confirmed')),
      completedBookingValue: sum(appts.filter((a) => inRange(a) && a.status === 'completed')),
      atRiskValue: sum(rangeCases.filter((c) => (c.status === 'open' || c.status === 'offered') && startOf(orig(c)) > nowMs()).map(orig)),
      recoveredBookingValue: sum(recovered.map((c) => rep(c)!)),
      realizedRecoveredValue: sum(recovered.filter((c) => rep(c)!.status === 'completed').map((c) => rep(c)!)),
      lostValue: sum(rangeCases.filter((c) => (c.status === 'expired' || c.status === 'closed') && c.closeCode !== 'replacementCancelled' && c.closeCode !== 'manualFill').map(orig)),
      cancelledValue: sum(appts.filter((a) => inRange(a) && a.status === 'cancelled')),
      recoveryRate: eligibleCases.length ? Math.round((recovered.length / eligibleCases.length) * 1000) / 10 : 0,
      confirmedCount: appts.filter((a) => inRange(a) && a.status === 'confirmed').length,
      cancelledCount: appts.filter((a) => inRange(a) && a.status === 'cancelled').length,
      openCaseCount: rangeCases.filter((c) => c.status === 'open' || c.status === 'offered').length,
      recoveredCaseCount: recovered.length, eligibleCaseCount: eligibleCases.length,
    }
    return HttpResponse.json(out)
  }),
]
