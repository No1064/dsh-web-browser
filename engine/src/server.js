// HTTP surface for the engine: viewer page, SSE event stream and POST commands.
//
// Bound to loopback only. Every read that exposes browser state requires the
// per-run token; static viewer assets do not.
import http from 'node:http'
import { appendFile, readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const VIEWER_DIR = fileURLToPath(new URL('../viewer/', import.meta.url))

// A pending JS dialog blocks the renderer (and every input dispatch behind it).
// When no SSE client is attached nobody can answer it, so the engine dismisses
// it after this grace period instead of leaving the page frozen forever. A
// connected panel keeps the dialog open until it answers (or disconnects).
export const DIALOG_ORPHAN_TIMEOUT_MS = 5_000
// An intercepted file chooser blocks the page's file input; when no panel is
// attached nobody can answer it, so cancel it after this grace period.
export const FILE_CHOOSER_ORPHAN_TIMEOUT_MS = 60_000

function fileChooserOrphanTimeoutMs() {
  // Tests shorten this via env; the protocol stays at 60s.
  const override = Number(process.env.DSH_FILE_CHOOSER_ORPHAN_MS)
  return Number.isFinite(override) && override > 0 ? override : FILE_CHOOSER_ORPHAN_TIMEOUT_MS
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}

function tokenOf(req) {
  const url = new URL(req.url, 'http://127.0.0.1')
  return url.searchParams.get('token') || String(req.headers['x-token'] || '')
}

function writeJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

// pasteImage carries up to 10MB of decoded images (~14MB base64) in one command.
const COMMAND_BODY_LIMIT = 16 * 1024 * 1024

async function readBody(req, limit = 2 * 1024 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('request body too large')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export async function startServer({ engine, token, port = 0, host = '127.0.0.1' }) {
  if (!token) throw new Error('a token is required')
  const clients = new Set()
  let latestFrame = null
  const waitingFrames = new Map()
  let orphanDismissTimer = null

  const cancelOrphanDismiss = () => {
    if (!orphanDismissTimer) return
    clearTimeout(orphanDismissTimer)
    orphanDismissTimer = null
  }

  /**
   * Arm the no-panel fallback. Only the last disconnect / a dialog opening with
   * zero clients arms it; connecting a client (or the panel answering the
   * dialog) cancels it. The timer re-checks both conditions when it fires.
   */
  const scheduleOrphanDismiss = () => {
    if (orphanDismissTimer || clients.size > 0) return
    const pending = engine.pendingDialog
    if (!pending) return
    orphanDismissTimer = setTimeout(() => {
      orphanDismissTimer = null
      if (clients.size > 0) return
      const dialog = engine.pendingDialog
      if (!dialog) return
      engine.log('warn', `no panel attached: auto-dismissing ${dialog.type} dialog after ${DIALOG_ORPHAN_TIMEOUT_MS}ms`)
      engine.answerDialog({ action: 'dismiss' }).catch((error) => {
        // Losing the race against a panel that answered meanwhile is benign.
        if (!/no pending dialog/.test(String(error?.message || error))) {
          engine.log('warn', `auto-dismiss of the orphan dialog failed: ${String(error)}`)
        }
      })
    }, DIALOG_ORPHAN_TIMEOUT_MS)
  }

  // --- file chooser orphan fallback ----------------------------------------
  let orphanFileChooserTimer = null

  const cancelOrphanFileChooser = () => {
    if (!orphanFileChooserTimer) return
    clearTimeout(orphanFileChooserTimer)
    orphanFileChooserTimer = null
  }

  const scheduleOrphanFileChooserCancel = () => {
    if (orphanFileChooserTimer || clients.size > 0) return
    if (!engine.pendingFileChooser) return
    orphanFileChooserTimer = setTimeout(() => {
      orphanFileChooserTimer = null
      if (clients.size > 0) return
      if (!engine.pendingFileChooser) return
      engine
        .cancelPendingFileChooser('no panel attached')
        .catch((error) => engine.log('warn', `auto-cancel of the orphan file chooser failed: ${String(error)}`))
    }, fileChooserOrphanTimeoutMs())
  }

  const sseWrite = (res, event, payload) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`)
  }
  const dropClient = (res) => {
    if (!clients.has(res)) return
    clients.delete(res)
    waitingFrames.delete(res)
    if (clients.size === 0) {
      scheduleOrphanDismiss()
      scheduleOrphanFileChooserCancel()
    }
  }

  const broadcast = (event, payload) => {
    for (const res of [...clients]) {
      // A disconnected browser leaves a ServerResponse that still reports
      // writable; writing to it emits async EPIPE errors, and Chrome keeps
      // producing frames, which turns one stale client into a busy error loop.
      if (res.destroyed || res.writableEnded) {
        dropClient(res)
        continue
      }
      // Each JPEG is self-contained. Drop frames while the socket drains so a
      // slow viewer sees the current page when it catches up.
      if (event === 'frame' && res.writableNeedDrain) {
        waitingFrames.set(res, payload)
        continue
      }
      if (event === 'frame') waitingFrames.delete(res)
      try {
        sseWrite(res, event, payload)
      } catch {
        dropClient(res)
        try {
          res.destroy()
        } catch {
          /* ignore */
        }
      }
    }
  }

  const onState = (state) => broadcast('state', state)
  const onFrame = (frame) => {
    if (frame.tabId !== engine.activeId) return
    latestFrame = frame
    broadcast('frame', frame)
  }
  const onLog = (log) => broadcast('log', log)
  const onFind = (find) => broadcast('find', find)
  const onZoom = (zoom) => broadcast('zoom', zoom)
  const onDownload = (download) => broadcast('download', download)
  const onPrint = (print) => broadcast('print', print)
  const onDialog = (dialog) => {
    broadcast('dialog', dialog)
    if (dialog?.pending) {
      // Every new dialog gets the full grace period, even when it replaces one.
      cancelOrphanDismiss()
      scheduleOrphanDismiss()
    } else {
      cancelOrphanDismiss()
    }
  }
  const onCft = (payload) => {
    broadcast('cft', payload)
  }
  const onWindow = (payload) => {
    broadcast('window', payload)
  }
  const onPermissionRequest = (payload) => {
    broadcast('permissionRequest', payload)
    // Page permission prompts are answered by the panel; if no SSE client is
    // attached the engine's 30s timeout auto-denies, so no orphan timer here.
  }
  const onFileChooser = (payload) => {
    broadcast('fileChooser', payload)
    if (clients.size === 0) scheduleOrphanFileChooserCancel()
    else cancelOrphanFileChooser()
  }
  const onExit = (info) => {
    cancelOrphanDismiss()
    cancelOrphanFileChooser()
    broadcast('log', { level: 'error', message: 'Chrome 已退出，引擎停止' })
    broadcast('exit', info)
    for (const res of clients) res.end()
    clients.clear()
  }
  engine.on('state', onState)
  engine.on('frame', onFrame)
  engine.on('log', onLog)
  engine.on('find', onFind)
  engine.on('zoom', onZoom)
  engine.on('dialog', onDialog)
  engine.on('fileChooser', onFileChooser)
  engine.on('permissionRequest', onPermissionRequest)
  engine.on('window', onWindow)
  engine.on('cft', onCft)
  engine.on('download', onDownload)
  engine.on('print', onPrint)
  engine.on('exit', onExit)

  const dispatch = async (body) => {
    engine.traceCommand?.(body.type, body)
    switch (body.type) {
      case 'open':
        await engine.open(body.url)
        return { ok: true }
      case 'newTab': {
        const id = await engine.newTab(body.url || 'about:blank')
        return { ok: true, id }
      }
      case 'closeTab':
        await engine.closeTab(body.id)
        return { ok: true }
      case 'activateTab':
        await engine.activateTab(body.id)
        return { ok: true }
      case 'back':
        await engine.back()
        return { ok: true }
      case 'forward':
        await engine.forward()
        return { ok: true }
      case 'reload':
        await engine.reload()
        return { ok: true }
      case 'stop':
        await engine.stop()
        return { ok: true }
      case 'stream':
        // Retuning a live screencast is not supported by Chrome: calling
        // Page.startScreencast again on an active session stops the frame flow.
        // The rate is fixed at startup instead.
        return { ok: false, error: 'stream retune is not supported' }
      case 'resize':
        await engine.resize({ width: body.width, height: body.height, dpr: body.dpr })
        return { ok: true }
      case 'requestFrame':
        engine.activeTab()?.requestFrame()
        return { ok: true }
      case 'ack':
        // Older viewers still send acknowledgments; Chrome is already released.
        return { ok: true, acked: false }
      case 'input': {
        // A busy renderer makes inputs stale; the engine drops them instead of
        // blocking for the full CDP timeout. Keep the recognizable payload.
        const result = await engine.dispatchInput(body.event ?? body.input)
        return result?.dropped ? result : { ok: true }
      }
      case 'eval': {
        const value = await engine.evaluate(body.expression)
        return { ok: true, value }
      }
      case 'pasteImage': {
        const result = await engine.pasteImage({ files: body.files })
        return { ok: true, ...result }
      }
      case 'find': {
        const result = await engine.find({
          query: body.query,
          forward: body.forward !== false,
          findNext: Boolean(body.findNext),
        })
        return { ok: true, ...result }
      }
      case 'stopFind':
        await engine.stopFind()
        return { ok: true }
      case 'zoom': {
        const factor = await engine.setZoom(body.factor)
        return { ok: true, factor }
      }
      case 'dialog':
        await engine.answerDialog({ action: body.action, promptText: body.promptText })
        return { ok: true }
      case 'context': {
        const result = await engine.context({ x: body.x, y: body.y })
        return { ok: true, ...result }
      }
      case 'selectAll': {
        const result = await engine.selectAll()
        return { ok: true, selection: result.selection }
      }
      case 'caret': {
        return { ok: true, ...(await engine.caret()) }
      }
      case 'cut': {
        const result = await engine.cut()
        return { ok: true, ...result }
      }
      case 'copyText': {
        const result = await engine.copyText({ text: body.text })
        return { ok: true, ...result }
      }
      case 'pasteClipboard': {
        const result = await engine.pasteClipboard()
        return { ok: true, ...result }
      }
      case 'selection': {
        const result = await engine.selection()
        return { ok: true, selection: result.selection }
      }
      case 'extensionPage': {
        const result = await engine.extensionPage({
          id: body.id,
          page: body.page,
          popup: body.popup,
          width: body.width,
          height: body.height,
        })
        return { ok: true, ...result }
      }
      case 'extensions': {
        const result = await engine.extensionsAction({ action: body.action, ids: body.ids })
        return { ok: true, ...result }
      }
      case 'windowBounds': {
        const result = await engine.windowBoundsAction({ action: body.action, state: body.state })
        return { ok: true, ...result }
      }
      case 'certificate': {
        const result = await engine.certificate(body.origin)
        return { ok: true, ...result }
      }
      case 'tabThrottle': {
        const result = await engine.tabThrottleAction({ action: body.action, backgroundFrozen: body.backgroundFrozen })
        return { ok: true, ...result }
      }
      case 'saveUrl': {
        const result = await engine.saveUrl({ url: body.url })
        return { ok: true, ...result }
      }
      case 'dropFiles': {
        const result = await engine.dropFiles({ x: body.x, y: body.y, files: body.files })
        return { ok: true, ...result }
      }
      case 'geolocation': {
        const result = await engine.geolocationAction({
          action: body.action,
          latitude: body.latitude,
          longitude: body.longitude,
          accuracy: body.accuracy,
        })
        const position = result.geolocation || {}
        return {
          ok: true,
          geolocation: result.geolocation,
          latitude: position.latitude,
          longitude: position.longitude,
          accuracy: position.accuracy,
        }
      }
      case 'permissions': {
        const result = await engine.permissions({ action: body.action, name: body.name, setting: body.setting, origin: body.origin })
        if (body.action === 'get') return { ok: true, origin: result.origin, permissions: result.permissions }
        return { ok: true }
      }
      case 'chromeSource': {
        const result = await engine.setChromeSource({ source: body.source })
        return { ok: true, ...result }
      }
      case 'cft': {
        const result = await engine.cftAction({ action: body.action, version: body.version })
        return { ok: true, ...result }
      }
      case 'window': {
        const result = await engine.setWindowMode({ mode: body.mode, offscreen: body.offscreen })
        return { ok: true, mode: result.mode, offscreen: result.offscreen, tabs: result.tabs }
      }
      case 'permissionRequest': {
        return await engine.permissionPromptAction({ requestId: body.requestId, action: body.action })
      }
      case 'fileChooser': {
        await engine.fileChooserAction({ requestId: body.requestId, action: body.action, files: body.files })
        return { ok: true }
      }
      case 'cursor': {
        const result = await engine.cursor({ x: body.x, y: body.y })
        return { ok: true, cursor: result.cursor }
      }
      case 'openExternal': {
        await engine.openExternal({ url: body.url })
        return { ok: true }
      }
      case 'setUserAgent': {
        const result = await engine.setUserAgent({ mode: body.mode })
        return { ok: true, mode: result.mode, userAgent: result.userAgent }
      }
      case 'edit': {
        const result = await engine.edit({ action: body.action })
        return { ok: true, action: result.action, copied: result.copied === true, selection: String(result.selection || '').slice(0, 200) }
      }
      case 'info': {
        return { ok: true, ...engine.info() }
      }
      case 'clearData': {
        const result = await engine.clearData({ kinds: body.kinds })
        return { ok: true, cleared: result.cleared }
      }
      case 'openPath': {
        await engine.openPath({ target: body.target })
        return { ok: true }
      }
      case 'downloads': {
        const action = String(body.action || 'list')
        if (action === 'list') return { ok: true, items: engine.currentDownloads(), dir: engine.downloadsDirectory?.() || '' }
        if (action === 'reveal') return { ok: true, path: await engine.revealDownloads() }
        if (action === 'pause') return { ok: true, ...(await engine.pauseDownload(body.id)) }
        if (action === 'resume') return { ok: true, ...(await engine.resumeDownload(body.id)) }
        if (action === 'open') return { ok: true, ...(await engine.openDownload(body.id)) }
        if (action === 'revealFile') return { ok: true, ...(await engine.revealDownload(body.id)) }
        if (action === 'remove') return { ok: true, ...(await engine.removeDownload(body.id)) }
        if (action === 'setDir') return { ok: true, ...(await engine.setDownloadsDir(body.dir)) }
        throw new Error(`unknown downloads action: ${action}`)
      }
      case 'print': {
        const result = await engine.printPage({
          printBackground: body.printBackground,
          paper: body.paper,
          landscape: body.landscape,
          margins: body.margins,
          preferCSSPageSize: body.preferCSSPageSize,
        })
        return { ok: true, ...result }
      }
      default:
        throw new Error(`unknown command: ${String(body.type)}`)
    }
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    try {
      // No CORS: the engine is loopback-only and consumed through the Host's
      // same-origin proxy (docs/host-proxy.md); browsers cannot reach it.
      if (req.method === 'GET' && url.pathname === '/health') {
        if (tokenOf(req) !== token) return writeJson(res, 401, { ok: false, error: 'unauthorized' })
        return writeJson(res, 200, {
          ok: true,
          chromeVersion: engine.chromeVersion,
          port: actualPort,
          uptimeMs: Date.now() - (engine.startedAt || Date.now()),
          // Configured extension directories (branded Chrome may ignore them).
          extensions: engine.extensions?.length || 0,
          // Live SSE clients; useful for lifecycle debugging and tests.
          clients: clients.size,
          pid: process.pid,
        })
      }

      if (req.method === 'GET' && url.pathname === '/') {
        if (tokenOf(req) !== token) return writeJson(res, 401, { ok: false, error: 'unauthorized' })
        const html = await readFile(join(VIEWER_DIR, 'index.html'), 'utf8')
        const body = html.replaceAll('__TOKEN__', token)
        res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' })
        return res.end(body)
      }

      if (req.method === 'GET' && url.pathname === '/favicon.ico') {
        res.writeHead(204)
        return res.end()
      }

      if (req.method === 'GET' && (url.pathname === '/viewer.js' || url.pathname === '/viewer.css')) {
        const file = join(VIEWER_DIR, url.pathname.slice(1))
        const body = await readFile(file)
        res.writeHead(200, {
          'content-type': MIME[extname(file)] || 'application/octet-stream',
          'cache-control': 'no-store',
        })
        return res.end(body)
      }

      if (req.method === 'GET' && url.pathname === '/events') {
        if (tokenOf(req) !== token) return writeJson(res, 401, { ok: false, error: 'unauthorized' })
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-store, no-transform',
          connection: 'keep-alive',
          'x-accel-buffering': 'no',
        })
        res.write(': connected\n\n')
        clients.add(res)
        cancelOrphanDismiss()
        cancelOrphanFileChooser()
        const state = engine.state()
        sseWrite(res, 'state', state)
        if (latestFrame && latestFrame.tabId === state.activeId) sseWrite(res, 'frame', { ...latestFrame, replayed: true })
        else engine.activeTab()?.requestFrame()
        // Replay M1 state so a viewer that (re)connects mid-dialog or mid-search
        // is in sync without a separate query command.
        const pendingDialog = engine.pendingDialog
        if (pendingDialog) sseWrite(res, 'dialog', pendingDialog)
        const pendingFileChooser = engine.pendingFileChooser
        if (pendingFileChooser) sseWrite(res, 'fileChooser', pendingFileChooser)
        const pendingPermission = engine.pendingPermissionPrompt
        if (pendingPermission) sseWrite(res, 'permissionRequest', pendingPermission)
        const currentFind = engine.currentFind
        if (currentFind) sseWrite(res, 'find', currentFind)
        // Replay the recent download list (protocol allows up to 50 records).
        for (const item of engine.currentDownloads()) sseWrite(res, 'download', item)
        let closed = false
        const cleanup = () => {
          if (closed) return
          closed = true
          clearInterval(heartbeat)
          dropClient(res)
        }
        const heartbeat = setInterval(() => {
          if (closed || res.destroyed || res.writableEnded) {
            cleanup()
            return
          }
          try {
            if (res.write(': ping\n\n') === false) {
              // Slow consumer: wait for drain rather than piling frames up.
              // The stream stays subscribed; abandoning it is handled by close.
            }
          } catch {
            cleanup()
            try {
              res.destroy()
            } catch {
              /* ignore */
            }
          }
        }, 15_000)
        res.on('drain', () => {
          const frame = waitingFrames.get(res)
          waitingFrames.delete(res)
          if (!closed && frame?.tabId === engine.activeId) sseWrite(res, 'frame', frame)
        })
        res.on('close', cleanup)
        res.on('error', cleanup)
        req.on('close', cleanup)
        req.on('error', cleanup)
        if (req.socket) {
          req.socket.on('close', cleanup)
          req.socket.on('error', cleanup)
        }
        if (res.destroyed || req.destroyed) cleanup()
        return
      }

      if (req.method === 'POST' && url.pathname === '/client-log') {
        if (tokenOf(req) !== token) return writeJson(res, 401, { ok: false, error: 'unauthorized' })
        const body = await readBody(req, 64 * 1024)
        const line = `${new Date().toISOString()} ${JSON.stringify(body)}\n`
        const logFile = engine.options?.profileDir ? join(engine.options.profileDir, 'client.log') : ''
        if (logFile) appendFile(logFile, line, { mode: 0o600 }).catch(() => {})
        return writeJson(res, 200, { ok: true })
      }

      if (req.method === 'POST' && url.pathname === '/command') {
        if (tokenOf(req) !== token) return writeJson(res, 401, { ok: false, error: 'unauthorized' })
        const body = await readBody(req, COMMAND_BODY_LIMIT)
        try {
          const result = await dispatch(body)
          return writeJson(res, 200, result)
        } catch (error) {
          const status = Number.isInteger(error?.httpStatus) && error.httpStatus >= 400 && error.httpStatus < 600
            ? error.httpStatus
            : 400
          return writeJson(res, status, { ok: false, error: String(error?.message || error) })
        }
      }

      return writeJson(res, 404, { ok: false, error: 'not found' })
    } catch (error) {
      engine.log('warn', `HTTP handler failed: ${String(error)}`)
      if (!res.headersSent) writeJson(res, 500, { ok: false, error: String(error?.message || error) })
      else res.end()
    }
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, resolve)
  })
  const address = server.address()
  const actualPort = typeof address === 'object' && address ? address.port : port
  // `info` reports the HTTP port the panel should show ("engine port").
  engine.serverPort = actualPort

  const close = async () => {
    cancelOrphanDismiss()
    cancelOrphanFileChooser()
    engine.off('state', onState)
    engine.off('frame', onFrame)
    engine.off('log', onLog)
    engine.off('find', onFind)
    engine.off('zoom', onZoom)
    engine.off('dialog', onDialog)
    engine.off('fileChooser', onFileChooser)
  engine.off('permissionRequest', onPermissionRequest)
  engine.off('window', onWindow)
  engine.off('cft', onCft)
    engine.off('download', onDownload)
    engine.off('print', onPrint)
    engine.off('exit', onExit)
    for (const res of clients) res.end()
    clients.clear()
    await new Promise((resolve) => server.close(resolve))
  }

  return {
    server,
    port: actualPort,
    host,
    url: `http://${host}:${actualPort}/?token=${token}`,
    close,
  }
}
