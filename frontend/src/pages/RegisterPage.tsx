import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useNavigate } from 'react-router-dom'
import { AuthShell } from '@/features/auth/AuthShell'
import { useAuth } from '@/features/auth/AuthProvider'
import { FormField, Input, PasswordInput } from '@/components/forms/Fields'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { InlineError } from '@/components/feedback/Feedback'
import { ApiError } from '@/services/http'
import { registerSchema, type RegisterForm } from '@/schemas/auth'
import { applyServerErrors } from '@/utils/forms'
import { useDocumentTitle } from '@/hooks'

export default function RegisterPage() {
  useDocumentTitle('Create account')
  const { register: signUp } = useAuth()
  const navigate = useNavigate()
  const [formError, setFormError] = useState<unknown>(null)
  const { register, control, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema), defaultValues: { businessName: '', name: '', email: '', password: '' },
  })
  const password = useWatch({ control, name: 'password' }) ?? ''
  const rules = [
    { ok: password.length >= 10, label: 'At least 10 characters' },
    { ok: password.length <= 128, label: 'No more than 128 characters' },
  ]

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      await signUp(values)
      navigate('/app/dashboard', { replace: true })
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setError('email', { type: 'server', message: 'An account with this email already exists.' })
      else if (!applyServerErrors(e, setError, ['businessName', 'name', 'email', 'password'])) setFormError(e)
    }
  })

  return (
    <AuthShell title="Create your workspace" subtitle="Set up your business and start recovering cancelled slots." footer={<>Already have an account? <Link to="/login" className="font-semibold text-action underline underline-offset-4">Sign in</Link></>}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <InlineError error={formError} />
        <FormField label="Business name" error={errors.businessName?.message} required>
          {(p) => <Input autoComplete="organization" {...p} {...register('businessName')} />}
        </FormField>
        <FormField label="Your name" error={errors.name?.message} required>
          {(p) => <Input autoComplete="name" {...p} {...register('name')} />}
        </FormField>
        <FormField label="Email" error={errors.email?.message} required>
          {(p) => <Input type="email" autoComplete="email" inputMode="email" {...p} {...register('email')} />}
        </FormField>
        <FormField label="Password" error={errors.password?.message} required>
          {(p) => <PasswordInput autoComplete="new-password" {...p} {...register('password')} />}
        </FormField>
        <ul aria-label="Password requirements" className="-mt-2 flex flex-col gap-1 text-sm">
          {rules.map((r) => (
            <li key={r.label} className={r.ok ? 'flex items-center gap-2 text-success' : 'flex items-center gap-2 text-muted'}>
              <Icon name={r.ok ? 'check' : 'clock'} size={14} />{r.label}
            </li>
          ))}
        </ul>
        <Button type="submit" size="lg" loading={isSubmitting}>Create account</Button>
      </form>
    </AuthShell>
  )
}
