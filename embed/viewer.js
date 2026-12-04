// Canvas viewer for the Chrome engine: draws JPEG frames, forwards input.
const apiBase = window.__DSH_API_BASE__ || ''
const token = window.__DSH_TOKEN__
const params = new URLSearchParams(location.search)
const embedded = params.get('embedded') === '1'
const parentOrigin = location.origin === 'null' ? '*' : location.origin
const FRAME_WAIT_MS = 1500

document.documentElement.classList.toggle('embedded', embedded)

function endpoint(path, { retry = false } = {}) {
  const query = new URLSearchParams()
  if (token) query.set('token', token)
  if (params.get('browser')) query.set('browser', params.get('browser'))
  if (retry) query.set('retry', '1')
  return apiBase + path + (query.size ? '?' + query.toString() : '')
}

const canvas = document.getElementById('screen')
const ctx = canvas.getContext('2d', { alpha: false })
const stage = document.getElementById('stage')
const ime = document.getElementById('ime')
const urlInput = document.getElementById('url')
const addressForm = document.getElementById('address')
const tabsEl = document.getElementById('tabs')
const statusEl = document.getElementById('status')

let appState = {
  tabs: [],
  activeId: null,
  canGoBack: false,
  canGoForward: false,
  viewport: { width: 1280, height: 800, dpr: 2 },
}
let lastResizeKey = ''
let resizeTimer = null
let resizing = false
let decoding = false
let queuedFrame = null
let earlyFrame = null
let hasState = false
let stream = null
let streamEpoch = 0
let reconnectTimer = null
let connectionDelay = 300
let retryStartup = params.get('retry') === '1'
let panelVisible = true
let paintedTabId = null
let ready = null
let readyRaf = null
let frameTimer = null
let recoveryPending = false
let lastError = null
let lastHoverAt = 0
let highRes = false
let highResTimer = null
let lastFrameAt = 0
let menuAnchor = null
let composing = false
let lastClick = { at: 0, x: 0, y: 0, count: 0 }

function setStatus(text, kind = '') {
  statusEl.textContent = text
  statusEl.dataset.kind = kind
}

function post(type, data = {}) {
  if (embedded && window.parent !== window) {
    window.parent.postMessage({ source: 'dsh-browser-viewer', type, ...data }, parentOrigin)
  }
}

function report(message, { fatal = false, recovering = false, code = '' } = {}) {
  if (fatal || recovering) {
    ready = null
    recoveryPending = recovering
  }
  setStatus(message, 'error')
  const next = { message, fatal, recovering, code }
  if (JSON.stringify(lastError) !== JSON.stringify(next)) {
    lastError = next
    post('error', next)
  }
}

function commandError(error, requestId) {
  const message = String(error?.message || error)
  if (requestId !== undefined) {
    post('result', { requestId, result: { ok: false, error: message } })
  } else {
    report(message)
  }
}

async function fetchJson(url, options) {
  const response = await fetch(url, options)
  const data = await response.json().catch(() => ({ ok: false, error: response.statusText }))
  if (!response.ok || !data.ok) {
    // Never surface raw HTTP status codes in the page: the panel knows what to
    // say while the engine is starting or reconnecting.
    const friendly = data.code === 'engine_starting'
      ? '正在准备页面…'
      : data.code === 'engine_browser_conflict'
        ? '页面正在重新连接，请稍候…'
        : '页面暂时无法显示'
    throw Object.assign(new Error(data.error || friendly), {
      code: data.code,
      status: response.status,
    })
  }
  return data
}

function api(body) {
  return fetchJson(endpoint('/command'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function displayUrl(url) {
  if (!url) return ''
  try {
    return decodeURI(url)
  } catch {
    return url
  }
}

function activeTab() {
  return appState.tabs.find((tab) => tab.id === appState.activeId)
}

function isVisible() {
  return panelVisible && document.visibilityState !== 'hidden' && stage.clientWidth > 0 && stage.clientHeight > 0
}

const LIVE_PIXEL_BUDGET = 5_000_000
const HIGH_PIXEL_BUDGET = 6_500_000

function armHighRes() {
  lastFrameAt = performance.now()
  if (highRes || highResTimer) return
  highResTimer = setTimeout(() => {
    highResTimer = null
    if (performance.now() - lastFrameAt < 300) {
      armHighRes()
      return
    }
    if (highRes || !hasState || !isVisible() || document.visibilityState === 'hidden') return
    highRes = true
    lastResizeKey = ''
    void fitCanvas()
  }, 650)
}

function dropHighRes() {
  if (highResTimer) {
    clearTimeout(highResTimer)
    highResTimer = null
  }
  if (!highRes) return
  highRes = false
  lastResizeKey = ''
  void fitCanvas()
}

async function fitCanvas() {
  if (!hasState || !appState.activeId || !isVisible() || resizing) return
  const rect = stage.getBoundingClientRect()
  const width = Math.max(320, Math.round(rect.width))
  const height = Math.max(240, Math.round(rect.height))
  // Limit the JPEG surface on large Retina windows while keeping small panels sharp.
  const pixelBudget = highRes ? HIGH_PIXEL_BUDGET : LIVE_PIXEL_BUDGET
  const budgetDpr = Math.max(1, Math.floor(100 * Math.sqrt(pixelBudget / (width * height))) / 100)
  const dpr = Math.min(window.devicePixelRatio || 1, 2, budgetDpr)
  const key = [width, height, dpr].join(':')
  if (key === lastResizeKey) return
  const epoch = streamEpoch
  lastResizeKey = key
  resizing = true
  try {
    await api({ type: 'resize', width, height, dpr })
  } catch (error) {
    if (epoch === streamEpoch) commandError(error)
    return
  } finally {
    resizing = false
  }
  // A resize may have arrived while the previous metrics were being applied.
  void fitCanvas()
}

function scheduleFit() {
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => {
    void fitCanvas()
    checkReady()
    waitForFrame()
  }, 120)
}

function checkReady() {
  if (readyRaf !== null || ready || !hasState || !isVisible() || !paintedTabId || paintedTabId !== appState.activeId) return
  readyRaf = requestAnimationFrame(() => {
    readyRaf = requestAnimationFrame(() => {
      readyRaf = null
      if (!hasState || !isVisible() || paintedTabId !== appState.activeId || !paintedTabId) return
      ready = { recovered: recoveryPending, tabId: paintedTabId }
      recoveryPending = false
      lastError = null
      setStatus(appState.chromeVersion + ' · ' + appState.tabs.length + ' 个标签')
      post('ready', { ...ready, state: appState })
    })
  })
}

function waitForFrame() {
  if (frameTimer || !hasState || !isVisible() || !appState.activeId || paintedTabId === appState.activeId) return
  frameTimer = setTimeout(() => {
    frameTimer = null
    if (!hasState || !isVisible() || paintedTabId === appState.activeId) return
    report('正在恢复网页画面…', { recovering: true })
    api({ type: 'requestFrame' }).catch(() => {})
    waitForFrame()
  }, FRAME_WAIT_MS)
}

function renderTabs() {
  tabsEl.textContent = ''
  for (const tab of appState.tabs) {
    const element = document.createElement('div')
    element.className = 'tab' + (tab.id === appState.activeId ? ' active' : '')
    element.title = tab.url || tab.title || ''
    element.addEventListener('click', () => {
      if (tab.id === appState.activeId) return
      api({ type: 'activateTab', id: tab.id }).catch((error) => setStatus(String(error), 'error'))
    })

    const title = document.createElement('span')
    title.className = 'tab-title'
    title.textContent = tab.title || displayUrl(tab.url) || '新标签页'

    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'tab-close'
    close.textContent = '×'
    close.title = '关闭标签页'
    close.addEventListener('click', (event) => {
      event.stopPropagation()
      api({ type: 'closeTab', id: tab.id }).catch((error) => setStatus(String(error), 'error'))
    })

    element.append(title, close)
    tabsEl.append(element)
  }
}

function applyState(next) {
  const changedTab = next.activeId !== appState.activeId
  appState = next
  hasState = !next.exited
  connectionDelay = 300
  if (changedTab) {
    paintedTabId = null
    ready = null
    canvas.classList.remove('has-frame')
  }
  if (!embedded) {
    renderTabs()
    const tab = activeTab()
    if (document.activeElement !== urlInput) urlInput.value = displayUrl(tab?.url)
    document.title = tab?.title ? tab.title + ' — Chrome' : 'Chrome'
    document.querySelector('[data-action="back"]').disabled = !next.canGoBack
    document.querySelector('[data-action="forward"]').disabled = !next.canGoForward
  }
  post('state', { state: next })
  if (next.exited) {
    reconnect('连接中断，正在重新连接…')
    return
  }
  if (!lastError) setStatus(ready ? (next.chromeVersion || 'Chrome') + ' · ' + next.tabs.length + ' 个标签' : '正在加载网页画面…')
  if (earlyFrame?.tabId === next.activeId) {
    const frame = earlyFrame
    earlyFrame = null
    onFrame(frame)
  }
  void fitCanvas()
  waitForFrame()
}

function bytesFromBase64(data) {
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(data)
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

async function drainFrames() {
  if (decoding) return
  decoding = true
  try {
    while (queuedFrame) {
      const frame = queuedFrame
      const epoch = streamEpoch
      queuedFrame = null
      let bitmap
      try {
        const bytes = bytesFromBase64(frame.data)
        bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
        if (epoch !== streamEpoch || !hasState || frame.tabId !== appState.activeId) continue
        // The old backing store stays intact until the new JPEG is decoded.
        if (canvas.width !== bitmap.width) canvas.width = bitmap.width
        if (canvas.height !== bitmap.height) canvas.height = bitmap.height
        ctx.drawImage(bitmap, 0, 0)
        paintedTabId = frame.tabId
        canvas.classList.add('has-frame')
        clearTimeout(frameTimer)
        frameTimer = null
        checkReady()
        armHighRes()
      } catch {
        waitForFrame()
      } finally {
        bitmap?.close()
        if (epoch === streamEpoch && !frame.replayed && frame.seq > 0 && frame.ackRequired !== false) {
          api({ type: 'ack', seq: frame.seq, tabId: frame.tabId }).catch(() => {})
        }
      }
    }
  } finally {
    decoding = false
  }
}

function onFrame(frame) {
  if (!hasState || frame.tabId !== appState.activeId) {
    // Tab activation can produce a frame before the debounced tab state arrives.
    earlyFrame = frame
    return
  }
  queuedFrame = frame
  void drainFrames()
}

function reconnect(message, code = '') {
  highRes = false
  if (highResTimer) { clearTimeout(highResTimer); highResTimer = null }
  stream?.close()
  stream = null
  streamEpoch += 1
  hasState = false
  queuedFrame = null
  earlyFrame = null
  paintedTabId = null
  resetCursor()
  lastResizeKey = ''
  clearTimeout(frameTimer)
  frameTimer = null
  report(message, { recovering: true, code })
  scheduleConnect()
}

function scheduleConnect() {
  if (reconnectTimer !== null) return
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    void connect()
  }, connectionDelay)
  connectionDelay = Math.min(connectionDelay * 2, 3000)
}

async function connect() {
  if (stream) return
  try {
    const retry = retryStartup
    retryStartup = false
    await fetchJson(endpoint('/health', { retry }), { signal: AbortSignal.timeout(5000) })
  } catch (error) {
    const { code, status } = error
    const transient = code === 'engine_starting' || code === 'engine_disconnected' ||
      status === 409 || status === 503 || (status >= 500 && status < 600)
    const fatal = !transient && Boolean(code) && code !== 'engine_starting' && code !== 'engine_disconnected'
    if (code === 'engine_starting' && !recoveryPending) {
      setStatus(error.message)
    } else {
      report(error.message || '正在准备页面…', { fatal, recovering: !fatal, code })
    }
    if (!fatal) scheduleConnect()
    return
  }
  const source = new EventSource(endpoint('/events'))
  stream = source
  source.addEventListener('state', (event) => {
    if (source !== stream) return
    try {
      applyState(JSON.parse(event.data))
    } catch (error) {
      reconnect(String(error))
    }
  })
  source.addEventListener('frame', (event) => {
    if (source !== stream) return
    try {
      onFrame(JSON.parse(event.data))
    } catch {
      /* ignore malformed frame */
    }
  })
  for (const type of ['dialog', 'download', 'permissionRequest', 'fileChooser', 'find', 'zoom', 'print']) {
    source.addEventListener(type, (event) => {
      if (source !== stream) return
      try {
        post('event', { event: type, payload: JSON.parse(event.data) })
      } catch {
        /* ignore malformed event */
      }
    })
  }
  source.addEventListener('exit', () => {
    if (source === stream) reconnect('引擎已断开，正在重新连接…')
  })
  source.onerror = () => {
    if (source === stream) reconnect('连接断开，正在重试…')
  }
}

const panelCommands = new Set([
  'open', 'newTab', 'activateTab', 'closeTab', 'back', 'forward', 'reload', 'stop',
  'input', 'edit', 'selection', 'cut', 'selectAll', 'zoom', 'find', 'stopFind',
  'saveUrl', 'openExternal', 'pasteImage', 'dialog', 'permissionRequest', 'fileChooser', 'downloads', 'print', 'permissions', 'certificate', 'copyText', 'pasteClipboard',
])

function updateVisibility() {
  if (isVisible()) {
    scheduleFit()
    return
  }
  clearTimeout(frameTimer)
  frameTimer = null
}

function onPanelCommand(event) {
  if (event.source !== window.parent || (parentOrigin !== '*' && event.origin !== parentOrigin)) return
  const envelope = event.data
  if (envelope?.source !== 'dsh-browser-panel' || envelope.type !== 'command') return
  const { command, requestId } = envelope
  if (command?.type === 'visibility') {
    panelVisible = Boolean(command.visible)
    updateVisibility()
  } else if (command?.type === 'focus') {
    ime.focus({ preventScroll: true })
  } else if (command?.type === 'sync') {
    if (hasState) post('state', { state: appState })
    if (ready && isVisible()) post('ready', { ...ready, state: appState })
    if (lastError) post('error', lastError)
  } else if (panelCommands.has(command?.type)) {
    api(command).then((result) => {
      if (requestId !== undefined) post('result', { requestId, result })
    }).catch((error) => commandError(error, requestId))
  }
}

function modifiers(event) {
  return {
    alt: Boolean(event.altKey),
    ctrl: Boolean(event.ctrlKey),
    meta: Boolean(event.metaKey),
    shift: Boolean(event.shiftKey),
  }
}

function pointOf(event) {
  const rect = canvas.getBoundingClientRect()
  const vw = appState.viewport?.width || rect.width
  const vh = appState.viewport?.height || rect.height
  const scaleX = rect.width ? vw / rect.width : 1
  const scaleY = rect.height ? vh / rect.height : 1
  return {
    x: Math.max(0, Math.min(vw - 1, (event.clientX - rect.left) * scaleX)),
    y: Math.max(0, Math.min(vh - 1, (event.clientY - rect.top) * scaleY)),
  }
}

function buttonName(button) {
  if (button === 0) return 'left'
  if (button === 1) return 'middle'
  if (button === 2) return 'right'
  return 'none'
}

function nextClickCount(point) {
  const now = performance.now()
  const near = Math.hypot(point.x - lastClick.x, point.y - lastClick.y) < 6
  lastClick.count = now - lastClick.at < 400 && near ? lastClick.count + 1 : 1
  lastClick.at = now
  lastClick.x = point.x
  lastClick.y = point.y
  return lastClick.count
}

let hoverPending = null
let hoverInFlight = false

function reportInputError(error) {
  setStatus(String(error?.message || error), 'error')
}

async function queueHover(body) {
  // A slow renderer only needs the latest hover position, not every move.
  hoverPending = body
  if (hoverInFlight) return
  hoverInFlight = true
  try {
    while (hoverPending) {
      const event = hoverPending
      hoverPending = null
      await api({ type: 'input', event }).catch(reportInputError)
    }
  } finally {
    hoverInFlight = false
  }
}

let cursorPoint = null
let cursorBusy = false
let cursorTimer = null

function applyCursor(value) {
  const next = String(value || 'default')
  canvas.style.cursor = next
}

async function drainCursor() {
  if (cursorBusy || !cursorPoint) return
  const point = cursorPoint
  cursorPoint = null
  cursorBusy = true
  try {
    const result = await api({ type: 'cursor', x: point.x, y: point.y })
    if (result?.cursor) applyCursor(result.cursor)
  } catch {
    /* cursor lookup is best effort */
  } finally {
    cursorBusy = false
    if (cursorPoint) {
      clearTimeout(cursorTimer)
      cursorTimer = setTimeout(() => { cursorTimer = null; void drainCursor() }, 40)
    }
  }
}

function scheduleCursor(point) {
  cursorPoint = point
  if (cursorBusy || cursorTimer) return
  cursorTimer = setTimeout(() => { cursorTimer = null; void drainCursor() }, 60)
}

function resetCursor() {
  clearTimeout(cursorTimer)
  cursorTimer = null
  cursorPoint = null
  applyCursor('default')
}

function sendMouse(type, event, extra = {}) {
  dropHighRes()
  const point = pointOf(event)
  const body = {
    kind: 'mouse',
    type,
    x: point.x,
    y: point.y,
    button: type === 'move' ? 'none' : buttonName(event.button),
    buttons: event.buttons,
    modifiers: modifiers(event),
    ...extra,
  }
  if (type === 'move' && !event.buttons) {
    void queueHover(body)
    scheduleCursor(point)
  }
  else api({ type: 'input', event: body }).catch(reportInputError)
}

function focusIme(event) {
  menuAnchor = { clientX: event.clientX, clientY: event.clientY }
  const rect = stage.getBoundingClientRect()
  ime.style.left = `${Math.round(event.clientX - rect.left)}px`
  ime.style.top = `${Math.round(event.clientY - rect.top)}px`
  ime.focus({ preventScroll: true })
}

function vkFor(event) {
  if (typeof event.keyCode === 'number' && event.keyCode > 0) return event.keyCode
  if (/^[a-zA-Z]$/.test(event.key)) return event.key.toUpperCase().charCodeAt(0)
  if (/^[0-9]$/.test(event.key)) return event.key.charCodeAt(0)
  return 0
}

function textFor(event) {
  if (event.key === 'Enter') return '\r'
  if (event.key === 'Tab') return '\t'
  if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) return event.key
  return ''
}

function sendKey(type, event) {
  dropHighRes()
  const body = {
    kind: 'key',
    type,
    code: event.code || '',
    key: event.key || '',
    vk: vkFor(event),
    text: type === 'down' ? textFor(event) : '',
    repeat: Boolean(event.repeat),
    location: event.location || 0,
    modifiers: modifiers(event),
  }
  api({ type: 'input', event: body }).catch((error) => setStatus(String(error), 'error'))
}

function onKeyDown(event) {
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  if (embedded && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
    const rect = canvas.getBoundingClientRect()
    void openContextMenu(menuAnchor || { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 })
    return
  }
  sendKey('down', event)
}

function onKeyUp(event) {
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  sendKey('up', event)
}

canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 && event.button !== 1 && event.button !== 2) return
  event.preventDefault()
  focusIme(event)
  hoverPending = null
  canvas.setPointerCapture?.(event.pointerId)
  sendMouse('down', event, { clickCount: nextClickCount(pointOf(event)) })
})

canvas.addEventListener('pointermove', (event) => {
  const now = performance.now()
  if (event.buttons === 0 && now - lastHoverAt < 16) return
  lastHoverAt = now
  sendMouse('move', event)
})

canvas.addEventListener('pointerup', (event) => {
  event.preventDefault()
  canvas.releasePointerCapture?.(event.pointerId)
  sendMouse('up', event)
})

canvas.addEventListener('pointercancel', (event) => {
  sendMouse('up', event)
})

canvas.addEventListener('pointerleave', resetCursor)

canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault()
    dropHighRes()
    const factor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1
    const point = pointOf(event)
    api({
      type: 'input',
      event: {
        kind: 'wheel',
        x: point.x,
        y: point.y,
        deltaX: event.deltaX * factor,
        deltaY: event.deltaY * factor,
        modifiers: modifiers(event),
      },
    }).catch((error) => setStatus(String(error), 'error'))
  },
  { passive: false },
)

async function openContextMenu(point) {
  if (!embedded || !hasState) return
  const tabId = appState.activeId
  try {
    const { ok, ...context } = await api({ type: 'context', ...pointOf(point) })
    if (isVisible() && tabId === appState.activeId) {
      post('contextmenu', { x: point.clientX, y: point.clientY, context, tabId })
    }
  } catch (error) {
    commandError(error)
  }
}

canvas.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  void openContextMenu(event)
})
canvas.addEventListener('keydown', (event) => {
  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) onKeyDown(event)
})
canvas.addEventListener('click', () => ime.focus({ preventScroll: true }))

ime.addEventListener('keydown', onKeyDown)
ime.addEventListener('keyup', onKeyUp)

ime.addEventListener('compositionstart', () => {
  composing = true
  api({ type: 'input', event: { kind: 'ime', type: 'start', text: '' } }).catch(() => {})
})

ime.addEventListener('compositionupdate', (event) => {
  const text = event.data || ''
  api({ type: 'input', event: { kind: 'ime', type: 'update', text, cursor: text.length } }).catch(() => {})
})

ime.addEventListener('compositionend', (event) => {
  composing = false
  const text = event.data || ''
  api({ type: 'input', event: { kind: 'ime', type: 'end', text } }).catch(() => {})
  ime.value = ''
})

ime.addEventListener('input', () => {
  if (composing) return
  const text = ime.value
  if (!text) return
  api({ type: 'input', event: { kind: 'text', text } }).catch(() => {})
  ime.value = ''
})

ime.addEventListener('paste', (event) => {
  event.preventDefault()
  const text = event.clipboardData?.getData('text') || ''
  if (text) api({ type: 'input', event: { kind: 'text', text } }).catch(() => {})
})

for (const button of document.querySelectorAll('[data-action]')) {
  button.addEventListener('click', () => {
    const action = button.dataset.action
    if (action === 'new-tab') {
      api({ type: 'newTab' }).catch((error) => setStatus(String(error), 'error'))
      return
    }
    if (['back', 'forward', 'reload'].includes(action)) {
      api({ type: action }).catch((error) => setStatus(String(error), 'error'))
    }
  })
}

function resolveAddress(value) {
  const input = value.trim()
  if (!input) return ''
  if (/^(?:localhost|(?:[\p{L}\p{N}-]+\.)+[\p{L}\p{N}-]+|\[[\da-f:]+\])(?::\d+)?(?:[/?#][^\s]*)?$/iu.test(input)) {
    return 'https://' + input
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(input)) return input
  const query = encodeURIComponent(input)
  return /^zh/i.test(navigator.language)
    ? 'https://www.baidu.com/s?wd=' + query
    : 'https://www.bing.com/search?q=' + query
}

addressForm.addEventListener('submit', (event) => {
  event.preventDefault()
  const url = resolveAddress(urlInput.value)
  if (!url) return
  api({ type: 'open', url })
    .then(() => urlInput.blur())
    .catch(commandError)
})

urlInput.addEventListener('focus', () => urlInput.select())

document.addEventListener(
  'keydown',
  (event) => {
    if (event.target === urlInput) return
    if (event.metaKey || event.ctrlKey) event.preventDefault()
  },
  true,
)

new ResizeObserver(scheduleFit).observe(stage)
window.addEventListener('resize', scheduleFit)
document.addEventListener('visibilitychange', updateVisibility)
if (embedded) window.addEventListener('message', onPanelCommand)

void connect()
