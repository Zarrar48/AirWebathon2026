import { useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import * as DM from '@radix-ui/react-dropdown-menu'
import { AnimatePresence, motion } from 'motion/react'
import { Logo } from '@/components/brand/Logo'
import { Icon } from '@/components/ui/Icon'
import { Button, IconButton } from '@/components/ui/Button'
import { Drawer } from '@/components/ui/Dialog'
import { useAuth } from '@/features/auth/AuthProvider'
import { useToast } from '@/components/feedback/Toast'
import { useMediaQuery } from '@/hooks'
import { useOnline, usePwa } from '@/hooks/pwa'
import { formatLongDay } from '@/utils/format'
import { cn } from '@/utils/cn'
import { bottomNav, dailyNav, setupNav, type NavItem } from './nav'

function NavList({ items, onNavigate, heading }: { items: NavItem[]; onNavigate?: () => void; heading?: string }) {
  return (
    <div>
      {heading ? <p className="eyebrow mb-2 px-3 !text-muted">{heading}</p> : null}
      <ul className="flex flex-col gap-0.5">
        {items.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to} onClick={onNavigate}
              className={({ isActive }) => cn('relative flex min-h-11 items-center gap-3 rounded-md px-3 text-[0.95rem] font-medium transition-colors', isActive ? 'bg-blush text-ink' : 'text-muted hover:bg-blush hover:text-ink')}
            >
              {({ isActive }) => (
                <>
                  {isActive ? <motion.span layoutId="nav-active" className="absolute inset-y-2 left-0 w-1 rounded-full bg-action" transition={{ duration: 0.24 }} /> : null}
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  )
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { session } = useAuth()
  return (
    <div className="flex h-full flex-col gap-6">
      <div className="px-3 pt-1">
        <Logo variant="horizontal" className="h-9" />
        <p className="mt-3 truncate text-sm font-semibold" title={session?.business.name}>{session?.business.name}</p>
      </div>
      <nav aria-label="Main" className="flex flex-col gap-6">
        <NavList items={dailyNav} onNavigate={onNavigate} heading="Daily" />
        <NavList items={setupNav} onNavigate={onNavigate} heading="Setup" />
      </nav>
    </div>
  )
}

function UserMenu() {
  const { session, logout } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const { canInstall, install } = usePwa()
  if (!session) return null
  const initial = session.user.name.trim().charAt(0).toUpperCase()
  const signOut = async () => {
    try { await logout() } catch { /* session is cleared locally regardless */ }
    toast.info('You have been signed out.')
    navigate('/login', { replace: true })
  }
  return (
    <DM.Root>
      <DM.Trigger asChild>
        <button type="button" aria-label="Account menu" className="flex min-h-11 items-center gap-2 rounded-full border border-line-strong bg-surface py-1 pl-1 pr-3 hover:bg-blush">
          <span className="flex size-8 items-center justify-center rounded-full bg-action text-sm font-semibold text-surface">{initial}</span>
          <span className="hidden max-w-32 truncate text-sm font-medium sm:inline">{session.user.name}</span>
          <Icon name="chevronDown" size={16} className="text-muted" />
        </button>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={8} className="z-50 min-w-56 rounded-md border border-line bg-surface p-1.5 shadow-md">
          <div className="px-3 py-2">
            <p className="truncate font-semibold">{session.user.name}</p>
            <p className="truncate text-sm text-muted">{session.user.email}</p>
            <p className="mt-1 text-xs font-semibold uppercase tracking-wider text-action">{session.user.role}</p>
          </div>
          <DM.Separator className="my-1 h-px bg-line" />
          {canInstall ? (
            <DM.Item onSelect={() => void install()} className="flex min-h-11 cursor-pointer items-center gap-2 rounded px-3 text-sm outline-none data-[highlighted]:bg-blush"><Icon name="download" size={18} />Install app</DM.Item>
          ) : null}
          <DM.Item onSelect={() => void signOut()} className="flex min-h-11 cursor-pointer items-center gap-2 rounded px-3 text-sm font-medium outline-none data-[highlighted]:bg-blush"><Icon name="logout" size={18} />Sign out</DM.Item>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  )
}

function StatusBanners() {
  const online = useOnline()
  const { needRefresh, update } = usePwa()
  return (
    <>
      {!online ? (
        <div role="status" className="flex items-center justify-center gap-2 bg-warning-soft px-4 py-2 text-sm font-semibold text-warning">
          <Icon name="wifiOff" size={16} />You are offline. Changes are disabled until you reconnect.
        </div>
      ) : null}
      {needRefresh ? (
        <div role="status" className="flex flex-wrap items-center justify-center gap-3 bg-accent px-4 py-2 text-sm font-medium">
          A new version of NafaFlow is ready.
          <Button size="sm" onClick={update}>Refresh</Button>
        </div>
      ) : null}
    </>
  )
}

export default function AppLayout() {
  const desktop = useMediaQuery('(min-width: 1024px)')
  const [menuOpen, setMenuOpen] = useState(false)
  const location = useLocation()
  return (
    <div className="min-h-dvh lg:pl-64">
      {desktop ? (
        <aside className="fixed inset-y-0 left-0 w-64 overflow-y-auto border-r border-line bg-surface px-3 py-5">
          <SidebarContent />
        </aside>
      ) : null}
      <StatusBanners />
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-porcelain/95 px-4 py-2 pt-safe backdrop-blur sm:px-6">
        <div className="flex items-center gap-2">
          {!desktop ? <IconButton icon="menu" label="Open menu" onClick={() => setMenuOpen(true)} /> : null}
          {!desktop ? <Logo variant="mark" className="h-7 w-auto" alt="NafaFlow" /> : null}
          <p className="hidden text-sm text-muted sm:block">{formatLongDay(new Date().toISOString())} <span className="text-xs">· PKT</span></p>
        </div>
        <UserMenu />
      </header>
      <Drawer open={menuOpen && !desktop} onOpenChange={setMenuOpen} title="Menu" side="left">
        <SidebarContent onNavigate={() => setMenuOpen(false)} />
      </Drawer>
      <main id="main" className="container-nf py-6 pb-28 lg:pb-10">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={location.pathname.split('/').slice(0, 3).join('/')} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, ease: [0.22, 0.61, 0.36, 1] }}>
            <Outlet />
          </motion.div>
        </AnimatePresence>
      </main>
      {!desktop ? (
        <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-surface pb-safe">
          {bottomNav.map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => cn('flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-semibold', isActive ? 'text-action' : 'text-muted')}>
              <Icon name={item.icon} size={22} />{item.label}
            </NavLink>
          ))}
        </nav>
      ) : null}
    </div>
  )
}
