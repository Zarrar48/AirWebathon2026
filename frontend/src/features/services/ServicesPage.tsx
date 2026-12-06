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
import { useSaveService, useServices } from '@/services/queries'
import { serviceSchema, type ServiceForm } from '@/schemas/catalog'
import { applyServerErrors } from '@/utils/forms'
import { formatMoney } from '@/utils/format'
import { useDebounced, useDocumentTitle } from '@/hooks'
import type { Service } from '@/types/api'

function ServiceDialog({ service, open, onOpenChange }: { service: Service | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const save = useSaveService()
  const toast = useToast()
  const [formError, setFormError] = useState<unknown>(null)
  const { register, handleSubmit, setError, formState: { errors } } = useForm<ServiceForm>({
    resolver: zodResolver(serviceSchema),
    defaultValues: { name: service?.name ?? '', durationMinutes: service?.durationMinutes ?? 60, price: service?.price ?? 0, isActive: service?.isActive ?? true },
  })
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null)
    try {
      await save.mutateAsync({ id: service?.id, body: v })
      toast.success(service ? 'Service updated.' : 'Service added.')
      onOpenChange(false)
    } catch (e) { if (!applyServerErrors(e, setError, ['name', 'durationMinutes', 'price', 'isActive'])) setFormError(e) }
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={service ? 'Edit service' : 'New service'} description="Duration and price are used for every booking and recovery offer."
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="service-form" loading={save.isPending}>{service ? 'Save changes' : 'Add service'}</Button></>}>
      <form id="service-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <InlineError error={formError} />
        <FormField label="Service name" error={errors.name?.message} required>{(p) => <Input autoComplete="off" {...p} {...register('name')} />}</FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Duration (minutes)" error={errors.durationMinutes?.message} hint="15 to 240" required>{(p) => <Input type="number" inputMode="numeric" step={5} {...p} {...register('durationMinutes', { valueAsNumber: true })} />}</FormField>
          <FormField label="Price (PKR)" error={errors.price?.message} required>{(p) => <Input type="number" inputMode="decimal" step="0.01" {...p} {...register('price', { valueAsNumber: true })} />}</FormField>
        </div>
        <Checkbox label="Active" description="Inactive services cannot be booked or matched to the waitlist." {...register('isActive')} />
      </form>
    </Dialog>
  )
}

export default function ServicesPage() {
  useDocumentTitle('Services')
  const { canManageCatalog } = useAuth()
  const toast = useToast()
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const dq = useDebounced(q)
  const { data, isPending, error, refetch } = useServices({ page, q: dq })
  const save = useSaveService()
  const [editing, setEditing] = useState<Service | null>(null)
  const [open, setOpen] = useState(false)
  const [archiving, setArchiving] = useState<Service | null>(null)
  const [archiveError, setArchiveError] = useState<string | null>(null)

  const setActive = async (s: Service, isActive: boolean) => {
    setArchiveError(null)
    try {
      await save.mutateAsync({ id: s.id, body: { name: s.name, durationMinutes: s.durationMinutes, price: s.price, isActive } })
      toast.success(isActive ? `${s.name} restored.` : `${s.name} archived.`)
      setArchiving(null)
    } catch (e) { setArchiveError(messageOf(e)) }
  }

  const columns: Column<Service>[] = [
    { key: 'name', header: 'Service', primary: true, cell: (s) => <span className="font-semibold">{s.name}</span> },
    { key: 'duration', header: 'Duration', cell: (s) => `${s.durationMinutes} min` },
    { key: 'price', header: 'Price', className: 'tnum', cell: (s) => formatMoney(s.price) },
    { key: 'status', header: 'Status', cell: (s) => <ActiveBadge active={s.isActive} /> },
    ...(canManageCatalog ? [{
      key: 'actions', header: 'Actions', actions: true, className: 'text-right',
      cell: (s: Service) => (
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
      <PageHeader title="Services" description="What you sell. Archive a service instead of deleting it to keep your history intact."
        actions={canManageCatalog ? <Button icon="plus" onClick={() => { setEditing(null); setOpen(true) }}>New service</Button> : undefined} />
      {!canManageCatalog ? <ReadOnlyNote what="services" who="an owner or manager" /> : null}
      <div className="mb-4 flex flex-wrap gap-3"><SearchInput value={q} onChange={(v) => { setQ(v); setPage(1) }} label="Search services" /></div>
      {isPending ? <SkeletonRows /> : error ? <ErrorState error={error} onRetry={() => void refetch()} /> : data.items.length === 0 ? (
        <EmptyState icon="scissors" title={dq ? 'No services match that search' : 'No services yet'} description={dq ? undefined : canManageCatalog ? 'Add a service with a duration and price. Then add staff, customers and book your first appointment.' : 'No services have been added yet. Ask an owner or manager.'}
          action={canManageCatalog && !dq ? <Button icon="plus" onClick={() => { setEditing(null); setOpen(true) }}>New service</Button> : undefined} />
      ) : (
        <>
          <DataTable caption="Services" columns={columns} rows={data.items} rowKey={(s) => s.id} />
          <Pagination page={data.page} pageSize={data.pageSize} totalCount={data.totalCount} onPage={setPage} />
        </>
      )}
      {open ? <ServiceDialog key={editing?.id ?? 'new'} service={editing} open={open} onOpenChange={setOpen} /> : null}
      <ConfirmDialog open={archiving !== null} onOpenChange={(o) => !o && setArchiving(null)} title={`Archive ${archiving?.name ?? 'service'}?`}
        description="Archived services can no longer be booked or matched to the waitlist. Existing history is kept. Services with future confirmed appointments cannot be archived."
        confirmLabel="Archive service" danger loading={save.isPending} error={archiveError} onConfirm={() => archiving && void setActive(archiving, false)} />
    </>
  )
}
