import { useCallback, useEffect, useState } from 'react'
import { api, ApiError } from './api'

/** Tiny GET-and-cache hook for console pages. Returns data, loading, error, reload. */
export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(Boolean(path))
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(() => {
    if (!path) return
    setLoading(true)
    api
      .get<T>(path)
      .then((d) => {
        setData(d)
        setError(null)
      })
      .catch((e: ApiError) => setError(e.message))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(reload, [path, ...deps])

  return { data, loading, error, reload, setData }
}
