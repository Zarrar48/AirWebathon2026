import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { Logo } from '@/components/brand/Logo'
import { InlineError, Skeleton } from '@/components/feedback/Feedback'
import { publicOfferApi } from '@/services/api'
import { ApiError } from '@/services/http'
import { countdown, formatLongDay, formatMoney, formatTime, formatTimeRange } from '@/utils/format'
import { useDocumentTitle, useNow } from '@/hooks'
import type { PublicDecision, PublicOffer } from '@/types/api'

type View =
  | { kind: 'loading' }
  | { kind: 'offer'; offer: PublicOffer }
  | { kind: 'accepted'; decision: PublicDecision }
  | { kind: 'declined' }
  | { kind: 'invalid' }
  | { kind: 'expired' }
  | { kind: 'unavailable'; message: string }
  | { kind: 'error'; error: unknown }

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grain flex min-h-dvh flex-col items-center px-4 py-8 pt-safe">
      <Logo variant="horizontal" className="mb-6" />
      <main className="w-full max-w-md rounded-lg border border-line bg-surface p-6 shadow-md sm:p-8">{children}</main>
      <p className="mt-6 max-w-md text-center text-xs text-muted">This private link was shared with you by a salon using NafaFlow. No payment is taken online.</p>
    </div>
  )
}

function Message({ icon, title, body }: { icon: 'alert' | 'clock' | 'info' | 'check'; title: string; body: string }) {
  return (
    <div role="status" className="text-center">
      <span className="mx-auto flex size-12 items-center justify-center rounded-sm border border-line-strong bg-blush"><Icon name={icon} size={24} /></span>
      <h1 className="display mt-4 text-2xl font-semibold">{title}</h1>
      <p className="mt-2 text-muted">{body}</p>
    </div>
  )
}

function Confirmation({ d }: { d: PublicDecision }) {
  const ref = d.appointmentId ? `NF-${d.appointmentId.replace(/-/g, '').slice(0, 8).toUpperCase()}` : null
  return (
    <div role="status" className="text-center">
      <svg viewBox="0 0 48 48" className="mx-auto size-16" aria-hidden="true">
        <circle cx="24" cy="24" r="22" fill="var(--nf-success-soft)" stroke="var(--nf-success)" strokeWidth="2" />
        <path d="M14 25l7 7 13-15" pathLength="1" className="nf-check" fill="none" stroke="var(--nf-success)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <h1 className="display mt-4 text-3xl font-semibold">You are booked</h1>
      <p className="mt-2 text-muted">{d.serviceName} at {d.businessName}</p>
      <p className="display mt-4 text-xl">{formatLongDay(d.startAtUtc)}</p>
      <p className="tnum text-lg font-semibold">{formatTime(d.startAtUtc)}</p>
      {ref ? <p className="mt-5 rounded-md bg-blush px-3 py-2 text-sm">Booking reference <strong className="tnum">{ref}</strong></p> : null}
      <p className="mt-4 text-sm text-muted">Times are in Pakistan Standard Time. You can close this page.</p>
    </div>
  )
}

export default function OfferPage() {
  const { token = '' } = useParams()
  useDocumentTitle('Your offer')
  const [view, setView] = useState<View>({ kind: 'loading' })
  const [submitting, setSubmitting] = useState<'accept' | 'decline' | null>(null)
  const [actionError, setActionError] = useState<unknown>(null)
  const now = useNow(1000)

  // Keep the private page out of search engines
  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'robots'; meta.content = 'noindex, nofollow'
    document.head.appendChild(meta)
    return () => meta.remove()
  }, [])

  const toView = useCallback((e: unknown): View => {
    if (e instanceof ApiError) {
      if (e.status === 404) return { kind: 'invalid' }
      if (e.status === 410) return { kind: 'expired' }
      if (e.status === 409) return { kind: 'unavailable', message: e.problem.detail ?? 'This offer is no longer available.' }
    }
    return { kind: 'error', error: e }
  }, [])

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const offer = await publicOfferApi.get(token, signal)
      setView(offer.status === 'pending' ? { kind: 'offer', offer }
        : offer.status === 'accepted' ? { kind: 'accepted', decision: { status: 'accepted', appointmentId: null, businessName: offer.businessName, serviceName: offer.serviceName, startAtUtc: offer.startAtUtc } }
        : offer.status === 'declined' ? { kind: 'declined' }
        : offer.status === 'expired' ? { kind: 'expired' } : { kind: 'unavailable', message: 'This offer is no longer available.' })
    } catch (e) { if (!(e instanceof DOMException)) setView(toView(e)) }
  }, [token, toView])

  useEffect(() => { const ac = new AbortController(); void load(ac.signal); return () => ac.abort() }, [load])

  // When the visual timer reaches zero, ask the server for the authoritative state
  const expiresAt = view.kind === 'offer' ? view.offer.expiresAtUtc : null
  const expired = expiresAt !== null && new Date(expiresAt).getTime() <= now
  useEffect(() => { if (expired) void load() }, [expired, load])

  const decide = async (action: 'accept' | 'decline') => {
    if (submitting) return
    setSubmitting(action); setActionError(null)
    try {
      const decision = action === 'accept' ? await publicOfferApi.accept(token) : await publicOfferApi.decline(token)
      setView(decision.status === 'accepted' ? { kind: 'accepted', decision } : { kind: 'declined' })
    } catch (e) {
      const next = toView(e)
      if (next.kind === 'error') setActionError(e); else setView(next)
    } finally { setSubmitting(null) }
  }

  if (view.kind === 'loading') return <Shell><div role="status" aria-label="Loading offer" className="flex flex-col gap-3"><Skeleton className="h-8 w-3/4" /><Skeleton className="h-24 w-full" /><Skeleton className="h-12 w-full" /></div></Shell>
  if (view.kind === 'invalid') return <Shell><Message icon="alert" title="This link is not valid" body="Check that you opened the full link you were sent. If you copied it, some characters may be missing." /></Shell>
  if (view.kind === 'expired') return <Shell><Message icon="clock" title="This offer has expired" body="The slot was only held for a short time. The salon may offer it to someone else, or you can contact them for another time." /></Shell>
  if (view.kind === 'unavailable') return <Shell><Message icon="info" title="This slot is no longer available" body={view.message} /></Shell>
  if (view.kind === 'declined') return <Shell><Message icon="check" title="Offer declined" body="No problem. Your place on the waitlist is unchanged, so you may be offered another opening." /></Shell>
  if (view.kind === 'accepted') return <Shell><Confirmation d={view.decision} /></Shell>
  if (view.kind === 'error') return (
    <Shell>
      <Message icon="alert" title="We could not load this offer" body="Check your connection and try again." />
      <div className="mt-5 flex justify-center"><Button onClick={() => { setView({ kind: 'loading' }); void load() }}>Try again</Button></div>
    </Shell>
  )

  const o = view.offer
  return (
    <Shell>
      <p className="eyebrow">{o.businessName}</p>
      <h1 className="display mt-2 text-3xl font-semibold leading-tight">A slot just opened up for you</h1>
      <div className="mt-6 rounded-md bg-blush p-4">
        <p className="display text-xl">{formatLongDay(o.startAtUtc)}</p>
        <p className="tnum text-lg font-semibold">{formatTimeRange(o.startAtUtc, o.endAtUtc)} <span className="text-sm font-normal text-muted">PKT</span></p>
      </div>
      <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[0.95rem]">
        <dt className="text-muted">Service</dt><dd className="font-semibold">{o.serviceName}</dd>
        <dt className="text-muted">With</dt><dd className="font-semibold">{o.staffName}</dd>
        <dt className="text-muted">Price</dt><dd className="tnum font-semibold">{formatMoney(o.price)}</dd>
      </dl>
      <p className="mt-5 flex items-center gap-2 text-sm text-ink" aria-live="off"><Icon name="clock" size={16} className="text-action" />Held for you until <strong className="tnum">{formatTime(o.expiresAtUtc)}</strong> <span className="tnum text-muted">({countdown(o.expiresAtUtc, now)} left)</span></p>
      <div className="mt-6"><InlineError error={actionError} /></div>
      <div className="mt-4 flex flex-col gap-3">
        <Button data-testid="offer-accept" size="lg" loading={submitting === 'accept'} disabled={submitting === 'decline'} onClick={() => void decide('accept')}>Accept this slot</Button>
        <Button data-testid="offer-decline" variant="secondary" size="lg" loading={submitting === 'decline'} disabled={submitting === 'accept'} onClick={() => void decide('decline')}>No thanks</Button>
      </div>
      <p className="mt-4 text-center text-xs text-muted">Accepting books this slot with {o.businessName} at the price shown.</p>
    </Shell>
  )
}
