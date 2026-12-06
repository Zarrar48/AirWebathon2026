import { Link } from 'react-router-dom'
import { buttonClasses } from '@/components/ui/Button'
import { Logo } from '@/components/brand/Logo'
import { useDocumentTitle } from '@/hooks'

export default function NotFoundPage() {
  useDocumentTitle('Page not found')
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <Logo variant="mark" className="h-14 w-auto" />
      <h1 className="display text-3xl font-semibold">We could not find that page</h1>
      <p className="max-w-md text-muted">The address may be mistyped or the page may have moved.</p>
      <div className="flex gap-3"><Link to="/" className={buttonClasses('secondary')}>Home</Link><Link to="/app/dashboard" className={buttonClasses('primary')}>Open workspace</Link></div>
    </main>
  )
}
