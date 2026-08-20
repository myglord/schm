import { useCallback, useEffect, useState } from 'react'
import { api, ApiError } from './api'

/**
 * Tiny GET-and-cache hook for console pages.
 *
 * Exposes the HTTP status alongside the message: a page that treats every
 * failure identically will happily tell someone to go run a script when the
 * real problem was an expired session.
 */
export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(Boolean(path))
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<number | null>(null)

  const reload = useCallback(() => {
    if (!path) return
    setLoading(true)
    api
      .get<T>(path)
      .then((d) => {
        setData(d)
        setError(null)
        setStatus(200)
      })
      .catch((e: ApiError) => {
        setError(e.message)
        setStatus(e.status ?? 0)
      })
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(reload, [path, ...deps])

  return { data, loading, error, status, reload, setData }
}
