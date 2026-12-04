// Page-side find/highlight runner for the engine.
//
// The whole implementation runs inside the target page via Runtime.evaluate and
// keeps only a single non-enumerable `window.__dshFind` marker. Two highlight
// modes are supported:
//
//   highlight — CSS Custom Highlight API (`CSS.highlights`), which never touches
//               page markup or layout; the stylesheet lives in a constructed
//               stylesheet (or a tagged <style> fallback) and is removed again.
//   overlay   — degradation path when the page has no Custom Highlight API: a
//               pointer-events:none fixed overlay paints the match rectangles.
//
// Both modes are fully removed by the clear operation, so stopping a search
// restores the page.

/** Highlight registry names; surfaced for tests and documentation. */
export const FIND_ALL_HIGHLIGHT = 'dsh-find-all'
export const FIND_ACTIVE_HIGHLIGHT = 'dsh-find-active'
/** Non-enumerable page global that exposes the current search for tests. */
export const FIND_MARKER = '__dshFind'

/**
 * Runs in the page. `op` is 'find' or 'clear'. Returns
 * `{matches, activeMatch, mode}` where activeMatch is 1-based (0 = none).
 *
 * Keep this function self-contained: it is serialized with Function#toString,
 * so it must not reference module scope.
 */
function dshFindPage(op, query, index) {
  const KEY = '__dshFind'
  const ALL = 'dsh-find-all'
  const ACTIVE = 'dsh-find-active'
  const SKIP = {
    SCRIPT: 1,
    STYLE: 1,
    NOSCRIPT: 1,
    TEMPLATE: 1,
    TEXTAREA: 1,
    SELECT: 1,
    OPTION: 1,
    IFRAME: 1,
    FRAME: 1,
    CANVAS: 1,
    SVG: 1,
    VIDEO: 1,
    AUDIO: 1,
    HEAD: 1,
    TITLE: 1,
    META: 1,
    LINK: 1,
  }
  const MAX_BOXES = 1200

  function clearPage(state) {
    if (!state) {
      try {
        delete window[KEY]
      } catch (error) {
        /* ignore */
      }
      return
    }
    try {
      if (window.CSS && CSS.highlights) {
        CSS.highlights.delete(ALL)
        CSS.highlights.delete(ACTIVE)
      }
    } catch (error) {
      /* ignore */
    }
    try {
      if (state.sheet) {
        const sheets = Array.prototype.slice.call(document.adoptedStyleSheets || [])
        document.adoptedStyleSheets = sheets.filter((item) => item !== state.sheet)
      }
    } catch (error) {
      /* ignore */
    }
    try {
      if (state.styleEl && state.styleEl.parentNode) state.styleEl.parentNode.removeChild(state.styleEl)
    } catch (error) {
      /* ignore */
    }
    try {
      if (state.overlay && state.overlay.parentNode) state.overlay.parentNode.removeChild(state.overlay)
    } catch (error) {
      /* ignore */
    }
    try {
      if (state.raf) cancelAnimationFrame(state.raf)
    } catch (error) {
      /* ignore */
    }
    try {
      if (state.onScroll) {
        window.removeEventListener('scroll', state.onScroll, true)
        window.removeEventListener('resize', state.onScroll, true)
      }
    } catch (error) {
      /* ignore */
    }
    try {
      delete window[KEY]
    } catch (error) {
      /* ignore */
    }
  }

  function installStyles(state) {
    const css =
      '::highlight(' +
      ALL +
      '){background-color:rgba(255,214,0,0.55);}' +
      '::highlight(' +
      ACTIVE +
      '){background-color:rgba(255,138,0,0.9);color:rgba(17,17,17,1);}'
    // Constructed stylesheets are not blocked by a page CSP. Fall back to a
    // tagged <style> element where the API is unavailable.
    try {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(css)
      const sheets = Array.prototype.slice.call(document.adoptedStyleSheets || [])
      document.adoptedStyleSheets = sheets.concat([sheet])
      state.sheet = sheet
      return
    } catch (error) {
      /* fall through */
    }
    try {
      const el = document.createElement('style')
      el.setAttribute('data-dsh-find-style', '')
      el.textContent = css
      ;(document.head || document.documentElement).appendChild(el)
      state.styleEl = el
    } catch (error) {
      /* ignore: search still works, only the colour is missing */
    }
  }

  function collectRanges(needle) {
    const ranges = []
    const root = document.body || document.documentElement
    if (!root) return ranges
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(escaped, 'gi')
    const walker = document.createTreeWalker(root, 4, {
      acceptNode(node) {
        if (!node.nodeValue) return 2
        let el = node.parentElement
        while (el && el !== document.documentElement) {
          if (SKIP[el.tagName]) return 2
          if (el.hasAttribute && (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true')) return 2
          el = el.parentElement
        }
        return 1
      },
    })
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue
      re.lastIndex = 0
      let match = re.exec(text)
      while (match) {
        const range = document.createRange()
        range.setStart(node, match.index)
        range.setEnd(node, match.index + match[0].length)
        ranges.push(range)
        if (match[0].length === 0) re.lastIndex += 1
        match = re.exec(text)
      }
    }
    return ranges
  }

  function scrollToRange(range) {
    const node = range.startContainer
    const el = node && node.nodeType === 1 ? node : node && node.parentElement
    if (!el || typeof el.scrollIntoView !== 'function') return
    try {
      el.scrollIntoView({ block: 'center', inline: 'nearest' })
    } catch (error) {
      try {
        el.scrollIntoView()
      } catch (inner) {
        /* ignore */
      }
    }
    // scrollIntoView centres the whole block; if the match itself is still
    // outside the viewport, nudge the window so it is visible.
    try {
      const rect = range.getBoundingClientRect()
      if (!rect || (!rect.width && !rect.height)) return
      const viewportHeight = window.innerHeight || 0
      if (rect.top < 0 || rect.bottom > viewportHeight) {
        window.scrollBy(0, rect.top - viewportHeight / 2 + rect.height / 2)
      }
    } catch (error) {
      /* ignore */
    }
  }

  function drawOverlay(state) {
    const overlay = state.overlay
    if (!overlay) return
    while (overlay.firstChild) overlay.removeChild(overlay.firstChild)
    const ranges = state.ranges
    let drawn = 0
    function paint(range, active) {
      const rects = range.getClientRects()
      for (let i = 0; i < rects.length; i += 1) {
        if (drawn >= MAX_BOXES) return
        const rect = rects[i]
        if (!rect || rect.width <= 0 || rect.height <= 0) continue
        const box = document.createElement('div')
        box.setAttribute('data-dsh-find-box', active ? 'active' : 'match')
        const style = box.style
        style.position = 'fixed'
        style.left = rect.left + 'px'
        style.top = rect.top + 'px'
        style.width = rect.width + 'px'
        style.height = rect.height + 'px'
        style.pointerEvents = 'none'
        style.background = active ? 'rgba(255,138,0,0.9)' : 'rgba(255,214,0,0.55)'
        style.borderRadius = '2px'
        overlay.appendChild(box)
        drawn += 1
      }
    }
    for (let i = 0; i < ranges.length; i += 1) {
      if (i !== state.active) paint(ranges[i], false)
    }
    if (state.active >= 0 && ranges[state.active]) paint(ranges[state.active], true)
  }

  function buildOverlay(state) {
    const overlay = document.createElement('div')
    overlay.setAttribute('data-dsh-find-overlay', '')
    const style = overlay.style
    style.position = 'fixed'
    style.left = '0'
    style.top = '0'
    style.width = '100%'
    style.height = '100%'
    style.pointerEvents = 'none'
    style.zIndex = '2147483647'
    style.overflow = 'hidden'
    ;(document.documentElement || document.body).appendChild(overlay)
    state.overlay = overlay
    const redraw = function () {
      if (state.raf) return
      state.raf = requestAnimationFrame(function () {
        state.raf = 0
        drawOverlay(state)
      })
    }
    state.onScroll = redraw
    window.addEventListener('scroll', redraw, true)
    window.addEventListener('resize', redraw, true)
  }

  clearPage(window[KEY])
  if (op === 'clear') return { matches: 0, activeMatch: 0, mode: 'none' }

  const needle = typeof query === 'string' ? query : String(query == null ? '' : query)
  if (!needle) return { matches: 0, activeMatch: 0, mode: 'none' }

  const ranges = collectRanges(needle)
  const total = ranges.length
  let active = -1
  if (total > 0) {
    const wanted = typeof index === 'number' && Number.isFinite(index) ? Math.trunc(index) : 0
    active = ((wanted % total) + total) % total
  }

  const state = {
    mode: 'none',
    query: needle,
    ranges: ranges,
    active: active,
    sheet: null,
    styleEl: null,
    overlay: null,
    onScroll: null,
    raf: 0,
  }

  if (total > 0) {
    const canHighlight = !!(window.CSS && CSS.highlights && typeof window.Highlight === 'function')
    if (canHighlight) {
      state.mode = 'highlight'
      installStyles(state)
      try {
        const all = new window.Highlight()
        for (let i = 0; i < ranges.length; i += 1) all.add(ranges[i])
        CSS.highlights.set(ALL, all)
        CSS.highlights.set(ACTIVE, new window.Highlight(ranges[active]))
      } catch (error) {
        /* search still works without colour */
      }
      scrollToRange(ranges[active])
    } else {
      state.mode = 'overlay'
      buildOverlay(state)
      scrollToRange(ranges[active])
      drawOverlay(state)
    }
  }

  Object.defineProperty(window, KEY, {
    value: state,
    configurable: true,
    writable: true,
    enumerable: false,
  })
  return { matches: total, activeMatch: active + 1, mode: state.mode }
}

function callExpression(args) {
  return ';(' + dshFindPage.toString() + ')(' + args + ')'
}

/** Runtime.evaluate expression for a search. `index` is 0-based. */
export function findExpression(query, index) {
  const wanted = Number.isFinite(index) ? Math.trunc(index) : 0
  return callExpression(`${JSON.stringify('find')}, ${JSON.stringify(String(query))}, ${wanted}`)
}

/** Runtime.evaluate expression that removes highlights and search state. */
export function clearFindExpression() {
  return callExpression(`${JSON.stringify('clear')}`)
}

/** Normalize the page result into the engine-side `{matches, activeMatch}`. */
export function normalizeFindResult(value) {
  const matches = Math.max(0, Math.trunc(Number(value?.matches) || 0))
  const activeMatch = Math.max(0, Math.min(matches, Math.trunc(Number(value?.activeMatch) || 0)))
  const mode = typeof value?.mode === 'string' ? value.mode : 'none'
  return { matches, activeMatch, mode }
}
