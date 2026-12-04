// Synthetic clipboard image paste (docs/image-paste.md): build a page-side
// expression that dispatches a paste Event whose clipboardData carries File
// objects. Browser-native image paste is not available for textarea inputs.
const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'])
const MAX_IMAGES = 5
const MAX_BYTES = 10 * 1024 * 1024

const MIME_EXTENSION = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

function invalid(message) {
  const error = new Error(message)
  error.httpStatus = 400
  return error
}

function decodeBase64(value, label) {
  const raw = String(value || '').trim()
  if (!raw) throw invalid(`${label} data is required`)
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(raw) || raw.length % 4 !== 0) {
    throw invalid(`${label} data is not valid base64`)
  }
  const bytes = Buffer.from(raw, 'base64')
  if (bytes.length === 0) throw invalid(`${label} data is empty`)
  return { bytes, base64: raw }
}

/**
 * Validate/normalize pasteImage files (1-5 images, allowed mime, <=10MB each and
 * total). Throws errors with httpStatus=400 for the server.
 */
export function normalizePasteImageFiles(files) {
  if (!Array.isArray(files)) throw invalid('files must be an array')
  if (files.length < 1 || files.length > MAX_IMAGES) throw invalid(`files must contain 1-${MAX_IMAGES} images`)
  let total = 0
  const normalized = []
  files.forEach((file, index) => {
    if (!file || typeof file !== 'object') throw invalid(`files[${index}] must be an object`)
    let mime = String(file.mime || '').trim().toLowerCase()
    let data = String(file.data || '').trim()
    // Accept a data URL as a convenience; the protocol itself uses raw base64.
    const dataUrl = /^data:([^;,]+);base64,(.*)$/i.exec(data)
    if (dataUrl) {
      if (!mime) mime = dataUrl[1].toLowerCase()
      data = dataUrl[2]
    }
    if (!ALLOWED_MIME.has(mime)) throw invalid(`files[${index}].mime must be image/png, image/jpeg, image/webp or image/gif`)
    const decoded = decodeBase64(data, `files[${index}]`)
    if (decoded.bytes.length > MAX_BYTES) throw invalid(`files[${index}] exceeds 10MB`)
    total += decoded.bytes.length
    if (total > MAX_BYTES) throw invalid('total image size exceeds 10MB')
    const requestedName = typeof file.name === 'string' ? file.name.trim() : ''
    const name = requestedName || `image-${index + 1}.${MIME_EXTENSION[mime] || 'bin'}`
    normalized.push({ data: decoded.base64, mime, name, size: decoded.bytes.length })
  })
  return normalized
}

function jsString(value) {
  return JSON.stringify(String(value))
}

/** Page expression that dispatches the synthetic paste into the focused element. */
export function buildPasteImageExpression(files) {
  const payload = files.map((file) => ({
    data: file.data,
    mime: file.mime,
    name: file.name,
  }))
  return `(() => {
    const files = ${JSON.stringify(payload)};
    const active = document.activeElement;
    const target = active && active !== document.body ? active : document.body;
    try {
      const dataTransfer = new DataTransfer();
      for (const item of files) {
        const binary = atob(item.data);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
        dataTransfer.items.add(new File([bytes], item.name, { type: item.mime }));
      }
      const event = new Event('paste', { bubbles: true, cancelable: true, composed: true });
      Object.defineProperty(event, 'clipboardData', { value: dataTransfer, configurable: true });
      Object.defineProperty(event, 'items', { value: dataTransfer.items, configurable: true });
      Object.defineProperty(event, 'types', { value: dataTransfer.types, configurable: true });
      const dispatched = target.dispatchEvent(event);
      return {
        ok: true,
        target: target.tagName || 'BODY',
        targetId: target.id || '',
        files: dataTransfer.files.length,
        defaultPrevented: event.defaultPrevented,
        dispatched,
      };
    } catch (error) {
      return { ok: false, error: String(error && error.message ? error.message : error) };
    }
  })()`
}

export const PASTE_IMAGE_LIMITS = { MAX_IMAGES, MAX_BYTES, ALLOWED_MIME: [...ALLOWED_MIME] }
