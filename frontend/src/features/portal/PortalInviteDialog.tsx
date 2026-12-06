import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Icon } from '@/components/ui/Icon'
import { InlineError } from '@/components/feedback/Feedback'
import { FormField, Input } from '@/components/forms/Fields'
import { useCreatePortalInvite } from '@/services/portal'
import { formatDayTime } from '@/utils/format'
import type { Customer, PortalInviteCreated } from '@/types/api'

// Staff action. The link is shown once and is NOT sent by NafaFlow: the business shares it themselves.
export function PortalInviteDialog({ customer, open, onOpenChange }: { customer: Customer; open: boolean; onOpenChange: (o: boolean) => void }) {
  const create = useCreatePortalInvite()
  const [invite, setInvite] = useState<PortalInviteCreated | null>(null)
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)

  const make = async () => { try { setInvite(await create.mutateAsync(customer.id)); setCopied(null) } catch { /* surfaced through create.error */ } }
  const copy = async () => {
    if (!invite) return
    try { await navigator.clipboard.writeText(invite.inviteUrl); setCopied('yes') } catch { setCopied('no') }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Customer portal invite"
      description={`Let ${customer.name} see and cancel their own appointments with you.`}
      footer={invite
        ? <Button onClick={() => onOpenChange(false)}>Done</Button>
        : <><Button variant="secondary" onClick={() => onOpenChange(false)}>Close</Button><Button loading={create.isPending} onClick={() => void make()} data-testid="portal-invite-create">Create invite link</Button></>}>
      <div className="flex flex-col gap-4">
        <InlineError error={create.error} />
        {invite ? (
          <>
            <p role="status" className="flex gap-2 rounded-md bg-success-soft p-3 text-sm font-semibold"><Icon name="check" size={18} className="mt-0.5 shrink-0 text-success" />Invite link ready</p>
            <FormField label="Invite link" hint={`Works once. Valid until ${formatDayTime(invite.expiresAtUtc)} PKT.`}>
              {(p) => <div className="flex gap-2"><Input readOnly value={invite.inviteUrl} onFocus={(e) => e.currentTarget.select()} data-testid="portal-invite-url" {...p} /><Button variant="secondary" icon="copy" onClick={() => void copy()} data-testid="portal-invite-copy">Copy</Button></div>}
            </FormField>
            {copied === 'yes' ? <p role="status" className="text-sm font-medium text-success">Copied to the clipboard.</p> : null}
            {copied === 'no' ? <p role="alert" className="text-sm font-medium text-danger">Could not copy automatically. Select the link and copy it yourself.</p> : null}
            <p className="rounded-md bg-blush p-3 text-sm">NafaFlow does <strong>not</strong> send this link. Share it with {customer.name} yourself, for example by WhatsApp or SMS. It is shown only now; creating another link replaces this one.</p>
          </>
        ) : (
          <p className="text-sm text-muted">This creates a private, single-use link that is valid for 72 hours. {customer.name} opens it, chooses a password and can then see and cancel their own appointments with your business. Nothing is sent automatically.</p>
        )}
      </div>
    </Dialog>
  )
}
