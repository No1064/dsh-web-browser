import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { startServer } from './server.js'

async function openEvents(baseUrl, signal) {
  const response = await fetch(baseUrl + '/events?token=test', { signal })
  assert.equal(response.status, 200)
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  return async () => {
    for (;;) {
      const end = buffer.indexOf('\n\n')
      if (end >= 0) {
        const entry = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        const match = /^event: (.+)\ndata: (.+)$/.exec(entry)
        if (match) return [match[1], JSON.parse(match[2])]
        continue
      }
      const { done, value } = await reader.read()
      assert.equal(done, false, 'SSE closed before the expected event')
      buffer += value
    }
  }
}

test('replays an active static frame on remount and requests missing frames', async (t) => {
  const engine = new EventEmitter()
  let captures = 0
  Object.assign(engine, {
    activeId: 'a',
    state: () => ({ activeId: engine.activeId }),
    activeTab: () => ({ requestFrame: () => { captures += 1 } }),
    currentDownloads: () => [],
    log() {},
  })
  const { port, close } = await startServer({ engine, token: 'test' })
  const abort = new AbortController()
  t.after(async () => {
    abort.abort()
    await close()
  })
  const baseUrl = 'http://127.0.0.1:' + port
  const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(5000)])
  const frame = { tabId: 'a', seq: 1, data: 'static JPEG' }
  engine.emit('frame', frame)
  const remounted = await openEvents(baseUrl, signal)
  assert.deepEqual(await remounted(), ['state', { activeId: 'a' }])
  assert.deepEqual(await remounted(), ['frame', { ...frame, replayed: true }])
  assert.equal(captures, 0)

  engine.activeId = 'b'
  const tabSwitched = await openEvents(baseUrl, signal)
  assert.deepEqual(await tabSwitched(), ['state', { activeId: 'b' }])
  assert.equal(captures, 1)
  engine.emit('frame', frame)
  const activeFrame = { tabId: 'b', seq: 1, data: 'new tab JPEG' }
  engine.emit('frame', activeFrame)
  assert.deepEqual(await tabSwitched(), ['frame', activeFrame])

  const recovery = await fetch(baseUrl + '/command?token=test', {
    method: 'POST',
    signal,
    body: JSON.stringify({ type: 'requestFrame' }),
  })
  assert.deepEqual(await recovery.json(), { ok: true })
  assert.equal(captures, 2)
})

test('delivers the newest frame after a slow client drains', async (t) => {
  const engine = new EventEmitter()
  Object.assign(engine, {
    activeId: 'a',
    state: () => ({ activeId: engine.activeId }),
    activeTab: () => ({ requestFrame() {} }),
    currentDownloads: () => [],
    log() {},
  })
  const { port, close } = await startServer({ engine, token: 'test' })
  const abort = new AbortController()
  t.after(async () => {
    abort.abort()
    await close()
  })
  const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(5000)])
  const next = await openEvents('http://127.0.0.1:' + port, signal)
  assert.deepEqual(await next(), ['state', { activeId: 'a' }])

  // The first write exceeds the socket high-water mark. The next two frames
  // arrive before drain, and only the last should be delivered afterward.
  const largeFrame = { tabId: 'a', seq: 1, data: 'a'.repeat(1024 * 1024) }
  const lastFrame = { tabId: 'a', seq: 3, data: 'last JPEG' }
  engine.emit('frame', largeFrame)
  engine.emit('frame', { tabId: 'a', seq: 2, data: 'superseded JPEG' })
  engine.emit('frame', lastFrame)
  assert.deepEqual(await next(), ['frame', largeFrame])
  assert.deepEqual(await next(), ['frame', lastFrame])
})
