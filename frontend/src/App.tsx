import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import { RouterProvider } from 'react-router-dom'
import { ToastProvider } from '@/components/feedback/Toast'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { ApiError } from '@/services/http'
import { router } from '@/routes/router'
import { PwaProvider } from '@/hooks/pwa'
import { SplashGate } from '@/components/brand/SplashScreen'

// No automatic retries for client errors; mutations are never retried
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: true,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 1,
    },
    mutations: { retry: false },
  },
})

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <ToastProvider>
          <PwaProvider>
            <AuthProvider>
              <SplashGate>
                <RouterProvider router={router} />
              </SplashGate>
            </AuthProvider>
          </PwaProvider>
        </ToastProvider>
      </MotionConfig>
    </QueryClientProvider>
  )
}
