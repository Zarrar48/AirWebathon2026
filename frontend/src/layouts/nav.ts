import type { IconName } from '@/components/ui/Icon'

export interface NavItem { to: string; label: string; icon: IconName; ownerOnly?: boolean }
export const dailyNav: NavItem[] = [
  { to: '/app/dashboard', label: 'Dashboard', icon: 'dashboard' },
  { to: '/app/calendar', label: 'Calendar', icon: 'calendar' },
  { to: '/app/appointments', label: 'Appointments', icon: 'list' },
  { to: '/app/waitlist', label: 'Waitlist', icon: 'clock' },
  { to: '/app/recovery', label: 'Recovery', icon: 'recovery' },
]
export const setupNav: NavItem[] = [
  { to: '/app/customers', label: 'Customers', icon: 'users' },
  { to: '/app/services', label: 'Services', icon: 'scissors' },
  { to: '/app/staff', label: 'Staff', icon: 'user' },
  { to: '/app/users', label: 'Users', icon: 'shield', ownerOnly: true },
  { to: '/app/settings', label: 'Settings', icon: 'sliders' },
]
// Primary tabs for the mobile bottom bar
export const bottomNav: NavItem[] = [dailyNav[0]!, dailyNav[1]!, dailyNav[4]!, dailyNav[3]!]
