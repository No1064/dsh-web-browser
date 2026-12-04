// System Chrome extension discovery and profile extension storage
// (docs/extension-manager.md).
//
// Read-only on the user's Chrome profile: only `Extensions/<id>/<version>/
// manifest.json` and `Preferences` are read. Copying happens into the engine
// profile's own extensions directory.
import { createHash } from 'node:crypto'
import { cp, mkdir, readdir, readFile, realpath, rm, stat, chmod } from 'node:fs/promises'
import { extname } from 'node:path'
import { homedir, platform } from 'node:os'
import { basename, join, resolve, sep } from 'node:path'

export const EXTENSION_ID_RE = /^[a-p]{32}$/
export const MAX_SYSTEM_EXTENSIONS = 500
const PROFILE_DIR_RE = /^(Default|Profile \d+)$/

/** Chrome "User Data" roots for this platform (existing candidates only). */
export function defaultChromeUserDataRoots({ platformName = platform(), home = homedir(), env = process.env } = {}) {
  if (platformName === 'darwin') return [join(home, 'Library/Application Support/Google/Chrome')]
  if (platformName === 'win32') {
    const local = env.LOCALAPPDATA || (home ? join(home, 'AppData/Local') : '')
    return local ? [join(local, 'Google/Chrome/User Data')] : []
  }
  return [join(home, '.config/google-chrome')]
}

function versionCompare(left, right) {
  return String(left).localeCompare(String(right), undefined, { numeric: true })
}


async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return null
  }
}

const MESSAGE_CACHE = new Map()

/** Normalize a locale for _locales directory names (`zh-cn` -> `zh_CN`). */
export function normalizeLocale(value) {
  const raw = String(value || '').trim().replace(/-/g, '_')
  if (!raw) return ''
  const [language, ...rest] = raw.split('_')
  const normalizedLanguage = language.toLowerCase()
  const region = rest.join('_')
  if (!region) return normalizedLanguage
  return `${normalizedLanguage}_${region.toUpperCase()}`
}

/**
 * Locale fallback order: exact -> language -> en -> en_US -> default_locale ->
 * any available locale.
 */
export function localeCandidates(locale, defaultLocale = '', availableLocales = []) {
  const requested = normalizeLocale(locale)
  const candidates = []
  const push = (value) => {
    const normalized = normalizeLocale(value)
    if (normalized && !candidates.includes(normalized)) candidates.push(normalized)
  }
  push(requested)
  if (requested.includes('_')) push(requested.split('_')[0])
  push('en')
  push('en_US')
  push(defaultLocale)
  for (const available of [...availableLocales].sort()) push(available)
  return candidates
}

async function listAvailableLocales(extensionRoot) {
  try {
    return (await readdir(join(extensionRoot, '_locales'), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  } catch {
    return []
  }
}

async function readLocaleMessages(extensionRoot, locale) {
  if (!locale) return null
  const file = join(extensionRoot, '_locales', locale, 'messages.json')
  if (MESSAGE_CACHE.has(file)) return MESSAGE_CACHE.get(file)
  const messages = await readJson(file)
  const value = messages && typeof messages === 'object' && !Array.isArray(messages) ? messages : null
  MESSAGE_CACHE.set(file, value)
  return value
}

function fillPlaceholders(message, entry) {
  const placeholders = entry?.placeholders && typeof entry.placeholders === 'object' ? entry.placeholders : null
  if (!placeholders) return message
  return String(message).replace(/\$([\w]+)\$/g, (match, name) => {
    const placeholder = placeholders[name]
    const content = placeholder && typeof placeholder.content === 'string' ? placeholder.content : ''
    return content || match
  })
}

/**
 * Resolve `__MSG_key__` manifest strings from _locales with the fallback chain
 * zh_CN -> zh -> en -> manifest.default_locale. Multiple placeholders in one
 * string are supported; unresolved keys return '' (callers fall back to id).
 */
export async function resolveLocalizedString(extensionRoot, value, locale = '', defaultLocale = '') {
  const raw = typeof value === 'string' ? value : ''
  if (!raw || !/__MSG_/i.test(raw)) return raw
  const available = await listAvailableLocales(extensionRoot)
  const candidates = localeCandidates(locale, defaultLocale, available)
  let result = raw
  const matches = [...raw.matchAll(/__MSG_(\w+)__/gi)]
  for (const match of matches) {
    const key = match[1]
    let replacement = ''
    for (const candidate of candidates) {
      const messages = await readLocaleMessages(extensionRoot, candidate)
      if (!messages) continue
      // Chrome message keys are case-insensitive for our purposes.
      const messageKey = Object.keys(messages).find((name) => name.toLowerCase() === key.toLowerCase())
      if (!messageKey) continue
      const entry = messages[messageKey]
      const message = entry && typeof entry === 'object' && typeof entry.message === 'string' ? entry.message : ''
      replacement = fillPlaceholders(message, entry)
      break
    }
    result = result.replace(match[0], replacement)
  }
  return result.trim()
}

async function localizedManifestInfo(extensionRoot, manifest, id, locale = '') {
  const fallbackName = id
  const rawName = manifest && typeof manifest.name === 'string' ? manifest.name : ''
  const rawDescription = manifest && typeof manifest.description === 'string' ? manifest.description : ''
  let name = await resolveLocalizedString(extensionRoot, rawName, locale, manifest?.default_locale)
  const description = await resolveLocalizedString(extensionRoot, rawDescription, locale, manifest?.default_locale)
  if (!name || /^__MSG_/i.test(name)) name = fallbackName
  return { name, description }
}

async function readProfilePreferences(profileDir) {
  const file = join(profileDir, 'Preferences')
  let preferences
  try {
    preferences = JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    // Missing or corrupt Preferences is normal; TCC/permission errors surface.
    if (error?.code === 'EACCES' || error?.code === 'EPERM') throw error
    return {}
  }
  const settings = preferences?.extensions?.settings
  return settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {}
}

function enabledFromPreferences(settings, id) {
  const entry = settings?.[id]
  if (!entry || typeof entry !== 'object') return true // missing -> enabled
  return entry.state !== 0
}

async function listVersions(extensionDir) {
  try {
    const entries = await readdir(extensionDir, { withFileTypes: true })
    return entries
      .filter((entry) => entry.isDirectory() && /^[0-9A-Za-z._-]+$/.test(entry.name))
      .map((entry) => entry.name)
      .sort((left, right) => versionCompare(right, left))
  } catch {
    return []
  }
}

/** Classify a scan failure without exposing absolute/home paths to the panel. */
function scanErrorOf(error) {
  const code = String(error?.code || '')
  if (code === 'EACCES' || code === 'EPERM') {
    return { code: 'permission-denied', message: 'permission denied while reading Chrome application data' }
  }
  if (code === 'ENOENT') {
    return { code: 'not-found', message: 'Chrome application data was not found' }
  }
  return { code: 'unreadable', message: 'Chrome application data could not be read' }
}

/**
 * Scan Chrome profiles for unpacked extension sources.
 *
 * Returns `{items, errors}`: entries with `path` for load() (`publicExtensionItem`
 * strips it), plus non-fatal scan errors. Missing/permission-denied roots (macOS
 * TCC, chmod 000, ...) and unreadable profile directories are reported instead of
 * being silently skipped. Corrupt manifests are still skipped silently; duplicate
 * ids keep the highest version across profiles.
 */
export async function scanSystemExtensionsDetailed({
  roots = defaultChromeUserDataRoots(),
  maxItems = MAX_SYSTEM_EXTENSIONS,
  locale = '',
} = {}) {
  const byId = new Map()
  const errors = []
  const seenErrors = new Set()
  const recordError = (error) => {
    const entry = scanErrorOf(error)
    const key = entry.code
    if (seenErrors.has(key)) return
    seenErrors.add(key)
    if (errors.length < 20) errors.push(entry)
  }
  for (const root of roots) {
    if (!root) continue
    let profiles = []
    try {
      profiles = (await readdir(root, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory() && PROFILE_DIR_RE.test(entry.name))
        .map((entry) => entry.name)
        .sort()
    } catch (error) {
      recordError(error)
      continue
    }
    for (const profileName of profiles) {
      const profileDir = join(root, profileName)
      let settings = {}
      try {
        settings = await readProfilePreferences(profileDir)
      } catch (error) {
        // Preferences is optional; permission errors (TCC/chmod) must surface.
        if (error?.code === 'EACCES' || error?.code === 'EPERM') recordError(error)
      }
      const extensionsDir = join(profileDir, 'Extensions')
      let ids = []
      try {
        ids = (await readdir(extensionsDir, { withFileTypes: true }))
          .filter((entry) => entry.isDirectory() && EXTENSION_ID_RE.test(entry.name))
          .map((entry) => entry.name)
      } catch (error) {
        // Report every root/Extensions readdir failure (TCC/chmod/missing dirs).
        recordError(error)
        continue
      }
      for (const id of ids) {
        const versions = await listVersions(join(extensionsDir, id))
        for (const version of versions) {
          const dir = join(extensionsDir, id, version)
          const manifest = await readJson(join(dir, 'manifest.json'))
          if (!manifest || typeof manifest !== 'object') continue
          const versionValue = typeof manifest.version === 'string' && manifest.version.trim() ? manifest.version.trim() : version
          const info = await localizedManifestInfo(dir, manifest, id, locale)
          const item = {
            id,
            name: info.name,
            description: info.description,
            version: versionValue,
            profile: profileName,
            enabled: enabledFromPreferences(settings, id),
            path: dir,
          }
          const current = byId.get(id)
          if (!current || versionCompare(item.version, current.version) > 0) byId.set(id, item)
          break
        }
      }
    }
  }
  const items = [...byId.values()]
    .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
    .slice(0, Math.max(1, Number(maxItems) || MAX_SYSTEM_EXTENSIONS))
  return { items, errors }
}

/** Backwards-compatible item-only scan. */
export async function scanSystemExtensions(options = {}) {
  const { items } = await scanSystemExtensionsDetailed(options)
  return items
}

const ICON_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
}
const MAX_ICON_BYTES = 64 * 1024

/** Chrome's a-p encoding of the first 16 bytes of SHA-256. */
function extensionIdFromHash(bytes) {
  return createHash('sha256')
    .update(bytes)
    .digest('hex')
    .slice(0, 32)
    .split('')
    .map((char) => 'abcdefghijklmnop'[parseInt(char, 16)])
    .join('')
}

/**
 * Runtime ID Chrome assigns to a copied extension: derived from manifest.key
 * when present, otherwise from the real unpacked path (Chrome's rule).
 */
export async function resolveExtensionRuntimeId(extensionPath, fallbackId = '') {
  const root = resolve(String(extensionPath || ''))
  const manifest = await readJson(join(root, 'manifest.json'))
  if (manifest && typeof manifest.key === 'string' && manifest.key.trim()) {
    try {
      const der = Buffer.from(manifest.key.trim(), 'base64')
      if (der.length > 0) return extensionIdFromHash(der)
    } catch {
      /* fall through to path id */
    }
  }
  try {
    const real = await realpath(root)
    return extensionIdFromHash(Buffer.from(real, 'utf8'))
  } catch {
    return fallbackId
  }
}

/** Reject absolute/scheme/`..` paths from extension manifests. */
export function validateExtensionRelativePath(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return ''
  if (raw.startsWith('/') || raw.startsWith('\\')) return ''
  const segments = raw.split(/[\\/]+/)
  if (segments.some((segment) => segment === '..')) return ''
  return segments.filter((segment) => segment && segment !== '.').join('/')
}

async function iconDataUrl(extensionRoot, relativePath) {
  const safe = validateExtensionRelativePath(relativePath)
  if (!safe) return ''
  const root = resolve(String(extensionRoot))
  const file = resolve(join(root, safe))
  if (file !== root && !file.startsWith(`${root}${sep}`)) return ''
  let info
  try {
    info = await stat(file)
  } catch {
    return ''
  }
  if (!info.isFile() || info.size <= 0 || info.size > MAX_ICON_BYTES) return ''
  const bytes = await readFile(file)
  const mime = ICON_MIME[extname(file).toLowerCase()] || 'application/octet-stream'
  return `data:${mime};base64,${bytes.toString('base64')}`
}

function pickIconCandidate(action, manifest) {
  const candidates = []
  const push = (value, size) => {
    const path = validateExtensionRelativePath(value)
    if (path) candidates.push({ path, size: Number(size) || 0 })
  }
  const actionIcon = action?.default_icon
  if (typeof actionIcon === 'string') push(actionIcon, 48)
  else if (actionIcon && typeof actionIcon === 'object') {
    for (const [size, path] of Object.entries(actionIcon)) push(path, size)
  }
  if (typeof manifest?.icons === 'string') push(manifest.icons, 48)
  else if (manifest?.icons && typeof manifest.icons === 'object') {
    for (const [size, path] of Object.entries(manifest.icons)) push(path, size)
  }
  const inRange = candidates.filter((candidate) => candidate.size >= 32 && candidate.size <= 48)
  const pool = inRange.length > 0 ? inRange : candidates.filter((candidate) => !candidate.size)
  if (pool.length === 0) return ''
  pool.sort((left, right) => Math.abs(48 - left.size) - Math.abs(48 - right.size))
  return pool[0].path
}

/** Read action/popup/options/icon metadata from a manifest (localized). */
export async function extensionActionMetadata(extensionRoot, manifest, locale = '') {
  const defaultLocale = manifest?.default_locale
  const action = manifest?.action || manifest?.browser_action || manifest?.page_action || null
  const rawTitle = action?.default_title !== undefined ? action.default_title : manifest?.name
  const title = (await resolveLocalizedString(extensionRoot, rawTitle || '', locale, defaultLocale)) || ''
  const rawPopup = action?.default_popup
  const popup = validateExtensionRelativePath(await resolveLocalizedString(extensionRoot, rawPopup || '', locale, defaultLocale))
  const rawOptions = manifest?.options_ui?.page || manifest?.options_page
  const options = validateExtensionRelativePath(await resolveLocalizedString(extensionRoot, rawOptions || '', locale, defaultLocale))
  const iconPath = pickIconCandidate(action, manifest)
  const icon = iconPath ? await iconDataUrl(extensionRoot, iconPath) : ''
  return { title, popup, options, icon }
}

/** Panel-safe item (no full path). */
export function publicExtensionItem(entry) {
  const item = {
    id: String(entry?.id || ''),
    name: String(entry?.name || entry?.id || ''),
    description: String(entry?.description || ''),
    version: String(entry?.version || ''),
    profile: String(entry?.profile || ''),
    enabled: entry?.enabled !== false,
  }
  if (entry?.action) item.action = entry.action
  return item
}

/** List the engine profile's copied extension dirs (id-named). */
export async function scanProfileExtensions(profileDir, { locale = '' } = {}) {
  const dir = resolve(String(profileDir || ''))
  const targets = []
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory() || !EXTENSION_ID_RE.test(entry.name)) continue
      const path = join(dir, entry.name)
      const manifest = await readJson(join(path, 'manifest.json'))
      if (!manifest || typeof manifest !== 'object') continue
      const info = await localizedManifestInfo(path, manifest, entry.name, locale)
      const action = await extensionActionMetadata(path, manifest, locale)
      targets.push({
        id: entry.name,
        name: info.name,
        description: info.description,
        version: typeof manifest.version === 'string' ? manifest.version : '',
        action,
        path,
      })
    }
  } catch {
    return []
  }
  return targets.sort((left, right) => left.id.localeCompare(right.id))
}

function ensureInside(root, target, label) {
  const realRoot = resolve(root)
  const realTarget = resolve(target)
  if (realTarget === realRoot || !realTarget.startsWith(`${realRoot}${sep}`)) {
    throw new Error(`${label} is outside the profile extension directory`)
  }
}

/** Copy a scanned system extension into `<profile>/extensions/<id>` (0700). */
export async function copyExtensionIntoProfile({ sourcePath, id, profileDir, locale = '' }) {
  const source = resolve(String(sourcePath || ''))
  const extensionId = String(id || '')
  if (!EXTENSION_ID_RE.test(extensionId)) throw new Error(`invalid extension id: ${extensionId || '(empty)'}`)
  const manifest = await readJson(join(source, 'manifest.json'))
  if (!manifest || typeof manifest !== 'object') throw new Error(`extension ${extensionId} has no valid manifest.json`)
  const sourceInfo = await stat(source).catch(() => null)
  if (!sourceInfo?.isDirectory()) throw new Error(`extension source is not a directory: ${extensionId}`)
  const root = join(resolve(profileDir), 'extensions')
  const target = join(root, extensionId)
  ensureInside(root, target, 'extension target')
  await mkdir(root, { recursive: true, mode: 0o700 })
  await rm(target, { recursive: true, force: true })
  try {
    await cp(source, target, { recursive: true, errorOnExist: false, force: true })
    await chmod(target, 0o700).catch(() => {})
  } catch (error) {
    await rm(target, { recursive: true, force: true }).catch(() => {})
    throw new Error(`cannot copy extension ${extensionId}: ${String(error?.message || error)}`)
  }
  const targetManifest = await readJson(join(target, 'manifest.json'))
  if (!targetManifest || typeof targetManifest !== 'object') {
    await rm(target, { recursive: true, force: true }).catch(() => {})
    throw new Error(`copied extension ${extensionId} has no valid manifest.json`)
  }
  const info = await localizedManifestInfo(target, targetManifest, extensionId, locale)
  const action = await extensionActionMetadata(target, targetManifest, locale)
  return { id: extensionId, name: info.name, description: info.description, version: String(targetManifest.version || ''), action, path: target }
}

/** Validate an extension id list passed to load (1..50 unique ids). */
export function normalizeExtensionIds(value) {
  const list = Array.isArray(value) ? value : []
  if (list.length === 0) throw new Error('ids must be a non-empty array')
  if (list.length > 50) throw new Error('at most 50 extensions can be loaded at once')
  const ids = []
  for (const item of list) {
    const id = String(item || '')
    if (!EXTENSION_ID_RE.test(id)) throw new Error(`invalid extension id: ${id || '(empty)'}`)
    if (!ids.includes(id)) ids.push(id)
  }
  return ids
}

/** Remove all copied extensions from the engine profile. */
export async function clearProfileExtensions(profileDir) {
  const root = join(resolve(String(profileDir || '')), 'extensions')
  await rm(root, { recursive: true, force: true }).catch(() => {})
}
