import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '@/components/ui/Button'
import { PageHeader } from '@/components/ui/Cards'
import { Dialog } from '@/components/ui/Dialog'
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable'
import { ActiveBadge } from '@/components/feedback/Misc'
import { EmptyState, ErrorState, InlineError, messageOf, SkeletonRows } from '@/components/feedback/Feedback'
import { useToast } from '@/components/feedback/Toast'
import { Checkbox, FormField, Input, PasswordInput, RhfSelect, SearchInput, Select } from '@/components/forms/Fields'
import { useAuth } from '@/features/auth/AuthProvider'
import { useSaveUser, useSetUserPassword, useUsers } from '@/services/queries'
import { resetPasswordSchema, userCreateSchema, userEditSchema, type ResetPasswordForm, type UserCreateForm, type UserEditForm } from '@/schemas/users'
import { applyServerErrors } from '@/utils/forms'
import { useDebounced, useDocumentTitle } from '@/hooks'
import type { AppUser, Role } from '@/types/api'

const ROLE_LABEL: Record<Role, string> = { owner: 'Owner (admin)', manager: 'Manager', staff: 'Staff' }
const ROLE_OPTIONS = (['owner', 'manager', 'staff'] as Role[]).map((r) => ({ value: r, label: ROLE_LABEL[r] }))

function RoleBadge({ role }: { role: Role }) {
  return <span className="inline-flex rounded-sm bg-accent px-2 py-0.5 text-xs font-semibold text-ink">{ROLE_LABEL[role]}</span>
}

function CreateUserDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const save = useSaveUser()
  const toast = useToast()
  const [formError, setFormError] = useState<unknown>(null)
  const { register, control, handleSubmit, setError, formState: { errors } } = useForm<UserCreateForm>({
    resolver: zodResolver(userCreateSchema), defaultValues: { name: '', email: '', role: 'staff', password: '' },
  })
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null)
    try {
      await save.mutateAsync({ body: v })
      toast.success(`${v.name} can now sign in.`)
      onOpenChange(false)
    } catch (e) { if (!applyServerErrors(e, setError, ['name', 'email', 'role', 'password'])) setFormError(e) }
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="New user" description="Creates a login. NafaFlow does not email anything: share the sign-in details yourself."
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="user-create-form" loading={save.isPending}>Create user</Button></>}>
      <form id="user-create-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <InlineError error={formError} />
        <FormField label="Full name" error={errors.name?.message} required>{(p) => <Input autoComplete="off" {...p} {...register('name')} />}</FormField>
        <FormField label="Email" error={errors.email?.message} required>{(p) => <Input type="email" autoComplete="off" {...p} {...register('email')} />}</FormField>
        <FormField label="Role" error={errors.role?.message} hint="Owner: everything, including users. Manager: also services and team. Staff: day-to-day work.">{(p) => <RhfSelect {...p} control={control} name="role" options={ROLE_OPTIONS} />}</FormField>
        <FormField label="Initial password" error={errors.password?.message} hint="At least 10 characters. They can change it after signing in." required>{(p) => <PasswordInput autoComplete="new-password" {...p} {...register('password')} />}</FormField>
      </form>
    </Dialog>
  )
}

function EditUserDialog({ user, open, onOpenChange }: { user: AppUser; open: boolean; onOpenChange: (o: boolean) => void }) {
  const save = useSaveUser()
  const toast = useToast()
  const [formError, setFormError] = useState<unknown>(null)
  const { register, control, handleSubmit, setError, formState: { errors } } = useForm<UserEditForm>({
    resolver: zodResolver(userEditSchema), defaultValues: { name: user.name, role: user.role, isActive: user.isActive },
  })
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null)
    try {
      // Send only what changed, so editing your own name never touches your own role or status
      const body: { name?: string; role?: Role; isActive?: boolean } = {}
      if (v.name !== user.name) body.name = v.name
      if (v.role !== user.role) body.role = v.role
      if (v.isActive !== user.isActive) body.isActive = v.isActive
      if (Object.keys(body).length === 0) { onOpenChange(false); return }
      await save.mutateAsync({ id: user.id, body })
      toast.success('User updated.')
      onOpenChange(false)
    } catch (e) { if (!applyServerErrors(e, setError, ['name', 'role', 'isActive'])) setFormError(e) }
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Edit user" description={user.email}
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="user-edit-form" loading={save.isPending}>Save changes</Button></>}>
      <form id="user-edit-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <InlineError error={formError} />
        <FormField label="Full name" error={errors.name?.message} required>{(p) => <Input autoComplete="off" {...p} {...register('name')} />}</FormField>
        <FormField label="Role" error={errors.role?.message} hint={user.isCurrent ? 'You cannot change your own role.' : 'A role change signs the user out; they sign in again with the new role.'}>
          {(p) => <RhfSelect {...p} control={control} name="role" options={ROLE_OPTIONS} disabled={user.isCurrent} />}
        </FormField>
        <Checkbox label="Active" description={user.isCurrent ? 'You cannot deactivate yourself.' : 'Inactive users are signed out and cannot sign in.'} disabled={user.isCurrent} {...register('isActive')} />
      </form>
    </Dialog>
  )
}

function ResetPasswordDialog({ user, open, onOpenChange }: { user: AppUser; open: boolean; onOpenChange: (o: boolean) => void }) {
  const setPassword = useSetUserPassword()
  const toast = useToast()
  const [formError, setFormError] = useState<unknown>(null)
  const { register, handleSubmit, setError, formState: { errors } } = useForm<ResetPasswordForm>({ resolver: zodResolver(resetPasswordSchema), defaultValues: { password: '' } })
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null)
    try {
      await setPassword.mutateAsync({ id: user.id, password: v.password })
      toast.success(`New password set for ${user.name}.`)
      onOpenChange(false)
    } catch (e) { if (!applyServerErrors(e, setError, ['password'])) setFormError(e) }
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Set a new password" description={`For ${user.name}. Share it with them yourself; NafaFlow does not send it.`}
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="user-password-form" loading={setPassword.isPending}>Set password</Button></>}>
      <form id="user-password-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <InlineError error={formError} />
        <FormField label="New password" error={errors.password?.message} hint="At least 10 characters." required>{(p) => <PasswordInput autoComplete="new-password" {...p} {...register('password')} />}</FormField>
      </form>
    </Dialog>
  )
}

// Only the owner may call /users, so managers and staff never fire the request
export default function UsersPage() {
  useDocumentTitle('Users')
  const { isOwner } = useAuth()
  if (!isOwner) return <EmptyState icon="shield" title="Only the owner can manage users" description="Ask the business owner to add or change a login." />
  return <UsersManager />
}

function UsersManager() {
  const toast = useToast()
  const save = useSaveUser()
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [role, setRole] = useState<'' | Role>('')
  const [status, setStatus] = useState<'' | 'active' | 'inactive'>('')
  const dq = useDebounced(q)
  const { data, isPending, error, refetch } = useUsers({ page, q: dq, role: role || undefined, active: status === '' ? undefined : status === 'active' })
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<AppUser | null>(null)
  const [resetting, setResetting] = useState<AppUser | null>(null)

  const setActive = async (u: AppUser, isActive: boolean) => {
    try { await save.mutateAsync({ id: u.id, body: { isActive } }); toast.success(isActive ? `${u.name} can sign in again.` : `${u.name} was deactivated and signed out.`) } catch (e) { toast.error(messageOf(e)) }
  }
  const filtered = Boolean(dq || role || status)
  const columns: Column<AppUser>[] = [
    { key: 'name', header: 'Name', primary: true, cell: (u) => <span className="font-semibold">{u.name}{u.isCurrent ? <span className="ml-2 rounded-sm bg-blush px-1.5 py-px text-xs font-semibold text-ink">You</span> : null}</span> },
    { key: 'email', header: 'Email', cell: (u) => u.email },
    { key: 'role', header: 'Role', cell: (u) => <RoleBadge role={u.role} /> },
    { key: 'status', header: 'Status', cell: (u) => <ActiveBadge active={u.isActive} inactiveLabel="Inactive" /> },
    {
      key: 'actions', header: 'Actions', actions: true, className: 'text-right',
      cell: (u) => (
        <span className="inline-flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="secondary" icon="edit" aria-label={`Edit ${u.name}`} onClick={() => setEditing(u)}>Edit</Button>
          {u.isCurrent ? null : <Button size="sm" variant="secondary" aria-label={`Set a new password for ${u.name}`} onClick={() => setResetting(u)}>Set password</Button>}
          {u.isCurrent ? null : u.isActive
            ? <Button size="sm" variant="ghost" aria-label={`Deactivate ${u.name}`} onClick={() => void setActive(u, false)}>Deactivate</Button>
            : <Button size="sm" variant="ghost" aria-label={`Reactivate ${u.name}`} onClick={() => void setActive(u, true)}>Reactivate</Button>}
        </span>
      ),
    },
  ]
  return (
    <>
      <PageHeader title="Users" description="Who can sign in to this workspace, and what they can do." actions={<Button icon="plus" onClick={() => setCreating(true)}>New user</Button>} />
      <ul className="mb-4 grid gap-2 text-sm sm:grid-cols-3" aria-label="What each role can do">
        <li className="rounded-md border border-line bg-surface p-3"><strong>Owner (admin)</strong><br /><span className="text-muted">Everything, including users and business settings.</span></li>
        <li className="rounded-md border border-line bg-surface p-3"><strong>Manager</strong><br /><span className="text-muted">Day-to-day work, plus services and the team. No users or settings.</span></li>
        <li className="rounded-md border border-line bg-surface p-3"><strong>Staff</strong><br /><span className="text-muted">Customers, appointments, waitlist and recovery. Services and team are read-only.</span></li>
      </ul>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="col-span-2 flex items-end sm:col-span-1"><SearchInput value={q} onChange={(v) => { setQ(v); setPage(1) }} label="Search users" placeholder="Search name or email" /></div>
        <FormField label="Role">{(p) => <Select {...p} value={role} onValueChange={(v) => { setRole(v as '' | Role); setPage(1) }} options={[{ value: '', label: 'All roles' }, ...ROLE_OPTIONS]} />}</FormField>
        <FormField label="Status">{(p) => <Select {...p} value={status} onValueChange={(v) => { setStatus(v as '' | 'active' | 'inactive'); setPage(1) }} options={[{ value: '', label: 'All users' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />}</FormField>
      </div>
      {isPending ? <SkeletonRows /> : error ? <ErrorState error={error} onRetry={() => void refetch()} /> : data.items.length === 0 ? (
        <EmptyState icon="users" title={filtered ? 'No users match those filters' : 'No users yet'} description={filtered ? 'Try another search, role or status.' : 'Add the people who should sign in.'} />
      ) : (
        <>
          <DataTable caption="Users" columns={columns} rows={data.items} rowKey={(u) => u.id} />
          <Pagination page={data.page} pageSize={data.pageSize} totalCount={data.totalCount} onPage={setPage} />
        </>
      )}
      {creating ? <CreateUserDialog open={creating} onOpenChange={setCreating} /> : null}
      {editing ? <EditUserDialog key={editing.id} user={editing} open onOpenChange={(o) => { if (!o) setEditing(null) }} /> : null}
      {resetting ? <ResetPasswordDialog key={resetting.id} user={resetting} open onOpenChange={(o) => { if (!o) setResetting(null) }} /> : null}
    </>
  )
}
