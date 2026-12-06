import { useId, useState, type InputHTMLAttributes, type ReactNode, type Ref, type TextareaHTMLAttributes } from 'react'
import { Controller, type Control, type FieldPath, type FieldValues } from 'react-hook-form'
import { cn } from '@/utils/cn'
import { Icon } from '@/components/ui/Icon'
import { controlClasses as control, Select, type SelectOption } from './Select'
import { DatePicker } from './DatePicker'
import { TimePicker } from './TimePicker'

export { Select, DatePicker, TimePicker }
export type { SelectOption }

// React Hook Form adapters: the custom controls are controlled, so they register through Controller
type A11y = { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }
interface RhfBase<T extends FieldValues> { control: Control<T>; name: FieldPath<T> }

export function RhfSelect<T extends FieldValues>({ control: c, name, options, placeholder, emptyText, loading, disabled, ...a11y }: RhfBase<T> & A11y & { options: SelectOption[]; placeholder?: string; emptyText?: string; loading?: boolean; disabled?: boolean }) {
  return <Controller control={c} name={name} render={({ field }) => <Select {...a11y} name={field.name} value={(field.value as string | undefined) ?? ''} onValueChange={field.onChange} onBlur={field.onBlur} options={options} placeholder={placeholder} emptyText={emptyText} loading={loading} disabled={disabled} />} />
}
export function RhfDate<T extends FieldValues>({ control: c, name, min, max, ...a11y }: RhfBase<T> & A11y & { min?: string; max?: string }) {
  return <Controller control={c} name={name} render={({ field }) => <DatePicker {...a11y} value={(field.value as string | undefined) ?? ''} onChange={field.onChange} onBlur={field.onBlur} min={min} max={max} />} />
}
export function RhfTime<T extends FieldValues>({ control: c, name, min, max, ...a11y }: RhfBase<T> & A11y & { min?: string; max?: string }) {
  return <Controller control={c} name={name} render={({ field }) => <TimePicker {...a11y} value={(field.value as string | undefined) ?? ''} onChange={field.onChange} onBlur={field.onBlur} min={min} max={max} />} />
}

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

// Custom checkbox: native input stays for forms and assistive tech, the box is drawn around it
export function Checkbox({ label, description, className, ref, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode; description?: string; ref?: Ref<HTMLInputElement> }) {
  const id = useId()
  return (
    <div className={cn('flex items-start gap-3', className)}>
      <span className="relative mt-0.5 flex size-[1.15rem] shrink-0">
        <input id={id} ref={ref} type="checkbox" className="peer absolute inset-0 m-0 size-full cursor-pointer appearance-none rounded-sm border border-line-strong bg-surface transition-colors checked:border-action checked:bg-action hover:border-ink" aria-describedby={description ? `${id}-d` : undefined} {...rest} />
        <Icon name="check" size={13} strokeWidth={3} className="pointer-events-none absolute inset-0 m-auto text-surface opacity-0 transition-opacity duration-150 peer-checked:opacity-100" />
      </span>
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
