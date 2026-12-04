// Minimal Chrome DevTools Protocol client over the remote debugging pipe.
//
// Wire format on the pipe: one JSON message per NUL-terminated chunk. Requests
// carry an id; events carry a method. Flat sessions (Target.attachToTarget with
// flatten: true) are addressed by the sessionId field.

export class CdpError extends Error {
  constructor(method, error) {
    super(`${method}: ${error?.message || 'CDP error'}`)
    this.name = 'CdpError'
    this.method = method
    this.code = error?.code
    this.data = error?.data
  }
}

/**
 * The local deadline elapsed before Chrome answered. Callers can catch this to
 * degrade gracefully instead of turning a stalled renderer into a stalled
 * caller (input dispatch does that; see input.js).
 */
export class CdpTimeoutError extends Error {
  constructor(method, timeoutMs) {
    super(`CDP timeout: ${method}`)
    this.name = 'CdpTimeoutError'
    this.method = method
    this.timeoutMs = timeoutMs
  }
}

export class CdpConnection {
  #read
  #write
  #log
  #buffer = Buffer.alloc(0)
  #pending = new Map()
  #listeners = new Map()
  #nextId = 1
  #closed = false

  constructor({ read, write, log = () => {} }) {
    this.#read = read
    this.#write = write
    this.#log = log
    this.#read.on('data', (chunk) => this.#onData(chunk))
    this.#read.on('close', () => this.#onClose(new Error('CDP pipe closed')))
    this.#read.on('error', (error) => this.#onClose(error))
  }

  send(method, params = {}, sessionId, timeoutMs = 10_000) {
    if (this.#closed) return Promise.reject(new Error(`CDP connection closed (${method})`))
    const id = this.#nextId++
    const message = { id, method, params }
    if (sessionId) message.sessionId = sessionId

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new CdpTimeoutError(method, timeoutMs))
      }, timeoutMs)
      this.#pending.set(id, {
        method,
        resolve: (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        },
      })
      try {
        this.#write.write(JSON.stringify(message) + '\0')
      } catch (error) {
        clearTimeout(timer)
        this.#pending.delete(id)
        reject(error)
      }
    })
  }

  /** Subscribe to events. Handler receives (params, sessionId). */
  on(method, handler) {
    let set = this.#listeners.get(method)
    if (!set) {
      set = new Set()
      this.#listeners.set(method, set)
    }
    set.add(handler)
    return () => {
      set.delete(handler)
      if (set.size === 0) this.#listeners.delete(method)
    }
  }

  close() {
    this.#onClose(new Error('CDP connection disposed'))
  }

  #onData(chunk) {
    this.#buffer = this.#buffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.#buffer, chunk])
    for (;;) {
      const end = this.#buffer.indexOf(0)
      if (end === -1) break
      const raw = this.#buffer.subarray(0, end).toString('utf8')
      this.#buffer = this.#buffer.subarray(end + 1)
      if (!raw) continue
      let message
      try {
        message = JSON.parse(raw)
      } catch (error) {
        this.#log(`bad CDP message: ${String(error)}`)
        continue
      }
      this.#dispatch(message)
    }
  }

  #dispatch(message) {
    if (typeof message.id === 'number') {
      const pending = this.#pending.get(message.id)
      if (!pending) return
      this.#pending.delete(message.id)
      if (message.error) pending.reject(new CdpError(pending.method, message.error))
      else pending.resolve(message.result ?? {})
      return
    }
    if (!message.method) return
    const set = this.#listeners.get(message.method)
    if (!set) return
    for (const handler of [...set]) {
      try {
        handler(message.params ?? {}, message.sessionId)
      } catch (error) {
        this.#log(`CDP event handler failed (${message.method}): ${String(error)}`)
      }
    }
  }

  #onClose(error) {
    if (this.#closed) return
    this.#closed = true
    for (const [id, pending] of this.#pending) {
      this.#pending.delete(id)
      pending.reject(error)
    }
    this.#listeners.clear()
  }
}
