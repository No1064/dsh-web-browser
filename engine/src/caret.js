// Page-side caret / editable-element geometry for the panel's IME candidate box.
//
// Run through Runtime.evaluate from `Tab.caret()`. Coordinates are layout
// viewport CSS pixels (the same space as `context`); the panel multiplies by
// the zoom factor when it positions the hidden IME textarea.
//
// Read-only: focuses nothing, mutates no selection and (apart from a detached
// measurement node) does not touch the DOM state the page can observe.
//
// Keep the function self-contained: it is serialized with Function#toString.

function caretAtActiveElement() {
  const TEXT_INPUT_TYPES = {
    text: 1,
    search: 1,
    url: 1,
    tel: 1,
    email: 1,
    password: 1,
    number: 1,
    date: 1,
    'datetime-local': 1,
    month: 1,
    week: 1,
    time: 1,
  }
  const clamp = (value, min, max) => Math.min(Math.max(value, min), max)
  const number = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0)

  const result = { editable: false, kind: '', x: 0, y: 0, width: 0, height: 0, caretX: 0, caretY: 0 }

  const active = document.activeElement
  let element = active
  let kind = ''
  if (active && active.tagName === 'INPUT') {
    const type = String(active.type || 'text').toLowerCase()
    if (!TEXT_INPUT_TYPES[type] || active.disabled || active.readOnly) return result
    kind = 'input'
  } else if (active && active.tagName === 'TEXTAREA') {
    if (active.disabled || active.readOnly) return result
    kind = 'textarea'
  } else if (active && active.isContentEditable) {
    kind = 'contenteditable'
  } else if (document.body && document.body.isContentEditable) {
    element = document.body
    kind = 'contenteditable'
  } else {
    return result
  }

  let rect = null
  try {
    rect = element.getBoundingClientRect()
  } catch (error) {
    return result
  }
  if (!rect) return result
  result.editable = true
  result.kind = kind
  result.x = number(rect.left)
  result.y = number(rect.top)
  result.width = Math.max(0, number(rect.width))
  result.height = Math.max(0, number(rect.height))

  // Approximate caret position for text fields by measuring the text before the
  // caret in a detached mirror that copies the field's font/box metrics.
  const measureFieldCaret = () => {
    try {
      if (typeof element.value !== 'string') return null
      const style = window.getComputedStyle(element)
      const mirror = document.createElement('div')
      const styleNames = [
        'fontFamily',
        'fontSize',
        'fontWeight',
        'fontStyle',
        'fontVariant',
        'letterSpacing',
        'wordSpacing',
        'textTransform',
        'lineHeight',
        'textIndent',
        'paddingTop',
        'paddingRight',
        'paddingBottom',
        'paddingLeft',
        'borderTopWidth',
        'borderRightWidth',
        'borderBottomWidth',
        'borderLeftWidth',
        'boxSizing',
        'tabSize',
        'direction',
      ]
      const target = mirror.style
      target.position = 'absolute'
      target.visibility = 'hidden'
      target.pointerEvents = 'none'
      target.top = '0'
      target.left = '-10000px'
      target.overflow = 'hidden'
      target.whiteSpace = element.tagName === 'TEXTAREA' ? 'pre-wrap' : 'pre'
      target.wordWrap = 'normal'
      for (const name of styleNames) {
        if (style[name]) target[name] = style[name]
      }
      if (element.tagName === 'TEXTAREA') {
        const paddingLeft = number(style.paddingLeft)
        const paddingRight = number(style.paddingRight)
        target.width = Math.max(0, number(element.clientWidth) - paddingLeft - paddingRight) + 'px'
      }
      let caretIndex = Number(element.selectionStart)
      if (!Number.isFinite(caretIndex)) caretIndex = String(element.value).length
      const before = String(element.value).slice(0, clamp(caretIndex, 0, String(element.value).length))
      mirror.textContent = before
      const marker = document.createElement('span')
      marker.textContent = '\u200b'
      mirror.appendChild(marker)
      document.body.appendChild(mirror)
      try {
        const mirrorRect = mirror.getBoundingClientRect()
        const markerRect = marker.getBoundingClientRect()
        // Marker inset inside the mirror == inset inside the real field
        // (same border/padding/font), so add it to the element's page rect.
        return {
          x: result.x + (markerRect.left - mirrorRect.left) - number(element.scrollLeft),
          y: result.y + (markerRect.top - mirrorRect.top) - number(element.scrollTop),
        }
      } finally {
        if (mirror.parentNode) mirror.parentNode.removeChild(mirror)
      }
    } catch (error) {
      return null
    }
  }

  // Contenteditable: prefer the selection range's caret rect, then fall back to
  // the element rect when the selection is missing/outside this element.
  const measureSelectionCaret = () => {
    try {
      const selection = window.getSelection()
      if (!selection || selection.rangeCount === 0) return null
      const original = selection.getRangeAt(0)
      if (!element.contains(original.startContainer) && original.startContainer !== element) return null
      const range = original.cloneRange()
      range.collapse(true)
      const rects = range.getClientRects()
      let caretRect = rects && rects.length ? rects[0] : null
      if (!caretRect || (!caretRect.width && !caretRect.height)) caretRect = range.getBoundingClientRect()
      if (!caretRect || (!caretRect.width && !caretRect.height)) {
        const node = range.startContainer
        const parent = node && node.nodeType === 3 ? node.parentElement : node
        if (parent && parent.getBoundingClientRect) caretRect = parent.getBoundingClientRect()
      }
      if (!caretRect) return null
      return { x: caretRect.left, y: caretRect.top }
    } catch (error) {
      return null
    }
  }

  const point = kind === 'contenteditable' ? measureSelectionCaret() : measureFieldCaret()
  if (point) {
    result.caretX = number(point.x)
    result.caretY = number(point.y)
  } else {
    result.caretX = result.x
    result.caretY = result.y
  }
  // Keep the caret inside the reported element rect (IME box must overlap it).
  if (result.width > 0) result.caretX = clamp(result.caretX, result.x, result.x + result.width)
  if (result.height > 0) result.caretY = clamp(result.caretY, result.y, result.y + result.height)
  if (!result.width) result.caretX = result.x
  if (!result.height) result.caretY = result.y
  return result
}

/** Runtime.evaluate expression returning the active editable's caret geometry. */
export function caretExpression() {
  return ';(' + caretAtActiveElement.toString() + ')()'
}

const CARET_KINDS = new Set(['input', 'textarea', 'contenteditable'])

/** Normalize the page result into the protocol shape (layout viewport CSS px). */
export function normalizeCaretResult(value) {
  if (!value || typeof value !== 'object' || !value.editable) return { editable: false }
  const kind = CARET_KINDS.has(value.kind) ? value.kind : 'contenteditable'
  const number = (input) => (Number.isFinite(Number(input)) ? Number(input) : 0)
  const x = number(value.x)
  const y = number(value.y)
  const width = Math.max(0, number(value.width))
  const height = Math.max(0, number(value.height))
  const clamp = (input, min, max) => Math.min(Math.max(input, min), max)
  const caretX = width > 0 ? clamp(number(value.caretX), x, x + width) : x
  const caretY = height > 0 ? clamp(number(value.caretY), y, y + height) : y
  return { editable: true, kind, x, y, width, height, caretX, caretY }
}
