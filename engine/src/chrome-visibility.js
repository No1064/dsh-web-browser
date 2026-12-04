// Hide/show the Chrome for Testing app on macOS for offscreen headed windows.
// Branded Chrome is never touched (the user's daily browser); every failure is
// a warning only, with a 2s timeout so a stuck osascript cannot block the engine.
import { execFile } from 'node:child_process'

export const CHROME_FOR_TESTING_APP = 'Google Chrome for Testing'

/** App name to hide, or '' when the binary is not Chrome for Testing. */
export function chromeAppNameForPath(chromePath = '') {
  const path = String(chromePath || '')
  if (path.includes('Google Chrome for Testing.app')) return CHROME_FOR_TESTING_APP
  return ''
}

export function osascriptVisibilityArgs(visible) {
  return [
    '-e',
    `tell application "System Events" to set visible of process "${CHROME_FOR_TESTING_APP}" to ${visible ? 'true' : 'false'}`,
  ]
}

function invokeExecFile(execFileImpl, file, args, options) {
  return new Promise((resolvePromise, reject) => {
    let result
    try {
      result = execFileImpl(file, args, options, (error) => {
        if (error) reject(error)
        else resolvePromise()
      })
    } catch (error) {
      reject(error)
      return
    }
    if (result && typeof result.then === 'function') result.then(() => resolvePromise(), reject)
  })
}

/**
 * Best-effort application-level hide/show through System Events (macOS only).
 * Returns true only when osascript succeeded; never throws.
 */
export async function setChromeAppVisible(
  visible,
  { chromePath = '', platformName = process.platform, execFileImpl = execFile, log = () => {} } = {},
) {
  if (platformName !== 'darwin') return false
  const appName = chromeAppNameForPath(chromePath)
  if (!appName) return false
  try {
    await invokeExecFile(execFileImpl, 'osascript', osascriptVisibilityArgs(visible), { timeout: 2000 })
    return true
  } catch (error) {
    log('warn', `cannot ${visible ? 'show' : 'hide'} ${appName}: ${String(error?.message || error)}`)
    return false
  }
}
