/** Shared URL and favicon helpers for search engines and bookmarks. */

function parseUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const trimmed = raw.trim()
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : 'https://' + trimmed
  try {
    return new URL(withScheme)
  } catch {
    return null
  }
}

/** Returns an absolute URL, adding https:// when the scheme is missing. */
export function normalizeUrl(raw: unknown): string | null {
  return parseUrl(raw)?.href ?? null
}

/** Normalizes a URL for comparing a typed bookmark against a suggestion. */
export function comparableUrl(raw: unknown): string {
  const url = parseUrl(raw)
  if (!url) return ''
  url.hash = ''
  return url.href.replace(/\/$/, '')
}

/** Returns the hostname of an absolute URL, or an empty string when invalid. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

const FAVICON_BASE = 'https://www.google.com/s2/favicons?domain='

/** Builds the favicon URL used by search engines and bookmark tiles. */
export function faviconUrl(host: string): string {
  return FAVICON_BASE + encodeURIComponent(host) + '&sz=32'
}
