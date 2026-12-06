import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { InlineError } from '@/components/feedback/Feedback'
import { FormField, Input, PasswordInput } from '@/components/forms/Fields'
import { usePortalSession, usePortalSignIn } from '@/services/portal'
import { useDocumentTitle } from '@/hooks'
import { PortalShell } from './PortalShell'

export default function PortalLoginPage() {
  useDocumentTitle('Customer log in')
  const session = usePortalSession()
  const signIn = usePortalSignIn()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({})

  if (session.data) return <Navigate to="/portal" replace />
  const submit = (ev: React.FormEvent) => {
    ev.preventDefault()
    const next: typeof errors = {}
    if (!email.trim()) next.email = 'Enter your email.'
    if (!password) next.password = 'Enter your password.'
    setErrors(next)
    if (Object.keys(next).length === 0) signIn.mutate({ kind: 'login', email: email.trim(), password })
  }
  return (
    <PortalShell footer="You get a customer account when a salon shares an invite link with you. Ask the salon for one if you do not have it.">
      <p className="eyebrow">For customers</p>
      <h1 className="display mt-2 text-3xl font-semibold leading-tight">Log in to your appointments</h1>
      <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-4">
        <InlineError error={signIn.error} />
        <FormField label="Email" error={errors.email} required>{(p) => <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} {...p} />}</FormField>
        <FormField label="Password" error={errors.password} required>{(p) => <PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} {...p} />}</FormField>
        <Button type="submit" size="lg" loading={signIn.isPending} data-testid="portal-login">Log in</Button>
      </form>
      <p className="mt-4 text-center text-sm text-muted">Run a salon? <Link to="/login" className="font-semibold text-action underline-offset-4 hover:underline">Business log in</Link></p>
    </PortalShell>
  )
}
