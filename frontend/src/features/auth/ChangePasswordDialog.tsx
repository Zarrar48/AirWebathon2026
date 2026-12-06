import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { InlineError } from '@/components/feedback/Feedback'
import { useToast } from '@/components/feedback/Toast'
import { FormField, PasswordInput } from '@/components/forms/Fields'
import { useChangePassword } from '@/services/queries'
import { changePasswordSchema, type ChangePasswordForm } from '@/schemas/users'
import { applyServerErrors } from '@/utils/forms'

// Any signed-in user changes their own password; the current password is required
export function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const change = useChangePassword()
  const toast = useToast()
  const [formError, setFormError] = useState<unknown>(null)
  const { register, handleSubmit, setError, reset, formState: { errors } } = useForm<ChangePasswordForm>({
    resolver: zodResolver(changePasswordSchema), defaultValues: { currentPassword: '', newPassword: '' },
  })
  const close = (o: boolean) => { if (!o) { reset(); setFormError(null) } onOpenChange(o) }
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null)
    try {
      await change.mutateAsync(v)
      toast.success('Password changed.')
      close(false)
    } catch (e) { if (!applyServerErrors(e, setError, ['currentPassword', 'newPassword'])) setFormError(e) }
  })
  return (
    <Dialog open={open} onOpenChange={close} title="Change password" description="Use at least 10 characters."
      footer={<><Button variant="secondary" onClick={() => close(false)}>Cancel</Button><Button type="submit" form="change-password-form" loading={change.isPending}>Change password</Button></>}>
      <form id="change-password-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <InlineError error={formError} />
        <FormField label="Current password" error={errors.currentPassword?.message} required>{(p) => <PasswordInput autoComplete="current-password" {...p} {...register('currentPassword')} />}</FormField>
        <FormField label="New password" error={errors.newPassword?.message} required>{(p) => <PasswordInput autoComplete="new-password" {...p} {...register('newPassword')} />}</FormField>
      </form>
    </Dialog>
  )
}
