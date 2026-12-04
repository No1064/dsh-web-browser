// The "open in default browser" action must use the OS default browser on every
// platform, never a hard-coded Chrome path.
import { strict as assert } from 'node:assert'
import { EventEmitter } from 'node:events'
import { externalOpenerFor, normalizeExternalUrl, openInDefaultBrowser } from '../src/open-external.js'

assert.deepEqual(externalOpenerFor('darwin'), { command: 'open', args: [] })
assert.deepEqual(externalOpenerFor('win32'), { command: 'cmd', args: ['/c', 'start', ''] })
assert.deepEqual(externalOpenerFor('linux'), { command: 'xdg-open', args: [] })

assert.equal(normalizeExternalUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1')
assert.equal(normalizeExternalUrl('http://127.0.0.1:8080/'), 'http://127.0.0.1:8080/')
assert.throws(() => normalizeExternalUrl('file:///etc/passwd'), /http and https/)
assert.throws(() => normalizeExternalUrl('javascript:alert(1)'), /http and https/)
assert.throws(() => normalizeExternalUrl('not a url'), /invalid URL/)

const skipped = await openInDefaultBrowser('https://example.com/', { enabled: false })
assert.deepEqual(skipped, { command: '', spawned: false })

function fakeSpawn(calls) {
  return (command, args) => {
    calls.push({ command, args })
    const child = new EventEmitter()
    child.unref = () => {}
    queueMicrotask(() => child.emit('spawn'))
    return child
  }
}

const calls = []
const opened = await openInDefaultBrowser('https://example.com/x', { platformName: 'darwin', spawnImpl: fakeSpawn(calls) })
assert.equal(opened.spawned, true)
assert.deepEqual(calls, [{ command: 'open', args: ['https://example.com/x'] }])

const winCalls = []
await openInDefaultBrowser('https://example.com/y', { platformName: 'win32', spawnImpl: fakeSpawn(winCalls) })
assert.deepEqual(winCalls, [{ command: 'cmd', args: ['/c', 'start', '', 'https://example.com/y'] }])

const failSpawn = () => {
  const child = new EventEmitter()
  child.unref = () => {}
  queueMicrotask(() => child.emit('error', new Error('no handler')))
  return child
}
await assert.rejects(openInDefaultBrowser('https://example.com/z', { platformName: 'linux', spawnImpl: failSpawn }), /cannot open the default browser/)

console.log('PASS default-browser opening uses the platform opener and validates URLs')
