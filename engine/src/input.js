// Translate the viewer's normalized input events into CDP Input commands.
//
// Coordinates are CSS pixels relative to the emulated viewport, which is the
// same coordinate space Input.dispatchMouseEvent expects.
//
// Chrome acknowledges Input.* only after the renderer main thread has handled
// the event, so a busy page (long task, slow parse, or a pending JS dialog) can
// stall a dispatch for the whole CDP timeout. Input that is more than a couple
// of seconds late is useless; it is dropped instead of occupying the panel's
// connection pool (see verifier report D2/D3).
import { CdpTimeoutError } from './cdp.js'

/** Local deadline for one input dispatch; longer than this and the input is stale. */
export const INPUT_TIMEOUT_MS = 2500

const BUTTON_BITS = { left: 1, right: 2, middle: 4 }
const MODIFIER_BITS = { alt: 1, ctrl: 2, meta: 4, shift: 8 }

export function modifierMask(modifiers = {}) {
  let mask = 0
  for (const [name, bit] of Object.entries(MODIFIER_BITS)) {
    if (modifiers?.[name]) mask |= bit
  }
  return mask
}

/** Left/right/middle bit of a pressed-button mask (first pressed wins). */
function buttonFromButtons(buttons) {
  const mask = Number(buttons) || 0
  if (mask & BUTTON_BITS.left) return 'left'
  if (mask & BUTTON_BITS.right) return 'right'
  if (mask & BUTTON_BITS.middle) return 'middle'
  return 'none'
}

export function mouseParams(event) {
  const type =
    event.type === 'down' ? 'mousePressed' : event.type === 'up' ? 'mouseReleased' : 'mouseMoved'
  const reportedButton = event.button && event.button !== 'none' ? event.button : 'none'
  const buttons =
    typeof event.buttons === 'number' && event.buttons >= 0
      ? event.buttons
      : event.type === 'down'
        ? BUTTON_BITS[reportedButton] || 1
        : event.type === 'up'
          ? 0
          : 0
  // Chrome only starts a text selection drag when the mouseMoved event carries
  // the pressed button (button="none" + buttons=1 does not select). Older panel
  // builds send move with button "none", so derive it from the buttons mask.
  const button = type === 'mouseMoved' ? (reportedButton === 'none' ? buttonFromButtons(buttons) : reportedButton) : reportedButton
  return {
    type,
    x: Number(event.x) || 0,
    y: Number(event.y) || 0,
    button,
    buttons,
    clickCount: Number(event.clickCount) || 1,
    modifiers: modifierMask(event.modifiers),
    pointerType: 'mouse',
  }
}

export function wheelParams(event) {
  return {
    type: 'mouseWheel',
    x: Number(event.x) || 0,
    y: Number(event.y) || 0,
    deltaX: Number(event.deltaX) || 0,
    deltaY: Number(event.deltaY) || 0,
    modifiers: modifierMask(event.modifiers),
    pointerType: 'mouse',
  }
}

/**
 * Build Input.dispatchKeyEvent params.
 *
 * Printable characters use keyDown with `text`; everything else uses
 * rawKeyDown so Chrome does not insert a character for shortcuts.
 */
export function keyParams(event) {
  const modifiers = modifierMask(event.modifiers)
  const text = typeof event.text === 'string' ? event.text : ''
  const isShortcut = Boolean(event.modifiers?.ctrl || event.modifiers?.meta || event.modifiers?.alt)
  const type =
    event.type === 'up' ? 'keyUp' : text && !isShortcut ? 'keyDown' : 'rawKeyDown'
  const params = {
    type,
    modifiers,
    key: String(event.key ?? ''),
    code: String(event.code ?? ''),
    windowsVirtualKeyCode: Number(event.vk) || 0,
    nativeVirtualKeyCode: Number(event.vk) || 0,
    autoRepeat: Boolean(event.repeat),
    isKeypad: Number(event.location) === 3,
    location: Number(event.location) || 0,
  }
  if (type === 'keyDown' && text) {
    params.text = text
    params.unmodifiedText = text
  }
  return params
}

export function imeParams(event) {
  if (event.type === 'end') return { method: 'Input.insertText', params: { text: String(event.text ?? '') } }
  const text = String(event.text ?? '')
  const cursor = Number.isFinite(event.cursor) ? Number(event.cursor) : text.length
  return {
    method: 'Input.imeSetComposition',
    params: { text, selectionStart: cursor, selectionEnd: cursor },
  }
}

/**
 * One input event was not acknowledged in time and has been abandoned. The
 * engine reports it as `{ok:false, dropped:true, error:'input timeout'}`; the
 * request may still reach the page if the renderer unblocks later, but the
 * panel is no longer waiting for it.
 */
export class InputDroppedError extends Error {
  constructor(kind, method) {
    super(`input timeout: ${method || kind || 'input'}`)
    this.name = 'InputDroppedError'
    this.dropped = true
    this.kind = kind
    this.method = method
  }
}

/**
 * Dispatch one viewer input message on a flat CDP session.
 *
 * `timeoutMs` bounds the whole dispatch; a CDP timeout is converted into an
 * InputDroppedError so callers can answer immediately instead of hanging.
 */
export async function dispatchInput(cdp, sessionId, event, { timeoutMs = INPUT_TIMEOUT_MS } = {}) {
  if (!event || typeof event !== 'object') return
  const send = (method, params) => cdp.send(method, params, sessionId, timeoutMs)
  try {
    switch (event.kind) {
      case 'mouse':
        await send('Input.dispatchMouseEvent', mouseParams(event))
        return
      case 'wheel':
        await send('Input.dispatchMouseEvent', wheelParams(event))
        return
      case 'key':
        await send('Input.dispatchKeyEvent', keyParams(event))
        return
      case 'text':
        await send('Input.insertText', { text: String(event.text ?? '') })
        return
      case 'ime': {
        const { method, params } = imeParams(event)
        await send(method, params)
        return
      }
      default:
        throw new Error(`unknown input kind: ${String(event.kind)}`)
    }
  } catch (error) {
    if (error instanceof CdpTimeoutError || error?.name === 'CdpTimeoutError') {
      throw new InputDroppedError(event.kind, error.method || error.message)
    }
    throw error
  }
}
