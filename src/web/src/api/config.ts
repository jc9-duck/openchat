/** Public API address, built into the bundle. Null when it is not configured. */
export function readApiUrl(env: Record<string, unknown>): string | null {
  const value = env.VITE_API_URL
  if (typeof value !== 'string') return null
  const url = value.trim().replace(/\/+$/, '')
  return url.startsWith('https://') ? url : null
}
