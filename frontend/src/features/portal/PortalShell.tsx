import type { ReactNode } from 'react'
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '@/components/brand/Logo'
import { Icon } from '@/components/ui/Icon'
import { cn } from '@/utils/cn'

// Shared frame for the customer portal pages: private, never indexed, deliberately plain.
export function PortalShell({ children, wide, footer }: { children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'robots'; meta.content = 'noindex, nofollow'
    document.head.appendChild(meta)
    return () => meta.remove()
  }, [])
  return (
    <div className="grain flex min-h-dvh flex-col items-center px-4 py-8 pt-safe">
      <Link to="/" aria-label="NafaFlow home" className="mb-6"><Logo variant="horizontal" /></Link>
      <main className={cn('w-full rounded-lg border border-line bg-surface p-6 shadow-md sm:p-8', wide ? 'max-w-4xl' : 'max-w-md')}>{children}</main>
      <p className="mt-6 max-w-md text-center text-xs text-muted">{footer ?? 'Your customer account lets you see and manage your own appointments. Times are in Pakistan Standard Time.'}</p>
    </div>
  )
}

export function PortalMessage({ icon, title, body, children }: { icon: 'alert' | 'clock' | 'info' | 'check'; title: string; body: string; children?: ReactNode }) {
  return (
    <div role="status" className="text-center">
      <span className="mx-auto flex size-12 items-center justify-center rounded-sm border border-line-strong bg-blush"><Icon name={icon} size={24} /></span>
      <h1 className="display mt-4 text-2xl font-semibold">{title}</h1>
      <p className="mt-2 text-muted">{body}</p>
      {children ? <div className="mt-5 flex justify-center gap-3">{children}</div> : null}
    </div>
  )
}
