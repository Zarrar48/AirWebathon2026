import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Button, buttonClasses } from '@/components/ui/Button'
import { Card, PageHeader } from '@/components/ui/Cards'
import { Dialog } from '@/components/ui/Dialog'
import { Icon } from '@/components/ui/Icon'
import { EmptyState, ErrorState, InlineError, Skeleton, StatusBadge } from '@/components/feedback/Feedback'
import { useToast } from '@/components/feedback/Toast'
import { FormField, Textarea } from '@/components/forms/Fields'
import { ApiError } from '@/services/http'
import { keys, useCandidates, useCloseCase, useCreateOffer, useOffers, useRecoveryCase } from '@/services/queries'
import { cancelSchema, type CancelForm } from '@/schemas/appointments'
import { applyServerErrors } from '@/utils/forms'
import { countdown, formatDay, formatDayTime, formatMoney, formatTimeRange } from '@/utils/format'
import { useDocumentTitle, useNow } from '@/hooks'
import type { Candidate, OfferCreated, OfferSummary } from '@/types/api'

function CloseCaseDialog({ caseId, open, onOpenChange }: { caseId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const close = useCloseCase(caseId)
  const toast = useToast()
  const [formError, setFormError] = useState<unknown>(null)
  const { register, handleSubmit, setError, formState: { errors } } = useForm<CancelForm>({ resolver: zodResolver(cancelSchema), defaultValues: { reason: '' } })
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null)
    try { await close.mutateAsync(v.reason); toast.success('Case closed.'); onOpenChange(false) }
    catch (e) { if (!applyServerErrors(e, setError, ['reason'])) setFormError(e) }
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Close this case" description="The slot will be marked as lost and any pending offer is revoked."
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Keep open</Button><Button type="submit" form="close-form" variant="danger" loading={close.isPending}>Close case</Button></>}>
      <form id="close-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <InlineError error={formError} />
        <FormField label="Reason" error={errors.reason?.message} required>{(p) => <Textarea {...p} {...register('reason')} />}</FormField>
      </form>
    </Dialog>
  )
}

function OfferLink({ url }: { url: string }) {
  const toast = useToast()
  const inputRef = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); toast.success('Offer link copied.'); setTimeout(() => setCopied(false), 2500) }
    catch { inputRef.current?.select(); toast.info('Copy is not available here. The link is selected: press Ctrl+C.') }
  }
  return (
    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
      <input ref={inputRef} readOnly aria-label="Offer link" value={url} onFocus={(e) => e.currentTarget.select()} className="min-h-11 w-full min-w-0 flex-1 rounded-md border border-line-strong bg-porcelain px-3 text-sm" />
      <Button data-testid="offer-copy" variant={copied ? 'secondary' : 'primary'} icon={copied ? 'check' : 'copy'} onClick={() => void copy()}>{copied ? 'Copied' : 'Copy link'}</Button>
    </div>
  )
}

function CandidateRow({ c, top, onOffer, busy }: { c: Candidate; top: boolean; onOffer: () => void; busy: boolean }) {
  return (
    <li className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 font-semibold">{c.customerName}{top ? <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold">Top match</span> : null}</p>
        <ul aria-label={`Why ${c.customerName} matches`} className="mt-2 flex flex-wrap gap-1.5">
          {c.reasons.map((r) => <li key={r} className="rounded-full bg-blush px-2.5 py-0.5 text-xs font-medium">{r}</li>)}
        </ul>
      </div>
      <div className="flex shrink-0 items-center gap-4">
        <p className="text-right"><span className="display tnum text-2xl font-semibold">{c.score}</span><span className="block text-xs text-muted">score</span></p>
        <Button variant={top ? 'primary' : 'secondary'} size="sm" loading={busy} onClick={onOffer} aria-label={`Offer slot to ${c.customerName}`}>Offer slot</Button>
      </div>
    </li>
  )
}

function OfferHistory({ offers }: { offers: OfferSummary[] }) {
  if (offers.length === 0) return null
  return (
    <Card>
      <h2 className="display text-xl font-semibold">Offer history</h2>
      <ul className="mt-3 divide-y divide-line">
        {offers.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <span className="font-semibold">{o.customerName}<span className="ml-2 font-normal text-muted">score {o.score}</span></span>
            <span className="flex items-center gap-3"><span className="text-muted">{o.respondedAtUtc ? `Responded ${formatDayTime(o.respondedAtUtc)}` : `Expires ${formatDayTime(o.expiresAtUtc)}`}</span><StatusBadge status={o.status} /></span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

export default function RecoveryDetailPage() {
  const { id = '' } = useParams()
  useDocumentTitle('Recovery case')
  const qc = useQueryClient()
  const toast = useToast()
  const caseQ = useRecoveryCase(id)
  const c = caseQ.data
  const active = c?.status === 'open' || c?.status === 'offered'
  const candidatesQ = useCandidates(id, c?.status === 'open')
  const offersQ = useOffers(id, c?.status === 'offered')
  const createOffer = useCreateOffer(id)
  // Plaintext offer URL lives in memory only and is shown once
  const [created, setCreated] = useState<OfferCreated | null>(null)
  const [closing, setClosing] = useState(false)
  const [busyId, setBusyId] = useState<string | undefined>()
  const now = useNow(1000)

  // When polling reveals a status change (accept, decline, expiry), refresh everything derived from it
  const prev = useRef(c?.status)
  useEffect(() => {
    if (c && prev.current && prev.current !== c.status) {
      for (const k of [keys.dashboard, keys.appointments, keys.waitlist]) void qc.invalidateQueries({ queryKey: k })
      void qc.invalidateQueries({ queryKey: [...keys.recovery, 'candidates', id] })
      void qc.invalidateQueries({ queryKey: [...keys.recovery, 'offers', id] })
      if (c.status === 'recovered') toast.success('The customer accepted. The slot is refilled.')
      if (c.status === 'open' && prev.current === 'offered') toast.info('The offer was declined or expired. You can offer the slot to the next candidate.')
    }
    prev.current = c?.status
  }, [c, id, qc, toast])

  const refresh = () => { void caseQ.refetch(); void candidatesQ.refetch(); void offersQ.refetch() }
  const offer = async (waitlistEntryId?: string) => {
    setBusyId(waitlistEntryId ?? 'top')
    try { setCreated(await createOffer.mutateAsync(waitlistEntryId)); toast.success('Offer created. Copy the link to share it.') }
    catch { /* error shown inline; queries refetched on settle */ }
    finally { setBusyId(undefined) }
  }

  if (caseQ.isPending) return <div className="flex flex-col gap-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-40 w-full" /><Skeleton className="h-48 w-full" /></div>
  if (caseQ.error || !c) {
    const gone = caseQ.error instanceof ApiError && caseQ.error.status === 404
    return gone ? <EmptyState icon="alert" title="Recovery case not found" description="It may belong to another business or no longer exist." action={<Link to="/app/recovery" className={buttonClasses('secondary')}>Back to recovery</Link>} />
      : <ErrorState error={caseQ.error} onRetry={refresh} />
  }

  const pending = offersQ.data?.find((o) => o.status === 'pending')
  const showLink = created && created.offer.id === c.activeOfferId
  const candidates = candidatesQ.data ?? []
  const secondsLeft = c.activeOfferExpiresAtUtc ? Math.max(0, Math.floor((new Date(c.activeOfferExpiresAtUtc).getTime() - now) / 1000)) : null

  return (
    <>
      <Link to="/app/recovery" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-action"><Icon name="chevronLeft" size={16} />All recovery cases</Link>
      <PageHeader title={`${formatDay(c.startAtUtc)}, ${formatTimeRange(c.startAtUtc, c.endAtUtc)}`} description={`${c.serviceName} with ${c.staffName}. Originally booked by ${c.customerName}.`}
        actions={<><Button variant="secondary" icon="recovery" onClick={refresh} loading={caseQ.isFetching}>Refresh</Button>{active ? <Button variant="secondary" onClick={() => setClosing(true)}>Close case…</Button> : null}</>} />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        <Card><p className="text-sm font-semibold text-muted">Status</p><div className="mt-2"><StatusBadge status={c.status} /></div></Card>
        <Card><p className="text-sm font-semibold text-muted">Opportunity</p><p className="display tnum mt-1 text-2xl font-semibold">{formatMoney(c.price)}</p></Card>
        <Card className="col-span-2 sm:col-span-1"><p className="text-sm font-semibold text-muted">{c.status === 'offered' ? 'Offer holds for' : 'Slot starts'}</p>
          <p className="display tnum mt-1 text-2xl font-semibold">{c.status === 'offered' && c.activeOfferExpiresAtUtc ? countdown(c.activeOfferExpiresAtUtc, now) : formatDayTime(c.startAtUtc)}</p>
          {c.status === 'offered' ? <p className="mt-1 text-xs text-muted">Visual timer only. The server decides when it expires.</p> : null}
        </Card>
      </div>

      {c.status === 'recovered' ? (
        <Card className="mb-6 border-success/40 bg-success-soft">
          <p className="flex items-center gap-2 font-semibold text-success"><Icon name="check" />Slot refilled</p>
          <p className="mt-1 text-sm">A replacement appointment is confirmed for the same slot. <strong className="tnum">{formatMoney(c.price)}</strong> is counted as <strong>estimated</strong> recovered booking value; it becomes realized when the appointment is completed.</p>
          <Link to="/app/appointments" className={`${buttonClasses('secondary', 'sm')} mt-3`}>View appointments</Link>
        </Card>
      ) : null}
      {(c.status === 'closed' || c.status === 'expired') ? (
        <Card className="mb-6"><p className="font-semibold">{c.status === 'expired' ? 'This case expired' : 'This case was closed'}</p><p className="mt-1 text-sm text-muted">{c.closeReason ?? 'The slot started before it could be refilled.'}</p></Card>
      ) : null}

      {c.status === 'offered' ? (
        <Card className="mb-6 border-rose bg-accent">
          <h2 className="display text-xl font-semibold">Offer created / link ready</h2>
          <p className="mt-1 text-sm">{pending ? <>Offer to <strong>{pending.customerName}</strong>{secondsLeft !== null ? <> expires in <strong className="tnum">{countdown(c.activeOfferExpiresAtUtc ?? '', now)}</strong></> : null}.</> : 'An offer is pending.'} NafaFlow does not send messages: share the link with the customer yourself.</p>
          {showLink ? <OfferLink url={created.offerUrl} /> : <p className="mt-3 rounded-md bg-surface/70 p-3 text-sm">For security the link is only shown once, right after it is created. If it was lost, wait for the offer to be declined or expire, then offer the slot to the next candidate.</p>}
          <p className="mt-3 text-xs">This page checks for a response every few seconds while the offer is pending.</p>
        </Card>
      ) : null}

      {c.status === 'open' ? (
        <section className="mb-6" aria-labelledby="cand-h">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div><h2 id="cand-h" className="display text-xl font-semibold">Ranked matches</h2><p className="text-sm text-muted">Rule-based score: service fit 50, full-slot fit 20, preferred team member 10, high priority 10, up to 10 for waiting time.</p></div>
            {candidates.length > 0 ? <Button data-testid="offer-create" icon="link" loading={busyId === 'top'} disabled={Boolean(busyId) && busyId !== 'top'} onClick={() => void offer()}>Create offer for top match</Button> : null}
          </div>
          <InlineError error={createOffer.error} />
          {candidatesQ.isPending ? <Skeleton className="h-24 w-full" /> : candidatesQ.error ? <ErrorState error={candidatesQ.error} onRetry={() => void candidatesQ.refetch()} /> : candidates.length === 0 ? (
            <EmptyState icon="users" title="No eligible customers for this slot" description="Matches must be waiting for this service, have agreed to be contacted, be free for the entire slot and not be the customer who cancelled. Add waitlist entries to fill similar slots next time."
              action={<Link to="/app/waitlist" className={buttonClasses('secondary')}>Open waitlist</Link>} />
          ) : (
            <ul data-testid="recovery-candidates" aria-label="Ranked candidates" className="flex flex-col gap-3">
              {candidates.map((cand, i) => <CandidateRow key={cand.waitlistEntryId} c={cand} top={i === 0} busy={busyId === cand.waitlistEntryId} onOffer={() => void offer(cand.waitlistEntryId)} />)}
            </ul>
          )}
        </section>
      ) : null}
      {c.status === 'offered' && createOffer.error ? <div className="mb-6"><InlineError error={createOffer.error} /></div> : null}

      <OfferHistory offers={offersQ.data ?? []} />
      {closing ? <CloseCaseDialog caseId={id} open onOpenChange={setClosing} /> : null}
    </>
  )
}
