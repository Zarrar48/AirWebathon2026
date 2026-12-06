import type { ReactNode } from 'react'
import { useMediaQuery } from '@/hooks'
import { Button } from './Button'
import { cn } from '@/utils/cn'

export interface Column<T> {
  key: string; header: string; cell: (row: T) => ReactNode
  className?: string
  /** Shown as the card heading on narrow screens */
  primary?: boolean
  /** Rendered in the card footer on narrow screens (row actions) */
  actions?: boolean
}

interface Props<T> { columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string; caption: string; onRowClick?: (row: T) => void }

// Table on wide screens (scrolls inside its own region), stacked cards on narrow ones. Only one is rendered.
export function DataTable<T>({ columns, rows, rowKey, caption }: Props<T>) {
  const wide = useMediaQuery('(min-width: 768px)')
  if (!wide) {
    const primary = columns.find((c) => c.primary) ?? columns[0]
    const actions = columns.find((c) => c.actions)
    const rest = columns.filter((c) => c !== primary && c !== actions)
    return (
      <ul aria-label={caption} className="flex flex-col gap-3">
        {rows.map((row) => (
          <li key={rowKey(row)} className="rounded-md border border-line bg-surface p-3.5 shadow-sm">
            {primary ? <div className="mb-2 font-semibold text-ink">{primary.cell(row)}</div> : null}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              {rest.map((c) => (
                <div key={c.key} className="contents">
                  <dt className="text-muted">{c.header}</dt>
                  <dd className="min-w-0 text-ink">{c.cell(row)}</dd>
                </div>
              ))}
            </dl>
            {actions ? <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">{actions.cell(row)}</div> : null}
          </li>
        ))}
      </ul>
    )
  }
  return (
    <div className="scroll-x rounded-md border border-line bg-surface shadow-sm" role="region" aria-label={caption} tabIndex={0}>
      <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line-strong bg-blush text-[0.7rem] uppercase tracking-[0.12em] text-muted">
            {columns.map((c) => <th key={c.key} scope="col" className={cn('px-3.5 py-2.5 font-semibold', c.className)}>{c.header}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className="border-b border-line transition-colors last:border-0 hover:bg-blush/70">
              {columns.map((c) => <td key={c.key} className={cn('px-3.5 py-2.5 align-middle', c.className)}>{c.cell(row)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Pagination({ page, pageSize, totalCount, onPage }: { page: number; pageSize: number; totalCount: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(totalCount / pageSize))
  if (totalCount <= pageSize) return null
  const from = (page - 1) * pageSize + 1
  const to = Math.min(totalCount, page * pageSize)
  return (
    <nav aria-label="Pagination" className="mt-4 flex items-center justify-between gap-3">
      <p className="text-sm text-muted tnum">Showing {from}–{to} of {totalCount}</p>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" icon="chevronLeft" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </nav>
  )
}
