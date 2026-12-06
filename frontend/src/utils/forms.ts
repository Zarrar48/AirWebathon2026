import type { FieldValues, Path, UseFormSetError } from 'react-hook-form'
import { ApiError } from '@/services/http'

/** Attach Problem Details field errors to inputs. Returns true when at least one was mapped. */
export function applyServerErrors<T extends FieldValues>(error: unknown, setError: UseFormSetError<T>, known: string[]): boolean {
  if (!(error instanceof ApiError)) return false
  let mapped = false
  for (const [key, messages] of Object.entries(error.fieldErrors)) {
    const field = key.charAt(0).toLowerCase() + key.slice(1)
    if (known.includes(field) && messages[0]) { setError(field as Path<T>, { type: 'server', message: messages[0] }); mapped = true }
  }
  return mapped
}
