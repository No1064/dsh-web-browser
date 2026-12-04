    const systemEventListeners = new Set()
    featureSystemEvent = (type, payload) => {
      for (const listener of systemEventListeners) listener(type, payload)
    }

    // Downloads live outside a single component: the toolbar button, the
    // downloads view and the floating toast all read one shared snapshot.
    const downloadItems = []
    const downloadListeners = new Set()
    let downloadDir = ''
    let downloadDirApplied = ''
    const DOWNLOAD_DIR_KEY = 'dsh-web-browser:downloads-dir'
    function downloadEmit() {
      const snapshot = downloadItems.slice(-100)
      for (const listener of downloadListeners) listener(snapshot)
    }
    function downloadUpsert(item) {
      if (!item || !item.id) return
      const index = downloadItems.findIndex((entry) => entry.id === item.id)
      if (index >= 0) downloadItems[index] = Object.assign({}, downloadItems[index], item)
      else downloadItems.push(item)
      downloadEmit()
    }
    function downloadReplace(items) {
      downloadItems.length = 0
      for (const item of items) if (item && item.id) downloadItems.push(item)
      downloadEmit()
    }
    systemEventListeners.add((type, payload) => {
      if (payload && typeof payload === 'object' && typeof payload.dir === 'string' && payload.dir) {
        downloadDir = payload.dir
      }
      if (type === 'panelDownloads' && Array.isArray(payload && payload.items)) {
        downloadReplace(payload.items)
      }
      if (type === 'download' && payload && payload.id) {
        if (payload.state === 'removed') {
          const index = downloadItems.findIndex((entry) => entry.id === payload.id)
          if (index >= 0) {
            downloadItems.splice(index, 1)
            downloadEmit()
          }
          return
        }
        downloadUpsert(payload)
      }
    })

    function SystemPrompt({ request, send, close }) {
      const dialogRef = React.useRef(null)
      const fileRef = React.useRef(null)
      const [error, setError] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [text, setText] = React.useState(request.payload.defaultPrompt || '')
      const { type, payload } = request
      const pageDialog = type === 'dialog'
      const permission = type === 'permissionRequest'
      const labels = {
        geolocation: featureText('位置', 'location'),
        notifications: featureText('通知', 'notifications'),
        camera: featureText('摄像头', 'camera'),
        microphone: featureText('麦克风', 'microphone'),
        'camera+microphone': featureText('摄像头和麦克风', 'camera and microphone'),
      }
      const title = pageDialog ? featureText('网页提示', 'Page dialog') : permission
        ? featureText('网站权限请求', 'Site permission request')
        : payload.directory ? featureText('选择上传文件夹', 'Choose a folder to upload') : featureText('选择上传文件', 'Choose files to upload')
      const canPick = typeof window.__DSH_HOST_PATHS__?.pathFor === 'function'
      // The host file picker is the real upload UI: open it directly and never
      // show our own dialog. The fallback dialog exists only for hosts that
      // cannot hand us a path (or when the picker cannot be triggered at all).
      const [fallback, setFallback] = React.useState(!canPick || pageDialog || permission)
      const autoFile = !pageDialog && !permission && canPick && !fallback

      React.useEffect(() => {
        const dialog = dialogRef.current
        if (!dialog) return undefined
        if (autoFile) {
          if (dialog.open) dialog.close()
          return undefined
        }
        if (!dialog.open) dialog.showModal()
        return () => { if (dialog.open) dialog.close() }
      }, [autoFile])

      React.useEffect(() => {
        if (!autoFile) return undefined
        const frame = requestAnimationFrame(() => {
          const input = fileRef.current
          if (!input) {
            setFallback(true)
            return
          }
          try {
            input.click()
          } catch (error) {
            setFallback(true)
          }
        })
        return () => cancelAnimationFrame(frame)
      }, [autoFile])

      React.useEffect(() => {
        if (!autoFile) return undefined
        const input = fileRef.current
        if (!input) return undefined
        const onCancel = () => { void answer('cancel') }
        input.addEventListener('cancel', onCancel)
        return () => input.removeEventListener('cancel', onCancel)
      }, [autoFile])

      async function answer(action, fields) {
        if (busy) return
        setBusy(true)
        setError('')
        try {
          await send({ type, requestId: payload.requestId, action, ...fields })
          close()
        } catch (failure) {
          const message = String((failure && failure.message) || failure || '')
          try { console.warn('[dsh-web-browser] prompt answer failed:', message) } catch (error) { /* console may be closed */ }
          // The engine drops a prompt after its timeout; answering a stale one
          // is not a user error, and the page simply asks again on retry.
          if (/expired|unknown|not found/i.test(message)) {
            close()
            return
          }
          setError(message)
        } finally {
          setBusy(false)
        }
      }

      function decline() {
        answer(pageDialog ? (payload.type === 'alert' ? 'accept' : 'dismiss') : permission ? 'deny' : 'cancel')
      }

      function selectFiles(event) {
        try {
          const files = Array.from(event.target.files || [])
          if (!files.length) return
          const paths = files.map((file) => window.__DSH_HOST_PATHS__.pathFor(file))
          if (paths.some((path) => !path)) throw new Error('path unavailable')
          let selected = paths
          if (payload.directory) {
            const relative = files[0].webkitRelativePath
            const separator = paths[0].includes('\\') ? '\\' : '/'
            if (!relative || !relative.includes('/')) throw new Error('folder path unavailable')
            const suffix = relative.split('/').slice(1).join(separator)
            if (!paths[0].endsWith(separator + suffix)) throw new Error('folder path mismatch')
            selected = [paths[0].slice(0, -(suffix.length + 1))]
          }
          if (selected.length > 50) {
            setError(featureText('每次最多可上传 50 个文件。', 'Choose up to 50 files at a time.'))
            return
          }
          answer('accept', { files: selected })
        } catch {
          setError(featureText('无法读取所选文件，请重新选择。', 'Could not access the selection. Choose it again.'))
        } finally {
          event.target.value = ''
        }
      }

      return h('dialog', {
        ref: dialogRef,
        className: 'dbp-systemPrompt',
        'data-auto-file': autoFile ? 'true' : undefined,
        'aria-hidden': autoFile ? true : undefined,
        'aria-label': title,
        onCancel: (event) => { event.preventDefault(); decline() },
      }, [
        h('h2', { key: 'title' }, title),
        pageDialog ? h('p', { key: 'message' }, payload.message) : null,
        permission ? h('p', { key: 'origin' }, [payload.origin, ' · ', labels[payload.kind] || payload.kind]) : null,
        pageDialog && payload.hasPrompt ? h('input', {
          key: 'input', autoFocus: true, value: text,
          'aria-label': featureText('网页回复', 'Page response'), onChange: (event) => setText(event.target.value),
          onKeyDown: (event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) answer('accept', { promptText: text }) },
        }) : null,
        !pageDialog && !permission && canPick ? h('input', {
          ref: fileRef, hidden: true, key: 'files', type: 'file', multiple: payload.mode === 'selectMultiple' || payload.directory,
          webkitdirectory: payload.directory ? '' : undefined, onChange: selectFiles,
        }) : null,
        !pageDialog && !permission && !canPick ? h('p', { key: 'help' }, featureText('当前宿主无法读取所选文件。请在独立浏览器中打开该网页后上传。', 'Open this page in a separate browser to upload files.')) : null,
        error ? h('p', { key: 'error', role: 'alert' }, error) : null,
        h('div', { key: 'actions', className: 'dbp-actions' }, [
          !pageDialog || payload.type !== 'alert' ? h('button', { key: 'cancel', type: 'button', className: 'dbp-btn', disabled: busy, onClick: decline },
            permission ? featureText('拒绝', 'Deny') : featureText('取消', 'Cancel')) : null,
          pageDialog ? h('button', { key: 'accept', type: 'button', className: 'dbp-btn', onClick: () => answer('accept', { promptText: text }) }, featureText('确定', 'OK')) : null,
          permission ? h('button', { key: 'allow', type: 'button', className: 'dbp-btn', disabled: busy, onClick: () => answer('allow') }, featureText('允许该网站', 'Allow this site')) : null,
          !pageDialog && !permission && canPick ? h('button', { key: 'pick', type: 'button', className: 'dbp-btn', onClick: () => fileRef.current?.click() }, featureText('选择', 'Choose')) : null,
        ]),
      ])
    }

    function SystemBrowserPrompts({ surface }) {
      const [requests, setRequests] = React.useState({})
      React.useEffect(() => {
        if (surface.engineMode !== 'system') {
          setRequests({})
          return
        }
        const receive = (type, payload) => {
          if (!['dialog', 'permissionRequest', 'fileChooser'].includes(type)) return
          setRequests((previous) => ({ ...previous, [type]: payload?.pending !== false && payload ? { type, payload } : null }))
        }
        systemEventListeners.add(receive)
        return () => systemEventListeners.delete(receive)
      }, [surface.engineMode])
      const request = [requests.dialog, requests.permissionRequest, requests.fileChooser]
        .find((item) => item && (!item.payload.tabId || item.payload.tabId === surface.activeId))
      if (surface.engineMode !== 'system' || !request) return null
      return h(SystemPrompt, {
        key: request.type + (request.payload.requestId || request.payload.message),
        request,
        send: surface.requestSystem,
        close: () => setRequests((items) => ({ ...items, [request.type]: null })),
      })
    }

    function useSystemDownloads(surface, enabled) {
      const [items, setItems] = React.useState(() => downloadItems.slice())
      const ready = Boolean(surface.systemReady)
      React.useEffect(() => {
        if (!enabled) {
          setItems([])
          return undefined
        }
        const listener = (next) => setItems(next)
        downloadListeners.add(listener)
        setItems(downloadItems.slice())
        return () => downloadListeners.delete(listener)
      }, [enabled])
      React.useEffect(() => {
        if (!enabled || !ready) return
        surface.sendSystem({ type: 'downloads', action: 'list' }, 'panelDownloads')
        // Re-apply the folder the user picked earlier (engine restarts reset it).
        if (downloadDirApplied !== 'pending') {
          let saved = ''
          try { saved = window.localStorage.getItem(DOWNLOAD_DIR_KEY) || '' } catch (error) { /* ignore */ }
          if (saved) {
            downloadDirApplied = 'pending'
            surface.sendSystem({ type: 'downloads', action: 'setDir', dir: saved }, 'panelDownloads')
          }
        }
      }, [enabled, ready])
      return items
    }

    // Small floating receipt for downloads: the page gives no visible feedback,
    // so show progress while a transfer runs and a short "done" note after.
    function DownloadToast({ surface }) {
      const enabled = surface.engineMode === 'system'
      const items = useSystemDownloads(surface, enabled)
      const active = items.filter((item) => item.state === 'started' || item.state === 'progress')
      const finished = items.filter((item) => item.state === 'completed')
      const latest = finished[finished.length - 1]
      const finishedId = latest ? latest.id : ''
      const [recentId, setRecentId] = React.useState('')
      React.useEffect(() => {
        if (!finishedId) return undefined
        setRecentId(finishedId)
        const timer = window.setTimeout(() => setRecentId(''), 5000)
        return () => window.clearTimeout(timer)
      }, [finishedId])
      if (!enabled) return null
      const running = active.length > 0
      const showDone = !running && recentId && latest && latest.id === recentId
      if (!running && !showDone) return null
      const formatBytes = (bytes) => {
        const value = Number(bytes) || 0
        if (value <= 0) return ''
        const units = ['B', 'KB', 'MB', 'GB', 'TB']
        let index = 0
        let scaled = value
        while (scaled >= 1024 && index < units.length - 1) {
          scaled /= 1024
          index += 1
        }
        return (index === 0 ? String(Math.round(scaled)) : String(Math.round(scaled * 10) / 10)) + ' ' + units[index]
      }
      const current = running ? active[0] : latest
      const total = Number(current.total) || 0
      const received = Number(current.received) || 0
      const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0
      let meta = featureText('已保存到下载目录', 'Saved to the downloads folder')
      if (running) {
        const parts = []
        parts.push(active.length > 1 ? featureText('共 ' + active.length + ' 个下载', active.length + ' downloads') : featureText('正在下载', 'Downloading'))
        if (total > 0) {
          parts.push(formatBytes(received) + ' / ' + formatBytes(total))
          parts.push(percent + '%')
        } else if (received > 0) {
          parts.push(formatBytes(received))
        }
        meta = parts.join(' · ')
      }
      return h('button', {
        type: 'button',
        className: 'dbp-dl-toast',
        title: featureText('打开下载列表', 'Open downloads'),
        onClick: () => surface.setView('downloads'),
      }, [
        h('span', { key: 'top', className: 'dbp-dl-toastTop' }, [
          h('span', { key: 'icon', className: 'dbp-dl-toastIcon' }, dlGlyph(running ? 'download' : 'done')),
          h('span', { key: 'name', className: 'dbp-dl-toastName' }, String(current.filename || featureText('下载', 'Download'))),
        ]),
        h('span', { key: 'meta', className: 'dbp-dl-toastMeta' }, meta),
        running ? h('span', {
          key: 'bar',
          className: 'dbp-dl-toastBar',
          'data-indeterminate': total > 0 ? undefined : 'true',
        }, h('span', { key: 'fill', className: 'dbp-dl-toastBarFill', style: { width: total > 0 ? percent + '%' : undefined } })) : null,
      ])
    }

    function SystemDownloadsTool({ surface }) {
      const enabled = surface.engineMode === 'system'
      const items = useSystemDownloads(surface, enabled)
      if (!enabled) return null
      const active = items.some((item) => item.state === 'started' || item.state === 'progress')
      const label = featureText('下载', 'Downloads')
      return h('button', {
        type: 'button', className: 'dbp-tool dbp-dl-tool', title: label, 'aria-label': label,
        'aria-pressed': surface.view === 'downloads',
        'data-downloading': active ? 'true' : undefined,
        onClick: () => surface.setView('downloads'),
      }, [
        h('span', { key: 'icon', className: 'dbp-dl-toolIcon' }, h('svg', {
          width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
          'aria-hidden': true, style: { display: 'block', pointerEvents: 'none' },
        }, h('path', { d: 'M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4', strokeLinecap: 'round', strokeLinejoin: 'round' }))),
        // Visible label consumed by the shared text menu that hosts
        // featureToolbarExtras; the generic menu-row CSS lives in the panel shell.
        h('span', { key: 'label', className: 'dbp-menuLabel' }, label),
        active
          ? h('span', { key: 'progress', className: 'dbp-downloadDot', role: 'status' }, featureText('正在下载', 'Downloading'))
          : null,
        active ? h('span', { key: 'badge', className: 'dbp-dl-badge', 'aria-hidden': 'true' }) : null,
      ])
    }

    function dlGlyph(kind, size) {
      const edge = typeof size === 'number' && size > 0 ? size : 16
      const common = {
        width: edge, height: edge, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
        style: { display: 'block', pointerEvents: 'none' },
      }
      if (kind === 'file') {
        return h('svg', common, [
          h('path', { key: 'a', d: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z' }),
          h('path', { key: 'b', d: 'M14 3v5h5' }),
        ])
      }
      if (kind === 'search') {
        return h('svg', common, [
          h('circle', { key: 'a', cx: 11, cy: 11, r: 6.5 }),
          h('path', { key: 'b', d: 'm16 16 4.5 4.5' }),
        ])
      }
      if (kind === 'gear') {
        return h('svg', common, [
          h('circle', { key: 'a', cx: 12, cy: 12, r: 3.2 }),
          h('path', { key: 'b', d: 'M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z' }),
        ])
      }
      if (kind === 'done') {
        return h('svg', common, h('path', { d: 'm5 12.5 4.5 4.5L19 7' }))
      }
      if (kind === 'close') {
        return h('svg', common, [
          h('path', { key: 'a', d: 'm6 6 12 12' }),
          h('path', { key: 'b', d: 'm18 6-12 12' }),
        ])
      }
      return h('svg', common, [
        h('path', { key: 'a', d: 'M12 3v11' }),
        h('path', { key: 'b', d: 'm7.5 10 4.5 4.5 4.5-4.5' }),
        h('path', { key: 'c', d: 'M5 19h14' }),
      ])
    }

    function dlFormatBytes(bytes) {
      const value = Number(bytes)
      if (!isFinite(value) || value <= 0) return ''
      const units = ['B', 'KB', 'MB', 'GB', 'TB']
      let index = 0
      let scaled = value
      while (scaled >= 1024 && index < units.length - 1) {
        scaled /= 1024
        index += 1
      }
      const text = index === 0 ? String(Math.round(scaled)) : String(Math.round(scaled * 10) / 10)
      return text + ' ' + units[index]
    }

    function SystemDownloadsView({ surface }) {
      const items = useSystemDownloads(surface, true)
      const [filter, setFilter] = React.useState('')
      const statusLabels = {
        started: featureText('正在下载', 'Downloading'),
        progress: featureText('正在下载', 'Downloading'),
        completed: featureText('已完成', 'Complete'),
        cancelled: featureText('已取消', 'Canceled'),
        paused: featureText('已暂停', 'Paused'),
        failed: featureText('下载失败', 'Download failed'),
      }
      const needle = filter.trim().toLowerCase()
      const matched = needle
        ? items.filter((item) => String(item.filename || '').toLowerCase().indexOf(needle) !== -1)
        : items
      const ordered = [...matched].reverse()
      const activeCount = items.filter((item) => item.state === 'started' || item.state === 'progress').length
      const backLabel = featureText('返回', 'Back')
      const [dirEditing, setDirEditing] = React.useState(false)
      const [dirNote, setDirNote] = React.useState('')
      const [dirShown, setDirShown] = React.useState(downloadDir)
      const dirInputRef = React.useRef(null)
      function applyDir(next) {
        const value = String(next || '').trim()
        if (!value) {
          setDirNote(featureText('没有读到所选文件夹', 'Could not read the chosen folder'))
          return
        }
        setDirNote('')
        setDirEditing(false)
        setDirShown(value)
        try { window.localStorage.setItem(DOWNLOAD_DIR_KEY, value) } catch (error) { /* ignore */ }
        surface.sendSystem({ type: 'downloads', action: 'setDir', dir: value }, 'panelDownloads')
      }
      function onDirChosen(event) {
        const input = event && event.target
        const files = Array.from(input?.files || [])
        if (input) input.value = ''
        if (!files.length) return
        try {
          const first = files[0]
          const pathFor = window.__DSH_HOST_PATHS__?.pathFor
          const full = typeof pathFor === 'function' ? pathFor(first) : ''
          if (!full) throw new Error('path unavailable')
          const separator = full.includes('\\') ? '\\' : '/'
          const relative = String(first.webkitRelativePath || '')
          const parts = relative.split('/').filter(Boolean)
          const suffix = parts.length > 1 ? parts.slice(1).join(separator) : ''
          const dir = suffix ? full.slice(0, -(suffix.length + 1)) : full.slice(0, -(first.name.length + 1))
          if (!dir) throw new Error('folder path unavailable')
          applyDir(dir)
        } catch (error) {
          setDirNote(featureText('无法读取所选文件夹，请重新选择。', 'Could not read the folder. Choose it again.'))
        }
      }
      const actionTitles = {
        open: featureText('用系统默认应用打开文件', 'Open the file with the default app'),
        revealFile: featureText('在文件夹中显示该文件', 'Show the file in its folder'),
        remove: featureText('删除记录并删除文件', 'Delete the record and the file'),
        pause: featureText('暂停下载', 'Pause the download'),
        resume: featureText('继续下载（会重新开始）', 'Resume (starts over)'),
      }
      function rowAction(label, action, item) {
        return h('button', {
          key: action,
          type: 'button',
          className: 'dbp-dl-rowBtn',
          title: actionTitles[action] || label,
          onClick: () => surface.sendSystem({ type: 'downloads', action, id: item.id }),
        }, label)
      }

      function row(item) {
        const running = item.state === 'started' || item.state === 'progress'
        const total = Number(item.total) || 0
        const received = Number(item.received) || 0
        const percent = total > 0 ? Math.min(100, Math.max(0, Math.round((received / total) * 100))) : null
        const sizeTotal = dlFormatBytes(total || received)
        const sizeText = running && total > 0
          ? dlFormatBytes(received) + (sizeTotal ? ' / ' + sizeTotal : '')
          : sizeTotal
        return h('li', { key: item.id, className: 'dbp-dl-row', 'data-state': item.state }, [
          h('span', { key: 'glyph', className: 'dbp-dl-glyph' }, dlGlyph(running ? 'download' : 'file', 18)),
          h('div', { key: 'body', className: 'dbp-dl-body' }, [
            h('div', { key: 'top', className: 'dbp-dl-top' }, [
              h('span', { key: 'name', className: 'dbp-dl-name', title: item.filename }, item.filename),
            ]),
            sizeText || percent != null
              ? h('div', { key: 'meta', className: 'dbp-dl-meta' }, [
                  sizeText ? h('span', { key: 'size', className: 'dbp-dl-size' }, sizeText) : null,
                  running && percent != null ? h('span', { key: 'pct', className: 'dbp-dl-pct' }, percent + '%') : null,
                ])
              : null,
            running && total > 0
              ? h('progress', {
                  key: 'bar', className: 'dbp-dl-bar', value: received, max: total,
                  'aria-label': item.filename + ' ' + (percent != null ? percent + '%' : ''),
                })
              : null,
          ]),
          h('div', { key: 'side', className: 'dbp-dl-side' }, [
            h('span', { key: 'status', className: 'dbp-dl-status', 'data-state': item.state }, statusLabels[item.state] || item.state),
            item.state === 'completed' && item.path ? rowAction(featureText('打开', 'Open'), 'open', item) : null,
            item.path ? rowAction(featureText('位置', 'Show'), 'revealFile', item) : null,
            running ? rowAction(featureText('暂停', 'Pause'), 'pause', item) : null,
            item.state === 'paused' || item.state === 'failed' ? rowAction(featureText('继续', 'Resume'), 'resume', item) : null,
            rowAction(featureText('删除', 'Delete'), 'remove', item),
          ]),
        ])
      }

      let body
      if (items.length === 0) {
        body = h('div', { key: 'empty', className: 'dbp-dl-empty' }, [
          h('div', { key: 'icon', className: 'dbp-dl-emptyIcon' }, dlGlyph('download', 30)),
          h('div', { key: 'title', className: 'dbp-dl-emptyTitle' }, featureText('还没有下载记录', 'No downloads yet')),
          h('div', { key: 'hint', className: 'dbp-dl-emptyHint' }, featureText('从网页下载的文件会显示在这里。', 'Files you download from web pages appear here.')),
        ])
      } else if (matched.length === 0) {
        body = h('div', { key: 'empty', className: 'dbp-dl-empty' }, [
          h('div', { key: 'icon', className: 'dbp-dl-emptyIcon' }, dlGlyph('search', 30)),
          h('div', { key: 'title', className: 'dbp-dl-emptyTitle' }, featureText('没有匹配的下载', 'No matching downloads')),
          h('div', { key: 'hint', className: 'dbp-dl-emptyHint' }, featureText('换个文件名试试。', 'Try a different file name.')),
        ])
      } else {
        body = h('ul', { key: 'files', className: 'dbp-dl-listInner' }, ordered.map(row))
      }

      return h('div', { className: 'dbp-dl' }, [
        h('div', { key: 'inner', className: 'dbp-dl-inner' }, [
          h('header', { key: 'head', className: 'dbp-dl-head' }, [
            h('button', {
              key: 'back', type: 'button', className: 'dbp-dl-back', title: backLabel, 'aria-label': backLabel,
              onClick: () => { if (surface && typeof surface.setView === 'function') surface.setView(null) },
            }, icon('back')),
            h('div', { key: 'heading', className: 'dbp-dl-heading' }, [
              h('h2', { key: 'title', className: 'dbp-dl-title' }, featureText('下载', 'Downloads')),
              items.length
                ? h('span', { key: 'count', className: 'dbp-dl-count' }, needle
                    ? featureText(matched.length + ' / ' + items.length + ' 项', matched.length + ' / ' + items.length + ' items')
                    : activeCount > 0
                      ? featureText(activeCount + ' 项进行中', activeCount + ' in progress')
                      : featureText('共 ' + items.length + ' 项', items.length + (items.length === 1 ? ' item' : ' items')))
                : null,
            ]),
            h('span', { key: 'spacer', className: 'dbp-dl-headSpacer' }),
            h('button', {
              key: 'openFolder', type: 'button', className: 'dbp-dl-btn', title: featureText('打开下载文件夹', 'Open downloads folder'),
              onClick: () => { try { surface.sendSystem({ type: 'downloads', action: 'reveal' }) } catch (error) { /* reveal is best-effort */ } },
            }, featureText('打开文件夹', 'Open folder')),
            h('button', {
              key: 'dirGear', type: 'button', className: 'dbp-dl-btn dbp-dl-iconBtn',
              title: featureText('下载目录设置', 'Downloads folder settings'),
              'aria-label': featureText('下载目录设置', 'Downloads folder settings'),
              'aria-expanded': dirEditing,
              onClick: () => setDirEditing((open) => !open),
            }, dlGlyph('gear', 15)),
          ]),
          dirEditing ? h('div', { key: 'dirRow', className: 'dbp-dl-dirRow' }, [
            h('span', { key: 'label', className: 'dbp-dl-dirLabel' }, featureText('下载目录', 'Downloads folder')),
            h('span', { key: 'current', className: 'dbp-dl-dirPath', title: dirShown || downloadDir }, dirShown || downloadDir || featureText('默认目录', 'Default folder')),
            h('button', { key: 'pick', type: 'button', className: 'dbp-dl-btn', onClick: () => dirInputRef.current?.click() }, featureText('选择文件夹…', 'Choose folder…')),
            h('input', {
              key: 'file', ref: dirInputRef, type: 'file', className: 'dbp-dl-dirFile',
              webkitdirectory: '', onChange: onDirChosen,
            }),
          ]) : null,
          dirNote ? h('div', { key: 'dirNote', className: 'dbp-dl-dirNote', role: 'alert' }, dirNote) : null,
          h('div', { key: 'searchRow', className: 'dbp-dl-searchRow' }, [
            h('div', { key: 'search', className: 'dbp-dl-searchWrap' }, [
              h('span', { key: 'icon', className: 'dbp-dl-searchIcon' }, dlGlyph('search', 15)),
              h('input', {
                key: 'input', className: 'dbp-dl-search', type: 'text', value: filter,
                placeholder: featureText('筛选文件名', 'Filter by name'),
                spellCheck: false, autoComplete: 'off',
                'aria-label': featureText('筛选下载记录', 'Filter downloads'),
                onChange: (event) => setFilter(event.target.value),
              }),
              filter
                ? h('button', {
                    key: 'clear', type: 'button', className: 'dbp-dl-clear',
                    title: featureText('清除筛选', 'Clear filter'),
                    'aria-label': featureText('清除筛选', 'Clear filter'),
                    onClick: () => setFilter(''),
                  }, dlGlyph('close', 13))
                : null,
            ]),
          ]),
          h('div', { key: 'list', className: 'dbp-dl-list' }, body),
        ]),
      ])
    }

    featureCss.push(
      ".dbp-systemPrompt{width:min(480px,calc(100% - 32px));max-height:calc(100% - 32px);box-sizing:border-box;padding:22px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary)}",
      ".dbp-systemPrompt::backdrop{background:color-mix(in srgb,var(--dsw-alias-label-primary) 28%,transparent)}",
      ".dbp-systemPrompt h2{margin:0;font-size:16px;font-weight:600}",
      ".dbp-systemPrompt p{overflow-wrap:anywhere;white-space:pre-wrap}",
      ".dbp-systemPrompt input:not([hidden]){width:100%;box-sizing:border-box;padding:7px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:inherit}",
      ".dbp-systemPrompt .dbp-actions{justify-content:flex-end;margin-top:16px}",
      ".dbp-dl{display:flex;flex-direction:column;flex:auto;min-height:0;height:100%;overflow:hidden;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.45}",
      ".dbp-dl-inner{display:flex;flex-direction:column;flex:auto;min-height:0;width:100%;max-width:900px;margin:0 auto}",
      ".dbp-dl-head{display:flex;align-items:center;gap:10px;flex:none;min-height:52px;padding:12px 20px;border-bottom:.5px solid var(--dsw-alias-border-l1)}",
      ".dbp-dl-back{display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}",
      ".dbp-dl-back:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)}",
      ".dbp-dl-heading{display:flex;align-items:baseline;gap:9px;min-width:0;flex:none}",
      ".dbp-dl-title{margin:0;font-size:15px;font-weight:600;letter-spacing:.01em;white-space:nowrap}",
      ".dbp-dl-headSpacer{flex:auto;min-width:8px}",
      ".dbp-dl-count{color:var(--dsw-alias-label-secondary);font-size:11.5px;white-space:nowrap}",
      ".dbp-dl-btn{display:inline-flex;align-items:center;justify-content:center;flex:none;height:29px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;font-family:inherit;white-space:nowrap;cursor:pointer}",
      ".dbp-dl-btn:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)}",
      ".dbp-dl-searchRow{flex:none;padding:10px 20px 12px}",
      ".dbp-dl-searchWrap{display:flex;align-items:center;gap:8px;height:32px;padding:0 9px 0 11px;border:.5px solid var(--dsw-alias-border-l2);border-radius:9px;background:var(--dsw-alias-bg-layer-1)}",
      ".dbp-dl-searchWrap:focus-within{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-base)}",
      ".dbp-dl-searchIcon{display:inline-flex;align-items:center;justify-content:center;flex:none;color:var(--dsw-alias-label-secondary)}",
      ".dbp-dl-search{flex:auto;min-width:0;height:100%;border:0;outline:0;background:transparent;color:var(--dsw-alias-label-primary);font-size:12.5px;font-family:inherit}",
      ".dbp-dl-search::placeholder{color:var(--dsw-alias-label-secondary)}",
      ".dbp-dl-clear{display:inline-flex;align-items:center;justify-content:center;flex:none;width:22px;height:22px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}",
      ".dbp-dl-clear:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent)}",
      ".dbp-dl-list{flex:auto;min-height:0;overflow:auto;padding:6px 12px 28px}",
      ".dbp-dl-side{display:flex;align-items:center;justify-content:flex-end;gap:6px;flex:none}",
      ".dbp-dl-row{align-items:center}",
      ".dbp-dl-status{margin-right:2px}",
      ".dbp-dl-iconBtn{width:30px;padding:0;justify-content:center}",
      ".dbp-dl-dirFile{display:none}",
      ".dbp-dl-dirLabel{color:var(--dsw-alias-label-secondary);white-space:nowrap}",
      ".dbp-dl-rowBtn{height:26px;padding:0 9px;border:.5px solid var(--dsw-alias-border-l2);border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11.5px;white-space:nowrap;cursor:pointer}",
      ".dbp-dl-rowBtn:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent)}",
      ".dbp-dl-dirRow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:none;padding:8px 20px;border-bottom:.5px solid var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 45%,transparent);font-size:11.5px}",
      ".dbp-dl-dirPath{flex:1 1 200px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary)}",
      ".dbp-dl-dirInput{flex:2 1 260px;min-width:160px;height:28px;padding:0 8px;border:.5px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px}",
      ".dbp-dl-dirNote{flex:none;padding:6px 20px;color:var(--dsw-alias-state-error-primary);font-size:11.5px}",
      ".dbp-dl-listInner{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}",
      ".dbp-dl-row{display:flex;align-items:flex-start;gap:11px;padding:10px 8px;border-radius:9px;transition:background .12s ease}",
      ".dbp-dl-row:hover{background:color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent)}",
      ".dbp-dl-glyph{display:inline-flex;align-items:center;justify-content:center;flex:none;width:34px;height:34px;border-radius:9px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l1)}",
      ".dbp-dl-row[data-state=\"failed\"] .dbp-dl-glyph{color:var(--dsw-alias-state-error-primary)}",
      ".dbp-dl-body{display:flex;flex-direction:column;gap:3px;flex:auto;min-width:0;padding-top:1px}",
      ".dbp-dl-top{display:flex;align-items:baseline;gap:10px;min-width:0}",
      ".dbp-dl-name{flex:auto;min-width:0;font-size:13px;line-height:1.4;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dbp-dl-status{flex:none;font-size:11px;line-height:1.4;color:var(--dsw-alias-label-secondary);white-space:nowrap}",
      ".dbp-dl-status[data-state=\"started\"],.dbp-dl-status[data-state=\"progress\"]{color:var(--dsw-alias-brand-primary)}",
      ".dbp-dl-status[data-state=\"failed\"]{color:var(--dsw-alias-state-error-primary)}",
      ".dbp-dl-status[data-state=\"cancelled\"]{opacity:.8}",
      ".dbp-dl-meta{display:flex;align-items:center;gap:8px;color:var(--dsw-alias-label-secondary);font-size:11.5px;font-variant-numeric:tabular-nums}",
      ".dbp-dl-pct{opacity:.85}",
      ".dbp-dl-bar{display:block;width:100%;height:4px;margin-top:3px;border:0;border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary);overflow:hidden;-webkit-appearance:none;appearance:none}",
      ".dbp-dl-bar::-webkit-progress-bar{background:var(--dsw-alias-bg-layer-2);border-radius:999px}",
      ".dbp-dl-bar::-webkit-progress-value{background:var(--dsw-alias-brand-primary);border-radius:999px}",
      ".dbp-dl-empty{display:flex;flex-direction:column;align-items:center;gap:10px;padding:64px 20px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.6}",
      ".dbp-dl-emptyIcon{display:inline-flex;align-items:center;justify-content:center;width:46px;height:46px;border-radius:50%;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary)}",
      ".dbp-dl-emptyTitle{color:var(--dsw-alias-label-primary);font-size:15px;font-weight:600}",
      ".dbp-dl-emptyHint{max-width:360px;color:var(--dsw-alias-label-secondary);font-size:12px}",
      ".dbp-dl-tool[data-downloading=\"true\"]{color:var(--dsw-alias-brand-primary)}",
      ".dbp-dl-tool{width:auto;min-width:32px;gap:7px;justify-content:flex-start;padding-inline:10px}",
      ".dbp-dl-toolIcon{display:inline-flex;align-items:center;justify-content:center;flex:none}",
      ".dbp-downloadDot{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}",
      ".dbp-dl-tool{position:relative}",
      ".dbp-dl-badge{position:absolute;top:3px;right:3px;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-brand-primary);box-shadow:0 0 0 2px var(--dsw-alias-bg-base);animation:dbpDlPulse 1.2s ease-in-out infinite}",
      ".dbp-dl-tool[data-downloading=\"true\"] .dbp-dl-toolIcon{animation:dbpDlBob 1.1s ease-in-out infinite}",
      "@keyframes dbpDlPulse{0%,100%{transform:scale(.8);opacity:.7}50%{transform:scale(1.15);opacity:1}}",
      "@keyframes dbpDlBob{0%,100%{transform:translateY(0)}50%{transform:translateY(1.5px)}}",
      "@keyframes dbpDlSlide{0%{transform:translateX(-110%)}100%{transform:translateX(320%)}}",
      ".dbp-dl-toast{position:fixed;right:18px;bottom:18px;z-index:70;display:flex;flex-direction:column;gap:6px;min-width:230px;max-width:min(360px,72vw);padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 14px 36px color-mix(in srgb,var(--dsw-alias-label-primary) 18%,transparent);font:inherit;text-align:left;cursor:pointer}",
      ".dbp-dl-toast:hover{background:var(--dsw-alias-bg-layer-2)}",
      ".dbp-dl-toastTop{display:flex;align-items:center;gap:8px;color:var(--dsw-alias-label-primary);font-size:12.5px;font-weight:600}",
      ".dbp-dl-toastIcon{display:inline-flex;flex:none;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);color:var(--dsw-alias-brand-primary)}",
      ".dbp-dl-toastName{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dbp-dl-toastMeta{color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.45;font-variant-numeric:tabular-nums}",
      ".dbp-dl-toastBar{display:block;width:100%;height:4px;margin-top:1px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}",
      ".dbp-dl-toastBarFill{display:block;height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary);transition:width .25s ease}",
      ".dbp-dl-toastBar[data-indeterminate=\"true\"] .dbp-dl-toastBarFill{width:35%;animation:dbpDlSlide 1.1s ease-in-out infinite}",
      "@container (max-width:560px){.dbp-dl-head{min-height:46px;padding:10px 14px}.dbp-dl-heading{gap:7px}.dbp-dl-searchRow{padding:8px 14px 10px}.dbp-dl-list{padding:4px 8px 24px}.dbp-dl-row{padding:9px 6px;gap:9px}.dbp-dl-btn{max-width:48vw;overflow:hidden;text-overflow:ellipsis}}",
      "@container (max-width:420px){.dbp-dl-count{display:none}.dbp-dl-headSpacer{min-width:4px}}"
    )
    featureOverlays.push(SystemBrowserPrompts)
    featureOverlays.push(DownloadToast)
    featureToolbarExtras.push(SystemDownloadsTool)
    featureViews.downloads = SystemDownloadsView
