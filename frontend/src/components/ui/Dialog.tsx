import * as RD from '@radix-ui/react-dialog'
import type { ReactNode } from 'react'
import { cn } from '@/utils/cn'
import { Button } from './Button'
import { IconButton } from './Button'

interface BaseProps {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string
  children?: ReactNode; footer?: ReactNode; className?: string
}

// Radix handles focus trap, Escape and focus return
export function Dialog({ open, onOpenChange, title, description, children, footer, className }: BaseProps) {
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="nf-overlay fixed inset-0 z-50 bg-ink/45" />
        <RD.Content
          aria-describedby={undefined}
          className={cn('nf-dialog fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-line bg-surface shadow-lg', className)}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div className="min-w-0">
              <RD.Title className="display text-xl font-semibold text-ink">{title}</RD.Title>
              {description ? <RD.Description className="mt-1 text-sm text-muted">{description}</RD.Description> : null}
            </div>
            <RD.Close asChild><IconButton icon="x" label="Close dialog" className="-mr-2 -mt-1 shrink-0" /></RD.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer ? <div className="flex flex-wrap justify-end gap-3 border-t border-line bg-porcelain px-5 py-3 rounded-b-lg">{footer}</div> : null}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  )
}

export function Drawer({ open, onOpenChange, title, description, children, footer, side = 'right', className }: BaseProps & { side?: 'left' | 'right' }) {
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="nf-overlay fixed inset-0 z-50 bg-ink/45" />
        <RD.Content
          className={cn(
            'fixed inset-y-0 z-50 flex w-[min(26rem,100vw)] flex-col bg-surface shadow-lg',
            side === 'right' ? 'nf-drawer right-0 border-l border-line' : 'nf-drawer-left left-0 border-r border-line',
            className,
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 pt-safe">
            <div className="min-w-0">
              <RD.Title className="display text-xl font-semibold text-ink">{title}</RD.Title>
              {description ? <RD.Description className="mt-1 text-sm text-muted">{description}</RD.Description> : <RD.Description className="sr-only">{title}</RD.Description>}
            </div>
            <RD.Close asChild><IconButton icon="x" label="Close panel" className="-mr-2 -mt-1 shrink-0" /></RD.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer ? <div className="flex flex-wrap justify-end gap-3 border-t border-line bg-porcelain px-5 py-3 pb-safe">{footer}</div> : null}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  )
}

interface ConfirmProps {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description: string
  confirmLabel: string; onConfirm: () => void; loading?: boolean; danger?: boolean; error?: string | null; children?: ReactNode
}
export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel, onConfirm, loading, danger, error, children }: ConfirmProps) {
  return (
    <Dialog
      open={open} onOpenChange={onOpenChange} title={title} description={description}
      footer={<>
        <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={loading}>Keep it</Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
      </>}
    >
      {children}
      {error ? <p role="alert" className="mt-3 rounded-md bg-danger-soft px-3 py-2 text-sm font-medium text-danger">{error}</p> : null}
    </Dialog>
  )
}
