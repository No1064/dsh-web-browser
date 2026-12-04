#!/usr/bin/env node
// CLI entry: start one Chrome engine and its loopback HTTP/SSE surface.
//
// Prints exactly one JSON line on stdout once the engine is ready; logs go to
// stderr so a supervisor can parse the line.
import { randomBytes } from 'node:crypto'
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { ChromeEngine } from './engine.js'
import { startServer } from './server.js'

// util.parseArgs rejects "--window-position -32000,-32000" because the value
// starts with "-"; normalize the space form into "--opt=value" so both CLI
// spellings (and plugin spawn arrays) work for off-screen headed windows.
function normalizeArgv(argv) {
  const next = []
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const value = argv[index + 1]
    if (arg === '--window-position' && value !== undefined && /^-?\d+,-?\d+$/.test(value)) {
      next.push(`--window-position=${value}`)
      index += 1
      continue
    }
    next.push(arg)
  }
  return next
}

const { values } = parseArgs({
  args: normalizeArgv(process.argv.slice(2)),
  allowPositionals: false,
  options: {
    profile: { type: 'string', default: '.data/profile' },
    port: { type: 'string', default: '0' },
    host: { type: 'string', default: '127.0.0.1' },
    chrome: { type: 'string' },
    // Chrome source: auto | branded | cft | <absolute path> (P0.2b).
    'chrome-binary': { type: 'string' },
    // Repeatable: --extension <dir> --extension <dir>. Chrome for Testing only;
    // branded Chrome 137+ silently ignores --load-extension.
    extension: { type: 'string', multiple: true, default: [] },
    // System Chrome "User Data" roots for extension discovery (tests/local).
    'chrome-user-data-root': { type: 'string', multiple: true, default: [] },
    // Locale for __MSG_ extension names/descriptions (defaults to system).
    'extension-locale': { type: 'string' },
    // Only allow the extensions passed via --extension (Playwright-style pair).
    'disable-extensions-except': { type: 'boolean', default: false },
    headless: { type: 'boolean', default: false },
    'no-sandbox': { type: 'boolean', default: false },
    width: { type: 'string', default: '1280' },
    height: { type: 'string', default: '860' },
    dpr: { type: 'string', default: '2' },
    quality: { type: 'string', default: '70' },
    'max-fps': { type: 'string', default: '60' },
    // Cap on the screencast scale (device pixels per CSS pixel). The panel
    // decodes every frame, so a 2x stream of a large Retina panel is ~1MB/JPEG at
    // 30fps and stalls its renderer; 1.5x upscaled in the canvas looks the same.
    'stream-dpr': { type: 'string', default: '2' },
    'allow-eval': { type: 'boolean', default: false },
    // Cold-start session restore (tabs/active) from <profile>/session.json.
    'no-restore-session': { type: 'boolean', default: false },
    // Page permission prompts auto-deny after this timeout (ms).
    'permission-prompt-timeout': { type: 'string' },
    // CfT distribution kernel (docs/cft-protocol.md).
    'cft-manifest': { type: 'string' },
    'cft-cache': { type: 'string' },
    'cft-update-url': { type: 'string' },
    'cft-mirror': { type: 'string' },
    'cft-keep-versions': { type: 'string' },
    // Test/local mock opt-in: allow http archives from explicit hosts.
    'cft-allow-insecure': { type: 'boolean', default: false },
    'cft-allowed-hosts': { type: 'string' },
    // Headed smooth mode: place the window off-screen instead of minimising.
    'window-position': { type: 'string' },
    offscreen: { type: 'boolean', default: false },
    // Headless GPU fallback: force SwiftShader software rendering (macOS
    // otherwise uses ANGLE/Metal, which is ~2x faster for screencast).
    swiftshader: { type: 'boolean', default: false },
    // M1b: default is <profile>/downloads; tests/CI can point it at a temp dir.
    'downloads-dir': { type: 'string' },
    // Tests/CI: report the download directory without opening the file manager.
    'no-reveal': { type: 'boolean', default: false },
    // UA compatibility: 'chrome' (branded Chrome UA + client hints), an explicit
    // UA string, or empty (native HeadlessChrome UA).
    'user-agent': { type: 'string' },
    debug: { type: 'boolean', default: false },
  },
})

function log(line) {
  process.stderr.write(`[chrome-engine] ${line}\n`)
}

function parsePositiveInt(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  const parsed = Number.parseInt(String(value), 10)
  if (!Number.isFinite(parsed) || parsed < 0) return fallback
  return Math.min(parsed, max)
}

const extensionPaths = values.extension || []
const profileDir = resolve(String(values.profile))

const engine = new ChromeEngine({
  chromePath: values.chrome,
  chromeBinary: values['chrome-binary'] || undefined,
  chromeUserDataRoots: values['chrome-user-data-root'] || [],
  extensionLocale: values['extension-locale'] || undefined,
  profileDir,
  extensions: extensionPaths,
  disableExtensionsExcept: values['disable-extensions-except'] ? true : false,
  headless: values.headless,
  noSandbox: values['no-sandbox'],
  width: parsePositiveInt(values.width, 1280, 4096),
  height: parsePositiveInt(values.height, 860, 4096),
  dpr: Number(values.dpr) || 2,
  quality: parsePositiveInt(values.quality, 70, 95),
  maxFps: parsePositiveInt(values['max-fps'], 60, 60),
  streamDpr: Math.min(Math.max(Number(values['stream-dpr']) || 2, 1), 3),
  allowEval: values['allow-eval'],
  restoreSession: !values['no-restore-session'],
  permissionPromptTimeoutMs: Number(values['permission-prompt-timeout']) || undefined,
  cftManifest: values['cft-manifest'],
  cftCache: values['cft-cache'],
  cftUpdateUrl: values['cft-update-url'],
  cftMirror: values['cft-mirror'],
  cftKeepVersions: Number(values['cft-keep-versions']) || undefined,
  cftAllowInsecure: values['cft-allow-insecure'],
  cftAllowedHosts: values['cft-allowed-hosts'],
  windowPosition: values['window-position'],
  offscreen: values.offscreen,
  swiftshader: values.swiftshader,
  downloadsDir: values['downloads-dir'],
  reveal: !values['no-reveal'],
  userAgent: values['user-agent'] ?? '',
  debug: values.debug,
})

engine.on('log', (entry) => {
  if (entry.level === 'debug' && !values.debug) return
  log(`${entry.level} ${entry.message}`)
})

let server
let shuttingDown = false
const pidFile = join(profileDir, 'engine.pid')

function removePidFile() {
  try {
    const data = JSON.parse(readFileSync(pidFile, 'utf8'))
    if (Number(data?.pid) === process.pid) unlinkSync(pidFile)
  } catch {
    /* absent or already gone */
  }
}

async function shutdown(code) {
  if (shuttingDown) return
  shuttingDown = true
  try {
    await server?.close()
  } catch {
    /* ignore */
  }
  try {
    await engine.dispose()
  } catch {
    /* ignore */
  }
  removePidFile()
  process.exit(code)
}

process.on('SIGINT', () => void shutdown(0))
process.on('SIGTERM', () => void shutdown(0))
process.on('uncaughtException', (error) => {
  log(`uncaught: ${error?.stack || String(error)}`)
  void shutdown(1)
})
process.on('unhandledRejection', (error) => {
  log(`unhandled rejection: ${error?.stack || String(error)}`)
  void shutdown(1)
})

try {
  await engine.start()
} catch (error) {
  log(`start failed: ${error?.stack || String(error)}`)
  process.exit(1)
}

const token = String(process.env.DSH_ENGINE_TOKEN || randomBytes(24).toString('hex'))
server = await startServer({
  engine,
  token,
  port: parsePositiveInt(values.port, 0, 65535),
  host: String(values.host),
})

try {
  writeFileSync(pidFile, JSON.stringify({ pid: process.pid, port: server.port, startedAt: Date.now() }), { mode: 0o600 })
} catch (error) {
  log(`pid file: ${String(error?.message || error)}`)
}
process.on('exit', removePidFile)

engine.on('exit', () => {
  if (!shuttingDown) {
    log('Chrome exited; shutting the engine down')
    void shutdown(1)
  }
})

process.stdout.write(
  `${JSON.stringify({
    ok: true,
    url: server.url,
    host: server.host,
    port: server.port,
    token,
    pid: process.pid,
    chromeVersion: engine.chromeVersion,
  })}\n`,
)
