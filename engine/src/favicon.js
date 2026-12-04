// Page favicon extraction for the tab state (docs/…: tab favicon).
//
// Reads the document's icon links (rel~=icon, shortcut icon, apple-touch-icon,
// mask-icon), prefers real icons over Apple/mask variants, absolute-izes the
// href and only accepts http(s) or data:image URLs. The result is cached per
// tab until the next navigation.
const MAX_FAVICON_URL = 100_000

function faviconAtDocument() {
  const links = Array.from(document.querySelectorAll('link[rel]'))
  const candidates = []
  for (const link of links) {
    const tokens = String(link.rel || '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
    let score = -1
    if (tokens.includes('icon')) score = 3
    else if (tokens.includes('apple-touch-icon') || tokens.includes('apple-touch-icon-precomposed')) score = 2
    else if (tokens.includes('mask-icon')) score = 1
    if (score < 0) continue
    const href = link.getAttribute('href') || ''
    if (!href) continue
    candidates.push({ href, score })
  }
  candidates.sort((left, right) => right.score - left.score)
  const base = document.baseURI || location.href
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate.href, base)
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href
      if (url.protocol === 'data:' && /^data:image\//i.test(url.href)) return url.href
    } catch {
      /* skip broken hrefs */
    }
  }
  return ''
}

/** Runtime.evaluate expression returning the best icon href ('' when none). */
export function faviconExpression() {
  return ';(' + faviconAtDocument.toString() + ')()'
}

/** Validate/normalize a page-provided icon URL against the current page URL. */
export function normalizeFavicon(value, pageUrl = '') {
  if (typeof value !== 'string' || !value) return ''
  let parsed
  try {
    parsed = new URL(value, pageUrl || undefined)
  } catch {
    return ''
  }
  const href = parsed.href
  if (!href || href.length > MAX_FAVICON_URL) return ''
  if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return href
  if (parsed.protocol === 'data:' && /^data:image\//i.test(href)) return href
  return ''
}
