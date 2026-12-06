import { cn } from '@/utils/cn'

// The official wave-and-arrow logo is the default. Switch ACTIVE_CONCEPT to 'concept-a' | 'concept-b' | 'concept-c' to compare the alternatives
const ACTIVE_CONCEPT: 'official' | 'concept-a' | 'concept-b' | 'concept-c' = 'official'
const assets = import.meta.glob('/src/assets/brand/concepts/*/*.svg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const url = (file: string) => assets[`/src/assets/brand/concepts/${ACTIVE_CONCEPT}/${file}.svg`] ?? ''

export function Logo({ variant = 'horizontal', dark, className, alt = 'NafaFlow' }: { variant?: 'horizontal' | 'mark' | 'wordmark'; dark?: boolean; className?: string; alt?: string }) {
  const file = variant === 'mark' ? (dark ? 'mark-dark' : 'mark') : variant === 'horizontal' ? (dark ? 'horizontal-dark' : 'horizontal') : dark ? 'wordmark-dark' : 'wordmark'
  // cn() does not resolve conflicting Tailwind classes, so only apply the default height when the caller gives none
  const defaultHeight = className && /(^|\s)h-/.test(className) ? '' : variant === 'wordmark' ? 'h-20' : 'h-9'
  return <img src={url(file)} alt={alt} className={cn('w-auto', defaultHeight, className)} draggable={false} />
}

/** Branded loader: the mark gently breathes; static under reduced motion */
export function BrandLoader({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex min-h-[40vh] flex-col items-center justify-center gap-4">
      <img src={url('mark')} alt="" className="nf-breathe h-14 w-auto" />
      <p className="text-sm font-medium text-muted">{label}</p>
    </div>
  )
}
