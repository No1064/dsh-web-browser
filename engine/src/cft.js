// Chrome for Testing distribution kernel (docs/cft-protocol.md).
//
// Download/verify/extract/atomically install a CfT build into an engine-owned
// cache, with current/previous rollback, keepVersions cleanup and cancellation.
// Only the cache directory is touched: the system Chrome, profiles and running
// browsers are out of scope here.
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { accessSync, constants } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'

export const CFT_MANIFEST_SCHEMA = 1
export const CFT_PLATFORMS = ['darwin-arm64', 'darwin-x64', 'win64', 'linux64']
export const CFT_ALLOWED_HOST = 'storage.googleapis.com'
export const CFT_UPDATE_URL = 'https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json'
export const CFT_DEFAULT_KEEP_VERSIONS = 2
const CFT_UPDATE_ALLOWED_HOST = 'googlechromelabs.github.io'
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z._-]*$/
const SHA_RE = /^[0-9a-f]{64}$/i
const PROGRESS_INTERVAL_MS = 100

/** Platform cache key (manifest platform id) for the running host. */
export function platformKey(platform = process.platform, arch = process.arch) {
  if (platform === 'darwin') return arch === 'arm64' ? 'darwin-arm64' : 'darwin-x64'
  if (platform === 'win32') return 'win64'
  if (platform === 'linux') return 'linux64'
  return null
}

/** Validate a version string usable as a cache directory name. */
export function normalizeVersion(value) {
  const version = String(value ?? '')
  if (!VERSION_RE.test(version) || version.includes('..')) throw new Error(`invalid CfT version: ${version || '(empty)'}`)
  return version
}

function normalizeRelativePath(value, label = 'path') {
  const raw = String(value ?? '')
  if (!raw || isAbsolute(raw) || /^[A-Za-z]:/.test(raw)) throw new Error(`${label} must be a relative path`)
  const parts = raw.split(/[\\/]+/)
  if (parts.some((part) => !part || part === '.' || part === '..')) throw new Error(`${label} contains an unsafe segment: ${raw}`)
  return parts.join('/')
}

function normalizeUrl(value, { allowInsecure = false, allowedHosts = [CFT_ALLOWED_HOST], label = 'url' } = {}) {
  let parsed
  try {
    parsed = new URL(String(value || ''))
  } catch {
    throw new Error(`${label} is not a valid URL`)
  }
  if (!allowInsecure && parsed.protocol !== 'https:') throw new Error(`${label} must use https`)
  if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error(`${label} must use http(s)`)
  if (!allowedHosts.includes(parsed.hostname)) throw new Error(`${label} host is not allowed: ${parsed.hostname}`)
  return parsed.href
}

/** Parse + validate a CfT manifest (object or JSON text). */
export function normalizeManifest(value, options = {}) {
  let raw = value
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw)
    } catch {
      throw new Error('cft manifest is not valid JSON')
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('cft manifest must be an object')
  if (raw.schema !== CFT_MANIFEST_SCHEMA) throw new Error(`cft manifest schema must be ${CFT_MANIFEST_SCHEMA}`)
  if (typeof raw.channel !== 'string' || !raw.channel.trim()) throw new Error('cft manifest channel is required')
  const version = normalizeVersion(raw.version)
  if (!raw.platforms || typeof raw.platforms !== 'object' || Array.isArray(raw.platforms)) {
    throw new Error('cft manifest platforms must be an object')
  }
  const platforms = {}
  for (const [platform, entry] of Object.entries(raw.platforms)) {
    if (!CFT_PLATFORMS.includes(platform)) continue
    if (!entry || typeof entry !== 'object') throw new Error(`cft manifest platform ${platform} is invalid`)
    const url = normalizeUrl(entry.url, { ...options, label: `cft manifest ${platform}.url` })
    const sha256 = String(entry.sha256 || '').toLowerCase()
    if (!SHA_RE.test(sha256)) throw new Error(`cft manifest ${platform}.sha256 is invalid`)
    const size = Number(entry.size)
    if (!Number.isInteger(size) || size <= 0) throw new Error(`cft manifest ${platform}.size must be a positive integer`)
    const appPath = normalizeRelativePath(entry.appPath, `cft manifest ${platform}.appPath`)
    platforms[platform] = { url, sha256, size, appPath }
  }
  if (Object.keys(platforms).length === 0) throw new Error('cft manifest has no supported platform entries')
  return { schema: CFT_MANIFEST_SCHEMA, channel: raw.channel.trim(), version, platforms }
}

/** Read/validate a manifest file. */
export async function readManifest(manifestPath, options = {}) {
  if (!manifestPath) throw new Error('cft manifest path is not configured')
  let text
  try {
    text = await readFile(manifestPath, 'utf8')
  } catch (error) {
    throw new Error(`cannot read cft manifest: ${String(error?.message || error)}`)
  }
  return normalizeManifest(text, options)
}

/** The manifest entry for a platform id. */
export function manifestEntry(manifest, platform = platformKey()) {
  if (!platform) throw new Error(`unsupported platform: ${process.platform}/${process.arch}`)
  const entry = manifest?.platforms?.[platform]
  if (!entry) throw new Error(`cft manifest has no entry for ${platform}`)
  return { platform, version: manifest.version, ...entry }
}

/**
 * Build a mirror download URL for a manifest entry. The mirror keeps the
 * official archive filename and layout: <base>/<version>/<platform>/<file>.
 * Callers must validate the host; installVersion adds this host to the
 * allow-list only for the explicit mirror URL.
 */
export function mirrorEntry(entry, mirrorBase, platform = platformKey(), { allowInsecure = false } = {}) {
  const base = String(mirrorBase || '').trim().replace(/\/+$/, '')
  if (!base) return null
  const parsed = new URL(base)
  if (!allowInsecure && parsed.protocol !== 'https:') throw new Error('cft mirror must use https')
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('cft mirror must be http(s)')
  const file = new URL(entry.url).pathname.split('/').pop()
  if (!file || !/\.zip$/i.test(file)) throw new Error('cft mirror source url has no zip filename')
  const url = `${base}/${encodeURIComponent(entry.version)}/${platform}/${file}`
  return { ...entry, url }
}

function cacheCurrentPath(cacheDir) {
  return join(resolve(cacheDir), 'current.json')
}

function normalizeCurrent(value) {
  const current = typeof value?.current === 'string' && VERSION_RE.test(value.current) ? value.current : ''
  const previous = typeof value?.previous === 'string' && VERSION_RE.test(value.previous) ? value.previous : ''
  return { current, previous }
}

export async function readCurrent(cacheDir) {
  try {
    return normalizeCurrent(JSON.parse(await readFile(cacheCurrentPath(cacheDir), 'utf8')))
  } catch {
    return { current: '', previous: '' }
  }
}

export async function writeCurrent(cacheDir, value) {
  const dir = resolve(cacheDir)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const target = cacheCurrentPath(dir)
  const temp = `${target}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  await writeFile(temp, `${JSON.stringify(normalizeCurrent(value), null, 2)}\n`, { mode: 0o600 })
  await rename(temp, target)
}

async function directorySize(path) {
  let total = 0
  let entries
  try {
    entries = await readdir(path, { withFileTypes: true })
  } catch {
    return 0
  }
  for (const entry of entries) {
    const child = join(path, entry.name)
    if (entry.isDirectory()) total += await directorySize(child)
    else if (entry.isFile()) total += (await stat(child).catch(() => ({ size: 0 }))).size
  }
  return total
}

async function listVersions(cacheDir, entry) {
  const dir = resolve(cacheDir)
  let names = []
  try {
    names = (await readdir(dir, { withFileTypes: true })).filter((item) => item.isDirectory()).map((item) => item.name)
  } catch {
    return []
  }
  const versions = []
  for (const name of names) {
    if (!VERSION_RE.test(name) || name.startsWith('.')) continue
    const versionDir = join(dir, name)
    const appFile = entry?.appPath ? join(versionDir, entry.appPath) : ''
    let valid = false
    if (appFile) {
      valid = await stat(appFile).then((info) => info.isFile()).catch(() => false)
    }
    versions.push({ version: name, path: versionDir, size: await directorySize(versionDir), valid })
  }
  versions.sort((left, right) => left.version.localeCompare(right.version, undefined, { numeric: true }))
  return versions
}

/** Cache status for the panel (current/previous/versions/disk usage/platform entry). */
export async function cftStatus({ cacheDir, manifest = null, manifestPath = '', manifestError = '', platform = platformKey() } = {}) {
  const dir = resolve(cacheDir)
  const entry = manifest && platform ? manifestEntry(manifest, platform) : null
  const current = await readCurrent(dir)
  const versions = await listVersions(dir, entry)
  const byVersion = new Map(versions.map((item) => [item.version, item]))
  const currentInfo = current.current ? byVersion.get(current.current) || null : null
  const previousInfo = current.previous ? byVersion.get(current.previous) || null : null
  const totalSize = versions.reduce((sum, item) => sum + item.size, 0)
  return {
    cacheDir: dir,
    manifestPath: manifestPath ? resolve(manifestPath) : '',
    manifest: manifest
      ? { schema: manifest.schema, channel: manifest.channel, version: manifest.version }
      : null,
    manifestError: manifestError || (manifest ? '' : 'cft manifest is not configured'),
    platform,
    platformEntry: entry
      ? { platform, version: entry.version, url: entry.url, sha256: entry.sha256, size: entry.size, appPath: entry.appPath }
      : null,
    current: current.current
      ? { version: current.current, path: currentInfo?.path || join(dir, current.current), installed: Boolean(currentInfo), size: currentInfo?.size || 0 }
      : null,
    previous: current.previous
      ? { version: current.previous, path: previousInfo?.path || join(dir, current.previous), installed: Boolean(previousInfo), size: previousInfo?.size || 0 }
      : null,
    versions: versions.map((item) => ({
      version: item.version,
      path: item.path,
      size: item.size,
      valid: item.valid,
      current: item.version === current.current,
      previous: item.version === current.previous,
    })),
    totalSize,
    keepVersions: Number(CFT_DEFAULT_KEEP_VERSIONS),
  }
}

function runCommand(command, args, { signal } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + String(chunk)).slice(-2000)
    })
    const onAbort = () => child.kill('SIGKILL')
    if (signal) {
      if (signal.aborted) {
        onAbort()
      } else {
        signal.addEventListener('abort', onAbort, { once: true })
      }
    }
    child.once('error', (error) => {
      signal?.removeEventListener('abort', onAbort)
      reject(error)
    })
    child.once('exit', (code, exitSignal) => {
      signal?.removeEventListener('abort', onAbort)
      if (signal?.aborted) return reject(new Error('cft operation canceled'))
      if (code === 0) return resolvePromise()
      return reject(new Error(`${command} failed (code=${String(code)}, signal=${String(exitSignal)}): ${stderr.trim()}`))
    })
  })
}

/** Extract a CfT zip archive into `destDir` (tar, unzip fallback). */
export async function extractArchive(archivePath, destDir, { signal } = {}) {
  await mkdir(destDir, { recursive: true, mode: 0o700 })
  try {
    await runCommand('tar', ['-xf', archivePath, '-C', destDir], { signal })
    return
  } catch (tarError) {
    try {
      await runCommand('unzip', ['-q', '-o', archivePath, '-d', destDir], { signal })
      return
    } catch (unzipError) {
      throw new Error(`cannot extract CfT archive: ${String(tarError?.message || tarError)}; ${String(unzipError?.message || unzipError)}`)
    }
  }
}

function abortError() {
  const error = new Error('cft install canceled')
  error.name = 'AbortError'
  return error
}

async function downloadAndVerify(entry, options) {
  const { zipPath, fetchImpl, allowInsecure, allowedHosts, signal, onProgress } = options
  let response
  try {
    response = await fetchImpl(entry.url, { signal, redirect: 'follow' })
  } catch (error) {
    if (signal?.aborted) throw abortError()
    throw new Error(`cft download failed: ${String(error?.message || error)}`)
  }
  if (!response.ok) {
    if (signal?.aborted) throw abortError()
    throw new Error(`cft download failed: HTTP ${response.status}`)
  }
  // Redirects are followed by fetch; the final host must still be the CDN.
  let finalUrl = entry.url
  try {
    finalUrl = response.url || entry.url
  } catch {
    /* ignore */
  }
  const final = new URL(finalUrl)
  if (!allowedHosts.includes(final.hostname)) {
    throw new Error(`cft download redirected to a disallowed host: ${final.hostname}`)
  }
  if (!allowInsecure && final.protocol !== 'https:') throw new Error('cft download must use https')
  const headerLength = Number(response.headers?.get?.('content-length')) || 0
  const total = Number(entry.size) || headerLength || 0
  const file = await open(zipPath, 'w', 0o600)
  const hash = createHash('sha256')
  let loaded = 0
  let lastEmit = 0
  try {
    const reader = response.body.getReader()
    for (;;) {
      if (signal?.aborted) throw abortError()
      const { done, value } = await reader.read()
      if (done) break
      const buffer = Buffer.from(value)
      await file.write(buffer)
      hash.update(buffer)
      loaded += buffer.length
      const now = Date.now()
      if (onProgress && (now - lastEmit >= PROGRESS_INTERVAL_MS || loaded === total)) {
        lastEmit = now
        onProgress({ state: 'downloading', loaded, total, version: entry.version })
      }
    }
  } finally {
    await file.close().catch(() => {})
  }
  if (onProgress) onProgress({ state: 'downloading', loaded, total, version: entry.version })
  if (loaded !== Number(entry.size)) {
    throw new Error(`cft download size mismatch: expected ${entry.size}, got ${loaded}`)
  }
  if (onProgress) onProgress({ state: 'verifying', loaded, total, version: entry.version })
  const digest = hash.digest('hex')
  if (digest !== entry.sha256.toLowerCase()) {
    throw new Error(`cft download sha256 mismatch: expected ${entry.sha256}, got ${digest}`)
  }
}

/**
 * Download + verify + extract + atomically install one CfT version.
 * Test injects fetchImpl/allowInsecure/allowedHosts; production defaults are strict.
 */
export async function installVersion({
  cacheDir,
  manifest,
  platform = platformKey(),
  fetchImpl = fetch,
  allowInsecure = false,
  allowedHosts = [CFT_ALLOWED_HOST],
  mirrorBase = '',
  keepVersions = CFT_DEFAULT_KEEP_VERSIONS,
  signal,
  onProgress,
} = {}) {
  if (!manifest) throw new Error('cft manifest is required for install')
  const entry = manifestEntry(manifest, platform)
  const dir = resolve(String(cacheDir || ''))
  if (!cacheDir) throw new Error('cft cache dir is required')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const target = join(dir, entry.version)

  // Already installed: do not re-download or overwrite a live version.
  const existing = await stat(join(target, entry.appPath)).then((info) => info.isFile()).catch(() => false)
  if (existing) {
    const previous = await readCurrent(dir)
    if (previous.current !== entry.version) {
      await writeCurrent(dir, { current: entry.version, previous: previous.current || previous.previous })
    }
    if (onProgress) onProgress({ state: 'installed', version: entry.version, path: target, alreadyInstalled: true })
    return { version: entry.version, path: target, appPath: join(target, entry.appPath), previous: previous.current || '', alreadyInstalled: true }
  }
  if (await stat(target).then(() => true).catch(() => false)) {
    // A broken/partial directory for this version: never reuse it.
    await rm(target, { recursive: true, force: true })
  }

  const tmpRoot = join(dir, `.tmp-${entry.version}-${process.pid}-${randomBytes(4).toString('hex')}`)
  const zipPath = join(tmpRoot, 'download.zip')
  const stageDir = join(tmpRoot, 'stage')
  try {
    await mkdir(tmpRoot, { recursive: true, mode: 0o700 })
    if (onProgress) onProgress({ state: 'downloading', loaded: 0, total: entry.size, version: entry.version })
    const mirror = mirrorEntry(entry, mirrorBase, platform, { allowInsecure })
    const attempts = mirror ? [mirror, entry] : [entry]
    const attemptHosts = new Set(allowedHosts)
    if (mirror) attemptHosts.add(new URL(mirror.url).hostname)
    let lastError = null
    let downloaded = false
    for (const attempt of attempts) {
      try {
        await downloadAndVerify(attempt, {
          zipPath,
          fetchImpl,
          allowInsecure,
          allowedHosts: [...attemptHosts],
          signal,
          onProgress,
        })
        downloaded = true
        break
      } catch (error) {
        if (signal?.aborted) throw error
        lastError = error
        if (onProgress) onProgress({ state: 'retrying', version: entry.version, error: String(error?.message || error) })
      }
    }
    if (!downloaded) throw lastError || new Error('cft download failed')
    if (signal?.aborted) throw abortError()
    if (onProgress) onProgress({ state: 'extracting', loaded: entry.size, total: entry.size, version: entry.version })
    await extractArchive(zipPath, stageDir, { signal })
    if (signal?.aborted) throw abortError()
    const extractedApp = join(stageDir, entry.appPath)
    const appOk = await stat(extractedApp).then((info) => info.isFile()).catch(() => false)
    if (!appOk) throw new Error(`cft archive is missing the expected app path: ${entry.appPath}`)
    // Atomic install: the version only appears under its final name once complete.
    await rename(stageDir, target)
    const previous = await readCurrent(dir)
    await writeCurrent(dir, { current: entry.version, previous: previous.current || previous.previous })
    await pruneVersions(dir, { manifest, platform, keepVersions, current: entry.version })
    const installedApp = join(target, entry.appPath)
    if (onProgress) onProgress({ state: 'installed', version: entry.version, path: target })
    return { version: entry.version, path: target, appPath: installedApp, previous: previous.current || '', alreadyInstalled: false }
  } finally {
    await rm(tmpRoot, { recursive: true, force: true }).catch(() => {})
  }
}

/** Keep the current/previous + newest `keepVersions` version dirs; never remove tmp. */
export async function pruneVersions(cacheDir, { entry = null, keepVersions = CFT_DEFAULT_KEEP_VERSIONS, current = '' } = {}) {
  const dir = resolve(cacheDir)
  const currentState = await readCurrent(dir)
  const keep = new Set([current || currentState.current, currentState.previous].filter(Boolean))
  let entries = []
  try {
    entries = (await readdir(dir, { withFileTypes: true })).filter((item) => item.isDirectory()).map((item) => item.name)
  } catch {
    return []
  }
  const versions = entries
    .filter((name) => VERSION_RE.test(name) && !name.startsWith('.'))
    .sort((left, right) => right.localeCompare(left, undefined, { numeric: true }))
  const limit = Math.max(1, Number(keepVersions) || CFT_DEFAULT_KEEP_VERSIONS)
  const kept = new Set(keep)
  const removed = []
  let keptCount = 0
  for (const version of versions) {
    if (kept.has(version)) {
      keptCount += 1
      continue
    }
    if (keptCount < limit) {
      kept.add(version)
      keptCount += 1
      continue
    }
    await rm(join(dir, version), { recursive: true, force: true }).catch(() => {})
    removed.push(version)
  }
  // Remove stale temp dirs left by a previous crash/process.
  for (const name of entries) {
    if (name.startsWith('.tmp-')) await rm(join(dir, name), { recursive: true, force: true }).catch(() => {})
  }
  return removed
}

/** Resolve the managed CfT binary for the current version (throws when absent). */
export async function resolveCftChromePath({
  cacheDir,
  manifestPath,
  platform = platformKey(),
  allowInsecure = false,
  allowedHosts = [CFT_ALLOWED_HOST],
} = {}) {
  if (!cacheDir) throw new Error('cft current is not installed')
  if (!manifestPath) throw new Error('cft manifest is not configured')
  const manifest = await readManifest(manifestPath, { allowInsecure, allowedHosts })
  const entry = manifestEntry(manifest, platform)
  const current = await readCurrent(cacheDir)
  if (!current.current) throw new Error('cft current is not installed')
  const path = join(resolve(cacheDir), current.current, entry.appPath)
  try {
    accessSync(path, constants.X_OK)
  } catch {
    throw new Error(`cft current is not installed: ${path} is missing or not executable`)
  }
  return { version: current.current, path, appPath: entry.appPath, manifest }
}

/** Switch current to an installed version (previous = the old current). */
export async function useVersion({ cacheDir, version, manifest = null, platform = platformKey() } = {}) {
  const dir = resolve(String(cacheDir || ''))
  const name = normalizeVersion(version)
  const entry = manifest ? manifestEntry(manifest, platform) : null
  const target = join(dir, name)
  const exists = entry
    ? await stat(join(target, entry.appPath)).then((info) => info.isFile()).catch(() => false)
    : await stat(target).then((info) => info.isDirectory()).catch(() => false)
  if (!exists) throw new Error(`cft version is not installed: ${name}`)
  const previous = await readCurrent(dir)
  if (previous.current === name) return { version: name, previous: previous.previous, changed: false }
  await writeCurrent(dir, { current: name, previous: previous.current || previous.previous })
  return { version: name, previous: previous.current || '', changed: true }
}

/** Remove an installed version (current is protected; previous is cleared). */
export async function removeVersion({ cacheDir, version, manifest = null, platform = platformKey() } = {}) {
  const dir = resolve(String(cacheDir || ''))
  const name = normalizeVersion(version)
  const state = await readCurrent(dir)
  if (state.current === name) throw new Error(`cannot remove the current CfT version: ${name}`)
  const target = join(dir, name)
  const exists = await stat(target).then(() => true).catch(() => false)
  if (!exists) throw new Error(`cft version is not installed: ${name}`)
  await rm(target, { recursive: true, force: true })
  if (state.previous === name) await writeCurrent(dir, { current: state.current, previous: '' })
  return { version: name, removed: true }
}

/** Read the official last-known-good JSON (no download/install side effects). */
export async function checkForUpdate({
  manifest = null,
  updateUrl = CFT_UPDATE_URL,
  fetchImpl = fetch,
  allowInsecure = false,
  allowedHosts = [CFT_UPDATE_ALLOWED_HOST],
  signal,
} = {}) {
  normalizeUrl(updateUrl, { allowInsecure, allowedHosts, label: 'cft update url' })
  let response
  try {
    response = await fetchImpl(updateUrl, { signal, redirect: 'follow' })
  } catch (error) {
    throw new Error(`cft update check failed: ${String(error?.message || error)}`)
  }
  if (!response.ok) throw new Error(`cft update check failed: HTTP ${response.status}`)
  let data
  try {
    data = await response.json()
  } catch {
    throw new Error('cft update check returned invalid JSON')
  }
  const latest = typeof data?.channels?.stable?.version === 'string' ? normalizeVersion(data.channels.stable.version) : ''
  if (!latest) throw new Error('cft update check has no stable version')
  const currentVersion = manifest?.version || ''
  return {
    channel: 'stable',
    currentVersion,
    latestVersion: latest,
    updateAvailable: Boolean(latest && latest !== currentVersion),
    checkedAt: Date.now(),
  }
}

/** One install at a time; cancel aborts the active install and cleans its temp files. */
export class CftManager {
  #running = null
  #controller = null
  #info = { current: '', previous: '', manifestVersion: '', installing: false }

  constructor({
    cacheDir,
    manifestPath = '',
    platform = platformKey(),
    fetchImpl = fetch,
    allowInsecure = false,
    allowedHosts = [CFT_ALLOWED_HOST],
    mirrorBase = '',
    updateUrl = CFT_UPDATE_URL,
    keepVersions = CFT_DEFAULT_KEEP_VERSIONS,
    emit = () => {},
    log = () => {},
  } = {}) {
    this.cacheDir = resolve(String(cacheDir || ''))
    this.manifestPath = manifestPath ? resolve(manifestPath) : ''
    this.platform = platform
    this.fetchImpl = fetchImpl
    this.allowInsecure = Boolean(allowInsecure)
    this.allowedHosts = Array.isArray(allowedHosts) && allowedHosts.length ? allowedHosts : [CFT_ALLOWED_HOST]
    this.mirrorBase = String(mirrorBase || '').trim()
    this.updateUrl = updateUrl
    this.keepVersions = Number(keepVersions) || CFT_DEFAULT_KEEP_VERSIONS
    this.emit = emit
    this.log = log
  }

  async #manifest() {
    return readManifest(this.manifestPath, { allowInsecure: this.allowInsecure, allowedHosts: this.allowedHosts })
  }

  async status() {
    let manifest = null
    let manifestError = ''
    try {
      manifest = this.manifestPath ? await this.#manifest() : null
      if (!manifest) manifestError = 'cft manifest is not configured'
    } catch (error) {
      manifestError = String(error?.message || error)
    }
    const status = await cftStatus({
      cacheDir: this.cacheDir,
      manifest,
      manifestPath: this.manifestPath,
      manifestError,
      platform: this.platform,
    })
    this.#info = {
      current: status.current?.version || '',
      previous: status.previous?.version || '',
      manifestVersion: status.manifest?.version || '',
      installing: Boolean(this.#running),
    }
    return status
  }

  async install() {
    if (this.#running) throw new Error('cft install already in progress')
    const controller = new AbortController()
    this.#controller = controller
    const progress = (payload) => this.emit({ type: 'cft', version: payload.version, ...payload })
    this.#running = (async () => {
      try {
        const manifest = await this.#manifest()
        this.emit({ type: 'cft', state: 'downloading', version: manifest.version, loaded: 0, total: manifestEntry(manifest, this.platform).size })
        const result = await installVersion({
          cacheDir: this.cacheDir,
          manifest,
          platform: this.platform,
          fetchImpl: this.fetchImpl,
          allowInsecure: this.allowInsecure,
          allowedHosts: this.allowedHosts,
          mirrorBase: this.mirrorBase,
          keepVersions: this.keepVersions,
          signal: controller.signal,
          onProgress: progress,
        })
        this.#info = { ...this.#info, current: result.version, previous: result.previous, manifestVersion: manifest.version }
        this.emit({ type: 'cft', state: 'installed', version: result.version, path: result.path, alreadyInstalled: result.alreadyInstalled })
        return result
      } catch (error) {
        const canceled = controller.signal.aborted || error?.name === 'AbortError'
        const message = canceled ? 'canceled' : String(error?.message || error)
        this.log('warn', `cft install failed: ${message}`)
        this.emit({ type: 'cft', state: 'error', error: message, canceled, version: this.#info.manifestVersion || '' })
        throw new Error(message)
      } finally {
        if (this.#controller === controller) this.#controller = null
        this.#running = null
        this.#info = { ...this.#info, installing: false }
      }
    })()
    this.#info = { ...this.#info, installing: true }
    try {
      return await this.#running
    } finally {
      this.#running = null
    }
  }

  cancel() {
    if (!this.#controller) return { canceled: false }
    this.#controller.abort()
    this.log('info', 'cft install canceled by request')
    return { canceled: true }
  }

  async use(version) {
    const manifest = this.manifestPath ? await this.#manifest().catch(() => null) : null
    const result = await useVersion({ cacheDir: this.cacheDir, version, manifest, platform: this.platform })
    this.#info = { ...this.#info, current: result.version, previous: result.previous }
    return result
  }

  async remove(version) {
    const result = await removeVersion({ cacheDir: this.cacheDir, version, manifest: null, platform: this.platform })
    const status = await this.status().catch(() => null)
    if (status) this.#info = { ...this.#info, current: status.current?.version || '', previous: status.previous?.version || '' }
    return result
  }

  async checkUpdate() {
    let manifest = null
    try {
      manifest = this.manifestPath ? await this.#manifest() : null
    } catch {
      manifest = null
    }
    return checkForUpdate({
      manifest,
      updateUrl: this.updateUrl,
      fetchImpl: this.fetchImpl,
      allowInsecure: this.allowInsecure,
      allowedHosts: this.allowInsecure ? this.allowedHosts : [CFT_UPDATE_ALLOWED_HOST],
    })
  }

  info() {
    return { ...this.#info, cacheDir: this.cacheDir, platform: this.platform }
  }
}
