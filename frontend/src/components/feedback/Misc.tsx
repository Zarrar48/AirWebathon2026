import { Icon } from '@/components/ui/Icon'
import { cn } from '@/utils/cn'

export function ActiveBadge({ active }: { active: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold', active ? 'bg-success-soft text-success' : 'bg-blush text-ink')}>
      <Icon name={active ? 'check' : 'info'} size={12} strokeWidth={2.5} />{active ? 'Active' : 'Archived'}
    </span>
  )
}

export function ReadOnlyNote({ what }: { what: string }) {
  return (
    <p className="mb-4 flex items-center gap-2 rounded-md bg-blush px-3 py-2 text-sm text-ink">
      <Icon name="info" size={16} className="shrink-0" />You can view {what}. Only the owner can change them.
    </p>
  )
}
