// Download tracking for the engine (M1b).
//
// Chrome is put in `allowAndName` download mode: files land in the engine's
// download directory named by their GUID, and this module renames them to the
// suggested filename (Chrome-style " (1)", " (2)" suffix on collisions) once
// the transfer completes. That is the only way to know the final path reliably,
// because with plain `allow` Chrome picks its own collision suffix and never
// reports it.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { finished } from 'node:stream/promises'
import { platform } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'

/** Keep at most this many download records (protocol: replay up to 50). */
export const MAX_DOWNLOAD_RECORDS = 50

/** Platform command that opens one saved file with its default application. */
export function openFileOpenerFor(platformName = platform()) {
  if (platformName === 'darwin') return { command: 'open', args: [] }
  if (platformName === 'win32') return { command: 'cmd', args: ['/c', 'start', ''] }
  return { command: 'xdg-open', args: [] }
}

/** Open a saved download with the OS default application (best effort). */
export function openFilePath(path, { enabled = true, platformName = platform(), spawnImpl = spawn } = {}) {
  if (!enabled) return Promise.resolve({ command: '', spawned: false })
  const opener = openFileOpenerFor(platformName)
  return new Promise((resolvePromise, reject) => {
    let child
    try {
      child = spawnImpl(opener.command, [...opener.args, String(path)], { detached: true, stdio: 'ignore' })
    } catch (error) {
      reject(new Error('cannot open the file: ' + String(error?.message || error)))
      return
    }
    child.once('error', (error) => reject(new Error('cannot open the file: ' + String(error?.message || error))))
    child.once('spawn', () => {
      child.unref?.()
      resolvePromise({ command: opener.command, spawned: true })
    })
  })
}

/** Reveal one saved file in the OS file manager (selects it when supported). */
export function revealFilePath(path, { enabled = true, platformName = platform(), spawnImpl = spawn } = {}) {
  if (!enabled) return Promise.resolve({ command: '', spawned: false })
  const target = String(path || '')
  if (!target) return Promise.reject(new Error('no file to reveal'))
  let command
  let args
  if (platformName === 'darwin') {
    command = 'open'
    args = ['-R', target]
  } else if (platformName === 'win32') {
    command = 'explorer'
    args = ['/select,' + target]
  } else {
    command = 'xdg-open'
    args = [dirname(target)]
  }
  return new Promise((resolvePromise, reject) => {
    let child
    try {
      child = spawnImpl(command, args, { detached: true, stdio: 'ignore' })
    } catch (error) {
      reject(new Error('cannot reveal the file: ' + String(error?.message || error)))
      return
    }
    child.once('error', (error) => reject(new Error('cannot reveal the file: ' + String(error?.message || error))))
    child.once('spawn', () => {
      child.unref?.()
      resolvePromise({ command, spawned: true })
    })
  })
}

/** Platform command that opens a directory in the file manager. */
export function revealOpenerFor(platformName = platform()) {
  if (platformName === 'darwin') return { command: 'open', args: [] }
  if (platformName === 'win32') return { command: 'explorer', args: [] }
  return { command: 'xdg-open', args: [] }
}

/**
 * Open `dir` in the platform file manager.
 *
 * `enabled: false` skips the spawn entirely (tests/CI; the protocol allows the
 * reveal command to only report the path). Resolves after the opener process
 * was actually spawned, rejects with a clear error otherwise.
 */
export function revealDirectory(dir, { enabled = true, platformName = platform(), spawnImpl = spawn } = {}) {
  if (!enabled) return Promise.resolve({ command: '', spawned: false })
  const opener = revealOpenerFor(platformName)
  return new Promise((resolvePromise, reject) => {
    let child
    try {
      child = spawnImpl(opener.command, [...opener.args, dir], { detached: true, stdio: 'ignore' })
    } catch (error) {
      reject(new Error(`cannot open the download folder: ${String(error?.message || error)}`))
      return
    }
    child.once('error', (error) => {
      reject(new Error(`cannot open the download folder: ${String(error?.message || error)}`))
    })
    child.once('spawn', () => {
      child.unref?.()
      resolvePromise({ command: opener.command, spawned: true })
    })
  })
}

/** Platform command that hands a URL to the system browser. */
export function externalOpenerFor(platformName = platform()) {
  if (platformName === 'darwin') return { command: 'open', args: [] }
  if (platformName === 'win32') return { command: 'cmd', args: ['/c', 'start', ''] }
  return { command: 'xdg-open', args: [] }
}

/**
 * Open an http(s) URL in the system browser (no shell: argv array only).
 * `enabled: false` skips the spawn entirely (tests/CI).
 */
export function openExternalUrl(url, { enabled = true, platformName = platform(), spawnImpl = spawn } = {}) {
  let parsed
  try {
    parsed = new URL(String(url))
  } catch {
    return Promise.reject(new Error('invalid URL'))
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return Promise.reject(new Error('only http and https URLs can be opened externally'))
  }
  if (!enabled) return Promise.resolve({ command: '', spawned: false })
  const opener = externalOpenerFor(platformName)
  return new Promise((resolvePromise, reject) => {
    let child
    try {
      child = spawnImpl(opener.command, [...opener.args, String(parsed.href)], { detached: true, stdio: 'ignore' })
    } catch (error) {
      reject(new Error(`cannot open the system browser: ${String(error?.message || error)}`))
      return
    }
    child.once('error', (error) => {
      reject(new Error(`cannot open the system browser: ${String(error?.message || error)}`))
    })
    child.once('spawn', () => {
      child.unref?.()
      resolvePromise({ command: opener.command, spawned: true })
    })
  })
}

/** Pick a free `<name>.ext` / `<name> (1).ext` path in `dir`. */
export function uniqueFilePath(dir, filename) {
  const safe = basename(String(filename)).trim() || 'download'
  const extension = extname(safe)
  const stem = safe.slice(0, safe.length - extension.length) || 'download'
  let candidate = join(dir, safe)
  if (!existsSync(candidate)) return candidate
  for (let index = 1; index < 1000; index += 1) {
    candidate = join(dir, `${stem} (${index})${extension}`)
    if (!existsSync(candidate)) return candidate
  }
  throw new Error(`cannot find a free file name for ${safe}`)
}

/** Filesystem-safe timestamp for print output names. */
export function timestampSlug(date = new Date()) {
  const pad = (value, width = 2) => String(value).padStart(width, '0')
  return [
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`,
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${pad(date.getMilliseconds(), 3)}`,
  ].join('-')
}

/** One tracked download; `payload()` is the SSE/`downloads list` shape. */
function payloadOf(record) {
  return {
    id: record.id,
    filename: record.filename,
    state: record.state,
    received: record.received,
    total: record.total,
    path: record.path,
  }
}

export class DownloadManager {
  constructor({ dir, log = () => {}, onEvent = () => {} }) {
    this.dir = dir
    this.log = log
    this.onEvent = onEvent
    this.records = new Map()
    this.order = []
    // Set by setup(): control actions (pause/remove/setDir) talk to the browser
    // target through this connection.
    this.cdp = null
    this.resumeControllers = new Map()
  }

  /** Enable download capture on the browser target and create the directory. */
  async setup(cdp) {
    this.cdp = cdp
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    await cdp.send('Browser.setDownloadBehavior', {
      behavior: 'allowAndName',
      downloadPath: this.dir,
      eventsEnabled: true,
    })
    this.log(`downloads enabled: ${this.dir}`)
  }

  #idOf(params) {
    return String(params?.id || params?.guid || '')
  }

  #emit(record) {
    this.onEvent(payloadOf(record))
  }

  /** `Browser.downloadWillBegin`: a download was started. */
  onWillBegin(params) {
    const id = this.#idOf(params)
    if (!id) return
    const filename = basename(String(params?.suggestedFilename || `download-${id}`)) || `download-${id}`
    const record = { id, filename, state: 'started', received: 0, total: 0, path: '', url: String(params?.url || '') }
    this.records.set(id, record)
    this.order.push(id)
    while (this.order.length > MAX_DOWNLOAD_RECORDS) {
      const oldest = this.order.shift()
      this.records.delete(oldest)
    }
    this.#emit(record)
  }

  /** `Browser.downloadProgress`: progress / completion / cancellation. */
  onProgress(params) {
    const id = this.#idOf(params)
    const record = this.records.get(id)
    if (!record) return
    record.received = Math.max(0, Number(params?.receivedBytes) || 0)
    record.total = Math.max(0, Number(params?.totalBytes) || 0)
    const state = String(params?.state || '')
    if (state === 'completed') {
      try {
        record.path = this.#finalize(record, params)
        record.state = 'completed'
      } catch (error) {
        record.path = ''
        record.state = 'failed'
        this.log(`download ${record.filename} could not be finalized: ${String(error?.message || error)}`)
      }
    } else if (state === 'canceled') {
      record.path = ''
      record.state = 'cancelled'
    } else {
      record.state = 'progress'
    }
    this.#emit(record)
  }

  #finalize(record, params) {
    const source = this.#completedFile(params, record)
    const target = uniqueFilePath(this.dir, record.filename)
    renameSync(source, target)
    record.filename = basename(target)
    return target
  }

  #completedFile(params, record) {
    const reported = String(params?.filePath || '')
    if (reported && existsSync(reported)) return reported
    // `allowAndName` writes the GUID-named file into the download directory.
    const byId = join(this.dir, record.id)
    if (existsSync(byId)) return byId
    const byGuid = join(this.dir, String(params?.guid || ''))
    if (params?.guid && existsSync(byGuid)) return byGuid
    // Last resort: the newest finished file nobody claimed yet.
    const claimed = new Set(
      [...this.records.values()]
        .map((item) => (item.path ? basename(item.path) : ''))
        .filter(Boolean),
    )
    let newest = ''
    let newestAt = -1
    for (const name of readdirSync(this.dir)) {
      if (name.endsWith('.crdownload')) continue
      const file = join(this.dir, name)
      try {
        const stats = statSync(file)
        if (!stats.isFile() || stats.size === 0) continue
        if (stats.mtimeMs > newestAt) {
          newest = file
          newestAt = stats.mtimeMs
        }
      } catch {
        /* skip unreadable entries */
      }
    }
    if (newest) return newest
    throw new Error(`completed download file not found for ${record.filename}`)
  }

  /**
   * Register a file that was saved outside Chrome's download pipeline (saveUrl)
   * as a completed download, emitting the normal SSE `download` event.
   */
  addCompleted({ filename, path, url = '', size = 0 } = {}) {
    const id = `save-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
    const bytes = Math.max(0, Number(size) || 0)
    const record = {
      id,
      filename: basename(String(filename || path || 'download')) || 'download',
      state: 'completed',
      received: bytes,
      total: bytes,
      path: String(path || ''),
      url: String(url || ''),
    }
    this.records.set(id, record)
    this.order.push(id)
    while (this.order.length > MAX_DOWNLOAD_RECORDS) {
      const oldest = this.order.shift()
      this.records.delete(oldest)
    }
    this.#emit(record)
    return { id, filename: record.filename, path: record.path, size: bytes }
  }

  /** Point future downloads at another folder (settings → downloads folder). */
  async setDir(dir) {
    const next = String(dir || '').trim()
    if (!next) throw new Error('downloads directory is empty')
    this.dir = next
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    if (this.cdp) {
      await this.cdp.send('Browser.setDownloadBehavior', {
        behavior: 'allowAndName',
        downloadPath: this.dir,
        eventsEnabled: true,
      })
    }
    this.log(`downloads directory changed: ${this.dir}`)
    return { dir: this.dir }
  }

  #require(id) {
    const record = this.records.get(String(id || ''))
    if (!record) throw new Error('unknown download')
    return record
  }

  /** One record (or null), used by the "open" row action. */
  get(id) {
    return this.records.get(String(id || '')) || null
  }

  #isRunning(record) {
    return record.state === 'started' || record.state === 'progress'
  }

  /** Cancel the browser-side transfer (Chrome discards the partial file). */
  async cancel(id) {
    const record = this.#require(id)
    if (!this.#isRunning(record)) return { cancelled: false, state: record.state }
    if (this.cdp) await this.cdp.send('Browser.cancelDownload', { guid: record.id }).catch(() => {})
    record.state = 'cancelled'
    record.received = 0
    this.#emit(record)
    return { cancelled: true, state: record.state }
  }

  /**
   * Pause an active download. Chrome has no pause API, so the transfer is
   * cancelled and remembered; resume re-fetches the URL from the start.
   */
  async pause(id) {
    const record = this.#require(id)
    if (!this.#isRunning(record)) throw new Error('download is not running')
    if (this.cdp) await this.cdp.send('Browser.cancelDownload', { guid: record.id }).catch(() => {})
    record.state = 'paused'
    record.received = 0
    this.#emit(record)
    return { id: record.id, state: record.state }
  }

  /** Resume a paused/failed download by fetching it again (restarts at 0). */
  async resume(id) {
    const record = this.#require(id)
    if (record.state !== 'paused' && record.state !== 'failed') throw new Error('download is not paused')
    if (!/^https?:\/\//i.test(String(record.url || ''))) throw new Error('this download cannot be resumed')
    let cookieHeader = ''
    if (this.cdp) {
      try {
        const result = await this.cdp.send('Network.getCookies', { urls: [record.url] })
        const cookies = Array.isArray(result?.cookies) ? result.cookies : []
        cookieHeader = cookies.map((item) => item.name + '=' + item.value).join('; ')
      } catch {
        /* cookies are best effort; many links do not need them */
      }
    }
    record.state = 'progress'
    record.received = 0
    this.#emit(record)
    const controller = new AbortController()
    this.resumeControllers.set(record.id, controller)
    try {
      const response = await fetch(record.url, {
        headers: cookieHeader ? { cookie: cookieHeader } : undefined,
        signal: controller.signal,
      })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const total = Number(response.headers.get('content-length')) || 0
      if (total > 0) record.total = total
      const target = uniqueFilePath(this.dir, record.filename)
      const part = target + '.part'
      const output = createWriteStream(part)
      let received = 0
      let emittedAt = 0
      try {
        if (response.body) {
          for await (const chunk of response.body) {
            output.write(chunk)
            received += chunk.length
            record.received = received
            const now = Date.now()
            if (now - emittedAt > 200) {
              emittedAt = now
              this.#emit(record)
            }
          }
        }
        await finished(output)
        renameSync(part, target)
        record.filename = basename(target)
        record.path = target
        record.received = received
        record.total = record.total || received
        record.state = 'completed'
        this.#emit(record)
        return { id: record.id, state: record.state }
      } catch (error) {
        output.destroy()
        try { unlinkSync(part) } catch { /* partial file is best effort */ }
        throw error
      }
    } catch (error) {
      const paused = controller.signal.aborted
      record.state = paused ? 'paused' : 'failed'
      record.received = 0
      this.#emit(record)
      if (!paused) throw error
      return { id: record.id, state: record.state }
    } finally {
      this.resumeControllers.delete(record.id)
    }
  }

  /** Stop a running download and forget it; the saved file is deleted too. */
  async remove(id) {
    const record = this.#require(id)
    const controller = this.resumeControllers.get(record.id)
    if (controller) controller.abort()
    if (this.#isRunning(record) && this.cdp) {
      await this.cdp.send('Browser.cancelDownload', { guid: record.id }).catch(() => {})
    }
    if (record.path) {
      try { unlinkSync(record.path) } catch { /* already gone */ }
    }
    this.records.delete(record.id)
    this.order = this.order.filter((item) => item !== record.id)
    this.onEvent({ id: record.id, state: 'removed', filename: record.filename })
    return { removed: true, filename: record.filename }
  }

  /** Records oldest→newest, capped at MAX_DOWNLOAD_RECORDS. */
  list() {
    return this.order
      .map((id) => this.records.get(id))
      .filter(Boolean)
      .map((record) => payloadOf(record))
  }
}
