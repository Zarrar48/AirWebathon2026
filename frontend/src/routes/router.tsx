import { Navigate, createBrowserRouter, type RouteObject } from 'react-router-dom'
import { RedirectIfAuthed, RequireAuth } from '@/features/auth/RequireAuth'
import { BrandLoader } from '@/components/brand/Logo'

// Pages are code-split per route
const page = (load: () => Promise<{ default: React.ComponentType }>): Pick<RouteObject, 'lazy' | 'HydrateFallback'> => ({
  lazy: async () => ({ Component: (await load()).default }),
  HydrateFallback: () => <BrandLoader />,
})
const guestOnly = (load: () => Promise<{ default: React.ComponentType }>): Pick<RouteObject, 'lazy' | 'HydrateFallback'> => ({
  lazy: async () => { const { default: Page } = await load(); return { Component: () => <RedirectIfAuthed><Page /></RedirectIfAuthed> } },
  HydrateFallback: () => <BrandLoader />,
})

export const router = createBrowserRouter([
  { path: '/', ...page(() => import('@/pages/LandingPage')) },
  {
    // Pathless layout keeps the animated brand panel mounted while login and register swap
    ...page(() => import('@/features/auth/AuthShell')),
    children: [
      { path: '/login', ...guestOnly(() => import('@/pages/LoginPage')) },
      { path: '/register', ...guestOnly(() => import('@/pages/RegisterPage')) },
    ],
  },
  { path: '/offer/:token', ...page(() => import('@/features/public-offer/OfferPage')) },
  // Customer portal: separate session from the business workspace
  { path: '/portal', ...page(() => import('@/features/portal/PortalHomePage')) },
  { path: '/portal/login', ...page(() => import('@/features/portal/PortalLoginPage')) },
  { path: '/portal/invite/:token', ...page(() => import('@/features/portal/PortalInvitePage')) },
  {
    path: '/app',
    element: <RequireAuth />,
    children: [
      {
        ...page(() => import('@/layouts/AppLayout')),
        children: [
          { index: true, element: <Navigate to="dashboard" replace /> },
          { path: 'dashboard', ...page(() => import('@/features/dashboard/DashboardPage')) },
          { path: 'calendar', ...page(() => import('@/features/calendar/CalendarPage')) },
          { path: 'appointments', ...page(() => import('@/features/appointments/AppointmentsPage')) },
          { path: 'waitlist', ...page(() => import('@/features/waitlist/WaitlistPage')) },
          { path: 'recovery', ...page(() => import('@/features/recovery/RecoveryListPage')) },
          { path: 'recovery/:id', ...page(() => import('@/features/recovery/RecoveryDetailPage')) },
          { path: 'customers', ...page(() => import('@/features/customers/CustomersPage')) },
          { path: 'services', ...page(() => import('@/features/services/ServicesPage')) },
          { path: 'staff', ...page(() => import('@/features/staff/StaffPage')) },
          { path: 'users', ...page(() => import('@/features/users/UsersPage')) },
          { path: 'settings', ...page(() => import('@/features/settings/SettingsPage')) },
          { path: '*', ...page(() => import('@/pages/NotFoundPage')) },
        ],
      },
    ],
  },
  { path: '*', ...page(() => import('@/pages/NotFoundPage')) },
])
