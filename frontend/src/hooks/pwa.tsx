import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { registerSW } from 'virtual:pwa-register'

interface InstallEvent extends Event { prompt: () => Promise<void> }
interface PwaState { needRefresh: boolean; update: () => void; canInstall: boolean; install: () => Promise<void> }
const Ctx = createContext<PwaState | null>(null)

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  return online
}

/** Registers the service worker once (production only) and exposes update and install state */
export function PwaProvider({ children }: { children: ReactNode }) {
  const [needRefresh, setNeedRefresh] = useState(false)
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null)
  const updateRef = useRef<((reload?: boolean) => Promise<void>) | null>(null)

  useEffect(() => {
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      updateRef.current = registerSW({ immediate: true, onNeedRefresh: () => setNeedRefresh(true) })
    }
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallEvent(e as InstallEvent) }
    const onInstalled = () => setInstallEvent(null)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled) }
  }, [])

  const update = useCallback(() => { void updateRef.current?.(true) }, [])
  const install = useCallback(async () => { if (!installEvent) return; await installEvent.prompt(); setInstallEvent(null) }, [installEvent])
  const value = useMemo(() => ({ needRefresh, update, canInstall: installEvent !== null, install }), [needRefresh, update, installEvent, install])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function usePwa(): PwaState {
  const v = useContext(Ctx)
  if (!v) throw new Error('usePwa must be used inside PwaProvider')
  return v
}
