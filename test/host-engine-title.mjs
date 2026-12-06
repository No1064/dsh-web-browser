// Regression: a page that changes document.title after load must update the tab
// title. CDP emits no title-change event, so the engine polls titles; this test
// drives the real engine CLI (no Host/GUI needed) and watches the SSE state.
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as pause } from 'node:timers/promises'

const here = dirname(fileURLToPath(import.meta.url))
const enginePath = join(here, '..', 'engine', 'src', 'index.js')
const cft = process.env.DSH_TEST_CHROME || join(homedir(), '.dsh/chrome-panel/cft/159.0.8154.6/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing')
const available = await access(cft).then(() => true, () => false)
if (!available && !process.env.DSH_TEST_CHROME) {
  console.log('SKIP engine title polling: set DSH_TEST_CHROME to a Chrome for Testing executable')
  process.exit(0)
}

const work = await mkdtemp(join(tmpdir(), 'dsh-engine-title-'))
const page = createServer((_request, response) => {
  response.writeHead(200, { 'content-type': 'text/html' }).end(
    '<!doctype html><title>First Title</title><body>title probe' +
    '<script>setTimeout(function () { document.title = "Second Title" }, 600)</script>',
  )
})
await new Promise((resolve) => page.listen(0, '127.0.0.1', resolve))

const child = spawn(process.execPath, [enginePath, '--profile', join(work, 'profile'), '--port', '0', '--headless', '--no-sandbox', '--chrome-binary', cft], {
  stdio: ['ignore', 'pipe', 'ignore'],
  env: { ...process.env, DSH_TEST_CHROME: process.env.DSH_TEST_CHROME || '' },
})
let exitCode = null
child.on('exit', (code) => { exitCode = code })
try {
  const ready = await new Promise((resolve, reject) => {
    let buffer = ''
    const timer = setTimeout(() => reject(new Error('engine start timeout')), 40_000)
    child.stdout.on('data', (chunk) => {
      buffer += chunk
      const line = buffer.split('\n').find((item) => item.trim().startsWith('{'))
      if (line) { clearTimeout(timer); resolve(JSON.parse(line)) }
    })
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error('engine exited early: ' + code)) })
  })
  const base = 'http://127.0.0.1:' + ready.port
  const token = encodeURIComponent(ready.token)
  const controller = new AbortController()
  const events = await fetch(base + '/events?token=' + token, { signal: controller.signal })
  assert.equal(events.status, 200)
  const opened = await fetch(base + '/command?token=' + token, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'open', url: 'http://127.0.0.1:' + page.address().port }),
  })
  assert.equal(opened.status, 200)
  assert.equal((await opened.json()).ok, true)

  const decoder = new TextDecoder()
  const titles = new Set()
  let buffer = ''
  const timer = setTimeout(() => controller.abort(), 20_000)
  try {
    for await (const chunk of events.body) {
      buffer += decoder.decode(chunk, { stream: true })
      let index
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 1)
        if (!line.startsWith('data: ')) continue
        try {
          const state = JSON.parse(line.slice(6))
          for (const tab of state.tabs || []) if (tab.title) titles.add(tab.title)
        } catch { /* partial line */ }
      }
      if (titles.has('Second Title')) break
    }
  } catch {
    /* aborted by the timeout: asserted below */
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
  assert.ok(titles.has('Second Title'), 'tab title never updated: ' + JSON.stringify([...titles]))
  console.log('PASS engine tab title follows in-page document.title changes')
} finally {
  child.kill()
  for (let attempt = 0; attempt < 40 && exitCode === null; attempt += 1) await pause(50)
  await new Promise((resolve) => page.close(resolve))
  await rm(work, { recursive: true, force: true })
}