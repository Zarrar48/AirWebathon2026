import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '@/components/ui/Button'
import { Card, PageHeader } from '@/components/ui/Cards'
import { ReadOnlyNote } from '@/components/feedback/Misc'
import { InlineError } from '@/components/feedback/Feedback'
import { useToast } from '@/components/feedback/Toast'
import { FormField, Input } from '@/components/forms/Fields'
import { useAuth } from '@/features/auth/AuthProvider'
import { useUpdateBusiness } from '@/services/queries'
import { businessSchema, type BusinessForm } from '@/schemas/catalog'
import { applyServerErrors } from '@/utils/forms'
import { usePwa } from '@/hooks/pwa'
import { LogoCard } from './LogoCard'
import { WorkingHoursCard } from './WorkingHoursCard'
import { useDocumentTitle } from '@/hooks'

export default function SettingsPage() {
  useDocumentTitle('Settings')
  const { session, isOwner } = useAuth()
  const toast = useToast()
  const update = useUpdateBusiness()
  const { canInstall, install } = usePwa()
  const [formError, setFormError] = useState<unknown>(null)
  const { register, handleSubmit, setError, formState: { errors, isDirty } } = useForm<BusinessForm>({
    resolver: zodResolver(businessSchema), defaultValues: { name: session?.business.name ?? '' },
  })
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null)
    try { await update.mutateAsync(v.name); toast.success('Business name updated.') }
    catch (e) { if (!applyServerErrors(e, setError, ['name'])) setFormError(e) }
  })
  if (!session) return null
  return (
    <>
      <PageHeader title="Settings" description="Your business profile and account." />
      {!isOwner ? <ReadOnlyNote what="settings" /> : null}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="display text-xl font-semibold">Business</h2>
          <form onSubmit={onSubmit} noValidate className="mt-4 flex flex-col gap-4">
            <InlineError error={formError} />
            <FormField label="Business name" error={errors.name?.message} required>{(p) => <Input readOnly={!isOwner} {...p} {...register('name')} />}</FormField>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
              <dt className="text-muted">Time zone</dt><dd>{session.business.timeZone} (PKT, UTC+05:00)</dd>
              <dt className="text-muted">Currency</dt><dd>{session.business.currency}</dd>
            </dl>
            {isOwner ? <div><Button type="submit" loading={update.isPending} disabled={!isDirty}>Save changes</Button></div> : null}
          </form>
        </Card>
        <WorkingHoursCard key={`${session.business.workStart}-${session.business.workEnd}`} business={session.business} isOwner={isOwner} />
        {session.business.logoVersion !== undefined ? <LogoCard business={session.business} isOwner={isOwner} /> : null}
        <Card>
          <h2 className="display text-xl font-semibold">Your account</h2>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-muted">Name</dt><dd>{session.user.name}</dd>
            <dt className="text-muted">Email</dt><dd className="break-all">{session.user.email}</dd>
            <dt className="text-muted">Role</dt><dd className="capitalize">{session.user.role}</dd>
          </dl>
          <h3 className="mt-6 font-semibold">Install NafaFlow</h3>
          {canInstall
            ? <div className="mt-2"><Button variant="secondary" icon="download" onClick={() => void install()}>Install app</Button></div>
            : <p className="mt-1 text-sm text-muted">Use your browser menu, for example &ldquo;Install app&rdquo; or &ldquo;Add to Home Screen&rdquo;, to add NafaFlow to your device. NafaFlow always needs a connection to show bookings.</p>}
        </Card>
      </div>
    </>
  )
}
