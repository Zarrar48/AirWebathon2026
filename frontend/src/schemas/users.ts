import { z } from 'zod'

const name = z.string().trim().min(2, 'Name needs at least 2 characters').max(100, 'Keep it under 100 characters')
const password = z.string().min(10, 'Use at least 10 characters').max(128, 'Keep it under 128 characters')
export const roleSchema = z.enum(['owner', 'manager', 'staff'])

export const userCreateSchema = z.object({
  name,
  email: z.string().trim().min(1, 'Enter an email address').max(254).refine((v) => z.email().safeParse(v).success, 'Enter a valid email address'),
  role: roleSchema,
  password,
})
export type UserCreateForm = z.infer<typeof userCreateSchema>

export const userEditSchema = z.object({ name, role: roleSchema, isActive: z.boolean() })
export type UserEditForm = z.infer<typeof userEditSchema>

export const resetPasswordSchema = z.object({ password })
export type ResetPasswordForm = z.infer<typeof resetPasswordSchema>

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password'),
  newPassword: password,
}).refine((v) => v.newPassword !== v.currentPassword, { message: 'Choose a password different from the current one', path: ['newPassword'] })
export type ChangePasswordForm = z.infer<typeof changePasswordSchema>
