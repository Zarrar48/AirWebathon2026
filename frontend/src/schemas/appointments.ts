import { z } from 'zod'

export const appointmentSchema = z.object({
  customerId: z.string().min(1, 'Choose a customer'),
  serviceId: z.string().min(1, 'Choose a service'),
  staffId: z.string().min(1, 'Choose a team member'),
  date: z.string().min(1, 'Choose a date'),
  time: z.string().min(1, 'Choose a start time'),
  notes: z.string().trim().max(500, 'Keep notes under 500 characters'),
})
export type AppointmentForm = z.infer<typeof appointmentSchema>

export const cancelSchema = z.object({ reason: z.string().trim().min(2, 'Add a short reason').max(500, 'Keep the reason under 500 characters') })
export type CancelForm = z.infer<typeof cancelSchema>

export const WORK_START = '09:00'
export const WORK_END = '21:00'
