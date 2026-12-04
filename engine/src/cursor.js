// Page-side cursor lookup for the panel's canvas cursor sync.
//
// Runs via Runtime.evaluate from `Tab.cursorAt()`. The point is in layout
// viewport CSS pixels (the panel point is divided by the zoom factor first).
//
// Keep the function self-contained: it is serialized with Function#toString.

function cursorAtPoint(x, y) {
  const MAX_DEPTH = 64
  try {
    const element = document.elementFromPoint(Number(x) || 0, Number(y) || 0)
    if (!element) return ''
    let node = element
    for (let depth = 0; node && node.nodeType === 1 && depth < MAX_DEPTH; depth += 1, node = node.parentElement) {
      let cursor = ''
      try {
        cursor = String(window.getComputedStyle(node).cursor || '').trim()
      } catch (error) {
        cursor = ''
      }
      if (cursor && cursor !== 'auto' && cursor !== 'inherit' && cursor !== 'initial' && cursor !== 'unset') {
        return cursor
      }
    }
    // Nothing declared a cursor: reproduce the browser's own "auto" mapping.
    // Plain text is selectable, so the pointer must become an I-beam there;
    // every other spot keeps the arrow.
    try {
      const range = document.caretRangeFromPoint(Number(x) || 0, Number(y) || 0)
      const node = range && range.startContainer
      if (node) {
        let host = node.nodeType === 1 ? node : node.parentElement
        for (let depth = 0; host && host.nodeType === 1 && depth < 8; depth += 1, host = host.parentElement) {
          const tag = String(host.tagName || '').toLowerCase()
          if (tag === 'button' || tag === 'a' || tag === 'select' || tag === 'option' || tag === 'summary') return ''
        }
        if (node.nodeType === 3) {
          if (/\S/.test(String(node.textContent || ''))) return 'text'
        } else if (node.nodeType === 1) {
          if (node.isContentEditable) return 'text'
          const tag = String(node.tagName || '').toLowerCase()
          if (tag === 'textarea') return 'text'
          if (tag === 'input' && /^(text|search|email|number|password|tel|url|date|datetime-local|month|time|week)$/i.test(String(node.type || 'text'))) return 'text'
        }
      }
    } catch (error) {
      /* fall through to the arrow */
    }
    return ''
  } catch (error) {
    return ''
  }
}

/** Runtime.evaluate expression for the cursor lookup at layout coordinates. */
export function cursorExpression(x, y) {
  const pointX = Number.isFinite(Number(x)) ? Number(x) : 0
  const pointY = Number.isFinite(Number(y)) ? Number(y) : 0
  return ';(' + cursorAtPoint.toString() + ')(' + pointX + ', ' + pointY + ')'
}

// Values the panel can map onto a canvas cursor; everything else -> default.
const KNOWN_CURSORS = new Set([
  'default',
  'pointer',
  'text',
  'grab',
  'grabbing',
  'move',
  'not-allowed',
  'crosshair',
  'wait',
  'progress',
  'help',
  'zoom-in',
  'zoom-out',
  'none',
  'context-menu',
  'cell',
  'copy',
  'alias',
  'all-scroll',
  'col-resize',
  'row-resize',
  'e-resize',
  'n-resize',
  'ne-resize',
  'nw-resize',
  's-resize',
  'se-resize',
  'sw-resize',
  'w-resize',
  'ew-resize',
  'ns-resize',
  'nesw-resize',
  'nwse-resize',
  'vertical-text',
])

/** Normalize a computed cursor value to a panel-friendly keyword. */
export function normalizeCursor(value) {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (!raw) return 'default'
  // Custom cursors can be `url("...") , pointer`: use the trailing keyword.
  const parts = raw.split(',').map((part) => part.trim())
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const part = parts[index]
    if (KNOWN_CURSORS.has(part)) return part
    if (/^url\(/.test(part)) continue
    // Unknown keyword (e.g. a platform cursor): fall through to default.
  }
  if (KNOWN_CURSORS.has(raw)) return raw
  return 'default'
}
