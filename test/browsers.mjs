import { browserCandidates, discoverBrowserCatalog, discoverInstalledBrowsers } from '../src/browsers.js'

const checks = []
function check(name, condition, extra) {
  checks.push({ name, ok: Boolean(condition) })
  if (!condition) throw new Error(name + (extra ? `: ${JSON.stringify(extra)}` : ''))
}
const winEnv = { PROGRAMFILES: 'C:\\Program Files', 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', HOME: 'C:\\Users\\me' }
const chromeWin = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const edgeWin = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const macEdge = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const fakeExec = (outputByCmd) => async (cmd, args) => {
  const key = [cmd, ...(args || [])].join(' ')
  const entry = Object.entries(outputByCmd).find(([prefix]) => key.startsWith(prefix))
  if (!entry) throw new Error('unexpected exec: ' + key)
  return { stdout: entry[1], stderr: '' }
}
const fakeReg = fakeExec({ 'reg query': 'HKEY_CURRENT_USER\\...\\UserChoice\r\n    ProgId    REG_SZ    MSEdgeHTM\r\n' })
const fakePlutil = fakeExec({ 'plutil -convert json -o -': JSON.stringify({ LSHandlers: [{ LSHandlerURLScheme: 'http', LSHandlerRoleAll: 'com.apple.safari' }] }) })
const fakePlutilChrome = fakeExec({ 'plutil -convert json -o -': JSON.stringify({ LSHandlers: [{ LSHandlerURLScheme: 'http', LSHandlerRoleAll: 'com.google.chrome' }] }) })
const fakeXdg = fakeExec({ 'xdg-settings get default-web-browser': 'google-chrome.desktop\n' })

check('Windows candidates include Edge and Chrome', browserCandidates('win32', winEnv).some((c) => c.id === 'edge') && browserCandidates('win32', winEnv).some((c) => c.id === 'chrome'))

const winCatalog = await discoverBrowserCatalog({
  platform: 'win32', env: winEnv,
  exists: async (p) => p === edgeWin || p === chromeWin,
  execFile: fakeReg,
})
check('Windows default Edge marked', winCatalog.defaultBrowser.id === 'edge' && winCatalog.defaultBrowser.supported)
check('Windows default first in list', winCatalog.browsers[0].id === 'edge' && winCatalog.browsers[0].default)
check('Windows fallback recommends default', winCatalog.recommended === 'edge')

const winOnlyEdge = await discoverBrowserCatalog({
  platform: 'win32', env: winEnv,
  exists: async (p) => p === edgeWin,
  execFile: fakeReg,
})
check('Windows works with only Edge (no CfT)', winOnlyEdge.browsers.length === 1 && winOnlyEdge.recommended === 'edge')

const macSafari = await discoverBrowserCatalog({
  platform: 'darwin', env: { HOME: '/Users/me' },
  exists: async (p) => p === macChrome,
  execFile: fakePlutil,
})
check('macOS Safari default is unsupported', macSafari.defaultBrowser.id === 'safari' && !macSafari.defaultSupported)
check('macOS fallback recommends installed Chrome', macSafari.recommended === 'chrome')

const macChromeDefault = await discoverBrowserCatalog({
  platform: 'darwin', env: { HOME: '/Users/me' },
  exists: async (p) => p === macChrome || p === macEdge,
  execFile: fakePlutilChrome,
})
check('macOS Chromium default supported', macChromeDefault.defaultBrowser.id === 'chrome' && macChromeDefault.defaultSupported)
check('macOS default Chrome first', macChromeDefault.browsers[0].id === 'chrome')

const linux = await discoverBrowserCatalog({
  platform: 'linux', env: { PATH: '/usr/bin:/snap/bin' },
  exists: async (p) => p === '/usr/bin/google-chrome',
  execFile: fakeXdg,
})
check('Linux Chrome detected/default', linux.browsers.some((b) => b.id === 'chrome') && linux.defaultBrowser.id === 'chrome')

const empty = await discoverBrowserCatalog({
  platform: 'linux', env: { PATH: '/usr/bin' },
  exists: async () => false,
  execFile: fakeXdg,
})
check('No Chromium browser => no recommendation', empty.browsers.length === 0 && empty.recommended === '')

const all = await discoverInstalledBrowsers({ platform: 'win32', env: winEnv, exists: async (p) => p === edgeWin || p === chromeWin })
check('Dedup installed browsers', all.length === 2 && new Set(all.map((b) => b.id)).size === 2)

console.log(JSON.stringify({ ok: true, checks: checks.length, passed: checks.filter((c) => c.ok).length }))
