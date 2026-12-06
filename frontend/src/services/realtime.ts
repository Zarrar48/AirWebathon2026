import { useEffect, useState } from 'react'
import { HttpTransportType, HubConnectionBuilder, LogLevel } from '@microsoft/signalr'
import { useQueryClient } from '@tanstack/react-query'
import { keys } from './queries'

// Contract with the backend hub: one server-to-client method `changed` carrying only a topic, no data.
// The client simply refetches through the normal authenticated API.
type Topic = 'appointments' | 'recovery' | 'waitlist' | 'dashboard' | 'customers' | 'catalog'
const topicKeys: Record<Topic, ReadonlyArray<readonly string[]>> = {
  appointments: [keys.appointments, keys.dashboard],
  recovery: [keys.recovery, keys.dashboard],
  waitlist: [keys.waitlist, keys.recovery],
  dashboard: [keys.dashboard],
  customers: [keys.customers],
  catalog: [keys.services, keys.staff],
}
const everything = Object.values(keys)
const RETRY_MS = [4_000, 15_000, 45_000]

export type LiveStatus = 'connecting' | 'live' | 'offline'

// Live updates for the staff workspace. If the hub is unreachable the existing polling and manual refresh keep working.
export function useLiveUpdates(enabled: boolean): LiveStatus {
  const qc = useQueryClient()
  const [status, setStatus] = useState<LiveStatus>('connecting')

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    let attempt = 0
    let retry: ReturnType<typeof setTimeout> | undefined
    let flush: ReturnType<typeof setTimeout> | undefined
    const pending = new Set<string>()

    const connection = new HubConnectionBuilder()
      .withUrl('/hubs/live', { withCredentials: true, transport: HttpTransportType.WebSockets | HttpTransportType.ServerSentEvents | HttpTransportType.LongPolling })
      .withAutomaticReconnect([0, 2_000, 5_000, 10_000, 30_000])
      .configureLogging(LogLevel.None)
      .build()

    // Coalesce bursts of events into one refetch per topic
    connection.on('changed', (payload: { topic?: Topic } | undefined) => {
      const topic = payload?.topic
      if (!topic || !(topic in topicKeys)) return
      pending.add(topic)
      clearTimeout(flush)
      flush = setTimeout(() => {
        for (const t of pending) for (const k of topicKeys[t as Topic]) void qc.invalidateQueries({ queryKey: k })
        pending.clear()
      }, 150)
    })
    connection.onreconnecting(() => { if (!cancelled) setStatus('connecting') })
    connection.onreconnected(() => {
      if (cancelled) return
      setStatus('live')
      for (const k of everything) void qc.invalidateQueries({ queryKey: k }) // catch up on anything missed
    })
    connection.onclose(() => { if (!cancelled) setStatus('offline') })

    const start = async () => {
      try {
        await connection.start()
        if (cancelled) return
        attempt = 0
        setStatus('live')
      } catch {
        if (cancelled) return
        setStatus('offline')
        const wait = RETRY_MS[attempt]
        attempt += 1
        if (wait !== undefined) retry = setTimeout(() => { setStatus('connecting'); void start() }, wait)
      }
    }
    void start()

    return () => {
      cancelled = true
      clearTimeout(retry); clearTimeout(flush)
      void connection.stop()
    }
  }, [enabled, qc])

  return status
}
