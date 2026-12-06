// Locate and launch Google Chrome with a CDP pipe attached.
//
// The pipe keeps the DevTools endpoint off the loopback network: only this
// process can talk CDP to the browser. That is the security boundary the panel
// relies on.
import { spawn } from 'node:child_process'
import { accessSync, chmodSync, constants, mkdirSync, readdirSync, statSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { join, resolve } from 'node:path'

const MAC_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  join(homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
]
// Windows ships Edge on every supported install; it is a Chromium build with
// the CDP pipe, so a fresh profile can work without downloading CfT.
const WIN_CHROMIUM_SUFFIXES = [
  ['Google', 'Chrome', 'Application', 'chrome.exe'],
  ['Microsoft', 'Edge', 'Application', 'msedge.exe'],
]


/**
 * Find a Chrome for Testing build cached by Playwright. Using CfT keeps the
 * user's own Google Chrome.app free: launching branded Chrome headless makes
 * macOS treat Chrome as already running, so double-clicking the user's Chrome
 * activates the invisible headless instance and quitting it kills the engine.
 * CfT is a separate app bundle, supports --load-extension, and shares our
 * dedicated profile. Returns '' when no CfT cache exists.
 */
export function findChromeForTesting() {
  const roots = []
  if (process.env.PLAYWRIGHT_BROWSERS_PATH) roots.push(process.env.PLAYWRIGHT_BROWSERS_PATH)
  if (process.env.LOCALAPPDATA) roots.push(join(process.env.LOCALAPPDATA, 'ms-playwright'))
  roots.push(join(homedir(), 'Library/Caches/ms-playwright'))
  roots.push(join(homedir(), '.cache/ms-playwright'))
  const seen = new Set()
  for (const root of roots) {
    if (!root || seen.has(root)) continue
    seen.add(root)
    let entries
    try {
      entries = readdirSync(root, { withFileTypes: true })
    } catch {
      continue
    }
    const builds = entries
      .filter((entry) => entry.isDirectory() && /^chromium-\d+$/.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => Number(b.slice('chromium-'.length)) - Number(a.slice('chromium-'.length)))
    for (const build of builds) {
      const base = join(root, build)
      let subdirs = []
      try {
        subdirs = readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
      } catch {
        continue
      }
      const candidates = []
      if (platform() === 'darwin') {
        for (const sub of subdirs.filter((name) => name.startsWith('chrome-mac'))) {
          candidates.push(join(base, sub, 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'))
        }
      } else if (platform() === 'win32') {
        for (const sub of ['chrome-win64', 'chrome-win']) candidates.push(join(base, sub, 'chrome.exe'))
      } else {
        for (const sub of ['chrome-linux64', 'chrome-linux']) candidates.push(join(base, sub, 'chrome'))
      }
      const found = candidates.find(isExecutable)
      if (found) return found
    }
  }
  return ''
}

/** Default on-screen window position (existing behaviour). */
export const DEFAULT_WINDOW_POSITION = '80,80'
/** Off-screen position used by the headed "smooth mode": frames keep flowing,
 * the window is not minimised (minimising stops screencast frames). */
export const OFFSCREEN_WINDOW_POSITION = '-32000,-32000'

const LINUX_BINARIES = [
  'google-chrome',
  'google-chrome-stable',
  'chromium',
  'chromium-browser',
  'google-chrome-beta',
  'microsoft-edge',
  'microsoft-edge-stable',
]

export function isExecutable(file) {
  try {
    accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Resolve the *branded* (user-installed) Chrome, never a Playwright CfT cache.
 * Used by `chromeBinary: 'branded'`; tests can point DSH_BRANDED_CHROME_PATH at
 * a wrapper so they do not hijack the user's real Chrome.
 */
export function findBrandedChrome() {
  if (process.env.DSH_BRANDED_CHROME_PATH) {
    const configured = resolve(process.env.DSH_BRANDED_CHROME_PATH)
    if (!isExecutable(configured)) throw new Error(`DSH_BRANDED_CHROME_PATH is not executable: ${configured}`)
    return configured
  }
  const os = platform()
  if (os === 'darwin') {
    const found = MAC_PATHS.find(isExecutable)
    if (found) return found
    throw new Error('branded Chrome/Edge was not found in /Applications. Set DSH_BRANDED_CHROME_PATH.')
  }
  if (os === 'win32') {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean)
    for (const root of roots) {
      for (const suffix of WIN_CHROMIUM_SUFFIXES) {
        const candidate = join(root, ...suffix)
        if (isExecutable(candidate)) return candidate
      }
    }
    throw new Error('branded Chrome/Edge was not found. Set DSH_BRANDED_CHROME_PATH.')
  }
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable']) {
    for (const dir of (process.env.PATH || '').split(':')) {
      if (!dir) continue
      const candidate = join(dir, name)
      if (isExecutable(candidate)) return candidate
    }
  }
  throw new Error('branded Google Chrome was not found. Set DSH_BRANDED_CHROME_PATH.')
}

/**
 * Resolve the Chrome binary, preferring an explicit path, then DSH_CHROME_PATH,
 * then the platform's usual locations.
 */
export function findChrome(explicit) {
  if (explicit) {
    if (!isExecutable(explicit)) throw new Error(`Chrome is not executable: ${explicit}`)
    return explicit
  }
  if (process.env.DSH_CHROME_PATH) {
    if (!isExecutable(process.env.DSH_CHROME_PATH)) {
      throw new Error(`DSH_CHROME_PATH is not executable: ${process.env.DSH_CHROME_PATH}`)
    }
    return process.env.DSH_CHROME_PATH
  }

  // Prefer Chrome for Testing: branded Chrome is also the user's daily browser
  // and running it headless hijacks the macOS Chrome app instance.
  const cft = findChromeForTesting()
  if (cft) return cft

  if (platform() === 'darwin') {
    const found = MAC_PATHS.find(isExecutable)
    if (found) return found
    throw new Error('Google Chrome/Chromium/Edge was not found in /Applications. Set DSH_CHROME_PATH.')
  }

  if (platform() === 'win32') {
    const roots = [
      process.env.PROGRAMFILES,
      process.env['PROGRAMFILES(X86)'],
      process.env.LOCALAPPDATA,
    ].filter(Boolean)
    for (const root of roots) {
      for (const suffix of WIN_CHROMIUM_SUFFIXES) {
        const candidate = join(root, ...suffix)
        if (isExecutable(candidate)) return candidate
      }
    }
    throw new Error('Google Chrome/Microsoft Edge was not found. Set DSH_CHROME_PATH.')
  }

  for (const name of LINUX_BINARIES) {
    for (const dir of (process.env.PATH || '').split(':')) {
      if (!dir) continue
      const candidate = join(dir, name)
      if (isExecutable(candidate)) return candidate
    }
  }
  throw new Error('Google Chrome/Chromium/Microsoft Edge was not found. Set DSH_CHROME_PATH.')
}

/**
 * Validate extension directories for Chrome's `--load-extension` flag.
 *
 * Chrome takes a comma separated path list, so a comma inside a path cannot be
 * expressed; fail early with a clear message instead of silently mis-loading.
 * Returns absolute, de-duplicated paths in input order.
 */
export function normalizeExtensionPaths(paths = []) {
  const raw = Array.isArray(paths) ? paths : []
  const normalized = []
  for (const entry of raw) {
    if (typeof entry !== 'string' || !entry.trim()) continue
    const dir = resolve(entry.trim())
    if (dir.includes(',')) throw new Error(`extension path must not contain a comma: ${dir}`)
    let stats
    try {
      stats = statSync(dir)
    } catch {
      throw new Error(`extension path does not exist: ${dir}`)
    }
    if (!stats.isDirectory()) throw new Error(`extension path is not a directory: ${dir}`)
    try {
      accessSync(join(dir, 'manifest.json'), constants.R_OK)
    } catch {
      throw new Error(`extension path has no manifest.json: ${dir}`)
    }
    if (!normalized.includes(dir)) normalized.push(dir)
  }
  return normalized
}

/**
 * GPU flags for headless mode.
 *
 * macOS headless used ANGLE/Metal because an earlier benchmark showed ~2x the
 * screencast frame rate. On macOS 26/27 with Chrome 158/159 that path cannot
 * create a CVDisplayLink in headless mode (`CVDisplayLinkCreateWithCGDisplay
 * failed`), so Page.captureScreenshot takes 1.3-2s or times out. The panel then
 * waits 3-7s on "connecting", and a restored tab whose page already painted
 * before the screencast attached can miss its first frame entirely. SwiftShader
 * produces the first frame in under 0.5s here and still reaches 60fps for panel
 * content, so it is the default on macOS; set DSH_ENGINE_METAL=1 to opt back in
 * on machines where Metal screenshots are known to work.
 */
export function headlessGpuArgs({ platformName = platform(), swiftshader = false, metal = false } = {}) {
  if (!swiftshader && metal && platformName === 'darwin') return ['--use-angle=metal']
  return ['--disable-gpu', '--use-angle=swiftshader', '--disable-gpu-sandbox']
}

/** Validate a `--window-position=x,y` value (integer CSS pixels). */
export function normalizeWindowPosition(value, fallback = DEFAULT_WINDOW_POSITION) {
  if (value === undefined || value === null || value === '') return fallback
  const text = String(value).trim()
  const match = /^(-?\d+),(-?\d+)$/.exec(text)
  if (!match) throw new Error(`window position must be "x,y" integer coordinates: ${text}`)
  return `${Number(match[1])},${Number(match[2])}`
}

/** Create the profile directory with owner-only permissions. */
export function ensureProfileDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  try {
    chmodSync(dir, 0o700)
  } catch {
    /* best effort */
  }
  return dir
}

/**
 * Build the Chrome argument list. Deliberately avoids the automation flags that
 * Playwright adds (`--disable-extensions`, `--disable-sync`, mock keychain, ...),
 * because this browser must behave like the user's Chrome.
 */
export function chromeArgs({
  profileDir,
  headless = false,
  noSandbox = false,
  width = 1280,
  height = 860,
  windowPosition,
  offscreen = false,
  swiftshader = false,
  metal = false,
  extensionPaths = [],
  disableExtensionsExcept = false,
  extraArgs = [],
  platformName = platform(),
}) {
  // Headed smooth mode parks the window off-screen instead of minimising
  // (minimise stops Page.startScreencast frames). Headless ignores `offscreen`.
  const position = !headless && offscreen ? OFFSCREEN_WINDOW_POSITION : normalizeWindowPosition(windowPosition)
  // Chrome for Testing (137+); branded Chrome silently ignores these flags.
  const loadPaths = normalizeExtensionPaths(extensionPaths)
  const exceptPaths =
    disableExtensionsExcept === true ? loadPaths : normalizeExtensionPaths(disableExtensionsExcept)
  const args = [
    `--user-data-dir=${profileDir}`,
    '--remote-debugging-pipe',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    `--window-size=${width},${height}`,
    `--window-position=${position}`,
  ]
  if (platformName === 'darwin') {
    // Chrome 157+ turns OmniboxEverywhere on, which adds a "search entry point"
    // to the macOS menu bar (a magnifier whose menu offers "Open Search with
    // Chromium" / "Customize Keyboard Shortcut" / "Settings…") for every browser
    // process, headless ones included. A background engine would leave icons the
    // user never asked for; the entry only feeds Chrome's own search UI, which
    // this CDP engine never uses. Callers that pass their own --disable-features
    // through extraArgs must include OmniboxEverywhere in that list.
    args.push('--disable-features=OmniboxEverywhere')
  }
  if (exceptPaths.length > 0) args.push(`--disable-extensions-except=${exceptPaths.join(',')}`)
  if (loadPaths.length > 0) args.push(`--load-extension=${loadPaths.join(',')}`)
  if (headless) {
    // Headless renders at 1x by default; force 2x so frames match a Retina panel.
    args.push('--headless', '--force-device-scale-factor=2', ...headlessGpuArgs({ platformName, swiftshader, metal }))
    // No synthetic capture device: a machine without a microphone has no
    // microphone, and faking one only yields silent recordings that make sites
    // look like they deny permission. Real devices work in headless.
  }
  if (noSandbox) args.push('--no-sandbox')
  if (platformName === 'linux') args.push('--disable-dev-shm-usage')
  args.push(...extraArgs)
  return args
}

/**
 * Spawn Chrome and return the CDP pipe streams.
 *
 * Child fd 3 is the write side (parent -> browser), fd 4 is the read side
 * (browser -> parent), matching Chromium's remote debugging pipe.
 */
export function launchChrome(options) {
  const {
    chromePath,
    profileDir,
    headless = false,
    noSandbox = false,
    width = 1280,
    height = 860,
    windowPosition,
    offscreen = false,
    swiftshader = false,
    metal = false,
    extensionPaths = [],
    disableExtensionsExcept = false,
    extraArgs = [],
    onStderr = () => {},
  } = options

  ensureProfileDir(profileDir)
  const args = chromeArgs({
    profileDir,
    headless,
    noSandbox,
    width,
    height,
    windowPosition,
    offscreen,
    swiftshader,
    metal,
    extensionPaths,
    disableExtensionsExcept,
    extraArgs,
  })

  const child = spawn(chromePath, args, {
    stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
    env: process.env,
    detached: false,
  })

  const stderrTail = []
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => {
    for (const line of String(chunk).split('\n')) {
      if (!line) continue
      stderrTail.push(line)
      if (stderrTail.length > 200) stderrTail.shift()
      onStderr(line)
    }
  })

  const write = child.stdio[3]
  const read = child.stdio[4]
  if (!write || !read) {
    child.kill('SIGKILL')
    throw new Error('Chrome did not expose the CDP pipe file descriptors')
  }
  write.on('error', () => {})
  read.on('error', () => {})

  return {
    child,
    write,
    read,
    args,
    stderrTail,
  }
}
