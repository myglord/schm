/**
 * Thin client for the SCHM backend (server/). Handles the access/refresh token
 * pair, JSON parsing, and a single transparent retry on 401 via refresh.
 *
 * In dev, requests go to `/api/v1` and are proxied to the API by Vite
 * (see vite.config.ts). Override with VITE_API_BASE for other environments.
 */
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api/v1'

const ACCESS_KEY = 'schm-access'
const REFRESH_KEY = 'schm-refresh'

export const tokens = {
  get access() {
    return localStorage.getItem(ACCESS_KEY)
  },
  get refresh() {
    return localStorage.getItem(REFRESH_KEY)
  },
  set(access: string, refresh: string) {
    localStorage.setItem(ACCESS_KEY, access)
    localStorage.setItem(REFRESH_KEY, refresh)
  },
  clear() {
    localStorage.removeItem(ACCESS_KEY)
    localStorage.removeItem(REFRESH_KEY)
  },
}

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function raw<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json')
  if (tokens.access) headers.set('Authorization', `Bearer ${tokens.access}`)

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers })

  if (res.status === 401 && retry && tokens.refresh && path !== '/auth/refresh') {
    // try to refresh once, then replay the original request
    const ok = await tryRefresh()
    if (ok) return raw<T>(path, init, false)
  }

  const text = await res.text()
  const body = text ? JSON.parse(text) : null
  if (!res.ok) {
    const err = body?.error ?? {}
    throw new ApiError(res.status, err.code ?? 'error', err.message ?? res.statusText)
  }
  return body as T
}

async function tryRefresh(): Promise<boolean> {
  try {
    const data = await raw<{ accessToken: string; refreshToken: string }>(
      '/auth/refresh',
      { method: 'POST', body: JSON.stringify({ refreshToken: tokens.refresh }) },
      false,
    )
    tokens.set(data.accessToken, data.refreshToken)
    return true
  } catch {
    tokens.clear()
    return false
  }
}

export const api = {
  get: <T>(path: string) => raw<T>(path),
  post: <T>(path: string, body?: unknown) =>
    raw<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) =>
    raw<T>(path, { method: 'PATCH', body: body ? JSON.stringify(body) : undefined }),
}

/** Open the live telemetry WebSocket for the current session. */
export function openLiveSocket(): WebSocket | null {
  if (!tokens.access) return null
  const base = (import.meta.env.VITE_WS_BASE as string | undefined) ?? `ws://${location.host}`
  return new WebSocket(`${base}/realtime?token=${tokens.access}`)
}
