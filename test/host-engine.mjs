// Test the Host proxy without a GUI or network dependency. When available,
// also smoke-test the real engine with Chrome for Testing and a fresh profile.
import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { apply, API_PREFIX } from '../index.js'
import { readEngineSession } from '../src/engine-host.js'

const work = await mkdtemp(join(tmpdir(), 'dsh-web-host-'))
const cleanups = []

function mount(config) {
  const routes = new Map()
  apply({
    connection: { fetch: { register(route) {
      routes.set(route.path, route)
      return () => routes.delete(route.path)
    } } },
    effect(fn) { cleanups.push(fn()) },
  }, config)
  return (path, { body, ...options } = {}) => {
    const url = 'http://localhost' + API_PREFIX + path
    const route = routes.get(new URL(url).pathname)
    return route.fetch(new Request(url, body ? {
      ...options, method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    } : options))
  }
}

async function until(action, condition, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  let result
  do {
    result = await action()
    if (condition(result)) return result
    await pause(50)
  } while (Date.now() < deadline)
  throw new Error('condition not met: ' + JSON.stringify(result))
}

async function statusOf(response) {
  return { status: response.status, ...(await response.json()) }
}

function writeFixture(path, countPath) {
  return writeFile(path, [
    "import { createServer } from 'node:http'",
    "import { appendFileSync, existsSync } from 'node:fs'",
    'const countPath = ' + JSON.stringify(countPath),
    "appendFileSync(countPath, 'launch\\n')",
    "const token = process.env.DSH_ENGINE_TOKEN",
    "const chromePath = process.argv[process.argv.indexOf('--chrome-binary') + 1]",
    "if (!existsSync(countPath + '.ready')) {",
    "  console.error('Chrome is not executable', token)",
    '  process.exit(1)',
    '}',
    'const server = createServer((request, response) => {',
    '  const url = new URL(request.url, "http://localhost")',
    "  if ((request.headers['x-token'] || url.searchParams.get('token')) !== token) {",
    '    response.writeHead(401).end()',
    '    return',
    '  }',
    "  if (url.pathname === '/events') {",
    "    response.writeHead(200, { 'content-type': 'text/event-stream' }).end('event: state\\ndata: {}\\n\\n')",
    '    return',
    '  }',
    "  response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, pid: process.pid, chromePath }))",
    '})',
    "server.listen(0, '127.0.0.1', () => console.log(JSON.stringify({ ok: true, port: server.address().port })))",
  ].join('\n'))
}

try {
  const enginePath = join(work, 'fixture.mjs')
  const countPath = join(work, 'launches')
  const profile = join(work, 'profile')
  const chromeBinary = join(work, 'Fixture Browser')
  const token = 'host-test-token'
  await writeFixture(enginePath, countPath)
  const proxy = mount({ enginePath, profile, chromeBinary, token, preferDedicated: false, reveal: false })
  const health = async (query = '') => statusOf(await proxy('/health' + query))

  const viewer = await proxy('/viewer?browser=' + encodeURIComponent('/ignored viewer document request'))
  assert.equal(viewer.status, 200)
  assert.match(await viewer.text(), /id="screen"/)
  const js = await proxy('/viewer.js')
  assert.equal(js.status, 200)
  assert.match(await js.text(), /apiBase/)
  const canceled = AbortSignal.abort()
  assert.equal((await proxy('/health', { signal: canceled })).status, 499)
  // Renderer diagnostics are recorded by the Host itself (no engine, no launch).
  assert.equal((await proxy('/client-log', { body: { message: 'webview: test' } })).status, 200)
  await assert.rejects(access(countPath), { code: 'ENOENT' })
  console.log('PASS viewer, static assets, canceled requests and logging stay lazy')

  // "Open in default browser" is routed through the Host so every platform uses
  // the OS default browser. reveal:false keeps the test from launching one.
  const opened = await statusOf(await proxy('/open-external', { body: { url: 'https://example.com/' } }))
  assert.equal(opened.ok, true, JSON.stringify(opened))
  assert.equal(opened.spawned, false)
  const badUrl = await statusOf(await proxy('/open-external', { body: { url: 'javascript:alert(1)' } }))
  assert.equal(badUrl.ok, false)
  assert.match(badUrl.error, /http and https/)
  console.log('PASS open-external route validates and hands the URL to the Host')

  const invalidQuery = '?browser=' + encodeURIComponent(join(work, 'Unlisted Browser'))
  const invalid = await until(() => health(invalidQuery), (result) => result.code === 'engine_start_failed')
  assert.match(invalid.error, /重新选择已安装的浏览器/)
  await assert.rejects(access(countPath), { code: 'ENOENT' })

  const first = await Promise.all([health(), proxy('/command', { body: { type: 'info' } }).then(statusOf), proxy('/events').then(statusOf)])
  assert(first.every((result) => result.status === 503 && result.code === 'engine_starting'))
  const failure = await until(health, (result) => result.code === 'engine_start_failed')
  assert.equal(failure.status, 503)
  assert.match(failure.error, /安装 Chrome、Edge 或 Chromium/)
  assert(!JSON.stringify(failure).includes(token))
  await writeFile(countPath + '.ready', '')
  for (let index = 0; index < 3; index++) assert.deepEqual(await health(), failure)
  assert.equal((await readFile(countPath, 'utf8')).trim().split('\n').length, 1)
  console.log('PASS one startup attempt across routes and actionable failure retained without leaking token')

  assert.equal((await health('?retry=1')).code, 'engine_starting')
  const ready = await until(health, (result) => result.ok)
  const selectedQuery = '?browser=' + encodeURIComponent(chromeBinary)
  assert.equal((await health(selectedQuery)).pid, ready.pid)
  const otherQuery = '?browser=' + encodeURIComponent(join(work, 'Different Browser'))
  assert.equal((await health(otherQuery)).code, 'engine_browser_conflict')
  assert.equal((await proxy('/events' + otherQuery)).status, 409)
  assert.equal((await proxy('/command' + otherQuery, { body: { type: 'info' } })).status, 409)
  const events = await proxy('/events' + selectedQuery)
  assert.equal(events.status, 200)
  assert.match(await events.text(), /event: state/)
  assert.equal((await proxy('/command' + selectedQuery, { body: { type: 'info' } })).status, 200)

  const legacySession = await readEngineSession(profile)
  delete legacySession.browserPath
  await writeFile(join(profile, 'engine-session.json'), JSON.stringify(legacySession))
  const reused = mount({ enginePath, profile, chromeBinary, token, preferDedicated: false })
  const reusedHealth = async (query = '') => statusOf(await reused('/health' + query))
  assert.equal((await until(() => reusedHealth(selectedQuery), (result) => result.ok)).pid, ready.pid)
  assert.equal((await readFile(countPath, 'utf8')).trim().split('\n').length, 2)
  process.kill(ready.pid, 'SIGTERM')
  await until(() => readEngineSession(profile), (session) => !session)
  assert.equal((await reusedHealth()).code, 'engine_disconnected')
  const recovered = await until(reusedHealth, (result) => result.ok && result.pid !== ready.pid)
  assert.equal((await reusedHealth(selectedQuery)).pid, recovered.pid)
  assert.equal((await health(selectedQuery)).code, 'engine_starting')
  assert.equal((await until(health, (result) => result.ok)).pid, recovered.pid)
  assert.equal((await readFile(countPath, 'utf8')).trim().split('\n').length, 3)
  console.log('PASS explicit retry, browser choice retained on reuse, and lazy recovery after exit')

  const cft = process.env.DSH_TEST_CHROME || join(homedir(), '.dsh/chrome-panel/cft/159.0.8154.6/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing')
  const runRealSmoke = process.env.DSH_TEST_CHROME || await access(cft).then(() => true, () => false)
  if (runRealSmoke) {
    const realProxy = mount({ profile: join(work, 'real-profile'), chromeBinary: cft, headless: true, noSandbox: true })
    const realHealth = async () => statusOf(await realProxy('/health'))
    const result = await until(realHealth, (state) => state.code !== 'engine_starting', 35_000)
    assert.equal(result.ok, true, JSON.stringify(result))
    const open = await realProxy('/command', { body: { type: 'open', url: 'about:blank' } })
    assert.equal((await open.json()).ok, true)
    const info = await realProxy('/command', { body: { type: 'info' } })
    assert.match((await info.json()).chromeVersion, /Chrome/)
    const page = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' }).end('<title>Permission test</title>')
    })
    await new Promise((resolve) => page.listen(0, '127.0.0.1', resolve))
    try {
      const origin = 'http://127.0.0.1:' + page.address().port
      const command = (body) => realProxy('/command', { body }).then(statusOf)
      assert.equal((await command({ type: 'open', url: origin })).ok, true)
      await until(() => command({ type: 'permissions', action: 'get', origin }), (result) => result.ok && result.origin === origin)
      for (const setting of ['granted', 'denied', 'prompt']) {
        const changed = await command({ type: 'permissions', action: 'set', origin, name: 'microphone', setting })
        assert.equal(changed.ok, true, JSON.stringify(changed))
        const result = await command({ type: 'permissions', action: 'get', origin })
        assert.equal(result.permissions?.microphone, setting)
      }
      const stale = await command({ type: 'permissions', action: 'set', origin: 'https://example.invalid', name: 'microphone', setting: 'granted' })
      assert.equal(stale.ok, false)
      assert.match(stale.error, /active site changed/i)
    } finally {
      await new Promise((resolve) => page.close(resolve))
    }

    // Switching browsers must restart onto the requested binary. rc.27 threw
    // here (chaining .catch on a void stopEngine) and, once that was fixed,
    // still started the dedicated build because an explicit choice was
    // rewritten to the "preferred" one.
    const branded = process.env.DSH_TEST_CHROME_ALT || join('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    const brandedExists = await access(branded).then(() => true, () => false)
    if (brandedExists) {
      const before = await statusOf(await realProxy('/health'))
      const switched = await until(
        () => realProxy('/health?browser=' + encodeURIComponent(branded)).then(statusOf),
        (state) => state.ok === true || state.code === 'engine_start_failed',
        60_000,
      )
      assert.equal(switched.ok, true, JSON.stringify(switched))
      assert.notEqual(switched.pid, before.pid, 'switching restarts the engine')
      const brandedInfo = await statusOf(await realProxy('/command?browser=' + encodeURIComponent(branded), { body: { type: 'info' } }))
      assert.equal(brandedInfo.ok, true, JSON.stringify(brandedInfo))
      assert.match(brandedInfo.chromeVersion, /Chrome\//)
      const back = await until(
        () => realProxy('/health?browser=' + encodeURIComponent(cft)).then(statusOf),
        (state) => state.ok === true || state.code === 'engine_start_failed',
        60_000,
      )
      assert.equal(back.ok, true, JSON.stringify(back))
      assert.notEqual(back.pid, switched.pid, 'switching back restarts again')
      console.log('PASS switching browsers restarts onto the requested binary and back')
    } else {
      console.log('SKIP browser switch smoke: no branded Chrome at ' + branded)
    }
    console.log('PASS real Chromium engine health, browsing and origin-scoped permissions via the Host proxy')
  } else {
    console.log('SKIP real Chromium smoke: set DSH_TEST_CHROME to a Chrome for Testing executable')
  }
} finally {
  for (const cleanup of cleanups.reverse()) cleanup?.()
  await until(async () => Promise.all(['profile', 'real-profile'].map((dir) => readEngineSession(join(work, dir)))), (sessions) => sessions.every((session) => !session))
  await rm(work, { recursive: true, force: true })
}
