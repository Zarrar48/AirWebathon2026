import { cn } from '@/utils/cn'

// Brand concept A is the default; switch ACTIVE_CONCEPT to 'b' or 'c' to compare alternatives
const ACTIVE_CONCEPT: 'a' | 'b' | 'c' = 'a'
const assets = import.meta.glob('/src/assets/brand/concepts/*/*.svg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const url = (file: string) => assets[`/src/assets/brand/concepts/concept-${ACTIVE_CONCEPT}/${file}.svg`] ?? ''

export function Logo({ variant = 'horizontal', dark, className, alt = 'NafaFlow' }: { variant?: 'horizontal' | 'mark' | 'wordmark'; dark?: boolean; className?: string; alt?: string }) {
  const file = variant === 'mark' ? (dark ? 'mark-dark' : 'mark') : variant === 'horizontal' ? (dark ? 'horizontal-dark' : 'horizontal') : dark ? 'wordmark-dark' : 'wordmark'
  return <img src={url(file)} alt={alt} className={cn(variant === 'mark' ? 'h-10 w-10' : 'h-9 w-auto', className)} draggable={false} />
}

/** Branded loader: the mark gently breathes; static under reduced motion */
export function BrandLoader({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex min-h-[40vh] flex-col items-center justify-center gap-4">
      <img src={url('mark')} alt="" className="nf-breathe size-14" />
      <p className="text-sm font-medium text-muted">{label}</p>
    </div>
  )
}
