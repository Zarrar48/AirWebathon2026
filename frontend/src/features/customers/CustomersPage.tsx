import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '@/components/ui/Button'
import { PageHeader } from '@/components/ui/Cards'
import { Dialog } from '@/components/ui/Dialog'
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable'
import { EmptyState, ErrorState, InlineError, SkeletonRows } from '@/components/feedback/Feedback'
import { useToast } from '@/components/feedback/Toast'
import { FormField, Input, SearchInput } from '@/components/forms/Fields'
import { useCustomers, useSaveCustomer } from '@/services/queries'
import { customerSchema, normalizePhone, type CustomerForm } from '@/schemas/catalog'
import { applyServerErrors } from '@/utils/forms'
import { useDebounced, useDocumentTitle } from '@/hooks'
import { PortalInviteDialog } from '@/features/portal/PortalInviteDialog'
import type { Customer } from '@/types/api'

function CustomerDialog({ customer, open, onOpenChange }: { customer: Customer | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const save = useSaveCustomer()
  const toast = useToast()
  const [formError, setFormError] = useState<unknown>(null)
  const { register, handleSubmit, setError, formState: { errors } } = useForm<CustomerForm>({
    resolver: zodResolver(customerSchema), defaultValues: { name: customer?.name ?? '', phone: customer?.phone ?? '', email: customer?.email ?? '' },
  })
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null)
    try {
      await save.mutateAsync({ id: customer?.id, body: { name: v.name, phone: normalizePhone(v.phone) || undefined, email: v.email || undefined } })
      toast.success(customer ? 'Customer updated.' : 'Customer added.')
      onOpenChange(false)
    } catch (e) { if (!applyServerErrors(e, setError, ['name', 'phone', 'email'])) setFormError(e) }
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={customer ? 'Edit customer' : 'New customer'} description="A phone number or an email is required."
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="customer-form" loading={save.isPending}>{customer ? 'Save changes' : 'Add customer'}</Button></>}>
      <form id="customer-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <InlineError error={formError} />
        <FormField label="Full name" error={errors.name?.message} required>{(p) => <Input autoComplete="off" {...p} {...register('name')} />}</FormField>
        <FormField label="Phone" error={errors.phone?.message} hint="Local (03xx) or international (+92) format">{(p) => <Input type="tel" inputMode="tel" autoComplete="off" {...p} {...register('phone')} />}</FormField>
        <FormField label="Email" error={errors.email?.message}>{(p) => <Input type="email" autoComplete="off" {...p} {...register('email')} />}</FormField>
      </form>
    </Dialog>
  )
}

export default function CustomersPage() {
  useDocumentTitle('Customers')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const dq = useDebounced(q)
  const { data, isPending, error, refetch } = useCustomers({ page, q: dq })
  const [editing, setEditing] = useState<Customer | null>(null)
  const [open, setOpen] = useState(false)
  const openDialog = (c: Customer | null) => { setEditing(c); setOpen(true) }
  const [inviting, setInviting] = useState<Customer | null>(null)

  const columns: Column<Customer>[] = [
    { key: 'name', header: 'Name', primary: true, cell: (c) => <span className="font-semibold">{c.name}</span> },
    { key: 'phone', header: 'Phone', cell: (c) => c.phone ?? <span className="text-muted">Not provided</span> },
    { key: 'email', header: 'Email', cell: (c) => c.email ?? <span className="text-muted">Not provided</span> },
    { key: 'actions', header: 'Actions', actions: true, className: 'text-right', cell: (c) => <span className="inline-flex gap-2"><Button size="sm" variant="secondary" icon="edit" onClick={() => openDialog(c)} aria-label={`Edit ${c.name}`}>Edit</Button><Button size="sm" variant="secondary" icon="copy" onClick={() => setInviting(c)} aria-label={`Create portal invite for ${c.name}`} data-testid="portal-invite-open">Portal invite</Button></span> },
  ]
  return (
    <>
      <PageHeader title="Customers" description="The people you book. Add them once, then schedule or waitlist them." actions={<Button icon="plus" onClick={() => openDialog(null)}>New customer</Button>} />
      <div className="mb-4 flex flex-wrap gap-3"><SearchInput value={q} onChange={(v) => { setQ(v); setPage(1) }} label="Search customers" placeholder="Search name, phone or email" /></div>
      {isPending ? <SkeletonRows /> : error ? <ErrorState error={error} onRetry={() => void refetch()} /> : data.items.length === 0 ? (
        <EmptyState icon="users" title={dq ? 'No customers match that search' : 'No customers yet'} description={dq ? 'Try a different name, phone or email.' : 'Add your first customer to start booking appointments.'} action={dq ? undefined : <Button icon="plus" onClick={() => openDialog(null)}>New customer</Button>} />
      ) : (
        <>
          <DataTable caption="Customers" columns={columns} rows={data.items} rowKey={(c) => c.id} />
          <Pagination page={data.page} pageSize={data.pageSize} totalCount={data.totalCount} onPage={setPage} />
        </>
      )}
      {open ? <CustomerDialog key={editing?.id ?? 'new'} customer={editing} open={open} onOpenChange={setOpen} /> : null}
      {inviting ? <PortalInviteDialog key={inviting.id} customer={inviting} open onOpenChange={(o) => { if (!o) setInviting(null) }} /> : null}
    </>
  )
}
