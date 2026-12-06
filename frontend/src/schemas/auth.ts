import { z } from 'zod'

export const loginSchema = z.object({
  email: z.string().trim().min(1, 'Enter your email').email('Enter a valid email address').max(254),
  password: z.string().min(1, 'Enter your password'),
})
export type LoginForm = z.infer<typeof loginSchema>

export const registerSchema = z.object({
  businessName: z.string().trim().min(2, 'Business name needs at least 2 characters').max(100, 'Keep it under 100 characters'),
  name: z.string().trim().min(2, 'Your name needs at least 2 characters').max(100, 'Keep it under 100 characters'),
  email: z.string().trim().min(1, 'Enter your email').email('Enter a valid email address').max(254, 'Email is too long'),
  password: z.string().min(10, 'Use at least 10 characters').max(128, 'Use at most 128 characters'),
})
export type RegisterForm = z.infer<typeof registerSchema>
