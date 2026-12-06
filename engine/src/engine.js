// Browser engine: owns one Chrome process and the tabs the panel can show.
import { EventEmitter } from 'node:events'
import { randomBytes } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { chmod, mkdir, open, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { readLeafCertificate } from './certificate.js'
import { CdpConnection } from './cdp.js'
import { CftManager, CFT_DEFAULT_KEEP_VERSIONS, resolveCftChromePath } from './cft.js'
import { readSession, sessionFromTabs, writeSession } from './session.js'
import { findBrandedChrome, findChrome, isExecutable, launchChrome, normalizeExtensionPaths, OFFSCREEN_WINDOW_POSITION } from './chrome.js'
import { DownloadManager, openFilePath, openExternalUrl, revealDirectory, revealFilePath, timestampSlug, uniqueFilePath } from './downloads.js'
import { INPUT_TIMEOUT_MS } from './input.js'
import { parsePermissionPromptPayload, permissionNamesForKind } from './permission-prompt.js'
import { isKnownPermission, grantPermissionType, PERMISSION_NAMES, PERMISSION_SETTINGS } from './permissions.js'
import { normalizePasteImageFiles } from './paste-image.js'
import { readClipboardText, writeClipboardText } from './clipboard.js'
import {
  clearProfileExtensions,
  copyExtensionIntoProfile,
  normalizeExtensionIds,
  publicExtensionItem,
  scanProfileExtensions,
  scanSystemExtensions,
  scanSystemExtensionsDetailed,
  resolveExtensionRuntimeId,
  validateExtensionRelativePath,
  EXTENSION_ID_RE,
} from './system-extensions.js'
import { chooseSaveFilename, cookieHeaderFor, SAVE_MAX_BYTES } from './save-url.js'
import { userAgentOverrideFor } from './user-agent.js'
import { chromeAppNameForPath, setChromeAppVisible } from './chrome-visibility.js'
import { clampViewport, clampZoom, Tab } from './tab.js'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const EMPTY_FIND = Object.freeze({ query: '', matches: 0, activeMatch: 0 })

/** Environment opt-in flags treat 0/false/no/off as "not set". */
function envFlag(name) {
  const value = process.env[name]
  return Boolean(value) && !/^(0|false|no|off)$/i.test(value)
}

/** Engine package version reported by `info` (Chrome-like about page). */
export const ENGINE_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || '0.0.0'
  } catch {
    return '0.0.0'
  }
})()

/** Normalize a chromeBinary/chromeSource value to its keyword form. */
export function normalizeChromeSource(value) {
  const raw = String(value ?? 'auto').trim() || 'auto'
  if (raw === 'auto' || raw === 'branded' || raw === 'cft') return raw
  return 'path'
}

/** http(s) origin of a tab URL, or '' when there is no clearable origin. */
function originOf(url) {
  try {
    const parsed = new URL(String(url || ''))
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''
    return parsed.origin
  } catch {
    return ''
  }
}

/** Targets `openPath` may reveal; anything else is rejected. */
const OPEN_PATH_TARGETS = new Set(['profile', 'downloads'])
// Print paper/margin presets (docs/print-options.md; sizes in inches).
const PRINT_PAPERS = {
  A4: { width: 8.27, height: 11.69 },
  Letter: { width: 8.5, height: 11 },
  Legal: { width: 8.5, height: 14 },
}
const PRINT_MARGINS = { default: 0.4, none: 0, minimal: 0.2 }

/** Validate/normalize printToPDF options (throws on invalid values). */
export function normalizePrintOptions({
  paper = 'A4',
  landscape = false,
  margins = 'default',
  printBackground = false,
  preferCSSPageSize = false,
} = {}) {
  const paperName = String(paper ?? '').trim()
  const paperKey = Object.keys(PRINT_PAPERS).find((key) => key.toLowerCase() === paperName.toLowerCase())
  if (!paperKey) throw new Error('paper must be one of: A4, Letter, Legal')
  const marginName = String(margins ?? '').trim().toLowerCase()
  if (!Object.hasOwn(PRINT_MARGINS, marginName)) throw new Error('margins must be one of: default, none, minimal')
  const bool = (name, value, fallback) => {
    if (value === undefined) return fallback
    if (typeof value !== 'boolean') throw new Error(`${name} must be a boolean`)
    return value
  }
  return {
    paper: paperKey,
    paperWidth: PRINT_PAPERS[paperKey].width,
    paperHeight: PRINT_PAPERS[paperKey].height,
    landscape: bool('landscape', landscape, false),
    margins: marginName,
    marginInches: PRINT_MARGINS[marginName],
    printBackground: bool('printBackground', printBackground, false),
    preferCSSPageSize: bool('preferCSSPageSize', preferCSSPageSize, false),
  }
}
/** Data kinds `clearData` understands. */
const CLEAR_DATA_KINDS = ['cookies', 'cache', 'site']

export class ChromeEngine extends EventEmitter {
  constructor(options = {}) {
    super()
    this.options = {
      chromePath: options.chromePath,
      // Chrome source (docs/cft-protocol.md P0.2b): auto | branded | cft | <abs path>.
      chromeBinary: options.chromeBinary || options.chromeSource || options.chromePath || 'auto',
      profileDir: options.profileDir,
      headless: Boolean(options.headless),
      noSandbox: Boolean(options.noSandbox),
      width: options.width || 1280,
      height: options.height || 860,
      dpr: options.dpr || 2,
      quality: options.quality || 70,
      maxFps: options.maxFps || 60,
      streamDpr: Number(options.streamDpr) || 2,
      allowEval: Boolean(options.allowEval),
      debug: Boolean(options.debug || process.env.DSH_ENGINE_DEBUG),
      // Extension directories to load at launch (Chrome for Testing; branded
      // Chrome 137+ silently ignores --load-extension).
      extensions: Array.isArray(options.extensions)
        ? options.extensions.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
        : [],
      disableExtensionsExcept: options.disableExtensionsExcept ?? false,
      // M1b: default download directory is <profileDir>/downloads.
      downloadsDir: options.downloadsDir,
      // Tests/CI may disable actually opening the folder on `downloads reveal`.
      reveal: options.reveal !== false,
      // Smooth-mode window placement (headed): park the window off-screen
      // instead of minimising; headless ignores `offscreen`.
      windowPosition: options.windowPosition,
      offscreen: Boolean(options.offscreen),
      // Headless GPU: macOS now defaults to SwiftShader because Metal's
      // screenshot path stalls in headless Chrome on macOS 26/27 (see
      // chrome.js headlessGpuArgs); DSH_ENGINE_METAL=1 opts back in.
      swiftshader: Boolean(options.swiftshader || envFlag('DSH_ENGINE_SWIFTSHADER')),
      metal: Boolean(options.metal || envFlag('DSH_ENGINE_METAL')),
      // 'chrome' = branded Chrome UA + client hints; an explicit UA string is
      // used verbatim; empty = keep the native HeadlessChrome UA.
      userAgent: typeof options.userAgent === 'string' ? options.userAgent : '',
      // Page permission prompts: auto-deny when the panel never answers.
      permissionPromptTimeoutMs:
        Number(options.permissionPromptTimeoutMs) > 0 ? Number(options.permissionPromptTimeoutMs) : 180_000,
      // CfT distribution kernel (docs/cft-protocol.md). Manifest/cache are
      // supplied by the Host/CLI; test/local mocks may opt into http + hosts.
      cftManifest: options.cftManifest || '',
      cftCache: options.cftCache || join(dirname(options.profileDir || ''), 'cft'),
      cftUpdateUrl: options.cftUpdateUrl || undefined,
      cftMirror: typeof options.cftMirror === 'string' ? options.cftMirror.trim() : '',
      cftKeepVersions: Number(options.cftKeepVersions) || CFT_DEFAULT_KEEP_VERSIONS,
      cftAllowInsecure: Boolean(options.cftAllowInsecure),
      // Test/local override for the system Chrome "User Data" scan roots.
      chromeUserDataRoots: Array.isArray(options.chromeUserDataRoots)
        ? options.chromeUserDataRoots.filter((item) => typeof item === 'string' && item.trim())
        : [],
      // Test injection: {hide(appName), show(appName)} overrides osascript.
      windowVisibility:
        options.windowVisibility && typeof options.windowVisibility === 'object' ? options.windowVisibility : null,
      // Test injection for chrome-visibility.js (osascript execFile mock).
      platformName: typeof options.platformName === 'string' && options.platformName ? options.platformName : process.platform,
      execFileImpl: typeof options.execFileImpl === 'function' ? options.execFileImpl : undefined,
      // Locale for resolving __MSG_ extension names/descriptions from _locales.
      extensionLocale:
        typeof options.extensionLocale === 'string' && options.extensionLocale.trim()
          ? options.extensionLocale.trim()
          : Intl.DateTimeFormat().resolvedOptions().locale || 'en',
      // Cold-start session restore (docs/session-protocol.md); disabling it also
      // stops session.json writes (no stale state to restore later).
      restoreSession: options.restoreSession !== false,
      // Experimental background tab freeze (docs/performance.md); default off.
      backgroundFrozen: Boolean(options.backgroundFrozen),
      cftAllowedHosts: Array.isArray(options.cftAllowedHosts)
        ? options.cftAllowedHosts
        : typeof options.cftAllowedHosts === 'string' && options.cftAllowedHosts
          ? options.cftAllowedHosts.split(',').map((item) => item.trim()).filter(Boolean)
          : undefined,
    }
    this.tabs = new Map()
    this.activeId = null
    this.cdp = null
    this.chrome = null
    this.child = null
    this.version = null
    this.exited = false
    this.disposed = false
    this.startedAt = 0
    // Filled by startServer() once the ephemeral port is known (reported by info).
    this.serverPort = 0
    // Window geometry: the screencast surface is the Chrome window content, so
    // the window is sized to the desired viewport (+ browser UI/title insets).
    this.windowInsets = null
    this.windowBounds = null
    this.windowId = null
    // M1c: page targets created by the page itself (target=_blank, window.open,
    // Cmd/middle click) are adopted automatically once startup finished.
    this.started = false
    // Absolute, validated extension paths; filled by start() when Chrome launches.
    this.extensions = []
    // M1b downloads: manager is created in start() once the browser CDP is up.
    this.downloadsDirPath = ''
    this.downloads = null
    // Viewport + zoom are engine-wide desired state: every tab (active, background,
    // newly created, adopted) is sized from these values so switching tabs never
    // shows a stale viewport / wrong-aspect frame.
    this.desiredViewport = clampViewport({ width: this.options.width, height: this.options.height, dpr: this.options.dpr })
    // M1 state: page zoom (all tabs stay in sync), active-tab find and the single
    // engine-wide pending JavaScript dialog.
    this.zoom = 1
    this.findState = null
    this.dialog = null
    // One pending intercepted file chooser at a time (backendNodeId stays
    // engine-side; the panel only ever sees the requestId).
    this.fileChooser = null
    // One pending page permission prompt (getUserMedia / Notification); the page
    // binding id stays engine-side and is never exposed to the panel.
    this.permissionPrompt = null
    // Chrome window mode (docs/window-protocol.md): switchable without restarting
    // the engine process. `restarting` guards the SSE window event + exit rules.
    this.windowMode = this.options.headless ? 'headless' : 'headed'
    this.restarting = false
    // Chrome source: requested keyword/path + resolved executable path.
    this.chromeBinary = String(this.options.chromeBinary || 'auto')
    this.chromeSource = normalizeChromeSource(this.chromeBinary)
    this.chromePath = ''
    this.chromeResolvedSource = ''
    // Copied extensions in <profile>/extensions (loaded via --load-extension).
    this.dynamicExtensions = []
    // Extension popup opened as a normal tab (extensionPage popup:true).
    this.popupTabId = ''
    this.popupSize = null
    // True while the Chrome for Testing app is hidden for an offscreen window.
    this.chromeWindowHidden = false
    // Public attempt result exposed as state/info appHidden.
    this.appHidden = false
    // Throttled session persistence (tabs/activeIndex only).
    this.#sessionTimer = null
    // Experimental background tab freeze (docs/performance.md); active tabs are
    // never frozen. Freezing is applied after a short delay on tab switches.
    this.backgroundFrozen = Boolean(this.options.backgroundFrozen)
    this.#tabThrottleTimer = null
    // Engine-wide fake position applied to every tab (P1.5 geolocation).
    this.geolocation = null
    this.#stateTimer = null
  }

  #stateTimer
  // Page titles can change without a navigation event (SPA route/title updates).
  // CDP has no title-change event, so poll titles on a slow timer and only emit
  // state when a title actually differs.
  #titleTimer = null
  #titlePollBusy = false
  #sessionTimer = null
  #tabThrottleTimer = null
  #cftManager = null
  #launchGeneration = 0
  #launching = false
  #windowRestartPromise = null
  #userAgentCache = null
  #fileChooserCounter = 0
  #permissionPromptCounter = 0
  #permissionPromptTimer = null
  // While a tab is being created/activated, suppress intermediate state events
  // (e.g. "two tabs, old tab still active") so panels never render a half state.
  #stateSuppressed = 0
  // Count of engine-owned tab creations currently in flight; > 0 suppresses
  // automatic adoption so `newTab` does not attach the same target twice.
  #suppressAdoption = 0
  #adoptionInFlight = new Set()
  #adoptionAborted = new Set()
  // Latest targetInfo seen for a target whose adoption is still in flight; the
  // navigation may commit before the tab is registered, so events get lost.
  #adoptionInfo = new Map()

  log(level, message) {
    if (level === 'debug' && !this.options.debug) return
    this.emit('log', { level, message })
  }

  get chromeVersion() {
    return this.version?.product || ''
  }

  /** Chrome-like settings/about info; the panel merges the HTTP port from this. */
  info() {
    const profileDir = this.options.profileDir ? resolve(this.options.profileDir) : ''
    const downloadsDir = this.downloadsDirPath || (profileDir ? resolve(this.options.downloadsDir || join(profileDir, 'downloads')) : '')
    return {
      chromeVersion: this.chromeVersion,
      engineVersion: ENGINE_VERSION,
      port: Number(this.serverPort) || 0,
      headless: this.windowMode === 'headless',
      windowMode: this.windowMode,
      offscreen: Boolean(this.options.offscreen),
      appHidden: Boolean(this.appHidden),
      chromeSource: this.chromeSource,
      chromePath: this.chromePath,
      chromeResolvedSource: this.chromeResolvedSource,
      restoreSession: Boolean(this.options.restoreSession),
      geolocation: this.geolocation ? { ...this.geolocation } : null,
      tabThrottle: { backgroundFrozen: Boolean(this.backgroundFrozen) },
      // Diagnostics: what the screencast is actually configured with. The panel
      // decodes every frame, so these numbers decide its renderer cost.
      stream: {
        dprCap: Number(this.options.streamDpr) || 1.5,
        quality: Number(this.options.quality) || 70,
        maxFps: Number(this.options.maxFps) || 60,
        scaledPixels: this.viewport()
          ? Math.round(this.viewport().width * Math.min(Number(this.viewport().dpr) || 1, Number(this.options.streamDpr) || 1.5)) +
            'x' +
            Math.round(this.viewport().height * Math.min(Number(this.viewport().dpr) || 1, Number(this.options.streamDpr) || 1.5))
          : '',
      },
      profileDir,
      downloadsDir,
      extensions: [...this.extensions],
      extensionsLoaded: { count: this.dynamicExtensions.length, ids: this.dynamicExtensions.map((item) => item.id) },
      allowEval: Boolean(this.options.allowEval),
      // Non-blocking CfT distribution summary (docs/cft-protocol.md).
      cft: this.#cftManager ? this.#cftManager.info() : null,
      // Current Chrome window bounds (CSS px, outer size) for diagnostics/tests.
      window: this.windowBounds
        ? {
            x: Number(this.windowBounds.left) || 0,
            y: Number(this.windowBounds.top) || 0,
            width: Number(this.windowBounds.width) || 0,
            height: Number(this.windowBounds.height) || 0,
            state: this.windowState || 'normal',
            offscreen: Boolean(this.options.offscreen),
          }
        : null,
    }
  }

  /** Emulation.setUserAgentOverride payload for the current mode (null = none). */
  userAgentParams() {
    if (this.#userAgentCache) return this.#userAgentCache.params
    const override = userAgentOverrideFor(this.options.userAgent, { chromeVersion: this.chromeVersion })
    this.#userAgentCache = { key: `${this.options.userAgent}|${this.chromeVersion}`, mode: override.mode, params: override.params }
    return override.params
  }

  /** Current UA compatibility mode: 'default' | 'chrome' | 'custom'. */
  userAgentMode() {
    if (this.#userAgentCache) return this.#userAgentCache.mode
    const override = userAgentOverrideFor(this.options.userAgent, { chromeVersion: this.chromeVersion })
    this.#userAgentCache = { key: `${this.options.userAgent}|${this.chromeVersion}`, mode: override.mode, params: override.params }
    return override.mode
  }

  /**
   * Switch the UA/Client Hints mode at runtime: 'default' clears the override,
   * 'chrome' applies the branded Chrome preset, anything else is an explicit UA.
   * Existing tabs are updated immediately; new tabs inherit it.
   */
  async setUserAgent({ mode } = {}) {
    if (typeof mode !== 'string') throw new Error('setUserAgent requires a string mode')
    const raw = mode.trim()
    // Protocol: 'default' | 'chrome' | explicit UA string.
    this.options.userAgent = raw.toLowerCase() === 'default' ? '' : raw
    this.#userAgentCache = null
    const params = this.userAgentParams()
    const override = userAgentOverrideFor(this.options.userAgent, { chromeVersion: this.chromeVersion })
    await Promise.all(
      [...this.tabs.values()].map((tab) =>
        tab.setUserAgent(params).catch((error) => this.log('warn', `user agent apply failed for ${tab.id}: ${String(error)}`)),
      ),
    )
    this.log('info', `user agent mode -> ${override.mode}`)
    return { mode: override.mode, userAgent: params?.userAgent || '' }
  }

  viewport() {
    return { ...this.desiredViewport }
  }

  activeTab() {
    return this.activeId ? this.tabs.get(this.activeId) : undefined
  }

  state() {
    const tab = this.activeTab()
    return {
      type: 'state',
      chromeVersion: this.chromeVersion,
      windowMode: this.windowMode,
      offscreen: Boolean(this.options.offscreen),
      appHidden: Boolean(this.appHidden),
      activeId: this.activeId,
      tabs: [...this.tabs.values()].map((item) => item.state()),
      canGoBack: Boolean(tab?.canGoBack),
      canGoForward: Boolean(tab?.canGoForward),
      viewport: this.viewport(),
      zoom: this.zoom,
      extensions: [...this.extensions],
      popupTabId: this.popupTabId || null,
      popupSize: this.popupSize ? { ...this.popupSize } : null,
      exited: this.exited,
    }
  }

  /**
   * Browser UI + title-bar inset of the Chrome window, in CSS pixels. Measured
   * once before the first emulation override (when the page still reports the
   * real widget size) so the window can be sized to viewport + inset.
   */
  async #measureWindowInsets(tab) {
    if (!this.cdp || !tab) return
    try {
      const info = await this.cdp.send('Browser.getWindowForTarget', { targetId: tab.targetId })
      if (!info?.bounds) return
      this.windowId = info.windowId
      this.windowBounds = { ...info.bounds }
      this.windowState = String(info.bounds.windowState || 'normal')
      const inner = await tab.evaluate('[innerWidth, innerHeight]').catch(() => null)
      if (!Array.isArray(inner)) return
      const innerWidth = Number(inner[0]) || 0
      const innerHeight = Number(inner[1]) || 0
      if (innerWidth <= 0 || innerHeight <= 0) return
      this.windowInsets = {
        x: Math.max(0, Math.round(info.bounds.width - innerWidth)),
        y: Math.max(0, Math.round(info.bounds.height - innerHeight)),
      }
      this.log(
        'info',
        `window inset ${this.windowInsets.x}x${this.windowInsets.y} (bounds ${info.bounds.width}x${info.bounds.height}, content ${innerWidth}x${innerHeight})`,
      )
    } catch (error) {
      this.log('warn', `cannot measure the Chrome window inset: ${String(error?.message || error)}`)
    }
  }

  /**
   * Size the Chrome window so its content is exactly the desired viewport.
   * Returns true when the bounds actually changed.
   */
  async #syncWindowBounds(viewport = this.desiredViewport) {
    if (!this.cdp || !this.windowInsets) return false
    const tab = this.activeTab()
    if (!tab || tab.disposed) return false
    try {
      let windowId = this.windowId
      if (!windowId) {
        const info = await this.cdp.send('Browser.getWindowForTarget', { targetId: tab.targetId })
        windowId = info?.windowId
        if (info?.bounds) this.windowBounds = { ...info.bounds }
      }
      if (!windowId) return false
      const width = Math.round(viewport.width + (this.windowInsets.x || 0))
      const height = Math.round(viewport.height + (this.windowInsets.y || 0))
      // Headed offscreen windows must stay parked off-screen after every resize
      // (macOS otherwise brings the resized window back onto the visible screen).
      const offscreen = this.windowMode === 'headed' && Boolean(this.options.offscreen)
      const [offscreenLeft, offscreenTop] = OFFSCREEN_WINDOW_POSITION.split(',').map((value) => Number(value))
      const bounds = { width, height, windowState: 'normal' }
      if (offscreen) {
        bounds.left = offscreenLeft
        bounds.top = offscreenTop
      }
      const current = this.windowBounds
      const samePosition = !offscreen || (current?.left === offscreenLeft && current?.top === offscreenTop)
      if (
        current &&
        current.width === width &&
        current.height === height &&
        (!current.windowState || current.windowState === 'normal') &&
        samePosition
      ) {
        return false
      }
      await this.cdp.send('Browser.setWindowBounds', { windowId, bounds })
      this.windowBounds = { ...(current || {}), ...bounds }
      this.windowState = 'normal'
      this.log('debug', `window bounds -> ${width}x${height}${offscreen ? ` at ${offscreenLeft},${offscreenTop}` : ''} (content ${viewport.width}x${viewport.height})`)
      return true
    } catch (error) {
      // macOS can clamp windows to the visible screen; the live frame size
      // validation in Tab#onFrame then falls back to snapshots.
      this.log('warn', `sync Chrome window bounds failed: ${String(error?.message || error)}`)
      return false
    }
  }

  #startTitlePolling() {
    if (this.#titleTimer || this.disposed) return
    this.#titleTimer = setInterval(() => {
      if (this.#titlePollBusy || this.disposed) return
      this.#titlePollBusy = true
      this.#pollTitles()
        .catch(() => {})
        .finally(() => {
          this.#titlePollBusy = false
        })
    }, 2500)
    this.#titleTimer.unref?.()
  }

  async #pollTitles() {
    if (this.disposed) return
    for (const tab of [...this.tabs.values()]) {
      if (this.disposed || tab.disposed || tab.loading) continue
      await tab.refreshTitle().catch(() => {})
    }
  }

  #scheduleState() {
    if (this.#stateSuppressed > 0) return
    if (this.#stateTimer) return
    this.#stateTimer = setTimeout(() => {
      this.#stateTimer = null
      if (!this.disposed) this.emit('state', this.state())
      this.#scheduleSessionSave()
    }, 30)
  }

  /** Freeze/unfreeze background tabs so only the active tab runs normally. */
  async #applyTabThrottle({ immediate = false } = {}) {
    if (this.restarting || this.disposed) return
    const tabs = [...this.tabs.values()].filter((tab) => !tab.disposed)
    if (!this.backgroundFrozen) {
      for (const tab of tabs) await tab.setLifecycleState('active')
      this.#scheduleState()
      return
    }
    const active = this.activeTab()
    if (active && !active.disposed) await active.setLifecycleState('active')
    for (const tab of tabs) {
      if (tab === active) continue
      await tab.setLifecycleState('frozen')
    }
    this.#scheduleState()
    void immediate
  }

  #scheduleTabThrottle() {
    if (this.#tabThrottleTimer) {
      clearTimeout(this.#tabThrottleTimer)
      this.#tabThrottleTimer = null
    }
    if (this.disposed || this.restarting) return
    if (!this.backgroundFrozen) {
      // Turning the feature off must restore every tab immediately.
      void this.#applyTabThrottle({ immediate: true })
      return
    }
    this.#tabThrottleTimer = setTimeout(() => {
      this.#tabThrottleTimer = null
      if (this.disposed || this.restarting) return
      void this.#applyTabThrottle()
    }, 150)
    this.#tabThrottleTimer.unref?.()
  }

  /** Background tab freeze setting (docs/performance.md `tabThrottle`). */
  async tabThrottleAction({ action, backgroundFrozen } = {}) {
    const mode = String(action || '')
    if (mode === 'get') return { backgroundFrozen: Boolean(this.backgroundFrozen) }
    if (mode !== 'set') throw new Error('action must be "get" or "set"')
    if (typeof backgroundFrozen !== 'boolean') throw new Error('backgroundFrozen must be a boolean')
    this.backgroundFrozen = backgroundFrozen
    this.options.backgroundFrozen = backgroundFrozen
    await this.#applyTabThrottle({ immediate: true })
    this.log('info', `background tab freeze ${backgroundFrozen ? 'enabled' : 'disabled'}`)
    return { backgroundFrozen: Boolean(this.backgroundFrozen) }
  }

  /** Throttled session.json write: tab URLs in order + active index (0600). */
  #scheduleSessionSave() {
    if (!this.options.restoreSession || !this.started || this.restarting || this.exited || this.disposed) return
    if (!this.options.profileDir || this.tabs.size === 0) return
    if (this.#sessionTimer) return
    this.#sessionTimer = setTimeout(() => {
      this.#sessionTimer = null
      if (!this.options.restoreSession || !this.started || this.restarting || this.exited || this.disposed) return
      const session = sessionFromTabs([...this.tabs.values()], this.activeId)
      if (session.tabs.length === 0) return
      void writeSession(this.options.profileDir, session)
    }, 400)
    this.#sessionTimer.unref?.()
  }

  async #flushSession() {
    if (!this.options.restoreSession || !this.options.profileDir || this.tabs.size === 0) return
    if (this.#sessionTimer) {
      clearTimeout(this.#sessionTimer)
      this.#sessionTimer = null
    }
    const session = sessionFromTabs([...this.tabs.values()], this.activeId)
    if (session.tabs.length > 0) await writeSession(this.options.profileDir, session)
  }

  /** Lazily create the CfT manager (manifest/cache are optional). */
  #ensureCft() {
    if (this.#cftManager) return this.#cftManager
    const allowedHosts = this.options.cftAllowedHosts
    this.#cftManager = new CftManager({
      cacheDir: this.options.cftCache,
      manifestPath: this.options.cftManifest,
      fetchImpl: fetch,
      allowInsecure: this.options.cftAllowInsecure,
      allowedHosts: allowedHosts || undefined,
      mirrorBase: this.options.cftMirror,
      updateUrl: this.options.cftUpdateUrl,
      keepVersions: this.options.cftKeepVersions,
      emit: (payload) => this.emit('cft', payload),
      log: (level, message) => this.log(level, message),
    })
    return this.#cftManager
  }

  /** CfT distribution command (status/install/cancel/use/remove/checkUpdate). */
  async cftAction({ action, version } = {}) {
    const manager = this.#ensureCft()
    const name = String(action || '')
    if (name === 'status') return manager.status()
    if (name === 'install') return manager.install()
    if (name === 'cancel') return manager.cancel()
    if (name === 'use') return manager.use(version)
    if (name === 'remove') return manager.remove(version)
    if (name === 'checkUpdate') return manager.checkUpdate()
    throw new Error('action must be one of: status, install, cancel, use, remove, checkUpdate')
  }

  async start() {
    this.downloadsDirPath = resolve(this.options.downloadsDir || join(this.options.profileDir, 'downloads'))
    this.extensions = normalizeExtensionPaths(this.options.extensions)
    await this.#refreshDynamicExtensions()
    if (this.extensions.length > 0) {
      this.log('info', `extensions configured: ${this.extensions.length} (${this.extensions.join(', ')})`)
    }
    await this.#launchBrowser({ headless: this.options.headless })
    this.windowMode = this.options.headless ? 'headless' : 'headed'
    this.chromeSource = normalizeChromeSource(this.chromeBinary)
    await this.#setupInitialTab()
    if (this.options.restoreSession) await this.#restoreSessionOnStart().catch((error) => this.log('warn', `session restore failed: ${String(error?.message || error)}`))
    this.startedAt = Date.now()
    this.started = true
    await this.#hideChromeIfOffscreen('offscreen headed start')
    if (this.backgroundFrozen) await this.#applyTabThrottle()
    // Refresh the non-blocking CfT summary used by `info` (never blocks startup).
    void this.#ensureCft().status().catch((error) => this.log('debug', `cft status unavailable: ${String(error?.message || error)}`))
    this.#scheduleState()
    this.#startTitlePolling()
    return this
  }

  /** Resolve a chrome source token/path to an executable (throws when unusable). */
  async #resolveChromePath(source = this.chromeBinary) {
    const raw = String(source ?? 'auto').trim() || 'auto'
    if (raw === 'auto') {
      if (this.options.cftManifest) {
        try {
          const resolved = await resolveCftChromePath({
            cacheDir: this.options.cftCache,
            manifestPath: this.options.cftManifest,
            allowInsecure: this.options.cftAllowInsecure,
            allowedHosts: this.options.cftAllowedHosts,
          })
          return { path: resolved.path, resolvedSource: 'cft' }
        } catch (error) {
          // auto falls back to the legacy locator when managed CfT is missing.
          if (!/cft current is not installed|cft manifest is not configured/.test(String(error?.message || error))) throw error
        }
      }
      return { path: findChrome(this.options.chromePath), resolvedSource: this.options.chromePath ? 'path' : 'auto' }
    }
    if (raw === 'cft') {
      const resolved = await resolveCftChromePath({
        cacheDir: this.options.cftCache,
        manifestPath: this.options.cftManifest,
        allowInsecure: this.options.cftAllowInsecure,
        allowedHosts: this.options.cftAllowedHosts,
      })
      return { path: resolved.path, resolvedSource: 'cft' }
    }
    if (raw === 'branded') return { path: findBrandedChrome(), resolvedSource: 'branded' }
    const path = resolve(raw)
    if (!isExecutable(path)) throw new Error(`Chrome is not executable: ${path}`)
    return { path, resolvedSource: 'path' }
  }

  /** Launch Chrome + CDP + target discovery + downloads; tabs are untouched. */
  async #launchBrowser({ headless, chromeBinary = this.chromeBinary }) {
    const resolved = await this.#resolveChromePath(chromeBinary)
    const chromePath = resolved.path
    this.chromePath = chromePath
    this.chromeResolvedSource = resolved.resolvedSource
    const generation = ++this.#launchGeneration
    this.#launching = true
    this.exited = false
    this.chrome = launchChrome({
      chromePath,
      profileDir: this.options.profileDir,
      headless: Boolean(headless),
      noSandbox: this.options.noSandbox,
      width: this.options.width,
      height: this.options.height,
      windowPosition: this.options.windowPosition,
      offscreen: this.options.offscreen,
      swiftshader: this.options.swiftshader,
      metal: this.options.metal,
      extensionPaths: this.extensions,
      disableExtensionsExcept: this.options.disableExtensionsExcept,
      onStderr: (line) => this.log('debug', line),
    })
    this.child = this.chrome.child
    this.child.once('exit', (code, signal) => {
      // A Chrome child from a previous restart (or from a failed launch) must
      // never look like the engine's browser exiting: index.js shuts the whole
      // engine down on `exit`.
      if (generation !== this.#launchGeneration) return
      this.exited = true
      if (this.#launching) {
        this.log('debug', `Chrome launch exited (code=${String(code)}, signal=${String(signal)})`)
        return
      }
      this.log('warn', `Chrome exited (code=${String(code)}, signal=${String(signal)})`)
      this.emit('exit', { code, signal, stderr: this.chrome?.stderrTail?.slice(-20) || [] })
      this.#scheduleState()
    })

    this.cdp = new CdpConnection({
      read: this.chrome.read,
      write: this.chrome.write,
      log: (message) => this.log('debug', message),
    })

    try {
      this.version = await this.#waitForVersion()
      this.log('info', `Chrome ${this.chromeVersion} ready (pipe CDP)`)

      // Register before discovery so already existing extension workers are seen.
      this.cdp.on('Target.targetCreated', ({ targetInfo }) => this.#onTargetCreated(targetInfo))
      this.cdp.on('Target.targetInfoChanged', ({ targetInfo }) => this.#onTargetInfo(targetInfo))
      this.cdp.on('Target.targetDestroyed', ({ targetId }) => this.#onTargetDestroyed(targetId))
      await this.cdp.send('Target.setDiscoverTargets', { discover: true })

      this.downloads = new DownloadManager({
        dir: this.downloadsDirPath,
        log: (message) => this.log('debug', message),
        onEvent: (payload) => this.emit('download', payload),
      })
      this.cdp.on('Browser.downloadWillBegin', (params) => this.downloads.onWillBegin(params))
      this.cdp.on('Browser.downloadProgress', (params) => this.downloads.onProgress(params))
      try {
        await this.downloads.setup(this.cdp)
      } catch (error) {
        // Downloads are a capability; never block the engine on them.
        this.log('warn', `download capture is unavailable: ${String(error?.message || error)}`)
      }
      // Start from a clean permission slate: a stale CDP "denied" (for example
      // from an old build that auto-denied prompts) otherwise makes every later
      // request fail instantly without ever showing our dialog again.
      try {
        await this.cdp.send('Browser.resetPermissions')
      } catch (error) {
        this.log('debug', `permission reset unavailable: ${String(error?.message || error)}`)
      }
    } catch (error) {
      this.#launching = false
      this.#disposeBrowserConnection()
      throw error
    }
    this.#launching = false
  }

  /** Cold-start restore from <profile>/session.json (blank on any failure). */
  async #restoreSessionOnStart() {
    const session = await readSession(this.options.profileDir)
    if (!session || session.tabs.length === 0) return false
    const initial = this.activeTab()
    if (!initial || initial.disposed) return false
    this.#suppressAdoption += 1
    this.#stateSuppressed += 1
    try {
      const tabs = [initial]
      for (let index = 1; index < session.tabs.length; index += 1) {
        const tab = await Tab.create(this, { url: 'about:blank' })
        this.tabs.set(tab.id, tab)
        this.#wireTab(tab)
        tab.zoom = this.zoom
        await tab
          .setViewport(this.desiredViewport)
          .catch((error) => this.log('warn', `restored tab ${index + 1} viewport failed: ${String(error?.message || error)}`))
        tabs.push(tab)
      }
      // Activate the restored tab before navigating it. Only the active tab
      // screencasts, so a page that paints before the screencast attaches has to
      // be bridged by a captureScreenshot, which can take seconds (or time out)
      // on some headless GPUs. Navigating after activation emits live frames and
      // removes that fragile first-paint path from cold start.
      const targetIndex = Math.min(Math.max(session.activeIndex, 0), tabs.length - 1)
      const targetTab = tabs[targetIndex]
      if (tabs.length > 1) await this.activateTab(targetTab.id)
      if (session.tabs[targetIndex] !== 'about:blank') {
        await targetTab.navigate(session.tabs[targetIndex]).catch((error) => {
          this.log('warn', `restoring session tab ${targetIndex + 1} failed: ${String(error?.message || error)}`)
        })
      }
      for (let index = 0; index < session.tabs.length; index += 1) {
        if (index === targetIndex || session.tabs[index] === 'about:blank') continue
        await tabs[index].navigate(session.tabs[index]).catch((error) => {
          this.log('warn', `restoring session tab ${index + 1} failed: ${String(error?.message || error)}`)
        })
      }
      this.log('info', `restored ${session.tabs.length} tab(s) from the session file (active ${session.activeIndex + 1})`)
      this.#scheduleState()
      return true
    } finally {
      this.#stateSuppressed -= 1
      this.#suppressAdoption -= 1
    }
  }

  async #setupInitialTab() {
    const tab = await this.#attachInitialTab()
    this.tabs.set(tab.id, tab)
    this.activeId = tab.id
    this.#wireTab(tab)
    // Measure the browser UI inset before the first device-metrics override so
    // the page still reports the real window content size, then size the
    // window to the desired viewport so the screencast surface matches it.
    await this.#measureWindowInsets(tab)
    if (await this.#syncWindowBounds()) await sleep(60)
    await tab.setViewport(this.desiredViewport)
    await tab.activate()
  }

  /** Drop the current CDP connection + Chrome child without touching engine state. */
  #disposeBrowserConnection() {
    this.cdp?.close()
    this.cdp = null
    if (this.child && this.child.exitCode === null) {
      try {
        this.child.kill('SIGKILL')
      } catch {
        /* already gone */
      }
    }
    this.child = null
    this.chrome = null
  }

  /**
   * Close the current browser for a restart. Tabs/sessions/download manager are
   * cleared, but the engine stays alive: no `disposed`, no `exit` event.
   */
  async #closeBrowserForRestart() {
    // Invalidate the old child's exit handler before it fires.
    this.#launchGeneration += 1
    const tabs = [...this.tabs.values()]
    this.tabs.clear()
    this.activeId = null
    this.popupTabId = ''
    this.popupSize = null
    this.started = false
    this.findState = null
    this.dialog = null
    this.fileChooser = null
    this.permissionPrompt = null
    if (this.#permissionPromptTimer) {
      clearTimeout(this.#permissionPromptTimer)
      this.#permissionPromptTimer = null
    }
    this.downloads = null
    for (const tab of tabs) {
      tab.disposed = true
      try {
        tab.stopScreencast()
      } catch {
        /* ignore */
      }
      for (const off of tab.unsubscribers.splice(0)) {
        try {
          off()
        } catch {
          /* ignore */
        }
      }
    }
    if (this.cdp) {
      await Promise.race([this.cdp.send('Browser.close', {}, undefined, 1500).catch(() => {}), sleep(1600)])
      this.cdp.close()
      this.cdp = null
    }
    if (this.child && this.child.exitCode === null) {
      this.child.kill('SIGTERM')
      await Promise.race([new Promise((resolvePromise) => this.child.once('exit', resolvePromise)), sleep(1800)])
      if (this.child.exitCode === null) this.child.kill('SIGKILL')
    }
    this.child = null
    this.chrome = null
    this.exited = false
  }

  /** Rebuild the saved tabs (order/URLs/active/zoom/viewport) in the new Chrome. */
  async #restoreTabs(snapshot) {
    this.#suppressAdoption += 1
    try {
      const initial = await this.#attachInitialTab()
      const tabs = [initial]
      for (let index = 1; index < snapshot.tabs.length; index += 1) {
        tabs.push(await Tab.create(this, { url: 'about:blank' }))
      }
      for (const tab of tabs) {
        this.tabs.set(tab.id, tab)
        this.#wireTab(tab)
        tab.zoom = snapshot.zoom
      }
      this.activeId = tabs[0].id
      await this.#measureWindowInsets(tabs[0])
      if (await this.#syncWindowBounds(snapshot.viewport)) await sleep(60)
      for (let index = 0; index < tabs.length; index += 1) {
        const url = snapshot.tabs[index]?.url
        if (!url || url === 'about:blank') continue
        await tabs[index]
          .navigate(url)
          .catch((error) => this.log('warn', `restoring tab ${index + 1} failed: ${String(error?.message || error)}`))
      }
      for (const tab of tabs) {
        tab.zoom = snapshot.zoom
        await tab
          .setViewport(snapshot.viewport)
          .catch((error) => this.log('warn', `restored tab viewport failed: ${String(error?.message || error)}`))
      }
      const active = tabs[Math.min(snapshot.activeIndex, tabs.length - 1)] || tabs[0]
      this.activeId = active.id
      await active.activate()
      this.zoom = snapshot.zoom
    } finally {
      this.#suppressAdoption -= 1
    }
  }

  /**
   * Read/set the headed Chrome window state (docs/window-bounds.md).
   * Headless mode has no browser window: 400 with a clear message.
   */
  async windowBoundsAction({ action, state } = {}) {
    const protocolState = (value) => {
      const raw = String(value || 'normal')
      return raw === 'maximized' ? 'maximize' : raw
    }
    const mode = String(action || '')
    if (mode !== 'get' && mode !== 'set') throw new Error('action must be "get" or "set"')
    if (this.windowMode !== 'headed' || this.exited) throw new Error('window bounds require headed mode')
    if (!this.cdp) throw new Error('window bounds require headed mode')
    const tab = this.activeTab()
    if (!tab || tab.disposed) throw new Error('no active tab')
    const readWindow = async () => {
      const info = await this.cdp.send('Browser.getWindowForTarget', { targetId: tab.targetId })
      if (!info?.windowId) throw new Error('cannot resolve the Chrome window')
      this.windowId = info.windowId
      if (info.bounds) {
        this.windowBounds = { ...info.bounds }
        this.windowState = String(info.bounds.windowState || 'normal')
      }
      return {
        windowId: info.windowId,
        state: protocolState(info.bounds?.windowState || this.windowState || 'normal'),
        bounds: { ...(info.bounds || {}) },
      }
    }
    if (mode === 'get') return readWindow()
    const requested = String(state || '')
    if (!['fullscreen', 'normal', 'maximize'].includes(requested)) {
      throw new Error('state must be one of: fullscreen, normal, maximize')
    }
    const cdpState = requested === 'maximize' ? 'maximized' : requested
    const current = await readWindow()
    await this.cdp.send('Browser.setWindowBounds', { windowId: current.windowId, bounds: { windowState: cdpState } })
    // Window-manager transitions (especially leaving fullscreen/maximize on
    // macOS) are asynchronous; poll briefly for the requested state.
    let updated = await readWindow().catch(() => ({ ...current, state: requested }))
    for (let attempt = 0; attempt < 20 && updated.state !== requested; attempt += 1) {
      await sleep(150)
      updated = await readWindow().catch(() => updated)
    }
    if (requested === 'normal' && updated.state !== 'normal') {
      // Some window managers ignore a bare "normal" while leaving fullscreen:
      // include explicit content bounds from the desired viewport as a fallback.
      const width = Math.round(this.desiredViewport.width + (this.windowInsets?.x || 0))
      const height = Math.round(this.desiredViewport.height + (this.windowInsets?.y || 0))
      await this.cdp
        .send('Browser.setWindowBounds', { windowId: current.windowId, bounds: { windowState: 'normal', width, height } })
        .catch(() => {})
      for (let attempt = 0; attempt < 10 && updated.state !== 'normal'; attempt += 1) {
        await sleep(150)
        updated = await readWindow().catch(() => updated)
      }
    }
    this.windowState = updated.state
    this.log('info', `window ${updated.windowId} state -> ${updated.state} (requested ${requested})`)
    return { windowId: updated.windowId, state: updated.state, requestedState: requested, bounds: updated.bounds }
  }

  /**
   * Switch the Chrome binary (auto/branded/cft/<path>) without restarting the
   * engine; tabs/active/zoom/viewport/window mode are preserved.
   */
  async setChromeSource({ source } = {}) {
    const raw = String(source ?? '').trim()
    if (!raw) throw new Error('source is required (auto, branded, cft or an absolute path)')
    if (this.#windowRestartPromise) throw new Error('Chrome restart already in progress')
    const token = normalizeChromeSource(raw)
    // Fail fast on an unusable source without touching the current browser.
    const resolved = await this.#resolveChromePath(raw)
    if (
      !this.restarting &&
      this.started &&
      !this.exited &&
      token === this.chromeSource &&
      this.chromeBinary === raw &&
      resolved.path === this.chromePath
    ) {
      return { source: this.chromeSource, chromePath: this.chromePath, mode: this.windowMode, tabs: this.state().tabs, changed: false }
    }
    this.#windowRestartPromise = this.#restartChrome(this.windowMode, { chromeBinary: raw, source: token }).finally(() => {
      this.#windowRestartPromise = null
    })
    return this.#windowRestartPromise
  }

  /**
   * Switch Chrome between headed and headless without restarting the engine.
   * Restores tab order/active/zoom/viewport; a failed launch falls back to the
   * previous mode and emits a `window` error event.
   */
  async setWindowMode({ mode, offscreen } = {}) {
    const target = String(mode || '')
    if (target !== 'headed' && target !== 'headless') throw new Error('mode must be "headed" or "headless"')
    if (offscreen !== undefined && typeof offscreen !== 'boolean') throw new Error('offscreen must be a boolean')
    if (this.#windowRestartPromise) throw new Error('window mode change already in progress')
    // Headless has no window: offscreen is only meaningful for headed mode.
    const targetOffscreen = target === 'headed' ? (offscreen === undefined ? Boolean(this.options.offscreen) : offscreen) : false
    if (
      !this.restarting &&
      this.started &&
      !this.exited &&
      this.windowMode === target &&
      Boolean(this.options.offscreen) === targetOffscreen
    ) {
      return { mode: target, offscreen: targetOffscreen, tabs: this.state().tabs, changed: false }
    }
    this.#windowRestartPromise = this.#restartChrome(target, { offscreen: targetOffscreen }).finally(() => {
      this.#windowRestartPromise = null
    })
    return this.#windowRestartPromise
  }

  /** Merge Host-configured extensions with copied profile extensions. */
  async #refreshDynamicExtensions() {
    const profile = this.options.profileDir
    this.dynamicExtensions = profile
      ? await scanProfileExtensions(join(resolve(profile), 'extensions'), { locale: this.options.extensionLocale })
      : []
    const configured = Array.isArray(this.options.extensions) ? this.options.extensions : []
    this.extensions = normalizeExtensionPaths([...configured, ...this.dynamicExtensions.map((item) => item.path)])
  }

  #extensionRoots() {
    return Array.isArray(this.options.chromeUserDataRoots) && this.options.chromeUserDataRoots.length > 0
      ? this.options.chromeUserDataRoots
      : undefined
  }

  async #restartForExtensions() {
    if (this.#windowRestartPromise) throw new Error('Chrome restart already in progress')
    const promise = this.#restartChrome(this.windowMode, { chromeBinary: this.chromeBinary, source: this.chromeSource })
      .finally(() => {
        this.#windowRestartPromise = null
      })
    this.#windowRestartPromise = promise
    await promise
  }

  /** System Chrome extension management (docs/extension-manager.md). */
  async extensionsAction({ action, ids } = {}) {
    const mode = String(action || '')
    if (mode === 'listSystem') {
      const scan = await scanSystemExtensionsDetailed({ roots: this.#extensionRoots(), locale: this.options.extensionLocale })
      return { items: scan.items.map(publicExtensionItem), scanErrors: scan.errors }
    }
    if (mode === 'listLoaded') {
      return {
        configured: [...(Array.isArray(this.options.extensions) ? this.options.extensions : [])],
        extra: this.dynamicExtensions.map((item) => ({
          id: item.id,
          name: item.name,
          description: item.description || '',
          version: item.version,
          action: item.action || null,
        })),
      }
    }
    if (mode === 'load') {
      const requested = normalizeExtensionIds(ids)
      if (this.disposed) throw new Error('engine is disposed')
      if (!this.options.profileDir) throw new Error('engine profile is not configured')
      const scanned = await scanSystemExtensions({ roots: this.#extensionRoots(), locale: this.options.extensionLocale })
      const sources = new Map(scanned.map((item) => [item.id, item]))
      const known = [...sources.keys()]
      const missing = requested.filter((id) => !sources.has(id))
      if (missing.length > 0) {
        throw new Error(`extension is not installed in system Chrome: ${missing.join(', ')} (known: ${known.length})`)
      }
      const previousDynamic = this.dynamicExtensions
      const previousExtensions = this.extensions
      const copied = []
      try {
        for (const id of requested) {
          copied.push(
            await copyExtensionIntoProfile({
              sourcePath: sources.get(id).path,
              id,
              profileDir: this.options.profileDir,
              locale: this.options.extensionLocale,
            }),
          )
        }
        await this.#refreshDynamicExtensions()
        await this.#restartForExtensions()
      } catch (error) {
        this.dynamicExtensions = previousDynamic
        this.extensions = previousExtensions
        throw error
      }
      return {
        loaded: copied.map((item) => ({
          id: item.id,
          name: item.name,
          description: item.description || '',
          version: item.version,
          action: item.action || null,
        })),
        extra: this.dynamicExtensions.map((item) => ({
          id: item.id,
          name: item.name,
          description: item.description || '',
          version: item.version,
          action: item.action || null,
        })),
        mode: this.windowMode,
        warning:
          this.chromeResolvedSource === 'branded'
            ? 'branded Chrome 137+ ignores --load-extension; use Chrome for Testing'
            : undefined,
      }
    }
    if (mode === 'unload') {
      if (this.disposed) throw new Error('engine is disposed')
      if (!this.options.profileDir) throw new Error('engine profile is not configured')
      const previousDynamic = this.dynamicExtensions
      const previousExtensions = this.extensions
      try {
        await clearProfileExtensions(this.options.profileDir)
        await this.#refreshDynamicExtensions()
        await this.#restartForExtensions()
      } catch (error) {
        this.dynamicExtensions = previousDynamic
        this.extensions = previousExtensions
        throw error
      }
      return { extra: [], mode: this.windowMode }
    }
    throw new Error('action must be one of: listSystem, listLoaded, load, unload')
  }

  /** Open an extension popup/options page in a normal tab (no native toolbar). */
  async extensionPage({ id, page, popup, width, height } = {}) {
    const extensionId = String(id || '')
    const kind = String(page || '')
    if (popup !== undefined && typeof popup !== 'boolean') throw new Error('popup must be a boolean')
    if (!['popup', 'options'].includes(kind)) throw new Error('page must be "popup" or "options"')
    const extension = this.dynamicExtensions.find((item) => item.id === extensionId)
    if (!extension) throw new Error('extension is not loaded')
    if (!EXTENSION_ID_RE.test(extensionId)) throw new Error('invalid extension id')
    const action = extension.action || {}
    const unsafe = kind === 'popup' ? { path: action.popup, label: 'popup' } : { path: action.options, label: 'options' }
    const relative = validateExtensionRelativePath(unsafe.path)
    if (!relative) throw new Error(`extension has no ${kind} page`)
    // Copied unpacked extensions without manifest.key get a path-derived ID,
    // not the system Chrome ID: use the runtime ID so the URL actually loads.
    const runtimeId = await resolveExtensionRuntimeId(extension.path, extensionId)
    const url = `chrome-extension://${runtimeId}/${relative}`
    let popupSize = null
    if (popup === true) {
      const popupWidth = width === undefined ? 400 : Number(width)
      const popupHeight = height === undefined ? 620 : Number(height)
      if (!Number.isFinite(popupWidth) || !Number.isFinite(popupHeight)) throw new Error('width and height must be numbers')
      const clamp = (value) => Math.max(240, Math.min(800, Math.round(value)))
      popupSize = { width: clamp(popupWidth), height: clamp(popupHeight) }
    }
    const tabId = await this.newTab(url)
    let popupInfo = null
    if (popupSize) {
      this.popupTabId = tabId
      this.popupSize = popupSize
      this.#scheduleState()
      await this.#reHideOffscreen('extension popup')
      popupInfo = { popup: true, popupTabId: this.popupTabId, popupSize: { ...this.popupSize } }
    }
    this.log('info', `opened extension ${kind} for ${extensionId} (runtime ${runtimeId}): ${url}`)
    return { id: extensionId, page: kind, url, extensionId: runtimeId, tabId, ...(popupInfo || {}) }
  }

  /** Hide/show the CfT app for offscreen headed windows (best effort). */
  async #setChromeVisibility(visible, reason) {
    const appName = chromeAppNameForPath(this.chromePath)
    if (!appName) return false
    const impl = this.options.windowVisibility
    try {
      const action = visible ? 'show' : 'hide'
      if (impl && typeof impl[action] === 'function') await impl[action](appName)
      else {
        const ok = await setChromeAppVisible(visible, {
          chromePath: this.chromePath,
          platformName: this.options.platformName,
          execFileImpl: this.options.execFileImpl,
          log: (level, message) => this.log(level, message),
        })
        if (!ok) {
          this.appHidden = this.chromeWindowHidden
          this.#scheduleState()
          return false
        }
      }
      this.chromeWindowHidden = !visible
      this.appHidden = !visible
      this.#scheduleState()
      this.log('info', `${visible ? 'showing' : 'hiding'} ${appName} (${reason})`)
      return true
    } catch (error) {
      this.appHidden = this.chromeWindowHidden
      this.log('warn', `cannot ${visible ? 'show' : 'hide'} ${appName}: ${String(error?.message || error)}`)
      return false
    }
  }

  async #hideChromeIfOffscreen(reason) {
    if (this.windowMode !== 'headed' || !this.options.offscreen || this.chromeWindowHidden) return false
    // Give the real window a moment to appear before System Events looks it up.
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 200))
    return this.#setChromeVisibility(false, reason)
  }

  async #showChromeWindow(reason) {
    if (!this.chromeWindowHidden) return false
    return this.#setChromeVisibility(true, reason)
  }

  /** Re-park + re-hide after actions that may activate the native window. */
  async #reHideOffscreen(reason) {
    if (this.windowMode !== 'headed' || !this.options.offscreen || !this.started || this.restarting) return false
    await this.#syncWindowBounds().catch(() => {})
    return this.#setChromeVisibility(false, reason)
  }

  /** Best-effort normal window state before tearing Chrome down for a restart. */
  async #restoreWindowStateBeforeRestart() {
    if (this.windowMode !== 'headed' || !this.cdp || this.exited) return
    try {
      const tab = this.activeTab()
      if (!tab || tab.disposed) return
      const info = await this.cdp.send('Browser.getWindowForTarget', { targetId: tab.targetId })
      if (!info?.windowId) return
      if (String(info.bounds?.windowState || 'normal') !== 'normal') {
        await this.cdp.send('Browser.setWindowBounds', { windowId: info.windowId, bounds: { windowState: 'normal' } })
      }
    } catch (error) {
      this.log('debug', `window state restore before restart failed: ${String(error?.message || error)}`)
    }
  }

  async #restartChrome(
    target,
    {
      chromeBinary = this.chromeBinary,
      source = this.chromeSource,
      offscreen = target === 'headed' ? Boolean(this.options.offscreen) : false,
    } = {},
  ) {
    const previousMode = this.windowMode
    const previousBinary = this.chromeBinary
    const previousSource = this.chromeSource
    const previousPath = this.chromePath
    const previousOffscreen = Boolean(this.options.offscreen)
    const tabList = [...this.tabs.values()]
    const activeIndex = Math.max(0, tabList.findIndex((tab) => tab.id === this.activeId))
    const snapshot = {
      zoom: this.zoom,
      viewport: { ...this.desiredViewport },
      activeIndex,
      tabs: tabList.map((tab) => ({ url: tab.url || 'about:blank' })),
    }
    this.restarting = true
    this.options.offscreen = Boolean(offscreen)
    await this.#showChromeWindow('window restart')
    await this.#restoreWindowStateBeforeRestart()
    this.emit('window', { type: 'window', state: 'restarting', mode: target, chromeSource: source, offscreen: Boolean(offscreen) })
    this.log('info', `restarting Chrome (${previousMode} -> ${target}, ${source}), ${snapshot.tabs.length} tab(s)`)
    try {
      await this.#closeBrowserForRestart()
      await this.#launchBrowser({ headless: target === 'headless', chromeBinary })
      this.chromeBinary = chromeBinary
      this.chromeSource = normalizeChromeSource(chromeBinary)
      this.windowMode = target
      this.options.headless = target === 'headless'
      await this.#restoreTabs(snapshot)
      this.started = true
      this.startedAt = Date.now()
      this.restarting = false
      await this.#hideChromeIfOffscreen('offscreen headed restart')
      if (this.backgroundFrozen) await this.#applyTabThrottle()
      const payload = {
        type: 'window',
        state: target,
        mode: target,
        chromeSource: this.chromeSource,
        chromePath: this.chromePath,
        offscreen: Boolean(this.options.offscreen),
        tabs: this.state().tabs,
      }
      this.log('info', `Chrome window mode ${target} (${this.chromeSource}: ${this.chromePath}, offscreen=${Boolean(this.options.offscreen)})`)
      this.emit('window', payload)
      this.#scheduleState()
      return {
        mode: target,
        source: this.chromeSource,
        chromeSource: this.chromeSource,
        chromePath: this.chromePath,
        offscreen: Boolean(this.options.offscreen),
        tabs: payload.tabs,
        changed: true,
      }
    } catch (error) {
      this.log('warn', `Chrome restart to ${target}/${source} failed: ${String(error?.message || error)}`)
      await this.#closeBrowserForRestart().catch(() => {})
      let fallbackError = null
      this.options.offscreen = previousOffscreen
      try {
        await this.#launchBrowser({ headless: previousMode === 'headless', chromeBinary: previousBinary })
        this.chromeBinary = previousBinary
        this.chromeSource = previousSource
        this.windowMode = previousMode
        this.options.headless = previousMode === 'headless'
        await this.#restoreTabs(snapshot)
        this.started = true
        this.startedAt = Date.now()
        await this.#hideChromeIfOffscreen('offscreen headed fallback')
      } catch (fallbackFailure) {
        fallbackError = fallbackFailure
        this.chromeBinary = previousBinary
        this.chromeSource = previousSource
        this.chromePath = previousPath
        this.windowMode = previousMode
        this.options.headless = previousMode === 'headless'
        this.options.offscreen = previousOffscreen
        await this.#closeBrowserForRestart().catch(() => {})
        this.started = false
        this.exited = true
      }
      this.restarting = false
      const message = fallbackError
        ? `${String(error?.message || error)}; failed to fall back to ${previousSource}: ${String(fallbackError?.message || fallbackError)}`
        : String(error?.message || error)
      this.emit('window', {
        type: 'window',
        state: 'error',
        mode: previousMode,
        chromeSource: previousSource,
        chromePath: this.chromePath,
        offscreen: Boolean(this.options.offscreen),
        error: message,
        tabs: fallbackError ? [] : this.state().tabs,
      })
      this.#scheduleState()
      throw new Error(message)
    }
  }

  async #waitForVersion() {
    const deadline = Date.now() + 20_000
    let lastError
    while (Date.now() < deadline) {
      if (this.exited) break
      try {
        return await this.cdp.send('Browser.getVersion', {}, undefined, 1000)
      } catch (error) {
        lastError = error
        await sleep(120)
      }
    }
    const stderr = this.chrome?.stderrTail?.slice(-10).join('\n') || ''
    throw new Error(
      `Chrome did not answer CDP over the pipe${lastError ? `: ${lastError.message}` : ''}${
        stderr ? `\n${stderr}` : ''
      }`,
    )
  }

  async #attachInitialTab() {
    const { targetInfos = [] } = await this.cdp.send('Target.getTargets')
    const page = targetInfos.find((info) => info.type === 'page' && !info.url.startsWith('devtools://'))
    if (page) {
      try {
        return await Tab.attach(this, page.targetId)
      } catch (error) {
        this.log('warn', `attach to the initial page failed: ${String(error)}`)
      }
    }
    return Tab.create(this, { url: 'about:blank' })
  }

  #wireTab(tab) {
    tab.on('state', () => this.#scheduleState())
    tab.on('frame', (frame) => this.emit('frame', frame))
    tab.on('navigated', () => this.#onTabNavigated(tab))
    tab.on('dialog', (params) => this.#onTabDialog(tab, params))
    tab.on('fileChooser', (params) => this.#onTabFileChooser(tab, params))
    tab.on('permissionBinding', (payload) => this.#onTabPermissionBinding(tab, payload))
    // A tab created/adopted/restored after a fake position was set must get it too.
    void this.#applyGeolocation(tab)
  }

  #applyGeolocation(tab) {
    if (!tab || tab.disposed) return Promise.resolve()
    if (this.geolocation) {
      return tab.setGeolocationOverride({ ...this.geolocation }).catch((error) => {
        this.log('warn', `geolocation override failed: ${String(error?.message || error)}`)
      })
    }
    return tab.clearGeolocationOverride().catch((error) => {
      this.log('debug', `geolocation clear failed: ${String(error?.message || error)}`)
    })
  }

  /**
   * Drop host files onto the active page (P1.6): validates absolute regular
   * files and synthesizes dragEnter/dragOver/drop via CDP. The file contents are
   * never read by the engine.
   */
  async dropFiles({ x, y, files } = {}) {
    const tab = this.activeTab()
    if (!tab || tab.disposed) throw new Error('no active tab')
    const px = Number(x)
    const py = Number(y)
    if (!Number.isFinite(px) || !Number.isFinite(py)) throw new Error('x and y must be finite numbers')
    const list = Array.isArray(files) ? files : []
    if (list.length === 0) throw new Error('dropFiles requires a non-empty files array')
    if (list.length > 50) throw new Error('at most 50 files are allowed')
    const resolved = []
    for (const item of list) {
      const value = typeof item === 'string' ? item : ''
      if (!value || !isAbsolute(value)) throw new Error(`file path must be absolute and non-empty: ${String(item)}`)
      let info
      try {
        info = await stat(value)
      } catch {
        throw new Error(`file does not exist: ${value}`)
      }
      if (!info.isFile()) throw new Error(`not a regular file: ${value}`)
      resolved.push(value)
    }
    await tab.dropFiles({ x: px, y: py, files: resolved })
    this.log('info', `dropped ${resolved.length} file(s) at ${px},${py}`)
    return { x: px, y: py, files: resolved.length }
  }

  /** Engine-wide fake geolocation: set to all tabs or clear (P1.5). */
  async geolocationAction({ action, latitude, longitude, accuracy } = {}) {
    const mode = String(action || '')
    if (mode === 'set') {
      const lat = Number(latitude)
      const lon = Number(longitude)
      if (!Number.isFinite(lat) || lat < -90 || lat > 90) throw new Error('latitude must be a number between -90 and 90')
      if (!Number.isFinite(lon) || lon < -180 || lon > 180) throw new Error('longitude must be a number between -180 and 180')
      const acc = accuracy === undefined || accuracy === null || accuracy === '' ? 0 : Number(accuracy)
      if (!Number.isFinite(acc) || acc < 0 || acc > 1_000_000) throw new Error('accuracy must be a non-negative number')
      this.geolocation = { latitude: lat, longitude: lon, accuracy: acc }
      await Promise.all([...this.tabs.values()].map((tab) => this.#applyGeolocation(tab)))
      this.log('info', `geolocation set to ${lat},${lon} (±${acc}m)`)
      return { geolocation: { ...this.geolocation } }
    }
    if (mode === 'clear') {
      this.geolocation = null
      await Promise.all([...this.tabs.values()].map((tab) => this.#applyGeolocation(tab)))
      this.log('info', 'geolocation override cleared')
      return { geolocation: null }
    }
    throw new Error('action must be "set" or "clear"')
  }

  #tabByTargetId(targetId) {
    if (!targetId) return undefined
    for (const tab of this.tabs.values()) {
      if (tab.targetId === targetId) return tab
    }
    return undefined
  }

  #onTargetCreated(targetInfo) {
    if (!targetInfo) return
    if (targetInfo.type !== 'page') {
      // Extensions show up as service_worker / background_page targets. Debug
      // level only: used by tests and troubleshooting to confirm they loaded.
      this.log('debug', `target ${targetInfo.type} ${targetInfo.url || ''}`)
      return
    }
    if (!this.started || this.disposed) return
    const url = String(targetInfo.url || '')
    if (url.startsWith('devtools://')) return
    // Chrome's own UI (chrome://settings, chrome://downloads, ...) is not panel
    // content. It can be created by a browser-level action — pressing Escape in
    // the page does it here — and must never surface as a tab.
    if (url.startsWith('chrome://')) return
    if (this.#tabByTargetId(targetInfo.targetId)) return
    if (this.#suppressAdoption > 0) {
      this.log('debug', `skipping adoption of engine-owned tab ${targetInfo.targetId}`)
      return
    }
    void this.#adoptPageTarget(targetInfo)
  }

  /**
   * Adopt a page target the engine did not create (target=_blank, window.open,
   * Cmd/middle click): attach, register, size like the current viewport and
   * activate it so it shows up in the panel. Attach is retried twice because a
   * freshly created target can briefly refuse attachToTarget during startup.
   */
  async #adoptPageTarget(targetInfo) {
    const targetId = String(targetInfo?.targetId || '')
    if (!targetId || this.disposed) return
    if (this.#tabByTargetId(targetId) || this.#adoptionInFlight.has(targetId)) return
    this.#adoptionInFlight.add(targetId)
    this.#adoptionAborted.delete(targetId)
    const retryDelays = [0, 50, 150]
    let lastError = null
    try {
      for (let attempt = 0; attempt < retryDelays.length; attempt += 1) {
        if (retryDelays[attempt] > 0) await sleep(retryDelays[attempt])
        if (this.disposed || this.#adoptionAborted.has(targetId)) return
        if (this.#tabByTargetId(targetId)) return
        try {
          const tab = await Tab.attach(this, targetId)
          if (this.disposed || this.#adoptionAborted.has(targetId) || this.#tabByTargetId(targetId)) {
            void tab.close()
            return
          }
          if (typeof targetInfo.url === 'string' && targetInfo.url) tab.url = targetInfo.url
          if (typeof targetInfo.title === 'string' && targetInfo.title) tab.title = targetInfo.title
          // The navigation may have committed while the target was still being
          // attached: events for it were dropped, so read the page identity now.
          await tab.refreshIdentity()
          const buffered = this.#adoptionInfo.get(targetId)
          if (buffered?.url) tab.url = buffered.url
          if (buffered?.title) tab.title = buffered.title
          this.tabs.set(tab.id, tab)
          this.#wireTab(tab)
          tab.zoom = this.zoom
          await tab
            .setViewport(this.desiredViewport)
            .catch((error) => this.log('warn', `adopted tab viewport failed: ${String(error)}`))
          if (!this.tabs.has(tab.id)) return
          await this.activateTab(tab.id)
          this.log('info', `adopted page target ${targetId} (${tab.url || 'about:blank'})`)
          return
        } catch (error) {
          lastError = error
          this.log('debug', `adopt attempt ${attempt + 1} for ${targetId} failed: ${String(error)}`)
        }
      }
      this.log('warn', `could not adopt page target ${targetId}${lastError ? `: ${lastError.message}` : ''}`)
    } finally {
      this.#adoptionInFlight.delete(targetId)
      this.#adoptionAborted.delete(targetId)
      this.#adoptionInfo.delete(targetId)
    }
  }

  /** Create a tab owned by an engine command; suppress adoption meanwhile. */
  async #createOwnTab({ url = 'about:blank' } = {}) {
    this.#suppressAdoption += 1
    try {
      const tab = await Tab.create(this, { url })
      this.tabs.set(tab.id, tab)
      this.#wireTab(tab)
      return tab
    } finally {
      this.#suppressAdoption -= 1
    }
  }

  #onTargetInfo(targetInfo) {
    if (!targetInfo || targetInfo.type !== 'page') return
    const tab = this.#tabByTargetId(targetInfo.targetId)
    if (!tab) {
      if (this.#adoptionInFlight.has(targetInfo.targetId)) {
        this.#adoptionInfo.set(targetInfo.targetId, {
          url: typeof targetInfo.url === 'string' ? targetInfo.url : '',
          title: typeof targetInfo.title === 'string' ? targetInfo.title : '',
        })
      }
      return
    }
    let changed = false
    if (typeof targetInfo.title === 'string' && targetInfo.title !== tab.title) {
      tab.title = targetInfo.title
      changed = true
    }
    if (typeof targetInfo.url === 'string' && targetInfo.url && targetInfo.url !== tab.url) {
      tab.url = targetInfo.url
      changed = true
    }
    if (changed) this.#scheduleState()
  }

  #onTargetDestroyed(targetId) {
    const tab = this.#tabByTargetId(targetId)
    if (!tab) {
      // A target may vanish while its adoption (attach/retry) is in flight.
      if (this.#adoptionInFlight.has(targetId)) this.#adoptionAborted.add(targetId)
      return
    }
    this.tabs.delete(tab.id)
    if (this.popupTabId === tab.id) {
      this.popupTabId = ''
      this.popupSize = null
    }
    if (this.findState?.tabId === tab.id) this.#dropFind()
    if (this.dialog?.tab === tab) this.#clearDialog(tab)
    this.#clearFileChooser(tab, 'tab destroyed')
    this.#clearPermissionPrompt(tab, 'tab destroyed')
    if (this.activeId === tab.id) {
      this.activeId = this.tabs.keys().next().value || null
      const next = this.activeTab()
      if (next) {
        // A replacement active tab must not stay frozen.
        if (this.backgroundFrozen) void next.setLifecycleState('active')
        this.#syncTabToDesired(next)
          .then(() => next.activate())
          .then(() => this.#scheduleTabThrottle())
          .catch((error) => this.log('warn', `activate after tab close failed: ${String(error)}`))
      }
    }
    if (this.tabs.size === 0 && !this.disposed) {
      // The replacement tab is engine-owned: keep adoption from attaching it.
      this.#suppressAdoption += 1
      Tab.create(this, { url: 'about:blank' })
        .then(async (fresh) => {
          this.tabs.set(fresh.id, fresh)
          this.#wireTab(fresh)
          fresh.zoom = this.zoom
          await fresh.setViewport(this.desiredViewport)
          await this.activateTab(fresh.id)
        })
        .catch((error) => this.log('error', `create replacement tab failed: ${String(error)}`))
        .finally(() => {
          this.#suppressAdoption -= 1
        })
    }
    this.#scheduleState()
  }

  async open(url) {
    if (typeof url !== 'string' || !url.trim()) throw new Error('url is required')
    const tab = this.activeTab()
    if (!tab) throw new Error('no active tab')
    await tab.navigate(url.trim())
    this.#scheduleState()
  }

  async newTab(url = 'about:blank') {
    this.#stateSuppressed += 1
    try {
      const tab = await this.#createOwnTab({ url })
      tab.zoom = this.zoom
      await tab.setViewport(this.desiredViewport)
      await this.activateTab(tab.id)
      return tab.id
    } finally {
      this.#stateSuppressed -= 1
      this.#scheduleState()
    }
  }

  async closeTab(id) {
    const tab = this.tabs.get(id)
    if (!tab) throw new Error(`unknown tab: ${id}`)
    this.#clearFileChooser(tab, 'tab closed')
    this.#clearPermissionPrompt(tab, 'tab closed')
    const wasActive = id === this.activeId
    if (this.popupTabId === id) {
      this.popupTabId = ''
      this.popupSize = null
    }
    this.tabs.delete(id)
    await tab.close()
    if (this.findState?.tabId === id) this.#dropFind()
    if (this.dialog?.tab === tab) this.#clearDialog(tab)
    if (wasActive) {
      const next = this.tabs.keys().next().value
      if (next) await this.activateTab(next)
      else {
        this.activeId = null
        await this.newTab('about:blank')
      }
    }
    this.#scheduleState()
  }

  async activateTab(id) {
    const tab = this.tabs.get(id)
    if (!tab) throw new Error(`unknown tab: ${id}`)
    // The incoming active tab must never stay frozen.
    if (this.backgroundFrozen) await tab.setLifecycleState('active')
    if (this.activeId === id) {
      await this.#syncTabToDesired(tab)
      await tab.activate()
      return
    }
    if (this.popupTabId && this.popupTabId !== id) {
      this.popupTabId = ''
      this.popupSize = null
    }
    // Find state belongs to the active tab; switching tabs clears it and the
    // previous tab's page highlights.
    if (this.findState && this.findState.tabId !== id) {
      const previous = this.tabs.get(this.findState.tabId)
      this.#dropFind()
      if (previous && this.dialog?.tab !== previous) await previous.clearFindText()
    }
    // A background tab may still carry the viewport from a resize that happened
    // while another tab was active: size it before it starts its screencast.
    await this.#syncTabToDesired(tab)
    const current = this.activeTab()
    current?.deactivate()
    this.activeId = id
    await tab.activate()
    this.#scheduleTabThrottle()
    await this.#scheduleState()
    await this.#reHideOffscreen('tab activate')
  }

  async back() {
    await this.activeTab()?.back()
  }

  async forward() {
    await this.activeTab()?.forward()
  }

  async reload() {
    await this.activeTab()?.reload()
  }

  async stop() {
    await this.activeTab()?.stopLoading()
  }

  async resize({ width, height, dpr }) {
    this.desiredViewport = clampViewport({ ...this.desiredViewport, width, height, dpr })
    // Resize the real Chrome window first: the live screencast surface follows
    // the window content size, not the emulated device metrics. Give the window
    // resize a moment to reach the renderer before applying new metrics, so the
    // two do not race on engines that coalesce window events.
    if (await this.#syncWindowBounds()) await sleep(60)
    const active = this.activeTab()
    // Active first (panel responsiveness), then best-effort for background tabs.
    if (active) {
      await this.#syncTabToDesired(active).catch((error) =>
        this.log('warn', `viewport sync failed for the active tab: ${String(error)}`),
      )
    }
    const background = [...this.tabs.values()].filter((tab) => tab !== active)
    // Background tabs are best effort and must not block the resize response;
    // activateTab() also re-syncs them before they stream again.
    for (const tab of background) {
      void this.#syncTabToDesired(tab).catch((error) =>
        this.log('warn', `viewport sync failed for ${tab.id}: ${String(error)}`),
      )
    }
    await this.#reHideOffscreen('window resize')
    this.#scheduleState()
  }

  /**
   * Make one tab match the engine-wide desired viewport/zoom. Used on resize,
   * tab activation, adoption and tab creation so no tab keeps a stale size.
   */
  async #syncTabToDesired(tab) {
    if (!tab || tab.disposed) return
    // A background sync started for an older resize can finish after a newer one
    // and re-apply its stale metrics; re-check the engine-wide desired viewport
    // and converge (bounded so a busy tab cannot loop forever).
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (!tab || tab.disposed) return
      const desired = { ...this.desiredViewport }
      const current = tab.viewport
      if (current.width !== desired.width || current.height !== desired.height || current.dpr !== desired.dpr) {
        await tab.setViewport(desired)
      }
      if (tab.zoom !== this.zoom) await tab.setZoom(this.zoom)
      if (tab.disposed) return
      const latest = this.desiredViewport
      if (
        tab.viewport.width === latest.width &&
        tab.viewport.height === latest.height &&
        tab.viewport.dpr === latest.dpr &&
        tab.zoom === this.zoom
      ) {
        return
      }
    }
  }

  async dispatchInput(event) {
    const tab = this.activeTab()
    if (!tab) return { ok: true }
    try {
      await tab.dispatch(event)
      return { ok: true }
    } catch (error) {
      // Stale input is dropped rather than retried: the page was busy long
      // enough that the event is no longer meaningful (see README / risk report).
      if (!error?.dropped) throw error
      this.log('warn', `input dropped after ${INPUT_TIMEOUT_MS}ms: ${error.message}`)
      return { ok: false, dropped: true, error: 'input timeout' }
    }
  }

  /**
   * Append one JSON line per panel command to <profileDir>/command.log.
   * The only trace of who asked for what when a page appears "by itself".
   */
  traceCommand(type, body = {}) {
    const dir = this.options.profileDir ? resolve(this.options.profileDir) : ''
    if (!dir) return
    try {
      const file = join(dir, 'command.log')
      const info = statSync(file, { throwIfNoEntry: false })
      if (info && info.size > 256 * 1024) renameSync(file, file + '.1')
      appendFileSync(file, new Date().toISOString() + ' ' + String(type) + ' ' + JSON.stringify(body).slice(0, 400) + '\n')
    } catch {
      /* tracing must never break the engine */
    }
  }

  async evaluate(expression) {
    if (!this.options.allowEval) throw new Error('eval is disabled; start the engine with --allow-eval')
    const tab = this.activeTab()
    if (!tab) throw new Error('no active tab')
    return tab.evaluate(expression)
  }

  /** Synthesize a clipboard image paste in the active tab (docs/image-paste.md). */
  async pasteImage({ files } = {}) {
    const tab = this.activeTab()
    if (!tab) throw new Error('no active tab')
    const normalized = normalizePasteImageFiles(files)
    const result = await tab.pasteImage(normalized)
    this.log('info', `pasted ${result.files} image(s) into ${result.target}`)
    return { target: result.target, targetId: result.targetId || '', files: result.files, defaultPrevented: Boolean(result.defaultPrevented) }
  }

  // --- Find ---------------------------------------------------------------

  get currentFind() {
    return this.findState ? { query: this.findState.query, matches: this.findState.matches, activeMatch: this.findState.activeMatch } : null
  }

  /** Case-insensitive substring search in the active tab (M1 `find` command). */
  async find({ query, forward = true, findNext = false } = {}) {
    const tab = this.activeTab()
    if (!tab) throw new Error('no active tab')
    const needle = typeof query === 'string' ? query : ''
    if (!needle) {
      await this.stopFind()
      return { ...EMPTY_FIND }
    }
    if (this.dialog?.tab === tab) throw new Error('page is blocked by a JavaScript dialog')
    const previous = this.findState && this.findState.tabId === tab.id ? this.findState : null
    let index = 0
    if (previous && findNext && previous.query === needle) {
      index = previous.activeMatch - 1 + (forward === false ? -1 : 1)
    }
    const result = await tab.findText(needle, index)
    this.findState = { tabId: tab.id, query: needle, matches: result.matches, activeMatch: result.activeMatch }
    const payload = { query: needle, matches: result.matches, activeMatch: result.activeMatch }
    this.log('debug', `find "${needle}" -> ${payload.activeMatch}/${payload.matches} (${result.mode})`)
    this.emit('find', payload)
    return payload
  }

  /** Clear find state + page highlights; unknown search is a no-op (M1 `stopFind`). */
  async stopFind() {
    const target = this.tabs.get(this.findState?.tabId) || this.activeTab()
    const had = Boolean(this.findState)
    this.findState = null
    if (target) {
      if (this.dialog?.tab === target) {
        // The renderer is blocked by a dialog; clear the highlights right after
        // it is answered instead of stalling this command for the CDP timeout.
        target.findClearPending = true
      } else {
        target.findClearPending = false
        await target.clearFindText()
      }
    }
    if (had) this.emit('find', { ...EMPTY_FIND })
    return { ...EMPTY_FIND }
  }

  #dropFind() {
    if (!this.findState) return
    this.findState = null
    this.emit('find', { ...EMPTY_FIND })
  }

  // --- Zoom ---------------------------------------------------------------

  /** Set the emulated page zoom for every tab (M1 `zoom` command). */
  async setZoom(factor) {
    if (typeof factor !== 'number' || !Number.isFinite(factor)) throw new Error('factor must be a number')
    const next = clampZoom(factor)
    if (next === this.zoom) return next
    this.zoom = next
    await Promise.all(
      [...this.tabs.values()].map((tab) =>
        // #syncTabToDesired fixes a stale viewport first, then applies the zoom.
        this.#syncTabToDesired(tab).catch((error) => this.log('warn', `zoom failed for ${tab.id}: ${String(error)}`)),
      ),
    )
    this.emit('zoom', { factor: next })
    this.#scheduleState()
    return next
  }

  // --- JavaScript dialogs -------------------------------------------------

  /** Payload of the pending dialog for late SSE subscribers, or null. */
  get pendingDialog() {
    return this.dialog?.payload || null
  }

  #onTabDialog(tab, params) {
    const type = String(params?.type || 'alert')
    const payload = {
      pending: true,
      type,
      message: typeof params?.message === 'string' ? params.message : '',
      defaultPrompt: typeof params?.defaultPrompt === 'string' ? params.defaultPrompt : '',
      hasPrompt: type === 'prompt',
    }
    const previous = this.dialog
    this.dialog = { tab, params: { ...params }, payload }
    if (previous) {
      this.log('warn', `replacing pending ${previous.payload.type} dialog with a ${type} dialog`)
      previous.tab.handleJavaScriptDialog({ accept: false }).catch(() => {})
    }
    this.log('info', `JS dialog (${type}): ${payload.message.slice(0, 160)}`)
    this.emit('dialog', payload)
  }

  #clearDialog(tab) {
    if (!this.dialog) return
    if (tab && this.dialog.tab !== tab) return
    this.dialog = null
    this.emit('dialog', { pending: false })
  }

  #onTabNavigated(tab) {
    // A navigation destroys the page's pending file chooser / permission prompt.
    this.#clearFileChooser(tab, 'navigated')
    this.#clearPermissionPrompt(tab, 'navigated', { respond: true })
    if (this.findState?.tabId === tab.id) this.#dropFind()
    tab.findClearPending = false
    if (this.dialog?.tab === tab) {
      this.log('info', 'navigation cleared a pending JS dialog')
      this.#clearDialog(tab)
    }
  }

  /** Accept/dismiss the pending dialog (M1 `dialog` command). */
  async answerDialog({ action, promptText } = {}) {
    const kind = String(action || '')
    if (kind !== 'accept' && kind !== 'dismiss') {
      throw new Error(`unknown dialog action: ${kind || '(missing)'}`)
    }
    const pending = this.dialog
    if (!pending) throw new Error('no pending dialog')
    this.dialog = null
    try {
      await pending.tab.handleJavaScriptDialog({
        accept: kind === 'accept',
        promptText: promptText === undefined || promptText === null ? undefined : String(promptText),
      })
    } catch (error) {
      // The dialog can already be gone (navigation finished first); the panel
      // still needs the pending:false event, so only log the failure.
      this.log('warn', `answering a ${pending.payload.type} dialog failed: ${String(error)}`)
    }
    if (pending.tab.findClearPending) {
      // `stopFind` arrived while the renderer was blocked; finish the cleanup now.
      pending.tab.findClearPending = false
      await pending.tab.clearFindText().catch(() => {})
    }
    this.emit('dialog', { pending: false })
  }

  // --- Selection (M1c follow-up) ------------------------------------------

  /**
   * Select all content in the active tab (page, focused input or editable).
   * Returns `{ selection }` (the selected text, capped at 10000 chars).
   */
  async selectAll() {
    const tab = this.activeTab()
    if (!tab || tab.disposed) throw new Error('no active tab')
    if (this.dialog?.tab === tab) throw new Error('page is blocked by a JavaScript dialog')
    const result = await tab.selectAll()
    this.log('debug', `selectAll (${String(result.scope)}, ${String(result.selection).length} chars)`)
    return { selection: String(result.selection || '') }
  }

  // --- Cursor sync ---------------------------------------------------------

  /** Computed CSS cursor at a panel point (layout CSS; zoom handled by the tab). */
  async cursor({ x, y } = {}) {
    const tab = this.activeTab()
    if (!tab || tab.disposed) throw new Error('no active tab')
    if (this.dialog?.tab === tab) throw new Error('page is blocked by a JavaScript dialog')
    const pointX = Number(x)
    const pointY = Number(y)
    if (!Number.isFinite(pointX) || !Number.isFinite(pointY)) throw new Error('cursor requires numeric x and y')
    const cursor = await tab.cursorAt(pointX, pointY)
    return { cursor }
  }

  // --- Context menu info (M1c) --------------------------------------------

  /** Hit test the active tab for the panel's right-click menu. */
  async context({ x, y } = {}) {
    const tab = this.activeTab()
    if (!tab || tab.disposed) throw new Error('no active tab')
    if (this.dialog?.tab === tab) throw new Error('page is blocked by a JavaScript dialog')
    const pointX = Number(x)
    const pointY = Number(y)
    if (!Number.isFinite(pointX) || !Number.isFinite(pointY)) {
      throw new Error('context requires numeric x and y')
    }
    return tab.contextAt(pointX, pointY)
  }

  // --- Site permissions ----------------------------------------------------

  /** http(s) origin of the active tab, or throw (about/file/data are unsupported). */
  #activeOrigin(expectedOrigin) {
    const tab = this.activeTab()
    if (!tab || tab.disposed) throw new Error('no active tab')
    let parsed
    try {
      parsed = new URL(String(tab.url || ''))
    } catch {
      throw new Error('active tab has no http(s) origin')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('active tab has no http(s) origin')
    }
    if (expectedOrigin && parsed.origin !== expectedOrigin) throw new Error('The active site changed. Try again on the current page.')
    return { tab, origin: parsed.origin }
  }

  /**
   * Site permissions: get the active origin's states, set one permission to
   * granted/denied/prompt, or reset all origin permissions.
   */
  async permissions({ action, name, setting, origin: expectedOrigin } = {}) {
    const mode = String(action || '')
    if (mode === 'get') {
      const { tab, origin } = this.#activeOrigin(expectedOrigin)
      const permissions = await tab.permissionsQuery(PERMISSION_NAMES)
      return { origin, permissions }
    }
    if (mode === 'set') {
      const { origin } = this.#activeOrigin(expectedOrigin)
      const permissionName = String(name || '')
      if (!isKnownPermission(permissionName)) throw new Error(`unsupported permission name: ${permissionName}`)
      const permissionSetting = String(setting || '')
      if (!PERMISSION_SETTINGS.includes(permissionSetting)) {
        throw new Error('setting must be one of: granted, denied, prompt')
      }
      await this.#applyOriginPermission(origin, permissionName, permissionSetting)
      this.log('info', `permission ${permissionName}=${permissionSetting} for ${origin}`)
      return { origin }
    }
    if (mode === 'reset') {
      // Reset is browser-context wide, but the panel only offers it for the
      // active site, so require the same http(s) origin as get/set.
      this.#activeOrigin()
      if (!this.cdp) throw new Error('engine is not started')
      await this.cdp.send('Browser.resetPermissions', {})
      this.log('info', 'all browser permissions reset')
      return {}
    }
    throw new Error('action must be one of: get, set, reset')
  }

  /** Apply one origin permission, falling back to the grant-only CDP command. */
  async #applyOriginPermission(origin, name, setting) {
    if (!this.cdp) throw new Error('engine is not started')
    try {
      await this.cdp.send('Browser.setPermission', { permission: { name }, setting, origin })
    } catch (error) {
      // Older Chrome builds may not support Browser.setPermission; the
        // grantPermissions fallback can only grant.
      const type = grantPermissionType(name)
      if (setting !== 'granted' || !type) {
        throw new Error(`cannot set ${name} to ${setting}: ${String(error?.message || error)}`)
      }
      await this.cdp.send('Browser.grantPermissions', { permissions: [type], origin })
      this.log('warn', `Browser.setPermission failed; ${setting} ${name} via grantPermissions`)
    }
  }

  // --- Page permission prompts ---------------------------------------------

  /** Payload of the pending page permission prompt, or null. */
  get pendingPermissionPrompt() {
    const pending = this.permissionPrompt
    if (!pending) return null
    return {
      type: 'permissionRequest',
      requestId: pending.requestId,
      tabId: pending.tab.id,
      kind: pending.kind,
      origin: pending.origin,
    }
  }

  #onTabPermissionBinding(tab, payload) {
    if (this.disposed || !tab || tab.disposed) return
    const parsed = parsePermissionPromptPayload(payload)
    if (!parsed) {
      this.log('debug', 'ignored malformed permission binding payload')
      return
    }
    const origin = originOf(tab.url)
    if (!origin) {
      // about:blank / data / chrome pages cannot be granted page permissions.
      void tab.respondPermissionRequest(parsed.bindingId, false).catch(() => {})
      this.log('debug', `permission request ignored for non-http(s) tab (${tab.url || 'blank'})`)
      return
    }
    // Single pending: a newer request supersedes the old one (which is denied
    // so its page promise never hangs).
    if (this.permissionPrompt) {
      this.#settlePermissionPrompt(this.permissionPrompt, false, 'superseded')
    }
    this.#permissionPromptCounter += 1
    const requestId = `pr-${this.#permissionPromptCounter}`
    const pending = {
      requestId,
      tab,
      bindingId: parsed.bindingId,
      kind: parsed.kind,
      origin,
    }
    this.permissionPrompt = pending
    this.#permissionPromptTimer = setTimeout(() => {
      this.#autoDenyPermissionPrompt('timeout')
    }, Number(this.options.permissionPromptTimeoutMs) || 30_000)
    this.#permissionPromptTimer.unref?.()
    this.log('info', `permission request ${requestId} (${parsed.kind}) for ${origin}`)
    this.emit('permissionRequest', this.pendingPermissionPrompt)
  }

  #settlePermissionPrompt(pending, allowed, reason) {
    if (!pending) return false
    if (this.permissionPrompt === pending) {
      this.permissionPrompt = null
      this.emit('permissionRequest', { requestId: pending.requestId, pending: false })
      if (this.#permissionPromptTimer) {
        clearTimeout(this.#permissionPromptTimer)
        this.#permissionPromptTimer = null
      }
    }
    this.log('info', `permission request ${pending.requestId} ${allowed ? 'allowed' : 'denied'} (${reason})`)
    void pending.tab.respondPermissionRequest(pending.bindingId, allowed).catch((error) => {
      this.log('debug', `permission respond failed: ${String(error?.message || error)}`)
    })
    return true
  }

  #autoDenyPermissionPrompt(reason) {
    const pending = this.permissionPrompt
    if (!pending) return false
    this.#settlePermissionPrompt(pending, false, reason)
    // A prompt the user never saw must not become a permanent "denied" grant:
    // reset the origin to "prompt" so the next attempt asks again instead of
    // silently failing with no dialog.
    for (const name of permissionNamesForKind(pending.kind)) {
      void this.#applyOriginPermission(pending.origin, name, 'prompt').catch(() => {})
    }
    this.log('warn', `permission request ${pending.requestId} auto-denied (${reason})`)
    return true
  }

  #clearPermissionPrompt(tab, reason, { respond = false } = {}) {
    const pending = this.permissionPrompt
    if (!pending) return false
    if (tab && pending.tab !== tab) return false
    if (respond) this.#settlePermissionPrompt(pending, false, reason)
    else {
      this.permissionPrompt = null
      this.emit('permissionRequest', { requestId: pending.requestId, pending: false })
      if (this.#permissionPromptTimer) {
        clearTimeout(this.#permissionPromptTimer)
        this.#permissionPromptTimer = null
      }
      this.log('debug', `permission request ${pending.requestId} cleared (${reason})`)
    }
    return true
  }

  /** Allow/deny the pending page permission prompt (SSE `permissionRequest`). */
  async permissionPromptAction({ requestId, action } = {}) {
    const pending = this.permissionPrompt
    const id = String(requestId || '')
    if (!pending || !id || pending.requestId !== id) {
      throw new Error('unknown or expired permission request')
    }
    const mode = String(action || '')
    if (mode !== 'allow' && mode !== 'deny') throw new Error('action must be "allow" or "deny"')
    const names = permissionNamesForKind(pending.kind)
    if (names.length === 0) throw new Error(`unsupported permission kind: ${pending.kind}`)
    const setting = mode === 'allow' ? 'granted' : 'denied'
    if (!this.cdp) throw new Error('engine is not started')
    try {
      for (const name of names) await this.#applyOriginPermission(pending.origin, name, setting)
    } catch (error) {
      this.#settlePermissionPrompt(pending, false, 'permission update failed')
      throw error
    }
    this.#settlePermissionPrompt(pending, mode === 'allow', mode)
    return { ok: true }
  }

  // --- File chooser (file upload) -----------------------------------------

  /** Payload of the pending intercepted file chooser, or null (until resolved). */
  get pendingFileChooser() {
    const pending = this.fileChooser
    if (!pending || !pending.resolved) return null
    return {
      type: 'fileChooser',
      requestId: pending.requestId,
      tabId: pending.tab.id,
      mode: pending.mode,
      directory: Boolean(pending.directory),
    }
  }

  /** `webkitdirectory` / `directory` inputs upload a folder instead of files. */
  #fileChooserNodeIsDirectory(node) {
    const attributes = Array.isArray(node?.attributes) ? node.attributes : []
    for (let index = 0; index + 1 < attributes.length; index += 2) {
      const name = String(attributes[index] || '').toLowerCase()
      if (name === 'webkitdirectory' || name === 'directory') return true
    }
    return false
  }

  #onTabFileChooser(tab, params) {
    if (this.disposed || !tab || tab.disposed) return
    this.#fileChooserCounter += 1
    const requestId = `fc-${this.#fileChooserCounter}`
    const mode = String(params?.mode || 'selectSingle')
    const pending = {
      requestId,
      tab,
      backendNodeId: params?.backendNodeId,
      frameId: params?.frameId || '',
      mode,
      directory: false,
      resolved: false,
    }
    // The backendNodeId stays engine-side: the panel only receives `directory`.
    // DOM.describeNode is async, so the event is emitted after the lookup; an
    // older lookup that resolves after a newer chooser must not clobber it.
    this.fileChooser = pending
    this.log('info', `file chooser ${requestId} (${mode})`)
    void this.#describeFileChooser(pending)
  }

  async #describeFileChooser(pending) {
    let directory = false
    try {
      const node = await pending.tab.describeFileInput(pending.backendNodeId)
      directory = this.#fileChooserNodeIsDirectory(node)
    } catch (error) {
      // Frame/tab may have gone away; still let the panel answer the chooser.
      this.log('debug', `file chooser describe failed: ${String(error?.message || error)}`)
    }
    if (this.disposed || this.fileChooser !== pending) return
    pending.directory = directory
    pending.resolved = true
    this.log('debug', `file chooser ${pending.requestId} directory=${directory}`)
    this.emit('fileChooser', this.pendingFileChooser)
  }

  #clearFileChooser(tab, reason) {
    const pending = this.fileChooser
    if (!pending) return false
    if (tab && pending.tab !== tab) return false
    this.fileChooser = null
    this.log('debug', `file chooser ${pending.requestId} cleared (${reason})`)
    return true
  }

  /** Server orphan fallback: no panel attached for too long -> cancel. */
  async cancelPendingFileChooser(reason = 'no panel attached') {
    const pending = this.fileChooser
    if (!pending) return false
    this.#clearFileChooser(null, reason)
    await pending.tab.rearmFileChooser().catch(() => {})
    this.log('warn', `file chooser ${pending.requestId} auto-cancelled (${reason})`)
    return true
  }

  /**
   * Accept (feed host paths to the intercepted input) or cancel the pending
   * file chooser. `files` are absolute host paths; they are validated first.
   */
  async fileChooserAction({ requestId, action, files } = {}) {
    const pending = this.fileChooser
    const id = String(requestId || '')
    if (!pending || !id || pending.requestId !== id) {
      throw new Error('unknown or expired file chooser request')
    }
    const name = String(action || '')
    if (name !== 'accept' && name !== 'cancel') throw new Error('action must be "accept" or "cancel"')
    if (name === 'cancel') {
      this.#clearFileChooser(null, 'cancelled by panel')
      await pending.tab.rearmFileChooser().catch(() => {})
      return { ok: true }
    }
    const list = Array.isArray(files) ? files : []
    if (list.length === 0) throw new Error('accept requires a non-empty files array')
    if (list.length > 50) throw new Error('at most 50 files are allowed')
    const resolved = []
    for (const item of list) {
      const value = typeof item === 'string' ? item : ''
      if (!value || !isAbsolute(value)) throw new Error(`file path must be absolute and non-empty: ${String(item)}`)
      let info
      try {
        info = await stat(value)
      } catch {
        throw new Error(`file does not exist: ${value}`)
      }
      // Chrome accepts a directory path here for <input webkitdirectory> and
      // expands it into the folder's files (docs/file-upload.md). Normal file
      // inputs also accept regular files.
      if (!info.isFile() && !info.isDirectory()) throw new Error(`not a file or directory: ${value}`)
      resolved.push(value)
    }
    if (pending.tab.disposed) throw new Error('the file chooser tab is gone')
    await pending.tab.setFileInputFiles(resolved, pending.backendNodeId)
    this.#clearFileChooser(null, 'accepted')
    await pending.tab.rearmFileChooser().catch(() => {})
    return { ok: true }
  }

  // --- Selection (shortcut copy) ------------------------------------------

  /**
   * Run a platform editing command (copy/cut/paste) on the focused page.
   *
   * Headless Chrome services the renderer's copy/cut out of its own clipboard, so
   * whatever the user selects in the panel never reaches the system clipboard and
   * Cmd+C looks broken. Mirror the selection through the OS clipboard as well
   * (docs/clipboard.md): read it before the command runs, because cut deletes it.
   */
  async edit({ action } = {}) {
    const tab = this.activeTab()
    if (!tab || tab.disposed) throw new Error('no active tab')
    if (this.dialog?.tab === tab) throw new Error('page is blocked by a JavaScript dialog')
    const name = String(action || '')
    const mirrors = name === 'copy' || name === 'cut'
    const selection = mirrors ? String((await tab.selection()) || '').slice(0, 10_000) : ''
    await tab.edit(name)
    const copied = selection ? writeClipboardText(selection) : false
    return { action: name, selection, copied }
  }

  /**
   * Cmd/Ctrl+X: cut when the focused element is editable; static page text
   * cannot be deleted by the browser, so report cut:false and let the panel
   * copy it instead.
   */
  async cut() {
    const tab = this.activeTab()
    if (!tab || tab.disposed) throw new Error('no active tab')
    if (this.dialog?.tab === tab) throw new Error('page is blocked by a JavaScript dialog')
    const selection = String((await tab.selection()) || '').slice(0, 10_000)
    if (!selection) return { cut: false, selection: '' }
    if (!(await tab.focusedEditable())) return { cut: false, selection }
    await tab.edit('cut')
    const after = String((await tab.selection()) || '')
    const copied = writeClipboardText(selection)
    return { cut: after.length === 0, selection, copied }
  }

  /** Copy explicit text to the OS clipboard (headless-safe). */
  async copyText({ text } = {}) {
    const value = String(text == null ? '' : text).slice(0, 100_000)
    return { copied: Boolean(value) && writeClipboardText(value), length: value.length }
  }

  /** Paste OS clipboard text into the focused editable in the active tab. */
  async pasteClipboard() {
    const text = readClipboardText()
    if (!text) return { pasted: false, text: '' }
    await this.dispatchInput({ kind: 'text', text })
    return { pasted: true, text }
  }

  /** Current page/field selection text (≤10000 chars) for Cmd/Ctrl+C. */
  async selection() {
    const tab = this.activeTab()
    if (!tab || tab.disposed) throw new Error('no active tab')
    if (this.dialog?.tab === tab) throw new Error('page is blocked by a JavaScript dialog')
    const text = await tab.selection()
    return { selection: String(text || '').slice(0, 10_000) }
  }

  // --- IME caret (C1 follow-up) ------------------------------------------

  /**
   * Position of the active tab's focused editable element (layout CSS px).
   * Returns `{ editable: false }` when nothing editable is focused.
   */
  async caret() {
    const tab = this.activeTab()
    if (!tab || tab.disposed) throw new Error('no active tab')
    if (this.dialog?.tab === tab) throw new Error('page is blocked by a JavaScript dialog')
    return tab.caret()
  }

  // --- Downloads / print (M1b) -------------------------------------------

  /** Recent download records (oldest first, max 50). */
  currentDownloads() {
    return this.downloads?.list() || []
  }

  /**
   * TLS leaf certificate details for the active tab's https URL (P1.4).
   * Only a TLS handshake is performed: no HTTP request/cookies are sent.
   */
  async certificate(expectedOrigin) {
    const { tab } = this.#activeOrigin(expectedOrigin)
    let parsed
    try {
      parsed = new URL(String(tab.url || ''))
    } catch {
      throw new Error('active tab has no valid URL')
    }
    if (parsed.protocol !== 'https:') throw new Error('certificate details are only available for https URLs')
    const host = parsed.hostname.replace(/^\[|\]$/g, '')
    const port = Number(parsed.port) || 443
    try {
      const cert = await readLeafCertificate({ host, port, servername: host })
      return { url: parsed.href, host, port, ...cert }
    } catch (error) {
      const failure = new Error(`certificate lookup failed: ${String(error?.message || error)}`)
      failure.httpStatus = 500
      throw failure
    }
  }

  /** Cookies for an absolute URL via the active page's Network domain. */
  async #cookiesForUrl(url, tab) {
    if (!this.cdp || !tab || tab.disposed) return []
    try {
      await this.cdp.send('Network.enable', {}, tab.sessionId, 3000).catch(() => {})
      const result = await this.cdp.send('Network.getCookies', { urls: [url] }, tab.sessionId, 4000)
      return Array.isArray(result?.cookies) ? result.cookies : []
    } catch {
      return []
    }
  }

  /**
   * Save an http(s) URL to the download directory (docs/save-protocol.md):
   * cookies/Referer/UA from Chrome, Content-Disposition/URL/content-type
   * filename, unique path, 0600, registered as a completed download.
   */
  async saveUrl({ url } = {}) {
    const fail = (message, httpStatus = 400) => {
      const error = new Error(message)
      error.httpStatus = httpStatus
      return error
    }
    let parsed
    try {
      parsed = new URL(String(url || ''))
    } catch {
      throw fail('url must be a valid absolute URL')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw fail('only http and https URLs can be saved')
    }
    const tab = this.activeTab()
    if (!tab || tab.disposed) throw fail('no active tab')
    const referer = /^https?:/i.test(String(tab.url || '')) ? tab.url : ''
    const cookies = await this.#cookiesForUrl(parsed.href, tab)
    const headers = {
      'user-agent': this.version?.userAgent || this.chromeVersion || 'Chrome',
      accept: '*/*',
    }
    if (referer) headers.referer = referer
    const cookie = cookieHeaderFor(cookies)
    if (cookie) headers.cookie = cookie
    let response
    try {
      response = await fetch(parsed.href, { headers, redirect: 'follow', signal: AbortSignal.timeout(120_000) })
    } catch (error) {
      throw fail(`save failed: ${String(error?.message || error)}`, 500)
    }
    if (!response.ok) {
      throw fail(`save failed: HTTP ${response.status}`, response.status >= 500 ? 500 : 400)
    }
    const dir = this.downloadsDirPath || resolve(this.options.downloadsDir || join(this.options.profileDir, 'downloads'))
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const temp = join(dir, `.save-${process.pid}-${randomBytes(6).toString('hex')}.part`)
    const handle = await open(temp, 'w', 0o600)
    let received = 0
    try {
      const reader = response.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        const buffer = Buffer.from(value)
        received += buffer.length
        if (received > SAVE_MAX_BYTES) {
          await reader.cancel().catch(() => {})
          throw fail('file is too large to save (max 512MB)', 500)
        }
        await handle.write(buffer)
      }
    } catch (error) {
      await handle.close().catch(() => {})
      await rm(temp, { force: true }).catch(() => {})
      if (error?.httpStatus) throw error
      throw fail(`save failed: ${String(error?.message || error)}`, 500)
    }
    await handle.close().catch(() => {})
    let target
    try {
      const filename = chooseSaveFilename({
        contentDisposition: response.headers.get('content-disposition') || '',
        url: response.url || parsed.href,
        contentType: response.headers.get('content-type') || '',
      })
      target = uniqueFilePath(dir, filename)
      await rename(temp, target)
      await chmod(target, 0o600).catch(() => {})
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {})
      throw fail(`save failed: ${String(error?.message || error)}`, 500)
    }
    if (!this.downloads) {
      await rm(target, { force: true }).catch(() => {})
      throw fail('download tracking is unavailable', 500)
    }
    const record = this.downloads.addCompleted({ filename: target.split('/').pop(), path: target, url: parsed.href, size: received })
    this.log('info', `saved ${record.filename} (${received} bytes)`)
    return { path: record.path, filename: record.filename, size: record.size, id: record.id }
  }

  /** Current download directory (settings / downloads view). */
  downloadsDirectory() {
    return this.downloadsDirPath || resolve(this.options.downloadsDir || join(this.options.profileDir, 'downloads'))
  }

  /** Pause one active download (Chrome cannot pause: transfer is cancelled and remembered). */
  async pauseDownload(id) {
    if (!this.downloads) throw new Error('downloads are not enabled')
    return this.downloads.pause(id)
  }

  /** Resume a paused download by fetching it again from the start. */
  async resumeDownload(id) {
    if (!this.downloads) throw new Error('downloads are not enabled')
    return this.downloads.resume(id)
  }

  /** Open one finished download with the OS default application. */
  async openDownload(id) {
    if (!this.downloads) throw new Error('downloads are not enabled')
    const record = this.downloads.get(id)
    if (!record) throw new Error('unknown download')
    const path = String(record.path || '')
    if (!path) throw new Error('this download has no file to open')
    try {
      await openFilePath(path, { enabled: this.options.reveal })
      return { path, opened: true }
    } catch (error) {
      // No associated application: at least show the file in its folder.
      await revealFilePath(path, { enabled: this.options.reveal })
      return { path, opened: false, revealed: true }
    }
  }

  /** Show one finished download in the OS file manager (selected when possible). */
  async revealDownload(id) {
    if (!this.downloads) throw new Error('downloads are not enabled')
    const record = this.downloads.get(id)
    if (!record) throw new Error('unknown download')
    const path = String(record.path || '')
    if (!path) throw new Error('this download has no file to reveal')
    await revealFilePath(path, { enabled: this.options.reveal })
    return { path }
  }

  /** Cancel + forget a download and delete its saved file. */
  async removeDownload(id) {
    if (!this.downloads) throw new Error('downloads are not enabled')
    return this.downloads.remove(id)
  }

  /** Move future downloads to another folder. */
  async setDownloadsDir(dir) {
    if (!this.downloads) throw new Error('downloads are not enabled')
    const result = await this.downloads.setDir(dir)
    this.downloadsDirPath = result.dir
    return result
  }

  /** Open the download directory in the platform file manager. */
  async revealDownloads() {
    const dir =
      this.downloadsDirPath || resolve(this.options.downloadsDir || join(this.options.profileDir, 'downloads'))
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    await revealDirectory(dir, { enabled: this.options.reveal })
    return dir
  }

  /**
   * Clear browser data for the Chrome-like settings page.
   *
   * - cookies: `Network.clearBrowserCookies` (browser-wide)
   * - cache: `Network.clearBrowserCache` (browser-wide)
   * - site: `Storage.clearDataForOrigin` for the active tab's origin
   */
  async clearData({ kinds } = {}) {
    if (!Array.isArray(kinds) || kinds.length === 0) throw new Error('kinds must be a non-empty array')
    const requested = []
    for (const kind of kinds) {
      const name = String(kind)
      if (!CLEAR_DATA_KINDS.includes(name)) throw new Error(`unknown clearData kind: ${name}`)
      if (!requested.includes(name)) requested.push(name)
    }
    if (!this.cdp) throw new Error('engine is not started')
    // Chrome exposes the Network/Storage clear methods on a page target session,
    // not on the browser target (browser-level dispatch answers "wasn't found").
    const tab = this.activeTab()
    if (!tab || tab.disposed) throw new Error('no active tab')
    // Resolve the site origin before clearing anything, so an invalid request
    // does not leave a half-cleared browser behind.
    let siteOrigin = ''
    if (requested.includes('site')) {
      siteOrigin = originOf(tab.url)
      if (!siteOrigin) throw new Error('no active site origin to clear')
    }
    const cleared = []
    if (requested.includes('cookies')) {
      await this.cdp.send('Network.clearBrowserCookies', {}, tab.sessionId)
      cleared.push('cookies')
    }
    if (requested.includes('cache')) {
      await this.cdp.send('Network.clearBrowserCache', {}, tab.sessionId)
      cleared.push('cache')
    }
    if (requested.includes('site')) {
      await this.cdp.send('Storage.clearDataForOrigin', { origin: siteOrigin, storageTypes: 'all' }, tab.sessionId)
      cleared.push('site')
    }
    this.log('info', `cleared browser data: ${cleared.join(', ')}`)
    return { cleared }
  }

  /** Open an http(s) URL in the system browser (panel "open in Chrome"). */
  async openExternal({ url } = {}) {
    const value = String(url ?? '')
    let parsed
    try {
      parsed = new URL(value)
    } catch {
      throw new Error('openExternal requires an absolute http(s) URL')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('openExternal only allows http and https URLs')
    }
    // `--no-reveal` is the engine's tests/CI switch for not launching external
    // applications (same flag the download reveal uses).
    await openExternalUrl(parsed.href, { enabled: this.options.reveal })
    this.log('info', `opened ${parsed.protocol}//${parsed.host} in the system browser`)
  }

  /** Reveal the profile or download directory in the platform file manager. */
  async openPath({ target } = {}) {
    const name = String(target || '')
    if (!OPEN_PATH_TARGETS.has(name)) throw new Error('target must be "profile" or "downloads"')
    const profileDir = this.options.profileDir ? resolve(this.options.profileDir) : ''
    if (name === 'profile' && !profileDir) throw new Error('profile directory is not configured')
    const dir =
      name === 'profile'
        ? profileDir
        : this.downloadsDirPath || resolve(this.options.downloadsDir || join(profileDir, 'downloads'))
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    await revealDirectory(dir, { enabled: this.options.reveal })
    return dir
  }

  /** Print the active tab to a timestamped PDF in the download directory. */
  async printPage(options = {}) {
    let normalized
    try {
      normalized = normalizePrintOptions(options)
    } catch (error) {
      this.emit('print', { state: 'failed', path: '', error: String(error?.message || error) })
      throw error
    }
    const tab = this.activeTab()
    const fail = (message) => {
      this.emit('print', {
        state: 'failed',
        path: '',
        error: message,
        paper: normalized.paper,
        landscape: normalized.landscape,
        margins: normalized.margins,
        printBackground: normalized.printBackground,
        preferCSSPageSize: normalized.preferCSSPageSize,
      })
      return new Error(message)
    }
    if (!tab || tab.disposed) throw fail('no active tab to print')
    if (!tab.url || tab.url === 'about:blank') throw fail('nothing to print on about:blank')
    let pdf
    try {
      pdf = await tab.printToPDF({
        printBackground: normalized.printBackground,
        landscape: normalized.landscape,
        paperWidth: normalized.paperWidth,
        paperHeight: normalized.paperHeight,
        marginInches: normalized.marginInches,
        preferCSSPageSize: normalized.preferCSSPageSize,
      })
    } catch (error) {
      throw fail(`print failed: ${String(error?.message || error)}`)
    }
    if (!pdf || pdf.length === 0) throw fail('print produced an empty PDF')
    const dir =
      this.downloadsDirPath || resolve(this.options.downloadsDir || join(this.options.profileDir, 'downloads'))
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const target = uniqueFilePath(dir, `page-${timestampSlug()}.pdf`)
    await writeFile(target, pdf, { mode: 0o600 })
    const result = {
      path: target,
      paper: normalized.paper,
      landscape: normalized.landscape,
      margins: normalized.margins,
      printBackground: normalized.printBackground,
      preferCSSPageSize: normalized.preferCSSPageSize,
    }
    this.emit('print', { state: 'completed', ...result })
    return result
  }

  async dispose() {
    if (this.disposed) return
    await this.#showChromeWindow('engine dispose')
    await this.#flushSession().catch(() => {})
    this.disposed = true
    this.started = false
    this.dialog = null
    this.findState = null
    if (this.#stateTimer) {
      clearTimeout(this.#stateTimer)
      this.#stateTimer = null
    }
    if (this.#titleTimer) {
      clearInterval(this.#titleTimer)
      this.#titleTimer = null
    }
    for (const tab of this.tabs.values()) {
      tab.disposed = true
      tab.stopScreencast()
    }
    this.tabs.clear()
    if (this.cdp && !this.exited) {
      await Promise.race([
        this.cdp.send('Browser.close', {}, undefined, 1500).catch(() => {}),
        sleep(1600),
      ])
    }
    this.cdp?.close()
    if (this.child && !this.exited) {
      this.child.kill('SIGTERM')
      await Promise.race([
        new Promise((resolve) => this.child.once('exit', resolve)),
        sleep(1500),
      ])
      if (!this.exited) this.child.kill('SIGKILL')
    }
  }
}
