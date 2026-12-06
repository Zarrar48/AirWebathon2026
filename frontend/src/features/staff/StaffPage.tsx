import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '@/components/ui/Button'
import { PageHeader } from '@/components/ui/Cards'
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog'
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable'
import { ActiveBadge, ReadOnlyNote } from '@/components/feedback/Misc'
import { EmptyState, ErrorState, InlineError, messageOf, SkeletonRows } from '@/components/feedback/Feedback'
import { useToast } from '@/components/feedback/Toast'
import { Checkbox, FormField, Input, SearchInput } from '@/components/forms/Fields'
import { useAuth } from '@/features/auth/AuthProvider'
import { useSaveStaff, useStaff } from '@/services/queries'
import { staffSchema, type StaffForm } from '@/schemas/catalog'
import { applyServerErrors } from '@/utils/forms'
import { useDebounced, useDocumentTitle } from '@/hooks'
import type { Staff } from '@/types/api'

function StaffDialog({ member, open, onOpenChange }: { member: Staff | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const save = useSaveStaff()
  const toast = useToast()
  const [formError, setFormError] = useState<unknown>(null)
  const { register, handleSubmit, setError, formState: { errors } } = useForm<StaffForm>({
    resolver: zodResolver(staffSchema), defaultValues: { name: member?.name ?? '', isActive: member?.isActive ?? true },
  })
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null)
    try {
      await save.mutateAsync({ id: member?.id, body: v })
      toast.success(member ? 'Team member updated.' : 'Team member added.')
      onOpenChange(false)
    } catch (e) { if (!applyServerErrors(e, setError, ['name', 'isActive'])) setFormError(e) }
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={member ? 'Edit team member' : 'New team member'} description="Any active team member can perform any active service."
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="staff-form" loading={save.isPending}>{member ? 'Save changes' : 'Add team member'}</Button></>}>
      <form id="staff-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <InlineError error={formError} />
        <FormField label="Name" error={errors.name?.message} required>{(p) => <Input autoComplete="off" {...p} {...register('name')} />}</FormField>
        <Checkbox label="Active" description="Inactive team members cannot be booked." {...register('isActive')} />
      </form>
    </Dialog>
  )
}

export default function StaffPage() {
  useDocumentTitle('Staff')
  const { canManageCatalog } = useAuth()
  const toast = useToast()
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const dq = useDebounced(q)
  const { data, isPending, error, refetch } = useStaff({ page, q: dq })
  const save = useSaveStaff()
  const [editing, setEditing] = useState<Staff | null>(null)
  const [open, setOpen] = useState(false)
  const [archiving, setArchiving] = useState<Staff | null>(null)
  const [archiveError, setArchiveError] = useState<string | null>(null)

  const setActive = async (s: Staff, isActive: boolean) => {
    setArchiveError(null)
    try {
      await save.mutateAsync({ id: s.id, body: { name: s.name, isActive } })
      toast.success(isActive ? `${s.name} restored.` : `${s.name} archived.`)
      setArchiving(null)
    } catch (e) { setArchiveError(messageOf(e)) }
  }

  const columns: Column<Staff>[] = [
    { key: 'name', header: 'Name', primary: true, cell: (s) => <span className="font-semibold">{s.name}</span> },
    { key: 'status', header: 'Status', cell: (s) => <ActiveBadge active={s.isActive} /> },
    ...(canManageCatalog ? [{
      key: 'actions', header: 'Actions', actions: true, className: 'text-right',
      cell: (s: Staff) => (
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="secondary" icon="edit" aria-label={`Edit ${s.name}`} onClick={() => { setEditing(s); setOpen(true) }}>Edit</Button>
          {s.isActive
            ? <Button size="sm" variant="ghost" aria-label={`Archive ${s.name}`} onClick={() => { setArchiveError(null); setArchiving(s) }}>Archive</Button>
            : <Button size="sm" variant="ghost" aria-label={`Restore ${s.name}`} onClick={() => void setActive(s, true)}>Restore</Button>}
        </div>
      ),
    }] : []),
  ]

  return (
    <>
      <PageHeader title="Staff" description="The people who deliver your services."
        actions={canManageCatalog ? <Button icon="plus" onClick={() => { setEditing(null); setOpen(true) }}>New team member</Button> : undefined} />
      {!canManageCatalog ? <ReadOnlyNote what="staff" who="an owner or manager" /> : null}
      <div className="mb-4 flex flex-wrap gap-3"><SearchInput value={q} onChange={(v) => { setQ(v); setPage(1) }} label="Search staff" /></div>
      {isPending ? <SkeletonRows /> : error ? <ErrorState error={error} onRetry={() => void refetch()} /> : data.items.length === 0 ? (
        <EmptyState icon="user" title={dq ? 'No team members match that search' : 'No team members yet'} description={dq ? undefined : canManageCatalog ? 'Add the people who perform your services so appointments can be assigned.' : 'No team members have been added yet. Ask an owner or manager.'}
          action={canManageCatalog && !dq ? <Button icon="plus" onClick={() => { setEditing(null); setOpen(true) }}>New team member</Button> : undefined} />
      ) : (
        <>
          <DataTable caption="Staff" columns={columns} rows={data.items} rowKey={(s) => s.id} />
          <Pagination page={data.page} pageSize={data.pageSize} totalCount={data.totalCount} onPage={setPage} />
        </>
      )}
      {open ? <StaffDialog key={editing?.id ?? 'new'} member={editing} open={open} onOpenChange={setOpen} /> : null}
      <ConfirmDialog open={archiving !== null} onOpenChange={(o) => !o && setArchiving(null)} title={`Archive ${archiving?.name ?? 'team member'}?`}
        description="Archived team members can no longer be booked. Team members with future confirmed appointments cannot be archived."
        confirmLabel="Archive" danger loading={save.isPending} error={archiveError} onConfirm={() => archiving && void setActive(archiving, false)} />
    </>
  )
}
