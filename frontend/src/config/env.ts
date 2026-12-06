// Runtime configuration from Vite env. Mocks are dev-only and can never be enabled in production builds.
export const env = {
  apiBase: (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/v1',
  useMocks: import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS === 'true',
  timeZone: 'Asia/Karachi',
} as const
