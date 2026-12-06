import { http, resetCsrf } from './http'
import type {
  AppUser, ChangePasswordIn, Role, UserCreateIn, UserUpdateIn,
  Appointment, AppointmentIn, AppointmentStatus, Business, CancelResult, Candidate, Customer, CustomerIn,
  Dashboard, LoginIn, OfferCreated, OfferSummary, Page, PublicDecision, PublicOffer, RecoveryCase,
  CaseStatus, RegisterIn, Service, ServiceIn, Session, Staff, StaffIn, WaitlistEntry, WaitlistIn, WaitlistStatus,
} from '@/types/api'

interface ListParams { page?: number; pageSize?: number; q?: string }

export const authApi = {
  // Principal changes invalidate the CSRF token, so it is cleared after each of these
  me: (signal?: AbortSignal) => http.get<Session>('/auth/me', undefined, signal, { skipUnauthorizedHandler: true }),
  login: async (body: LoginIn) => { const s = await http.post<Session>('/auth/login', body, { skipUnauthorizedHandler: true }); resetCsrf(); return s },
  register: async (body: RegisterIn) => { const s = await http.post<Session>('/auth/register', body, { skipUnauthorizedHandler: true }); resetCsrf(); return s },
  logout: async () => { await http.post<void>('/auth/logout', {}); resetCsrf() },
  changePassword: (body: ChangePasswordIn) => http.post<void>('/auth/change-password', body),
}

export const usersApi = {
  list: (p: ListParams & { role?: Role; active?: boolean }) => http.get<Page<AppUser>>('/users', p),
  create: (b: UserCreateIn) => http.post<AppUser>('/users', b),
  update: (id: string, b: UserUpdateIn) => http.put<AppUser>(`/users/${id}`, b),
  setPassword: (id: string, password: string) => http.post<void>(`/users/${id}/password`, { password }),
}

export const businessApi = {
  get: () => http.get<Business>('/business'),
  update: (name: string) => http.put<Business>('/business', { name }),
  updateWorkingHours: (start: string, end: string) => http.put<Business>('/business/working-hours', { start, end }),
  uploadLogo: (file: File) => { const body = new FormData(); body.append('file', file); return http.put<Business>('/business/logo', body) },
  removeLogo: () => http.delete('/business/logo'),
}

export const servicesApi = {
  list: (p: ListParams & { active?: boolean }) => http.get<Page<Service>>('/services', p),
  create: (b: ServiceIn) => http.post<Service>('/services', b),
  update: (id: string, b: ServiceIn) => http.put<Service>(`/services/${id}`, b),
}
export const staffApi = {
  list: (p: ListParams & { active?: boolean }) => http.get<Page<Staff>>('/staff', p),
  create: (b: StaffIn) => http.post<Staff>('/staff', b),
  update: (id: string, b: StaffIn) => http.put<Staff>(`/staff/${id}`, b),
}
export const customersApi = {
  list: (p: ListParams & { active?: boolean }) => http.get<Page<Customer>>('/customers', p),
  create: (b: CustomerIn) => http.post<Customer>('/customers', b),
  update: (id: string, b: CustomerIn) => http.put<Customer>(`/customers/${id}`, b),
}

export interface AppointmentFilters extends ListParams { fromUtc?: string; toUtc?: string; staffId?: string; status?: AppointmentStatus }
export const appointmentsApi = {
  list: (p: AppointmentFilters, signal?: AbortSignal) => http.get<Page<Appointment>>('/appointments', { ...p }, signal),
  get: (id: string) => http.get<Appointment>(`/appointments/${id}`),
  create: (b: AppointmentIn) => http.post<Appointment>('/appointments', b),
  cancel: (id: string, reason: string) => http.post<CancelResult>(`/appointments/${id}/cancel`, { reason }),
  complete: (id: string) => http.post<Appointment>(`/appointments/${id}/complete`, {}),
  noShow: (id: string) => http.post<Appointment>(`/appointments/${id}/no-show`, {}),
  setPayment: (id: string, paid: boolean) => http.post<Appointment>(`/appointments/${id}/payment`, { paid }),
}

export interface WaitlistFilters extends ListParams { status?: WaitlistStatus; serviceId?: string }
export const waitlistApi = {
  list: (p: WaitlistFilters) => http.get<Page<WaitlistEntry>>('/waitlist', { ...p }),
  create: (b: WaitlistIn) => http.post<WaitlistEntry>('/waitlist', b),
  update: (id: string, b: WaitlistIn) => http.put<WaitlistEntry>(`/waitlist/${id}`, b),
  withdraw: (id: string) => http.post<WaitlistEntry>(`/waitlist/${id}/withdraw`, {}),
}

export interface RecoveryFilters extends ListParams { status?: CaseStatus; fromUtc?: string; toUtc?: string }
export const recoveryApi = {
  list: (p: RecoveryFilters, signal?: AbortSignal) => http.get<Page<RecoveryCase>>('/recovery', { ...p }, signal),
  get: (id: string, signal?: AbortSignal) => http.get<RecoveryCase>(`/recovery/${id}`, undefined, signal),
  candidates: (id: string, signal?: AbortSignal) => http.get<Candidate[]>(`/recovery/${id}/candidates`, undefined, signal),
  offers: (id: string, signal?: AbortSignal) => http.get<OfferSummary[]>(`/recovery/${id}/offers`, undefined, signal),
  createOffer: (id: string, waitlistEntryId?: string) =>
    http.post<OfferCreated>(`/recovery/${id}/offers`, waitlistEntryId ? { waitlistEntryId } : {}),
  close: (id: string, reason: string) => http.post<RecoveryCase>(`/recovery/${id}/close`, { reason }),
}

// Public token endpoints: never trigger the authenticated 401 redirect
const pub = { skipUnauthorizedHandler: true } as const
export const publicOfferApi = {
  get: (token: string, signal?: AbortSignal) => http.get<PublicOffer>(`/public/offers/${encodeURIComponent(token)}`, undefined, signal, pub),
  accept: (token: string) => http.post<PublicDecision>(`/public/offers/${encodeURIComponent(token)}/accept`, {}, pub),
  decline: (token: string) => http.post<PublicDecision>(`/public/offers/${encodeURIComponent(token)}/decline`, {}, pub),
}

export const dashboardApi = {
  get: (fromUtc: string, toUtc: string, signal?: AbortSignal) => http.get<Dashboard>('/dashboard', { fromUtc, toUtc }, signal),
}
