import type { ReactNode } from 'react'
import { cn } from '@/utils/cn'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Button } from '@/components/ui/Button'
import { ApiError } from '@/services/http'

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('nf-skeleton rounded-md', className)} />
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-3">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}
    </div>
  )
}

export function EmptyState({ icon = 'calendar', title, description, action }: { icon?: IconName; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-accent text-ink"><Icon name={icon} size={22} /></span>
      <h3 className="display text-lg font-semibold">{title}</h3>
      {description ? <p className="max-w-md text-sm text-muted">{description}</p> : null}
      {action}
    </div>
  )
}

export function messageOf(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.isNetwork) return error.problem.detail ?? 'Network error. Please try again.'
    if (error.status === 403) return 'Your role does not allow this action.'
    return error.message
  }
  return 'Something went wrong. Please try again.'
}

export function ErrorState({ error, onRetry, title = 'We could not load this' }: { error: unknown; onRetry?: () => void; title?: string }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-danger/40 bg-danger-soft px-5 py-4 text-danger">
      <p className="flex items-center gap-2 font-semibold"><Icon name="alert" size={18} />{title}</p>
      <p className="text-sm text-ink">{messageOf(error)}</p>
      {onRetry ? <Button variant="secondary" size="sm" onClick={onRetry}>Try again</Button> : null}
    </div>
  )
}

export function InlineError({ error }: { error: unknown }) {
  if (!error) return null
  return <p role="alert" className="flex items-start gap-2 rounded-md bg-danger-soft px-3 py-2 text-sm font-medium text-danger"><Icon name="alert" size={16} className="mt-0.5 shrink-0" />{messageOf(error)}</p>
}

type Tone = 'success' | 'danger' | 'warning' | 'neutral' | 'brand'
const toneClass: Record<Tone, string> = {
  success: 'bg-success-soft text-success',
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
  neutral: 'bg-blush text-ink',
  brand: 'bg-accent text-ink',
}
const toneIcon: Record<Tone, IconName> = { success: 'check', danger: 'x', warning: 'alert', neutral: 'info', brand: 'clock' }

const statusMap: Record<string, { label: string; tone: Tone }> = {
  confirmed: { label: 'Confirmed', tone: 'success' }, cancelled: { label: 'Cancelled', tone: 'danger' },
  completed: { label: 'Completed', tone: 'neutral' }, noShow: { label: 'No-show', tone: 'warning' },
  waiting: { label: 'Waiting', tone: 'brand' }, booked: { label: 'Booked', tone: 'success' }, withdrawn: { label: 'Withdrawn', tone: 'neutral' },
  open: { label: 'Open', tone: 'warning' }, offered: { label: 'Offer pending', tone: 'brand' }, recovered: { label: 'Recovered', tone: 'success' },
  expired: { label: 'Expired', tone: 'danger' }, closed: { label: 'Closed', tone: 'neutral' },
  pending: { label: 'Pending', tone: 'brand' }, accepted: { label: 'Accepted', tone: 'success' }, declined: { label: 'Declined', tone: 'neutral' }, revoked: { label: 'Revoked', tone: 'neutral' },
  high: { label: 'High priority', tone: 'brand' }, normal: { label: 'Normal', tone: 'neutral' },
}

// Status is always text plus icon, never colour alone
export function StatusBadge({ status }: { status: string }) {
  const s = statusMap[status] ?? { label: status, tone: 'neutral' as Tone }
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', toneClass[s.tone])}>
      <Icon name={toneIcon[s.tone]} size={12} strokeWidth={2.5} />{s.label}
    </span>
  )
}
