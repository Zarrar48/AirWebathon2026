import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { authApi } from '@/services/api'
import { ApiError, setUnauthorizedHandler } from '@/services/http'
import type { LoginIn, RegisterIn, Session } from '@/types/api'

interface AuthState {
  session: Session | null
  loading: boolean
  /** Owner (the business admin): users, settings and everything below */
  isOwner: boolean
  /** Owner or manager: may change services and the team */
  canManageCatalog: boolean
  login: (b: LoginIn) => Promise<Session>
  register: (b: RegisterIn) => Promise<Session>
  logout: () => Promise<void>
}
const Ctx = createContext<AuthState | null>(null)
const SESSION_KEY = ['session'] as const

/** Drop every cached private query except the session itself (clear() would detach the session observer) */
function dropPrivateCache(qc: QueryClient) {
  void qc.cancelQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] })
  qc.removeQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] })
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const { data, isPending } = useQuery({
    queryKey: SESSION_KEY,
    // 401 simply means "signed out"
    queryFn: async ({ signal }) => {
      try { return await authApi.me(signal) } catch (e) { if (e instanceof ApiError && e.status === 401) return null; throw e }
    },
    retry: false, staleTime: Infinity, refetchOnWindowFocus: false,
  })
  const session = data ?? null

  // Session expiry on a protected page: drop all cached private data
  useEffect(() => {
    setUnauthorizedHandler(() => { dropPrivateCache(qc); qc.setQueryData(SESSION_KEY, null) })
    return () => setUnauthorizedHandler(null)
  }, [qc])

  const establish = useCallback((s: Session) => { dropPrivateCache(qc); qc.setQueryData(SESSION_KEY, s); return s }, [qc])
  const login = useCallback(async (b: LoginIn) => establish(await authApi.login(b)), [establish])
  const register = useCallback(async (b: RegisterIn) => establish(await authApi.register(b)), [establish])
  const logout = useCallback(async () => {
    try { await authApi.logout() } finally { dropPrivateCache(qc); qc.setQueryData(SESSION_KEY, null) }
  }, [qc])

  const value = useMemo<AuthState>(() => ({ session, loading: isPending, isOwner: session?.user.role === 'owner', canManageCatalog: session?.user.role === 'owner' || session?.user.role === 'manager', login, register, logout }), [session, isPending, login, register, logout])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth(): AuthState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth must be used inside AuthProvider')
  return v
}

/** Only follow in-app redirect targets (blocks open redirects) */
export function safeRedirect(from: unknown): string {
  return typeof from === 'string' && /^\/app(\/|$)/.test(from) && !from.startsWith('//') ? from : '/app/dashboard'
}
