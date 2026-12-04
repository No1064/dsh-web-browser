// User-Agent / Client Hints compatibility mode (docs/user-agent.md).
//
// Chrome for Testing sends a `HeadlessChrome/...` UA and a userAgentData brand
// list without "Google Chrome". The preset builds a normal branded Chrome UA +
// matching userAgentMetadata so pages see a regular macOS (or host OS) Chrome;
// explicit UA strings are used verbatim and derive their metadata from the
// parsed Chrome major version. This only changes the UA/CH layer, nothing else.
import { execFileSync } from 'node:child_process'
import { arch, platform, release } from 'node:os'

/** macOS product version for a Darwin kernel major (best effort mapping). */
function macPlatformVersion(darwinMajor) {
  const mapping = {
    20: '11.0.0',
    21: '12.0.0',
    22: '13.0.0',
    23: '14.0.0',
    24: '15.0.0',
    25: '26.0.0',
    26: '27.0.0',
  }
  return mapping[darwinMajor] || `${Math.max(10, darwinMajor - 9)}.0.0`
}

/** Host platform facts shared by the preset and explicit-UA metadata. */
export function hostFacts({ platformName = platform(), osRelease = release(), archName = arch() } = {}) {
  const archNameValue = String(archName || '').toLowerCase()
  const isArm = archNameValue === 'arm64' || archNameValue === 'arm'
  if (platformName === 'darwin') {
    const darwinMajor = Number.parseInt(String(osRelease).split('.')[0], 10)
    return {
      platform: 'macOS',
      platformVersion: Number.isFinite(darwinMajor) ? macPlatformVersion(darwinMajor) : '15.0.0',
      architecture: isArm ? 'arm' : 'x86',
      bitness: '64',
      wow64: false,
      navigatorPlatform: 'MacIntel',
      uaToken: 'Macintosh; Intel Mac OS X 10_15_7',
    }
  }
  if (platformName === 'win32') {
    return {
      platform: 'Windows',
      platformVersion: '10.0.0',
      architecture: isArm ? 'arm' : 'x86',
      bitness: '64',
      wow64: false,
      navigatorPlatform: 'Win32',
      uaToken: 'Windows NT 10.0; Win64; x64',
    }
  }
  return {
    platform: 'Linux',
    platformVersion: '0.0.0',
    architecture: isArm ? 'arm' : 'x86',
    bitness: '64',
    wow64: false,
    navigatorPlatform: 'Linux x86_64',
    uaToken: 'X11; Linux x86_64',
  }
}

/** Full Chrome version from `Chrome/x.y.z` / `HeadlessChrome/x.y.z`. */
export function chromeFullVersion(chromeVersion) {
  const match = /(?:HeadlessChrome|Chrome)\/([\d.]+)/.exec(String(chromeVersion || ''))
  return match ? match[1] : '120.0.0.0'
}

let cachedAcceptLanguage = null

/**
 * System Accept-Language. Node's Intl locale often reports en-US even when the
 * OS/browser is Chinese, which made pages (and Chrome's own translated UI)
 * switch to English after enabling the UA compat mode. Prefer the OS locale:
 * macOS AppleLocale, then LC_ALL/LANG, then Intl. Result: zh-CN,zh;q=0.9,en;q=0.8.
 */
function acceptLanguage(platformName) {
  if (cachedAcceptLanguage) return cachedAcceptLanguage
  let raw = ''
  if (platformName === 'darwin') {
    try {
      raw = String(execFileSync('defaults', ['read', '-g', 'AppleLocale'], { encoding: 'utf8', timeout: 500 })).trim()
    } catch {
      raw = ''
    }
  }
  if (!raw) raw = process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || ''
  let tag = ''
  const match = /^([a-z]{2})[_-]([A-Za-z]{2})/.exec(raw)
  if (match) tag = `${match[1].toLowerCase()}-${match[2].toUpperCase()}`
  if (!tag) {
    try {
      tag = Intl.DateTimeFormat().resolvedOptions().locale || ''
    } catch {
      tag = ''
    }
  }
  if (!tag) tag = 'en-US'
  const language = tag.split('-')[0]
  cachedAcceptLanguage = `${tag},${language};q=0.9,en;q=0.8`
  return cachedAcceptLanguage
}

function metadataFor({ fullVersion, facts, platformName }) {
  const major = String(fullVersion).split('.')[0]
  return {
    brands: [
      { brand: 'Google Chrome', version: major },
      { brand: 'Chromium', version: major },
      { brand: 'Not/A)Brand', version: '8' },
    ],
    fullVersionList: [
      { brand: 'Google Chrome', version: fullVersion },
      { brand: 'Chromium', version: fullVersion },
      { brand: 'Not/A)Brand', version: '8.0.0.0' },
    ],
    fullVersion,
    platform: facts.platform,
    platformVersion: facts.platformVersion,
    architecture: facts.architecture,
    model: '',
    mobile: false,
    bitness: facts.bitness,
    wow64: facts.wow64,
  }
}

/**
 * Build the UA override for a `--user-agent` value.
 * Returns `{ mode, params }` where mode is 'default' | 'chrome' | 'custom' and
 * params is the Emulation.setUserAgentOverride payload (null = no override).
 */
export function userAgentOverrideFor(value, { chromeVersion = '', platformName = platform(), osRelease = release(), archName = arch() } = {}) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return { mode: 'default', params: null }
  const facts = hostFacts({ platformName, osRelease, archName })
  const actualFullVersion = chromeFullVersion(chromeVersion)
  if (raw.toLowerCase() === 'chrome') {
    const uaVersion = `${String(actualFullVersion).split('.')[0]}.0.0.0`
    return {
      mode: 'chrome',
      params: {
        userAgent: `Mozilla/5.0 (${facts.uaToken}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${uaVersion} Safari/537.36`,
        acceptLanguage: acceptLanguage(platformName),
        platform: facts.navigatorPlatform,
        userAgentMetadata: metadataFor({ fullVersion: actualFullVersion, facts, platformName }),
      },
    }
  }
  // Explicit UA string: keep it verbatim, derive metadata from its Chrome major
  // (fall back to the real Chrome version when it does not look like Chrome).
  const parsed = /(?:HeadlessChrome|Chrome)\/([\d.]+)/.exec(raw)
  const fullVersion = parsed ? parsed[1] : actualFullVersion
  return {
    mode: 'custom',
    params: {
      userAgent: raw,
      acceptLanguage: acceptLanguage(platformName),
      platform: facts.navigatorPlatform,
      userAgentMetadata: metadataFor({ fullVersion, facts, platformName }),
    },
  }
}
