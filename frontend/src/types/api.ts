// Exact NafaFlow v1.0 contract DTOs (docs/DEVELOPMENT_CONTRACT.md). Nullable returns are explicit `| null`.
export type Role = 'owner' | 'manager' | 'staff'
export type AppointmentStatus = 'confirmed' | 'cancelled' | 'completed' | 'noShow'
export type WaitlistStatus = 'waiting' | 'booked' | 'withdrawn'
export type Priority = 'normal' | 'high'
export type CaseStatus = 'open' | 'offered' | 'recovered' | 'expired' | 'closed'
export type OfferStatus = 'pending' | 'accepted' | 'declined' | 'expired' | 'revoked'

// logoVersion is present only when the server supports business logos (null = none uploaded)
export interface Business { id: string; name: string; timeZone: string; currency: 'PKR'; logoVersion?: string | null; workStart: string; workEnd: string }
export type PaymentStatus = 'unpaid' | 'paid'
export interface SessionUser { id: string; name: string; email: string; role: Role }
export interface Session { user: SessionUser; business: Business }
// Admin user management (owner only). Passwords are never returned.
export interface AppUser { id: string; name: string; email: string; role: Role; isActive: boolean; createdAtUtc: string; isCurrent: boolean }
export interface UserCreateIn { name: string; email: string; role: Role; password: string }
export interface UserUpdateIn { name?: string; role?: Role; isActive?: boolean }
export interface ChangePasswordIn { currentPassword: string; newPassword: string }
export interface RegisterIn { businessName: string; name: string; email: string; password: string }
export interface LoginIn { email: string; password: string }

export interface ServiceIn { name: string; durationMinutes: number; price: number; isActive: boolean }
export interface Service extends ServiceIn { id: string }
export interface StaffIn { name: string; isActive: boolean }
export interface Staff extends StaffIn { id: string }
export interface CustomerIn { name: string; email?: string; phone?: string; isActive?: boolean }
export interface Customer { id: string; name: string; email: string | null; phone: string | null; isActive: boolean }

export interface AppointmentIn { customerId: string; staffId: string; serviceId: string; startAtUtc: string; notes?: string }
export interface Appointment {
  id: string; customerId: string; staffId: string; serviceId: string
  customerName: string; staffName: string; serviceName: string
  startAtUtc: string; endAtUtc: string; price: number
  status: AppointmentStatus; notes: string | null; cancelReason: string | null
  cancelledAtUtc: string | null; recoveryCaseId: string | null
  paymentStatus: PaymentStatus; paidAtUtc: string | null
}

export interface WaitlistIn {
  customerId: string; serviceId: string; preferredStaffId?: string
  availableFromUtc: string; availableToUtc: string; consentToContact: boolean; priority: Priority
}
export interface WaitlistEntry {
  id: string; customerId: string; serviceId: string; customerName: string; serviceName: string
  preferredStaffId: string | null; preferredStaffName: string | null
  availableFromUtc: string; availableToUtc: string; createdAtUtc: string
  consentToContact: boolean; priority: Priority; status: WaitlistStatus
}

export interface RecoveryCase {
  id: string; originalAppointmentId: string; replacementAppointmentId: string | null
  customerName: string; serviceName: string; staffName: string
  startAtUtc: string; endAtUtc: string; price: number; status: CaseStatus
  activeOfferId: string | null; activeOfferExpiresAtUtc: string | null; closeReason: string | null
}
export interface Candidate {
  waitlistEntryId: string; customerId: string; customerName: string
  score: number; reasons: string[]; createdAtUtc: string
}
export interface OfferSummary {
  id: string; waitlistEntryId: string; customerName: string; score: number
  status: OfferStatus; expiresAtUtc: string; respondedAtUtc: string | null
}
export interface OfferCreated { offer: OfferSummary; offerUrl: string; case: RecoveryCase }
export interface CancelResult { appointment: Appointment; recoveryCase: RecoveryCase }

export interface PublicOffer {
  businessName: string; serviceName: string; staffName: string
  startAtUtc: string; endAtUtc: string; expiresAtUtc: string
  price: number; currency: 'PKR'; status: OfferStatus
  /** Present once the backend supports business logos; the image is served at /public/offers/{token}/logo */
  hasLogo?: boolean
}
export interface PublicDecision {
  status: 'accepted' | 'declined'; appointmentId: string | null
  businessName: string; serviceName: string; startAtUtc: string
}

export interface Dashboard {
  fromUtc: string; toUtc: string; currency: 'PKR'
  confirmedBookingValue: number; completedBookingValue: number; atRiskValue: number
  recoveredBookingValue: number; realizedRecoveredValue: number; lostValue: number; cancelledValue: number
  recoveryRate: number
  confirmedCount: number; cancelledCount: number; openCaseCount: number; recoveredCaseCount: number; eligibleCaseCount: number
}
export interface Page<T> { items: T[]; totalCount: number; page: number; pageSize: number }

export interface ProblemDetails {
  type?: string; title?: string; status?: number; detail?: string; instance?: string
  traceId?: string; errors?: Record<string, string[]>
}

// ---- Customer portal (contract 1.1) ----
export interface PortalInviteCreated { inviteUrl: string; expiresAtUtc: string }
export interface PortalInvite { businessName: string; customerFirstName: string; requiresEmail: boolean; expiresAtUtc: string }
export interface PortalBusiness { id: string; name: string; customerFirstName: string }
export interface PortalSession { email: string; businesses: PortalBusiness[] }
export interface PortalAppointment {
  id: string; businessName: string; serviceName: string; staffFirstName: string
  startAtUtc: string; endAtUtc: string; price: number; currency: 'PKR'
  status: AppointmentStatus; canCancel: boolean; paymentStatus: PaymentStatus
}
export type PortalScope = 'upcoming' | 'past'
