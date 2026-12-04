// Feedback entry: one row at the bottom of the browser menu plus a small dialog
// that turns a report into either a pre-filled GitHub issue or a hosted form.
//
// This file is a plain JS fragment concatenated inside the client factory body,
// so `React`, `h`, `featureText`, `featureCss`, `featureMenuFooters`,
// `featureOverlays` and `PLUGIN_VERSION` are already in scope.
//
// Configuration
//   FB_ISSUE_URL  the public repository's new-issue page; works with no setup.
//   FB_FORM_URL   hosted form (腾讯问卷 / 金数据 / 飞书多维表格). While empty the
//                 dialog only offers GitHub, so the entry never dead-ends.
//                 Example: 'https://wj.qq.com/s2/1234567/abcd/' — fill it in and
//                 the dialog turns the form into the primary button. The page
//                 must allow framing (no X-Frame-Options / CSP frame-ancestors);
//                 when it does not, the overlay still falls back to a browser.
//
// The plugin never posts anything itself: the dialog composes the report and
// copies it to the clipboard. GitHub opens in the system browser; the hosted
// form renders inside an overlay in the panel and only leaves it when it cannot
// be framed (or the user asks for the external fallback).
;(function () {
  const FB_ISSUE_URL = 'https://github.com/No1064/dsh-web-browser/issues/new'
  const FB_FORM_URL = 'https://jsj.top/f/ytDbta'
  const FB_LABEL = 'feedback'
  // GitHub answers 414 above a few thousand characters; stay well below that and
  // fall back to the clipboard when the report is longer.
  const FB_MAX_BODY = 1600
  const FB_URL_LIMIT = 120
  // Wait this long for the embedded form before offering the manual route.
  const FB_FORM_TIMEOUT = 6000

  const FB_KINDS = [
    { id: 'bug', label: ['问题', 'Problem'], prefix: ['[问题] ', '[Bug] '] },
    { id: 'idea', label: ['建议', 'Idea'], prefix: ['[建议] ', '[Idea] '] },
    { id: 'other', label: ['其他', 'Other'], prefix: ['[反馈] ', '[Feedback] '] },
  ]

  // ---------------------------------------------------------------------------
  // Open state, shared by the menu row and the overlay
  // ---------------------------------------------------------------------------
  const fbState = { open: false }
  const fbListeners = new Set()

  function fbUpdate(patch) {
    Object.assign(fbState, patch)
    for (const listener of fbListeners) {
      try {
        listener()
      } catch (error) {
        /* a broken subscriber must not block the dialog */
      }
    }
  }

  function useFeedbackOpen() {
    const [, bump] = React.useReducer((value) => value + 1, 0)
    React.useEffect(() => {
      fbListeners.add(bump)
      return () => fbListeners.delete(bump)
    }, [])
    return fbState.open
  }

  // ---------------------------------------------------------------------------
  // Report text
  // ---------------------------------------------------------------------------
  function fbKindOf(id) {
    return FB_KINDS.find((item) => item.id === id) || FB_KINDS[0]
  }

  function fbKindLabel(id) {
    const kind = fbKindOf(id)
    return featureText(kind.label[0], kind.label[1])
  }

  function fbKindPrefix(id) {
    const kind = fbKindOf(id)
    return featureText(kind.prefix[0], kind.prefix[1])
  }

  function fbVersion() {
    const value = typeof PLUGIN_VERSION === 'string' ? PLUGIN_VERSION : ''
    return value && value.indexOf('__') !== 0 ? value : ''
  }

  function fbPlatform() {
    const ua = String((navigator && navigator.userAgent) || '')
    if (/Windows NT/i.test(ua)) return 'Windows'
    if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS'
    if (/Android/i.test(ua)) return 'Android'
    if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS'
    if (/Linux/i.test(ua)) return 'Linux'
    return 'Unknown'
  }

  function fbEngine(surface) {
    return surface && surface.engineMode === 'system'
      ? featureText('系统浏览器', 'System browser')
      : featureText('内置 Chromium', 'Built-in Chromium')
  }

  // Drop the query and the fragment: feedback is often filed from a page whose
  // URL carries a session token, an OAuth code or a search the user did not mean
  // to share.
  function fbPageUrl(surface) {
    const raw = surface && surface.activeTab && surface.activeTab.url
    if (!/^https?:\/\//i.test(String(raw || ''))) return ''
    try {
      const parsed = new URL(raw)
      const path = parsed.pathname === '/' ? '' : parsed.pathname
      const clean = parsed.origin + path
      return clean.length > FB_URL_LIMIT ? clean.slice(0, FB_URL_LIMIT - 1) + '…' : clean
    } catch (error) {
      return ''
    }
  }

  function fbFacts(surface, includeUrl) {
    const facts = []
    const version = fbVersion()
    if (version) facts.push([featureText('版本', 'Version'), 'v' + version])
    facts.push([featureText('系统', 'System'), fbPlatform()])
    facts.push([featureText('引擎', 'Engine'), fbEngine(surface)])
    const language = String((navigator && navigator.language) || '')
    if (language) facts.push([featureText('语言', 'Language'), language])
    if (includeUrl) {
      const url = fbPageUrl(surface)
      if (url) facts.push([featureText('页面', 'Page'), url])
    }
    return facts
  }

  function fbComposePlain(input) {
    const lines = [input.prefix + (input.title || featureText('（无标题）', '(no title)')), '', input.detail]
    if (input.facts.length) {
      lines.push('', featureText('—— 环境信息 ——', '— Environment —'))
      for (const fact of input.facts) lines.push(fact[0] + '：' + fact[1])
    }
    if (input.contact) lines.push('', featureText('联系方式', 'Contact') + '：' + input.contact)
    return lines.join('\n')
  }

  function fbIssueTitle(input) {
    const base = input.title || input.detail.replace(/\s+/g, ' ').trim().slice(0, 48)
    return (input.prefix + base).slice(0, 120)
  }

  function fbComposeIssueBody(input) {
    const lines = ['### ' + featureText('问题描述', 'Description'), '', input.detail]
    if (input.facts.length) {
      lines.push('', '### ' + featureText('环境信息', 'Environment'), '')
      for (const fact of input.facts) lines.push('- ' + fact[0] + '：' + fact[1])
    }
    if (input.contact) lines.push('', '### ' + featureText('联系方式', 'Contact'), '', input.contact)
    lines.push('', '---', featureText('由 dsh-web-browser 菜单中的「反馈与建议」提交', 'Sent from the Feedback entry in dsh-web-browser'))
    return lines.join('\n')
  }

  // ---------------------------------------------------------------------------
  // Clipboard and system browser
  // ---------------------------------------------------------------------------
  function fbCopy(text) {
    return new Promise((resolve) => {
      const manual = () => {
        let area = null
        try {
          area = document.createElement('textarea')
          area.value = text
          area.setAttribute('readonly', '')
          area.style.position = 'fixed'
          area.style.top = '-1000px'
          area.style.opacity = '0'
          document.body.appendChild(area)
          area.select()
          resolve(!!document.execCommand('copy'))
        } catch (error) {
          resolve(false)
        } finally {
          if (area && area.parentNode) area.parentNode.removeChild(area)
        }
      }
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(() => resolve(true)).catch(manual)
          return
        }
      } catch (error) {
        /* fall through to the textarea route */
      }
      manual()
    })
  }

  function fbOpenExternal(url) {
    const fallback = () => {
      try {
        window.open(url, '_blank', 'noopener,noreferrer')
      } catch (error) {
        /* the shell may refuse; the copy button is still there */
      }
    }
    try {
      window
        .fetch('/api/dsh-web-browser/open-external', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ url }),
        })
        .then((response) => response.json().catch(() => null))
        .then((data) => {
          if (!data || data.ok !== true) fallback()
        })
        .catch(fallback)
    } catch (error) {
      fallback()
    }
  }

  // ---------------------------------------------------------------------------
  // Icons (the shared set in core has no message glyph)
  // ---------------------------------------------------------------------------
  function fbIcon(kind, size) {
    const side = size || 16
    const common = {
      width: side,
      height: side,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.7,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
      style: { display: 'block', pointerEvents: 'none' },
    }
    if (kind === 'message') {
      return h('svg', common, h('path', { d: 'M20.5 4.5h-17a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3.5v3.6l4.4-3.6h9.1a1 1 0 0 0 1-1v-10a1 1 0 0 0-1-1Z' }))
    }
    if (kind === 'close') {
      return h('svg', common, [h('path', { key: 'a', d: 'm6 6 12 12' }), h('path', { key: 'b', d: 'm18 6-12 12' })])
    }
    if (kind === 'check') return h('svg', common, h('path', { d: 'm5 12.5 4.5 4.5L19 7.5' }))
    return null
  }

  // ---------------------------------------------------------------------------
  // Menu row
  // ---------------------------------------------------------------------------
  function FeedbackMenuRow({ surface }) {
    const label = featureText('反馈与建议', 'Feedback')
    return h(
      'button',
      {
        type: 'button',
        className: 'dbp-tool dbp-fb-menuItem',
        title: label,
        'aria-label': label,
        onClick: () => {
          // A hosted form is configured: open it as a normal tab in the panel, so
          // the user fills it in the browser they are already in instead of a
          // custom dialog. The environment block is copied on the way, because the
          // form asks for it on its last question, and a toast says so.
          if (FB_FORM_URL) {
            const facts = fbFacts(surface, false)
            const lines = [featureText('—— 环境信息 ——', '— Environment —')]
            for (const fact of facts) lines.push(fact[0] + '：' + fact[1])
            fbCopy(lines.join('\n')).then((ok) => {
              surface.showToast?.(
                ok
                  ? featureText('已复制环境信息，可粘贴到表单最后一题。', 'Environment info copied — paste it into the last question.')
                  : featureText('已打开反馈表单。', 'The feedback form is open.'),
              )
            })
            surface.addTab(FB_FORM_URL)
            return
          }
          fbUpdate({ open: true })
        },
      },
      [
        h('span', { key: 'icon', className: 'dbp-fb-menuIcon' }, fbIcon('message', 16)),
        h('span', { key: 'label', className: 'dbp-menuLabel' }, label),
      ]
    )
  }

  // ---------------------------------------------------------------------------
  // Embedded form overlay
  // ---------------------------------------------------------------------------
  // FB_FORM_URL is served without X-Frame-Options / CSP frame-ancestors, so it
  // can be shown inline. The frame stays mounted behind the fallback notice: a
  // slow page still replaces the notice once its load event finally arrives.
  function FeedbackFormOverlay({ onClose, copied }) {
    const [frameKey, setFrameKey] = React.useState(0)
    const [frameState, setFrameState] = React.useState('loading')
    const [copiedLink, setCopiedLink] = React.useState(false)
    const panelRef = React.useRef(null)

    React.useEffect(() => {
      const previous = document.activeElement
      const node = panelRef.current
      const frame = node ? node.querySelector('iframe') : null
      try {
        if (frame) frame.focus()
      } catch (error) {
        /* the close button is still one Tab away */
      }
      return () => {
        try {
          if (previous && previous.isConnected && typeof previous.focus === 'function') previous.focus()
        } catch (error) {
          /* the button that opened the overlay is gone */
        }
      }
    }, [])

    // Six seconds without a load event means the third-party page is blocked or
    // very slow; show the manual route instead of a blank frame. The timer is
    // reset for every reload (frameKey) and stops once the frame reports back.
    React.useEffect(() => {
      if (frameState !== 'loading') return undefined
      const timer = setTimeout(() => {
        setFrameState((state) => (state === 'loading' ? 'timeout' : state))
      }, FB_FORM_TIMEOUT)
      return () => clearTimeout(timer)
    }, [frameState, frameKey])

    function markLoaded() {
      setFrameState('loaded')
    }

    function reload() {
      setCopiedLink(false)
      setFrameState('loading')
      setFrameKey((value) => value + 1)
    }

    function copyLink() {
      fbCopy(FB_FORM_URL).then((ok) => setCopiedLink(!!ok))
    }

    function renderFallback() {
      const failedToStart = frameState === 'error'
      return h('div', { key: 'fallback', className: 'dbp-fb-formFallback' }, [
        h(
          'div',
          { key: 'title', className: 'dbp-fb-title' },
          failedToStart
            ? featureText('表单没能加载', 'The form could not load')
            : featureText('表单加载超时', 'The form is taking too long')
        ),
        h(
          'div',
          { key: 'note', className: 'dbp-fb-note' },
          failedToStart
            ? featureText(
                '可能是网络问题，或当前环境拦截了第三方页面。可以把下面的地址复制到浏览器打开，也可以在浏览器里完成填写。',
                'It may be a network problem, or this environment blocks third-party pages. Copy the address below into a browser, or fill the form there.'
              )
            : featureText(
                '等了大约 6 秒还没有加载出来。如果网络较慢可以再等一等，加载出来会自动显示；也可以复制下面的地址到浏览器打开。',
                'Nothing appeared after about six seconds. You can wait a little longer — it shows up by itself once loaded — or copy the address below into a browser.'
              )
        ),
        h('div', { key: 'url', className: 'dbp-fb-formUrl', title: FB_FORM_URL }, FB_FORM_URL),
        h('div', { key: 'actions', className: 'dbp-fb-formActions' }, [
          h(
            'button',
            { key: 'copy', type: 'button', className: 'dbp-fb-btn dbp-fb-ghost', onClick: copyLink },
            copiedLink ? featureText('已复制链接', 'Link copied') : featureText('复制链接', 'Copy link')
          ),
          h(
            'button',
            { key: 'retry', type: 'button', className: 'dbp-fb-btn', onClick: reload },
            featureText('重新加载', 'Reload')
          ),
          h(
            'button',
            {
              key: 'external',
              type: 'button',
              className: 'dbp-fb-btn dbp-fb-primary',
              onClick: () => fbOpenExternal(FB_FORM_URL),
            },
            featureText('在浏览器中打开', 'Open in browser')
          ),
        ]),
      ])
    }

    return h(
      'div',
      {
        className: 'dbp-fb-overlay',
        style: { zIndex: 42 },
        onClick: (event) => {
          if (event.target === event.currentTarget) onClose()
        },
        onKeyDown: (event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          onClose()
        },
      },
      h(
        'div',
        {
          className: 'dbp-fb-dialog',
          ref: panelRef,
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': 'dbp-fb-form-title',
          style: { width: 'min(760px,100%)', height: 'min(680px,100%)' },
          onClick: (event) => event.stopPropagation(),
        },
        [
          h('div', { key: 'head', className: 'dbp-fb-head' }, [
            h('div', { key: 'text', className: 'dbp-fb-headText' }, [
              h(
                'div',
                { key: 'title', id: 'dbp-fb-form-title', className: 'dbp-fb-title' },
                featureText('填写反馈表单', 'Feedback form')
              ),
              h(
                'div',
                { key: 'sub', className: 'dbp-fb-sub' },
                featureText(
                  '表单在面板内打开；填好后直接提交。加载不出来时用底部的「在浏览器中打开」。',
                  'The form opens inside the panel; submit it there when done. If it does not load, use “Open in browser” below.'
                )
              ),
            ]),
            h(
              'button',
              {
                key: 'close',
                type: 'button',
                className: 'dbp-fb-mini',
                title: featureText('关闭', 'Close'),
                'aria-label': featureText('关闭', 'Close'),
                onClick: onClose,
              },
              fbIcon('close', 14)
            ),
          ]),
          h('div', { key: 'frame', className: 'dbp-fb-formFrame' }, [
            h('iframe', {
              key: 'frame-' + frameKey,
              src: FB_FORM_URL,
              title: featureText('反馈与建议表单', 'Feedback form'),
              allow: 'clipboard-write',
              referrerPolicy: 'strict-origin-when-cross-origin',
              onLoad: markLoaded,
              onError: () => setFrameState('error'),
            }),
            frameState === 'loading'
              ? h('div', { key: 'loading', className: 'dbp-fb-formMask' }, featureText('正在加载表单…', 'Loading the form…'))
              : null,
            frameState === 'error' || frameState === 'timeout' ? renderFallback() : null,
          ]),
          h('div', { key: 'foot', className: 'dbp-fb-foot', style: { justifyContent: 'space-between' } }, [
            h(
              'div',
              { key: 'note', className: 'dbp-fb-note' },
              copied
                ? featureText('反馈内容已复制，可以直接粘贴到表单里。', 'Your report is on the clipboard; paste it into the form.')
                : featureText('表单页面由第三方提供', 'The form is hosted by a third party')
            ),
            h('div', { key: 'actions', style: { display: 'flex', gap: '8px' } }, [
              h(
                'button',
                {
                  key: 'external',
                  type: 'button',
                  className: 'dbp-fb-btn dbp-fb-ghost',
                  onClick: () => fbOpenExternal(FB_FORM_URL),
                },
                featureText('在浏览器中打开', 'Open in browser')
              ),
              h(
                'button',
                { key: 'done', type: 'button', className: 'dbp-fb-btn dbp-fb-primary', onClick: onClose },
                featureText('关闭', 'Close')
              ),
            ]),
          ]),
        ]
      )
    )
  }

  // ---------------------------------------------------------------------------
  // Dialog
  // ---------------------------------------------------------------------------
  function FeedbackDialog({ surface }) {
    const open = useFeedbackOpen()
    const [kind, setKind] = React.useState('bug')
    const [title, setTitle] = React.useState('')
    const [detail, setDetail] = React.useState('')
    const [contact, setContact] = React.useState('')
    const [withEnv, setWithEnv] = React.useState(true)
    const [withUrl, setWithUrl] = React.useState(false)
    const [done, setDone] = React.useState('')
    const [copied, setCopied] = React.useState(false)
    const [error, setError] = React.useState('')
    // The hosted form opens as an in-panel overlay above the dialog; the edit
    // state stays mounted, so closing the overlay returns to it intact.
    const [formOpen, setFormOpen] = React.useState(false)
    const dialogRef = React.useRef(null)

    React.useEffect(() => {
      if (!open) return undefined
      const previous = document.activeElement
      const node = dialogRef.current
      const first = node ? node.querySelector('textarea') : null
      if (first) first.focus()
      return () => {
        try {
          if (previous && previous.isConnected && typeof previous.focus === 'function') previous.focus()
        } catch (error) {
          /* the element that opened the dialog is gone */
        }
      }
    }, [open])

    if (!open) return null

    const formReady = !!FB_FORM_URL
    const pageUrl = fbPageUrl(surface)
    const facts = withEnv ? fbFacts(surface, withUrl) : []

    function close(reset) {
      fbUpdate({ open: false })
      setFormOpen(false)
      // A closed dialog always starts on the edit stage, so reopening after a
      // submit never shows a stale "sent" screen.
      setDone('')
      setCopied(false)
      setError('')
      if (!reset) return
      setKind('bug')
      setTitle('')
      setDetail('')
      setContact('')
      setWithEnv(true)
      setWithUrl(false)
    }

    function collect() {
      return {
        prefix: fbKindPrefix(kind),
        title: title.trim(),
        detail: detail.trim(),
        contact: contact.trim(),
        facts: withEnv ? fbFacts(surface, withUrl) : [],
      }
    }

    function requireDetail() {
      if (detail.trim()) return true
      setError(featureText('先写一下遇到的问题或建议。', 'Describe the problem or suggestion first.'))
      return false
    }

    function copyOnly() {
      if (!requireDetail()) return
      setError('')
      fbCopy(fbComposePlain(collect())).then((ok) => {
        setCopied(!!ok)
        if (!ok) setError(featureText('复制失败，请手动选中文本复制。', 'Copy failed; select the text manually.'))
      })
    }

    function submit(mode) {
      if (!requireDetail()) return
      setError('')
      const input = collect()
      fbCopy(fbComposePlain(input)).then((ok) => setCopied(!!ok))
      if (mode === 'form' && formReady) {
        // The hosted form renders inside the panel now; the plain-text report is
        // already on the clipboard, so it can be pasted into the form.
        setFormOpen(true)
        return
      }
      const body = fbComposeIssueBody(input)
      const long = body.length > FB_MAX_BODY
      let url = FB_ISSUE_URL + '?title=' + encodeURIComponent(fbIssueTitle(input))
      if (!long) url += '&body=' + encodeURIComponent(body)
      if (FB_LABEL) url += '&labels=' + encodeURIComponent(FB_LABEL)
      fbOpenExternal(url)
      setDone('github')
    }

    function handleKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        close(false)
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault()
        submit(formReady ? 'form' : 'github')
        return
      }
      if (event.key !== 'Tab') return
      const node = dialogRef.current
      if (!node) return
      const controls = Array.from(
        node.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),a[href]')
      ).filter((control) => control.getClientRects().length > 0)
      if (!controls.length) return
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    function renderKindChips() {
      return h(
        'div',
        { className: 'dbp-fb-chips', role: 'radiogroup', 'aria-label': featureText('类型', 'Type') },
        FB_KINDS.map((item) =>
          h(
            'button',
            {
              key: item.id,
              type: 'button',
              role: 'radio',
              'aria-checked': kind === item.id ? 'true' : 'false',
              className: 'dbp-fb-chip',
              'data-on': kind === item.id ? 'true' : 'false',
              onClick: () => setKind(item.id),
            },
            fbKindLabel(item.id)
          )
        )
      )
    }

    function renderForm() {
      return [
        h('div', { key: 'body', className: 'dbp-fb-body' }, [
          h('div', { key: 'kind', className: 'dbp-fb-field' }, [
            h('div', { key: 'label', className: 'dbp-fb-label' }, featureText('类型', 'Type')),
            renderKindChips(),
          ]),
          h('div', { key: 'title', className: 'dbp-fb-field' }, [
            h('label', { key: 'label', className: 'dbp-fb-label', htmlFor: 'dbp-fb-title-input' }, featureText('标题（可选）', 'Title (optional)')),
            h('input', {
              key: 'input',
              id: 'dbp-fb-title-input',
              className: 'dbp-fb-input',
              type: 'text',
              maxLength: 80,
              value: title,
              onChange: (event) => setTitle(event.target.value),
              placeholder: featureText('一句话概括；留空会用描述开头', 'One line; the description is used when empty'),
            }),
          ]),
          h('div', { key: 'detail', className: 'dbp-fb-field' }, [
            h('label', { key: 'label', className: 'dbp-fb-label', htmlFor: 'dbp-fb-detail' }, featureText('详细描述', 'Details')),
            h('textarea', {
              key: 'area',
              id: 'dbp-fb-detail',
              className: 'dbp-fb-textarea',
              maxLength: 4000,
              value: detail,
              onChange: (event) => setDetail(event.target.value),
              placeholder: featureText(
                '发生了什么？可以写复现步骤和期望结果；如果是建议，说说你的使用场景。',
                'What happened? Steps to reproduce and what you expected; for ideas, the scenario you have in mind.'
              ),
            }),
          ]),
          h('div', { key: 'contact', className: 'dbp-fb-field' }, [
            h('label', { key: 'label', className: 'dbp-fb-label', htmlFor: 'dbp-fb-contact' }, featureText('联系方式（可选）', 'Contact (optional)')),
            h('input', {
              key: 'input',
              id: 'dbp-fb-contact',
              className: 'dbp-fb-input',
              type: 'text',
              maxLength: 120,
              value: contact,
              onChange: (event) => setContact(event.target.value),
              placeholder: featureText('邮箱 / 微信，方便我回复你', 'Email or WeChat, so I can reply'),
            }),
          ]),
          h('div', { key: 'env', className: 'dbp-fb-env' }, [
            h('label', { key: 'toggle', className: 'dbp-fb-check' }, [
              h('input', { key: 'box', type: 'checkbox', checked: withEnv, onChange: (event) => setWithEnv(event.target.checked) }),
              h('span', { key: 'text' }, featureText('附带环境信息', 'Attach environment info')),
            ]),
            h(
              'div',
              { key: 'facts', className: 'dbp-fb-facts' },
              facts.length
                ? facts.map((fact) => fact[0] + '：' + fact[1]).join('\n')
                : featureText('不含环境信息', 'No environment info')
            ),
            pageUrl
              ? h('label', { key: 'url', className: 'dbp-fb-check' }, [
                  h('input', { key: 'box', type: 'checkbox', checked: withUrl, onChange: (event) => setWithUrl(event.target.checked) }),
                  h('span', { key: 'text' }, featureText('附带当前网页地址（已去掉参数）', 'Attach the current page (query removed)')),
                ])
              : null,
            h(
              'div',
              { key: 'note', className: 'dbp-fb-note' },
              featureText(
                '提交前可以自己改；请不要粘贴密码、令牌或带隐私的内容。',
                'You can edit it before sending; please leave out passwords, tokens and anything private.'
              )
            ),
          ]),
          error ? h('div', { key: 'error', className: 'dbp-fb-err', role: 'alert' }, error) : null,
        ]),
        h('div', { key: 'foot', className: 'dbp-fb-foot' }, [
          h(
            'button',
            { key: 'copy', type: 'button', className: 'dbp-fb-btn dbp-fb-ghost', onClick: copyOnly },
            copied ? featureText('已复制', 'Copied') : featureText('复制内容', 'Copy')
          ),
          h(
            'button',
            { key: 'cancel', type: 'button', className: 'dbp-fb-btn dbp-fb-ghost', onClick: () => close(false) },
            featureText('取消', 'Cancel')
          ),
          formReady
            ? h(
                'button',
                { key: 'github', type: 'button', className: 'dbp-fb-btn', onClick: () => submit('github') },
                featureText('GitHub（需登录）', 'GitHub (sign-in)')
              )
            : null,
          h(
            'button',
            { key: 'go', type: 'button', className: 'dbp-fb-btn dbp-fb-primary', onClick: () => submit(formReady ? 'form' : 'github') },
            formReady ? featureText('用表单提交', 'Open the form') : featureText('在 GitHub 提交', 'Open on GitHub')
          ),
        ]),
      ]
    }

    function renderDone() {
      return [
        h('div', { key: 'body', className: 'dbp-fb-body' }, [
          h('div', { key: 'done', className: 'dbp-fb-done' }, [
            h('span', { key: 'icon', className: 'dbp-fb-doneIcon' }, fbIcon('check', 20)),
            h(
              'div',
              { key: 'title', className: 'dbp-fb-doneTitle' },
              featureText('已打开 GitHub 提交页', 'GitHub opened')
            ),
            h(
              'div',
              { key: 'text', className: 'dbp-fb-doneText' },
              copied
                ? featureText('完整内容已复制到剪贴板，在页面里粘贴即可。', 'The full report is on the clipboard; paste it into the page.')
                : featureText('没能自动复制，点下面的「复制内容」再粘贴。', 'Automatic copy failed; use “Copy” below and paste it in.')
            ),
            h(
              'div',
              { key: 'note', className: 'dbp-fb-note' },
              featureText(
                '如果浏览器没有弹出来，点「重新打开」；还是不行就复制内容后手动访问。',
                'If no browser opened, retry; otherwise copy the text and open the link manually.'
              )
            ),
            h(
              'button',
              { key: 'back', type: 'button', className: 'dbp-fb-link', onClick: () => setDone('') },
              featureText('返回修改', 'Back to edit')
            ),
            error ? h('div', { key: 'error', className: 'dbp-fb-err', role: 'alert' }, error) : null,
          ]),
        ]),
        h('div', { key: 'foot', className: 'dbp-fb-foot' }, [
          h(
            'button',
            { key: 'copy', type: 'button', className: 'dbp-fb-btn dbp-fb-ghost', onClick: copyOnly },
            copied ? featureText('已复制', 'Copied') : featureText('复制内容', 'Copy')
          ),
          h(
            'button',
            {
              key: 'again',
              type: 'button',
              className: 'dbp-fb-btn',
              onClick: () => {
                fbCopy(fbComposePlain(collect())).then((ok) => setCopied(!!ok))
                fbOpenExternal(FB_ISSUE_URL)
              },
            },
            featureText('重新打开', 'Open again')
          ),
          h(
            'button',
            { key: 'close', type: 'button', className: 'dbp-fb-btn dbp-fb-primary', onClick: () => close(true) },
            featureText('完成', 'Done')
          ),
        ]),
      ]
    }

    const dialog = h(
      'div',
      {
        className: 'dbp-fb-overlay',
        onClick: (event) => {
          if (event.target === event.currentTarget) close(false)
        },
      },
      h(
        'div',
        {
          className: 'dbp-fb-dialog',
          ref: dialogRef,
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': 'dbp-fb-dialog-title',
          onKeyDown: handleKey,
          onClick: (event) => event.stopPropagation(),
        },
        [
          h('div', { key: 'head', className: 'dbp-fb-head' }, [
            h('div', { key: 'text', className: 'dbp-fb-headText' }, [
              h(
                'div',
                { key: 'title', id: 'dbp-fb-dialog-title', className: 'dbp-fb-title' },
                featureText('反馈与建议', 'Feedback')
              ),
              h(
                'div',
                { key: 'sub', className: 'dbp-fb-sub' },
                done
                  ? featureText('提交页已打开，粘贴后发送即可。', 'The submission page is open; paste and send.')
                  : formReady
                    ? featureText(
                        '遇到问题或想提建议，写在这里；提交时会在面板内打开表单。',
                        'Report a problem or an idea; submitting opens the form inside the panel.'
                      )
                    : featureText(
                        '提交会打开 GitHub 提交页，需要 GitHub 账号；没有账号请先「复制内容」。',
                        'Submitting opens GitHub and needs an account; use Copy if you have none.'
                      )
              ),
            ]),
            h(
              'button',
              {
                key: 'close',
                type: 'button',
                className: 'dbp-fb-mini',
                title: featureText('关闭', 'Close'),
                'aria-label': featureText('关闭', 'Close'),
                onClick: () => close(false),
              },
              fbIcon('close', 14)
            ),
          ]),
          done ? renderDone() : renderForm(),
        ]
      )
    )

    return h(
      React.Fragment,
      null,
      dialog,
      formOpen
        ? h(FeedbackFormOverlay, { key: 'form', copied, onClose: () => setFormOpen(false) })
        : null
    )
  }

  // ---------------------------------------------------------------------------
  // Styles
  // ---------------------------------------------------------------------------
  const FB_CSS = [
    '.dbp-fb-menuItem{display:flex;align-items:center;justify-content:flex-start;gap:10px;width:100%;min-width:180px;height:auto;padding:8px 10px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font-size:13px;font-family:inherit;text-align:left;cursor:pointer}',
    '.dbp-fb-menuItem:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent)}',
    '.dbp-fb-menuIcon{display:inline-flex;flex:none;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary)}',
    '.dbp-fb-menuItem:hover .dbp-fb-menuIcon{color:var(--dsw-alias-label-primary)}',
    '.dbp-fb-overlay{position:absolute;inset:0;z-index:32;display:flex;align-items:center;justify-content:center;padding:20px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 62%,transparent)}',
    '.dbp-fb-dialog{display:flex;flex-direction:column;width:min(560px,100%);max-height:100%;border:.5px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 18px 48px color-mix(in srgb,var(--dsw-alias-label-primary) 22%,transparent);overflow:hidden}',
    '.dbp-fb-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex:none;padding:14px 18px 12px;border-bottom:.5px solid var(--dsw-alias-border-l1)}',
    '.dbp-fb-headText{display:flex;flex-direction:column;gap:3px;min-width:0}',
    '.dbp-fb-title{color:var(--dsw-alias-label-primary);font-size:14px;font-weight:600}',
    '.dbp-fb-sub{color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.5}',
    '.dbp-fb-mini{display:inline-flex;align-items:center;justify-content:center;flex:none;width:26px;height:26px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}',
    '.dbp-fb-mini:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent)}',
    '.dbp-fb-body{display:flex;flex-direction:column;gap:12px;padding:14px 18px;overflow:auto}',
    '.dbp-fb-field{display:flex;flex-direction:column;gap:6px}',
    '.dbp-fb-label{color:var(--dsw-alias-label-secondary);font-size:11.5px;font-weight:600;letter-spacing:.02em}',
    '.dbp-fb-chips{display:flex;flex-wrap:wrap;gap:6px}',
    '.dbp-fb-chip{height:28px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l1);border-radius:999px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}',
    '.dbp-fb-chip:hover{color:var(--dsw-alias-label-primary)}',
    '.dbp-fb-chip[data-on="true"]{border-color:transparent;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,transparent);color:var(--dsw-alias-brand-primary);font-weight:600}',
    '.dbp-fb-input,.dbp-fb-textarea{width:100%;box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;outline:0}',
    '.dbp-fb-input{height:32px;padding:0 10px}',
    '.dbp-fb-textarea{min-height:104px;max-height:240px;padding:8px 10px;line-height:1.6;resize:vertical}',
    '.dbp-fb-input:focus,.dbp-fb-textarea:focus{border-color:var(--dsw-alias-brand-primary)}',
    '.dbp-fb-input::placeholder,.dbp-fb-textarea::placeholder{color:var(--dsw-alias-label-secondary)}',
    '.dbp-fb-env{display:flex;flex-direction:column;gap:7px;padding:9px 11px;border:.5px solid var(--dsw-alias-border-l1);border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 90%,transparent)}',
    '.dbp-fb-check{display:flex;align-items:center;gap:7px;color:var(--dsw-alias-label-primary);font-size:12px;cursor:pointer}',
    '.dbp-fb-check input{margin:0;accent-color:var(--dsw-alias-brand-primary)}',
    '.dbp-fb-facts{color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.65;white-space:pre-wrap;word-break:break-all}',
    '.dbp-fb-note{color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1.5}',
    '.dbp-fb-err{color:var(--dsw-alias-state-error-primary);font-size:11.5px}',
    '.dbp-fb-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex:none;padding:11px 18px;border-top:.5px solid var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 45%,transparent)}',
    '.dbp-fb-btn{height:30px;padding:0 14px;border:.5px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;cursor:pointer}',
    '.dbp-fb-btn:hover{background:var(--dsw-alias-bg-layer-2)}',
    '.dbp-fb-primary{border-color:transparent;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);font-weight:600}',
    '.dbp-fb-primary:hover{background:var(--dsw-alias-brand-primary)}',
    '.dbp-fb-ghost{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary)}',
    '.dbp-fb-ghost:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);color:var(--dsw-alias-label-primary)}',
    '.dbp-fb-done{display:flex;flex-direction:column;align-items:center;gap:9px;padding:18px 0 4px;text-align:center}',
    '.dbp-fb-doneIcon{display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:50%;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,transparent);color:var(--dsw-alias-brand-primary)}',
    '.dbp-fb-doneTitle{color:var(--dsw-alias-label-primary);font-size:13.5px;font-weight:600}',
    '.dbp-fb-doneText{max-width:380px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.6}',
    '.dbp-fb-link{padding:0;border:0;background:transparent;color:var(--dsw-alias-brand-primary);font:inherit;font-size:12px;cursor:pointer;text-decoration:underline;text-underline-offset:2px}',
    '.dbp-fb-formFrame{position:relative;display:flex;align-items:stretch;flex:1 1 auto;min-height:0;overflow:hidden;background:var(--dsw-alias-bg-base)}',
    '.dbp-fb-formFrame iframe{display:block;width:100%;height:100%;border:0;background:#fff}',
    '.dbp-fb-formMask{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:18px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 78%,transparent);color:var(--dsw-alias-label-secondary);font-size:12px;pointer-events:none}',
    '.dbp-fb-formFallback{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center;background:var(--dsw-alias-bg-layer-1)}',
    '.dbp-fb-formFallback .dbp-fb-note{max-width:460px;line-height:1.7}',
    '.dbp-fb-formUrl{max-width:100%;box-sizing:border-box;padding:7px 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:11.5px;white-space:nowrap;overflow-x:auto;user-select:text;-webkit-user-select:text;cursor:text}',
    '.dbp-fb-formActions{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px}',
    '@container (max-width:520px){.dbp-fb-overlay{padding:12px}.dbp-fb-body{padding:12px 14px}.dbp-fb-head{padding:12px 14px 10px}.dbp-fb-foot{flex-wrap:wrap;padding:10px 14px}.dbp-fb-dialog{width:100%}}',
  ].join('\n')

  featureCss.push(FB_CSS)
  featureMenuFooters.push(FeedbackMenuRow)
  featureOverlays.push(FeedbackDialog)
})()
