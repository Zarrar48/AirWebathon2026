import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { env } from '@/config/env'
import { ApiError, http } from './http'
import type { Page, PortalAppointment, PortalInvite, PortalInviteCreated, PortalScope, PortalSession, ProblemDetails } from '@/types/api'

// Customer portal client. Separate from the staff client on purpose: the portal has its own cookie and its own CSRF token
// (GET /portal/auth/csrf is bound to the portal identity, so it is refetched after every sign-in or sign-out).
let csrf: string | null = null
export function resetPortalCsrf() { csrf = null }
async function portalCsrf(): Promise<string> {
  if (csrf) return csrf
  const res = await fetch(`${env.apiBase}/portal/auth/csrf`, { credentials: 'include', headers: { Accept: 'application/json' } })
  if (!res.ok) throw new ApiError(res.status, { title: 'Could not start a secure session', status: res.status })
  csrf = ((await res.json()) as { csrfToken: string }).csrfToken
  return csrf
}

async function problemOf(res: Response): Promise<ProblemDetails> {
  try { return { status: res.status, ...(JSON.parse(await res.text()) as ProblemDetails) } } catch { return { title: res.statusText || 'Unexpected response', status: res.status } }
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown, query?: Record<string, string | number>): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json, application/problem+json' }
  if (method !== 'GET') headers['X-CSRF-TOKEN'] = await portalCsrf()
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const qs = query ? `?${new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString()}` : ''
  let res: Response
  try {
    res = await fetch(`${env.apiBase}${path}${qs}`, { method, credentials: 'include', headers, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new ApiError(0, { title: 'Network error', detail: 'We could not reach the server. Check your connection and try again.', status: 0 })
  }
  if (res.status === 204) return undefined as T
  if (!res.ok) {
    if (res.status === 400 && method !== 'GET') csrf = null   // stale token: fetch a fresh one next time
    throw new ApiError(res.status, await problemOf(res))
  }
  return (await res.json()) as T
}

export const portalApi = {
  invite: (token: string) => call<PortalInvite>('GET', `/portal/invites/${encodeURIComponent(token)}`),
  accept: async (token: string, body: { password: string; email?: string }) => {
    const s = await call<PortalSession>('POST', `/portal/invites/${encodeURIComponent(token)}/accept`, body); resetPortalCsrf(); return s
  },
  login: async (body: { email: string; password: string }) => { const s = await call<PortalSession>('POST', '/portal/auth/login', body); resetPortalCsrf(); return s },
  logout: async () => { await call<void>('POST', '/portal/auth/logout'); resetPortalCsrf() },
  me: () => call<PortalSession>('GET', '/portal/me'),
  appointments: (scope: PortalScope, page: number) => call<Page<PortalAppointment>>('GET', '/portal/appointments', undefined, { scope, page, pageSize: 20 }),
  cancel: (id: string, reason: string) => call<PortalAppointment>('POST', `/portal/appointments/${id}/cancel`, { reason }),
}

// Staff action: create a single-use invite link for one customer (uses the staff session)
export const portalInviteApi = {
  create: (customerId: string) => http.post<PortalInviteCreated>(`/customers/${customerId}/portal-invite`, {}),
}

const sessionKey = ['portal', 'me'] as const

/** null when nobody is signed in (401 is an expected answer here, not an error) */
export function usePortalSession() {
  return useQuery({
    queryKey: sessionKey, staleTime: 60_000, retry: false,
    queryFn: async () => { try { return await portalApi.me() } catch (e) { if (e instanceof ApiError && e.status === 401) return null; throw e } },
  })
}

export function usePortalAppointments(scope: PortalScope, page: number, enabled: boolean) {
  return useQuery({ queryKey: ['portal', 'appointments', scope, page], queryFn: () => portalApi.appointments(scope, page), placeholderData: keepPreviousData, enabled })
}

export function usePortalSignIn() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { kind: 'login'; email: string; password: string } | { kind: 'accept'; token: string; password: string; email?: string }) =>
      v.kind === 'login' ? portalApi.login({ email: v.email, password: v.password }) : portalApi.accept(v.token, { password: v.password, email: v.email }),
    onSuccess: (session) => { qc.setQueryData(sessionKey, session); void qc.invalidateQueries({ queryKey: ['portal', 'appointments'] }) },
  })
}

export function usePortalSignOut() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: () => portalApi.logout(), onSuccess: () => { qc.setQueryData(sessionKey, null); qc.removeQueries({ queryKey: ['portal', 'appointments'] }) } })
}

export function useCancelPortalAppointment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { id: string; reason: string }) => portalApi.cancel(v.id, v.reason),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['portal', 'appointments'] }),
  })
}

export function useCreatePortalInvite() {
  return useMutation({ mutationFn: (customerId: string) => portalInviteApi.create(customerId) })
}
