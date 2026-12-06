import { z } from 'zod'

/** Normalise 03xx / 923xx / +923xx to +923xxxxxxxxx; leave other E.164 input as typed */
export function normalizePhone(raw: string): string {
  const s = raw.replace(/[\s\-().]/g, '')
  if (!s) return ''
  if (/^03\d{9}$/.test(s)) return `+92${s.slice(1)}`
  if (/^923\d{9}$/.test(s)) return `+${s}`
  return s
}

export const customerSchema = z.object({
  name: z.string().trim().min(2, 'Name needs at least 2 characters').max(100, 'Keep it under 100 characters'),
  phone: z.string().trim().refine((v) => !v || /^\+[1-9]\d{7,14}$/.test(normalizePhone(v)), 'Enter a valid phone number, e.g. 0300 1234567'),
  email: z.string().trim().max(254).refine((v) => !v || z.email().safeParse(v).success, 'Enter a valid email address'),
  isActive: z.boolean(),
}).refine((v) => v.phone || v.email, { message: 'Add a phone number or an email', path: ['phone'] })
export type CustomerForm = z.infer<typeof customerSchema>

export const serviceSchema = z.object({
  name: z.string().trim().min(2, 'Name needs at least 2 characters').max(100, 'Keep it under 100 characters'),
  durationMinutes: z.number({ error: 'Enter minutes' }).int('Whole minutes only').min(15, 'At least 15 minutes').max(240, 'At most 240 minutes'),
  price: z.number({ error: 'Enter a price' }).min(0.01, 'Price must be above 0').max(1_000_000, 'Price is too high'),
  isActive: z.boolean(),
})
export type ServiceForm = z.infer<typeof serviceSchema>

export const staffSchema = z.object({
  name: z.string().trim().min(2, 'Name needs at least 2 characters').max(100, 'Keep it under 100 characters'),
  isActive: z.boolean(),
})
export type StaffForm = z.infer<typeof staffSchema>

export const businessSchema = z.object({ name: z.string().trim().min(2, 'Business name needs at least 2 characters').max(100, 'Keep it under 100 characters') })
export type BusinessForm = z.infer<typeof businessSchema>
