// Page permission prompts (docs/permission-prompt.md).
//
// Chrome headless shows no permission bubble and CDP has no request event, so
// the engine injects a small wrapper around getUserMedia / Notification
// .requestPermission: the wrapper reports the request through a Runtime binding,
// the panel answers, and the engine calls `__dcpPermissionRespond` to continue.
export const PERMISSION_PROMPT_KINDS = ['microphone', 'camera', 'camera+microphone', 'notifications']

/** Web permission names granted/denied for a prompt kind. */
export function permissionNamesForKind(kind) {
  if (kind === 'microphone') return ['microphone']
  if (kind === 'camera') return ['camera']
  if (kind === 'camera+microphone') return ['camera', 'microphone']
  if (kind === 'notifications') return ['notifications']
  return []
}

/** Parse the binding payload `{"id":"pb-…","kind":"microphone"}`. */
export function parsePermissionPromptPayload(payload) {
  if (typeof payload !== 'string' || payload.length === 0 || payload.length > 4096) return null
  let value
  try {
    value = JSON.parse(payload)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const bindingId = typeof value.id === 'string' ? value.id : ''
  const kind = typeof value.kind === 'string' ? value.kind : ''
  if (!bindingId || bindingId.length > 128) return null
  if (!PERMISSION_PROMPT_KINDS.includes(kind)) return null
  return { bindingId, kind }
}

/** Page-side bootstrap injected on every new document (main world). */
export function permissionPromptScript() {
  return `(() => {
  if (window.__dcpPermissionPromptInstalled) return
  window.__dcpPermissionPromptInstalled = true
  const pending = new Map()
  let seq = 0
  const denied = () => new DOMException('Permission denied', 'NotAllowedError')
  const randomTag = () => Math.random().toString(36).slice(2, 8)
  // Runtime.addBinding is applied to the context shortly after the navigation
  // commits; the wrapper waits for the bridge at request time.
  const waitForBinding = (timeoutMs) => new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs
    const check = () => {
      if (typeof window.__dcpPermissionRequest === 'function') { resolve(window.__dcpPermissionRequest); return }
      if (Date.now() >= deadline) { resolve(null); return }
      setTimeout(check, 25)
    }
    check()
  })
  const requestPermission = async (kind) => {
    const bindingId = 'pb-' + (++seq) + '-' + randomTag()
    const send = await waitForBinding(3000)
    if (!send) throw denied()
    return new Promise((resolve, reject) => {
      pending.set(bindingId, (allowed) => {
        if (allowed) resolve()
        else reject(denied())
      })
      try {
        send(JSON.stringify({ id: bindingId, kind }))
      } catch (error) {
        pending.delete(bindingId)
        reject(denied())
      }
    })
  }
  window.__dcpPermissionRespond = (id, allowed) => {
    const resolver = pending.get(id)
    if (!resolver) return false
    pending.delete(id)
    resolver(Boolean(allowed))
    return true
  }
  const permissionState = async (names) => {
    let state = 'granted'
    for (const name of names) {
      try {
        const status = await navigator.permissions.query({ name })
        if (status.state === 'denied') return 'denied'
        if (status.state !== 'granted') state = 'prompt'
      } catch {
        state = 'prompt'
      }
    }
    return state
  }
  const mediaDevices = navigator.mediaDevices
  if (mediaDevices && typeof mediaDevices.getUserMedia === 'function') {
    const originalGetUserMedia = mediaDevices.getUserMedia.bind(mediaDevices)
    mediaDevices.getUserMedia = async function (constraints) {
      const wantsAudio = Boolean(constraints && constraints.audio)
      const wantsVideo = Boolean(constraints && constraints.video)
      if (!wantsAudio && !wantsVideo) return originalGetUserMedia(constraints)
      const kind = wantsAudio && wantsVideo ? 'camera+microphone' : wantsVideo ? 'camera' : 'microphone'
      const names = wantsAudio && wantsVideo ? ['camera', 'microphone'] : wantsVideo ? ['camera'] : ['microphone']
      const state = await permissionState(names)
      if (state === 'granted') return originalGetUserMedia(constraints)
      if (state === 'denied') throw denied()
      await requestPermission(kind)
      return originalGetUserMedia(constraints)
    }
  }
  const NotificationCtor = window.Notification
  if (NotificationCtor && typeof NotificationCtor.requestPermission === 'function') {
    const originalRequestPermission = NotificationCtor.requestPermission.bind(NotificationCtor)
    const wrappedRequestPermission = async function (callback) {
      let result = 'denied'
      const state = NotificationCtor.permission === 'granted' ? 'granted' : await permissionState(['notifications'])
      if (state === 'granted') {
        try { result = await originalRequestPermission() } catch (error) { result = NotificationCtor.permission || 'denied' }
      } else if (state !== 'denied') {
        try {
          await requestPermission('notifications')
          try { result = await originalRequestPermission() } catch (error) { result = 'granted' }
        } catch (error) {
          result = 'denied'
        }
      }
      if (typeof callback === 'function') {
        try { callback(result) } catch (error) { /* page callback */ }
      }
      return result
    }
    try {
      Object.defineProperty(NotificationCtor, 'requestPermission', {
        value: wrappedRequestPermission,
        configurable: true,
        writable: true,
      })
    } catch (error) {
      try { NotificationCtor.requestPermission = wrappedRequestPermission } catch (error) { /* locked */ }
    }
  }
})()`
}
