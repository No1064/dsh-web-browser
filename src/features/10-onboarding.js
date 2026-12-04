    // ---------------------------------------------------------------------------
    // Feature: one-time dual-engine onboarding card on the start page.
    // Explains the built-in WebView and the recommended native Chrome engine.
    // The actual engine switch ships with the dual-engine Host/Client adapter;
    // this card is informational and can be dismissed per onboarding version.
    // ---------------------------------------------------------------------------

    const OB_KEY = 'dsh-web-browser:onboarding:v1'

    const OB_CSS = [
      '.dbp-ob{width:100%;max-width:760px;margin-top:4px;padding:18px 20px 16px;border:.5px solid var(--dsw-alias-border-l1);border-radius:18px;background:linear-gradient(145deg,color-mix(in srgb,var(--dsw-alias-bg-layer-1) 92%,transparent),color-mix(in srgb,var(--dsw-alias-bg-layer-2) 78%,transparent));box-shadow:0 8px 26px color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);text-align:left}',
      '.dbp-obHead{display:flex;align-items:flex-start;gap:12px;margin-bottom:14px}',
      '.dbp-obTitle{flex:1;min-width:0;color:var(--dsw-alias-label-primary);font-size:15px;font-weight:650;letter-spacing:.01em}',
      '.dbp-obSub{margin-top:4px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.55}',
      '.dbp-obClose{flex:none;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}',
      '.dbp-obClose:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);color:var(--dsw-alias-label-primary)}',
      '.dbp-obPoints{display:flex;flex-direction:column;gap:9px;margin:2px 0 16px}',
      '.dbp-obPoint{display:flex;align-items:flex-start;gap:9px;color:var(--dsw-alias-label-secondary);font-size:12.5px;line-height:1.6}',
      '.dbp-obPoint strong{color:var(--dsw-alias-label-primary);font-weight:600}',
      '.dbp-obBullet{flex:none;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;margin-top:1px;border-radius:6px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,transparent);color:var(--dsw-alias-brand-primary);font-size:11px;font-weight:700}',
      '.dbp-obWelcomeActions{display:flex;justify-content:flex-end}',
      '.dbp-obGrid{display:grid;grid-template-columns:1fr 1fr;gap:12px}',
      '@media (max-width:640px){.dbp-obGrid{grid-template-columns:1fr}}',
      '.dbp-obCard{position:relative;display:flex;flex-direction:column;gap:10px;padding:12px;border:.5px solid var(--dsw-alias-border-l1);border-radius:14px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 78%,transparent)}',
      '.dbp-obCard.is-recommended{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 52%,transparent);box-shadow:0 0 0 1px color-mix(in srgb,var(--dsw-alias-brand-primary) 16%,transparent),0 6px 20px color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,transparent)}',
      '.dbp-obBadge{position:absolute;top:10px;right:10px;padding:2px 7px;border-radius:999px;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);font-size:10px;font-weight:650;letter-spacing:.04em}',
      '.dbp-obCardTitle{display:flex;align-items:center;gap:7px;color:var(--dsw-alias-label-primary);font-size:13px;font-weight:650}',
      '.dbp-obCardSub{min-height:34px;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.55}',
      '.dbp-obIll{display:block;width:100%;height:92px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 86%,transparent);overflow:hidden}',
      '.dbp-obTags{display:flex;flex-wrap:wrap;gap:5px}',
      '.dbp-obTag{padding:2px 7px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);color:var(--dsw-alias-label-secondary);font-size:10.5px}',
      '.dbp-obFoot{display:flex;align-items:center;gap:10px;margin-top:13px;flex-wrap:wrap}',
      '.dbp-obNote{flex:1;min-width:140px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1.5}',
      '.dbp-obBtn{height:28px;padding:0 12px;border:0;border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,transparent);color:var(--dsw-alias-brand-primary);font-size:12px;font-weight:600;font-family:inherit;cursor:pointer}',
      '.dbp-obBtn:hover{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 22%,transparent)}',
      '.dbp-obBtnGhost{background:transparent;color:var(--dsw-alias-label-secondary);font-weight:500}',
      '.dbp-obBtnGhost:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);color:var(--dsw-alias-label-primary)}',
      // engine chooser modal
      '.dbp-ob-backdrop{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:24px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 34%,transparent);backdrop-filter:blur(4px)}',
      '.dbp-ob-modal{width:min(460px,100%);max-height:min(680px,90vh);overflow:auto;padding:20px;border:.5px solid var(--dsw-alias-border-l1);border-radius:18px;background:var(--dsw-alias-bg-base);box-shadow:0 20px 60px color-mix(in srgb,var(--dsw-alias-label-primary) 24%,transparent);text-align:left}',
      '.dbp-ob-modalTitle{color:var(--dsw-alias-label-primary);font-size:15px;font-weight:650}',
      '.dbp-ob-modalSub{margin-top:5px;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.6}',
      '.dbp-ob-list{display:flex;flex-direction:column;gap:8px;margin-top:14px}',
      '.dbp-ob-option{display:flex;align-items:center;gap:10px;width:100%;padding:11px 12px;border:.5px solid var(--dsw-alias-border-l1);border-radius:12px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 76%,transparent);color:var(--dsw-alias-label-primary);font-family:inherit;text-align:left;cursor:pointer}',
      '.dbp-ob-option:hover{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 44%,var(--dsw-alias-border-l1))}',
      '.dbp-ob-option[data-selected="true"]{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 1px color-mix(in srgb,var(--dsw-alias-brand-primary) 22%,transparent)}',
      '.dbp-ob-radio{width:15px;height:15px;flex:none;border:.5px solid var(--dsw-alias-border-l2);border-radius:50%;background:var(--dsw-alias-bg-base)}',
      '.dbp-ob-option[data-selected="true"] .dbp-ob-radio{border:4px solid var(--dsw-alias-brand-primary)}',
      '.dbp-ob-optionText{flex:1;min-width:0}',
      '.dbp-ob-optionName{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600}',
      '.dbp-ob-optionMeta{margin-top:3px;color:var(--dsw-alias-label-secondary);font-size:10.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dbp-ob-defaultBadge{padding:1px 6px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,transparent);color:var(--dsw-alias-brand-primary);font-size:9.5px;font-weight:600;white-space:nowrap}',
      '.dbp-ob-warn{margin-top:12px;padding:9px 11px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 10%,transparent);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1.55}',
      '.dbp-ob-modalActions{display:flex;align-items:center;gap:8px;margin-top:16px;flex-wrap:wrap}',
      '.dbp-ob-modalActions .dbp-obBtn{margin-left:auto}',
      '.dbp-ob-spacer{flex:1}',
      '.dbp-ob-closeRow{display:flex;align-items:flex-start;gap:10px}',
      '.dbp-ob-closeRow .dbp-ob-modalTitle{flex:1}',
    ]
    featureCss.push(OB_CSS.join('\n'))

    function obChromeIllustration() {
      return h('svg', { className: 'dbp-obIll', viewBox: '0 0 300 92', 'aria-hidden': true },
        h('rect', { x: 8, y: 8, width: 284, height: 76, rx: 10, fill: 'var(--dsw-alias-bg-base)', stroke: 'var(--dsw-alias-border-l2)', strokeWidth: 1 }),
        h('rect', { x: 8, y: 8, width: 284, height: 18, rx: 10, fill: 'color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent)' }),
        h('circle', { cx: 19, cy: 17, r: 3, fill: '#fca5a5' }),
        h('circle', { cx: 28, cy: 17, r: 3, fill: '#fcd34d' }),
        h('circle', { cx: 37, cy: 17, r: 3, fill: '#86efac' }),
        h('rect', { x: 48, y: 13, width: 170, height: 8, rx: 4, fill: 'color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent)' }),
        h('rect', { x: 228, y: 13, width: 14, height: 8, rx: 4, fill: 'color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, transparent)' }),
        h('circle', { cx: 262, cy: 17, r: 4, fill: 'var(--dsw-alias-brand-primary)' }),
        h('rect', { x: 24, y: 38, width: 128, height: 8, rx: 4, fill: 'color-mix(in srgb, var(--dsw-alias-label-primary) 14%, transparent)' }),
        h('rect', { x: 24, y: 52, width: 198, height: 6, rx: 3, fill: 'color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent)' }),
        h('rect', { x: 24, y: 63, width: 166, height: 6, rx: 3, fill: 'color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent)' }),
        // Chrome mark
        h('circle', { cx: 244, cy: 52, r: 17, fill: '#fff', stroke: 'color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent)', strokeWidth: 1 }),
        h('path', { d: 'M244 35a17 17 0 0 1 14.7 8.5h-14.7a8.5 8.5 0 0 0-7.4 4.2L229 40.3A17 17 0 0 1 244 35Z', fill: '#ea4335' }),
        h('path', { d: 'M258.7 43.5 251.3 56a8.5 8.5 0 0 0-7.3-4.2h8.5Z', fill: '#fbbc05' }),
        h('path', { d: 'M236.6 47.7 229.2 60.4A17 17 0 0 1 229 40.3Z', fill: '#34a853' }),
        h('circle', { cx: 244, cy: 52, r: 8.5, fill: '#fff' }),
        h('circle', { cx: 244, cy: 52, r: 6.2, fill: '#4285f4' })
      )
    }

    function obWebviewIllustration() {
      return h('svg', { className: 'dbp-obIll', viewBox: '0 0 300 92', 'aria-hidden': true },
        h('rect', { x: 8, y: 8, width: 284, height: 76, rx: 10, fill: 'var(--dsw-alias-bg-base)', stroke: 'var(--dsw-alias-border-l2)', strokeWidth: 1 }),
        h('rect', { x: 8, y: 8, width: 74, height: 76, rx: 10, fill: 'color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent)' }),
        h('rect', { x: 18, y: 20, width: 44, height: 5, rx: 3, fill: 'color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent)' }),
        h('rect', { x: 18, y: 32, width: 52, height: 7, rx: 3, fill: 'color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent)' }),
        h('rect', { x: 18, y: 46, width: 40, height: 5, rx: 3, fill: 'color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)' }),
        h('rect', { x: 18, y: 57, width: 48, height: 5, rx: 3, fill: 'color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)' }),
        h('rect', { x: 94, y: 18, width: 120, height: 9, rx: 4, fill: 'color-mix(in srgb, var(--dsw-alias-label-primary) 12%, transparent)' }),
        h('rect', { x: 94, y: 36, width: 178, height: 7, rx: 3, fill: 'color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent)' }),
        h('rect', { x: 94, y: 49, width: 154, height: 7, rx: 3, fill: 'color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent)' }),
        h('rect', { x: 94, y: 62, width: 168, height: 7, rx: 3, fill: 'color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent)' }),
        // lightweight bolt
        h('path', { d: 'M252 34 236 57h10l-3 15 18-24h-10l4-14Z', fill: 'color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, transparent)' })
      )
    }

    function obChromeMark() {
      return h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', 'aria-hidden': true, style: { flex: 'none' } }, [
        h('circle', { key: 'w', cx: 12, cy: 12, r: 10, fill: '#fff', stroke: 'color-mix(in srgb, var(--dsw-alias-label-primary) 12%, transparent)', strokeWidth: 1 }),
        h('path', { key: 'r', d: 'M12 2a10 10 0 0 1 8.66 5H12a5 5 0 0 0-4.33 2.5L4.34 4.5A9.97 9.97 0 0 1 12 2Z', fill: '#ea4335' }),
        h('path', { key: 'y', d: 'M20.66 7 16.5 14.2A5 5 0 0 0 12 11.5h8.64c.02.16.03.33.03.5a9.96 9.96 0 0 1-1.34 5L16.5 14.2Z', fill: '#fbbc05' }),
        h('path', { key: 'g', d: 'M7.67 9.5 3.36 17A10 10 0 0 1 3.34 7L7.67 9.5Z', fill: '#34a853' }),
        h('circle', { key: 'c', cx: 12, cy: 12, r: 5, fill: '#fff' }),
        h('circle', { key: 'b', cx: 12, cy: 12, r: 3.6, fill: '#4285f4' }),
      ])
    }

    function obEdgeMark() {
      return h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', 'aria-hidden': true, style: { flex: 'none' } }, [
        h('path', { key: 'a', d: 'M4 14.6c.6 3.2 3.4 5.6 6.9 5.6 2.8 0 5.2-1.5 6.4-3.8-1.2 1.4-3 2.2-5 2.2-3.1 0-5.7-2.3-6.2-5.3-.5-2.8 1.3-5.5 4.1-6.1 2.2-.5 4.4.5 5.6 2.3-.8-2.5-3.2-4.2-5.9-4.2C6.4 5.3 3.2 8.4 3.2 12c0 .9.3 1.8.8 2.6Z', fill: '#0a84ff' }),
        h('path', { key: 'b', d: 'M12.5 9.2c1.9 0 3.6 1.1 4.4 2.8-.4-2.5-2.5-4.4-5.1-4.4-1.4 0-2.6.5-3.5 1.4 1.2-.8 2.6-1.2 4.1-1.2 3.2 0 6 2.2 6.8 5.2.1.5.2 1.1.2 1.6 0 2.9-2.3 5.3-5.2 5.3-.9 0-1.8-.2-2.6-.7 1.2 1.2 2.8 1.8 4.5 1.8 3.6 0 6.5-2.9 6.5-6.5 0-3.5-3.1-6.3-6.6-6.3Z', fill: '#34c759' }),
      ])
    }

    function obWebviewMark() {
      return h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', 'aria-hidden': true, style: { flex: 'none' } }, [
        h('rect', { key: 'w', x: 2.5, y: 4, width: 19, height: 16, rx: 3, fill: 'none', stroke: 'currentColor', strokeWidth: 1.5 }),
        h('path', { key: 'l', d: 'M3 8h18', stroke: 'currentColor', strokeWidth: 1.5 }),
        h('path', { key: 'b', d: 'm13 11-3 3.5h2l-1 3 4-4.5h-2l1-2Z', fill: 'currentColor' }),
      ])
    }

    const OB_ENGINE_KEY = 'dsh-web-browser:engine:v1'

    function obSaveEngine(mode, browser, browserPath) {
      try {
        window.localStorage.setItem(OB_ENGINE_KEY, JSON.stringify({ mode: mode === 'system' ? 'system' : 'webview', browser: browser || 'auto', browserPath: browserPath || '' }))
      } catch (error) { /* storage may be unavailable */ }
    }

    function obEngineLabel(catalog) {
      const def = catalog && catalog.defaultBrowser ? catalog.defaultBrowser : null
      if (!def || !def.name) return ''
      return featureText('系统默认：', 'System default: ') + def.name + (def.supported ? '' : featureText('（不支持 Chromium 引擎）', ' (not a Chromium engine)'))
    }

    function OBOnboardingCard({ surface }) {
      const [hidden, setHidden] = React.useState(() => {
        try { return window.localStorage.getItem(OB_KEY) === 'done' } catch (error) { return false }
      })
      const [chooser, setChooser] = React.useState(false)
      const [catalog, setCatalog] = React.useState(null)
      const [selected, setSelected] = React.useState('')
      const [loading, setLoading] = React.useState(false)
      const [error, setError] = React.useState('')
      // Prefetch the catalog so the card can say what was actually detected
      // (for example a system Edge on a machine without a dedicated Chromium).
      React.useEffect(() => {
        let alive = true
        readCatalog()
          .then((data) => {
            if (!alive) return
            setCatalog(Object.assign({}, data, { browsers: Array.isArray(data.browsers) ? data.browsers.filter((item) => item.supported !== false) : [] }))
          })
          .catch(() => { /* the chooser surfaces the error when the user asks */ })
        return () => { alive = false }
      }, [])
      if (hidden || !surface.systemAvailable) return null
      // Engine already running (the default now): welcome instead of a chooser.
      if (surface.engineMode === 'system') return renderWelcome()

      function finish(mode, browser, browserPath) {
        obSaveEngine(mode, browser, browserPath)
        try {
          if (surface && typeof surface.setEngineMode === 'function') {
            surface.setEngineMode(mode, { browser: browser || 'auto', browserPath: browserPath || '' })
          }
        } catch (err) { /* adapter may not be mounted yet */ }
        try { window.localStorage.setItem(OB_KEY, 'done') } catch (err) { /* ignore */ }
        setHidden(true)
        setChooser(false)
      }

      async function readCatalog() {
        const response = await fetch('/api/dsh-web-browser/browsers', { headers: { accept: 'application/json' } })
        const data = await response.json().catch(() => null)
        if (!response.ok || !data || !data.ok) throw new Error((data && data.error) || '暂时读不到浏览器列表，请稍后重试')
        return data
      }

      // A plugin-owned Chromium is preferred, but a machine that only has a
      // system browser (Edge/Chrome) must still be usable: list every supported
      // browser and let the user pick, instead of reporting a dead end.
      function pickBrowser(item) {
        if (!item) return null
        return item.dedicated ? { browser: 'dedicated', path: '' } : { browser: item.id, path: item.path || '' }
      }

      async function openChooser() {
        setLoading(true)
        setError('')
        try {
          const data = await readCatalog()
          const list = Array.isArray(data.browsers) ? data.browsers.filter((item) => item.supported !== false) : []
          setCatalog({ ...data, browsers: list })
          if (list.length === 1) {
            const only = pickBrowser(list[0])
            finish('system', only.browser, only.path)
            return
          }
          if (list.length === 0) {
            setError(featureText('没有检测到可用的 Chrome / Edge / Chromium，可以继续使用内置浏览器。', 'No usable Chrome / Edge / Chromium was found. You can keep using the built-in browser.'))
            setChooser(true)
            return
          }
          setSelected(data.recommended || (data.defaultSupported && data.defaultBrowser ? data.defaultBrowser.id : '') || '')
          setChooser(true)
        } catch (err) {
          setError(String(err && err.message ? err.message : err))
          setChooser(true)
          setCatalog({ browsers: [], recommended: '', defaultSupported: false, defaultBrowser: null })
        } finally {
          setLoading(false)
        }
      }

      function useSelected() {
        const item = catalog && Array.isArray(catalog.browsers) ? catalog.browsers.find((browser) => browser.id === selected) : null
        const pick = pickBrowser(item)
        if (!pick) return
        finish('system', pick.browser, pick.path)
      }

      function useLater() {
        setChooser(false)
      }

      function dismissGuide() {
        finish('webview', surface.engineSettings.browser, surface.engineSettings.browserPath)
      }

      /** Close the guide without touching the engine choice. */
      function markDone() {
        try {
          window.localStorage.setItem(OB_KEY, 'done')
        } catch (error) {
          /* storage may be unavailable */
        }
        setHidden(true)
      }

      /**
       * First run with an engine already running: the choice card below would ask
       * the user to pick an engine they already have, so show a short welcome that
       * explains what the panel does and how to leave it.
       */
      function renderWelcome() {
        const point = (key, title, body) =>
          h('div', { key, className: 'dbp-obPoint' }, [
            h('span', { key: 'bullet', className: 'dbp-obBullet', 'aria-hidden': true }, '·'),
            h('span', { key: 'text' }, [h('strong', { key: 'strong' }, title), ' ' + body]),
          ])
        return h('section', { className: 'dbp-ob', role: 'region', 'aria-label': featureText('浏览器面板引导', 'Browser panel guide') }, [
          h('div', { key: 'head', className: 'dbp-obHead' }, [
            h('div', { key: 'text', className: 'dbp-obTitle' }, [
              featureText('欢迎使用浏览器面板', 'Welcome to the browser panel'),
              h('div', { key: 'sub', className: 'dbp-obSub' }, featureText(
                '网页在这里用真实浏览器打开：标签、常用网址、历史和下载都在面板内完成，不影响你的日常浏览器。',
                'Pages open in a real browser right here: tabs, quick links, history and downloads all live in this panel, without touching your everyday browser.'
              )),
            ]),
            h('button', {
              key: 'close', type: 'button', className: 'dbp-obClose',
              title: featureText('关闭引导', 'Dismiss guide'),
              'aria-label': featureText('关闭引导', 'Dismiss guide'),
              onClick: markDone,
            }, icon('close')),
          ]),
          h('div', { key: 'points', className: 'dbp-obPoints' }, [
            point('addr', featureText('地址栏', 'Address bar'), featureText('输入网址或搜索词，回车即开；⌘L 直接聚焦地址栏。', 'Type a URL or a search, press Enter; ⌘L focuses the address bar.')),
            point('quick', featureText('常用网址', 'Quick links'), featureText('主页上的快捷方式；右键网页可添加，钉住后会出现在地址栏下方。', 'The shortcuts on the start page; add one from a page context menu and pin it to the address bar.')),
            point('tabs', featureText('标签与历史', 'Tabs and history'), featureText('标签可拖拽排序；历史、下载从菜单打开，各自是独立标签页。', 'Tabs can be reordered; history and downloads open as their own tabs from the menu.')),
            point('native', featureText('真实浏览器能力', 'Real browser' ), featureText('复制粘贴、上传下载、网页右键菜单都由真实浏览器处理。', 'Clipboard, uploads, downloads and page context menus are handled by the real browser.')),
          ]),
          h('div', { key: 'actions', className: 'dbp-obWelcomeActions' }, [
            h('button', { key: 'go', type: 'button', className: 'dbp-obBtn', onClick: markDone }, featureText('开始使用', 'Get started')),
          ]),
        ])
      }

      const browsers = catalog && Array.isArray(catalog.browsers) ? catalog.browsers : []
      const dedicatedBrowser = browsers.find((browser) => browser.dedicated) || null
      const systemBrowser = browsers.find((browser) => !browser.dedicated) || null
      const engineCardName = dedicatedBrowser
        ? featureText('独立 Chromium', 'Dedicated Chromium')
        : systemBrowser ? featureText('系统 Chromium', 'System Chromium') : featureText('独立 Chromium', 'Dedicated Chromium')
      const engineCardDesc = dedicatedBrowser
        ? featureText('插件使用专属 Chromium 进程和配置目录，不占用系统默认浏览器，也不会影响你点链接打开的 Chrome。',
          'Runs a plugin-owned Chromium process and profile. It does not take over the system default browser or any Chrome you open from a link.')
        : systemBrowser ? featureText('使用本机已安装的 ' + systemBrowser.name + '，仍然运行在插件的独立 profile 里，不占用你的日常浏览器。',
          'Uses the ' + systemBrowser.name + ' installed on this machine, running in the plugin\'s own profile, not your everyday browser.')
          : featureText('本机还没有可用的 Chromium 浏览器；可以继续使用内置 WebView。',
            'No Chromium browser was found yet; keep using the built-in WebView instead.')
      const engineCardButton = loading
        ? featureText('读取本机浏览器…', 'Reading installed browsers…')
        : dedicatedBrowser ? featureText('启用独立 Chromium', 'Use dedicated Chromium')
          : systemBrowser ? featureText('使用 ' + systemBrowser.name, 'Use ' + systemBrowser.name)
            : featureText('检测本机浏览器', 'Detect local browsers')
      const defaultInfo = obEngineLabel(catalog)
      const hasDefaultUnsupported = !!(catalog && catalog.defaultBrowser && catalog.defaultBrowser.name && !catalog.defaultSupported)

      const card = h('section', { className: 'dbp-ob', role: 'region', 'aria-label': featureText('浏览器引擎引导', 'Browser engine guide') }, [
        h('div', { key: 'head', className: 'dbp-obHead' }, [
          h('div', { key: 'text', className: 'dbp-obTitle' }, [
            featureText('选择你的浏览方式', 'Choose how you browse'),
            h('div', { key: 'sub', className: 'dbp-obSub' }, featureText(
              '选择网页的运行方式。两种模式共用标签操作、常用网址和历史入口。',
              'Choose how pages run. Both modes use the same tab controls, quick links and history.'
            )),
          ]),
          h('button', { key: 'close', type: 'button', className: 'dbp-obClose', title: featureText('关闭引导', 'Dismiss guide'), 'aria-label': featureText('关闭引导', 'Dismiss guide'), onClick: dismissGuide }, icon('close')),
        ]),
        h('div', { key: 'grid', className: 'dbp-obGrid' }, [
          h('div', { key: 'chrome', className: 'dbp-obCard is-recommended' }, [
            h('span', { key: 'badge', className: 'dbp-obBadge' }, featureText('推荐', 'Recommended')),
            h('div', { key: 'title', className: 'dbp-obCardTitle' }, [obChromeMark(), obEdgeMark(), engineCardName]),
            obChromeIllustration(),
            h('div', { key: 'sub', className: 'dbp-obCardSub' }, engineCardDesc),
            systemBrowser && !dedicatedBrowser ? h('div', { key: 'detected', className: 'dbp-obCardSub' }, featureText(
              '已检测到：' + systemBrowser.name + '（' + systemBrowser.path + '）',
              'Detected: ' + systemBrowser.name + ' (' + systemBrowser.path + ')'
            )) : null,
            h('div', { key: 'tags', className: 'dbp-obTags' }, [
              h('span', { key: 'real', className: 'dbp-obTag' }, featureText('独立进程', 'Separate process')),
              h('span', { key: 'profile', className: 'dbp-obTag' }, featureText('独立 profile', 'Isolated profile')),
              h('span', { key: 'power', className: 'dbp-obTag' }, featureText('不影响默认浏览器', 'Leaves default browser alone')),
            ]),
            h('button', { key: 'use', type: 'button', className: 'dbp-obBtn', disabled: loading, onClick: openChooser }, engineCardButton),
          ]),
          h('div', { key: 'webview', className: 'dbp-obCard' }, [
            h('div', { key: 'title', className: 'dbp-obCardTitle' }, [obWebviewMark(), featureText('内置 WebView', 'Built-in WebView')]),
            obWebviewIllustration(),
            h('div', { key: 'sub', className: 'dbp-obCardSub' }, featureText(
              '不额外启动 Chrome 进程，启动快、占用低；Web 端和受限环境自动回退。',
              'No separate Chrome process, fast and lightweight; the fallback on Web and restricted environments.'
            )),
            h('div', { key: 'tags', className: 'dbp-obTags' }, [
              h('span', { key: 'light', className: 'dbp-obTag' }, featureText('轻量', 'Lightweight')),
              h('span', { key: 'fast', className: 'dbp-obTag' }, featureText('启动快', 'Fast start')),
              h('span', { key: 'fallback', className: 'dbp-obTag' }, featureText('自动回退', 'Fallback')),
            ]),
            h('button', { key: 'keep', type: 'button', className: 'dbp-obBtn dbp-obBtnGhost', onClick: () => finish('webview', 'auto', '') }, featureText('继续使用内置浏览器', 'Keep using WebView')),
          ]),
        ]),
        h('div', { key: 'foot', className: 'dbp-obFoot' }, [
          h('div', { key: 'note', className: 'dbp-obNote' }, featureText(
            '独立 Chromium 与系统默认浏览器完全分开；两种模式随时可在设置中切换，登录态分开保存。',
            'The dedicated Chromium is fully separate from the system default browser; switch modes anytime in Settings, with separate sign-in state.'
          )),
          h('button', { key: 'later', type: 'button', className: 'dbp-obBtn dbp-obBtnGhost', disabled: loading, onClick: dismissGuide }, featureText('稍后设置', 'Set up later')),
        ]),
      ])

      const modal = chooser ? h('div', { className: 'dbp-ob-backdrop', role: 'dialog', 'aria-modal': 'true', 'aria-label': featureText('选择系统浏览器', 'Choose a system browser'), onClick: useLater }, [
        h('div', { key: 'modal', className: 'dbp-ob-modal', onClick: (event) => event.stopPropagation() }, [
          h('div', { key: 'head', className: 'dbp-ob-closeRow' }, [
            h('div', { key: 'text', className: 'dbp-obTitle' }, [
              featureText('选择系统浏览器', 'Choose a system browser'),
              h('div', { key: 'sub', className: 'dbp-obModalSub' }, browsers.length > 1
                ? featureText('检测到多个 Chromium 浏览器，请选择一个。', 'Several Chromium browsers were found. Choose one.')
                : featureText('使用本机已安装的 Chromium 浏览器。', 'Use a Chromium browser installed on this machine.')),
              defaultInfo ? h('div', { key: 'default', className: 'dbp-obModalSub' }, defaultInfo) : null,
            ]),
            h('button', { key: 'close', type: 'button', className: 'dbp-obClose', title: featureText('稍后', 'Later'), 'aria-label': featureText('稍后', 'Later'), onClick: useLater }, icon('close')),
          ]),
          hasDefaultUnsupported ? h('div', { key: 'warn', className: 'dbp-ob-warn' }, featureText(
            '系统默认浏览器不是 Chromium，无法使用扩展引擎；请选择一个已安装的 Chromium 浏览器，或继续使用内置 WebView。',
            'The system default is not a Chromium browser, so the extension engine cannot use it. Choose an installed Chromium browser or keep WebView.'
          )) : null,
          error ? h('div', { key: 'err', className: 'dbp-ob-warn' }, featureText('无法读取本机浏览器列表：', 'Could not read installed browsers: ') + error) : null,
          browsers.length > 0
            ? h('div', { key: 'list', className: 'dbp-ob-list' }, browsers.map((browser) =>
                h('button', {
                  key: browser.id,
                  type: 'button',
                  className: 'dbp-ob-option',
                  'data-selected': browser.id === selected ? 'true' : 'false',
                  onClick: () => setSelected(browser.id),
                }, [
                  h('span', { key: 'radio', className: 'dbp-ob-radio' }),
                  h('span', { key: 'text', className: 'dbp-ob-optionText' }, [
                    h('span', { key: 'name', className: 'dbp-ob-optionName' }, [
                      browser.name,
                      browser.default ? h('span', { key: 'badge', className: 'dbp-ob-defaultBadge' }, featureText('系统默认', 'System default')) : null,
                    ]),
                    h('span', { key: 'meta', className: 'dbp-ob-optionMeta' }, browser.path),
                  ]),
                ])
              ))
            : h('div', { key: 'empty', className: 'dbp-ob-warn' }, featureText(
                '没有检测到 Chrome / Edge / Chromium。可以继续使用内置 WebView。',
                'No Chrome / Edge / Chromium detected. You can keep using the built-in WebView.'
              )),
          h('div', { key: 'actions', className: 'dbp-ob-modalActions' }, [
            h('button', { key: 'later', type: 'button', className: 'dbp-obBtn dbp-obBtnGhost', onClick: useLater }, featureText('稍后设置', 'Set up later')),
            h('span', { key: 'spacer', className: 'dbp-ob-spacer' }),
            h('button', { key: 'use', type: 'button', className: 'dbp-obBtn', disabled: !selected, onClick: useSelected }, featureText('使用此浏览器', 'Use this browser')),
          ]),
        ]),
      ]) : null

      return h(React.Fragment, null, [card, modal])
    }

    featureStartSections.push(OBOnboardingCard)
