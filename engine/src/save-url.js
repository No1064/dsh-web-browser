// Save-image/link helpers (docs/save-protocol.md).
//
// Pure filename/content-type parsing; the engine owns the fetch/referer
// flow and the DownloadManager records the completed file.
import { basename } from 'node:path'

/** Hard cap for saveUrl downloads (512MB). */
export const SAVE_MAX_BYTES = 512 * 1024 * 1024

const CONTENT_TYPE_EXTENSIONS = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/svg+xml': '.svg',
  'image/bmp': '.bmp',
  'image/x-icon': '.ico',
  'application/pdf': '.pdf',
  'application/json': '.json',
  'application/zip': '.zip',
  'text/plain': '.txt',
  'text/html': '.html',
  'text/css': '.css',
  'text/csv': '.csv',
  'application/octet-stream': '',
}

/** Decode/clean a Content-Disposition filename (RFC 5987 filename* first). */
export function filenameFromContentDisposition(header) {
  const raw = String(header || '')
  if (!raw) return ''
  const extended = /filename\*\s*=\s*([^;]+)/i.exec(raw)
  if (extended) {
    let value = extended[1].trim().replace(/^["']|["']$/g, '')
    const match = /^([^']*)'[^']*'(.*)$/.exec(value)
    if (match) {
      try {
        value = decodeURIComponent(match[2])
      } catch {
        value = match[2]
      }
    } else {
      try {
        value = decodeURIComponent(value)
      } catch {
        /* keep raw */
      }
    }
    const cleaned = sanitizeFilename(value)
    if (cleaned) return cleaned
  }
  const quoted = /filename\s*=\s*"([^"]*)"/i.exec(raw)
  if (quoted) return sanitizeFilename(quoted[1])
  const bare = /filename\s*=\s*([^;]+)/i.exec(raw)
  if (bare) return sanitizeFilename(bare[1].trim())
  return ''
}

/** Strip directories/control characters and reserved characters from a name. */
export function sanitizeFilename(value) {
  let name = String(value ?? '').replace(/\\/g, '/')
  name = basename(name)
  name = name.replace(/[\u0000-\u001f\u007f]/g, '').trim()
  name = name.replace(/[<>:"|?*]/g, '_')
  name = name.replace(/^\.+$/, '')
  name = name.replace(/[. ]+$/g, '')
  if (!name || name === '.' || name === '..') return ''
  if (name.length > 180) {
    const dot = name.lastIndexOf('.')
    const extension = dot > 0 ? name.slice(dot) : ''
    name = name.slice(0, 180 - extension.length) + extension
  }
  return name || ''
}

/** Extension for a Content-Type ('' when unknown). */
export function extensionForContentType(contentType) {
  const type = String(contentType || '').split(';', 1)[0].trim().toLowerCase()
  return CONTENT_TYPE_EXTENSIONS[type] || ''
}

/** Filename from a URL's last path segment (decoded, sanitized). */
export function filenameFromUrl(url) {
  let parsed
  try {
    parsed = new URL(String(url))
  } catch {
    return ''
  }
  let last = ''
  try {
    last = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() || '')
  } catch {
    last = parsed.pathname.split('/').filter(Boolean).pop() || ''
  }
  return sanitizeFilename(last)
}

/** Pick the saved filename: Content-Disposition > URL basename > fallback. */
export function chooseSaveFilename({ contentDisposition = '', url = '', contentType = '', fallback = 'download' } = {}) {
  let name = filenameFromContentDisposition(contentDisposition) || filenameFromUrl(url)
  const extension = extensionForContentType(contentType)
  if (!name) name = fallback
  if (extension && !/\.[A-Za-z0-9]{1,8}$/.test(name)) name += extension
  return sanitizeFilename(name) || fallback
}

/** Cookie request header value from CDP Network.getCookies. */
export function cookieHeaderFor(cookies) {
  if (!Array.isArray(cookies)) return ''
  return cookies
    .filter((cookie) => cookie && typeof cookie.name === 'string' && cookie.name && typeof cookie.value === 'string')
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join('; ')
}
