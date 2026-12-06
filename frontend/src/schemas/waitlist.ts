import { z } from 'zod'
import { pktToIso } from '@/utils/format'

export const waitlistSchema = z.object({
  customerId: z.string().min(1, 'Choose a customer'),
  serviceId: z.string().min(1, 'Choose a service'),
  preferredStaffId: z.string(),
  fromDate: z.string().min(1, 'Choose a date'),
  fromTime: z.string().min(1, 'Choose a time'),
  toDate: z.string().min(1, 'Choose a date'),
  toTime: z.string().min(1, 'Choose a time'),
  priority: z.enum(['normal', 'high']),
  consentToContact: z.boolean(),
}).superRefine((v, ctx) => {
  if (v.fromDate && v.fromTime && v.toDate && v.toTime && pktToIso(v.toDate, v.toTime) <= pktToIso(v.fromDate, v.fromTime)) {
    ctx.addIssue({ code: 'custom', path: ['toTime'], message: 'The window must end after it starts' })
  }
})
export type WaitlistForm = z.infer<typeof waitlistSchema>
