// Page-side hit test for the M1c `context` command (right-click menu info).
//
// Runs inside the page via Runtime.evaluate and reads only: nearest link, its
// text, the current selection, whether the hit element accepts text input, and
// the page URL. Coordinates are layout-viewport CSS pixels (the engine divides
// the panel point by the zoom factor before calling this).
//
// Keep the function self-contained: it is serialized with Function#toString.

const MAX_SELECTION = 10_000
const MAX_LINK_TEXT = 500
const MAX_MEDIA_URL = 4_096

function contextAtPoint(x, y) {
  const MAX_SELECTION_CHARS = 10000
  const MAX_LINK_TEXT_CHARS = 500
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

  const result = {
    link: '',
    linkText: '',
    selection: '',
    editable: false,
    pageUrl: '',
    imageUrl: '',
    mediaUrl: '',
  }
  const MAX_MEDIA_URL_CHARS = 4096
  try {
    result.pageUrl = String(location.href || '')
  } catch (error) {
    /* ignore opaque origins */
  }
  try {
    const selection = window.getSelection()
    if (selection) result.selection = String(selection.toString() || '').slice(0, MAX_SELECTION_CHARS)
  } catch (error) {
    /* ignore */
  }

  let element = null
  try {
    element = document.elementFromPoint(Number(x) || 0, Number(y) || 0)
  } catch (error) {
    element = null
  }
  if (!element) return result

  const path = []
  for (let node = element; node && node.nodeType === 1 && path.length < 64; node = node.parentElement) {
    path.push(node)
  }

  const anchor = path.find((node) => (node.tagName === 'A' || node.tagName === 'AREA') && node.hasAttribute('href'))
  if (anchor) {
    try {
      result.link = String(anchor.href || '')
    } catch (error) {
      result.link = ''
    }
    const text = String(anchor.innerText || anchor.textContent || '').replace(/\s+/g, ' ').trim()
    result.linkText = text.slice(0, MAX_LINK_TEXT_CHARS)
  }

  for (const node of path) {
    if (node.isContentEditable) {
      result.editable = true
      break
    }
    const tag = node.tagName
    if (tag === 'TEXTAREA' || tag === 'INPUT') {
      if (!node.disabled && !node.readOnly) {
        const type = String(node.type || 'text').toLowerCase()
        if (tag === 'TEXTAREA' || TEXT_INPUT_TYPES[type] || !node.type) {
          result.editable = true
          if (node === document.activeElement) {
            result.selection = ''
            if (type !== 'password' && typeof node.selectionStart === 'number' && typeof node.selectionEnd === 'number') {
              result.selection = node.value.slice(node.selectionStart, node.selectionEnd).slice(0, MAX_SELECTION_CHARS)
            }
          }
          break
        }
      }
    }
  }
  // Chrome-like context menu: expose the hit image / media so the panel can
  // offer "open image in new tab" / "copy image address" etc.
  const imageNode = path.find((node) => node.tagName === 'IMG')
  if (imageNode) {
    try {
      result.imageUrl = String(imageNode.currentSrc || imageNode.src || '').slice(0, MAX_MEDIA_URL_CHARS)
    } catch (error) {
      result.imageUrl = ''
    }
  } else {
    const picture = path.find((node) => node.tagName === 'PICTURE')
    const pictureImage = picture && picture.querySelector ? picture.querySelector('img') : null
    if (pictureImage) {
      try {
        result.imageUrl = String(pictureImage.currentSrc || pictureImage.src || '').slice(0, MAX_MEDIA_URL_CHARS)
      } catch (error) {
        result.imageUrl = ''
      }
    }
  }
  const mediaNode = path.find((node) => node.tagName === 'VIDEO' || node.tagName === 'AUDIO')
  if (mediaNode) {
    let mediaUrl = ''
    try {
      mediaUrl = String(mediaNode.currentSrc || mediaNode.src || '')
    } catch (error) {
      mediaUrl = ''
    }
    if (!mediaUrl && mediaNode.querySelector) {
      const source = mediaNode.querySelector('source[src]')
      if (source) {
        try {
          mediaUrl = String(source.src || '')
        } catch (error) {
          mediaUrl = ''
        }
      }
    }
    result.mediaUrl = mediaUrl.slice(0, MAX_MEDIA_URL_CHARS)
  }

  return result
}

/** Runtime.evaluate expression for the hit test at layout coordinates. */
export function contextExpression(x, y) {
  const pointX = Number.isFinite(Number(x)) ? Number(x) : 0
  const pointY = Number.isFinite(Number(y)) ? Number(y) : 0
  return ';(' + contextAtPoint.toString() + ')(' + pointX + ', ' + pointY + ')'
}

/** Normalize the page result into the contract shape. */
export function normalizeContextResult(value) {
  const link = typeof value?.link === 'string' ? value.link : ''
  const linkText = typeof value?.linkText === 'string' ? value.linkText.slice(0, MAX_LINK_TEXT) : ''
  const selection = typeof value?.selection === 'string' ? value.selection.slice(0, MAX_SELECTION) : ''
  const editable = Boolean(value?.editable)
  const pageUrl = typeof value?.pageUrl === 'string' ? value.pageUrl : ''
  const imageUrl = typeof value?.imageUrl === 'string' ? value.imageUrl.slice(0, MAX_MEDIA_URL) : ''
  const mediaUrl = typeof value?.mediaUrl === 'string' ? value.mediaUrl.slice(0, MAX_MEDIA_URL) : ''
  return { link, linkText, selection, editable, pageUrl, imageUrl, mediaUrl }
}
