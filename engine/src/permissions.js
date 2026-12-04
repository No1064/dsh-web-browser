// Site permissions (docs/permissions.md).
//
// Chrome has no "permission request" event for the panel: the engine queries the
// current state through the page's Permissions API and pre-grants/denies at the
// origin level through CDP. Only the active tab's http(s) origin is supported.
export const PERMISSION_NAMES = [
  'geolocation',
  'notifications',
  'camera',
  'microphone',
  'clipboard-read',
  'clipboard-write',
  'persistent-storage',
]

export const PERMISSION_SETTINGS = ['granted', 'denied', 'prompt']

// `Browser.grantPermissions` uses the CDP PermissionType enum instead of the web
// PermissionDescriptor names; only needed for the fallback path.
const GRANT_PERMISSION_TYPES = {
  geolocation: 'geolocation',
  notifications: 'notifications',
  camera: 'videoCapture',
  microphone: 'audioCapture',
  'clipboard-read': 'clipboardReadWrite',
  'clipboard-write': 'clipboardSanitizedWrite',
  'persistent-storage': 'durableStorage',
}

/** Whether `name` is in the supported whitelist. */
export function isKnownPermission(name) {
  return PERMISSION_NAMES.includes(String(name))
}

/** CDP PermissionType for Browser.grantPermissions, or null when unsupported. */
export function grantPermissionType(name) {
  return GRANT_PERMISSION_TYPES[String(name)] || null
}

/** Page-side expression: `{name: 'granted'|'denied'|'prompt'|'unknown'}`. */
export function permissionsExpression(names = PERMISSION_NAMES) {
  const list = JSON.stringify(names)
  return `(async () => {
  const names = ${list}
  const result = {}
  for (const name of names) {
    try {
      const status = await navigator.permissions.query({ name })
      result[name] = String(status.state || 'unknown')
    } catch (error) {
      result[name] = 'unknown'
    }
  }
  return result
})()`
}

/** Normalize the page result into the protocol's permissions map. */
export function normalizePermissions(value, names = PERMISSION_NAMES) {
  const permissions = {}
  for (const name of names) {
    const state = value && typeof value === 'object' ? String(value[name] || 'unknown') : 'unknown'
    permissions[name] = PERMISSION_SETTINGS.includes(state) ? state : 'unknown'
  }
  return permissions
}
