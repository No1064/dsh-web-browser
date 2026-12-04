// One Chrome tab driven through a flat CDP session.
//
// A tab owns its viewport, screencast stream and navigation state. Only the
// active tab runs a screencast, so background tabs cost no encode/render work.
import { EventEmitter } from 'node:events'
import { platform } from 'node:os'
import { caretExpression, normalizeCaretResult } from './caret.js'
import { faviconExpression, normalizeFavicon } from './favicon.js'
import { permissionPromptScript } from './permission-prompt.js'
import { normalizePermissions, permissionsExpression } from './permissions.js'
import { contextExpression, normalizeContextResult } from './context.js'
import { cursorExpression, normalizeCursor } from './cursor.js'
import { clearFindExpression, findExpression, normalizeFindResult } from './find.js'
import { dispatchInput } from './input.js'
import { buildPasteImageExpression } from './paste-image.js'

let tabCounter = 0

// After a device-metrics change Chrome's browser-side input pipeline can still
// map mouse coordinates with the previous scale for a few frames: a click that
// arrives immediately after a resize/zoom would land at the wrong spot. Pointer
// input is therefore held back until either one correctly-sized screencast frame
// proved the renderer committed the new surface, or a short fallback timeout
// fired. A minimum window covers the rare case where an in-flight pre-change
// frame satisfies the size check first (zoom keeps the physical frame size).
/** Hover moves that take longer than this are stale; drop them early. */
export const HOVER_INPUT_TIMEOUT_MS = 400
/**
 * Device pixels per second the panel can decode+draw comfortably. The frame rate
 * is derived from it so a large Retina window streams sharp at a lower rate and a
 * small one runs at full speed.
 */
export const FRAME_PIXEL_BUDGET = 360e6
export const METRICS_SETTLE_MIN_MS = 40
export const METRICS_SETTLE_FALLBACK_MS = 100
// After a viewport/zoom/window change the first few live frames are decoded and
// size-checked; once this many consecutive frames match, validation is cached
// and the per-frame base64 decode + JPEG header scan is skipped entirely.
export const FRAME_VALIDATE_STREAK = 3
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Read the pixel dimensions out of a JPEG buffer (SOF marker). */
export function jpegSize(buffer) {
  let index = 2
  while (index < buffer.length - 9) {
    if (buffer[index] !== 0xff) {
      index += 1
      continue
    }
    const marker = buffer[index + 1]
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      index += 2
      continue
    }
    const length = buffer.readUInt16BE(index + 2)
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { width: buffer.readUInt16BE(index + 7), height: buffer.readUInt16BE(index + 5) }
    }
    index += 2 + length
  }
  return null
}

/** Expected screenshot pixel size for a base viewport at a zoom factor. */
export function expectedFrameSize(viewport, zoom = 1) {
  const factor = zoom > 0 ? zoom : 1
  return {
    width: Math.round(Math.round(viewport.width / factor) * viewport.dpr * factor),
    height: Math.round(Math.round(viewport.height / factor) * viewport.dpr * factor),
  }
}

export function clampViewport({ width, height, dpr }) {
  const w = Math.max(320, Math.min(4096, Math.round(Number(width) || 1280)))
  const h = Math.max(240, Math.min(4096, Math.round(Number(height) || 800)))
  const d = Math.max(1, Math.min(3, Number(dpr) || 1))
  return { width: w, height: h, dpr: d }
}

/** Zoom factors follow the panel protocol: 0.25x .. 5x. */
export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 5

export function clampZoom(factor) {
  const value = Number(factor)
  if (!Number.isFinite(value)) return 1
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))
}

export class Tab extends EventEmitter {
  #domEnabled = false
  #faviconUrl = ''
  #faviconCache = ''
  #metricsSettle = null
  #frameValidation = { key: '', valid: false, streak: 0 }
  #screencastGeneration = 0
  #droppedFrames = 0
  #viewportToken = 0
  #snapshotInFlight = false
  #snapshotQueued = null
  #snapshotTimer = null
  #pendingSnapshot = null
  #snapshotCounter = 0
  #lastSnapshotAt = 0

  constructor(engine, { cdp, targetId, sessionId, id }) {
    super()
    this.engine = engine
    this.cdp = cdp
    this.targetId = targetId
    this.sessionId = sessionId
    this.id = id || `tab-${++tabCounter}`
    this.url = 'about:blank'
    this.title = ''
    this.loading = false
    this.canGoBack = false
    this.canGoForward = false
    this.error = ''
    this.viewport = { width: 1280, height: 800, dpr: 2 }
    // Zoom is emulated by shrinking the layout viewport (CSS px) and raising the
    // device scale factor; `viewport` stays the size the panel draws into.
    this.zoom = 1
    this.metrics = null
    this.favicon = ''
    this.dialogParams = null
    // Set when highlights still have to be removed but the renderer is blocked
    // by a JavaScript dialog; cleared once the dialog is answered.
    this.findClearPending = false
    this.quality = 80
    this.maxFps = 60
    this.screencastOn = false
    // Stall watchdog: input arrived but no frame came back => the screencast died
    // (Chrome keeps the session "started" and sends nothing), so the panel would
    // freeze on the last frame forever. Restart it.
    this.lastFrameAt = 0
    this.lastInputAt = 0
    this.lastScreencastRestartAt = 0
    this.screencastWatchdog = 0
    this.seq = 0
    this.disposed = false
    this.unsubscribers = []
  }

  static async attach(engine, targetId, { id } = {}) {
    const { sessionId } = await engine.cdp.send('Target.attachToTarget', { targetId, flatten: true })
    const tab = new Tab(engine, { cdp: engine.cdp, targetId, sessionId, id })
    await tab.#init()
    return tab
  }

  static async create(engine, { url = 'about:blank', id } = {}) {
    const { targetId } = await engine.cdp.send('Target.createTarget', { url: 'about:blank' })
    const tab = await Tab.attach(engine, targetId, { id })
    if (url && url !== 'about:blank') await tab.navigate(url)
    return tab
  }

  async #init() {
    const { cdp, sessionId } = this
    const sub = (method, handler) => {
      this.unsubscribers.push(
        cdp.on(method, (params, eventSessionId) => {
          if (!this.disposed && eventSessionId === sessionId) handler(params)
        }),
      )
    }

    sub('Page.frameNavigated', (params) => {
      if (params.frame?.parentId) return
      this.url = params.frame.url || this.url
      this.dialogParams = null
      // New document (or reload): drop the previous icon until the new one is
      // extracted, so the tab never shows a stale favicon.
      this.#clearFavicon()
      // A new document context needs the permission-request binding again.
      void this.ensurePermissionBinding()
      const timer = setTimeout(() => this.refreshTitle().catch(() => {}), 150)
      timer.unref?.()
      const faviconTimer = setTimeout(() => this.refreshFavicon().catch(() => {}), 200)
      faviconTimer.unref?.()
      this.emit('navigated', { url: this.url })
      this.emit('state')
    })
    sub('Page.navigatedWithinDocument', (params) => {
      if (params.url && params.url !== this.url) {
        this.url = params.url
        this.#clearFavicon()
        const faviconTimer = setTimeout(() => this.refreshFavicon().catch(() => {}), 100)
        faviconTimer.unref?.()
      }
      this.emit('state')
    })
    sub('Page.frameStartedLoading', () => {
      this.loading = true
      this.emit('state')
    })
    sub('Page.frameStoppedLoading', () => {
      this.loading = false
      this.emit('state')
    })
    sub('Page.loadEventFired', () => {
      this.loading = false
      this.refreshHistory().catch(() => {})
      this.refreshTitle().catch(() => {})
      this.refreshFavicon().catch(() => {})
      this.emit('state')
    })
    sub('Page.screencastFrame', (params) => this.#onFrame(params))
    sub('Page.fileChooserOpened', (params) => this.emit('fileChooser', params))
    sub('Runtime.bindingCalled', (params) => {
      if (params?.name === '__dcpPermissionRequest' && typeof params.payload === 'string') {
        this.emit('permissionBinding', params.payload)
      }
    })
    sub('Page.javascriptDialogOpening', (params) => this.#onDialog(params))
    sub('Inspector.targetCrashed', () => {
      this.loading = false
      this.error = '页面崩溃'
      this.emit('state')
    })

    await cdp.send('Page.enable', {}, sessionId)
    await cdp.send('Page.setLifecycleEventsEnabled', { enabled: true }, sessionId)
    // Attaching over CDP flips Chromium's "automation controlled" flag, so the
    // page reads navigator.webdriver === true and risk controls (bilibili's
    // Geetest answered "server forbidden") refuse logins. There is no WebDriver
    // client here, so tell the page the truth before any script runs.
    await cdp.send('Emulation.setAutomationOverride', { enabled: false }, sessionId).catch(() => {})
    // A headless window reports document.hasFocus() === false, so Chrome never
    // blinks the text caret and :focus styling stays half applied. The panel is
    // the only place this page is shown, so emulate focus.
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId).catch(() => {})
    // The Emulation override is not enough on every build: Chromium keeps
    // navigator.webdriver true for as long as a CDP client is attached. There is
    // no WebDriver here, so report false to the page from the first script run.
    await cdp
      .send(
        'Page.addScriptToEvaluateOnNewDocument',
        { source: "try{Object.defineProperty(Navigator.prototype,'webdriver',{configurable:true,get:()=>false})}catch(e){}" },
        sessionId,
      )
      .catch(() => {})
    // Page permission prompts: expose the binding + install the getUserMedia /
    // Notification wrapper for every document (before the first navigation).
    await this.ensurePermissionBinding()
    await cdp
      .send('Page.addScriptToEvaluateOnNewDocument', { source: permissionPromptScript() }, sessionId)
      .catch((error) => this.engine?.log('warn', `permission prompt injection failed: ${String(error)}`))
    // Intercept file chooser dialogs so the panel can pick host paths (the
    // panel's "file upload" modal) and the engine feeds them to the input.
    await cdp
      .send('Page.setInterceptFileChooserDialog', { enabled: true }, sessionId)
      .catch((error) => this.engine?.log('warn', `file chooser intercept failed: ${String(error)}`))
    // UA / client hints must be in place before the first navigation this tab
    // makes (Tab.create attaches to about:blank first, then navigates).
    const userAgent = this.engine?.userAgentParams?.()
    if (userAgent) {
      await cdp
        .send('Emulation.setUserAgentOverride', userAgent, sessionId)
        .catch((error) => this.engine?.log('warn', `user agent override failed: ${String(error)}`))
    }
    await this.refreshHistory()
    // When we attach to an already-loading target (new-tab adoption) the
    // navigation/load events were emitted before Page.enable and never replay;
    // re-read the page identity shortly after so URL/title are not stale.
    const identityTimer = setTimeout(() => {
      this.refreshIdentity().catch(() => {})
      // Adopted targets may have finished loading before Page.enable, so the
      // load event will never replay: extract the favicon explicitly.
      this.refreshFavicon().catch(() => {})
    }, 500)
    identityTimer.unref?.()
  }

  state() {
    return {
      id: this.id,
      url: this.url,
      title: this.title,
      favicon: this.favicon,
      lifecycle: this.lifecycleState || 'active',
      loading: this.loading,
      canGoBack: this.canGoBack,
      canGoForward: this.canGoForward,
      error: this.error,
    }
  }

  /**
   * Re-read URL + title from the page. Navigation/load events can fire before a
   * tab attaches to an already-loading target (new-tab adoption), so the first
   * state must not stay stuck on about:blank.
   */
  #clearFavicon() {
    this.#faviconUrl = ''
    this.#faviconCache = ''
    if (this.favicon) {
      this.favicon = ''
      this.emit('state')
    }
  }

  /**
   * Extract the current document's favicon (cached per navigation URL). Only
   * http(s) and data:image URLs are accepted; failures keep the last icon.
   */
  async refreshFavicon() {
    if (this.disposed) return
    const pageUrl = this.url
    if (!pageUrl || pageUrl === 'about:blank' || pageUrl.startsWith('chrome://')) {
      this.#clearFavicon()
      return
    }
    if (this.#faviconUrl === pageUrl && this.#faviconCache) return
    let value = ''
    try {
      value = await this.evaluate(faviconExpression())
    } catch {
      return
    }
    if (this.disposed) return
    // A navigation happened while we were reading: its own refresh wins.
    if (this.url !== pageUrl) return
    const next = normalizeFavicon(value, pageUrl)
    this.#faviconUrl = pageUrl
    this.#faviconCache = next
    if (next !== this.favicon) {
      this.favicon = next
      this.emit('state')
    }
  }

  async refreshIdentity() {
    try {
      const value = await this.evaluate('({ href: location.href, title: document.title })')
      let changed = false
      if (typeof value?.href === 'string' && value.href && value.href !== this.url) {
        this.url = value.href
        changed = true
      }
      if (typeof value?.title === 'string' && value.title && value.title !== this.title) {
        this.title = value.title
        changed = true
      }
      if (changed) this.emit('state')
      if (!value?.title) {
        // Document may still be parsing when we attach mid-navigation; the
        // frameNavigated hook that normally refreshes the title was missed.
        const timer = setTimeout(() => this.refreshTitle().catch(() => {}), 250)
        timer.unref?.()
      }
    } catch {
      /* page not ready yet; later navigation events update the state */
    }
  }

  async refreshTitle() {
    try {
      const title = await this.evaluate('document.title')
      if (typeof title === 'string' && title && title !== this.title) {
        this.title = title
        this.emit('state')
      }
    } catch {
      /* title is best effort */
    }
  }

  async refreshHistory() {
    try {
      const { currentIndex, entries } = await this.cdp.send('Page.getNavigationHistory', {}, this.sessionId)
      this.canGoBack = currentIndex > 0
      this.canGoForward = currentIndex >= 0 && currentIndex < entries.length - 1
    } catch {
      /* history is best effort */
    }
  }

  async setViewport(viewport) {
    const next = clampViewport({ ...this.viewport, ...viewport })
    const token = ++this.#viewportToken
    this.viewport = next
    if (this.disposed) return
    // Drop a snapshot scheduled against the old size before changing metrics.
    this.#cancelSnapshotSchedule()
    // Chrome can lose the first metrics override right after a window resize;
    // apply-and-verify retries until the renderer reports the new viewport.
    await this.#applyMetricsAndWait()
    // A newer setViewport() may have been issued while the metrics command was
    // in flight; it owns the screencast restart/snapshot for the final size.
    if (token !== this.#viewportToken) return
    if (this.screencastOn) {
      // Await the stop before restarting: a start fired while Chrome still tears
      // down the old screencast can keep streaming the previous surface size.
      await this.stopScreencast()
      await this.startScreencast()
      // Fire and forget: the resize command must not wait for a screenshot.
      this.#requestSnapshot('viewport')
    }
  }

  /**
   * Schedule a snapshot after a short settle delay. Coalesces bursts (resize /
   * zoom / activate often happen back to back) and lets the new device metrics
   * take effect before Chrome takes the screenshot; capturing across a metrics
   * change can otherwise wedge Chrome's screenshot pipeline for seconds.
   */
  #requestSnapshot(reason = 'viewport', options = {}) {
    this.#pendingSnapshot = { reason, options }
    if (this.#snapshotTimer) return
    this.#snapshotTimer = setTimeout(() => {
      this.#snapshotTimer = null
      const pending = this.#pendingSnapshot
      this.#pendingSnapshot = null
      if (!pending) return
      void this.pushSnapshotFrame(pending.reason, pending.options).catch(() => {})
    }, 80)
    this.#snapshotTimer.unref?.()
  }

  #cancelSnapshotSchedule() {
    if (this.#snapshotTimer) {
      clearTimeout(this.#snapshotTimer)
      this.#snapshotTimer = null
    }
    this.#pendingSnapshot = null
  }

  /**
   * Force one full-viewport JPEG frame after a viewport/zoom change.
   *
   * `Page.startScreencast` only emits frames on damage, so a static page can
   * keep the panel on a stale (wrong-size) frame forever. `Page.captureScreenshot`
   * returns exactly viewport CSS x dpr pixels at the current emulation and is
   * emitted with a negative `seq` so it never enters the screencast-ack chain
   * (a panel `ack` for it is simply reported as not acked).
   *
   * Concurrent requests are coalesced (panel resize observers can fire in
   * bursts) and a blocked renderer (pending JS dialog) is skipped instead of
   * stalling on the CDP timeout.
   */
  async pushSnapshotFrame(reason = 'viewport', { force = false, attempt = 0 } = {}) {
    if (this.disposed || this.engine.activeTab() !== this) return
    if (this.#snapshotInFlight) {
      this.#pendingSnapshot = { reason, options: { force } }
      this.engine.log('debug', `snapshot deferred for ${reason}`)
      return
    }
    // Re-activating the tab that is already streaming does not need a second
    // snapshot within 150ms (e.g. activate right after a resize snapshot); a
    // freshly (re)started screencast always gets one (force, see activate()).
    if (!force && reason === 'activate' && Date.now() - this.#lastSnapshotAt < 150) return
    if (this.engine.dialog?.tab === this) return
    const requested = { ...this.viewport, zoom: this.zoom, token: this.#viewportToken }
    this.engine.log('debug', `snapshot capture for ${String(reason)} (${requested.width}x${requested.height}@${requested.zoom})`)
    this.#snapshotInFlight = true
    try {
      const result = await this.cdp
        .send(
          'Page.captureScreenshot',
          { format: 'jpeg', quality: this.quality, fromSurface: true, captureBeyondViewport: false, optimizeForSpeed: true },
          this.sessionId,
          2000,
        )
        .catch(() => null)
      if (this.disposed || this.engine.activeTab() !== this) return
      if (!result?.data) {
        this.engine.log('debug', `snapshot capture failed for ${String(reason)}`)
        if (attempt < 2 && !this.#pendingSnapshot) this.#requestSnapshot(reason, { force, attempt: attempt + 1 })
        return
      }
      // A viewport/zoom change while the screenshot was in flight makes this
      // frame stale (wrong size): a newer capture is queued right behind it.
      if (
        this.#viewportToken !== requested.token ||
        this.zoom !== requested.zoom
      ) {
        this.engine.log('debug', `dropping stale snapshot for ${reason}`)
        return
      }
      // Chrome can return an older raster size for a screenshot taken right
      // after a metrics change; only emit frames whose pixels really match the
      // current viewport (retry a couple of times after the compositor settles).
      const bytes = Buffer.from(String(result.data), 'base64')
      const actual = jpegSize(bytes)
      const expected = expectedFrameSize(this.viewport, this.zoom)
      const matches =
        actual &&
        Math.abs(actual.width - expected.width) <= 4 &&
        Math.abs(actual.height - expected.height) <= 4
      if (!matches) {
        this.engine.log(
          'debug',
          `snapshot ${reason} has stale pixels ${actual ? `${actual.width}x${actual.height}` : 'unknown'} (expected ${expected.width}x${expected.height})`,
        )
        if (attempt < 3 && !this.#pendingSnapshot) this.#requestSnapshot(reason, { force, attempt: attempt + 1 })
        return
      }
      this.#snapshotCounter += 1
      this.#lastSnapshotAt = Date.now()
      this.engine.log('debug', `snapshot frame after ${reason} (${this.viewport.width}x${this.viewport.height})`)
      this.emit('frame', {
        tabId: this.id,
        seq: -this.#snapshotCounter,
        width: this.viewport.width,
        height: this.viewport.height,
        data: String(result.data),
      })
    } finally {
      this.#snapshotInFlight = false
      if (this.#pendingSnapshot && !this.#snapshotTimer) {
        const pending = this.#pendingSnapshot
        this.#pendingSnapshot = null
        this.#requestSnapshot(pending.reason, pending.options)
      }
    }
  }

  /**
   * Change the emulated page zoom. The panel keeps sending sizes in base CSS
   * pixels (`viewport`); the effective layout viewport becomes
   * `viewport / zoom` with `dpr * zoom` device pixels per CSS pixel, which is
   * how a real browser zoom behaves. Input coordinates are translated back.
   */
  async setZoom(factor) {
    this.zoom = clampZoom(factor)
    if (this.disposed) return
    this.#cancelSnapshotSchedule()
    await this.#applyMetricsAndWait()
    this.#requestSnapshot('zoom')
  }

  /**
   * Wait until the renderer reports the emulated layout viewport. Chrome acks
   * `Emulation.setDeviceMetricsOverride` before the widget resize settles, so a
   * frame/click right after the command can still see the previous viewport
   * (and a screencast surface of the previous window size). Bounded so a busy
   * page can never stall resize/zoom for long.
   */
  async #applyMetricsAndWait() {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await this.#applyMetrics()
      if (await this.#waitForViewportApplied(attempt < 2 ? 180 : 500)) {
        // A metrics override issued while the renderer is busy (screenshot,
        // window resize, navigation) can be applied and then dropped again;
        // confirm after a short settle before declaring success.
        await sleep(35)
        if (await this.#waitForViewportApplied(200)) return true
      }
      this.engine?.log('debug', `viewport override was not picked up; retry ${attempt + 1}`)
    }
    return false
  }

  async #waitForViewportApplied(timeoutMs = 500) {
    if (this.disposed) return false
    const zoom = this.zoom > 0 ? this.zoom : 1
    const expectedWidth = Math.round(this.viewport.width / zoom)
    const expectedHeight = Math.round(this.viewport.height / zoom)
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (this.disposed || this.engine?.dialog?.tab === this) return false
      const value = await this.evaluate('[innerWidth, innerHeight]').catch(() => null)
      if (
        Array.isArray(value) &&
        Math.abs(Number(value[0]) - expectedWidth) <= 1 &&
        Math.abs(Number(value[1]) - expectedHeight) <= 1
      ) {
        return true
      }
      await sleep(15)
    }
    this.engine?.log('debug', `viewport did not settle to ${expectedWidth}x${expectedHeight} within ${timeoutMs}ms`)
    return false
  }

  async #applyMetrics() {
    const zoom = this.zoom > 0 ? this.zoom : 1
    const metrics = {
      width: Math.max(1, Math.round(this.viewport.width / zoom)),
      height: Math.max(1, Math.round(this.viewport.height / zoom)),
      deviceScaleFactor: Math.min(16, Math.max(0.1, this.viewport.dpr * zoom)),
      mobile: false,
    }
    this.metrics = metrics
    await this.cdp.send('Emulation.setDeviceMetricsOverride', metrics, this.sessionId)
    this.#armMetricsSettle()
  }

  /**
   * Pointer input issued right after a metrics change waits for this promise:
   * the first correctly-sized screencast frame (see #onFrame) releases it, with
   * a minimum window and a hard fallback timeout so input can never stall.
   */
  #armMetricsSettle() {
    this.#clearMetricsSettle()
    let resolve
    const promise = new Promise((resolvePromise) => {
      resolve = resolvePromise
    })
    const startedAt = Date.now()
    const timer = setTimeout(() => this.#finishMetricsSettle('timeout', startedAt), METRICS_SETTLE_FALLBACK_MS)
    timer.unref?.()
    this.#metricsSettle = { promise, resolve, timer, startedAt }
  }

  /** Called for every correctly-sized live frame with the current settle token. */
  #frameSettledMetrics(startedAt) {
    const settle = this.#metricsSettle
    if (!settle || settle.startedAt !== startedAt) return
    const remaining = METRICS_SETTLE_MIN_MS - (Date.now() - settle.startedAt)
    if (remaining > 0) {
      if (!settle.minTimer) {
        settle.minTimer = setTimeout(() => this.#finishMetricsSettle('frame+min', startedAt), remaining)
        settle.minTimer.unref?.()
      }
      return
    }
    this.#finishMetricsSettle('frame', startedAt)
  }

  #finishMetricsSettle(reason, startedAt) {
    const settle = this.#metricsSettle
    if (!settle || settle.startedAt !== startedAt) return
    this.#metricsSettle = null
    clearTimeout(settle.timer)
    if (settle.minTimer) clearTimeout(settle.minTimer)
    this.engine?.log('debug', `input settle released (${reason}, ${Date.now() - startedAt}ms)`)
    settle.resolve()
  }

  #clearMetricsSettle() {
    const settle = this.#metricsSettle
    this.#metricsSettle = null
    if (!settle) return
    clearTimeout(settle.timer)
    if (settle.minTimer) clearTimeout(settle.minTimer)
    settle.resolve()
  }

  async #waitForMetricsSettle() {
    const settle = this.#metricsSettle
    if (settle) await settle.promise
  }

  async startScreencast({ quality = this.quality, maxFps = this.maxFps } = {}) {
    if (this.disposed || this.screencastOn) return
    // Resolution buys sharpness, JPEG quality mostly buys transfer+decode cost.
    // 2x at q65 reads as sharp as 2x at q80 for text, but each frame is ~35%
    // smaller, which is what lets the panel hit a smooth frame rate.
    this.quality = Math.max(20, Math.min(65, Number(quality) || 65))
    // Pixel budget: the panel decodes AND draws every frame, so cost is
    // "pixels per frame x fps". Clarity comes from the resolution, smoothness from
    // the rate, so spend a fixed budget: a large window streams sharp at ~28fps, a
    // small one reaches 60. Retuning at runtime is NOT possible (see server.js
    // 'stream'), so this is decided when the screencast starts.
    const encodeScale = Math.min(Number(this.viewport?.dpr) || 1, Number(this.engine?.options?.streamDpr) || 2)
    const pixelsPerFrame = Math.max(
      1,
      Math.round(this.viewport.width * encodeScale) * Math.round(this.viewport.height * encodeScale),
    )
    const budgetedFps = Math.round(FRAME_PIXEL_BUDGET / pixelsPerFrame)
    this.maxFps = Math.min(Math.max(24, Math.min(60, Number(maxFps) || 60)), Math.max(24, Math.min(60, budgetedFps)))
    const everyNthFrame = this.maxFps >= 55 ? 1 : Math.max(1, Math.round(60 / this.maxFps))
    // Never stream above the configured cap: each frame costs the panel a full
    // decode, and a 1MB JPEG at 30fps saturates its renderer (UI stutter).
    const streamScale = this.streamScaleFor()
    this.engine.log(
      'info',
      'screencast start ' +
        Math.round(this.viewport.width * streamScale) +
        'x' +
        Math.round(this.viewport.height * streamScale) +
        ' q' + this.quality + ' fps' + this.maxFps +
        ' (viewport ' + this.viewport.width + 'x' + this.viewport.height + '@' + this.viewport.dpr + ', stream scale ' + streamScale + ')',
    )
    this.#armScreencastWatchdog()
    // Chrome may send the first frame before it replies to startScreencast.
    this.screencastOn = true
    const generation = ++this.#screencastGeneration
    this.#frameValidation = { key: '', valid: false, streak: 0 }
    try {
      await this.cdp.send(
        'Page.startScreencast',
        {
          format: 'jpeg',
          quality: this.quality,
          maxWidth: Math.round(this.viewport.width * streamScale),
          maxHeight: Math.round(this.viewport.height * streamScale),
          everyNthFrame,
        },
        this.sessionId,
      )
    } catch (error) {
      if (this.#screencastGeneration === generation) {
        this.screencastOn = false
      }
      this.engine.log('warn', `screencast start failed: ${String(error)}`)
    }
  }

  requestFrame() {
    this.#requestSnapshot('viewer recovery', { force: true })
  }

  stopScreencast() {
    this.#cancelSnapshotSchedule()
    if (!this.screencastOn) return Promise.resolve()
    this.screencastOn = false
    return this.cdp.send('Page.stopScreencast', {}, this.sessionId).catch(() => {})
  }

  /** Device pixels per CSS pixel used to encode the screencast. */
  streamScaleFor(viewport = this.viewport) {
    const dpr = Number(viewport?.dpr) || 1
    const cap = Number(this.engine?.options?.streamDpr) || 2
    return Math.max(1, Math.min(dpr, cap))
  }

  #armScreencastWatchdog() {
    if (this.screencastWatchdog || this.disposed) return
    this.lastFrameAt = Date.now()
    this.screencastWatchdog = setInterval(() => {
      if (this.disposed || !this.screencastOn) return
      const now = Date.now()
      // Only suspect a stall when the user just did something: a static page
      // legitimately produces no frames for minutes.
      const inputRecent = now - this.lastInputAt < 4000
      const frameMissing = now - this.lastFrameAt > 3000
      if (!inputRecent || !frameMissing) return
      if (now - this.lastScreencastRestartAt < 8000) return
      this.lastScreencastRestartAt = now
      this.lastFrameAt = now
      this.engine.log('warn', 'screencast stalled after input; restarting it')
      this.stopScreencast()
        .then(() => this.startScreencast({ quality: this.quality, maxFps: this.maxFps }))
        .catch(() => {})
    }, 1500)
    this.screencastWatchdog.unref?.()
  }

  #onFrame(params) {
    if (this.disposed) return
    this.lastFrameAt = Date.now()
    // Release Chrome immediately. The server and viewer hold only the latest
    // pending JPEG, so a slow decoder does not throttle the compositor.
    this.cdp.send('Page.screencastFrameAck', { sessionId: params.sessionId }, this.sessionId).catch(() => {})
    if (!this.screencastOn) return
    this.seq += 1
    // Defence in depth: the screencast surface is the Chrome window content, so
    // a window that was clamped / not resized yet streams frames with the wrong
    // pixel size (the panel would letterbox them). Never forward those; ask for
    // one correctly sized snapshot instead and let the next live frame through.
    // Compare against the engine-wide desired viewport (not this tab's possibly
    // stale one): right after a resize, frames from the old size must not leak
    // to the panel even though the tab metrics are still catching up.
    //
    // Performance: decoding the JPEG header costs a base64 decode + marker scan
    // on every frame. The expected size only changes with the viewport/zoom/
    // window surface, so validate the first FRAME_VALIDATE_STREAK frames of each
    // new surface key and then cache the result (steady state = zero decodes).
    const desired = this.engine?.desiredViewport || this.viewport
    const zoom = this.engine?.zoom || this.zoom
    // The screencast is encoded at the capped scale (--stream-dpr), not at the
    // window dpr. Comparing against the full dpr rejected every live frame and
    // left the panel on 2-3 snapshots per second (frozen picture, dead caret).
    const expected = expectedFrameSize({ ...desired, dpr: this.streamScaleFor(desired) }, zoom)
    const bounds = this.engine?.windowBounds
    const validationKey = `${expected.width}x${expected.height}|${Math.round(desired.width)}x${Math.round(desired.height)}@${Math.round(desired.dpr * 100)}|z${Math.round(zoom * 100)}|w${bounds?.width}x${bounds?.height}|g${this.#screencastGeneration}`
    let validation = this.#frameValidation
    if (validation.key !== validationKey) {
      validation = this.#frameValidation = { key: validationKey, valid: false, streak: 0 }
    }
    if (!validation.valid) {
      const actual = jpegSize(Buffer.from(String(params.data || ''), 'base64'))
      const matches =
        actual && Math.abs(actual.width - expected.width) <= 4 && Math.abs(actual.height - expected.height) <= 4
      if (!matches) {
        validation.streak = 0
        this.#droppedFrames += 1
        this.engine.log(
          'debug',
          `dropping live frame ${actual ? `${actual.width}x${actual.height}` : 'unknown'} (expected ${expected.width}x${expected.height})`,
        )
        if (!this.#snapshotTimer && Date.now() - this.#lastSnapshotAt > 500) this.#requestSnapshot('size-mismatch')
        return
      }
      validation.streak += 1
      if (validation.streak >= FRAME_VALIDATE_STREAK) {
        validation.valid = true
        this.engine.log('debug', `frame size validated (${validationKey}); skipping per-frame checks`)
      }
    }
    const settleToken = this.#metricsSettle?.startedAt
    if (settleToken !== undefined) this.#frameSettledMetrics(settleToken)
    this.emit('frame', {
      tabId: this.id,
      seq: this.seq,
      ackRequired: false,
      width: this.viewport.width,
      height: this.viewport.height,
      data: params.data,
    })
  }

  #onDialog(params) {
    // M1: dialogs are surfaced to the panel (engine emits `dialog`); nothing is
    // auto-accepted here. While a dialog is pending Chrome blocks the renderer.
    this.dialogParams = params
    this.emit('dialog', params)
  }

  /** Answer the currently open JavaScript dialog for this tab. */
  handleJavaScriptDialog({ accept = false, promptText } = {}) {
    const params = { accept: Boolean(accept) }
    if (params.accept && promptText !== undefined && promptText !== null) params.promptText = String(promptText)
    return this.cdp.send('Page.handleJavaScriptDialog', params, this.sessionId)
  }

  /** Search the page and highlight the active match; returns the engine payload. */
  async findText(query, index) {
    const value = await this.evaluate(findExpression(query, index))
    return normalizeFindResult(value)
  }

  /** Remove page-side highlights and search state (idempotent, best effort). */
  async clearFindText() {
    if (this.disposed) return
    try {
      await this.evaluate(clearFindExpression())
    } catch {
      /* tab navigated or renderer is blocked; the page is gone/restored anyway */
    }
  }

  async navigate(url) {
    if (this.disposed) return
    this.error = ''
    this.loading = true
    this.emit('state')
    const result = await this.cdp.send('Page.navigate', { url }, this.sessionId)
    if (result?.isDownload) {
      // The URL is an attachment: the browser starts a download and keeps the
      // current document. Chrome reports `net::ERR_ABORTED` here too (M1b).
      this.loading = false
      this.emit('state')
      return
    }
    if (result?.errorText) {
      this.loading = false
      // ERR_ABORTED usually means a newer navigation superseded this one (double
      // click on a shortcut, tab activated elsewhere) or the URL became a
      // download. It is not a page error; let the next navigation decide.
      if (String(result.errorText).includes('ERR_ABORTED')) {
        this.emit('state')
        return
      }
      this.error = result.errorText
      this.emit('state')
      throw new Error(result.errorText)
    }
  }

  async go(delta) {
    const history = await this.cdp
      .send('Page.getNavigationHistory', {}, this.sessionId)
      .catch(() => null)
    if (!history) return
    const target = history.entries[history.currentIndex + delta]
    if (!target) return
    await this.cdp.send('Page.navigateToHistoryEntry', { entryId: target.id }, this.sessionId)
  }

  back() {
    return this.go(-1)
  }

  forward() {
    return this.go(1)
  }

  reload() {
    return this.cdp.send('Page.reload', { ignoreCache: false }, this.sessionId)
  }

  stopLoading() {
    return this.cdp.send('Page.stopLoading', {}, this.sessionId)
  }

  /**
   * Hit test for the panel's right-click menu (M1c `context` command).
   * `x`/`y` are panel viewport CSS pixels; zoom is converted to layout pixels.
   */
  async contextAt(x, y) {
    const zoom = this.zoom > 0 ? this.zoom : 1
    const value = await this.evaluate(contextExpression((Number(x) || 0) / zoom, (Number(y) || 0) / zoom))
    return normalizeContextResult(value)
  }

  /**
   * Current selection text for Cmd/Ctrl+C. Falls back to the focused
   * input/textarea's selected value because window.getSelection() does not cover
   * field selections.
   */
  async selection() {
    if (this.disposed) throw new Error('tab is closed')
    const value = await this.evaluate(`(() => {
      const active = document.activeElement
      if (
        active &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') &&
        !active.disabled &&
        !active.readOnly &&
        typeof active.selectionStart === 'number' &&
        typeof active.selectionEnd === 'number' &&
        active.selectionEnd > active.selectionStart
      ) {
        return String(active.value || '').slice(active.selectionStart, active.selectionEnd)
      }
      const selection = window.getSelection()
      return selection ? String(selection.toString() || '') : ''
    })()`)
    return typeof value === 'string' ? value : ''
  }

  /** True when the focused element accepts text edits. */
  async focusedEditable() {
    if (this.disposed) throw new Error('tab is closed')
    const value = await this.evaluate(`(() => {
      const active = document.activeElement
      if (!active) return false
      if (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') {
        return !active.disabled && !active.readOnly
      }
      return Boolean(active.isContentEditable)
    })()`)
    return value === true
  }

  /** Re-enable file chooser interception (after accept/cancel). */
  async rearmFileChooser() {
    if (this.disposed) return
    await this.cdp
      .send('Page.setInterceptFileChooserDialog', { enabled: true }, this.sessionId)
      .catch((error) => this.engine?.log('warn', `file chooser rearm failed: ${String(error)}`))
  }

  /** Describe an intercepted file input node (attributes are engine-internal). */
  async describeFileInput(backendNodeId) {
    if (this.disposed) throw new Error('tab is closed')
    if (!this.#domEnabled) {
      await this.cdp.send('DOM.enable', {}, this.sessionId)
      this.#domEnabled = true
    }
    const result = await this.cdp.send('DOM.describeNode', { backendNodeId, depth: 0 }, this.sessionId)
    return result?.node || null
  }

  /** Feed host file paths into the intercepted file input. */
  async setFileInputFiles(files, backendNodeId) {
    if (this.disposed) throw new Error('tab is closed')
    if (!this.#domEnabled) {
      await this.cdp.send('DOM.enable', {}, this.sessionId)
      this.#domEnabled = true
    }
    await this.cdp.send('DOM.setFileInputFiles', { files, backendNodeId }, this.sessionId)
  }

  /** Apply (or clear, with `params == null`) the engine UA/client-hints mode. */
  async setUserAgent(params) {
    if (this.disposed) return
    await this.cdp.send('Emulation.setUserAgentOverride', params || { userAgent: '' }, this.sessionId)
  }

  /** Freeze/unfreeze a background tab (Page.setWebLifecycleState). */
  async setLifecycleState(state) {
    if (this.disposed) return false
    const value = String(state || '')
    if (value !== 'frozen' && value !== 'active') throw new Error('lifecycle state must be "frozen" or "active"')
    try {
      await this.cdp.send('Page.setWebLifecycleState', { state: value }, this.sessionId)
      this.lifecycleState = value
      return true
    } catch (error) {
      this.engine?.log('debug', `lifecycle state ${value} failed: ${String(error?.message || error)}`)
      return false
    }
  }

  /**
   * Synthesize an OS file drag into the page at CSS viewport coordinates.
   * Chrome turns `data.files` into DataTransfer.files on dragenter/drop.
   */
  async dropFiles({ x, y, files }) {
    if (this.disposed) throw new Error('tab is closed')
    const data = { items: [], files: [...files], dragOperationsMask: 1 }
    for (const type of ['dragEnter', 'dragOver', 'drop']) {
      await this.cdp.send('Input.dispatchDragEvent', { type, x, y, data }, this.sessionId)
    }
  }

  /** Apply a fake geolocation position for this tab (engine-wide, all tabs). */
  async setGeolocationOverride(params) {
    if (this.disposed) return
    await this.cdp.send('Emulation.setGeolocationOverride', params, this.sessionId)
  }

  /** Remove the geolocation override from this tab. */
  async clearGeolocationOverride() {
    if (this.disposed) return
    await this.cdp.send('Emulation.clearGeolocationOverride', {}, this.sessionId)
  }

  /** (Re-)expose the page permission-request binding in the current context. */
  async ensurePermissionBinding() {
    if (this.disposed) return
    await this.cdp
      .send('Runtime.addBinding', { name: '__dcpPermissionRequest' }, this.sessionId)
      .catch((error) => this.engine?.log('debug', `permission binding add failed: ${String(error)}`))
  }

  /** Resolve the page's pending permission request (called by the engine). */
  async respondPermissionRequest(bindingId, allowed) {
    if (this.disposed) throw new Error('tab is closed')
    return this.cdp.send(
      'Runtime.evaluate',
      {
        expression: `window.__dcpPermissionRespond(${JSON.stringify(String(bindingId))}, ${Boolean(allowed)})`,
        returnByValue: true,
        awaitPromise: false,
        userGesture: true,
      },
      this.sessionId,
      2500,
    )
  }

  /** Query the page's Permissions API for the supported permission names. */
  async permissionsQuery(names) {
    if (this.disposed) throw new Error('tab is closed')
    const value = await this.evaluate(permissionsExpression(names))
    return normalizePermissions(value, names)
  }

  /**
   * Geometry of the active editable element for the panel's IME candidate box.
   * Read-only; returns layout viewport CSS pixels (panel multiplies by zoom).
   */
  async caret() {
    if (this.disposed) throw new Error('tab is closed')
    const value = await this.evaluate(caretExpression())
    return normalizeCaretResult(value)
  }

  /**
   * Run a platform editing command (copy/cut/paste) through CDP so the panel's
   * Cmd/Ctrl+C/X/V shortcuts can operate on the page's focused editable/selection.
   */
  async edit(action) {
    if (this.disposed) throw new Error('tab is closed')
    // Synthetic key events cannot drive browser editing commands (clipboard and
    // undo are browser-level), so route every editing shortcut through CDP's
    // `commands`, which runs the real command in the renderer.
    const shortcuts = {
      copy: { key: 'c', code: 'KeyC', vk: 67, command: 'copy' },
      cut: { key: 'x', code: 'KeyX', vk: 88, command: 'cut' },
      paste: { key: 'v', code: 'KeyV', vk: 86, command: 'paste' },
      selectAll: { key: 'a', code: 'KeyA', vk: 65, command: 'selectAll' },
      undo: { key: 'z', code: 'KeyZ', vk: 90, command: 'undo' },
      redo: { key: 'y', code: 'KeyY', vk: 89, command: 'redo' },
    }
    const shortcut = shortcuts[String(action)]
    if (!shortcut) throw new Error(`unknown edit action: ${String(action)}`)
    const modifier = platform() === 'darwin' ? 4 : 2
    await this.cdp.send(
      'Input.dispatchKeyEvent',
      {
        type: 'rawKeyDown',
        key: shortcut.key,
        code: shortcut.code,
        modifiers: modifier,
        windowsVirtualKeyCode: shortcut.vk,
        nativeVirtualKeyCode: shortcut.vk,
        commands: [shortcut.command],
      },
      this.sessionId,
      2500,
    )
    await this.cdp.send(
      'Input.dispatchKeyEvent',
      { type: 'keyUp', key: shortcut.key, code: shortcut.code, modifiers: modifier, windowsVirtualKeyCode: shortcut.vk },
      this.sessionId,
      2500,
    )
  }

  /**
   * Computed CSS cursor under a panel point (layout pixels after zoom mapping),
   * for the panel canvas cursor sync. Read-only.
   */
  async cursorAt(x, y) {
    const zoom = this.zoom > 0 ? this.zoom : 1
    const value = await this.evaluate(cursorExpression((Number(x) || 0) / zoom, (Number(y) || 0) / zoom))
    return normalizeCursor(value)
  }

  /** Render the current page to PDF (M1b print); returns the raw PDF buffer. */
  async printToPDF({
    printBackground = false,
    landscape = false,
    paperWidth,
    paperHeight,
    marginInches = 0.4,
    preferCSSPageSize = false,
  } = {}) {
    if (this.disposed) throw new Error('tab is closed')
    const params = {
      printBackground: Boolean(printBackground),
      preferCSSPageSize: Boolean(preferCSSPageSize),
      landscape: Boolean(landscape),
    }
    if (Number.isFinite(paperWidth) && Number.isFinite(paperHeight)) {
      params.paperWidth = paperWidth
      params.paperHeight = paperHeight
    }
    if (Number.isFinite(marginInches)) {
      params.marginTop = marginInches
      params.marginBottom = marginInches
      params.marginLeft = marginInches
      params.marginRight = marginInches
    }
    const result = await this.cdp.send('Page.printToPDF', params, this.sessionId)
    return Buffer.from(String(result?.data || ''), 'base64')
  }

  /** Dispatch a synthetic paste event carrying image File objects. */
  async pasteImage(files) {
    const expression = buildPasteImageExpression(files)
    const result = await this.evaluate(expression)
    if (!result || result.ok !== true) throw new Error(result?.error || 'paste dispatch failed')
    return result
  }

  async evaluate(expression) {
    const result = await this.cdp.send(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true, userGesture: true },
      this.sessionId,
    )
    if (result?.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || 'evaluate failed')
    }
    return result?.result?.value
  }

  async activate() {
    if (this.disposed) return
    const wasStreaming = this.screencastOn
    this.#cancelSnapshotSchedule()
    await this.cdp.send('Target.activateTarget', { targetId: this.targetId }).catch(() => {})
    await this.startScreencast()
    // A freshly started screencast must always get a current-size frame; the
    // 150ms de-duplication only applies to re-activating an already streaming tab.
    // Fire and forget so tab switching is not blocked by the screenshot.
    this.#requestSnapshot('activate', { force: !wasStreaming })
  }

  /**
   * Select all page content (or the focused editable / input value) for the
   * panel's copy flow. Returns the selected scope for debug logging.
   */
  async selectAll() {
    const result = await this.evaluate(`(() => {
      const active = document.activeElement
      if (
        active &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') &&
        typeof active.select === 'function' &&
        !active.disabled
      ) {
        active.select()
        const fieldSelection = String(active.value || '').slice(Number(active.selectionStart) || 0, Number(active.selectionEnd) || 0)
        return { scope: 'field', selection: fieldSelection.slice(0, 10000) }
      }
      const selection = window.getSelection()
      if (!selection) return { scope: 'none', selection: '' }
      const target = active && active.isContentEditable ? active : document.body || document.documentElement
      if (!target) return { scope: 'none', selection: '' }
      const range = document.createRange()
      range.selectNodeContents(target)
      selection.removeAllRanges()
      selection.addRange(range)
      return {
        scope: active && active.isContentEditable ? 'editable' : 'page',
        selection: String(selection.toString()).slice(0, 10000),
      }
    })()`)
    return result && typeof result === 'object' ? result : { scope: 'none', selection: '' }
  }

  deactivate() {
    this.stopScreencast()
  }

  async dispatch(event) {
    if (this.disposed) return
    this.lastInputAt = Date.now()
    // Pointer coordinates are only meaningful once the renderer and the input
    // pipeline agree on the new device metrics.
    if (event && (event.kind === 'mouse' || event.kind === 'wheel')) await this.#waitForMetricsSettle()
    const mapped = this.#mapForZoom(event)
    // A hover move is disposable: on a busy page Chrome can take the full input
    // timeout to acknowledge one, and waiting 2.5s per move blocks the panel's
    // single input channel (clicks appear dead). Drop stale hovers quickly.
    const hoverOnly = mapped?.kind === 'mouse' && mapped.type === 'move' && !mapped.buttons
    await dispatchInput(this.cdp, this.sessionId, mapped, hoverOnly ? { timeoutMs: HOVER_INPUT_TIMEOUT_MS } : {})
  }

  /**
   * The panel sends coordinates in base viewport CSS pixels. At zoom != 1 the
   * emulated layout viewport is `viewport / zoom`, so translate both the point
   * and wheel distances to keep clicks and scrolling where the user expects.
   */
  #mapForZoom(event) {
    const zoom = this.zoom
    if (!event || zoom === 1) return event
    if (event.kind === 'mouse') {
      return { ...event, x: (Number(event.x) || 0) / zoom, y: (Number(event.y) || 0) / zoom }
    }
    if (event.kind === 'wheel') {
      return {
        ...event,
        x: (Number(event.x) || 0) / zoom,
        y: (Number(event.y) || 0) / zoom,
        deltaX: (Number(event.deltaX) || 0) / zoom,
        deltaY: (Number(event.deltaY) || 0) / zoom,
      }
    }
    return event
  }

  async close() {
    if (this.disposed) return
    this.disposed = true
    if (this.screencastWatchdog) {
      clearInterval(this.screencastWatchdog)
      this.screencastWatchdog = 0
    }
    this.dialogParams = null
    this.#clearMetricsSettle()
    this.stopScreencast()
    for (const off of this.unsubscribers.splice(0)) {
      try {
        off()
      } catch {
        /* ignore */
      }
    }
    await this.cdp.send('Target.closeTarget', { targetId: this.targetId }).catch(() => {})
  }
}
