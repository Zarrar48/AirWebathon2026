import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AuthShell } from '@/features/auth/AuthShell'
import { safeRedirect, useAuth } from '@/features/auth/AuthProvider'
import { FormField, Input, PasswordInput } from '@/components/forms/Fields'
import { Button } from '@/components/ui/Button'
import { InlineError } from '@/components/feedback/Feedback'
import { ApiError } from '@/services/http'
import { loginSchema, type LoginForm } from '@/schemas/auth'
import { useDocumentTitle } from '@/hooks'

export default function LoginPage() {
  useDocumentTitle('Sign in')
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [formError, setFormError] = useState<unknown>(null)
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginForm>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      await login(values)
      navigate(safeRedirect((location.state as { from?: string } | null)?.from), { replace: true })
    } catch (e) {
      setFormError(e instanceof ApiError && e.status === 401 ? new ApiError(401, { title: 'Invalid credentials', detail: 'That email and password do not match an account.' }) : e)
    }
  })

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to your salon workspace." footer={<>New to NafaFlow? <Link to="/register" className="font-semibold text-action underline underline-offset-4">Create an account</Link></>}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <InlineError error={formError} />
        <FormField label="Email" error={errors.email?.message} required>
          {(p) => <Input type="email" autoComplete="email" inputMode="email" {...p} {...register('email')} />}
        </FormField>
        <FormField label="Password" error={errors.password?.message} required>
          {(p) => <PasswordInput autoComplete="current-password" {...p} {...register('password')} />}
        </FormField>
        <Button type="submit" size="lg" loading={isSubmitting}>Sign in</Button>
      </form>
    </AuthShell>
  )
}
