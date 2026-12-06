import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigation } from 'react-router-dom'
import * as DM from '@radix-ui/react-dropdown-menu'
import * as RD from '@radix-ui/react-dialog'
import { motion } from 'motion/react'
import { Logo } from '@/components/brand/Logo'
import { BusinessLogo } from '@/components/brand/BusinessLogo'
import { Icon } from '@/components/ui/Icon'
import { Button, IconButton } from '@/components/ui/Button'
import { useAuth } from '@/features/auth/AuthProvider'
import { ChangePasswordDialog } from '@/features/auth/ChangePasswordDialog'
import { useToast } from '@/components/feedback/Toast'
import { useOnline, usePwa } from '@/hooks/pwa'
import { useLiveUpdates, type LiveStatus } from '@/services/realtime'
import { formatLongDay } from '@/utils/format'
import { cn } from '@/utils/cn'
import { bottomNav, dailyNav, setupNav, type NavItem } from './nav'

function NavList({ items, onNavigate, heading, group }: { items: NavItem[]; onNavigate?: () => void; heading: string; group: string }) {
  return (
    <div>
      <p className="mb-1.5 px-3 text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-accent/70">{heading}</p>
      <ul className="flex flex-col gap-px">
        {items.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to} onClick={onNavigate}
              className={({ isActive }) => cn('relative flex min-h-10 items-center gap-3 rounded-md px-3 text-[0.95rem] font-medium transition-colors duration-150', isActive ? 'text-porcelain' : 'text-accent/80 hover:bg-porcelain/10 hover:text-porcelain')}
            >
              {({ isActive }) => (
                <>
                  {isActive ? <motion.span layoutId={`nav-active-${group}`} className="absolute inset-0 rounded-md bg-porcelain/12 ring-1 ring-inset ring-porcelain/15" transition={{ type: 'spring', stiffness: 520, damping: 40 }} /> : null}
                  {isActive ? <motion.span layoutId={`nav-bar-${group}`} className="absolute inset-y-2 left-0 w-0.5 rounded-sm bg-accent" transition={{ type: 'spring', stiffness: 520, damping: 40 }} /> : null}
                  <Icon name={item.icon} size={18} className="relative" />
                  <span className="relative">{item.label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  )
}

function SidebarContent({ onNavigate, group }: { onNavigate?: () => void; group: string }) {
  const { session, isOwner } = useAuth()
  return (
    <div className="flex h-full flex-col gap-7">
      <div>
        <Link to="/app/dashboard" onClick={onNavigate} aria-label="NafaFlow dashboard" className="block px-1.5"><Logo variant="horizontal" dark className="h-8" /></Link>
        <div className="mt-5 flex items-center gap-2.5 border-y border-porcelain/15 px-1.5 py-3">
          <BusinessLogo name={session?.business.name ?? ''} version={session?.business.logoVersion} className="size-8 text-base" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-porcelain" title={session?.business.name}>{session?.business.name}</p>
            <p className="text-xs capitalize text-accent/70">{session?.user.role} workspace</p>
          </div>
        </div>
      </div>
      <nav aria-label="Main" className="flex flex-col gap-6">
        <NavList items={dailyNav} onNavigate={onNavigate} heading="Daily" group={group} />
        <NavList items={setupNav.filter((i) => !i.ownerOnly || isOwner)} onNavigate={onNavigate} heading="Setup" group={group} />
      </nav>
      <p className="mt-auto px-1.5 text-xs leading-snug text-accent/60">Times shown in Pakistan Standard Time (PKT).</p>
    </div>
  )
}

function UserMenu() {
  const { session, logout } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const { canInstall, install } = usePwa()
  const [changingPassword, setChangingPassword] = useState(false)
  if (!session) return null
  const initial = session.user.name.trim().charAt(0).toUpperCase()
  const signOut = async () => {
    try { await logout() } catch { /* session is cleared locally regardless */ }
    toast.info('You have been signed out.')
    navigate('/login', { replace: true })
  }
  const item = 'flex min-h-10 cursor-pointer items-center gap-2 rounded-sm px-3 text-sm outline-none transition-colors data-[highlighted]:bg-accent'
  return (
    <>
    <DM.Root>
      <DM.Trigger asChild>
        <button type="button" aria-label="Account menu" className="group flex min-h-10 items-center gap-2 rounded-md border border-line-strong bg-surface py-1 pl-1 pr-2.5 transition-colors hover:border-ink hover:bg-blush">
          <span className="flex size-7 items-center justify-center rounded-sm bg-action text-sm font-semibold text-surface">{initial}</span>
          <span className="hidden max-w-32 truncate text-sm font-medium sm:inline">{session.user.name}</span>
          <Icon name="chevronDown" size={14} className="text-muted transition-transform duration-200 group-data-[state=open]:rotate-180" />
        </button>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={6} className="nf-pop z-50 min-w-56 rounded-md border border-line-strong bg-surface p-1 shadow-md">
          <div className="px-3 py-2">
            <p className="truncate font-semibold">{session.user.name}</p>
            <p className="truncate text-sm text-muted">{session.user.email}</p>
            <p className="mt-1 inline-block rounded-sm bg-accent px-1.5 py-px text-[0.68rem] font-semibold uppercase tracking-wider text-ink">{session.user.role}</p>
          </div>
          <DM.Separator className="my-1 h-px bg-line" />
          <DM.Item onSelect={() => setChangingPassword(true)} className={item}><Icon name="shield" size={16} />Change password</DM.Item>
          {canInstall ? <DM.Item onSelect={() => void install()} className={item}><Icon name="download" size={16} />Install app</DM.Item> : null}
          <DM.Item onSelect={() => void signOut()} className={cn(item, 'font-medium')}><Icon name="logout" size={16} />Sign out</DM.Item>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
    <ChangePasswordDialog open={changingPassword} onOpenChange={setChangingPassword} />
    </>
  )
}

function StatusBanners() {
  const online = useOnline()
  const { needRefresh, update } = usePwa()
  return (
    <>
      {!online ? (
        <div role="status" className="flex items-center justify-center gap-2 bg-warning-soft px-4 py-1.5 text-sm font-semibold text-warning">
          <Icon name="wifiOff" size={16} />You are offline. Changes are disabled until you reconnect.
        </div>
      ) : null}
      {needRefresh ? (
        <div role="status" className="flex flex-wrap items-center justify-center gap-3 bg-accent px-4 py-1.5 text-sm font-medium">
          A new version of NafaFlow is ready.
          <Button size="sm" onClick={update}>Refresh</Button>
        </div>
      ) : null}
    </>
  )
}

// Thin progress line while a lazy route chunk loads
function RouteProgress() {
  const navigation = useNavigation()
  if (navigation.state !== 'loading') return null
  return (
    <div role="progressbar" aria-label="Loading page" className="fixed inset-x-0 top-0 z-[60] h-0.5 overflow-hidden bg-accent">
      <div className="nf-progress-bar h-full w-1/3 bg-action" />
    </div>
  )
}

// "Live" while the connection is up. Otherwise say so: the client keeps retrying and refreshes the open lists every 20 seconds
function LiveBadge({ status }: { status: LiveStatus }) {
  if (status !== 'live') {
    return (
      <span role="status" title="Live updates are reconnecting. The page refreshes itself every 20 seconds meanwhile." className="hidden items-center gap-1.5 rounded-sm border border-line bg-surface px-2 py-1 text-xs font-semibold text-muted sm:inline-flex">
        <span aria-hidden="true" className="inline-flex size-1.5 bg-warning" />{status === 'offline' ? 'Reconnecting' : 'Connecting'}
      </span>
    )
  }
  return (
    <span role="status" title="Updates appear automatically" className="hidden items-center gap-1.5 rounded-sm border border-line bg-surface px-2 py-1 text-xs font-semibold text-success sm:inline-flex">
      <span aria-hidden="true" className="relative flex size-1.5"><span className="absolute inline-flex size-full animate-ping bg-success opacity-60" /><span className="relative inline-flex size-1.5 bg-success" /></span>Live
    </span>
  )
}

export default function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false)
  const live = useLiveUpdates(true)
  const location = useLocation()
  // Animate by section, not by every query-string change, so filters never re-trigger the entrance
  const sectionKey = location.pathname.split('/').slice(0, 4).join('/')
  return (
    <div className="min-h-dvh lg:pl-60">
      <RouteProgress />
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 overflow-y-auto bg-ink px-3 py-5 lg:block">
        <SidebarContent group="desktop" />
      </aside>
      <StatusBanners />
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-porcelain/90 px-4 py-2 pt-safe backdrop-blur sm:px-6">
        <div className="flex items-center gap-2">
          <IconButton className="lg:hidden" icon="menu" label="Open menu" onClick={() => setMenuOpen(true)} />
          <Link to="/app/dashboard" className="lg:hidden" aria-label="NafaFlow dashboard"><Logo variant="mark" className="h-7 w-auto" alt="" /></Link>
          <p className="hidden items-center gap-2 text-sm text-muted sm:flex"><Icon name="calendar" size={15} />{formatLongDay(new Date().toISOString())}</p>
        </div>
        <div className="flex items-center gap-2"><LiveBadge status={live} /><UserMenu /></div>
      </header>
      <RD.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <RD.Portal>
          <RD.Overlay className="nf-overlay fixed inset-0 z-50 bg-ink/50 lg:hidden" />
          <RD.Content aria-describedby={undefined} className="nf-drawer-left fixed inset-y-0 left-0 z-50 w-[min(18rem,86vw)] overflow-y-auto bg-ink px-3 py-5 pt-safe lg:hidden">
            <RD.Title className="sr-only">Menu</RD.Title>
            <RD.Close asChild><IconButton icon="x" label="Close menu" className="absolute right-2 top-2 text-porcelain hover:bg-porcelain/10" /></RD.Close>
            <SidebarContent group="mobile" onNavigate={() => setMenuOpen(false)} />
          </RD.Content>
        </RD.Portal>
      </RD.Root>
      <main id="main" className="container-app py-5 pb-24 lg:pb-8">
        <div key={sectionKey} className="nf-route"><Outlet /></div>
      </main>
      <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-surface/95 pb-safe backdrop-blur lg:hidden">
        {bottomNav.map((item) => (
          <NavLink key={item.to} to={item.to} className={({ isActive }) => cn('relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors', isActive ? 'text-ink' : 'text-muted')}>
            {({ isActive }) => (<>
              {isActive ? <motion.span layoutId="bottom-active" className="absolute inset-x-4 top-0 h-0.5 bg-action" transition={{ duration: 0.2 }} /> : null}
              <Icon name={item.icon} size={20} />{item.label}
            </>)}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
