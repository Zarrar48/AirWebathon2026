import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import {
  appointmentsApi, authApi, businessApi, customersApi, dashboardApi, recoveryApi, servicesApi, staffApi, usersApi, waitlistApi,
  type AppointmentFilters, type RecoveryFilters, type WaitlistFilters,
} from './api'
import type { Business, ChangePasswordIn, Role, UserCreateIn, UserUpdateIn, CustomerIn, ServiceIn, StaffIn, WaitlistIn, AppointmentIn } from '@/types/api'
import { useAuth } from '@/features/auth/AuthProvider'

// Query keys are grouped by feature so a mutation can invalidate whole families
export const keys = {
  services: ['services'] as const,
  staff: ['staff'] as const,
  users: ['users'] as const,
  customers: ['customers'] as const,
  appointments: ['appointments'] as const,
  waitlist: ['waitlist'] as const,
  recovery: ['recovery'] as const,
  dashboard: ['dashboard'] as const,
}

/** After any scheduling or recovery change, financial and list views must refetch */
export function useInvalidateOperations() {
  const qc = useQueryClient()
  return () => Promise.all([keys.appointments, keys.recovery, keys.waitlist, keys.dashboard].map((k) => qc.invalidateQueries({ queryKey: k })))
}

// ---- catalog lookups (first 100, used by selects) ----
export const useServiceLookup = () => useQuery({ queryKey: [...keys.services, 'lookup'], queryFn: () => servicesApi.list({ pageSize: 100 }) })
export const useStaffLookup = () => useQuery({ queryKey: [...keys.staff, 'lookup'], queryFn: () => staffApi.list({ pageSize: 100 }) })
export const useCustomerLookup = () => useQuery({ queryKey: [...keys.customers, 'lookup'], queryFn: () => customersApi.list({ pageSize: 100, active: true }) })

// ---- catalog lists ----
type ListP = { page: number; q: string }
export const useServices = (p: ListP) => useQuery({ queryKey: [...keys.services, p], queryFn: () => servicesApi.list({ ...p, pageSize: 20 }), placeholderData: keepPreviousData })
export const useStaff = (p: ListP) => useQuery({ queryKey: [...keys.staff, p], queryFn: () => staffApi.list({ ...p, pageSize: 20 }), placeholderData: keepPreviousData })
export const useCustomers = (p: ListP & { active?: boolean }) => useQuery({ queryKey: [...keys.customers, p], queryFn: () => customersApi.list({ ...p, pageSize: 20 }), placeholderData: keepPreviousData })

export function useSaveService() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: ServiceIn }) => (id ? servicesApi.update(id, body) : servicesApi.create(body)),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: keys.services }), qc.invalidateQueries({ queryKey: keys.recovery })]),
  })
}
export function useSaveStaff() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: StaffIn }) => (id ? staffApi.update(id, body) : staffApi.create(body)),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: keys.staff }), qc.invalidateQueries({ queryKey: keys.recovery })]),
  })
}
export const useUsers = (p: ListP & { role?: Role; active?: boolean }) => useQuery({ queryKey: [...keys.users, p], queryFn: () => usersApi.list({ ...p, pageSize: 20 }), placeholderData: keepPreviousData })
export function useSaveUser() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: UserCreateIn | UserUpdateIn }) => (id ? usersApi.update(id, body as UserUpdateIn) : usersApi.create(body as UserCreateIn)),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.users }),
  })
}
export const useSetUserPassword = () => useMutation({ mutationFn: ({ id, password }: { id: string; password: string }) => usersApi.setPassword(id, password) })
export const useChangePassword = () => useMutation({ mutationFn: (b: ChangePasswordIn) => authApi.changePassword(b) })
export function useSaveCustomer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: CustomerIn }) => (id ? customersApi.update(id, body) : customersApi.create(body)),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.customers }),
  })
}
export function useBusinessLogo() {
  const qc = useQueryClient()
  const { session } = useAuth()
  const apply = (business: Business) => { if (session) qc.setQueryData(['session'], { ...session, business }) }
  return {
    upload: useMutation({ mutationFn: (file: File) => businessApi.uploadLogo(file), onSuccess: apply }),
    remove: useMutation({ mutationFn: () => businessApi.removeLogo(), onSuccess: () => { if (session) qc.setQueryData(['session'], { ...session, business: { ...session.business, logoVersion: null } }) } }),
  }
}

export function useUpdateBusiness() {
  const qc = useQueryClient()
  const { session } = useAuth()
  return useMutation({
    mutationFn: (name: string) => businessApi.update(name),
    onSuccess: (business) => { if (session) qc.setQueryData(['session'], { ...session, business }) },
  })
}

export function useUpdateWorkingHours() {
  const qc = useQueryClient()
  const { session } = useAuth()
  return useMutation({
    mutationFn: ({ start, end }: { start: string; end: string }) => businessApi.updateWorkingHours(start, end),
    onSuccess: (business) => { if (session) qc.setQueryData(['session'], { ...session, business }) },
  })
}

// ---- appointments ----
export const useAppointments = (f: AppointmentFilters) =>
  useQuery({ queryKey: [...keys.appointments, f], queryFn: ({ signal }) => appointmentsApi.list(f, signal), placeholderData: keepPreviousData })

export function useCreateAppointment() {
  const invalidate = useInvalidateOperations()
  return useMutation({ mutationFn: (b: AppointmentIn) => appointmentsApi.create(b), onSuccess: invalidate })
}
export function useCancelAppointment() {
  const invalidate = useInvalidateOperations()
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => appointmentsApi.cancel(id, reason), onSuccess: invalidate })
}
export function useSetPayment() {
  const invalidate = useInvalidateOperations()
  return useMutation({ mutationFn: ({ id, paid }: { id: string; paid: boolean }) => appointmentsApi.setPayment(id, paid), onSuccess: invalidate })
}
export function useAppointmentStatus() {
  const invalidate = useInvalidateOperations()
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'complete' | 'noShow' }) => (action === 'complete' ? appointmentsApi.complete(id) : appointmentsApi.noShow(id)),
    onSuccess: invalidate,
  })
}

// ---- waitlist ----
export const useWaitlist = (f: WaitlistFilters) =>
  useQuery({ queryKey: [...keys.waitlist, f], queryFn: () => waitlistApi.list(f), placeholderData: keepPreviousData })
export function useSaveWaitlist() {
  const invalidate = useInvalidateOperations()
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: WaitlistIn }) => (id ? waitlistApi.update(id, body) : waitlistApi.create(body)),
    onSuccess: invalidate,
  })
}
export function useWithdrawWaitlist() {
  const invalidate = useInvalidateOperations()
  return useMutation({ mutationFn: (id: string) => waitlistApi.withdraw(id), onSuccess: invalidate })
}

// ---- recovery ----
export const useRecoveryCases = (f: RecoveryFilters) =>
  useQuery({ queryKey: [...keys.recovery, 'list', f], queryFn: ({ signal }) => recoveryApi.list(f, signal), placeholderData: keepPreviousData })

const POLL_MS = 12_000
export const useRecoveryCase = (id: string) =>
  useQuery({
    queryKey: [...keys.recovery, 'case', id], queryFn: ({ signal }) => recoveryApi.get(id, signal),
    // Poll while an offer is pending; TanStack pauses polling in hidden tabs
    refetchInterval: (q) => (q.state.data?.status === 'offered' ? POLL_MS : false),
  })
export const useCandidates = (id: string, enabled: boolean) =>
  useQuery({ queryKey: [...keys.recovery, 'candidates', id], queryFn: ({ signal }) => recoveryApi.candidates(id, signal), enabled })
export const useOffers = (id: string, poll: boolean) =>
  useQuery({ queryKey: [...keys.recovery, 'offers', id], queryFn: ({ signal }) => recoveryApi.offers(id, signal), refetchInterval: poll ? POLL_MS : false })

export function useCreateOffer(id: string) {
  const invalidate = useInvalidateOperations()
  return useMutation({ mutationFn: (waitlistEntryId?: string) => recoveryApi.createOffer(id, waitlistEntryId), onSettled: invalidate })
}
export function useCloseCase(id: string) {
  const invalidate = useInvalidateOperations()
  return useMutation({ mutationFn: (reason: string) => recoveryApi.close(id, reason), onSuccess: invalidate })
}

// ---- dashboard ----
export const useDashboard = (fromUtc: string, toUtc: string, enabled = true) =>
  useQuery({ queryKey: [...keys.dashboard, fromUtc, toUtc], queryFn: ({ signal }) => dashboardApi.get(fromUtc, toUtc, signal), enabled, placeholderData: keepPreviousData })
