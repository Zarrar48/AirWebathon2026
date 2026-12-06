import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '@/utils/cn'
import { Icon, type IconName } from './Icon'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'md' | 'sm' | 'lg'

const variants: Record<Variant, string> = {
  primary: 'bg-action text-surface hover:bg-action-hover active:translate-y-px',
  secondary: 'bg-surface text-ink border border-line-strong hover:border-ink hover:bg-blush active:translate-y-px',
  ghost: 'bg-transparent text-ink hover:bg-accent',
  danger: 'bg-danger text-surface hover:brightness-90 active:translate-y-px',
}
const sizes: Record<Size, string> = {
  sm: 'min-h-8 px-3 text-sm',
  md: 'min-h-10 px-4 text-[0.95rem]',
  lg: 'min-h-12 px-6 text-base',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant; size?: Size; loading?: boolean; icon?: IconName; children?: ReactNode
}

export function buttonClasses(variant: Variant = 'primary', size: Size = 'md', extra?: string) {
  return cn(
    'inline-flex items-center justify-center gap-2 rounded-md font-semibold whitespace-nowrap select-none',
    'transition-[background-color,transform,filter,box-shadow] duration-150 ease-nf',
    'disabled:opacity-55 disabled:pointer-events-none',
    variants[variant], sizes[size], extra,
  )
}

export function Button({ variant = 'primary', size = 'md', loading, icon, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={buttonClasses(variant, size, className)} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <Spinner size={16} /> : icon ? <Icon name={icon} size={18} /> : null}
      {children}
    </button>
  )
}

export function IconButton({ icon, label, variant = 'ghost', className, ...rest }: Omit<ButtonProps, 'children' | 'size'> & { icon: IconName; label: string }) {
  return (
    <button
      type="button" aria-label={label} title={label}
      className={cn('inline-flex size-10 items-center justify-center rounded-md transition-colors duration-150', variant === 'ghost' ? 'hover:bg-accent' : 'border border-line-strong bg-surface hover:border-ink hover:bg-blush', className)}
      {...rest}
    >
      <Icon name={icon} />
    </button>
  )
}

export function Spinner({ size = 18 }: { size?: number }) {
  return (
    <svg className="nf-spin" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}
