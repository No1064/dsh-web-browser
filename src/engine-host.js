// Host half of the browser panel: keeps one chrome-engine daemon alive for the
// profile and exposes it to the renderer through DSH's same-origin proxy
// (`ctx.connection.fetch.register`), so the panel never holds a port or token.
//
// Security model (docs/host-proxy.md):
// - the engine listens on loopback with a Host-generated random token;
// - DSH authenticates the same-origin /api/dsh-web-browser proxy routes;
// - the token is only stored in Host memory + <profile>/engine-session.json(0600)
//   and is never logged or handed to the client.
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, existsSync, readFileSync } from 'node:fs'
import { access, appendFile, chmod, mkdir, readdir, realpath, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { discoverBrowserCatalog } from './browsers.js'

const ENGINE_FILE = fileURLToPath(new URL('../engine/src/index.js', import.meta.url))
const PACKAGE_DIR = dirname(dirname(fileURLToPath(import.meta.url)))
const BUNDLED_CFT_MANIFEST = join(PACKAGE_DIR, 'cft-manifest.json')
const PROFILE_DIR = join(homedir(), '.dsh', 'dsh-web-browser', 'profile')
const LOG = '[dsh-web-browser]'
const LOG_DIR = join(homedir(), '.dsh', 'dsh-web-browser')
const LOG_FILE = join(LOG_DIR, 'host-engine.log')
const PLUGIN_VERSION = (() => {
  try {
    return String(JSON.parse(readFileSync(join(PACKAGE_DIR, 'package.json'), 'utf8'))?.version || '?')
  } catch {
    return '?'
  }
})()
class EngineStartError extends Error {}

/**
 * Append one diagnostic line about the engine lifecycle. A failed start used to
 * leave no trace once DSH's stdout was gone, which made "the panel is stuck"
 * reports undebuggable. Never throws, never includes the engine token.
 */
async function logEngineEvent(line) {
  try {
    await mkdir(LOG_DIR, { recursive: true, mode: 0o700 })
    const info = await stat(LOG_FILE).catch(() => null)
    if (info && info.size > 512 * 1024) await rename(LOG_FILE, LOG_FILE + '.1').catch(() => {})
    await appendFile(LOG_FILE, new Date().toISOString() + ' ' + line + '\n', { mode: 0o600 })
  } catch {
    /* diagnostics must never break the engine */
  }
}

export const inject = ['connection']
export const API_PREFIX = '/api/dsh-web-browser'
export const ENGINE_SESSION_FILE = 'engine-session.json'
export const SESSION_VERSION = 1

function enginePathOf(config) {
  if (config.enginePath) return resolve(String(config.enginePath))
  return ENGINE_FILE
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms))
}

// --- engine session file ---------------------------------------------------

/** Session file path for a profile. */
export function sessionPathOf(profile) {
  return join(resolve(String(profile)), ENGINE_SESSION_FILE)
}

/** Validate a stored session record; returns a normalized copy or null. */
export function normalizeSession(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  if (value.version !== SESSION_VERSION) return null
  const port = Number(value.port)
  const token = typeof value.token === 'string' ? value.token : ''
  const pid = Number(value.pid)
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  if (!token || token.length > 512) return null
  if (!Number.isInteger(pid) || pid <= 0) return null
  return {
    version: SESSION_VERSION,
    port,
    token,
    pid,
    profile: typeof value.profile === 'string' ? value.profile : '',
    browserPath: typeof value.browserPath === 'string' ? value.browserPath : '',
    startedAt: Number.isFinite(Number(value.startedAt)) ? Number(value.startedAt) : 0,
  }
}

/** Read <profile>/engine-session.json (null when absent or invalid). */
export async function readEngineSession(profile) {
  try {
    const raw = await readFile(sessionPathOf(profile), 'utf8')
    return normalizeSession(JSON.parse(raw))
  } catch {
    return null
  }
}

/** Atomically write the session file with mode 0600. */
export async function writeEngineSession(profile, session) {
  const normalized = normalizeSession(session)
  if (!normalized) throw new Error('refusing to write an invalid engine session')
  const dir = resolve(String(profile))
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const target = sessionPathOf(dir)
  const temp = `${target}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`
  try {
    await writeFile(temp, `${JSON.stringify(normalized, null, 2)}\n`, { mode: 0o600 })
    await rename(temp, target)
  } catch (error) {
    await unlink(temp).catch(() => {})
    throw error
  }
  await chmod(target, 0o600).catch(() => {})
  return normalized
}

/** Remove the session file only if it still refers to the expected engine. */
export async function clearEngineSession(profile, expected) {
  try {
    if (expected) {
      const current = await readEngineSession(profile)
      if (current?.pid !== expected.pid || current?.token !== expected.token) return
    }
    await unlink(sessionPathOf(profile))
  } catch {
    /* already gone */
  }
}

// --- process health / reclaim ---------------------------------------------

/** True when an engine on `port` answers /health with our token. */
export async function isHealthy(port, token, timeoutMs = 1200) {
  if (!Number.isInteger(Number(port)) || !token) return false
  try {
    const response = await fetch(`http://127.0.0.1:${Number(port)}/health?token=${encodeURIComponent(token)}`, {
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) return false
    const data = await response.json()
    return data?.ok === true
  } catch {
    return false
  }
}

async function readBrowserPath(port, token) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/command`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-token': token },
      body: JSON.stringify({ type: 'info' }),
      signal: AbortSignal.timeout(1200),
    })
    const data = await response.json()
    if (response.ok && data.ok && typeof data.chromePath === 'string' && isAbsolute(data.chromePath)) {
      return resolve(data.chromePath)
    }
  } catch {
    /* Older engines may not report their executable. */
  }
  return ''
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** SIGTERM a stale engine pid, then SIGKILL if it does not exit. */
export async function reclaimProcess(pid, timeoutMs = 3000) {
  const target = Number(pid)
  if (!Number.isInteger(target) || target <= 0 || target === process.pid) return false
  if (!pidAlive(target)) return true
  try {
    process.kill(target, 'SIGTERM')
  } catch {
    return true
  }
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!pidAlive(target)) return true
    await sleep(100)
  }
  try {
    process.kill(target, 'SIGKILL')
  } catch {
    /* already gone */
  }
  await sleep(100)
  return !pidAlive(target)
}

function pidFileOf(profile) {
  return join(resolve(String(profile)), 'engine.pid')
}

/** Reclaim the legacy pid file left by engines older than the session file. */
async function reclaimLegacyPidFile(profile) {
  let pid = 0
  try {
    pid = Number(JSON.parse(await readFile(pidFileOf(profile), 'utf8'))?.pid)
  } catch {
    return false
  }
  if (!Number.isInteger(pid) || pid <= 0) return false
  if (!pidAlive(pid)) {
    await unlink(pidFileOf(profile)).catch(() => {})
    return false
  }
  console.warn(`${LOG} reclaiming unresponsive engine pid=${pid}`)
  await reclaimProcess(pid)
  await unlink(pidFileOf(profile)).catch(() => {})
  return true
}

function extensionPathsOf(config) {
  if (!Array.isArray(config.extensions)) return []
  const paths = []
  for (const entry of config.extensions) {
    if (typeof entry !== 'string' || !entry.trim()) continue
    paths.push(resolve(entry.trim()))
  }
  return paths
}

/**
 * Build the chrome-engine CLI argument list for a Host config.
 *
 * The engine binds a random loopback port by default (`--port 0`); the token is
 * passed via the DSH_ENGINE_TOKEN environment variable, never on argv.
 */
export function buildEngineArgs(config = {}) {
  const port = config.port === undefined || config.port === null || config.port === '' ? 0 : Number(config.port)
  const profile = resolve(String(config.profile || PROFILE_DIR))
  const args = [
    enginePathOf(config),
    '--profile',
    profile,
    '--port',
    String(port),
    '--width',
    String(config.width || 1280),
    '--height',
    String(config.height || 860),
    '--dpr',
    String(config.dpr || 1),
    '--quality',
    String(config.quality || 70),
    '--max-fps',
    String(config.maxFps || 45),
  ]
  // Chrome source (P0.2b): chromeBinary wins; legacy chromePath maps to --chrome.
  const chromeBinary = typeof config.chromeBinary === 'string' ? config.chromeBinary.trim() : ''
  if (chromeBinary) {
    args.push('--chrome-binary', chromeBinary)
  } else {
    const chromePath = config.chromePath ? resolve(String(config.chromePath)) : ''
    if (chromePath) args.push('--chrome', chromePath)
  }
  // Managed CfT: bundled manifest + per-profile cache unless configured.
  const cftManifest = config.cftManifest ? resolve(String(config.cftManifest)) : existsSync(BUNDLED_CFT_MANIFEST) ? BUNDLED_CFT_MANIFEST : ''
  if (cftManifest) args.push('--cft-manifest', cftManifest)
  if (config.cftCache) args.push('--cft-cache', resolve(String(config.cftCache)))
  if (config.cftMirror) args.push('--cft-mirror', String(config.cftMirror))
  if (config.cftKeepVersions) args.push('--cft-keep-versions', String(config.cftKeepVersions))
  if (config.downloadsDir) args.push('--downloads-dir', resolve(String(config.downloadsDir)))
  // "HeadlessChrome/158" is the loudest bot signal a fingerprint check can see:
  // bilibili's Geetest refuses the login outright. Present as the branded Chrome
  // this engine actually is (UA + matching Client Hints). 'default' opts out.
  const configuredUserAgent = typeof config.userAgent === 'string' ? config.userAgent.trim() : ''
  const userAgent = configuredUserAgent || 'chrome'
  if (userAgent && userAgent.toLowerCase() !== 'default') args.push('--user-agent', userAgent)
  for (const extension of extensionPathsOf(config)) args.push('--extension', extension)
  if (config.headless !== false) args.push('--headless')
  if (config.noSandbox !== false) args.push('--no-sandbox')
  if (config.debug) args.push('--debug')
  return args
}

/**
 * Start the engine, or reuse the healthy engine recorded in the profile session
 * file (so a DSH reload keeps the current tabs).
 */
/**
 * Choose which discovered browser the engine should launch. A dedicated
 * (plugin-owned) browser wins when present, but a system browser is a valid
 * answer on its own — a machine with only Edge/Chrome must still work.
 */
export function pickEngineBrowser(catalog, { preferDedicated = true } = {}) {
  const browsers = Array.isArray(catalog?.browsers) ? catalog.browsers : []
  if (browsers.length === 0) return null
  if (preferDedicated) {
    const dedicated = browsers.find((entry) => entry.dedicated)
    if (dedicated) return dedicated
  }
  return browsers.find((entry) => entry.id === catalog.recommended) || browsers[0]
}

/**
 * Each browser gets its own Chrome user-data-dir under the plugin profile.
 *
 * Two different Chrome builds (the bundled CfT 159 and a system Chrome 158, say)
 * writing one user-data-dir makes Chrome's settings-protection treat the other
 * build's writes as outside tampering: it resets pinned tabs/extensions and
 * opens chrome://settings to say so. Separate directories also remove the
 * profile-lock race when switching engines.
 */
export function engineProfileDir(profile, binary) {
  const target = String(binary || 'auto')
  const key = createHash('sha1').update(target).digest('hex').slice(0, 8)
  const label = basename(target)
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'browser'
  return join(profile, 'browsers', label + '-' + key)
}

/**
 * Move a pre-split shared user-data-dir into the first browser's own directory,
 * so the logins the panel already had survive the split. Runs once: the presence
 * of `browsers/` means the split already happened. Per-entry best effort, and
 * the engine still starts when a file refuses to move.
 */
async function migrateSharedProfile(profile, userDataDir) {
  try {
    if (await exists(join(profile, 'browsers'))) return false
    if (!(await exists(join(profile, 'Default')))) return false
    await mkdir(userDataDir, { recursive: true, mode: 0o700 })
    const keep = new Set([ENGINE_SESSION_FILE, 'engine.pid', 'browsers', 'downloads'])
    for (const entry of await readdir(profile, { withFileTypes: true })) {
      if (keep.has(entry.name)) continue
      await rename(join(profile, entry.name), join(userDataDir, entry.name)).catch(() => {})
    }
    void logEngineEvent('profile split ' + JSON.stringify({ from: profile, to: userDataDir }))
    return true
  } catch {
    return false
  }
}

/**
 * True when `path` is one the chooser offers: the dedicated build or any
 * installed system Chromium (Chrome/Edge/Chromium/Brave/Vivaldi).
 */
export function isOfferedBrowser(catalog, path) {
  if (!catalog || !path) return false
  const wanted = resolve(String(path))
  return [...(catalog.browsers || []), ...(catalog.installedBrowsers || [])]
    .some((entry) => entry?.path && resolve(String(entry.path)) === wanted)
}

export async function startEngine(config = {}, { browser = '', signal } = {}) {
  const profile = resolve(String(config.profile || PROFILE_DIR))
  const existing = await readEngineSession(profile)
  signal?.throwIfAborted()

  const effective = { ...config }
  if (effective.chromeBinary === 'auto' && effective.chromePath) effective.chromeBinary = ''
  // An explicit panel selection (?browser=<path>) always wins: only an absent
  // choice counts as "auto". The panel sends nothing when it keeps the default.
  const requested = browser && browser !== 'auto' ? browser : ''
  const wantsAuto = !requested && (!effective.chromeBinary || effective.chromeBinary === 'auto') && !effective.chromePath
  const catalog = wantsAuto || requested ? await discoverBrowserCatalog({ useDedicated: config.preferDedicated !== false }).catch(() => null) : null
  const useDedicated = config.preferDedicated !== false && wantsAuto
  // Prefer the plugin-owned Chromium, but never refuse to start when the machine
  // only has a system browser (Edge/Chrome/Chromium): those are supported too.
  const recommended = wantsAuto || requested ? pickEngineBrowser(catalog, { preferDedicated: useDedicated }) : null
  if (!recommended && (useDedicated || wantsAuto)) {
    throw new EngineStartError('未找到可运行的 Chromium 浏览器。请安装 Chrome 或 Edge，或切换到内置浏览器。')
  }
  // Everything the chooser lists is selectable. Once the dedicated Chromium is
  // installed, `catalog.browsers` shrinks to it, so the system browsers a user
  // can pick live in `installedBrowsers` — a user choice must not be rewritten
  // to the dedicated build, or the engine never matches the requested path.
  const requestKnown = !requested || isOfferedBrowser(catalog, requested)
  const desiredPath = requested || (wantsAuto ? recommended?.path || '' : '')

  let reuse = Boolean(existing && await isHealthy(existing.port, existing.token, 2000))
  if (reuse && desiredPath) {
    const currentPath = existing.browserPath || await readBrowserPath(existing.port, existing.token)
    if (currentPath && currentPath !== desiredPath) reuse = false
  }
  if (reuse) {
    const { port, token, pid } = existing
    const browserPath = existing.browserPath || await readBrowserPath(port, token)
    return { port, token, owned: false, pid, session: { ...existing, browserPath } }
  }
  signal?.throwIfAborted()
  // A reuse needs no catalog entry (the engine already runs that binary); only a
  // fresh start must use a browser we know how to launch.
  if (requested && !requestKnown) {
    throw new EngineStartError('所选浏览器未找到或无法运行。请在浏览器设置中重新选择已安装的浏览器。')
  }

  try {
    await access(enginePathOf(config))
  } catch {
    throw new EngineStartError('系统浏览器引擎文件不可用。请重新安装浏览器插件，或切换到内置浏览器。')
  }
  try {
    await mkdir(profile, { recursive: true, mode: 0o700 })
  } catch {
    throw new EngineStartError('无法创建系统浏览器的配置目录。请检查目录权限后重试。')
  }

  if (desiredPath) {
    effective.chromeBinary = desiredPath
  } else if (wantsAuto && recommended) {
    effective.chromeBinary = recommended.path
  }

  signal?.throwIfAborted()
  if (existing) {
    await reclaimProcess(existing.pid)
    await clearEngineSession(profile, existing)
  }
  await reclaimLegacyPidFile(profile)
  signal?.throwIfAborted()

  const token = typeof config.token === 'string' && config.token ? config.token : randomBytes(32).toString('hex')
  const binary = String(effective.chromeBinary || effective.chromePath || '').trim()
  const configuredPath = isAbsolute(binary) ? resolve(binary) : ''
  const userDataDir = engineProfileDir(profile, configuredPath || binary)
  // No engine can be holding the old shared directory at this point (reclaimed above).
  await migrateSharedProfile(profile, userDataDir)
  const args = buildEngineArgs({ ...effective, profile: userDataDir })
  void logEngineEvent('start ' + JSON.stringify({
    requested,
    wantsAuto,
    useDedicated,
    desiredPath,
    binary: configuredPath || binary,
    headless: config.headless !== false,
    noSandbox: config.noSandbox !== false,
    profile,
    browsers: (catalog?.browsers || []).map((entry) => entry.path),
    installedBrowsers: (catalog?.installedBrowsers || []).map((entry) => entry.path),
  }))
  const child = spawn(process.execPath, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_ENGINE_TOKEN: token },
  })
  const handle = { owned: true, child }
  let session
  child.once('exit', () => {
    if (session) void clearEngineSession(profile, session)
  })

  let stderr = ''
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-8192)
    if (config.debug) console.debug(LOG, 'engine:', chunk.trim().replaceAll(token, '[redacted]'))
  })

  let timeout
  let onAbort
  const ready = new Promise((resolveReady, reject) => {
    let buffer = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      buffer += chunk
      let newline
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        try {
          const info = JSON.parse(line)
          if (info?.ok === true && Number.isInteger(info.port) && info.port > 0 && info.port <= 65535) {
            resolveReady(info)
          }
        } catch {
          /* engine logs belong on stderr */
        }
      }
    })
    child.once('error', () => reject(new EngineStartError('无法运行系统浏览器引擎。请检查插件安装后重试。')))
    child.once('close', () => {
      const browserUnavailable = /was not found|Chrome is not executable|cft current is not installed/i.test(stderr)
      reject(new EngineStartError(browserUnavailable
        ? '未找到可运行的 Chromium 浏览器。请安装 Chrome、Edge 或 Chromium，然后重新选择浏览器。'
        : '系统浏览器引擎启动失败。请检查所选浏览器能否正常打开，然后重试。'))
    })
    timeout = setTimeout(() => reject(new EngineStartError('系统浏览器启动超时。请检查所选浏览器能否正常打开，然后重试。')), 30_000)
    onAbort = () => reject(signal.reason)
    signal?.addEventListener('abort', onAbort, { once: true })
  })

  try {
    const started = await ready
    const port = started.port
    signal?.throwIfAborted()
    const browserPath = configuredPath || await readBrowserPath(port, token)
    signal?.throwIfAborted()
    try {
      session = await writeEngineSession(profile, {
        version: SESSION_VERSION,
        port,
        token,
        pid: child.pid,
        profile,
        browserPath,
        startedAt: Date.now(),
      })
    } catch {
      throw new EngineStartError('无法保存系统浏览器会话。请检查浏览器配置目录的写入权限后重试。')
    }
    signal?.throwIfAborted()
    if (childHasExited(child)) {
      throw new EngineStartError('系统浏览器在启动时退出。请检查所选浏览器能否正常打开，然后重试。')
    }
    if (config.debug) console.log(LOG, 'engine ready')
    void logEngineEvent('ready ' + JSON.stringify({ pid: child.pid, port, browserPath, chromeVersion: started.chromeVersion }))
    return { ...handle, port, token, pid: session.pid, session }
  } catch (error) {
    void logEngineEvent('failed ' + JSON.stringify({
      error: String(error?.message || error),
      binary: configuredPath || binary,
      stderr: stderr.slice(-2000).replaceAll(token, '[redacted]'),
    }))
    stopEngine(handle)
    if (session) await clearEngineSession(profile, session)
    throw error
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', onAbort)
  }
}

function childHasExited(child) {
  return child.exitCode !== null || child.signalCode !== null
}

/**
 * Stop an engine this Host spawned. Resolves once the Chrome process is gone,
 * so the next start cannot race it for the profile lock. Callers that do not
 * care about the exit can still ignore the promise.
 */
export function stopEngine(handle) {
  if (!handle?.owned || !handle.child) return Promise.resolve()
  const child = handle.child
  if (childHasExited(child)) return Promise.resolve()
  return new Promise((resolveStop) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(forceTimer)
      clearTimeout(giveUpTimer)
      resolveStop()
    }
    const forceTimer = setTimeout(() => {
      if (!childHasExited(child)) child.kill('SIGKILL')
    }, 2000)
    forceTimer.unref?.()
    // A switch must never hang on a stubborn process.
    const giveUpTimer = setTimeout(finish, 5000)
    giveUpTimer.unref?.()
    child.once('exit', finish)
    child.once('close', finish)
    try {
      child.kill('SIGTERM')
    } catch {
      finish()
    }
  })
}

// --- same-origin proxy -----------------------------------------------------

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function abortedResponse() {
  // The browser aborted the request (panel reload/navigation); no body needed.
  return new Response(null, { status: 499 })
}

/** Preserve upstream status/body (JSON errors must reach the client verbatim). */
function passthroughResponse(upstream) {
  const headers = new Headers()
  headers.set('cache-control', 'no-store')
  const contentType = upstream.headers.get('content-type')
  if (contentType) headers.set('content-type', contentType)
  return new Response(upstream.body, { status: upstream.status, headers })
}

const DOWNLOAD_CONTENT_TYPES = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.zip': 'application/zip',
}

function downloadError(status, message) {
  return new Response(JSON.stringify({ ok: false, error: message }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/**
 * Read-only download-file route (docs/print-preview.md).
 *
 * Only regular files whose real path is inside `downloadsDir` are served:
 * `realpath` collapses `..` and symlinks, then containment is checked. The
 * engine/token is not needed; this never lists directories or reads profiles.
 */
export function createDownloadHandler({ downloadsDir } = {}) {
  return async (request) => {
    if (request.method !== 'GET') return new Response('method not allowed', { status: 405 })
    const root = downloadsDir ? resolve(String(downloadsDir)) : ''
    if (!root) return downloadError(500, 'downloads directory is not configured')
    let requested = ''
    try {
      requested = new URL(request.url, 'http://127.0.0.1').searchParams.get('path') || ''
    } catch {
      requested = ''
    }
    if (!requested) return downloadError(400, 'path is required')
    if (!isAbsolute(requested)) return downloadError(400, 'path must be absolute')
    let realRoot
    try {
      realRoot = await realpath(root)
    } catch (error) {
      return downloadError(error?.code === 'ENOENT' ? 404 : 500, 'downloads directory is unavailable')
    }
    let realTarget
    try {
      realTarget = await realpath(requested)
    } catch (error) {
      if (error?.code === 'ENOENT') return downloadError(404, 'file not found')
      if (error?.code === 'EACCES' || error?.code === 'EPERM') return downloadError(403, 'access denied')
      return downloadError(500, 'cannot resolve the requested file')
    }
    const rel = relative(realRoot, realTarget)
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      return downloadError(403, 'file is outside the downloads directory')
    }
    let info
    try {
      info = await stat(realTarget)
    } catch {
      return downloadError(404, 'file not found')
    }
    if (!info.isFile()) return downloadError(403, 'not a regular file')
    const filename = basename(realTarget)
    const asciiName = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
    const contentType = DOWNLOAD_CONTENT_TYPES[filename.toLowerCase().slice(filename.lastIndexOf('.')).toLowerCase()] || 'application/octet-stream'
    const headers = {
      'content-type': contentType,
      'content-length': String(info.size),
      'content-disposition': `inline; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    }
    try {
      const body = Readable.toWeb(createReadStream(realTarget))
      return new Response(body, { status: 200, headers })
    } catch {
      return downloadError(500, 'cannot read the file')
    }
  }
}

/**
 * Build the proxy route descriptors. Exported for unit tests; `getEngine`
 * returns the current `{port, token}` handle, a status Response, or null.
 */
export function createProxyRoutes({ getEngine, invalidateEngine, fetchImpl = fetch, downloadsDir = '' }) {
  const baseUrl = (handle) => `http://127.0.0.1:${handle.port}`
  const tokenQuery = (handle) => `?token=${encodeURIComponent(handle.token)}`
  const unavailable = () => jsonResponse(503, { ok: false, error: 'engine unavailable' })
  const disconnected = (handle) => {
    invalidateEngine?.(handle)
    return jsonResponse(502, { ok: false, code: 'engine_disconnected', error: '系统浏览器连接已断开，正在重新连接。' })
  }

  /**
   * Restore the plugin to a fresh-install state: stop the engine and delete
   * everything under the plugin profile. User downloads are kept (they are files
   * the user asked for, not plugin state) and reported in the response.
   */
  const resetProfile = async (request) => {
    if (request.method !== 'POST') return new Response('method not allowed', { status: 405 })
    // Stop the engine first: Chrome keeps locks and open writes in these dirs.
    try {
      const session = await readEngineSession(PROFILE_DIR)
      const pid = Number(session?.pid) || 0
      if (pid && pidAlive(pid)) {
        try {
          process.kill(pid, 'SIGTERM')
        } catch {
          /* already gone */
        }
        const deadline = Date.now() + 3000
        while (Date.now() < deadline && pidAlive(pid)) await sleep(100)
        if (pidAlive(pid)) {
          try {
            process.kill(pid, 'SIGKILL')
          } catch {
            /* gone */
          }
        }
      }
    } catch {
      /* best effort: deleting below will still clear the state */
    }
    const kept = []
    const removed = []
    try {
      const entries = await readdir(PROFILE_DIR)
      for (const entry of entries) {
        if (entry === 'downloads') {
          kept.push(entry)
          continue
        }
        await rm(join(PROFILE_DIR, entry), { recursive: true, force: true })
        removed.push(entry)
      }
    } catch (error) {
      const message = String(error?.message || error)
      if (!/ENOENT/.test(message)) return jsonResponse(500, { ok: false, error: message })
    }
    for (const name of ['host-engine.log', ENGINE_SESSION_FILE]) {
      await rm(join(LOG_DIR, name), { force: true }).catch(() => {})
      await rm(join(PROFILE_DIR, name), { force: true }).catch(() => {})
    }
    void logEngineEvent('reset ' + JSON.stringify({ removed: removed.length, kept }))
    return jsonResponse(200, { ok: true, removed, kept })
  }

  /**
   * Serve the bundled start-page wallpapers. They ship with the package (a few
   * hundred KB of webp each) instead of being inlined into client.js, so the
   * client bundle stays small and the browser can cache them.
   */
  const background = async (request) => {
    if (request.method !== 'GET') return new Response('method not allowed', { status: 405 })
    const name = new URL(request.url).searchParams.get('name') || ''
    if (!/^bg-[1-8]\.webp$/.test(name)) return new Response('not found', { status: 404 })
    try {
      const bytes = await readFile(new URL('../assets/backgrounds/' + name, import.meta.url))
      return new Response(bytes, {
        status: 200,
        headers: { 'content-type': 'image/webp', 'cache-control': 'private, max-age=86400' },
      })
    } catch (error) {
      return new Response('not found', { status: 404 })
    }
  }

  const health = async (request) => {
    if (request.method !== 'GET') return new Response('method not allowed', { status: 405 })
    if (request.signal.aborted) return abortedResponse()
    const handle = await getEngine(request, { allowRetry: true })
    if (handle instanceof Response) return handle
    if (!handle) return unavailable()
    try {
      const upstream = await fetchImpl(`${baseUrl(handle)}/health${tokenQuery(handle)}`, {
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(2000)]),
      })
      if (!upstream.ok) {
        await upstream.body?.cancel().catch(() => {})
        return disconnected(handle)
      }
      return passthroughResponse(upstream)
    } catch (error) {
      if (request.signal.aborted || error?.name === 'AbortError') return abortedResponse()
      return disconnected(handle)
    }
  }

  const events = async (request) => {
    if (request.method !== 'GET') return new Response('method not allowed', { status: 405 })
    if (request.signal.aborted) return abortedResponse()
    const handle = await getEngine(request)
    if (handle instanceof Response) return handle
    if (!handle) return unavailable()
    let upstream
    try {
      upstream = await fetchImpl(`${baseUrl(handle)}/events${tokenQuery(handle)}`, {
        headers: { accept: 'text/event-stream' },
        signal: request.signal,
      })
    } catch (error) {
      if (request.signal?.aborted || error?.name === 'AbortError') return abortedResponse()
      return disconnected(handle)
    }
    if (upstream.status === 401) {
      await upstream.body?.cancel().catch(() => {})
      return disconnected(handle)
    }
    if (!upstream.ok) return passthroughResponse(upstream)
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      },
    })
  }

  const forwardPost = async (request, path) => {
    if (request.method !== 'POST') return new Response('method not allowed', { status: 405 })
    if (request.signal.aborted) return abortedResponse()
    if (path === '/client-log') {
      // Renderer diagnostics are most useful while nothing is running, so log
      // them here instead of forwarding to an engine that may not exist.
      try {
        void logEngineEvent('client ' + (await request.text()).slice(0, 2000))
      } catch {
        /* diagnostics only */
      }
      return jsonResponse(200, { ok: true })
    }
    const handle = await getEngine(request, { passive: false })
    if (handle instanceof Response) return handle
    if (!handle) return unavailable()
    let body
    try {
      body = await request.arrayBuffer()
    } catch {
      return new Response('body is not readable', { status: 400 })
    }
    try {
      const upstream = await fetchImpl(`${baseUrl(handle)}${path}`, {
        method: 'POST',
        headers: {
          'content-type': request.headers.get('content-type') || 'application/json',
          // Token travels in a header for state-changing requests (never the URL
          // the renderer can observe, since the renderer cannot see this fetch).
          'x-token': handle.token,
        },
        body,
        signal: request.signal,
      })
      if (upstream.status === 401) {
        await upstream.body?.cancel().catch(() => {})
        return disconnected(handle)
      }
      return passthroughResponse(upstream)
    } catch (error) {
      if (request.signal?.aborted || error?.name === 'AbortError') return abortedResponse()
      return disconnected(handle)
    }
  }

  return [
    { path: `${API_PREFIX}/health`, methods: ['GET'], requestBody: 'buffered', fetch: health },
    { path: `${API_PREFIX}/events`, methods: ['GET'], requestBody: 'buffered', fetch: events },
    { path: `${API_PREFIX}/command`, methods: ['POST'], requestBody: 'buffered', fetch: (request) => forwardPost(request, '/command') },
    { path: `${API_PREFIX}/client-log`, methods: ['POST'], requestBody: 'buffered', fetch: (request) => forwardPost(request, '/client-log') },
    { path: `${API_PREFIX}/reset`, methods: ['POST'], requestBody: 'buffered', fetch: resetProfile },
    { path: `${API_PREFIX}/background`, methods: ['GET'], requestBody: 'buffered', fetch: background },
    {
      path: `${API_PREFIX}/download`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: createDownloadHandler({ downloadsDir }),
    },
  ]
}

function failureResponse(error) {
  return jsonResponse(503, { ok: false, code: 'engine_start_failed', error })
}

/** Register the same-origin proxy + manage the engine lifecycle with the plugin. */
export function applyEngineHost(ctx, config = {}) {
  if (typeof ctx?.connection?.fetch?.register !== 'function') {
    console.warn(`${LOG} Host connection.fetch is unavailable; same-origin proxy disabled`)
    return
  }
  ctx.effect(() => {
    // Proves which Host build is live: a plugin reload that only refreshes the
    // client leaves this line absent, which is otherwise invisible.
    void logEngineEvent('host loaded ' + JSON.stringify({ version: PLUGIN_VERSION, pid: process.pid }))
    const controller = new AbortController()
    let lastMismatchKey = ''
    let engineHandle = null
    let ownedHandle = null
    let starting = null
    let failure = null

    // Never tear down a working engine for a browser that cannot start.
    const isSelectableBrowser = async (path) => {
      const catalog = await discoverBrowserCatalog({ useDedicated: config.preferDedicated !== false }).catch(() => null)
      if (!catalog) return true
      return isOfferedBrowser(catalog, path)
    }

    const getEngine = async (request, { allowRetry = false, passive = false } = {}) => {
      const query = new URL(request.url).searchParams
      const browser = query.get('browser')?.trim() || ''
      const retry = allowRetry && query.get('retry') === '1'
      if (engineHandle?.owned && childHasExited(engineHandle.child)) engineHandle = null
      const mismatch = engineHandle && browser && resolve(browser) !== engineHandle.session.browserPath
      // A reused daemon can disappear without an exit notification. A retry
      // probes it again before reporting that it owns the profile.
      if (mismatch && retry && !engineHandle.owned) engineHandle = null
      let switchingFrom = null
      if (engineHandle) {
        if (mismatch) {
          const mismatchKey = browser + '|' + engineHandle.session.browserPath + '|' + engineHandle.owned
          if (mismatchKey !== lastMismatchKey) {
            lastMismatchKey = mismatchKey
            void logEngineEvent('mismatch ' + JSON.stringify({ requested: browser, current: engineHandle.session.browserPath, owned: engineHandle.owned }))
          }
          // Switching browsers: stop the old engine first instead of leaving the
          // panel stuck on a conflict response. A reused (not owned) daemon
          // cannot be stopped from here, so it still reports a conflict.
          if (!engineHandle.owned) {
            return jsonResponse(409, {
              ok: false,
              code: 'engine_browser_conflict',
              error: '页面正在重新连接，请稍候…',
            })
          }
          if (!(await isSelectableBrowser(browser))) {
            return jsonResponse(409, {
              ok: false,
              code: 'engine_browser_conflict',
              error: '所选浏览器当前不可用，页面仍在使用原来的浏览器。',
            })
          }
          switchingFrom = engineHandle
          engineHandle = null
        } else {
          return engineHandle
        }
      }
      if (passive || controller.signal.aborted) return null
      if (!starting && !retry && failure?.browser === browser) return failureResponse(failure.error)
      if (!starting) {
        failure = null
        // Wait for the old engine to exit so it releases the profile lock,
        // instead of guessing with a fixed delay.
        const warmup = switchingFrom ? stopEngine(switchingFrom) : Promise.resolve()
        starting = warmup.then(() => startEngine(config, { browser, signal: controller.signal }))
          .then((handle) => {
            if (controller.signal.aborted) {
              stopEngine(handle)
              return
            }
            if (handle.owned) ownedHandle = handle
            // A transient proxy failure can rediscover the same owned child.
            engineHandle = ownedHandle?.pid === handle.pid && ownedHandle.token === handle.token ? ownedHandle : handle
          })
          .catch((error) => {
            if (controller.signal.aborted) return
            failure = {
              browser,
              error: error instanceof EngineStartError
                ? error.message
                : '无法启动系统浏览器。请检查插件设置或切换到内置浏览器，然后重试。',
            }
            console.warn(LOG, failure.error)
          })
          .finally(() => { starting = null })
      }
      return jsonResponse(503, { ok: false, code: 'engine_starting', error: '正在准备页面…' })
    }

    const invalidateEngine = (handle) => {
      if (engineHandle === handle) engineHandle = null
    }
    const downloadsDir = resolve(String(config.downloadsDir || join(config.profile || PROFILE_DIR, 'downloads')))
    const routes = createProxyRoutes({ getEngine, invalidateEngine, downloadsDir })
    const disposers = routes.map((route) => ctx.connection.fetch.register(route))
    return () => {
      controller.abort()
      for (const dispose of disposers) {
        try {
          dispose?.()
        } catch {
          /* route already unregistered */
        }
      }
      stopEngine(ownedHandle)
    }
  }, 'dsh-web-browser: same-origin proxy')
}
