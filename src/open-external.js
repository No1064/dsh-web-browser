// Hand an http(s) URL to the OS default browser (the user's chosen browser,
// not necessarily Chrome). Pure Node; injectable spawn for tests.
import { spawn } from 'node:child_process'
import { platform } from 'node:os'

/** Platform command that hands a URL to the system default browser. */
export function externalOpenerFor(platformName = platform()) {
  if (platformName === 'darwin') return { command: 'open', args: [] }
  if (platformName === 'win32') return { command: 'cmd', args: ['/c', 'start', ''] }
  return { command: 'xdg-open', args: [] }
}

export function normalizeExternalUrl(rawUrl) {
  let parsed
  try {
    parsed = new URL(String(rawUrl))
  } catch {
    throw new Error('invalid URL')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('only http and https URLs can be opened externally')
  }
  return parsed.href
}

/**
 * Open an http(s) URL in the system default browser.
 * Resolves after the opener process was spawned; rejects with a clear error.
 */
export function openInDefaultBrowser(rawUrl, { enabled = true, platformName = platform(), spawnImpl = spawn } = {}) {
  let href
  try {
    href = normalizeExternalUrl(rawUrl)
  } catch (error) {
    return Promise.reject(error)
  }
  if (!enabled) return Promise.resolve({ command: '', spawned: false })
  const opener = externalOpenerFor(platformName)
  return new Promise((resolvePromise, reject) => {
    let child
    try {
      child = spawnImpl(opener.command, [...opener.args, href], { detached: true, stdio: 'ignore' })
    } catch (error) {
      reject(new Error('cannot open the default browser: ' + String(error?.message || error)))
      return
    }
    child.once('error', (error) => reject(new Error('cannot open the default browser: ' + String(error?.message || error))))
    child.once('spawn', () => {
      child.unref?.()
      resolvePromise({ command: opener.command, spawned: true })
    })
  })
}
