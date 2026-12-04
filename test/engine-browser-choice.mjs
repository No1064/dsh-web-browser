// A machine with only a system browser (Edge/Chrome) must still get the system
// engine: preferring a plugin-owned Chromium is a preference, not a hard gate.
import { strict as assert } from 'node:assert'
import { EventEmitter } from 'node:events'
import { isOfferedBrowser, pickEngineBrowser, stopEngine } from '../src/engine-host.js'

const edge = { id: 'edge', name: 'Microsoft Edge', path: 'C:\\Edge\\msedge.exe', supported: true, dedicated: false }
const cft = { id: 'cft', name: 'Chrome for Testing', path: '/cft/chrome', supported: true, dedicated: true }
const chrome = { id: 'chrome', name: 'Google Chrome', path: '/chrome', supported: true, dedicated: false }

assert.deepEqual(pickEngineBrowser({ browsers: [cft, edge], recommended: 'edge' }, { preferDedicated: true }), cft, 'dedicated browser wins')
assert.deepEqual(pickEngineBrowser({ browsers: [edge], recommended: 'edge' }, { preferDedicated: true }), edge, 'system-only machine still picks Edge')
assert.deepEqual(pickEngineBrowser({ browsers: [chrome, edge], recommended: 'edge' }, { preferDedicated: true }), edge, 'follows the recommended system browser')
assert.deepEqual(pickEngineBrowser({ browsers: [cft, edge], recommended: 'edge' }, { preferDedicated: false }), edge, 'preferDedicated=false ignores the dedicated one')
assert.deepEqual(pickEngineBrowser({ browsers: [cft], recommended: 'cft' }, { preferDedicated: false }), cft, 'falls back to the first entry')
assert.equal(pickEngineBrowser({ browsers: [] }, { preferDedicated: true }), null, 'empty catalog yields null')
assert.equal(pickEngineBrowser(null, {}), null, 'missing catalog yields null')

// The chooser lists installed system browsers even when a dedicated build makes
// `browsers` shrink to that build alone, so they must stay selectable.
const dedicatedOnlyCatalog = { browsers: [cft], installedBrowsers: [chrome, edge], recommended: 'cft' }
assert.equal(isOfferedBrowser(dedicatedOnlyCatalog, '/chrome'), true, 'system browser stays selectable next to a dedicated build')
assert.equal(isOfferedBrowser({ browsers: [cft], installedBrowsers: [] }, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), false, 'unlisted path is rejected')
assert.equal(isOfferedBrowser({ browsers: [cft] }, '/cft/chrome'), true, 'dedicated build is selectable')
assert.equal(isOfferedBrowser(null, '/chrome'), false, 'missing catalog offers nothing')

// Switching browsers awaits the old process instead of a fixed delay, so the
// profile lock is released before the next Chrome starts. A void return here
// crashed the Host switch path (rc.27) once a caller chained .catch().
const child = new EventEmitter()
child.exitCode = null
child.signalCode = null
const signals = []
child.kill = (signal) => { signals.push(signal); setTimeout(() => { child.exitCode = 0; child.emit('exit', 0, null) }, 5) }
const stopping = stopEngine({ owned: true, child })
assert(stopping instanceof Promise, 'stopEngine returns a promise callers can await/chain')
await stopping
assert.deepEqual(signals, ['SIGTERM'], 'graceful stop first')
assert.equal(await stopEngine({ owned: false, child: new EventEmitter() }), undefined, 'engines we do not own are left alone')
assert.equal(await stopEngine(null), undefined, 'missing handle is a no-op')
console.log('PASS engine browser choice prefers dedicated but accepts system browsers')
