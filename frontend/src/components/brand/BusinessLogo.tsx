import { useState } from 'react'
import { cn } from '@/utils/cn'

// The business's own logo (same-origin, authenticated). Falls back to the initial when none is set or the image fails.
export function BusinessLogo({ name, version, className }: { name: string; version?: string | null; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  const show = Boolean(version) && failed !== version
  return (
    <span aria-hidden="true" className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-accent display font-semibold text-ink', className)}>
      {show ? <img src={`/api/v1/business/logo?v=${encodeURIComponent(version ?? '')}`} alt="" className="size-full object-contain" onError={() => setFailed(version ?? null)} /> : name.trim().charAt(0).toUpperCase()}
    </span>
  )
}
