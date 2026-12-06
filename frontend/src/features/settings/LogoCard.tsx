import { useRef, useState } from 'react'
import { BusinessLogo } from '@/components/brand/BusinessLogo'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Cards'
import { Icon } from '@/components/ui/Icon'
import { InlineError } from '@/components/feedback/Feedback'
import { useToast } from '@/components/feedback/Toast'
import { useBusinessLogo } from '@/services/queries'
import type { Business } from '@/types/api'

const MAX_BYTES = 512 * 1024
const TYPES = ['image/png', 'image/jpeg', 'image/webp']

// Owner-only logo upload. The server re-validates type and size; these checks just give instant feedback.
export function LogoCard({ business, isOwner }: { business: Business; isOwner: boolean }) {
  const toast = useToast()
  const { upload, remove } = useBusinessLogo()
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [serverError, setServerError] = useState<unknown>(null)
  const [dragging, setDragging] = useState(false)
  const hasLogo = Boolean(business.logoVersion)

  const send = async (file: File | undefined) => {
    setError(null); setServerError(null)
    if (!file) return
    if (!TYPES.includes(file.type)) return setError('Use a PNG, JPEG or WebP image.')
    if (file.size > MAX_BYTES) return setError('The image is larger than 512 KB. Choose a smaller file.')
    try { await upload.mutateAsync(file); toast.success('Logo updated.') } catch (e) { setServerError(e) }
  }
  const clear = async () => {
    setError(null); setServerError(null)
    try { await remove.mutateAsync(); toast.success('Logo removed.') } catch (e) { setServerError(e) }
  }

  return (
    <Card className="lg:col-span-2">
      <h2 className="display text-xl font-semibold">Business logo</h2>
      <p className="mt-1 text-sm text-muted">Shown in your workspace{isOwner ? '' : '. Only the owner can change it'}. PNG, JPEG or WebP, up to 512 KB. A square image on a plain background works best.</p>
      <div className="mt-4 flex flex-wrap items-center gap-5">
        <BusinessLogo name={business.name} version={business.logoVersion} className="size-20 border border-line-strong text-3xl" />
        {isOwner ? (
          <div className="min-w-0 flex-1">
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); void send(e.dataTransfer.files[0]) }}
              className={`flex flex-wrap items-center gap-3 border border-dashed px-4 py-3 transition-colors ${dragging ? 'border-ink bg-accent' : 'border-line-strong bg-porcelain'}`}
            >
              <Icon name="download" size={18} className="rotate-180 text-muted" />
              <p className="flex-1 text-sm">Drag an image here, or</p>
              <input ref={input} type="file" accept={TYPES.join(',')} className="sr-only" aria-label="Choose logo file" onChange={(e) => { void send(e.target.files?.[0]); e.target.value = '' }} />
              <Button variant="secondary" size="sm" loading={upload.isPending} onClick={() => input.current?.click()}>{hasLogo ? 'Replace logo' : 'Choose file'}</Button>
              {hasLogo ? <Button variant="ghost" size="sm" loading={remove.isPending} onClick={() => void clear()}>Remove</Button> : null}
            </div>
            {error ? <p role="alert" className="mt-2 flex items-center gap-1.5 text-sm font-medium text-danger"><Icon name="alert" size={16} />{error}</p> : null}
            <div className="mt-2"><InlineError error={serverError} /></div>
          </div>
        ) : null}
      </div>
    </Card>
  )
}
