import { useEffect, useState } from 'react'
import { HttpTransportType, HubConnectionBuilder, HubConnectionState, LogLevel } from '@microsoft/signalr'
import { useQueryClient } from '@tanstack/react-query'
import { keys } from './queries'

// Contract with the backend hub: one server-to-client method `changed` carrying only a topic, no data.
// The client simply refetches through the normal authenticated API.
type Topic = 'appointments' | 'recovery' | 'waitlist' | 'dashboard' | 'customers' | 'catalog'
const SESSION = ['session'] as const   // business name, logo and working hours live in the session query
const topicKeys: Record<Topic, ReadonlyArray<readonly string[]>> = {
  appointments: [keys.appointments, keys.dashboard],
  recovery: [keys.recovery, keys.dashboard],
  waitlist: [keys.waitlist, keys.recovery],
  dashboard: [keys.dashboard],
  customers: [keys.customers],
  catalog: [keys.services, keys.staff, SESSION],
}
const everything: ReadonlyArray<readonly string[]> = Object.values(keys)
const POLL_MS = 20_000                       // safety net while the hub is unreachable
const backoff = (n: number) => Math.min(30_000, 1_000 * 2 ** Math.min(n, 5))

export type LiveStatus = 'connecting' | 'live' | 'offline'

// Live updates for the staff workspace. The connection never gives up: it retries with a capped back-off, restarts when the tab
// becomes visible or the network returns, refetches everything after any gap, and while it is down the open lists are polled so
// the workspace keeps moving without a reload.
export function useLiveUpdates(enabled: boolean): LiveStatus {
  const qc = useQueryClient()
  const [status, setStatus] = useState<LiveStatus>('connecting')

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    let attempt = 0
    let gap = false                     // true after the connection was down: next success must catch up
    let retry: ReturnType<typeof setTimeout> | undefined
    let flush: ReturnType<typeof setTimeout> | undefined
    let poll: ReturnType<typeof setInterval> | undefined
    const pending = new Set<string>()

    const refetchAll = () => { for (const k of everything) void qc.invalidateQueries({ queryKey: k }) }
    const startPolling = () => { if (!poll) poll = setInterval(refetchAll, POLL_MS) }
    const stopPolling = () => { clearInterval(poll); poll = undefined }

    const connection = new HubConnectionBuilder()
      .withUrl('/hubs/live', { withCredentials: true, transport: HttpTransportType.WebSockets | HttpTransportType.ServerSentEvents | HttpTransportType.LongPolling })
      .withAutomaticReconnect({ nextRetryDelayInMilliseconds: (ctx) => backoff(ctx.previousRetryCount) })   // never returns null: no give-up
      .configureLogging(LogLevel.None)
      .build()

    // Coalesce bursts of events into one refetch per topic
    connection.on('changed', (payload: { topic?: Topic } | undefined) => {
      const topic = payload?.topic
      if (!topic) return
      pending.add(topic)
      clearTimeout(flush)
      flush = setTimeout(() => {
        for (const t of pending) {
          const targets = topicKeys[t as Topic]
          if (targets) for (const k of targets) void qc.invalidateQueries({ queryKey: k })
          else refetchAll()             // a topic this client does not know yet: refetch everything rather than miss it
        }
        pending.clear()
      }, 150)
    })

    const markDown = () => { if (cancelled) return; gap = true; setStatus('connecting'); startPolling() }
    const markLive = () => {
      if (cancelled) return
      attempt = 0
      setStatus('live')
      stopPolling()
      if (gap) { gap = false; refetchAll() }   // catch up on anything missed while disconnected
    }

    connection.onreconnecting(markDown)
    connection.onreconnected(markLive)
    connection.onclose(() => {
      if (cancelled) return
      gap = true; setStatus('offline'); startPolling()
      schedule()                          // closed by the server or a failed negotiation: start over, indefinitely
    })

    const start = async () => {
      if (cancelled || connection.state !== HubConnectionState.Disconnected) return
      try {
        await connection.start()
        markLive()
      } catch {
        if (cancelled) return
        gap = true; setStatus('offline'); startPolling()
        schedule()
      }
    }
    const schedule = () => {
      clearTimeout(retry)
      retry = setTimeout(() => { if (!cancelled) { setStatus('connecting'); void start() } }, backoff(attempt++))
    }

    // Waking up (tab visible again, network back) is the moment connections silently die: retry now instead of waiting
    const wake = () => {
      if (cancelled || document.visibilityState === 'hidden') return
      if (connection.state === HubConnectionState.Disconnected) { clearTimeout(retry); void start() }
      else if (connection.state === HubConnectionState.Connected && gap) markLive()
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)

    void start()

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      clearTimeout(retry); clearTimeout(flush); stopPolling()
      void connection.stop()
    }
  }, [enabled, qc])

  return status
}
