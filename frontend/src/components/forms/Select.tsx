import * as RS from '@radix-ui/react-select'
import { cn } from '@/utils/cn'
import { Icon } from '@/components/ui/Icon'

export interface SelectOption { value: string; label: string; hint?: string; disabled?: boolean }

// Radix forbids an item with an empty value, so "All" / "Any" style options map to a sentinel
const EMPTY = '__empty__'

export const controlClasses =
  'w-full min-h-10 rounded-md border border-line-strong bg-surface px-3 text-ink placeholder:text-muted ' +
  'transition-[border-color,box-shadow,background-color] duration-150 hover:border-ink disabled:bg-blush disabled:text-muted disabled:hover:border-line-strong ' +
  'aria-[invalid=true]:border-danger aria-[invalid=true]:border-2'

export const popSurface = 'nf-pop z-[70] overflow-hidden rounded-md border border-line-strong bg-surface shadow-md'

interface SelectProps {
  id?: string
  value: string
  onValueChange: (value: string) => void
  options: SelectOption[]
  placeholder?: string
  /** Shown inside the list when there is nothing to choose */
  emptyText?: string
  loading?: boolean
  disabled?: boolean
  className?: string
  name?: string
  onBlur?: () => void
  'aria-label'?: string
  'aria-invalid'?: boolean
  'aria-describedby'?: string
}

// Custom listbox (Radix Select): keyboard, typeahead, focus return and screen-reader semantics come from the primitive
export function Select({ id, value, onValueChange, options, placeholder = 'Select', emptyText = 'Nothing to choose from yet', loading, disabled, className, name, onBlur, ...aria }: SelectProps) {
  const hasEmptyOption = options.some((o) => o.value === '')
  const rootValue = value === '' ? (hasEmptyOption ? EMPTY : '') : value
  return (
    <RS.Root value={rootValue} onValueChange={(v) => onValueChange(v === EMPTY ? '' : v)} disabled={disabled} name={name}>
      <RS.Trigger
        id={id} onBlur={onBlur} {...aria}
        className={cn(controlClasses, 'group flex items-center justify-between gap-2 text-left data-[placeholder]:text-muted', className)}
      >
        <span className="min-w-0 flex-1 truncate"><RS.Value placeholder={placeholder} /></span>
        <RS.Icon asChild>
          <Icon name="chevronDown" size={16} className="shrink-0 text-muted transition-transform duration-200 group-data-[state=open]:rotate-180" />
        </RS.Icon>
      </RS.Trigger>
      <RS.Portal>
        <RS.Content position="popper" sideOffset={4} collisionPadding={12} className={cn(popSurface, 'w-[var(--radix-select-trigger-width)] min-w-40 max-h-[min(20rem,var(--radix-select-content-available-height))]')}>
          <RS.Viewport className="p-1">
            {options.length === 0 ? (
              <div role="status" className="flex flex-col items-center gap-1.5 px-4 py-5 text-center text-sm text-muted">
                <Icon name={loading ? 'clock' : 'info'} size={18} className={loading ? 'nf-breathe' : undefined} />
                <p>{loading ? 'Loading options…' : emptyText}</p>
              </div>
            ) : null}
            {options.map((o) => (
              <RS.Item
                key={o.value || EMPTY} value={o.value === '' ? EMPTY : o.value} disabled={o.disabled}
                className="relative flex min-h-9 cursor-pointer select-none items-center gap-2 rounded-sm py-1.5 pl-8 pr-3 text-[0.95rem] outline-none transition-colors data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45 data-[highlighted]:bg-accent data-[state=checked]:font-semibold"
              >
                <RS.ItemIndicator className="absolute left-2.5 flex items-center"><Icon name="check" size={14} strokeWidth={2.4} /></RS.ItemIndicator>
                <RS.ItemText>{o.label}</RS.ItemText>
                {o.hint ? <span className="ml-auto pl-3 text-xs text-muted">{o.hint}</span> : null}
              </RS.Item>
            ))}
          </RS.Viewport>
        </RS.Content>
      </RS.Portal>
    </RS.Root>
  )
}
