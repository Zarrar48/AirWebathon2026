import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { buttonClasses } from '@/components/ui/Button'
import { PageHeader } from '@/components/ui/Cards'
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable'
import { EmptyState, ErrorState, SkeletonRows, StatusBadge } from '@/components/feedback/Feedback'
import { useRecoveryCases } from '@/services/queries'
import { formatDay, formatMoney, formatTimeRange } from '@/utils/format'
import { useDocumentTitle } from '@/hooks'
import { cn } from '@/utils/cn'
import type { CaseStatus, RecoveryCase } from '@/types/api'

const tabs: Array<{ id: CaseStatus | ''; label: string }> = [
  { id: '', label: 'All' }, { id: 'open', label: 'Open' }, { id: 'offered', label: 'Offered' },
  { id: 'recovered', label: 'Recovered' }, { id: 'expired', label: 'Expired' }, { id: 'closed', label: 'Closed' },
]
const isStatus = (v: string | null): v is CaseStatus => tabs.some((t) => t.id && t.id === v)

export default function RecoveryListPage() {
  useDocumentTitle('Recovery')
  const [params, setParams] = useSearchParams()
  const status = isStatus(params.get('status')) ? (params.get('status') as CaseStatus) : ''
  const [page, setPage] = useState(1)
  const { data, isPending, error, refetch } = useRecoveryCases({ status: status || undefined, page, pageSize: 20 })
  const select = (id: CaseStatus | '') => { setPage(1); setParams(id ? { status: id } : {}) }

  const columns: Column<RecoveryCase>[] = [
    { key: 'slot', header: 'Slot', primary: true, cell: (c) => <><span className="font-semibold">{formatDay(c.startAtUtc)}</span> <span className="tnum text-muted">{formatTimeRange(c.startAtUtc, c.endAtUtc)}</span></> },
    { key: 'service', header: 'Service', cell: (c) => <>{c.serviceName} <span className="text-muted">with {c.staffName}</span></> },
    { key: 'customer', header: 'Cancelled by', cell: (c) => c.customerName },
    { key: 'value', header: 'Opportunity', className: 'tnum font-semibold', cell: (c) => formatMoney(c.price) },
    { key: 'status', header: 'Status', cell: (c) => <StatusBadge status={c.status} /> },
    { key: 'actions', header: 'Actions', actions: true, className: 'text-right', cell: (c) => <Link to={`/app/recovery/${c.id}`} className={buttonClasses(c.status === 'open' ? 'primary' : 'secondary', 'sm')} aria-label={`Open recovery case for ${c.customerName}, ${formatDay(c.startAtUtc)}`}>{c.status === 'open' ? 'Recover' : 'Open'}</Link> },
  ]

  return (
    <>
      <PageHeader title="Recovery" description="Every cancellation becomes a case. Offer the slot to the best waitlisted match before it goes empty." />
      <div role="group" aria-label="Filter cases by status" className="mb-4 flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <button key={t.label} type="button" aria-pressed={status === t.id} onClick={() => select(t.id)}
            className={cn('min-h-10 rounded-full border px-4 text-sm font-semibold transition-colors', status === t.id ? 'border-action bg-action text-surface' : 'border-line-strong bg-surface hover:bg-blush')}>{t.label}</button>
        ))}
      </div>
      {isPending ? <SkeletonRows /> : error ? <ErrorState error={error} onRetry={() => void refetch()} /> : data.items.length === 0 ? (
        <EmptyState icon="recovery" title={status ? `No ${status} cases` : 'No recovery cases yet'} description={status ? 'Try another filter.' : 'When you cancel a confirmed appointment, a recovery case appears here with ranked waitlist matches.'}
          action={status ? undefined : <Link to="/app/appointments" className={buttonClasses('secondary')}>Go to appointments</Link>} />
      ) : (
        <>
          <DataTable caption="Recovery cases" columns={columns} rows={data.items} rowKey={(c) => c.id} />
          <Pagination page={data.page} pageSize={data.pageSize} totalCount={data.totalCount} onPage={setPage} />
        </>
      )}
    </>
  )
}
