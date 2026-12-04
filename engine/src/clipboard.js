// Small cross-platform OS clipboard bridge used by the headless browser engine.
// Chrome's headless mode does not reliably forward native copy/cut/paste
// commands to the system clipboard, so the engine writes/reads it explicitly.
import { execFileSync } from 'node:child_process'
import { platform } from 'node:os'

export function writeClipboardText(text) {
  const value = String(text == null ? '' : text)
  try {
    if (platform() === 'darwin') {
      execFileSync('pbcopy', [], { input: value })
      return true
    }
    if (platform() === 'win32') {
      execFileSync('clip', [], { input: value })
      return true
    }
    for (const [cmd, args] of [['wl-copy', []], ['xclip', ['-selection', 'clipboard']], ['xsel', ['--clipboard', '--input']]]) {
      try {
        execFileSync(cmd, args, { input: value })
        return true
      } catch {
        /* try the next helper */
      }
    }
  } catch {
    /* no clipboard helper available */
  }
  return false
}

export function readClipboardText() {
  try {
    if (platform() === 'darwin') return String(execFileSync('pbpaste', [], { encoding: 'utf8' })).slice(0, 100_000)
    if (platform() === 'win32') {
      return String(execFileSync('powershell', ['-NoProfile', '-Command', 'Get-Clipboard'], { encoding: 'utf8' })).replace(/\r?\n$/, '').slice(0, 100_000)
    }
    for (const [cmd, args] of [['wl-paste', []], ['xclip', ['-selection', 'clipboard', '-o']], ['xsel', ['--clipboard', '--output']]]) {
      try {
        return String(execFileSync(cmd, args, { encoding: 'utf8' })).slice(0, 100_000)
      } catch {
        /* try the next helper */
      }
    }
  } catch {
    /* no clipboard helper available */
  }
  return ''
}
