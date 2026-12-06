import { useId, useState, type InputHTMLAttributes, type ReactNode, type Ref, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { cn } from '@/utils/cn'
import { Icon } from '@/components/ui/Icon'

const control =
  'w-full min-h-11 rounded-md border border-line-strong bg-surface px-3 text-ink placeholder:text-muted ' +
  'transition-[border-color,box-shadow] duration-150 disabled:bg-blush disabled:text-muted ' +
  'aria-[invalid=true]:border-danger aria-[invalid=true]:border-2'

interface FieldChildProps { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }

interface FormFieldProps {
  label: string; error?: string; hint?: string; required?: boolean; className?: string
  children: (props: FieldChildProps) => ReactNode
}

// Wires label, hint and error to the control for assistive tech
export function FormField({ label, error, hint, required, className, children }: FormFieldProps) {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  const errId = error ? `${id}-err` : undefined
  const describedBy = [hintId, errId].filter(Boolean).join(' ') || undefined
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-semibold text-ink">
        {label}{required ? <span className="text-danger" aria-hidden="true"> *</span> : null}
      </label>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {hint && !error ? <p id={hintId} className="text-sm text-muted">{hint}</p> : null}
      {error ? <p id={errId} role="alert" className="flex items-start gap-1.5 text-sm font-medium text-danger"><Icon name="alert" size={16} className="mt-0.5 shrink-0" />{error}</p> : null}
    </div>
  )
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }
export function Input({ className, ...rest }: InputProps) { return <input className={cn(control, className)} {...rest} /> }

export function PasswordInput({ className, ...rest }: InputProps) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <input className={cn(control, 'pr-12', className)} type={show ? 'text' : 'password'} {...rest} />
      <button
        type="button" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-md text-muted hover:text-ink"
      >
        <Icon name={show ? 'eyeOff' : 'eye'} />
      </button>
    </div>
  )
}

export function Textarea({ className, ref, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return <textarea ref={ref} rows={3} className={cn(control, 'py-2.5 min-h-24 resize-y', className)} {...rest} />
}

export function Select({ className, children, ref, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { ref?: Ref<HTMLSelectElement> }) {
  return (
    <div className="relative">
      <select ref={ref} className={cn(control, 'appearance-none pr-10', className)} {...rest}>{children}</select>
      <Icon name="chevronDown" size={18} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" />
    </div>
  )
}

export function Checkbox({ label, description, className, ref, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode; description?: string; ref?: Ref<HTMLInputElement> }) {
  const id = useId()
  return (
    <div className={cn('flex items-start gap-3', className)}>
      <input id={id} ref={ref} type="checkbox" className="mt-0.5 size-5 shrink-0 accent-action" aria-describedby={description ? `${id}-d` : undefined} {...rest} />
      <label htmlFor={id} className="cursor-pointer text-[0.95rem] leading-snug text-ink">
        <span className="font-semibold">{label}</span>
        {description ? <span id={`${id}-d`} className="mt-0.5 block text-sm text-muted">{description}</span> : null}
      </label>
    </div>
  )
}

export function SearchInput({ value, onChange, label = 'Search', placeholder }: { value: string; onChange: (v: string) => void; label?: string; placeholder?: string }) {
  return (
    <div className="relative min-w-0 flex-1 sm:max-w-xs">
      <Icon name="search" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
      <input type="search" aria-label={label} placeholder={placeholder ?? label} value={value} onChange={(e) => onChange(e.target.value)} className={cn(control, 'pl-10')} />
    </div>
  )
}
