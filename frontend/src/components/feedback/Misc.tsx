import { Icon } from '@/components/ui/Icon'
import { cn } from '@/utils/cn'

export function ActiveBadge({ active, inactiveLabel = 'Archived' }: { active: boolean; inactiveLabel?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-semibold', active ? 'bg-success-soft text-success' : 'bg-blush text-ink')}>
      <Icon name={active ? 'check' : 'info'} size={12} strokeWidth={2.5} />{active ? 'Active' : inactiveLabel}
    </span>
  )
}

export function ReadOnlyNote({ what, who = 'the owner' }: { what: string; who?: string }) {
  return (
    <p className="mb-4 flex items-center gap-2 rounded-md bg-blush px-3 py-2 text-sm text-ink">
      <Icon name="info" size={16} className="shrink-0" />You can view {what}. Only {who} can change them.
    </p>
  )
}
