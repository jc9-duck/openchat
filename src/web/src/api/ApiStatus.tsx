import { useEffect, useState } from 'react'

const MESSAGES = {
  checking: 'Checking API access…',
  verified: 'API access verified',
  failed: 'API access check failed',
}

/**
 * Calls the authenticated route once, to show that the API accepts this
 * session. The token goes only to the configured API, and no response detail or
 * error text is shown or logged.
 */
export function ApiStatus({
  apiUrl,
  getAccessToken,
}: {
  apiUrl: string
  getAccessToken: () => string | undefined
}) {
  const [status, setStatus] = useState<keyof typeof MESSAGES>('checking')

  useEffect(() => {
    let current = true
    const check = async () => {
      const token = getAccessToken()
      if (!token) return false
      const response = await fetch(`${apiUrl}/me`, {
        headers: { authorization: `Bearer ${token}` },
        cache: 'no-store',
        credentials: 'omit',
        signal: AbortSignal.timeout(10_000),
      })
      if (!response.ok) return false
      const body = (await response.json()) as { sub?: unknown }
      return typeof body.sub === 'string'
    }
    check()
      .catch(() => false)
      .then((ok) => {
        if (current) setStatus(ok ? 'verified' : 'failed')
      })
    return () => {
      current = false
    }
  }, [apiUrl, getAccessToken])

  return (
    <p className="model" role="status">
      {MESSAGES[status]}
    </p>
  )
}
