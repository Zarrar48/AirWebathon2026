import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'
import { env } from '@/config/env'
import { App } from './App'

// Dev-only: stateful synthetic mocks. Dead-code-eliminated from production builds.
async function enableMocks() {
  // Inline DEV check so the bundler can drop this branch in production
  if (!(import.meta.env.DEV && env.useMocks)) return
  const { network } = await import('virtual:msw')
  const { handlers } = await import('./mocks/handlers')
  network.configure({ handlers })
  await network.enable()
}

enableMocks().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
