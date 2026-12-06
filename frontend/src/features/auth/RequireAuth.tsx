import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { BrandLoader } from '@/components/brand/Logo'
import { useAuth } from './AuthProvider'

// Route guard is UX only; the API enforces access
export function RequireAuth() {
  const { session, loading } = useAuth()
  const location = useLocation()
  if (loading) return <BrandLoader label="Opening your workspace" />
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return <Outlet />
}

export function RedirectIfAuthed({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth()
  if (loading) return <BrandLoader />
  if (session) return <Navigate to="/app/dashboard" replace />
  return <>{children}</>
}
