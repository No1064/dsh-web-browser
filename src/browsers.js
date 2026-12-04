// Installed Chromium browser discovery + OS default-browser detection.
//
// The Browser panel only supports CDP (Chromium) engines. Safari/Firefox are
// reported as unsupported defaults so the UI can explain the WebView fallback
// instead of silently failing. Pure Node; injectable fs/exec for tests.
import { access, readdir } from 'node:fs/promises'
import { constants } from 'node:fs'
import { execFile as nodeExecFile } from 'node:child_process'
import { homedir, platform as osPlatform } from 'node:os'
import { posix as posixPath, win32 as winPath } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(nodeExecFile)

const MAC_APPS = [
  ['chrome', 'Google Chrome', 'Google Chrome.app/Contents/MacOS/Google Chrome'],
  ['edge', 'Microsoft Edge', 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
  ['chromium', 'Chromium', 'Chromium.app/Contents/MacOS/Chromium'],
  ['brave', 'Brave', 'Brave Browser.app/Contents/MacOS/Brave Browser'],
  ['vivaldi', 'Vivaldi', 'Vivaldi.app/Contents/MacOS/Vivaldi'],
]

const WIN_LAYOUTS = [
  ['chrome', 'Google Chrome', ['Google', 'Chrome', 'Application', 'chrome.exe']],
  ['edge', 'Microsoft Edge', ['Microsoft', 'Edge', 'Application', 'msedge.exe']],
  ['chromium', 'Chromium', ['Chromium', 'Application', 'chrome.exe']],
  ['brave', 'Brave', ['BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe']],
  ['vivaldi', 'Vivaldi', ['Vivaldi', 'Application', 'vivaldi.exe']],
]

const LINUX_BINARIES = [
  ['chrome', 'Google Chrome', ['google-chrome', 'google-chrome-stable']],
  ['chromium', 'Chromium', ['chromium', 'chromium-browser']],
  ['edge', 'Microsoft Edge', ['microsoft-edge', 'microsoft-edge-stable']],
  ['brave', 'Brave', ['brave-browser']],
  ['vivaldi', 'Vivaldi', ['vivaldi']],
]

const DEFAULT_WIN_PROGIDS = {
  ChromeHTML: 'chrome',
  MSEdgeHTM: 'edge',
  ChromiumHTM: 'chromium',
  ChromiumHTML: 'chromium',
  BraveHTML: 'brave',
  VivaldiHTM: 'vivaldi',
  FirefoxURL: 'firefox',
}

const DEFAULT_MAC_BUNDLES = {
  'com.google.chrome': 'chrome',
  'com.microsoft.edgemac': 'edge',
  'com.apple.safari': 'safari',
  'org.chromium.chromium': 'chromium',
  'com.brave.Browser': 'brave',
  'com.vivaldi.Vivaldi': 'vivaldi',
  'org.mozilla.firefox': 'firefox',
}

const SUPPORTED = new Set(['chrome', 'edge', 'chromium', 'brave', 'vivaldi'])
export const BROWSER_SUPPORT = {
  chrome: true,
  edge: true,
  chromium: true,
  brave: true,
  vivaldi: true,
  safari: false,
  firefox: false,
}

export function isSupportedBrowser(id) {
  return SUPPORTED.has(String(id || ''))
}

async function executable(file) {
  try {
    await access(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function uniq(values) {
  return [...new Set(values.filter(Boolean))]
}

/** Candidate executable paths for one platform. */
export function browserCandidates(platform = osPlatform(), env = process.env) {
  if (platform === 'darwin') {
    const homes = [env.HOME || homedir()]
    const out = []
    for (const [id, name, rel] of MAC_APPS) {
      out.push({ id, name, path: `/Applications/${rel}` })
      for (const home of homes) out.push({ id, name, path: posixPath.join(home, 'Applications', rel) })
    }
    return out
  }
  if (platform === 'win32') {
    const roots = uniq([env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA, env.ProgramW6432])
    const out = []
    for (const root of roots) {
      for (const [id, name, parts] of WIN_LAYOUTS) out.push({ id, name, path: winPath.join(root, ...parts) })
    }
    return out
  }
  const pathDirs = String(env.PATH || '').split(':').filter(Boolean)
  const out = []
  for (const dir of pathDirs) {
    for (const [id, name, names] of LINUX_BINARIES) {
      for (const bin of names) out.push({ id, name, path: posixPath.join(dir, bin) })
    }
  }
  return out
}

const DEDICATED_NAME = '独立 Chromium'
const DEDICATED_APP = {
  darwin: ['chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'],
  win32: ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe'],
  linux: ['chrome-linux64/chrome', 'chrome-linux/chrome'],
}

/**
 * Find a plugin-owned Chromium build (Chrome for Testing) kept outside the
 * user's normal Chrome installation. Launching a separate app bundle is what
 * keeps the panel from hijacking the Chrome instance a normal link click opens.
 */
export async function findDedicatedChromium({ platform = osPlatform(), env = process.env, exists = executable } = {}) {
  if (!DEDICATED_APP[platform]) return null
  const home = env.HOME || homedir()
  const roots = [
    posixPathOrWinJoin(platform, home, '.dsh', 'dsh-web-browser', 'cft'),
    posixPathOrWinJoin(platform, home, '.dsh', 'chrome-panel', 'cft'),
  ]
  for (const root of roots) {
    let entries
    try {
      entries = await readdir(root, { withFileTypes: true })
    } catch {
      continue
    }
    const versions = entries
      .filter((entry) => entry.isDirectory() && /^[0-9A-Za-z][0-9A-Za-z._-]*$/.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    for (const version of versions) {
      for (const rel of DEDICATED_APP[platform]) {
        const path = posixPathOrWinJoin(platform, root, version, rel)
        if (await exists(path)) return { id: 'dedicated', name: DEDICATED_NAME, path, supported: true, dedicated: true }
      }
    }
  }
  return null
}

function posixPathOrWinJoin(platform, ...parts) {
  return (platform === 'win32' ? winPath : posixPath).join(...parts)
}

/** Dedup candidates by id, keeping the first existing executable. */
export async function discoverInstalledBrowsers({ platform = osPlatform(), env = process.env, exists = executable } = {}) {
  const seen = new Map()
  for (const candidate of browserCandidates(platform, env)) {
    if (seen.has(candidate.id)) continue
    if (await exists(candidate.path)) {
      seen.set(candidate.id, { id: candidate.id, name: candidate.name, path: candidate.path, supported: isSupportedBrowser(candidate.id) })
    }
  }
  return [...seen.values()]
}

async function defaultOnWindows(execFile) {
  try {
    const { stdout } = await execFile('reg', [
      'query',
      'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoice',
      '/v',
      'ProgId',
    ])
    const match = /ProgId\s+REG_SZ\s+(\S+)/i.exec(String(stdout || ''))
    const progId = match ? match[1] : ''
    const id = Object.entries(DEFAULT_WIN_PROGIDS).find(([prefix]) => progId.startsWith(prefix))?.[1]
    return id ? { id, name: id === 'edge' ? 'Microsoft Edge' : id === 'chrome' ? 'Google Chrome' : id } : null
  } catch {
    return null
  }
}

async function defaultOnMac(execFile, env) {
  const home = env.HOME || homedir()
  const plist = posixPath.join(home, 'Library/Preferences/com.apple.LaunchServices/com.apple.launchservices.secure.plist')
  try {
    const { stdout } = await execFile('plutil', ['-convert', 'json', '-o', '-', plist])
    const parsed = JSON.parse(String(stdout || '{}'))
    const handlers = Array.isArray(parsed.LSHandlers) ? parsed.LSHandlers : []
    const http = handlers.find((entry) => entry && entry.LSHandlerURLScheme === 'http')
    const bundle = http && (http.LSHandlerRoleAll || http.LSHandlerRoleViewer || http.LSHandlerRoleEditor)
    if (!bundle) return null
    const id = DEFAULT_MAC_BUNDLES[bundle]
    if (!id) return { id: '', name: String(bundle), bundle }
    return {
      id,
      name:
        id === 'safari' ? 'Safari'
          : id === 'chrome' ? 'Google Chrome'
            : id === 'edge' ? 'Microsoft Edge'
              : id === 'brave' ? 'Brave'
                : id === 'vivaldi' ? 'Vivaldi'
                  : id === 'firefox' ? 'Firefox'
                    : 'Chromium',
      bundle,
    }
  } catch {
    return null
  }
}

async function defaultOnLinux(execFile) {
  for (const [cmd, args] of [
    ['xdg-settings', ['get', 'default-web-browser']],
    ['xdg-mime', ['query', 'default', 'x-scheme-handler/http']],
  ]) {
    try {
      const { stdout } = await execFile(cmd, args)
      const text = String(stdout || '').trim()
      if (!text) continue
      const lower = text.toLowerCase()
      if (lower.includes('edge')) return { id: 'edge', name: 'Microsoft Edge' }
      if (lower.includes('chrome')) return { id: 'chrome', name: 'Google Chrome' }
      if (lower.includes('chromium')) return { id: 'chromium', name: 'Chromium' }
      if (lower.includes('brave')) return { id: 'brave', name: 'Brave' }
      if (lower.includes('vivaldi')) return { id: 'vivaldi', name: 'Vivaldi' }
      if (lower.includes('firefox')) return { id: 'firefox', name: 'Firefox' }
      return { id: '', name: text }
    } catch {
      /* try the next command */
    }
  }
  return null
}

/** Detect the OS protocol handler for http. */
export async function detectDefaultBrowser({ platform = osPlatform(), env = process.env, execFile = execFileAsync } = {}) {
  if (platform === 'win32') return defaultOnWindows(execFile)
  if (platform === 'darwin') return defaultOnMac(execFile, env)
  return defaultOnLinux(execFile)
}

/**
 * Full catalog for the chooser:
 * - browsers: installed Chromium candidates, default first;
 * - defaultBrowser: OS default even when unsupported (Safari/Firefox/unknown);
 * - defaultSupported: whether the OS default can run the CDP engine;
 * - recommended: what "稍后设置/默认" should pick.
 */
export async function discoverBrowserCatalog({
  platform = osPlatform(),
  env = process.env,
  exists = executable,
  execFile = execFileAsync,
  detectDefault = detectDefaultBrowser,
  useDedicated = true,
} = {}) {
  const [installed, detected, dedicated] = await Promise.all([
    discoverInstalledBrowsers({ platform, env, exists }),
    detectDefault({ platform, env, execFile }).catch(() => null),
    useDedicated ? findDedicatedChromium({ platform, env, exists }).catch(() => null) : Promise.resolve(null),
  ])
  const defaultId = detected?.id || ''
  const defaultBrowser = detected
    ? { ...detected, supported: isSupportedBrowser(defaultId) }
    : { id: '', name: '', supported: false }
  const browsers = dedicated
    ? [{ ...dedicated, default: false }]
    : installed.map((browser) => ({ ...browser, default: browser.id === defaultId }))
  browsers.sort((a, b) => Number(Boolean(b.dedicated)) - Number(Boolean(a.dedicated)) || Number(b.default) - Number(a.default) || a.name.localeCompare(b.name))
  const fallback = platform === 'darwin' ? 'chrome' : platform === 'win32' ? 'edge' : 'chromium'
  const recommended =
    browsers.find((b) => b.dedicated) ||
    (defaultBrowser.supported && browsers.find((b) => b.id === defaultId)) ||
    browsers.find((b) => b.id === fallback) ||
    browsers[0] ||
    null
  return {
    platform,
    browsers,
    installedBrowsers: installed,
    defaultBrowser,
    defaultSupported: Boolean(defaultBrowser.supported),
    recommended: recommended ? recommended.id : '',
  }
}
