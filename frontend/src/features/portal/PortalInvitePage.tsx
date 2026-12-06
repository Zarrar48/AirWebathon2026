import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Button, buttonClasses } from '@/components/ui/Button'
import { InlineError, Skeleton } from '@/components/feedback/Feedback'
import { FormField, Input, PasswordInput } from '@/components/forms/Fields'
import { ApiError } from '@/services/http'
import { portalApi, usePortalSignIn } from '@/services/portal'
import { useDocumentTitle } from '@/hooks'
import { PortalMessage, PortalShell } from './PortalShell'

// Customer opens the link a business shared with them and chooses a password. Nothing here sends anything.
export default function PortalInvitePage() {
  const { token = '' } = useParams()
  useDocumentTitle('Set up your account')
  const navigate = useNavigate()
  const signIn = usePortalSignIn()
  const invite = useQuery({ queryKey: ['portal', 'invite', token], queryFn: () => portalApi.invite(token), retry: false, staleTime: Infinity })
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<{ email?: string; password?: string; confirm?: string }>({})

  // Drop the token from history once it has been used so it is not left in the address bar
  useEffect(() => { if (signIn.isSuccess) navigate('/portal', { replace: true }) }, [signIn.isSuccess, navigate])

  if (!token) return <Navigate to="/portal/login" replace />
  if (invite.isPending) return <PortalShell><div role="status" aria-label="Loading invite" className="flex flex-col gap-3"><Skeleton className="h-8 w-3/4" /><Skeleton className="h-24 w-full" /></div></PortalShell>
  if (invite.error) {
    const e = invite.error
    const status = e instanceof ApiError ? e.status : 0
    if (status === 404) return <PortalShell><PortalMessage icon="alert" title="This link is not valid" body="Check that you opened the full link you were sent. If you copied it, some characters may be missing." /></PortalShell>
    if (status === 410) return <PortalShell><PortalMessage icon="clock" title="This link has expired" body="Ask the salon to create a new invite link for you." /></PortalShell>
    if (status === 409) return <PortalShell><PortalMessage icon="info" title="This link was already used" body="Your account is set up. Log in to see your appointments."><Link to="/portal/login" className={buttonClasses('primary')}>Log in</Link></PortalMessage></PortalShell>
    return <PortalShell><PortalMessage icon="alert" title="We could not load this invite" body="Check your connection and try again."><Button onClick={() => void invite.refetch()}>Try again</Button></PortalMessage></PortalShell>
  }

  const inv = invite.data
  const submit = (ev: React.FormEvent) => {
    ev.preventDefault()
    const next: typeof errors = {}
    if (inv.requiresEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) next.email = 'Enter a valid email address.'
    if (password.length < 10) next.password = 'Use at least 10 characters.'
    if (confirm !== password) next.confirm = 'The passwords do not match.'
    setErrors(next)
    if (Object.keys(next).length > 0) return
    signIn.mutate({ kind: 'accept', token, password, email: inv.requiresEmail ? email.trim() : undefined })
  }

  return (
    <PortalShell>
      <p className="eyebrow">{inv.businessName}</p>
      <h1 className="display mt-2 text-3xl font-semibold leading-tight">Hello {inv.customerFirstName}</h1>
      <p className="mt-3 text-muted">Create your customer account to see your appointments with {inv.businessName} and cancel one if your plans change.</p>
      <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-4">
        <InlineError error={signIn.error} />
        {inv.requiresEmail ? <FormField label="Email" error={errors.email} hint="You will log in with this address." required>{(p) => <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} {...p} />}</FormField> : null}
        <FormField label="Password" error={errors.password} hint="At least 10 characters. If you already have a NafaFlow customer account, enter its existing password to link this business." required>{(p) => <PasswordInput autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} {...p} />}</FormField>
        <FormField label="Confirm password" error={errors.confirm} required>{(p) => <PasswordInput autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} {...p} />}</FormField>
        <Button type="submit" size="lg" loading={signIn.isPending} data-testid="portal-accept">Create account</Button>
      </form>
      <p className="mt-4 text-center text-sm text-muted">Already set up? <Link to="/portal/login" className="font-semibold text-action underline-offset-4 hover:underline">Log in</Link></p>
    </PortalShell>
  )
}
