import { env } from '@/config/env'
import type { ProblemDetails } from '@/types/api'

// Centralised fetch wrapper: base URL, cookies, CSRF, Problem Details mapping, abort support.
export class ApiError extends Error {
  readonly status: number
  readonly problem: ProblemDetails
  constructor(status: number, problem: ProblemDetails) {
    super(problem.detail || problem.title || `Request failed (${status})`)
    this.name = 'ApiError'
    this.status = status
    this.problem = problem
  }
  get fieldErrors(): Record<string, string[]> { return this.problem.errors ?? {} }
  get isNetwork() { return this.status === 0 }
}

type Query = object
interface Options { body?: unknown; query?: Query; signal?: AbortSignal; skipUnauthorizedHandler?: boolean }

// CSRF token lives in memory only; refreshed after any principal change.
let csrfToken: string | null = null
let csrfInflight: Promise<string> | null = null
export function resetCsrf() { csrfToken = null; csrfInflight = null }

async function fetchCsrf(signal?: AbortSignal): Promise<string> {
  if (csrfToken) return csrfToken
  csrfInflight ??= fetch(`${env.apiBase}/auth/csrf`, { credentials: 'include', headers: { Accept: 'application/json' }, signal })
    .then(async (res) => {
      if (!res.ok) throw new ApiError(res.status, { title: 'Could not start a secure session', status: res.status })
      const data = (await res.json()) as { csrfToken: string }
      csrfToken = data.csrfToken
      return data.csrfToken
    })
    .finally(() => { csrfInflight = null })
  return csrfInflight
}

let onUnauthorized: (() => void) | null = null
export function setUnauthorizedHandler(fn: (() => void) | null) { onUnauthorized = fn }

const SAFE = new Set(['GET', 'HEAD'])

function buildUrl(path: string, query?: Query): string {
  const url = `${env.apiBase}${path}`
  if (!query) return url
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(query as Record<string, unknown>)) if (v !== undefined && v !== null && v !== '') params.set(k, String(v))
  const qs = params.toString()
  return qs ? `${url}?${qs}` : url
}

async function parseProblem(res: Response): Promise<ProblemDetails> {
  try {
    const text = await res.text()
    if (!text) return { title: res.statusText, status: res.status }
    const parsed = JSON.parse(text) as ProblemDetails
    return { status: res.status, ...parsed }
  } catch {
    return { title: res.statusText || 'Unexpected response', status: res.status }
  }
}

export async function request<T>(method: string, path: string, opts: Options = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json, application/problem+json' }
  if (!SAFE.has(method)) headers['X-CSRF-TOKEN'] = await fetchCsrf(opts.signal)
  // FormData sets its own multipart boundary header
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData
  if (opts.body !== undefined && !isForm) headers['Content-Type'] = 'application/json'

  let res: Response
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method,
      credentials: 'include',
      headers,
      body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
      signal: opts.signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiError(0, { title: 'Network error', detail: 'We could not reach the server. Check your connection and try again.', status: 0 })
  }

  if (res.status === 204) return undefined as T
  if (!res.ok) {
    const problem = await parseProblem(res)
    // A failed antiforgery check means our token is stale: drop it so the next call fetches a fresh one
    if (res.status === 400 && !SAFE.has(method)) csrfToken = null
    if (res.status === 401 && !opts.skipUnauthorizedHandler) onUnauthorized?.()
    throw new ApiError(res.status, problem)
  }
  try {
    return (await res.json()) as T
  } catch {
    throw new ApiError(res.status, { title: 'Unexpected response from the server', status: res.status })
  }
}

export const http = {
  get: <T>(path: string, query?: Query, signal?: AbortSignal, extra?: Pick<Options, 'skipUnauthorizedHandler'>) =>
    request<T>('GET', path, { query, signal, ...extra }),
  post: <T>(path: string, body: unknown = {}, extra?: Pick<Options, 'skipUnauthorizedHandler'>) =>
    request<T>('POST', path, { body, ...extra }),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, { body }),
  delete: <T = void>(path: string) => request<T>('DELETE', path),
}
