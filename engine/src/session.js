// Cold-start session persistence (docs/session-protocol.md).
//
// Only tab URLs + active index are persisted: no form data, scroll position or
// history. Writes are throttled by the engine and atomic (mode 0600).
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

export const SESSION_VERSION = 1
const INTERNAL_BLANK_URLS = new Set(['about:blank', 'chrome://newtab/', 'chrome://new-tab-page/'])

/** Session file path for an engine profile. */
export function sessionPathOf(profileDir) {
  return join(resolve(String(profileDir || '')), 'session.json')
}

/** URLs worth restoring: http(s) and internal blank pages only. */
export function normalizeSessionUrl(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  if (INTERNAL_BLANK_URLS.has(raw)) return raw
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''
    return parsed.href
  } catch {
    return ''
  }
}

/** Build the persisted payload from the current tab list. */
export function sessionFromTabs(tabs, activeId) {
  const urls = []
  let activeIndex = 0
  for (const tab of tabs) {
    const url = normalizeSessionUrl(tab?.url)
    if (!url) continue
    if (tab.id === activeId) activeIndex = urls.length
    urls.push(url)
  }
  return { version: SESSION_VERSION, tabs: urls, activeIndex, updatedAt: Date.now() }
}

/** Validate a stored session; returns null when absent/corrupt/unsafe. */
export function normalizeSession(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  if (value.version !== SESSION_VERSION) return null
  if (!Array.isArray(value.tabs) || value.tabs.length === 0) return null
  const tabs = []
  for (const url of value.tabs) {
    const normalized = normalizeSessionUrl(url)
    if (normalized) tabs.push(normalized)
  }
  if (tabs.length === 0) return null
  let activeIndex = Number(value.activeIndex)
  if (!Number.isInteger(activeIndex) || activeIndex < 0 || activeIndex >= tabs.length) activeIndex = 0
  return {
    version: SESSION_VERSION,
    tabs,
    activeIndex,
    updatedAt: Number.isFinite(Number(value.updatedAt)) ? Number(value.updatedAt) : 0,
  }
}

/** Read/validate `<profile>/session.json` (null when missing or unusable). */
export async function readSession(profileDir) {
  if (!profileDir) return null
  try {
    const text = await readFile(sessionPathOf(profileDir), 'utf8')
    if (text.length > 512 * 1024) return null
    return normalizeSession(JSON.parse(text))
  } catch {
    return null
  }
}

/** Atomically write the session file with mode 0600; errors are swallowed. */
export async function writeSession(profileDir, session) {
  if (!profileDir) return false
  const normalized = normalizeSession(session)
  if (!normalized) return false
  try {
    const dir = resolve(String(profileDir))
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const target = sessionPathOf(dir)
    const temp = `${target}.${process.pid}.${Date.now()}.tmp`
    await writeFile(temp, `${JSON.stringify(normalized)}\n`, { mode: 0o600 })
    await rename(temp, target)
    return true
  } catch {
    return false
  }
}

/** Remove a pending temp file (defensive: crashes should not leave junk behind). */
export async function clearSessionTemp(profileDir, tempName) {
  if (!profileDir || !tempName || !/^session\.json\.\d+\.\d+\.tmp$/.test(tempName)) return
  await rm(join(resolve(String(profileDir)), tempName), { force: true }).catch(() => {})
}
