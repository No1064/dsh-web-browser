/**
 * Client half of the Browser bundle.
 *
 * Left-top sidebar panel icon ("浏览器") + a main-column panel keyed `browser`.
 * On Desktop, pages render in a leased Electron <webview> (same bridge the shipped
 * right-Sidebar Browser uses). On Web (no preload), a sandboxed iframe is the fallback.
 */
window.__ModuleLoader__.load({
  id: 'dsh-web-browser',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const PANEL_ID = 'browser'
    const NS = 'dsh-web-browser'
    const WORKSPACE_KEY = 'panel-browser'
    const STORAGE_KEY = 'dsh-web-browser:state:v1'
    const ENGINE_KEY = 'dsh-web-browser:engine:v1'
    const MAX_LIVE_GUESTS = 4
    // Injected by scripts/build.mjs (package.json version + build timestamp).
    const PLUGIN_VERSION = '__DSH_BROWSER_VERSION__'
    const PLUGIN_UPDATED_AT = '__DSH_BROWSER_UPDATED_AT__'
    const SITE_PERMISSIONS = [
      { name: 'geolocation', label: '定位', en: 'Location' },
      { name: 'notifications', label: '通知', en: 'Notifications' },
      { name: 'camera', label: '摄像头', en: 'Camera' },
      { name: 'microphone', label: '麦克风', en: 'Microphone' },
      { name: 'clipboard-read', label: '剪贴板读取', en: 'Clipboard read' },
      { name: 'clipboard-write', label: '剪贴板写入', en: 'Clipboard write' },
    ]
    // The host app runs with Electron's default UA, which contains "electron".
    // Several sites (e.g. chat.deepseek.com) flag that as an abnormal environment.
    // Present a stock desktop Chrome UA to the guest instead.
    const DESKTOP_CHROME_UA =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.7977.130 Safari/537.36'
    // Official DeepSeek whale mark (viewBox 23.16 x 17.04, fill = currentColor).
    const DEEPSEEK_FISH_PATH =
      'M22.9168 1.43018C22.6713 1.31018 22.5658 1.53918 22.4223 1.65519C22.3733 1.69269 22.3318 1.74169 22.2903 1.78669C21.9317 2.1697 21.5127 2.42121 20.9657 2.39121C20.1657 2.34621 19.4827 2.59771 18.8787 3.20973C18.7502 2.45521 18.3236 2.0047 17.6746 1.71569C17.3351 1.56568 16.9916 1.41518 16.7536 1.08867C16.5876 0.856163 16.5421 0.597155 16.4591 0.341647C16.4061 0.187643 16.3536 0.0301382 16.1761 0.00363739C15.9836 -0.0263635 15.9081 0.135141 15.8326 0.270145C15.5306 0.822162 15.4136 1.43018 15.4251 2.0462C15.4516 3.43174 16.0366 4.53527 17.1991 5.3203C17.3311 5.4103 17.3651 5.5003 17.3236 5.63181C17.2441 5.90231 17.1501 6.16482 17.0671 6.43533C17.0141 6.60784 16.9351 6.64584 16.7501 6.57033C16.1121 6.30383 15.5611 5.90931 15.074 5.4328C14.2475 4.63328 13.5 3.75075 12.568 3.05973C12.349 2.89822 12.13 2.74822 11.9034 2.60522C10.9524 1.68169 12.028 0.923165 12.277 0.833162C12.5375 0.739159 12.3675 0.41615 11.5259 0.42015C10.6844 0.42365 9.91439 0.705658 8.93286 1.08117C8.78935 1.13767 8.63835 1.17867 8.48384 1.21267C7.59332 1.04367 6.66829 1.00617 5.70226 1.11517C3.88321 1.31768 2.43016 2.1777 1.36213 3.64575C0.0790928 5.4103 -0.222916 7.41536 0.146595 9.50642C0.535106 11.7105 1.66014 13.535 3.38869 14.9616C5.18125 16.4406 7.24581 17.1657 9.60138 17.0266C11.0319 16.9441 12.6245 16.7526 14.421 15.2321C14.874 15.4576 15.3496 15.5476 16.1381 15.6151C16.7456 15.6716 17.3306 15.5851 17.7836 15.4911C18.4931 15.3411 18.4441 14.6841 18.1876 14.5636C16.1081 13.595 16.5646 13.9891 16.1496 13.67C17.2061 12.42 18.8202 10.1979 19.3182 7.17235C19.3672 6.83834 19.4297 6.36783 19.4222 6.09732C19.4182 5.93231 19.4562 5.86831 19.6447 5.84931C20.1657 5.78931 20.6712 5.64681 21.1357 5.3913C22.4833 4.65528 23.0268 3.44624 23.1548 1.9972C23.1738 1.77569 23.1508 1.54668 22.9168 1.43018ZM11.1749 14.4736C9.15936 12.889 8.18184 12.3675 7.77832 12.39C7.40081 12.4125 7.46881 12.8445 7.55182 13.126C7.63882 13.404 7.75182 13.5955 7.91033 13.8396C8.01983 14.0011 8.09533 14.2411 7.80083 14.4216C7.15181 14.8231 6.02327 14.2866 5.97027 14.2601C4.65673 13.4865 3.5587 12.4655 2.78467 11.069C2.03715 9.72493 1.60314 8.28289 1.53164 6.74384C1.51264 6.37233 1.62214 6.24082 1.99215 6.17332C2.47916 6.08332 2.98118 6.06432 3.46769 6.13582C5.52476 6.43633 7.27581 7.35586 8.74385 8.8129C9.58188 9.64243 10.2159 10.634 10.8689 11.6025C11.5634 12.631 12.3105 13.611 13.262 14.4146C13.598 14.6961 13.866 14.9101 14.1225 15.0681C13.349 15.1546 12.058 15.1731 11.1749 14.4746L11.1749 14.4736ZM12.141 8.25988C12.141 8.09488 12.273 7.96338 12.439 7.96338C12.4765 7.96338 12.5105 7.97088 12.541 7.98188C12.5825 7.99688 12.6205 8.01938 12.6505 8.05338C12.7035 8.10588 12.7335 8.18088 12.7335 8.25988C12.7335 8.42489 12.6015 8.55639 12.4355 8.55639C12.2695 8.55639 12.141 8.42489 12.141 8.25988ZM15.1415 9.79893C14.949 9.87793 14.7565 9.94544 14.5715 9.95294C14.2845 9.96794 13.9715 9.85143 13.8015 9.70893C13.5375 9.48742 13.3485 9.36342 13.2695 8.97691C13.2355 8.8119 13.2545 8.55639 13.2845 8.40989C13.3525 8.09438 13.277 7.89187 13.0545 7.70787C12.8735 7.55786 12.643 7.51636 12.39 7.51636C12.2955 7.51636 12.209 7.47486 12.1445 7.44136C12.039 7.38886 11.9519 7.25735 12.035 7.09585C12.0615 7.04335 12.19 6.91584 12.22 6.89334C12.5635 6.69784 12.9595 6.76184 13.326 6.90834C13.6655 7.04735 13.9225 7.30236 14.292 7.66287C14.6695 8.09838 14.7375 8.21838 14.9525 8.54539C15.1225 8.8009 15.277 9.06341 15.3831 9.36392C15.4471 9.55142 15.3641 9.70493 15.1415 9.79893Z'
    const DEEPSEEK_WORD_PATHS = [
      'M68.416 18.2447H67.0501V16.1272H68.416C69.2619 16.1272 70.1166 15.9163 70.6671 15.3304C71.2181 14.7444 71.426 13.8455 71.426 12.9471C71.426 12.0487 71.2268 11.1498 70.6671 10.5643C70.1083 9.97831 69.2619 9.76744 68.416 9.76744C67.5701 9.76744 66.7154 9.97831 66.1639 10.5643C65.6129 11.1503 65.4049 12.0487 65.4049 12.9471V21.6435H63.009V7.6582H65.4049V8.54883H65.8442C65.8918 8.49393 65.9394 8.44728 65.9875 8.40064C66.5871 7.85353 67.5049 7.6582 68.4072 7.6582C69.8212 7.6582 71.2341 8.00998 72.1607 8.98662C73.0868 9.96325 73.4143 11.4632 73.4143 12.9558C73.4143 14.4485 73.0785 15.9406 72.1607 16.925C71.2424 17.9094 69.8212 18.2457 68.416 18.2457V18.2447Z',
      'M31.9551 8.03497H33.3204V10.1525H31.9551C31.1087 10.1525 30.2545 10.3633 29.7035 10.9493C29.1525 11.5353 28.945 12.4342 28.945 13.3326C28.945 14.231 29.1447 15.1294 29.7035 15.7154C30.2623 16.3014 31.1087 16.5122 31.9551 16.5122C32.8015 16.5122 33.6562 16.3014 34.2072 15.7154C34.7582 15.1294 34.9657 14.231 34.9657 13.3326V4.62842H37.3611V18.6219H34.9657V17.7313H34.5264C34.4783 17.7857 34.4307 17.8329 34.3826 17.8795C33.7835 18.4261 32.8652 18.6219 31.9629 18.6219C30.5494 18.6219 29.136 18.2707 28.2099 17.294C27.2838 16.3174 26.9563 14.817 26.9563 13.3248C26.9563 11.8327 27.2916 10.34 28.2099 9.35561C29.136 8.37898 30.5494 8.03497 31.9551 8.03497Z',
      'M49.3786 13.1431V13.9948H42.9984V12.2996H47.2305C47.1348 11.6825 46.9113 11.1043 46.5119 10.682C45.9371 10.0727 45.0503 9.85409 44.1723 9.85409C43.2943 9.85409 42.4076 10.0727 41.8328 10.682C41.258 11.2913 41.05 12.2213 41.05 13.1435C41.05 14.0658 41.2575 15.003 41.8328 15.6046C42.4076 16.2061 43.2939 16.433 44.1723 16.433C45.0508 16.433 45.9371 16.2143 46.5119 15.6046C46.5916 15.5186 46.6635 15.4248 46.7354 15.331H49.0992C48.8918 16.0657 48.5643 16.7299 48.0691 17.2454C47.111 18.2531 45.6339 18.6205 44.1723 18.6205C42.7108 18.6205 41.2337 18.2609 40.2755 17.2454C39.3174 16.2299 38.9661 14.6828 38.9661 13.1435C38.9661 11.6043 39.3096 10.0494 40.2755 9.04168C41.242 8.03396 42.7108 7.66663 44.1723 7.66663C45.6339 7.66663 47.111 8.02618 48.0691 9.04168C49.0351 10.0572 49.3786 11.6043 49.3786 13.1435V13.1431Z',
      'M61.4045 13.1431V13.9948H55.0243V12.2996H59.2564C59.1602 11.6825 58.9372 11.1043 58.5378 10.682C57.963 10.0727 57.0762 9.85409 56.1982 9.85409C55.3202 9.85409 54.4335 10.0727 53.8587 10.682C53.2839 11.2913 53.0759 12.2213 53.0759 13.1435C53.0759 14.0658 53.2834 15.003 53.8587 15.6046C54.4335 16.2061 55.3202 16.433 56.1982 16.433C57.0762 16.433 57.963 16.2143 58.5378 15.6046C58.6179 15.5186 58.6894 15.4248 58.7608 15.331H61.1251C60.9171 16.0657 60.5897 16.7299 60.0945 17.2454C59.1364 18.2531 57.6593 18.6205 56.1982 18.6205C54.7372 18.6205 53.2596 18.2609 52.3014 17.2454C51.3432 16.2299 50.9919 14.6828 50.9919 13.1435C50.9919 11.6043 51.3355 10.0494 52.3014 9.04168C53.2678 8.03396 54.7367 7.66663 56.1982 7.66663C57.6598 7.66663 59.1364 8.02618 60.0945 9.04168C61.061 10.0572 61.4045 11.6043 61.4045 13.1435V13.1431Z',
      'M80.242 18.6214C81.7035 18.6214 83.1801 18.4105 84.1383 17.809C85.0965 17.2075 85.4482 16.2931 85.4482 15.3869C85.4482 14.4807 85.1042 13.5585 84.1383 12.9647C83.1801 12.371 81.703 12.1518 80.242 12.1518C79.6186 12.1518 79.0438 12.0658 78.6366 11.8394C78.2294 11.6047 78.0778 11.2534 78.0778 10.9017C78.0778 10.5499 78.2216 10.1908 78.6366 9.9639C79.0438 9.72921 79.6749 9.65147 80.2973 9.65147C80.9198 9.65147 81.5509 9.73747 81.9591 9.9639C82.3663 10.1986 82.5179 10.5499 82.5179 10.9017H84.9531C84.9531 9.99499 84.6421 9.07327 83.7719 8.47951C82.9017 7.88576 81.5679 7.66663 80.2424 7.66663C78.9169 7.66663 77.5837 7.8775 76.713 8.47951C75.8427 9.08104 75.5308 9.99499 75.5308 10.9017C75.5308 11.8083 75.8423 12.73 76.713 13.3238C77.5832 13.9176 78.9165 14.1367 80.2424 14.1367C80.929 14.1367 81.688 14.2227 82.1428 14.4491C82.5985 14.676 82.7579 15.0351 82.7579 15.3869C82.7579 15.7387 82.5985 16.0977 82.1428 16.3246C81.688 16.5511 80.9931 16.6371 80.3066 16.6371C79.62 16.6371 78.9169 16.5511 78.4694 16.3246C78.0224 16.0982 77.8543 15.7387 77.8543 15.3869H75.0435C75.0435 16.2935 75.3865 17.2153 76.3534 17.809C77.3194 18.4028 78.7809 18.6214 80.2424 18.6214H80.242Z',
      'M97.4733 13.1431V13.9948H91.0932V12.2996H95.3252C95.23 11.6825 95.006 11.1043 94.6071 10.682C94.0313 10.0727 93.1456 9.85409 92.2666 9.85409C91.3876 9.85409 90.5018 10.0727 89.927 10.682C89.3522 11.2913 89.1452 12.2213 89.1452 13.1435C89.1452 14.0658 89.3522 15.003 89.927 15.6046C90.5018 16.2061 91.3886 16.433 92.2666 16.433C93.1446 16.433 94.0313 16.2143 94.6071 15.6046C94.6863 15.5186 94.7587 15.4248 94.8301 15.331H97.1935C96.9855 16.0657 96.6585 16.7299 96.1639 17.2454C95.2057 18.2531 93.7281 18.6205 92.2666 18.6205C90.805 18.6205 89.3284 18.2609 88.3703 17.2454C87.4121 16.2299 87.0613 14.6828 87.0613 13.1435C87.0613 11.6043 87.4043 10.0494 88.3703 9.04168C89.3367 8.03396 90.806 7.66663 92.2666 7.66663C93.7272 7.66663 95.2057 8.02618 96.1639 9.04168C97.1298 10.0572 97.4729 11.6043 97.4729 13.1435L97.4733 13.1431Z',
      'M109.499 13.1431V13.9948H103.119V12.2996H107.351C107.256 11.6825 107.032 11.1043 106.632 10.682C106.057 10.0727 105.172 9.85409 104.293 9.85409C103.414 9.85409 102.528 10.0727 101.953 10.682C101.378 11.2913 101.17 12.2213 101.17 13.1435C101.17 14.0658 101.378 15.003 101.953 15.6046C102.528 16.2061 103.415 16.433 104.293 16.433C105.171 16.433 106.057 16.2143 106.632 15.6046C106.712 15.5186 106.784 15.4248 106.856 15.331H109.22C109.012 16.0657 108.685 16.7299 108.19 17.2454C107.231 18.2531 105.754 18.6205 104.293 18.6205C102.831 18.6205 101.355 18.2609 100.396 17.2454C99.4382 16.2299 99.0864 14.6828 99.0864 13.1435C99.0864 11.6043 99.4295 10.0494 100.396 9.04168C101.362 8.03396 102.832 7.66663 104.293 7.66663C105.754 7.66663 107.231 8.02618 108.19 9.04168C109.156 10.0572 109.499 11.6043 109.499 13.1435V13.1431Z',
      'M113.5 4.62817H111.104V18.6217H113.5V4.62817Z',
      'M117.589 12.8154L121.517 18.6208H118.554L114.625 12.8154L118.554 8.15088H121.517L117.589 12.8154Z'
    ]

    const COPY = {
      zh: {
        panel: '浏览器',
        back: '后退',
        forward: '前进',
        reload: '刷新',
        stop: '停止加载',
        address: '输入网址或搜索内容',
        go: '前往',
        openExternal: '用默认浏览器打开',
        newTab: '新标签页',
        closeTab: '关闭标签页',
        startTitle: '浏览器',
        startHint: '输入网址开始浏览，或从下面选一个常用站点',
        startFooter: '在系统默认浏览器中打开当前页：点工具栏的「用默认浏览器打开」。',
        errorTitle: '页面加载失败',
        retry: '重试',
        unsupported: '只支持 http/https 地址',
        invalid: '无法识别的地址',
        blocked: '无法打开该地址',
        notice: '当前环境使用 iframe 呈现页面。',
        engineBuiltin: '内置 Chromium',
        engineWeb: 'iframe',
        openWithChrome: '在本地 Chrome 中打开',
        updatedAt: '最后更新',
        update: '更新',
        updateHint: '重新加载页面以载入最新插件代码',
        loading: '加载中',
        loginWall: '站点把你的会话当成未登录并跳回了首页（豆包常见：游客额度用完或被风控拦截）。重新打开干净地址通常就能恢复提问；要长期稳定请在页面里登录。',
        loginWallAction: '重新打开干净地址',
      },
      en: {
        panel: 'Browser',
        back: 'Back',
        forward: 'Forward',
        reload: 'Reload',
        stop: 'Stop loading',
        address: 'Enter a URL or search',
        go: 'Go',
        openExternal: 'Open in default browser',
        newTab: 'New tab',
        closeTab: 'Close tab',
        startTitle: 'Browser',
        startHint: 'Enter a URL to start browsing, or pick a quick link below.',
        startFooter: 'To open the current page in your system default browser, use "Open in default browser" in the toolbar.',
        errorTitle: 'Page failed to load',
        retry: 'Retry',
        unsupported: 'Only http/https addresses are supported',
        invalid: 'Unrecognized address',
        blocked: 'Cannot open that address',
        notice: 'Pages are rendered in an iframe in this environment.',
        engineBuiltin: 'Built-in Chromium',
        engineWeb: 'iframe',
        openWithChrome: 'Open in local Chrome',
        updatedAt: 'Updated',
        update: 'Update',
        updateHint: 'Reload the page to load the latest plugin code',
        loading: 'Loading',
        loginWall: 'The site treated this tab as signed out and bounced it to its homepage (common on Doubao guests). Reopening the clean address usually restores browsing; sign in on the page for a durable fix.',
        loginWallAction: 'Reopen clean address',
      },
    }

    // ---------------------------------------------------------------------------
    // Feature extension points. src/features/*.js are concatenated inside this
    // factory body by scripts/build.mjs. Keep these names stable.
    // ---------------------------------------------------------------------------
    const featureCss = []
    const featureToolbarExtras = []
    const featureAddressActions = []
    // Rendered at the very bottom of the browser menu (settings and similar).
    const featureMenuFooters = []
    const featureBookmarkBars = []
    let featureHomeProvider = null
    const featureStartSections = []
    const featureOverlays = []
    const featureViews = Object.create(null)
    const featureGuestHooks = []
    let featureQuickLinksRenderer = null
    let featureNewTabProvider = null
    let featureStartBackground = null
    let featureSystemVisit = null
    let featureSystemContextMenu = null
    let featureSystemEvent = null
    let appLocaleId = 'zh'
    function featureText(zh, en) {
      return String(appLocaleId || '').toLowerCase().startsWith('zh') ? zh : en
    }

    const QUICK_LINKS = [
      { label: '百度', url: 'https://www.baidu.com/' },
      { label: '知乎', url: 'https://www.zhihu.com/' },
      { label: 'GitHub', url: 'https://github.com/' },
      { label: '维基百科', url: 'https://zh.wikipedia.org/' },
      { label: '必应', url: 'https://www.bing.com/' },
    ]

    const CSS = [
      '.dbp-root{position:relative;isolation:isolate;box-sizing:border-box;display:flex;flex-direction:column;flex:auto;align-self:stretch;height:100%;min-height:0;overflow:hidden;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.4}',
      // Keep popup layers inside the panel so the shell can paint its sidebar controls above it.
      'html[data-platform=darwin] [data-sidebar-collapsed] .dbp-root{--dbp-tab-leading:max(84px,var(--dsh-frame-leading-clearance,84px));--dbp-tab-row-height:40px}',
      '.dbp-toolbar{display:flex;align-items:center;gap:4px;flex:none;height:40px;padding:0 8px;border-bottom:.5px solid var(--dsw-alias-border-l1)}',
      '.dbp-tool{display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}',
      '.dbp-tool:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)}',
      '.dbp-tool:disabled{color:var(--dsw-alias-state-idle-primary);cursor:default}',
      '.dbp-addressWrap{display:flex;align-items:center;flex:auto;min-width:0;height:28px;padding:0 4px 0 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-layer-1)}',
      '.dbp-addressWrap:focus-within{border-color:var(--dsw-alias-brand-primary)}',
      '.dbp-address{flex:auto;min-width:0;height:100%;border:0;outline:0;background:transparent;color:var(--dsw-alias-label-primary);font-size:12px}',
      '.dbp-address::placeholder{color:var(--dsw-alias-label-secondary)}',
      '.dbp-go{flex:none;height:22px;padding:0 8px;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-brand-primary);font-size:12px;cursor:pointer}',
      '.dbp-go:hover{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent)}',
      '.dbp-external{flex:none;display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 9px;border:.5px solid var(--dsw-alias-border-l2);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer;white-space:nowrap}',
      '.dbp-external:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)}',
      '.dbp-tabs{display:flex;align-items:stretch;gap:2px;flex:0 1 auto;min-width:0;height:34px;padding:3px 8px 0;border-bottom:.5px solid var(--dsw-alias-border-l1);overflow-x:auto;overflow-y:hidden}',
      '.dbp-tab{display:inline-flex;align-items:center;gap:6px;flex:none;max-width:220px;min-width:120px;height:30px;padding:0 6px 0 11px;border:0;border-radius:7px 7px 0 0;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer}',
      '.dbp-tab:hover{background:color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent)}',
      '.dbp-tab[data-active="true"]{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}',
      '.dbp-tabTitle{flex:auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left}',
      '.dbp-tabClose{display:inline-flex;align-items:center;justify-content:center;flex:none;width:18px;height:18px;border:0;border-radius:4px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}',
      '.dbp-tabClose:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-label-primary) 12%, transparent)}',
      '.dbp-tabActions{display:flex;flex:none;align-items:flex-end;gap:3px;margin-bottom:2px;padding-left:2px}',
      '.dbp-tabAdd{display:inline-flex;align-items:center;justify-content:center;flex:none;width:26px;height:26px;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}',
      '.dbp-tabMore{display:inline-flex;align-items:center;justify-content:center;flex:none;width:26px;height:26px;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}',
      '.dbp-tabMore:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)}',
      '.dbp-tabAdd:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)}',
      '.dbp-viewportStack{position:relative;display:flex;flex:auto;min-height:0;min-width:0;z-index:1}',
      '.dbp-viewport{display:flex;position:absolute;inset:0;min-width:0;min-height:0}',
      '.dbp-webview{display:flex;flex:auto;width:100%;height:100%;border:0;background:var(--dsw-alias-bg-base)}',
      '.dbp-frame{display:flex;flex:auto;width:100%;height:100%;border:0;background:var(--dsw-alias-bg-base)}',
      '.dbp-loadingBar{position:absolute;left:0;right:0;top:0;height:2px;overflow:hidden;pointer-events:none;opacity:0;transition:opacity .15s ease}',
      '.dbp-loadingBar[data-on="true"]{opacity:1}',
      '.dbp-loadingBar::after{content:"";position:absolute;top:0;left:-35%;width:35%;height:100%;background:var(--dsw-alias-brand-primary);animation:dbpSlide 1.1s ease-in-out infinite}',
      '@keyframes dbpSlide{0%{left:-35%}100%{left:100%}}',
      '.dbp-start{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:32px;text-align:center;overflow:auto;background:radial-gradient(900px 420px at 50% -10%, color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent), transparent 70%), radial-gradient(700px 360px at 88% 110%, color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent), transparent 70%), var(--dsw-alias-bg-base)}',
      '.dbp-startTitle{display:flex;align-items:center;gap:10px;color:var(--dsw-alias-label-primary)}',
      '.dbp-startBadge{display:inline-flex;align-items:center;height:24px;padding:0 9px;border-radius:6px;background:var(--dsw-static-deepseek-500,#4d6bfe);color:#fff;font-size:11px;font-weight:700;letter-spacing:.02em;line-height:1;white-space:nowrap}',
      '.dbp-brand{display:inline-flex;align-items:center;gap:6px}',
      '.dbp-brandBadge{display:inline-flex;align-items:center;height:21px;padding:0 8px;border-radius:4px;background:var(--dsw-static-deepseek-500);color:#fff;font-size:10px;font-weight:700;letter-spacing:.02em;line-height:1}',
      '.dbp-startHint{max-width:560px;color:var(--dsw-alias-label-secondary);font-size:13px;font-weight:500}',
      '.dbp-links{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;max-width:480px}',
      '.dbp-featureLinks{width:100%;display:flex;flex-direction:column;align-items:center}',
      '.dbp-link{display:inline-flex;align-items:center;height:30px;padding:0 13px;border:.5px solid var(--dsw-alias-border-l2);border-radius:15px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:12px;cursor:pointer}',
      '.dbp-link:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}',
      '.dbp-overlay{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:32px;text-align:center;background:var(--dsw-alias-bg-base)}',
      '.dbp-errorTitle{color:var(--dsw-alias-state-error-primary);font-size:14px;font-weight:600}',
      '.dbp-errorMsg{max-width:520px;color:var(--dsw-alias-label-secondary);font-size:12px;word-break:break-word}',
      '.dbp-actions{display:flex;gap:8px;margin-top:4px}',
      '.dbp-btn{display:inline-flex;align-items:center;height:28px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary);font-size:12px;cursor:pointer}',
      '.dbp-btn:hover{background:color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)}',
      '.dbp-notice{flex:none;display:flex;align-items:center;gap:8px;padding:5px 10px;border-bottom:.5px solid var(--dsw-alias-border-l1);background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent);color:var(--dsw-alias-label-secondary);font-size:11px}',
      '.dbp-toast{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);z-index:40;max-width:min(560px,calc(100% - 32px));padding:8px 14px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 92%,transparent);color:var(--dsw-alias-bg-base);font-size:12px;line-height:1.45;box-shadow:0 8px 24px color-mix(in srgb,#000 22%,transparent);pointer-events:none}',
      '.dbp-loginWall{background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent)}',
      '.dbp-loginWallText{flex:auto;min-width:0;line-height:1.5}',
      '.dbp-loginWallAction{flex:none;height:22px;padding:0 8px;border:0;border-radius:5px;background:color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);color:var(--dsw-alias-brand-primary);font-size:11px;font-family:inherit;white-space:nowrap;cursor:pointer}',
      '.dbp-loginWallAction:hover{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 20%, transparent)}',
      '.dbp-footer{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:10px;flex:none;height:26px;padding:0 10px;border-top:.5px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:11px}',
      '.dbp-footerLeft{display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden;white-space:nowrap}',
      '.dbp-footerDot{opacity:.6}',
      '.dbp-footerCenter{justify-self:center;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center}',
      '.dbp-footerRight{display:flex;align-items:center;gap:8px;min-width:0;justify-self:end;white-space:nowrap}',
      '.dbp-footerUpdated{white-space:nowrap}',
      '.dbp-footerUpdate{padding:0 4px;border:0;background:transparent;color:var(--dsw-alias-brand-primary);font-size:11px;font-family:inherit;cursor:pointer}',
      '.dbp-footerUpdate:hover{text-decoration:underline}',
      '.dbp-featureView{position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden;background:var(--dsw-alias-bg-base);z-index:8}',
      '.dbp-systemFrame{position:absolute;inset:0;width:100%;height:100%;border:0;background:var(--dsw-alias-bg-base)}',
      '.dbp-systemCanvas{position:absolute;inset:0;width:100%;height:100%;display:block;outline:none;touch-action:none;background:var(--dsw-alias-bg-base)}',
      '.dbp-systemCanvas[data-visible="false"]{opacity:0;pointer-events:none}',
      '.dbp-systemIme{position:absolute;left:0;top:0;width:2px;height:2px;padding:0;border:0;margin:0;opacity:0;color:transparent;background:transparent;resize:none;overflow:hidden;pointer-events:none}',
      '.dbp-systemFrame[data-visible="false"]{opacity:0;pointer-events:none}',
      '.dbp-engineWaitTitle{font-size:16px;font-weight:600}',
      '.dbp-root :is(button,select):focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}',
      '.dbp-root{container-type:inline-size}',
      '.dbp-toolbar{height:48px;gap:5px;padding-inline:10px;background:var(--dsw-alias-bg-base)}',
      '.dbp-tool,.dbp-external{width:32px;height:32px;border-radius:7px}',
      '.dbp-external{justify-content:center;padding:0;border:0}',
      '.dbp-external:disabled,.dbp-go:disabled,.dbp-tabAdd:disabled{opacity:.45;cursor:default}',
      '.dbp-addressWrap{height:34px;border-radius:9px}',
      '.dbp-addressWrap:focus-within{box-shadow:0 0 0 1px var(--dsw-alias-brand-primary)}',
      '.dbp-address{font:inherit}',
      '.dbp-go{height:26px;font-weight:600}',
      '.dbp-tabBar{display:flex;align-items:center;gap:6px;padding-inline:8px;min-width:0;flex:none;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}',
      '.dbp-tabs{height:39px;padding:4px 0;gap:4px;border:0;min-width:0;align-items:center;scrollbar-width:none}',
      '.dbp-tab{padding:0 3px;min-width:96px;border:1px solid transparent;border-radius:7px;gap:1px;cursor:default}',
      '.dbp-tab[data-active="true"]{background:var(--dsw-alias-bg-base);border-color:var(--dsw-alias-border-l1);font-weight:600}',
      '.dbp-tabTitle{font:inherit;color:inherit;background:transparent;border:0;border-radius:5px;padding:0 5px;height:28px;cursor:pointer}',
      '.dbp-tabClose,.dbp-tabAdd{width:27px;height:27px;margin:0;padding:0}',
      '.dbp-recovery{padding-block:3px}',
      '.dbp-recoveryDetail{display:block;overflow-wrap:anywhere}',
      '.dbp-footer{height:30px;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto}',
      '.dbp-engineLabel{overflow:hidden;text-overflow:ellipsis}',
      '.dbp-footerCount{opacity:.85}',
      '.dbp-start{justify-content:safe center;padding:clamp(14px,3cqi,36px)}',
      '@container (max-width:490px){.dbp-toolbar{height:auto;min-height:40px;flex-wrap:wrap;gap:4px;padding-block:4px}.dbp-addressWrap{order:1;flex:1 0 100%;box-sizing:border-box}.dbp-loginWallAction{white-space:normal;height:auto;min-height:25px}.dbp-footerCenter,.dbp-footerUpdated{display:none}.dbp-footer{grid-template-columns:minmax(0,1fr) auto}}',
      // Browser shell visual system: neutral DSH surfaces, Chrome-like hierarchy.
      `.dbp-root{--dbp-ring:color-mix(in srgb,var(--dsw-alias-brand-primary) 62%,transparent);font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}`,
`.dbp-tabBar{background:linear-gradient(to bottom,color-mix(in srgb,var(--dsw-alias-bg-l2,var(--dsw-alias-bg-layer-2,#e8ecf3)) 94%,var(--dsw-alias-brand-primary,#5367ba) 4%),var(--dsw-alias-bg-l2,var(--dsw-alias-bg-layer-2,#e8ecf3)))!important;backdrop-filter:none!important}`,
      `.dbp-toolbar{background:var(--dsw-alias-bg-l2,var(--dsw-alias-bg-layer-1,#f1f3f7))!important;backdrop-filter:none!important}`,
      `.dbp-tabBar{position:relative;z-index:32;box-sizing:border-box;height:var(--dbp-tab-row-height,34px);padding:3px 10px 0;padding-inline-start:var(--dbp-tab-leading,10px);gap:6px;align-items:flex-end;background:color-mix(in srgb,color-mix(in srgb,var(--dsw-alias-bg-l2,var(--dsw-alias-bg-layer-2,#e8ecf3)) 94%,var(--dsw-alias-brand-primary,#5367ba)) 93%,transparent);backdrop-filter:blur(22px) saturate(160%);border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 65%,transparent)}`,
      `.dbp-tabs{display:flex;flex:0 1 auto;min-width:0;max-width:none;height:auto;min-height:29px;align-items:flex-end;padding:0;gap:3px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none}`,
      `.dbp-tab{height:28px;min-width:88px;max-width:240px;padding:0 4px 0 8px;border:0;border-radius:8px 8px 0 0;gap:6px;color:var(--dsw-alias-label-secondary);transition:background .12s ease,color .12s ease}`,
      `.dbp-tab:hover{background:color-mix(in srgb,var(--dsw-alias-bg-base) 45%,transparent);color:var(--dsw-alias-label-primary)}`,
      `.dbp-tab[data-active="true"]{background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);box-shadow:inset 0 2px var(--dsw-alias-brand-primary),0 -1px 0 var(--dsw-alias-border-l1);font-weight:600}`,
      `.dbp-tabTitle{display:flex;align-items:center;flex:1;min-width:0;height:100%;padding:0;border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;gap:7px}`,
      `.dbp-tabSite{position:relative;display:inline-flex;flex:none;align-items:center;justify-content:center;width:15px;height:15px;color:var(--dsw-alias-label-secondary)}`,
      `.dbp-tabSite svg{width:14px;height:14px}`,
      `.dbp-tabSite img{position:absolute;inset:0;width:15px;height:15px;border-radius:3px;object-fit:contain}`,
      `.dbp-tabText{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;line-height:1}`,
      `.dbp-tabClose{width:22px;height:22px;opacity:0;border-radius:6px;transition:opacity .12s ease,background .12s ease}`,
      `.dbp-tab:hover .dbp-tabClose,.dbp-tab[data-active="true"] .dbp-tabClose,.dbp-tabClose:focus-visible{opacity:1}`,
      `.dbp-tabActions{display:flex;flex:none;align-items:flex-end;gap:3px;flex-shrink:0}`,
      `.dbp-tabAdd{width:26px;height:26px;border-radius:7px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 55%,transparent);color:var(--dsw-alias-label-primary);opacity:1;visibility:visible;pointer-events:auto;transition:opacity .12s ease,background .12s ease}`,
      `.dbp-tabMore{width:26px;height:26px;border-radius:7px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 55%,transparent);color:var(--dsw-alias-label-primary)}`,
      `.dbp-tabsMore{position:absolute;top:calc(100% + 4px);right:44px;z-index:80;display:flex;flex-direction:column;gap:1px;min-width:200px;max-width:min(360px,80vw);max-height:min(420px,60vh);overflow:auto;padding:6px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 12px 32px color-mix(in srgb,var(--dsw-alias-label-primary) 18%,transparent)}`,
      `.dbp-tabsMoreItem{display:flex;align-items:center;gap:8px;width:100%;height:30px;padding:0 8px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;text-align:left;cursor:pointer}`,
      `.dbp-tabsMoreItem:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);color:var(--dsw-alias-label-primary)}`,
      `.dbp-tabsMoreItem[data-active=true]{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);color:var(--dsw-alias-label-primary);font-weight:600}`,
      `.dbp-tabsMoreIcon{display:inline-flex;flex:none;width:14px;height:14px}`,
      `.dbp-tabsMoreText{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`,
      `.dbp-toolbar{position:relative;z-index:31;box-sizing:border-box;height:34px;gap:2px;padding:0 10px;background:color-mix(in srgb,color-mix(in srgb,var(--dsw-alias-bg-l2,var(--dsw-alias-bg-layer-1,#f1f3f7)) 81%,var(--dsw-alias-bg-base,#fff)) 94%,transparent);backdrop-filter:blur(22px) saturate(160%);border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 55%,transparent)}`,
      `.dbp-tool{width:28px;height:28px;border-radius:999px;transition:background .12s ease,color .12s ease,transform .08s ease}`,
      `.dbp-tool:active:not(:disabled){transform:scale(.95)}`,
      `.dbp-tool:focus-visible{outline:none;box-shadow:inset 0 0 0 2px var(--dbp-ring)}`,
      `.dbp-addressWrap{box-sizing:border-box;height:28px;margin:0 6px;padding:0 4px 0 5px;gap:7px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:var(--dsw-alias-bg-layer-1);box-shadow:inset 0 1px 2px color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent);transition:background .12s ease,box-shadow .12s ease,border-color .12s ease}`,
      `.dbp-addressWrap:hover{background:var(--dsw-alias-bg-layer-2)}`,
      `.dbp-addressWrap:focus-within{border-color:transparent;background:var(--dsw-alias-bg-base);box-shadow:0 1px 2px color-mix(in srgb,var(--dsw-alias-label-primary) 6%,transparent),0 0 0 2px var(--dbp-ring)}`,
      `.dbp-addressIcon{display:inline-flex;flex:none;width:16px;height:16px;color:var(--dsw-alias-label-secondary)}`,
      `.dbp-addressIcon svg{width:16px;height:16px}`,
      `.dbp-addressIcon img{width:16px;height:16px;border-radius:3px;object-fit:contain}`,
      `.dbp-address{font-size:13px;font-family:inherit}`,
      `.dbp-go{width:26px;height:26px;background:transparent}`,
      `.dbp-menuAnchor{position:relative;display:flex;flex:none}`,
      `.dbp-menuPanel{position:absolute;top:calc(100% + 7px);right:0;z-index:30;width:238px;padding:6px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 80%,transparent);border-radius:11px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 88%,transparent);backdrop-filter:blur(24px) saturate(170%);box-shadow:0 16px 40px color-mix(in srgb,var(--dsw-alias-label-primary) 16%,transparent),0 2px 8px color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent)}`,
      `.dbp-menuPanel[hidden]{display:none}`,
      `.dbp-menuPanel .dbp-tool{width:100%;height:34px;justify-content:flex-start;gap:10px;padding:0 8px;border-radius:7px;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;text-align:left}`,
      `.dbp-menuPanel .dbp-tool svg{flex:none;width:16px;height:16px;opacity:.78}`,
      `.dbp-menuPanel .dbp-tool:hover{background:var(--dsw-alias-bg-layer-1)}`,
      `.dbp-menuLabel{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`,
      `.dbp-siteButton{display:inline-flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;border:0;border-radius:50%;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.dbp-siteButton:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent);color:var(--dsw-alias-label-primary)}
.dbp-siteButton svg{width:15px;height:15px}
.dbp-sitePanel{position:absolute;top:calc(100% + 6px);left:128px;z-index:36;width:450px;max-width:calc(100% - 24px);max-height:min(700px,calc(100vh - 120px));overflow:auto;padding:12px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 85%,transparent);border-radius:12px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 92%,transparent);backdrop-filter:blur(24px) saturate(175%);box-shadow:0 18px 44px color-mix(in srgb,var(--dsw-alias-label-primary) 17%,transparent)}
.dbp-sitePanel[hidden]{display:none}
.dbp-siteHead{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:3px;font-size:14px}
.dbp-siteClose{width:24px;height:24px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.dbp-siteOrigin{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--dsw-alias-label-secondary)}
.dbp-siteSection{margin-top:10px;padding-top:9px;border-top:1px solid var(--dsw-alias-border-l1)}
.dbp-siteSectionTitle{display:flex;align-items:center;gap:6px;font-weight:600;margin-bottom:6px}
.dbp-siteSectionTitle span{flex:1}
.dbp-siteRow{display:grid;grid-template-columns:110px minmax(0,1fr);gap:8px;padding:4px 0;font-size:12px;color:var(--dsw-alias-label-secondary)}
.dbp-siteRow span,.dbp-siteRow code{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary)}
.dbp-siteFingerprint code{font:11px/1.4 ui-monospace,Menlo,monospace}
.dbp-sitePerm{display:grid;grid-template-columns:1fr minmax(72px,auto);align-items:center;gap:7px;padding:4px 0;font-size:12px}
.dbp-siteAction{height:25px;padding:0 7px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:11px;cursor:pointer}
.dbp-siteAction:hover{background:var(--dsw-alias-bg-layer-2)}
.dbp-siteMuted{font-size:12px;color:var(--dsw-alias-label-secondary);line-height:1.5}
.dbp-siteError{font-size:12px;color:var(--dsw-alias-state-error-primary);line-height:1.5}
@container (max-width:600px){.dbp-sitePanel{left:12px;right:12px;width:auto;max-width:none}.dbp-siteRow{grid-template-columns:82px minmax(0,1fr)}}
.dbp-systemPrompt[data-auto-file="true"]{opacity:0!important;pointer-events:none!important;width:1px!important;height:1px!important;min-width:0!important;max-width:1px!important;padding:0!important;border:0!important;box-shadow:none!important;overflow:hidden!important}
.dbp-bookmarksAnchor{position:relative;display:flex;align-items:center;gap:2px;flex:none}
.dbp-menuDivider{height:1px;flex:none;margin:4px 6px;background:var(--dsw-alias-border-l1)}
.dbp-bookmarksPanel{position:absolute;top:calc(100% + 7px);right:0;z-index:35;width:300px;max-height:min(420px,calc(100vh - 140px));overflow:auto;padding:8px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 80%,transparent);border-radius:11px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 88%,transparent);backdrop-filter:blur(24px) saturate(170%);box-shadow:0 16px 40px color-mix(in srgb,var(--dsw-alias-label-primary) 16%,transparent),0 2px 8px color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent)}
.dbp-bookmarksPanel[hidden]{display:none}
.dbp-bookmarksHead{padding:3px 6px 6px;color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
.dbp-bookmarksPanel .dbp-bmb{display:flex;flex-direction:column;align-items:stretch;height:auto;padding:0;border:0;background:transparent}
.dbp-bookmarksPanel .dbp-bmb-item{display:flex;width:100%;max-width:none;align-items:center}
.dbp-bookmarksPanel .dbp-bmb-link{width:100%;height:30px;justify-content:flex-start}
.dbp-bookmarksPanel .dbp-bmb-sep{width:100%;height:.5px;margin:4px 0;background:var(--dsw-alias-border-l1)}
.dbp-bookmarksPanel .dbp-bmb-manage{width:100%;height:30px;justify-content:flex-start;padding-inline:6px}
.dbp-bookmarksPanel .dbp-bmb-empty{padding:8px 6px}
.dbp-menuMeta{display:flex;justify-content:space-between;gap:8px;margin:4px 2px 0;padding:7px 8px 2px;border-top:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:11px;white-space:nowrap;overflow:hidden}`,
      `.dbp-menuUpdate{display:flex;align-items:center;gap:8px;width:100%;height:30px;margin-top:2px;padding:0 8px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-brand-primary);font:inherit;font-size:12px;text-align:left;cursor:pointer}`,
      `.dbp-menuUpdate:hover{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 9%,transparent)}`,
      `.dbp-menuUpdate svg{flex:none;opacity:.9}`,
      `.dbp-menuIcon{display:inline-flex;flex:none;align-items:center;justify-content:center}`,
      `.dbp-startSearch{display:flex;align-items:center;gap:8px;width:min(560px,calc(100% - 48px));height:48px;padding:0 8px 0 16px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 92%,transparent);backdrop-filter:blur(14px);box-shadow:0 8px 28px color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent),0 1px 2px color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);transition:box-shadow .12s ease,border-color .12s ease}`,
      `.dbp-startSearch:focus-within{border-color:transparent;box-shadow:0 10px 32px color-mix(in srgb,var(--dsw-alias-label-primary) 10%,transparent),0 0 0 2px var(--dbp-ring)}`,
      `.dbp-startSearchIcon{display:inline-flex;color:var(--dsw-alias-label-secondary)}`,
      `.dbp-startSearchIcon svg{width:19px;height:19px}`,
      `.dbp-startSearchInput{flex:1;min-width:0;height:40px;border:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:15px;outline:none}`,
      `.dbp-startSearchGo{height:34px;padding:0 15px;border:0;border-radius:999px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}`,
      `.dbp-startSearchGo:hover{background:var(--dsw-alias-bg-layer-2)}`,
      `.dbp-startSearchGo:active{transform:scale(.97)}`,
      `.dbp-bm-quick[data-wallpaper="true"] .dbp-bm-metaText,.dbp-bm-quick[data-wallpaper="true"] .dbp-bm-linkBtn{color:#fff;text-shadow:0 1px 3px rgba(0,0,0,.7);background:rgba(0,0,0,.22);padding:3px 9px;border-radius:999px}`,     `.dbp-footer{display:none}`,
      `.dbp-start{gap:20px;background:radial-gradient(760px 360px at 50% -12%,color-mix(in srgb,var(--dsw-alias-brand-primary) 9%,transparent),transparent 72%),var(--dsw-alias-bg-base)}`,
      `.dbp-startTitle{opacity:.92}`,
      `.dbp-link{border:0;border-radius:10px;background:var(--dsw-alias-bg-layer-1);transition:background .12s ease,transform .08s ease}`,
      `.dbp-link:hover{background:var(--dsw-alias-bg-layer-2);border-color:transparent}`,
      `.dbp-link:active{transform:scale(.98)}`,
      `.dbp-notice{border-bottom:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 8%,var(--dsw-alias-bg-base));font-size:12px;padding:7px 12px}`,
      `.dbp-btn{height:31px;padding:0 13px;border-radius:8px;background:var(--dsw-alias-bg-layer-1);border-color:transparent}`,
      `.dbp-btn:hover{background:var(--dsw-alias-bg-layer-2)}`,
      `@container (max-width:520px){.dbp-toolbar{height:auto;min-height:44px;flex-wrap:wrap;padding:5px 10px}.dbp-addressWrap{order:2;flex:1 0 100%;margin:0}.dbp-tabAdd,.dbp-tool{width:30px;height:30px}.dbp-tab{min-width:64px}.dbp-footer{height:24px}.dbp-menuPanel{width:min(238px,calc(100vw - 24px))}.dbp-bookmarksPanel{width:min(300px,calc(100vw - 24px))}.dbp-bookmarksAnchor{margin-left:auto}.dbp-menuAnchor{margin-left:0}}`,
      `@media (prefers-reduced-motion:reduce){.dbp-tool,.dbp-tab,.dbp-tabClose,.dbp-addressWrap,.dbp-link{transition:none}.dbp-tool:active:not(:disabled),.dbp-link:active{transform:none}.dbp-loadingBar,.dbp-loadingBar::after{transition:none;animation:none}.dbp-loadingBar::after{left:0;width:100%}}`,    ].join('\n')

    function icon(kind) {
      const common = {
        width: 15,
        height: 15,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        style: { display: 'block', pointerEvents: 'none' },
      }
      if (kind === 'back') return h('svg', common, h('path', { d: 'M15 5 8 12l7 7' }))
      if (kind === 'forward') return h('svg', common, h('path', { d: 'm9 5 7 7-7 7' }))
      if (kind === 'reload') {
        return h('svg', common, [
          h('path', { key: 'a', d: 'M20 12a8 8 0 1 1-2.6-5.9' }),
          h('path', { key: 'b', d: 'M20 4v5h-5' }),
        ])
      }
      if (kind === 'home') return h('svg', common, h('path', { d: 'm3 10 9-7 9 7M5 9v11h14V9m-9 11v-6h4v6' }))
      if (kind === 'bookmark') return h('svg', common, h('path', { d: 'M6 4.5h12a1 1 0 0 1 1 1V21l-7-4.5L5 21V5.5a1 1 0 0 1 1-1Z' }))
      if (kind === 'lock') return h('svg', common, [h('rect', { key: 'a', x: 5, y: 10, width: 14, height: 10, rx: 2 }), h('path', { key: 'b', d: 'M8 10V7a4 4 0 0 1 8 0v3' })])
      if (kind === 'history') return h('svg', common, h('path', { d: 'M3 11a9 9 0 1 1 2.6 7.3M3 5v6h6m3-4v5l3 2' }))
      if (kind === 'download') return h('svg', common, h('path', { d: 'M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4' }))
      if (kind === 'globe') return h('svg', common, [h('circle', { key: 'a', cx: 12, cy: 12, r: 9 }), h('path', { key: 'b', d: 'M3 12h18m-9-9c5 5 5 13 0 18m0-18c-5 5-5 13 0 18' })])
      if (kind === 'search') return h('svg', common, [h('circle', { key: 'a', cx: 10.5, cy: 10.5, r: 5.5 }), h('path', { key: 'b', d: 'm15 15 4.5 4.5' })])
      if (kind === 'more') return h('svg', { ...common, fill: 'currentColor', stroke: 'none' }, [6, 12, 18].map(cy => h('circle', { key: cy, cx: 12, cy, r: 1.65 })))
      if (kind === 'stop') return h('svg', common, h('path', { d: 'M6 6h12v12H6z' }))
      if (kind === 'external') {
        return h('svg', common, [
          h('path', { key: 'a', d: 'M14 4h6v6' }),
          h('path', { key: 'b', d: 'M20 4 10 14' }),
          h('path', { key: 'c', d: 'M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5' }),
        ])
      }
      if (kind === 'plus') return h('svg', common, [h('path', { key: 'a', d: 'M12 5v14' }), h('path', { key: 'b', d: 'M5 12h14' })])
      if (kind === 'close') return h('svg', common, [h('path', { key: 'a', d: 'm6 6 12 12' }), h('path', { key: 'b', d: 'm18 6-12 12' })])
      if (kind === 'chevronDown') return h('svg', common, h('path', { d: 'm6 9 6 6 6-6' }))
      if (kind === 'display') return h('svg', common, [
        h('rect', { key: 'a', x: 3, y: 4, width: 18, height: 12, rx: 2 }),
        h('path', { key: 'b', d: 'M9 20h6M12 16v4' }),
      ])
      return null
    }

    function BrowserIcon({ size }) {
      const edge = typeof size === 'number' && size > 0 ? size : 18
      return h(
        'svg',
        {
          width: edge,
          height: edge,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          style: { display: 'block', pointerEvents: 'none' },
        },
        [
          h('rect', { key: 'r', x: 2.5, y: 3.5, width: 19, height: 17, rx: 3.2 }),
          h('path', { key: 'l', d: 'M2.5 8.2h19' }),
          h('circle', { key: 'c', cx: 12, cy: 14.4, r: 3.4 }),
          h('path', { key: 'h', d: 'M8.6 14.4h6.8' }),
          h('path', { key: 'm1', d: 'M12 11c-1.4 2.2-1.4 4.6 0 6.8' }),
          h('path', { key: 'm2', d: 'M12 11c1.4 2.2 1.4 4.6 0 6.8' }),
        ]
      )
    }

    function newTabId() {
      return 'tab-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7)
    }

    function blankTab() {
      return { id: newTabId(), url: '', title: '', favicon: '', loading: false, error: '' }
    }

    function loadPersisted() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw)
        if (!parsed || !Array.isArray(parsed.tabs) || parsed.tabs.length === 0) return null
        const tabs = parsed.tabs
          .filter((tab) => tab && typeof tab.id === 'string')
          .map((tab) => ({
            id: tab.id,
            url: stripLogoutMarker(typeof tab.url === 'string' ? tab.url : ''),
            title: typeof tab.title === 'string' ? tab.title : '',
            loading: false,
            error: '',
          }))
        if (tabs.length === 0) return null
        const activeId = tabs.some((tab) => tab.id === parsed.activeId) ? parsed.activeId : tabs[0].id
        return { tabs, activeId }
      } catch (error) {
        return null
      }
    }

    function savePersisted(state) {
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            activeId: state.activeId,
            tabs: state.tabs.map((tab) => ({ id: tab.id, url: stripLogoutMarker(tab.url), title: tab.title })),
          })
        )
      } catch (error) {
        /* storage may be unavailable; browsing still works */
      }
    }

    function loadEngineSettings() {
      try {
        const parsed = JSON.parse(window.localStorage.getItem(ENGINE_KEY) || 'null')
        if (!parsed || typeof parsed !== 'object') {
          // First run defaults to the plugin's own Chromium: it needs no
          // Chrome/Edge install, and (unlike the user's own browser) it cannot
          // swallow external "open this URL" requests, because macOS routes those
          // to the running app instance. Falls back to the built-in browser when
          // the desktop bridge is absent (see engineSettings init).
          return { mode: 'system', browser: 'dedicated', browserPath: '' }
        }
        // The chosen browser must survive a remount: wiping browserPath here made
        // every return to the panel fall back to "auto", which then restarted a
        // different engine (and showed a blank page until the switch finished).
        return {
          mode: parsed.mode === 'system' ? 'system' : 'webview',
          browser: parsed.browser === 'dedicated' ? 'dedicated' : typeof parsed.browser === 'string' && parsed.browser ? parsed.browser : 'auto',
          browserPath: typeof parsed.browserPath === 'string' ? parsed.browserPath : '',
        }
      } catch (error) {
        return { mode: 'webview', browser: 'auto', browserPath: '' }
      }
    }

    function saveEngineSettings(settings) {
      try {
        window.localStorage.setItem(ENGINE_KEY, JSON.stringify({
          mode: settings && settings.mode === 'system' ? 'system' : 'webview',
          browser: settings && typeof settings.browser === 'string' ? settings.browser : 'auto',
          browserPath: settings && typeof settings.browserPath === 'string' ? settings.browserPath : '',
        }))
      } catch (error) {
        /* storage may be unavailable */
      }
    }

    function resolveAddress(input, t) {
      const raw = String(input == null ? '' : input).trim()
      if (!raw) return ''
      if (/^https?:\/\//i.test(raw)) return raw
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) throw new Error(t('unsupported'))
      if (/^[\w-]+(\.[\w-]+)+([/:?#].*)?$/.test(raw) || /^localhost(:\d+)?([/?#].*)?$/i.test(raw)) {
        return 'https://' + raw
      }
      const query = encodeURIComponent(raw)
      const chinese =
        String(appLocaleId || '').toLowerCase().startsWith('zh') ||
        String(navigator.language || '').toLowerCase().startsWith('zh')
      return chinese ? 'https://www.baidu.com/s?wd=' + query : 'https://www.bing.com/search?q=' + query
    }

    // ByteDance web apps (Doubao in particular) bounce unauthenticated sessions to
    // a homepage URL that carries `from_logout=1`. That page is a dead end: the SPA
    // keeps the stale guest identity, every submit fails with a "busy" toast, and it
    // snaps back to the same URL. Tab URLs are persisted, so the marker used to
    // survive restarts and trap the panel in that loop. Strip it whenever a URL is
    // restored, navigated or saved, and show a banner when one appears live so the
    // user knows the site is asking for a sign-in instead of a broken page.
    function stripLogoutMarker(url) {
      const raw = String(url == null ? '' : url)
      if (!/^https?:\/\//i.test(raw) || raw.indexOf('from_logout=') === -1) return raw
      try {
        const parsed = new URL(raw)
        if (!parsed.searchParams.has('from_logout')) return raw
        parsed.searchParams.delete('from_logout')
        return parsed.toString()
      } catch (error) {
        return raw
      }
    }

    function hasLogoutMarker(url) {
      return /[?&]from_logout=/.test(String(url == null ? '' : url))
    }

    function formatUpdatedShort(value) {
      try {
        const date = new Date(value)
        if (Number.isNaN(date.getTime())) return ''
        const pad = (number) => String(number).padStart(2, '0')
        return pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
      } catch (error) {
        return ''
      }
    }

    function formatUpdatedFull(value) {
      try {
        const date = new Date(value)
        if (Number.isNaN(date.getTime())) return ''
        return date.toLocaleString()
      } catch (error) {
        return ''
      }
    }

    function reloadBrowserPage() {
      try {
        window.location.reload()
      } catch (error) {
        /* reload may be blocked; the user can refresh manually */
      }
    }

    function createEngine(bridge, callbacks) {
      const guests = new Map()
      const pending = new Map()
      let disposed = false
      let tick = 0

      function has(tabId) {
        return guests.has(tabId)
      }

      function hasPending(tabId) {
        return pending.has(tabId)
      }

      function destroy(tabId) {
        const guest = guests.get(tabId)
        if (!guest) return
        guests.delete(tabId)
        try {
          if (typeof guest.off === 'function') guest.off()
        } catch (error) {
          /* ignore */
        }
        try {
          guest.el.remove()
        } catch (error) {
          /* ignore */
        }
        Promise.resolve()
          .then(() => bridge.release(guest.lease))
          .catch(() => undefined)
      }

      function destroyAll() {
        disposed = true
        for (const tabId of Array.from(guests.keys())) destroy(tabId)
        pending.clear()
      }

      function prune() {
        while (guests.size > MAX_LIVE_GUESTS) {
          const activeId = callbacks.activeId()
          let victimId = null
          let victim = null
          for (const [tabId, guest] of guests) {
            if (tabId === activeId) continue
            if (victim === null || guest.usedAt < victim.usedAt) {
              victim = guest
              victimId = tabId
            }
          }
          if (victimId === null) return
          destroy(victimId)
        }
      }

      async function createGuest(tabId, container, url) {
        if (disposed) return
        if (pending.has(tabId)) {
          pending.get(tabId).url = url
          return
        }
        const slot = { url }
        pending.set(tabId, slot)
        let reservation
        try {
          reservation = await bridge.acquire(WORKSPACE_KEY)
        } catch (error) {
          pending.delete(tabId)
          callbacks.update(tabId, {
            error: (error && error.message) || String(error),
          })
          return
        }
        if (disposed || !slot.url || !container || !container.isConnected) {
          pending.delete(tabId)
          try {
            await bridge.release(reservation.lease)
          } catch (error) {
            /* ignore */
          }
          return
        }
        const element = document.createElement('webview')
        element.className = 'dbp-webview'
        element.setAttribute('name', reservation.lease)
        element.setAttribute('partition', reservation.partition)
        element.setAttribute('allowpopups', '')
        element.setAttribute('data-sidebar-browser-frame', 'webview')
        element.setAttribute('useragent', DESKTOP_CHROME_UA)
        element.setAttribute('src', 'about:blank#' + reservation.lease)
        container.appendChild(element)
        const guest = {
          lease: reservation.lease,
          el: element,
          off: null,
          ready: false,
          pendingUrl: slot.url,
          usedAt: ++tick,
        }
        guests.set(tabId, guest)
        pending.delete(tabId)

        const update = (patch) => {
          if (!disposed && guests.get(tabId) === guest) callbacks.update(tabId, patch)
        }
        element.addEventListener('dom-ready', () => {
          if (disposed || guests.get(tabId) !== guest) return
          guest.ready = true
          try {
            if (typeof element.setUserAgent === 'function') element.setUserAgent(DESKTOP_CHROME_UA)
          } catch (error) {
            /* older Electron: the useragent attribute still covers the first load */
          }
          const next = guest.pendingUrl
          guest.pendingUrl = ''
          if (!next) return
          try {
            element.loadURL(next)
          } catch (error) {
            update({ error: (error && error.message) || String(error) })
          }
        })
        element.addEventListener('did-start-loading', () => update({ loading: true, error: '' }))
        element.addEventListener('did-stop-loading', () => update({ loading: false }))
        element.addEventListener('did-navigate', (event) => update({ url: event.url, loading: false, error: '' }))
        element.addEventListener('did-navigate-in-page', (event) => {
          if (event.isMainFrame) update({ url: event.url })
        })
        element.addEventListener('page-title-updated', (event) => update({ title: event.title || '' }))
        element.addEventListener('page-favicon-updated', (event) => {
          const favicon = (event.favicons || []).find((url) => /^(?:https?:|data:image\/)/i.test(url)) || ''
          if (favicon) update({ favicon })
        })
        element.addEventListener('did-fail-load', (event) => {
          if (event.errorCode === -3 || event.isMainFrame === false) return
          update({ loading: false, error: event.errorDescription || 'ERR ' + event.errorCode })
        })
        try {
          guest.off = bridge.onOpenRequested(reservation.lease, (url) => callbacks.popup(tabId, url))
        } catch (error) {
          guest.off = null
        }
        prune()
        for (const hook of featureGuestHooks) {
          try {
            hook({
              tabId,
              element,
              getSurface: () => (callbacks.getSurface ? callbacks.getSurface() : undefined),
            })
          } catch (error) {
            /* a broken feature must not break browsing */
          }
        }
      }

      function navigate(tabId, container, url) {
        if (disposed) return
        const guest = guests.get(tabId)
        if (guest) {
          guest.usedAt = ++tick
          if (guest.ready) {
            try {
              guest.el.loadURL(url)
            } catch (error) {
              callbacks.update(tabId, { error: (error && error.message) || String(error) })
            }
          } else {
            guest.pendingUrl = url
          }
          return
        }
        if (pending.has(tabId)) {
          pending.get(tabId).url = url
          return
        }
        void createGuest(tabId, container, url)
      }

      function goBack(tabId) {
        const guest = guests.get(tabId)
        if (guest && guest.ready) {
          try {
            guest.el.goBack()
          } catch (error) {
            /* no history */
          }
        }
      }

      function goForward(tabId) {
        const guest = guests.get(tabId)
        if (guest && guest.ready) {
          try {
            guest.el.goForward()
          } catch (error) {
            /* no history */
          }
        }
      }

      function reload(tabId) {
        const guest = guests.get(tabId)
        if (guest && guest.ready) {
          try {
            guest.el.reload()
          } catch (error) {
            /* ignore */
          }
        }
      }

      function stop(tabId) {
        const guest = guests.get(tabId)
        if (guest && guest.ready) {
          try {
            guest.el.stop()
          } catch (error) {
            /* ignore */
          }
        }
      }

      return { has, hasPending, navigate, destroy, destroyAll, goBack, goForward, reload, stop }
    }

    function BrowserPage({ t }) {
      const translate = typeof t === 'function' ? t : (key) => key
      const initial = React.useMemo(() => loadPersisted() || { tabs: [blankTab()], activeId: null }, [])
      const [state, setState] = React.useState(() => {
        const tabs = initial.tabs
        const activeId = initial.activeId || tabs[0].id
        return { tabs, activeId }
      })
      const [address, setAddress] = React.useState('')
      const [reloadKey, setReloadKey] = React.useState(0)
      const [view, setActiveView] = React.useState(null)
      const [utilityTabs, setUtilityTabs] = React.useState([])
      const tabStrip = React.useRef(null)
      const [tabOverflow, setTabOverflow] = React.useState(false)
      const [tabsMoreOpen, setTabsMoreOpen] = React.useState(false)
      const desktop = window.dshDesktop
      const desktopBrowser = desktop?.protocolVersion === 1 ? desktop.browser : undefined
      const [engineSettings, setEngineSettings] = React.useState(() => {
        const settings = loadEngineSettings()
        return desktopBrowser ? settings : { ...settings, mode: 'webview' }
      })
      const engineMode = engineSettings.mode
      const system = engineMode === 'system'
      const [systemState, setSystemState] = React.useState(null)
      const [systemReady, setSystemReady] = React.useState(false)
      const [systemError, setSystemError] = React.useState('')
      const [addressError, setAddressError] = React.useState('')
      const [fallback, setFallback] = React.useState(null)
      // Short, self-dismissing confirmation for actions that only touch the
      // clipboard or open a tab (features cannot render their own panels).
      const [toast, setToast] = React.useState('')
      const toastTimer = React.useRef(0)
      const [retryCount, setRetryCount] = React.useState(0)
      // Bumped by features that change the start page's look out of band (for
      // example a wallpaper that finishes decoding after the dialog closed): the
      // start page style comes from featureStartBackground(), so it needs a core
      // re-render, not just a feature-store emit.
      const [, setStartBump] = React.useState(0)
      const systemFrame = React.useRef(null)
      const [directCanvas, setDirectCanvas] = React.useState(() => {
        try { return window.localStorage.getItem('dsh-web-browser:direct-canvas') !== '0' } catch (error) { return true }
      })
      const [viewerEpoch, setViewerEpoch] = React.useState(0)
      const systemCanvas = React.useRef(null)
      const systemCtx = React.useRef(null)
      const systemCtxCanvas = React.useRef(null)
      const systemTabsKey = React.useRef('')
      const systemLogoutCleaned = React.useRef(new Set())
      const systemFrameBusy = React.useRef(false)
      const systemQueuedFrame = React.useRef(null)
      const systemCursorTimer = React.useRef(null)
      const systemLastResize = React.useRef('')
      const systemInputSeq = React.useRef(0)
      const systemPaintRef = React.useRef(null)
      const systemIme = React.useRef(null)
      const systemComposing = React.useRef(false)
      const systemHighRes = React.useRef(false)
      const systemHighResTimer = React.useRef(null)
      const systemLastFrameAt = React.useRef(0)
      const systemFitRef = React.useRef(null)
      const systemReadyRef = React.useRef(false)

      const lastSystemVisit = React.useRef(null)

      const stateRef = React.useRef(state)
      stateRef.current = state
      const containers = React.useRef(new Map())
      const addressRef = React.useRef(null)
      const addressFocused = React.useRef(false)
      const addressTab = React.useRef(null)
      const menuButton = React.useRef(null)
      const menuPanel = React.useRef(null)
      const [menuOpen, setMenuOpen] = React.useState(false)
      const [bookmarksOpen, setBookmarksOpen] = React.useState(false)
      const [siteInfoOpen, setSiteInfoOpen] = React.useState(false)
      const [siteInfo, setSiteInfo] = React.useState(null)
      const siteLoadSequence = React.useRef(0)
      const siteToggle = React.useRef(null)
      const systemRequests = React.useRef(new Map())
      const systemRequestSeq = React.useRef(0)
      const focusNewTab = React.useRef(false)
      const handlersRef = React.useRef({})

      const bridgeRef = React.useRef(desktopBrowser)
      const engineRef = React.useRef(null)

      if (engineRef.current === null && bridgeRef.current && !system) {
        engineRef.current = createEngine(bridgeRef.current, {
          update: (tabId, patch) => handlersRef.current.update(tabId, patch),
          popup: (tabId, url) => handlersRef.current.popup(tabId, url),
          activeId: () => stateRef.current.activeId,
          getSurface: () => handlersRef.current.surface,
        })
      }

      function updateTab(tabId, patch) {
        setState((prev) => {
          let changed = false
          const tabs = prev.tabs.map((tab) => {
            if (tab.id !== tabId) return tab
            changed = true
            return Object.assign({}, tab, patch)
          })
          return changed ? { tabs, activeId: prev.activeId } : prev
        })
      }

      function addTab(url) {
        let target = url || ''
        if (!target && typeof featureNewTabProvider === 'function') {
          try {
            target = featureNewTabProvider() || ''
          } catch (error) {
            target = ''
          }
        }
        setView(null)
        setAddressError('')
        if (system && !systemReady) return
        focusNewTab.current = true
        if (system) {
          sendSystem({ type: 'newTab', url: target || 'about:blank' })
        } else {
          const tab = Object.assign(blankTab(), target ? { url: target, loading: true } : {})
          setState((prev) => ({ tabs: prev.tabs.concat([tab]), activeId: tab.id }))
        }
      }

      function popupTab(parentTabId, url) {
        if (!url) return
        const tab = Object.assign(blankTab(), { url, loading: true })
        setState((prev) => ({ tabs: prev.tabs.concat([tab]), activeId: tab.id }))
      }

      handlersRef.current.update = updateTab
      handlersRef.current.popup = popupTab

      const systemTabs = systemState?.tabs || []
      const pageTabs = system ? systemTabs.map((tab) => {
        const home = !tab.url || /^(?:about:blank|chrome:\/\/(?:newtab|new-tab-page)\/?)(?:[?#].*)?$/.test(tab.url)
        return home ? { ...tab, url: '', title: '', loading: false } : tab
      }) : state.tabs
      const activeId = system ? systemState?.activeId : state.activeId
      const activeTab = pageTabs.find((tab) => tab.id === activeId) || pageTabs[0]
      const tabs = pageTabs.concat(utilityTabs.map((kind) => ({
        id: 'library:' + kind, kind, title: kind === 'history'
          ? featureText('浏览历史', 'History') : featureText('下载', 'Downloads'),
      })))
      const selectedTabId = view ? 'library:' + view : activeId

      function setView(kind) {
        if (kind && featureViews[kind]) setUtilityTabs((items) => items.includes(kind) ? items : [...items, kind])
        setActiveView(kind)
        setSiteInfoOpen(false)
      }

      React.useEffect(() => {
        const strip = tabStrip.current
        if (!strip) return
        const measure = () => {
          const next = strip.scrollWidth > strip.clientWidth + 1
          setTabOverflow(next)
          if (!next) setTabsMoreOpen(false)
        }
        const observer = new ResizeObserver(measure)
        observer.observe(strip)
        for (const item of strip.children) observer.observe(item)
        measure()
        return () => observer.disconnect()
      }, [tabs.length])

      React.useEffect(() => {
        if (!tabsMoreOpen) return undefined
        const close = (event) => {
          if (event.type === 'keydown' && event.key !== 'Escape') return
          setTabsMoreOpen(false)
        }
        const timer = window.setTimeout(() => window.addEventListener('pointerdown', close), 0)
        window.addEventListener('keydown', close)
        return () => {
          window.clearTimeout(timer)
          window.removeEventListener('pointerdown', close)
          window.removeEventListener('keydown', close)
        }
      }, [tabsMoreOpen])

      React.useEffect(() => {
        const strip = tabStrip.current
        const selected = strip?.querySelector('[aria-selected="true"]')
        if (!selected) return
        const tabBounds = selected.getBoundingClientRect()
        const bounds = strip.getBoundingClientRect()
        if (tabBounds.left < bounds.left) strip.scrollLeft -= bounds.left - tabBounds.left
        if (tabBounds.right > bounds.right) strip.scrollLeft += tabBounds.right - bounds.right
      }, [selectedTabId, tabs.length])
      const systemVisible = Boolean(system && (!systemReady || (!view && activeTab?.url)))

      function directQuery() {
        const query = new URLSearchParams()
        if (engineSettings.browserPath) query.set('browser', engineSettings.browserPath)
        if (retryCount) query.set('retry', '1')
        return query
      }

      async function directCommand(command, signal) {
        const query = directQuery()
        const response = await window.fetch('/api/dsh-web-browser/command' + (query.size ? '?' + query.toString() : ''), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(command),
          signal,
        })
        const data = await response.json().catch(() => ({ ok: false, error: response.statusText }))
        if (!response.ok || data.ok === false) throw new Error(data.error || '页面暂时无法连接，请重试')
        return data
      }

      // Decoding one frame (base64 -> bytes -> JPEG -> ImageBitmap) is the panel's
      // heaviest per-frame work: at 30fps of a ~700KB JPEG that is hundreds of MB/s
      // of decode on the renderer's main thread, which is what made busy pages
      // stutter. It runs in a worker now; the main thread only draws the bitmap.
      const SYSTEM_DECODE_WORKER = [
        'self.onmessage = async (event) => {',
        '  const message = event.data || {}',
        '  try {',
        '    const binary = atob(String(message.data || ""))',
        '    const bytes = new Uint8Array(binary.length)',
        '    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)',
        '    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }))',
        '    self.postMessage({ id: message.id, bitmap: bitmap }, [bitmap])',
        '  } catch (error) {',
        '    self.postMessage({ id: message.id, error: String((error && error.message) || error) })',
        '  }',
        '}',
      ].join('\n')
      // Rolling frame stats so "the panel feels slow" can be checked with numbers
      // (frames/s and KB/frame actually flowing into the canvas).
      const systemFrameStats = React.useRef({ frames: 0, bytes: 0, since: 0 })
      const systemDecodeWorker = React.useRef(null)
      const systemDecodePending = React.useRef(new Map())
      const systemDecodeSeq = React.useRef(0)

      function ensureSystemDecodeWorker() {
        if (systemDecodeWorker.current !== null) return systemDecodeWorker.current
        try {
          const url = URL.createObjectURL(new Blob([SYSTEM_DECODE_WORKER], { type: 'text/javascript' }))
          const worker = new Worker(url)
          worker.onmessage = (event) => {
            const message = event.data || {}
            const entry = systemDecodePending.current.get(message.id)
            if (!entry) return
            systemDecodePending.current.delete(message.id)
            if (message.error) entry.reject(new Error(String(message.error)))
            else entry.resolve(message.bitmap)
          }
          worker.onerror = () => {
            for (const entry of systemDecodePending.current.values()) entry.reject(new Error('frame decode worker failed'))
            systemDecodePending.current.clear()
            systemDecodeWorker.current = false
          }
          systemDecodeWorker.current = worker
          clientLog('decode worker', { ok: true })
        } catch (error) {
          systemDecodeWorker.current = false
          clientLog('decode worker', { ok: false, message: String(error?.message || error) })
        }
        return systemDecodeWorker.current
      }

      function decodeSystemFrameData(data) {
        const worker = ensureSystemDecodeWorker()
        if (!worker) {
          const binary = atob(data)
          const bytes = new Uint8Array(binary.length)
          for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
          return createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
        }
        const id = ++systemDecodeSeq.current
        return new Promise((resolve, reject) => {
          systemDecodePending.current.set(id, { resolve, reject })
          worker.postMessage({ id, data })
        })
      }

      // Main-thread jank meter: "feels laggy" must be measured, not guessed. A rAF
      // loop reports the longest stall every 5s; under ~50ms the UI stays smooth.
      React.useEffect(() => {
        let last = performance.now()
        let worst = 0
        let windowStart = last
        let raf = 0
        const tick = () => {
          const now = performance.now()
          const delta = now - last
          last = now
          if (delta > worst) worst = delta
          if (now - windowStart > 5000) {
            clientLog('main jank', { maxMs: Math.round(worst), windowMs: 5000 })
            worst = 0
            windowStart = now
          }
          raf = window.requestAnimationFrame(tick)
        }
        raf = window.requestAnimationFrame(tick)
        return () => window.cancelAnimationFrame(raf)
      }, [])

      // Deeper offload: the panel used to decode in a worker but still DRAW on the
      // main thread, and drawing a 2x frame costs ~10ms — the main thread could not
      // keep 2x sharpness AND 50fps. With transferControlToOffscreen the worker owns
      // the canvas and does both, so the UI thread only forwards the JPEG bytes.
      const SYSTEM_PAINTER_WORKER = [
        'let canvas = null',
        'let ctx = null',
        'const decode = async (data) => {',
        '  const binary = atob(data)',
        '  const bytes = new Uint8Array(binary.length)',
        '  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)',
        '  return createImageBitmap(new Blob([bytes], { type: "image/jpeg" }))',
        '}',
        'self.onmessage = async (event) => {',
        '  const message = event.data || {}',
        '  if (message.type === "init") {',
        '    canvas = message.canvas',
        '    ctx = canvas.getContext("2d", { alpha: false })',
        '    return',
        '  }',
        '  if (message.type !== "frame") return',
        '  try {',
        '    const bitmap = await decode(String(message.data || ""))',
        '    const device = Number(message.device) || 1',
        '    const box = message.box || { width: 0, height: 0 }',
        '    const viewport = message.viewport || { width: 0, height: 0 }',
        '    const width = Math.max(1, Math.round(box.width * device))',
        '    const height = Math.max(1, Math.round(box.height * device))',
        '    if (canvas.width !== width) canvas.width = width',
        '    if (canvas.height !== height) canvas.height = height',
        '    const scale = Math.min(box.width / viewport.width, box.height / viewport.height)',
        '    const drawWidth = viewport.width * scale',
        '    const drawHeight = viewport.height * scale',
        '    const offsetX = (box.width - drawWidth) / 2',
        '    const offsetY = (box.height - drawHeight) / 2',
        '    ctx.fillStyle = "#111"',
        '    ctx.fillRect(0, 0, width, height)',
        '    ctx.drawImage(',
        '      bitmap,',
        '      Math.round(offsetX * device),',
        '      Math.round(offsetY * device),',
        '      Math.round(drawWidth * device),',
        '      Math.round(drawHeight * device),',
        '    )',
        '    self.postMessage({ type: "painted", id: message.id, width: bitmap.width, height: bitmap.height })',
        '    bitmap.close()',
        '  } catch (error) {',
        '    self.postMessage({ type: "error", id: message.id, message: String((error && error.message) || error) })',
        '  }',
        '}',
      ].join('\n')
      const systemPainter = React.useRef(null)
      const systemFrameSeq = React.useRef(0)
      const systemLastPainted = React.useRef(null)

      function ensureSystemPainter(canvas) {
        const current = systemPainter.current
        if (current) return current.canvas === canvas && current.ok ? current : null
        try {
          if (typeof canvas.transferControlToOffscreen !== 'function') throw new Error('no offscreen canvas')
          const url = URL.createObjectURL(new Blob([SYSTEM_PAINTER_WORKER], { type: 'text/javascript' }))
          const worker = new Worker(url)
          const offscreen = canvas.transferControlToOffscreen()
          worker.postMessage({ type: 'init', canvas: offscreen }, [offscreen])
          const entry = { canvas, worker, ok: true }
          worker.onmessage = (event) => {
            const message = event.data || {}
            if (message.type === 'painted') {
              finishSystemFramePaint({ width: message.width, height: message.height })
            } else if (message.type === 'error') {
              setSystemError(String(message.message || 'frame draw failed'))
              finishSystemFramePaint(null)
            }
          }
          worker.onerror = () => {
            entry.ok = false
          }
          systemPainter.current = entry
          clientLog('paint worker', { ok: true })
          return entry
        } catch (error) {
          systemPainter.current = { canvas, worker: null, ok: false }
          clientLog('paint worker', { ok: false, message: String(error?.message || error) })
          return null
        }
      }

      function countSystemFrame(frame, dims) {
        const stats = systemFrameStats.current
        const statsNow = performance.now()
        if (!stats.since) stats.since = statsNow
        stats.frames += 1
        stats.bytes += frame.data.length
        if (statsNow - stats.since > 5000) {
          const seconds = (statsNow - stats.since) / 1000
          clientLog('frame rate', {
            fps: Number((stats.frames / seconds).toFixed(1)),
            kbPerFrame: Math.round(stats.bytes / Math.max(1, stats.frames) / 1024),
            mbPerSecond: Number((stats.bytes / seconds / 1048576).toFixed(2)),
          })
          stats.frames = 0
          stats.bytes = 0
          stats.since = statsNow
        }
        if (systemReadyRef.current) return
        systemReadyRef.current = true
        const layout = systemLayout()
        clientLog('first frame', {
          bytes: frame.data.length,
          replayed: Boolean(frame.replayed),
          canvas: layout ? Math.round(layout.box.width) + 'x' + Math.round(layout.box.height) : '',
          frame: dims ? dims.width + 'x' + dims.height : '',
          viewport: systemViewportCss.current,
          box: layout
            ? {
                width: Math.round(layout.box.width),
                height: Math.round(layout.box.height),
                scale: Number(layout.scale.toFixed(3)),
                letterbox: Math.round(layout.offsetX) + 'x' + Math.round(layout.offsetY),
              }
            : null,
        })
        setSystemReady(true)
        setSystemError('')
      }

      /** The worker finished drawing one frame: allow the next one through. */
      function finishSystemFramePaint(meta) {
        systemFrameBusy.current = false
        if (meta && meta.width) systemLastPainted.current = meta
        const next = systemQueuedFrame.current
        systemQueuedFrame.current = null
        if (next) paintSystemFrame(next)
      }

      function paintSystemFrame(frame) {
        if (!frame || typeof frame.data !== 'string' || !systemCanvas.current) return
        const canvasEl = systemCanvas.current
        const painter = ensureSystemPainter(canvasEl)
        if (painter) {
          const layout = systemLayout()
          if (!layout) return
          if (systemFrameBusy.current) { systemQueuedFrame.current = frame; return }
          systemFrameBusy.current = true
          painter.worker.postMessage({
            type: 'frame',
            id: ++systemFrameSeq.current,
            data: frame.data,
            viewport: { width: layout.viewport.width, height: layout.viewport.height },
            box: { width: layout.box.width, height: layout.box.height },
            device: Math.min(window.devicePixelRatio || 1, 2),
          })
          countSystemFrame(frame)
          return
        }
        if (systemFrameBusy.current) { systemQueuedFrame.current = frame; return }
        systemFrameBusy.current = true
        const canvas = systemCanvas.current
        decodeSystemFrameData(frame.data).then((bitmap) => {
          // The canvas is unmounted whenever the panel leaves system mode, so a
          // cached context can belong to a detached element: drawing into it left
          // the freshly mounted canvas blank (white page after switching engines).
          let context = systemCtx.current
          if (!context || systemCtxCanvas.current !== canvas) {
            context = canvas.getContext('2d', { alpha: false })
            systemCtx.current = context
            systemCtxCanvas.current = canvas
          }
          // The canvas always covers the panel exactly; the frame is fitted into
          // it. A stale or clamped engine viewport therefore letterboxes instead
          // of stretching the page (and shifting every click).
          const layout = systemLayout()
          // Match the engine's stream scale (1.5x cap in the engine): drawing at
          // 2x costs ~44% more pixels per frame for no extra detail, because the
          // JPEG never had those pixels in the first place.
          const device = Math.min(window.devicePixelRatio || 1, 2)
          const targetWidth = Math.max(1, Math.round((layout ? layout.box.width : bitmap.width) * device))
          const targetHeight = Math.max(1, Math.round((layout ? layout.box.height : bitmap.height) * device))
          if (canvas.width !== targetWidth) canvas.width = targetWidth
          if (canvas.height !== targetHeight) canvas.height = targetHeight
          if (layout) {
            context.fillStyle = '#111'
            context.fillRect(0, 0, targetWidth, targetHeight)
            context.drawImage(
              bitmap,
              Math.round(layout.offsetX * device),
              Math.round(layout.offsetY * device),
              Math.round(layout.width * device),
              Math.round(layout.height * device),
            )
          } else {
            context.drawImage(bitmap, 0, 0, targetWidth, targetHeight)
          }
          // Keep asking for a matching viewport so the letterbox can shrink to
          // nothing; throttled, so a clamped size cannot spin.
          const now = performance.now()
          if (
            layout &&
            Math.abs(layout.box.width / layout.box.height - layout.viewport.width / layout.viewport.height) >
              0.004 * (layout.box.width / layout.box.height) &&
            now - systemLastHealAt.current > 1200
          ) {
            systemLastHealAt.current = now
            systemLastResize.current = ''
            window.requestAnimationFrame(() => systemFitRef.current?.())
          }
          // Capture the bitmap size before close(): a transferred ImageBitmap
          // reports 0x0 once it has been closed.
          const frameWidth = bitmap.width
          const frameHeight = bitmap.height
          bitmap.close()
          countSystemFrame(frame, { width: frameWidth, height: frameHeight })
          armSystemHighRes()
        }).catch((error) => {
          setSystemError(String(error?.message || error))
        }).finally(() => {
          systemFrameBusy.current = false
          const next = systemQueuedFrame.current
          systemQueuedFrame.current = null
          if (next) paintSystemFrame(next)
        })
      }

      systemPaintRef.current = paintSystemFrame

      // The canvas now renders at the display scale the whole time, so the old
      // "low resolution while moving, sharp after idle" switching is gone: it
      // only caused visible blur and an engine resize on every interaction.
      function armSystemHighRes() {
        systemLastFrameAt.current = performance.now()
        systemHighRes.current = true
      }

      function dropSystemHighRes() {
        /* kept for call sites; clarity no longer changes with interaction */
      }

      function systemButton(button) {
        if (button === 1) return 'middle'
        if (button === 2) return 'right'
        return 'left'
      }

      function systemModifiers(event) {
        return { alt: event.altKey, ctrl: event.ctrlKey, meta: event.metaKey, shift: event.shiftKey }
      }

      // Diagnostics land in the Host's engine log, which is the only window into
      // the renderer when the panel shows a blank canvas.
      function clientLog(message, extra) {
        try {
          void window.fetch('/api/dsh-web-browser/client-log', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ level: 'info', message: 'webview: ' + message + (extra === undefined ? '' : ' ' + JSON.stringify(extra)) }),
          }).catch(() => {})
        } catch {
          /* diagnostics only */
        }
      }

      // CSS size the engine was last told to render at. If the panel is resized
      // and that resize has not landed yet, the frame is stretched into a canvas
      // of a different size; pointer coordinates must be scaled back into page
      // pixels or every click lands somewhere else ("点击位置错位").
      const systemViewportCss = React.useRef({ width: 0, height: 0 })
      const systemLastHealAt = React.useRef(0)
      // How many times we re-requested a size for the current mismatch. A clamped
      // engine viewport must not turn into an endless resize loop.
      const systemFitRetries = React.useRef(0)

      /**
       * How the engine's page viewport is placed inside the panel canvas: the
       * frame is scaled to fit (never stretched) and centred, so any screen,
       * window size or DPI keeps the page undistorted. Pointer coordinates are
       * mapped back through the same transform, which is what keeps clicks on
       * target when the panel and the engine disagree for a moment.
       */
      function systemLayout() {
        const canvas = systemCanvas.current
        if (!canvas) return null
        const box = canvas.getBoundingClientRect()
        const viewport = systemViewportCss.current
        if (!box.width || !box.height || !(viewport.width > 0) || !(viewport.height > 0)) return null
        const scale = Math.min(box.width / viewport.width, box.height / viewport.height)
        if (!(scale > 0)) return null
        const width = viewport.width * scale
        const height = viewport.height * scale
        return { box, viewport, scale, width, height, offsetX: (box.width - width) / 2, offsetY: (box.height - height) / 2 }
      }

      function systemPoint(event) {
        const canvas = systemCanvas.current
        if (!canvas) return { x: 0, y: 0 }
        const rect = canvas.getBoundingClientRect()
        const layout = systemLayout()
        if (!layout) return { x: event.clientX - rect.left, y: event.clientY - rect.top }
        return {
          x: (event.clientX - rect.left - layout.offsetX) / layout.scale,
          y: (event.clientY - rect.top - layout.offsetY) / layout.scale,
        }
      }

      // One input command in flight at a time. On a busy page a single CDP input
      // dispatch can burn the whole INPUT_TIMEOUT_MS (2.5s) before it is dropped,
      // while the pointer moves ~60 times a second: without this gate the requests
      // pile up, exhaust the browser's per-origin connections, and clicks queue
      // behind stale moves (the panel looks frozen and nothing reacts).
      let systemInputInFlight = false
      let systemInputInFlightHover = false
      let systemInputAbort = null
      let systemPendingMove = null
      const systemInputQueue = []

      // NOTE: do not retune the stream while the user interacts.
      // Calling Page.startScreencast again on an active session kills the stream
      // (measured: 25 scroll events produced 1 frame), which freezes the whole
      // picture. The frame rate is fixed by the engine instead; the engine also
      // self-heals a stalled screencast (see Tab#ensureScreencastAlive).
      function takeSystemInput() {
        const queued = systemInputQueue.shift()
        if (queued) return queued
        const move = systemPendingMove
        systemPendingMove = null
        return move
      }

      function pumpSystemInput() {
        if (systemInputInFlight) {
          // Something real (click, key, wheel) is queued behind a disposable
          // hover: cancel the hover instead of making the user wait out its
          // dispatch timeout. The engine keeps the move, we just stop waiting.
          if (systemInputInFlightHover && systemInputQueue.length > 0 && systemInputAbort) systemInputAbort.abort()
          return
        }
        const next = takeSystemInput()
        if (!next || !system || !systemReady) return
        systemInputInFlight = true
        systemInputInFlightHover = next.kind === 'mouse' && next.type === 'move'
        const controller = new AbortController()
        systemInputAbort = controller
        directCommand({ type: 'input', event: next }, controller.signal)
          .catch((error) => {
            const message = String(error?.message || error)
            // An aborted hover is intentional; only real failures are worth a log.
            if (!/input timeout|dropped|abort/i.test(message)) clientLog('input error', { message })
          })
          .finally(() => {
            systemInputInFlight = false
            systemInputInFlightHover = false
            systemInputAbort = null
            pumpSystemInput()
          })
      }

      function sendSystemInput(body) {
        if (!system || !systemReady) return
        if (body.kind === 'mouse' && body.type === 'move') {
          // Hover only needs the newest position; anything older is worthless.
          systemPendingMove = body
          pumpSystemInput()
          return
        }
        systemInputQueue.push(body)
        // Never let a burst of clicks/keys grow without bound.
        if (systemInputQueue.length > 12) systemInputQueue.splice(1, 1)
        pumpSystemInput()
      }

      let systemCursorAt = 0
      function scheduleSystemCursor(point) {
        if (systemInputInFlight) return
        const now = performance.now()
        // Cursor probing is an engine round-trip; 10/s is enough to follow the
        // pointer and keeps the input path responsive.
        if (now - systemCursorAt < 100) return
        systemCursorAt = now
        directCommand({ type: 'cursor', x: point.x, y: point.y }).then((result) => {
          if (systemCanvas.current && result?.cursor) systemCanvas.current.style.cursor = result.cursor
        }).catch(() => {})
      }

      // macOS draws the IME candidate window at the focused input's caret. The
      // hidden textarea sits at the panel origin, so the popup used to appear in
      // the top-left corner; park it on the page caret the engine reports.
      let systemImePlacement = 0
      function placeSystemIme(delayMs = 0) {
        if (systemImePlacement) window.clearTimeout(systemImePlacement)
        systemImePlacement = window.setTimeout(() => {
          systemImePlacement = 0
          if (!system || !directCanvas) return
          const input = systemIme.current
          if (!input) return
          directCommand({ type: 'caret' }).then((result) => {
            if (!result?.editable) return
            // The engine viewport mirrors the canvas in CSS pixels.
            input.style.left = Math.round(Number(result.caretX) || 0) + 'px'
            input.style.top = Math.round(Number(result.caretY) || 0) + 'px'
          }).catch(() => {})
        }, delayMs)
      }

      function onSystemPointerDown(event) {
        dropSystemHighRes()
        if (event.button !== 0 && event.button !== 1 && event.button !== 2) return
        event.preventDefault()
        systemIme.current?.focus({ preventScroll: true })
        placeSystemIme(80)
        systemCanvas.current?.setPointerCapture?.(event.pointerId)
        const point = systemPoint(event)
        sendSystemInput({ kind: 'mouse', type: 'down', x: point.x, y: point.y, button: systemButton(event.button), buttons: event.buttons, modifiers: systemModifiers(event), clickCount: 1 })
      }

      // Coalesce drag moves into one command per animation frame: a high-rate
      // mouse otherwise queues dozens of round-trips and the canvas lags behind.
      let systemMoveRaf = 0
      let systemMovePending = null
      let systemLastMove = null
      function flushSystemMove() {
        systemMoveRaf = 0
        systemLastMove = null
        const next = systemMovePending
        systemMovePending = null
        if (!next || !system || !systemReady) return
        sendSystemInput({ kind: 'mouse', type: 'move', x: next.x, y: next.y, button: 'none', buttons: next.buttons, modifiers: next.modifiers })
      }

      function onSystemPointerMove(event) {
        dropSystemHighRes()
        if (!system || !systemReady) return
        const point = systemPoint(event)
        scheduleSystemCursor(point)
        // Skip the CDP round-trip when the point did not move; hover only needs
        // to follow real movement.
        const lastMove = systemLastMove
        if (lastMove && lastMove.x === point.x && lastMove.y === point.y && lastMove.buttons === (event.buttons || 0)) return
        systemLastMove = { x: point.x, y: point.y, buttons: event.buttons || 0 }
        // Hover must reach the page even with no button pressed: sites reveal
        // controls (image close buttons, hover menus) from :hover, and a
        // click-only move stream left them stuck at the last click position.
        systemMovePending = { x: point.x, y: point.y, buttons: event.buttons || 0, modifiers: systemModifiers(event) }
        if (!systemMoveRaf) systemMoveRaf = window.requestAnimationFrame(flushSystemMove)
      }

      function onSystemPointerUp(event) {
        dropSystemHighRes()
        if (!system || !systemReady) return
        event.preventDefault()
        systemCanvas.current?.releasePointerCapture?.(event.pointerId)
        const point = systemPoint(event)
        sendSystemInput({ kind: 'mouse', type: 'up', x: point.x, y: point.y, button: systemButton(event.button), buttons: 0, modifiers: systemModifiers(event) })
      }

      function onSystemWheel(event) {
        dropSystemHighRes()
        if (!system || !systemReady) return
        event.preventDefault()
        const point = systemPoint(event)
        sendSystemInput({ kind: 'wheel', x: point.x, y: point.y, deltaX: event.deltaX, deltaY: event.deltaY, modifiers: systemModifiers(event) })
      }

      // Clipboard images cannot go through an editing command, so paste reads the
      // OS clipboard in the panel and hands images to the engine (same protocol
      // the reference chrome panel uses: {type:'pasteImage', files}).
      function blobToBase64(blob) {
        return new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => {
            const result = typeof reader.result === 'string' ? reader.result : ''
            const comma = result.indexOf(',')
            resolve(comma >= 0 ? result.slice(comma + 1) : '')
          }
          reader.onerror = () => reject(reader.error || new Error('could not read the clipboard image'))
          reader.readAsDataURL(blob)
        })
      }

      function systemPasteFromClipboard() {
        const clipboard = window.navigator && window.navigator.clipboard
        const canRead = Boolean(clipboard && typeof clipboard.read === 'function')
        const canReadText = Boolean(clipboard && typeof clipboard.readText === 'function')
        if (!canRead && !canReadText) {
          sendSystem({ type: 'edit', action: 'paste' })
          return
        }
        const pasteText = () => {
          if (!canReadText) return
          clipboard.readText().then((text) => {
            const value = String(text || '')
            if (value) sendSystemInput({ kind: 'text', text: value })
          }).catch(() => {})
        }
        if (!canRead) {
          pasteText()
          return
        }
        clipboard.read().then(async (items) => {
          const images = []
          for (const item of items || []) {
            try {
              const types = Array.isArray(item.types) ? item.types : []
              const imageType = types.find((type) => /^image\/(png|jpeg|webp|gif)$/i.test(type))
              if (!imageType) continue
              const blob = await item.getType(imageType)
              if (blob) images.push({ blob, mime: imageType.toLowerCase() })
            } catch (error) {
              /* skip unreadable clipboard entries */
            }
          }
          if (images.length === 0) {
            pasteText()
            return
          }
          const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }
          const files = []
          for (let index = 0; index < Math.min(images.length, 5); index += 1) {
            const image = images[index]
            files.push({
              data: await blobToBase64(image.blob),
              mime: image.mime,
              name: 'paste-' + (index + 1) + '.' + (extension[image.mime] || 'png'),
            })
          }
          sendSystem({ type: 'pasteImage', files })
        }).catch(() => pasteText())
      }

      // Editing shortcuts must run inside the engine page, not as a synthetic
      // keypress: clipboard and undo are browser-level commands (a forwarded
      // raw key does nothing and Windows beeps).
      function systemEditAction(event) {
        const mac = /Mac|iPhone|iPad/.test(String(navigator.platform || ''))
        const modified = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey
        if (!modified || event.altKey) return ''
        // Only Undo/Redo take Shift; other combos with Shift stay native
        // (Cmd+Shift+A and friends otherwise fire the wrong editing command).
        if (event.shiftKey && String(event.key).toLowerCase() !== 'z') return ''
        const key = String(event.key || '').toLowerCase()
        if (key === 'c') return 'copy'
        if (key === 'x') return 'cut'
        if (key === 'v') return 'paste'
        if (key === 'a') return 'selectAll'
        if (key === 'z') return event.shiftKey ? 'redo' : 'undo'
        if (key === 'y') return 'redo'
        return ''
      }

      function onSystemKey(event, type) {
        dropSystemHighRes()
        if (!system || !systemReady) return
        if (event.isComposing || event.keyCode === 229) return
        // Bare modifier keys are not page input. Forwarding them as rawKeyDown
        // (plus preventDefault) makes macOS play the invalid-key beep when
        // Command/Control is pressed; the modifiers still travel on the next
        // real key event.
        if (event.key === 'Meta' || event.key === 'Control' || event.key === 'Alt' || event.key === 'Shift' || event.key === 'CapsLock') return
        const editAction = systemEditAction(event)
        if (editAction) {
          event.preventDefault()
          if (type === 'down') {
            if (editAction === 'paste') systemPasteFromClipboard()
            else sendSystem({ type: 'edit', action: editAction })
          }
          return
        }
        event.preventDefault()
        // The page owns the keyboard while the canvas has focus: keep the keystroke
        // from bubbling into DSH's own shortcuts (Escape closing a page preview
        // also opened a settings view from the shell).
        event.stopPropagation()
        sendSystemInput({ kind: 'key', type, code: event.code, key: event.key, vk: event.keyCode || 0, text: type === 'down' && event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey ? event.key : '', modifiers: systemModifiers(event) })
      }

      function onSystemImeKey(event, type) {
        if (event.isComposing || event.keyCode === 229) return
        onSystemKey(event, type)
      }

      function onSystemImeComposition(type, event) {
        if (!system || !systemReady) return
        dropSystemHighRes()
        if (type === 'start') systemComposing.current = true
        if (type === 'end') systemComposing.current = false
        const text = String(event?.data || '')
        sendSystemInput({ kind: 'ime', type, text, cursor: text.length })
        if (type === 'end' && systemIme.current) systemIme.current.value = ''
      }

      function onSystemImeInput(event) {
        if (!system || !systemReady || systemComposing.current) return
        dropSystemHighRes()
        const text = String(event.target?.value || '')
        if (!text) return
        sendSystemInput({ kind: 'text', text })
        event.target.value = ''
      }

      function onSystemPaste(event) {
        if (!system || !systemReady) return
        event.preventDefault()
        const text = event.clipboardData?.getData('text') || ''
        if (text) sendSystemInput({ kind: 'text', text })
      }

      function onSystemContextMenu(event) {
        if (!system || !systemReady) return
        event.preventDefault()
        const point = systemPoint(event)
        const tabId = activeTab?.id
        directCommand({ type: 'context', x: point.x, y: point.y }).then((result) => {
          if (typeof featureSystemContextMenu === 'function') featureSystemContextMenu({ context: result.context || result, x: point.x, y: point.y, tabId }, systemCanvas.current, handlersRef.current.surface)
        }).catch((error) => setAddressError(String(error?.message || error)))
      }

      function sendSystem(command, requestId) {
        if (directCanvas) {
          directCommand(command)
            .then((result) => { if (requestId && typeof featureSystemEvent === 'function') featureSystemEvent(requestId, result) })
            .catch((error) => {
              const message = String(error?.message || error)
              if (requestId && typeof featureSystemEvent === 'function') featureSystemEvent(requestId, { ok: false, error: message })
              else setSystemError(message)
            })
          return
        }
        const frame = systemFrame.current?.contentWindow
        if (frame) frame.postMessage({ source: 'dsh-browser-panel', type: 'command', command, requestId }, '*')
      }

      function requestSystem(command, timeoutMs = 8000) {
        if (directCanvas) return directCommand(command)
        return new Promise((resolve, reject) => {
          if (!system || !systemReady) {
            reject(new Error(featureText('系统浏览器尚未就绪', 'System browser is not ready')))
            return
          }
          systemRequestSeq.current += 1
          const requestId = 'panel-' + systemRequestSeq.current
          const timer = window.setTimeout(() => {
            systemRequests.current.delete(requestId)
            reject(new Error(featureText('系统浏览器响应超时', 'System browser timed out')))
          }, timeoutMs)
          systemRequests.current.set(requestId, { resolve: (value) => { window.clearTimeout(timer); resolve(value) }, reject: (error) => { window.clearTimeout(timer); reject(error) } })
          sendSystem(command, requestId)
        })
      }

      function syncSystem() {
        sendSystem({ type: 'sync' })
        sendSystem({ type: 'visibility', visible: systemVisible })
      }

      function fallBackFromSystem(message) {
        setFallback({ settings: engineSettings, message })
        setEngineSettings({ ...engineSettings, mode: 'webview' })
        saveEngineSettings({ ...engineSettings, mode: 'webview' })
        setSystemReady(false)
        setAddressError('')
      }

      React.useEffect(() => {
        if (!system) return
        function receive(event) {
          const frame = systemFrame.current?.contentWindow
          const data = event.data
          if (!frame || event.source !== frame || data?.source !== 'dsh-browser-viewer') return
          const origin = window.location.origin
          if (origin !== 'null' && event.origin !== origin) return
          if (data.state && Array.isArray(data.state.tabs)) setSystemState(data.state)
          if (data.type === 'ready') {
            setSystemReady(true)
            setSystemError('')
          } else if (data.type === 'error') {
            if (data.fatal) fallBackFromSystem(data.message)
            else if (data.recovering) {
              setSystemReady(false)
              setSystemError(data.message || '')
            } else {
              focusNewTab.current = false
              setAddressError(data.message || translate('blocked'))
            }
          } else if (data.type === 'contextmenu' && typeof featureSystemContextMenu === 'function') {
            featureSystemContextMenu(data, systemFrame.current, handlersRef.current.surface)
          } else if (data.type === 'event' && typeof featureSystemEvent === 'function') {
            featureSystemEvent(data.event, data.payload)
          } else if (data.type === 'result') {
            const pending = systemRequests.current.get(data.requestId)
            if (pending) {
              systemRequests.current.delete(data.requestId)
              if (data.result && data.result.ok === false) pending.reject(new Error(data.result.error || featureText('操作失败', 'Action failed')))
              else pending.resolve(data.result || {})
            }
            if (typeof featureSystemEvent === 'function') featureSystemEvent(data.requestId, data.result)
          }
        }
        window.addEventListener('message', receive)
        return () => window.removeEventListener('message', receive)
      }, [system, engineSettings])

      React.useEffect(() => {
        if (!systemReady) {
          systemReadyRef.current = false
          systemLastResize.current = ''
        }
      }, [systemReady])

      React.useEffect(() => {
        if (!system || !directCanvas) return undefined
        const query = directQuery()
        const controller = new AbortController()
        if (systemCanvas.current) systemCanvas.current.dataset.direct = 'connecting'
        const handle = (type, payload) => {
          if (systemCanvas.current) systemCanvas.current.dataset.direct = type
          if (type === 'state') {
            if (payload && Array.isArray(payload.tabs)) {
              // Which tab appeared, and when: the only trace when Chrome opens an
              // internal page (chrome://settings/...) by itself.
              const key = payload.tabs.map((tab) => tab.id + '=' + (tab.url || '')).join('|')
              if (key !== systemTabsKey.current) {
                systemTabsKey.current = key
                clientLog('tabs', { tabs: payload.tabs.map((tab) => String(tab.url || '').slice(0, 90)) })
              }
              // Doubao (and other ByteDance SPAs) bounce a signed-out session to a
              // "?from_logout=1" dead end where the guest page cannot do anything.
              // The banner is only a hint, so clean the active tab automatically —
              // once per tab URL, so a site that keeps redirecting cannot loop.
              const activeLogoutTab = payload.tabs.find((tab) => tab.id === payload.activeId)
              if (activeLogoutTab && !activeLogoutTab.loading && hasLogoutMarker(activeLogoutTab.url)) {
                const cleaned = systemLogoutCleaned.current
                const marker = activeLogoutTab.id + '|' + String(activeLogoutTab.url)
                if (!cleaned.has(marker)) {
                  cleaned.add(marker)
                  clientLog('auto clean logout marker', { url: String(activeLogoutTab.url).slice(0, 90) })
                  sendSystem({ type: 'open', url: stripLogoutMarker(activeLogoutTab.url) })
                }
              }
              // The engine reports the viewport it actually renders at (after its
              // own clamping): always trust it over what we asked for.
              if (payload.viewport && Number(payload.viewport.width) > 0 && Number(payload.viewport.height) > 0) {
                const reported = { width: Math.round(Number(payload.viewport.width)), height: Math.round(Number(payload.viewport.height)) }
                systemViewportCss.current = reported
                // The engine is the source of truth for its own viewport. When it
                // does not match the panel box (a resize the dedupe swallowed, a
                // clamped size, a restored session), ask for the right one again.
                const activeCanvas = systemCanvas.current
                if (activeCanvas) {
                  const box = activeCanvas.getBoundingClientRect()
                  const wantedWidth = Math.max(320, Math.round(box.width))
                  const wantedHeight = Math.max(240, Math.round(box.height))
                  const off = Math.abs(reported.width - wantedWidth) > 2 || Math.abs(reported.height - wantedHeight) > 2
                  if (!off) {
                    systemFitRetries.current = 0
                  } else if (systemFitRetries.current < 4) {
                    systemFitRetries.current += 1
                    systemLastResize.current = ''
                    window.requestAnimationFrame(() => systemFitRef.current?.())
                  }
                }
              }
              setSystemState(payload)
            }
            if (payload?.exited) setSystemError(featureText('浏览器已退出', 'Browser exited'))
            else setSystemError('')
          } else if (type === 'frame') {
            systemPaintRef.current?.(payload)
          } else if (typeof featureSystemEvent === 'function') {
            featureSystemEvent(type, payload)
            if (type === 'exit') setSystemError(featureText('浏览器已退出', 'Browser exited'))
          }
        }
        async function connect() {
          for (;;) {
            if (controller.signal.aborted) return
            try {
            const response = await window.fetch('/api/dsh-web-browser/events' + (query.size ? '?' + query.toString() : ''), {
              signal: controller.signal,
              headers: { accept: 'text/event-stream' },
            })
            if (!response.ok || !response.body) {
              // Show the Host's reason (browser not found, engine failed, ...)
              // instead of a generic message the user cannot act on.
              const detail = await response.json().catch(() => null)
              throw new Error(detail?.error || '页面暂时无法连接，请重试')
            }
            clientLog('events open', { browserPath: engineSettings.browserPath, retryCount })
            const reader = response.body.getReader()
            const decoder = new TextDecoder()
            let buffer = ''
            for (;;) {
              const { done, value } = await reader.read()
              if (done) break
              buffer += decoder.decode(value, { stream: true })
              let end
              while ((end = buffer.indexOf('\n\n')) >= 0) {
                const chunk = buffer.slice(0, end)
                buffer = buffer.slice(end + 2)
                if (!chunk || chunk.startsWith(':')) continue
                let eventName = ''
                let data = ''
                for (const line of chunk.split('\n')) {
                  if (line.startsWith('event: ')) eventName = line.slice(7).trim()
                  else if (line.startsWith('data: ')) data += (data ? '\n' : '') + line.slice(6)
                }
                if (!eventName || !data) continue
                try { handle(eventName, JSON.parse(data)) } catch (error) { /* ignore malformed event */ }
              }
            }
              if (!controller.signal.aborted) setSystemError(featureText('系统浏览器连接已断开', 'System browser disconnected'))
            } catch (error) {
              if (systemCanvas.current) systemCanvas.current.dataset.directError = String(error?.message || error)
              if (!controller.signal.aborted) {
                clientLog('events error', { message: String(error?.message || error) })
                setSystemReady(false)
                setSystemError(String(error?.message || error))
              }
            }
            if (!controller.signal.aborted) await new Promise((resolve) => window.setTimeout(resolve, 450))
          }
        }
        void connect()
        return () => controller.abort()
      }, [system, directCanvas, engineSettings.browserPath, retryCount])

      React.useEffect(() => {
        if (!system || !directCanvas) return undefined
        const canvas = systemCanvas.current
        if (!canvas) return undefined
        let disposed = false
        const fit = () => {
          if (disposed) return
          const rect = canvas.getBoundingClientRect()
          const width = Math.max(320, Math.round(rect.width))
          const height = Math.max(240, Math.round(rect.height))
          // Match what a freshly opened browser looks like: render at the display
          // scale (capped at 2x) instead of dropping resolution while the pointer
          // moves. A hard pixel cap keeps huge windows decodable.
          const maxPixels = 9000000
          const scale = Math.min(window.devicePixelRatio || 1, 2)
          const dpr = Math.max(1, Math.min(scale, Math.sqrt(maxPixels / (width * height))))
          const key = width + 'x' + height + '@' + dpr
          if (key === systemLastResize.current) return
          directCommand({ type: 'resize', width, height, dpr }).then(() => {
            systemLastResize.current = key
            systemViewportCss.current = { width, height }
          }).catch((error) => {
            systemLastResize.current = ''
            if (!disposed) setSystemError(String(error?.message || error))
          })
        }
        systemFitRef.current = fit
        fit()
        // Dragging the window fires the observer on every frame; resizing the
        // engine that often lags behind and left the page stretched. Wait until
        // the box settles, then sync once.
        let fitTimer = 0
        const scheduleFit = () => {
          if (fitTimer) window.clearTimeout(fitTimer)
          fitTimer = window.setTimeout(() => { fitTimer = 0; fit() }, 120)
        }
        const observer = new ResizeObserver(scheduleFit)
        observer.observe(canvas)
        return () => {
          disposed = true
          observer.disconnect()
          if (fitTimer) window.clearTimeout(fitTimer)
        }
      }, [system, directCanvas, engineSettings.browserPath, retryCount, activeId, systemReady])

      React.useEffect(() => {
        if (!system || directCanvas || systemReady) return undefined
        const timer = window.setTimeout(() => {
          if (!systemReady) setViewerEpoch((value) => value + 1)
        }, 2500)
        return () => window.clearTimeout(timer)
      }, [system, directCanvas, systemReady, viewerEpoch])

      // Editing shortcuts are captured at document level (like the reference
      // chrome panel): the canvas may lose focus after clicking a toolbar item,
      // and a focused-element handler would then miss Cmd/Ctrl+C and friends.
      React.useEffect(() => {
        if (!system || !directCanvas || !systemReady) return undefined
        const onDocumentKey = (event) => {
          if (event.defaultPrevented || event.isComposing || event.repeat) return
          if (!document.hasFocus()) return
          const target = event.target
          const tag = String(target?.tagName || '').toLowerCase()
          const isField = tag === 'input' || tag === 'textarea' || target?.isContentEditable
          if (isField) return
          const action = systemEditAction(event)
          if (!action) return
          event.preventDefault()
          event.stopPropagation()
          if (event.type === 'keydown') {
            if (action === 'paste') systemPasteFromClipboard()
            else sendSystem({ type: 'edit', action })
          }
        }
        document.addEventListener('keydown', onDocumentKey, true)
        return () => document.removeEventListener('keydown', onDocumentKey, true)
      }, [system, directCanvas, systemReady])

      React.useEffect(() => {
        if (!system || systemReady) return undefined
        let stopped = false
        let timer
        // A slow first start (large profile, many tabs) must not silently switch
        // the user to the built-in engine: ask the Host whether it is still
        // starting before giving up.
        async function checkTimeout() {
          if (stopped) return
          const frame = directCanvas ? systemCanvas.current : systemFrame.current
          if (document.visibilityState === 'hidden' || !frame?.clientWidth || !frame.clientHeight) {
            timer = window.setTimeout(checkTimeout, 1000)
            return
          }
          try {
            const response = await window.fetch('/api/dsh-web-browser/health')
            const data = await response.json()
            if (!stopped && data && (data.ok === true || data.code === 'engine_starting')) {
              timer = window.setTimeout(checkTimeout, 8000)
              return
            }
          } catch (error) {
            /* Host unreachable: fall through to the fallback */
          }
          if (!stopped) fallBackFromSystem(systemError)
        }
        timer = window.setTimeout(checkTimeout, 25000)
        return () => {
          stopped = true
          window.clearTimeout(timer)
        }
      }, [system, systemReady, engineSettings, retryCount])

      React.useEffect(() => {
        if (system) sendSystem({ type: 'visibility', visible: systemVisible })
      }, [system, systemVisible])

      React.useEffect(() => {
        if (!systemReady || !system || !activeTab?.url || activeTab.loading) return
        const key = activeTab.id + '\n' + activeTab.url
        if (lastSystemVisit.current === key) return
        lastSystemVisit.current = key
        if (typeof featureSystemVisit === 'function') featureSystemVisit({ ...activeTab, tabId: activeTab.id })
      }, [system, systemReady, activeTab?.id, activeTab?.url, activeTab?.loading])

      React.useEffect(() => {
        savePersisted(state)
      }, [state])

      React.useEffect(() => {
        const key = engineMode + ':' + (activeId || '')
        const changedTab = addressTab.current !== key
        addressTab.current = key
        if (changedTab || !addressFocused.current) setAddress(activeTab?.url || '')
        if (changedTab && activeId && focusNewTab.current) {
          focusNewTab.current = false
          addressRef.current?.focus()
        }
      }, [activeId, activeTab?.url, engineMode])

      React.useEffect(() => {
        if (system || !activeTab?.url) return
        const container = containers.current.get(activeTab.id)
        if (!container) return
        const engine = engineRef.current
        if (!engine) return
        if (!engine.has(activeTab.id) && !engine.hasPending(activeTab.id)) {
          engine.navigate(activeTab.id, container, activeTab.url)
        }
      }, [system, state.tabs, state.activeId])

      React.useEffect(() => {
        return () => {
          if (engineRef.current) engineRef.current.destroyAll()
          engineRef.current = null
        }
      }, [])

      function registerContainer(tabId, element) {
        if (element) containers.current.set(tabId, element)
        else containers.current.delete(tabId)
      }

      // The engine runs a real Chrome/Edge binary. On macOS LaunchServices hands
      // an "open this URL" request to the running app instance, which is the
      // plugin's engine — so links clicked elsewhere land in the panel instead of
      // the user's browser. Only a separate app bundle (the dedicated build)
      // avoids that, so warn once when a system browser is selected.
      const systemBrowserWarningShown = React.useRef(false)

      function warnSystemBrowserEngine(browserPath) {
        const target = String(browserPath || '')
        if (!target || /Chrome for Testing/i.test(target)) return
        if (systemBrowserWarningShown.current) return
        systemBrowserWarningShown.current = true
        showToast(
          featureText(
            '已切换到本机浏览器：系统里点击的网页链接可能会由插件的浏览器接走（同一个应用实例）。需要完全互不干扰，请改用「独立 Chromium」。',
            'Local browser selected: links opened elsewhere may be taken over by the plugin browser (same app instance). Use the dedicated Chromium for full isolation.',
          ),
        )
      }

      function showToast(message) {
        const text = String(message || '')
        if (!text) return
        setToast(text)
        if (toastTimer.current) window.clearTimeout(toastTimer.current)
        toastTimer.current = window.setTimeout(() => setToast(''), 5000)
      }

      function openUrl(url) {
        if (!activeTab) return
        let normalized
        try {
          normalized = resolveAddress(url, translate)
        } catch (error) {
          setAddressError(error?.message || translate('invalid'))
          return
        }
        if (!normalized) return
        normalized = stripLogoutMarker(normalized)
        setAddressError('')
        setView(null)
        if (system) {
          if (systemReady) sendSystem({ type: 'open', url: normalized })
          return
        }
        updateTab(activeTab.id, { url: normalized, title: '', loading: true, error: '' })
        setAddress(normalized)
        addressFocused.current = false
        const container = containers.current.get(activeTab.id)
        const engine = engineRef.current
        if (engine && container) engine.navigate(activeTab.id, container, normalized)
      }

      function submitAddress(event) {
        event.preventDefault()
        const input = addressRef.current
        const text = input?.value || address
        input?.blur()
        openUrl(text)
      }

      function handleAddressFocus() {
        addressFocused.current = true
      }

      function handleAddressBlur(event) {
        if (event.currentTarget.contains(event.relatedTarget)) return
        addressFocused.current = false
        setAddress(activeTab?.url || '')
      }

      function closeBookmarks(restoreFocus = false) {
        setBookmarksOpen(false)
        if (restoreFocus) {
          var toggle = document.querySelector('.dbp-bookmarksToggle')
          if (toggle) toggle.focus()
        }
      }

      function closeBrowserMenu(restoreFocus = false) {
        setMenuOpen(false)
        if (restoreFocus) menuButton.current?.focus()
      }

      React.useEffect(() => {
        if (!siteInfoOpen) return
        loadSiteInfo()
        function dismissSite(event) {
          var panel = document.querySelector('.dbp-sitePanel')
          var button = document.querySelector('.dbp-siteButton')
          if (panel && !panel.contains(event.target) && button && !button.contains(event.target)) setSiteInfoOpen(false)
        }
        document.addEventListener('pointerdown', dismissSite, true)
        return () => {
          siteLoadSequence.current += 1
          document.removeEventListener('pointerdown', dismissSite, true)
        }
      }, [siteInfoOpen, activeId, activeTab?.url, system, systemReady])

      React.useEffect(() => {
        if (!bookmarksOpen) return
        function dismissBookmarks(event) {
          var anchor = document.querySelector('.dbp-bookmarksAnchor')
          if (anchor && !anchor.contains(event.target)) closeBookmarks()
        }
        document.addEventListener('pointerdown', dismissBookmarks, true)
        return () => document.removeEventListener('pointerdown', dismissBookmarks, true)
      }, [bookmarksOpen])

      React.useEffect(() => {
        if (!menuOpen) return
        menuPanel.current?.querySelector('button:not(:disabled)')?.focus()
        function dismissOutside(event) {
          if (!menuPanel.current?.contains(event.target) && !menuButton.current?.contains(event.target)) {
            closeBrowserMenu()
          }
        }
        document.addEventListener('pointerdown', dismissOutside, true)
        return () => document.removeEventListener('pointerdown', dismissOutside, true)
      }, [menuOpen])

      function handleMenuKey(event) {
        if (event.key === 'Escape') {
          event.stopPropagation()
          closeBrowserMenu(true)
          return
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
        const items = Array.from(menuPanel.current.querySelectorAll('button:not(:disabled)'))
        const index = items.indexOf(document.activeElement)
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
        event.preventDefault()
        items[next]?.focus()
      }

      // A live bounce lands the tab on `?from_logout=...`; re-open the stripped URL
      // (same history entry, clean address) without touching other query params.
      function reopenCleanAddress() {
        if (!activeTab) return
        const clean = stripLogoutMarker(activeTab.url)
        if (!clean) return
        openUrl(clean)
      }

      // Hand the page to the OS default browser (not necessarily Chrome). The Host
      // spawns the platform opener; window.open is only a fallback for the Web UI.
      function openExternal() {
        const url = activeTab?.url
        if (!/^https?:\/\//i.test(url || '')) return
        const fallback = () => {
          try {
            window.open(url, '_blank', 'noopener,noreferrer')
          } catch (error) {
            /* main process may deny; nothing else to do */
          }
        }
        window.fetch('/api/dsh-web-browser/open-external', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ url }),
        }).then((response) => response.json().catch(() => null)).then((data) => {
          if (data && data.ok === true) {
            setSystemError('')
            return
          }
          const message = data && data.error ? String(data.error) : featureText('浏览器没有打开，已尝试用页面方式打开', 'Could not open the browser; tried the in-page route')
          setAddressError(message)
          fallback()
        }).catch((error) => {
          setAddressError(String(error?.message || error))
          fallback()
        })
      }

      function closeTab(tabId) {
        if (tabId.startsWith('library:')) {
          const kind = tabId.slice('library:'.length)
          setUtilityTabs((items) => items.filter((item) => item !== kind))
          if (view === kind) setView(null)
          return
        }
        setAddressError('')
        if (system) {
          if (systemReady) sendSystem({ type: 'closeTab', id: tabId })
          return
        }
        const engine = engineRef.current
        if (engine) engine.destroy(tabId)
        setState((prev) => {
          const rest = prev.tabs.filter((item) => item.id !== tabId)
          if (rest.length === 0) {
            const fresh = blankTab()
            return { tabs: [fresh], activeId: fresh.id }
          }
          let activeId = prev.activeId
          if (tabId === prev.activeId) {
            const index = Math.max(0, prev.tabs.findIndex((item) => item.id === tabId) - 1)
            activeId = rest[Math.min(index, rest.length - 1)].id
          }
          return { tabs: rest, activeId }
        })
      }

      function selectTab(tabId) {
        if (tabId.startsWith('library:')) {
          setView(tabId.slice('library:'.length))
          return
        }
        setAddressError('')
        setView(null)
        if (system) {
          if (systemReady) sendSystem({ type: 'activateTab', id: tabId })
          return
        }
        setState((prev) => ({ tabs: prev.tabs, activeId: tabId }))
      }

      function reloadActive() {
        if (!activeTab) return
        setAddressError('')
        if (system) {
          if (systemReady) sendSystem({ type: 'reload' })
          return
        }
        const engine = engineRef.current
        if (engine) {
          engine.reload(activeTab.id)
        } else {
          setReloadKey((value) => value + 1)
        }
      }

      function stopActive() {
        if (system && systemReady) sendSystem({ type: 'stop' })
        else if (engineRef.current && activeTab) engineRef.current.stop(activeTab.id)
      }

      function go(direction) {
        setView(null)
        setAddressError('')
        if (system) {
          if (systemReady) sendSystem({ type: direction < 0 ? 'back' : 'forward' })
          return
        }
        if (!engineRef.current || !activeTab) return
        if (direction < 0) engineRef.current.goBack(activeTab.id)
        else engineRef.current.goForward(activeTab.id)
      }

      function retry() {
        if (!activeTab) return
        updateTab(activeTab.id, { error: '', loading: true })
        const container = containers.current.get(activeTab.id)
        const engine = engineRef.current
        if (engine && container && activeTab.url) engine.navigate(activeTab.id, container, activeTab.url)
        else setReloadKey((value) => value + 1)
      }

      function setEngineMode(mode, options = {}) {
        const next = mode === 'system' && bridgeRef.current ? 'system' : 'webview'
        const settings = {
          mode: next,
          browser: options.browser || engineSettings.browser || 'auto',
          browserPath: options.browserPath ?? engineSettings.browserPath ?? '',
        }
        if (!options.retry && next === engineMode && settings.browserPath === engineSettings.browserPath) return
        clientLog('engine mode', { from: engineMode, to: next, browserPath: settings.browserPath })
        if (next === 'system') warnSystemBrowserEngine(settings.browserPath)
        if (next === 'system') {
          engineRef.current?.destroyAll()
          engineRef.current = null
        }
        setView(null)
        addressFocused.current = false
        focusNewTab.current = false
        setSystemState(null)
        setSystemReady(false)
        setSystemError('')
        setAddressError('')
        setFallback(null)
        setRetryCount((count) => options.retry ? count + 1 : 0)
        saveEngineSettings(settings)
        setEngineSettings(settings)
      }

      function showHome() {
        const url = featureHomeProvider?.()
        if (url) openUrl(url)
        else showStart()
      }

      function openSiteInfo() {
        setSiteInfoOpen((open) => !open)
      }

      function loadSiteInfo() {
        const raw = String(activeTab?.url || '')
        let parsed = null
        try { parsed = raw ? new URL(raw) : null } catch { parsed = null }
        const origin = parsed ? parsed.origin : ''
        const protocol = parsed ? parsed.protocol.replace(':', '') : ''
        const seq = ++siteLoadSequence.current
        const httpPage = protocol === 'http' || protocol === 'https'
        const base = { origin, protocol, secure: protocol === 'https', available: Boolean(httpPage && system && systemReady), loading: Boolean(httpPage && system && systemReady), cert: null, permissions: null, error: '', certError: '' }
        setSiteInfo(base)
        if (!base.available) return
        Promise.all([
          base.secure ? requestSystem({ type: 'certificate', origin }).catch((error) => ({ error: error.message })) : null,
          requestSystem({ type: 'permissions', action: 'get', origin }).catch((error) => ({ error: error.message })),
        ]).then(([cert, permissions]) => {
          if (seq !== siteLoadSequence.current) return
          setSiteInfo((current) => current ? {
            ...current,
            loading: false,
            cert: cert && !cert.error && cert.host !== undefined ? cert : null,
            permissions: permissions && permissions.permissions ? permissions.permissions : null,
            error: permissions?.error || '',
            certError: cert?.error || '',
          } : current)
        })
      }

      function setSitePermission(name, setting) {
        if (!siteInfo?.available || siteInfo.loading) return
        const { origin } = siteInfo
        const seq = siteLoadSequence.current
        setSiteInfo((current) => ({ ...current, loading: true, error: '' }))
        requestSystem({ type: 'permissions', action: 'set', name, setting, origin })
          .then(() => { if (seq === siteLoadSequence.current) loadSiteInfo() })
          .catch((error) => {
            if (seq === siteLoadSequence.current) setSiteInfo((current) => ({ ...current, loading: false, error: error.message }))
          })
      }

      function showStart() {
        setView(null)
        setAddressError('')
        if (system) {
          if (systemReady) sendSystem({ type: 'open', url: 'about:blank' })
        } else if (activeTab) {
          engineRef.current?.destroy(activeTab.id)
          updateTab(activeTab.id, { url: '', title: '', loading: false, error: '' })
        }
      }

      const surface = {
        t: translate,
        tabs,
        activeTab,
        activeId,
        address,
        setAddress,
        openUrl,
        openExternal,
        addTab,
        closeTab,
        selectTab,
        updateTab,
        view,
        setView,
        builtin: !!engineRef.current,
        engine: engineRef.current,
        bridge: bridgeRef.current,
        engineMode,
        engineSettings,
        systemAvailable: !!bridgeRef.current,
        fallback,
        setEngineMode,
        showStart,
        showHome,
        sendSystem,
        requestSystem,
        systemState,
        systemReady,
        showToast,
        refreshStart: () => setStartBump((value) => value + 1),
      }
      handlersRef.current.surface = surface

      const builtin = !!engineRef.current
      const currentUrl = view ? '' : activeTab?.url || ''

      const systemQuery = new URLSearchParams({ embedded: '1' })
      if (engineSettings.browserPath) systemQuery.set('browser', engineSettings.browserPath)
      if (retryCount) systemQuery.set('retry', '1')
      const engineLabel = system
        ? systemState?.chromeVersion || featureText('系统浏览器', 'System browser')
        : builtin ? translate('engineBuiltin') : featureText('网页兼容模式', 'Web compatibility mode')
      const systemPending = system && !systemReady

      return h(
        'div',
        { className: 'dbp-root' },
        [
          h('style', { key: 'style' }, CSS + '\n' + featureCss.join('\n')),
          h('div', { key: 'tabBar', className: 'dbp-tabBar', 'data-overflow': tabOverflow }, [
            h('div', {
              key: 'tabs', ref: tabStrip, className: 'dbp-tabs', role: 'tablist',
              'aria-label': featureText('浏览器标签页', 'Browser tabs'),
              onKeyDown: (event) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || tabs.length === 0) return
                event.preventDefault()
                const index = Math.max(0, tabs.findIndex((tab) => tab.id === selectedTabId))
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
                  : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
                selectTab(tabs[next].id)
                event.currentTarget.querySelector('[data-tab-id="' + tabs[next].id + '"]')?.focus()
              },
            },
              tabs.map((tab) => {
                const label = tab.title || tab.url || translate('newTab')
                const selected = tab.id === selectedTabId
                return h('div', { key: tab.id, className: 'dbp-tab', role: 'presentation', 'data-active': selected ? 'true' : 'false' }, [
                  h('button', {
                    key: 'select',
                    type: 'button',
                    className: 'dbp-tabTitle',
                    'data-tab-id': tab.id,
                    title: label,
                    role: 'tab',
                    'aria-selected': selected,
                    tabIndex: selected ? 0 : -1,
                    disabled: systemPending,
                    onClick: () => selectTab(tab.id),
                  }, [
                    h('span', { key: 'site', className: 'dbp-tabSite', 'aria-hidden': true }, [
                      icon(tab.kind === 'history' ? 'history' : tab.kind === 'downloads' ? 'download' : 'globe'),
                      /^(?:https?:\/\/|data:image\/)/i.test(tab.favicon || '')
                        ? h('img', { key: tab.favicon, src: tab.favicon, alt: '', referrerPolicy: 'no-referrer', onError: (event) => { event.currentTarget.hidden = true } })
                        : null,
                    ]),
                    h('span', { key: 'text', className: 'dbp-tabText' }, label),
                  ]),
                  h('button', {
                    key: 'close',
                    type: 'button',
                    className: 'dbp-tabClose',
                    title: translate('closeTab'),
                    'aria-label': translate('closeTab') + ' · ' + label,
                    disabled: systemPending,
                    onClick: () => closeTab(tab.id),
                  }, icon('close')),
                ])
              }),
            ),
            // The two controls sit outside the scroll port, so a scrolled tab can
            // never slide underneath them (that caused the ghosting).
            h('div', { key: 'tab-actions', className: 'dbp-tabActions' }, [
              tabOverflow ? h('button', {
                key: 'more-tabs',
                type: 'button',
                className: 'dbp-tabMore',
                title: featureText('更多已打开的标签', 'More open tabs'),
                'aria-label': featureText('更多已打开的标签', 'More open tabs'),
                'aria-expanded': tabsMoreOpen,
                onPointerDown: (event) => event.stopPropagation(),
                onClick: () => setTabsMoreOpen((open) => !open),
              }, icon('chevronDown')) : null,
              h('button', {
                key: 'add',
                type: 'button',
                className: 'dbp-tabAdd',
                title: translate('newTab'),
                'aria-label': translate('newTab'),
                disabled: systemPending,
                onClick: () => addTab(''),
              }, icon('plus')),
            ]),
            tabOverflow && tabsMoreOpen ? h('div', {
              key: 'more-panel',
              className: 'dbp-tabsMore',
              role: 'menu',
              'aria-label': featureText('更多已打开的标签', 'More open tabs'),
              onPointerDown: (event) => event.stopPropagation(),
            }, tabs.map((tab) => {
              const label = tab.title || tab.url || translate('newTab')
              const selected = tab.id === selectedTabId
              return h('button', {
                key: 'more-' + tab.id,
                type: 'button',
                role: 'menuitem',
                className: 'dbp-tabsMoreItem',
                'data-active': selected ? 'true' : 'false',
                title: label,
                onClick: () => {
                  selectTab(tab.id)
                  setTabsMoreOpen(false)
                },
              }, [
                h('span', { key: 'icon', className: 'dbp-tabsMoreIcon', 'aria-hidden': true }, icon(tab.kind === 'history' ? 'history' : tab.kind === 'downloads' ? 'download' : 'globe')),
                h('span', { key: 'text', className: 'dbp-tabsMoreText' }, label),
              ])
            })) : null,
          ]),
          h(
            'div',
            { key: 'toolbar', className: 'dbp-toolbar' },
            [
              h('button', {
                key: 'back',
                type: 'button',
                className: 'dbp-tool',
                title: translate('back'),
                'aria-label': translate('back'),
                onClick: () => go(-1),
                disabled: system ? !systemReady || !systemState?.canGoBack : !builtin,
              }, icon('back')),
              h('button', {
                key: 'forward',
                type: 'button',
                className: 'dbp-tool',
                title: translate('forward'),
                'aria-label': translate('forward'),
                onClick: () => go(1),
                disabled: system ? !systemReady || !systemState?.canGoForward : !builtin,
              }, icon('forward')),
              h('button', {
                key: 'reload',
                type: 'button',
                className: 'dbp-tool',
                title: activeTab && activeTab.loading ? translate('stop') : translate('reload'),
                'aria-label': activeTab && activeTab.loading ? translate('stop') : translate('reload'),
                onClick: activeTab?.loading ? stopActive : reloadActive,
                disabled: systemPending || !currentUrl,
              }, activeTab && activeTab.loading ? icon('stop') : icon('reload')),
              h('button', {
                key: 'home', type: 'button', className: 'dbp-tool',
                title: featureText('主页', 'Home'), 'aria-label': featureText('主页', 'Home'),
                onClick: showHome, disabled: systemPending,
              }, icon('home')),
              h('form', {
                key: 'addressForm',
                className: 'dbp-addressWrap',
                'data-mode': 'page',
                onSubmit: submitAddress,
                onFocus: handleAddressFocus,
                onBlur: handleAddressBlur,
              }, [
                h('button', {
                  key: 'site', ref: siteToggle, type: 'button', className: 'dbp-siteButton', disabled: Boolean(view),
                  title: featureText('站点信息', 'Site information'),
                  'aria-label': featureText('站点信息', 'Site information'),
                  'aria-expanded': siteInfoOpen,
                  onClick: openSiteInfo,
                }, icon(currentUrl && /^https:/i.test(currentUrl) ? 'lock' : currentUrl ? 'globe' : 'search')),
                h('input', {
                  key: 'input',
                  ref: addressRef,
                  className: 'dbp-address',
                  type: 'text',
                  value: view ? '' : address,
                  placeholder: view ? tabs.find((tab) => tab.id === selectedTabId)?.title : translate('address'),
                  spellCheck: false,
                  autoComplete: 'off',
                  onChange: (event) => {
                    setAddress(event.target.value)
                    setAddressError('')
                  },
                  disabled: systemPending || Boolean(view),
                  'aria-invalid': addressError ? 'true' : undefined,
                  'aria-label': translate('address'),
                }),
                h('button', { key: 'go', type: 'submit', className: 'dbp-tool dbp-go', disabled: systemPending || !address.trim(),
                  title: translate('go'), 'aria-label': translate('go') }, icon('forward')),
                ...featureAddressActions.map((component, index) => h(component, { key: 'address-action-' + index, surface })),
              ]),
              siteInfoOpen ? h('div', { key: 'sitePanel', className: 'dbp-sitePanel', role: 'dialog', 'aria-label': featureText('站点信息', 'Site information'),
                onKeyDown: (event) => { if (event.key === 'Escape') { event.stopPropagation(); setSiteInfoOpen(false); siteToggle.current?.focus() } },
              }, [
                h('div', { key: 'head', className: 'dbp-siteHead' }, [
                  h('strong', { key: 'title' }, siteInfo?.secure ? featureText('HTTPS 站点', 'HTTPS site') : featureText('站点信息', 'Site information')),
                  h('button', { key: 'close', type: 'button', className: 'dbp-siteClose', 'aria-label': featureText('关闭', 'Close'), autoFocus: true, onClick: () => { setSiteInfoOpen(false); siteToggle.current?.focus() } }, icon('close')),
                ]),
                h('div', { key: 'origin', className: 'dbp-siteOrigin', title: siteInfo?.origin || currentUrl }, siteInfo?.origin || currentUrl || featureText('内部页面', 'Internal page')),
                siteInfo?.loading ? h('div', { key: 'loading', className: 'dbp-siteMuted' }, featureText('正在读取证书和站点权限…', 'Reading certificate and site permissions…')) : null,
                siteInfo?.error ? h('div', { key: 'error', className: 'dbp-siteError', role: 'alert' }, siteInfo.error) : null,
                h('div', { key: 'cert', className: 'dbp-siteSection' }, [
                  h('div', { key: 'title', className: 'dbp-siteSectionTitle' }, featureText('TLS 证书', 'TLS certificate')),
                  !siteInfo?.cert ? h('div', { key: 'none', className: 'dbp-siteMuted' }, siteInfo?.certError || featureText('独立 Chromium 的 HTTPS 页面可查看证书。', 'Certificate details are available for HTTPS pages in dedicated Chromium.')) : [
                    h('div', { key: 'trust', className: 'dbp-siteRow' }, [featureText('系统 TLS 验证', 'System TLS validation'), h('span', null, siteInfo.cert.authorized ? featureText('受信任', 'Trusted') : featureText('未受信任', 'Untrusted'))]),
                    h('div', { key: 'host', className: 'dbp-siteRow' }, [featureText('站点', 'Host'), h('span', null, siteInfo.cert.host || siteInfo.origin)]),
                    h('div', { key: 'subject', className: 'dbp-siteRow' }, [featureText('主体', 'Subject'), h('span', null, siteInfo.cert.subject?.CN || '—')]),
                    h('div', { key: 'issuer', className: 'dbp-siteRow' }, [featureText('颁发者', 'Issuer'), h('span', null, siteInfo.cert.issuer?.O || siteInfo.cert.issuer?.CN || '—')]),
                    h('div', { key: 'valid', className: 'dbp-siteRow' }, [featureText('有效期', 'Validity'), h('span', null, (siteInfo.cert.validFrom || '—') + ' → ' + (siteInfo.cert.validTo || '—'))]),
                    siteInfo.cert.fingerprint256 || siteInfo.cert.fingerprint ? h('div', { key: 'fp', className: 'dbp-siteRow dbp-siteFingerprint' }, [featureText('SHA-256', 'SHA-256'), h('code', null, siteInfo.cert.fingerprint256 || siteInfo.cert.fingerprint)]) : null,
                  ],
                ]),
                h('div', { key: 'perms', className: 'dbp-siteSection' }, [
                  h('div', { key: 'head', className: 'dbp-siteSectionTitle' }, [
                    h('span', { key: 't' }, featureText('站点权限', 'Site permissions')),
                    siteInfo?.available ? h('button', { key: 'refresh', type: 'button', className: 'dbp-siteAction', disabled: siteInfo.loading, onClick: loadSiteInfo }, featureText('刷新', 'Refresh')) : null,
                  ]),
                  !siteInfo?.available ? h('div', { key: 'unavailable', className: 'dbp-siteMuted' }, featureText('请在独立 Chromium 中打开网页以管理站点权限。', 'Open a web page in dedicated Chromium to manage its permissions.')) : null,
                  ...(!siteInfo?.available ? [] : SITE_PERMISSIONS).map((permission) => {
                    const state = siteInfo.permissions?.[permission.name] || 'unknown'
                    const label = featureText(permission.label, permission.en)
                    const choices = { granted: featureText('允许', 'Allow'), denied: featureText('禁止', 'Block'), prompt: featureText('询问', 'Ask') }
                    return h('div', { key: permission.name, className: 'dbp-sitePerm' }, [
                      h('span', { key: 'name' }, label),
                      h('select', { key: 'setting', className: 'dbp-siteAction', value: state, 'aria-label': label, disabled: siteInfo.loading,
                        onChange: (event) => setSitePermission(permission.name, event.target.value),
                      }, [
                        h('option', { key: 'unknown', value: 'unknown', disabled: true }, featureText('未知', 'Unknown')),
                        ...Object.entries(choices).map(([value, text]) => h('option', { key: value, value }, text)),
                      ]),
                    ])
                  }),
                ]),
              ]) : null,
              h('div', { key: 'bookmarks', className: 'dbp-bookmarksAnchor' }, [
                h('button', {
                  key: 'external', type: 'button', className: 'dbp-tool dbp-externalOpen',
                  title: translate('openExternal'),
                  'aria-label': translate('openExternal'),
                  disabled: !/^https?:\/\//i.test(currentUrl),
                  onClick: openExternal,
                }, icon('external')),
                h('button', {
                  key: 'toggle', type: 'button', className: 'dbp-tool dbp-bookmarksToggle',
                  title: featureText('书签', 'Bookmarks'),
                  'aria-label': featureText('书签', 'Bookmarks'),
                  'aria-expanded': bookmarksOpen,
                  onClick: () => setBookmarksOpen((open) => !open),
                }, icon('bookmark')),
                h('div', {
                  key: 'popover', className: 'dbp-bookmarksPanel', hidden: !bookmarksOpen,
                  role: 'group', 'aria-label': featureText('书签', 'Bookmarks'),
                  onClickCapture: (event) => {
                    if (event.target.closest('button')) closeBookmarks(true)
                  },
                }, [
                  h('div', { key: 'head', className: 'dbp-bookmarksHead' }, featureText('书签', 'Bookmarks')),
                  ...featureBookmarkBars.map((component, index) => h(component, { key: 'bookmark-pop-' + index, surface })),
                ]),
              ]),
              h('div', { key: 'more', className: 'dbp-menuAnchor' }, [
                h('button', {
                  key: 'toggle', type: 'button', className: 'dbp-tool dbp-menuToggle', ref: menuButton,
                  title: featureText('浏览器菜单', 'Browser menu'), 'aria-label': featureText('浏览器菜单', 'Browser menu'),
                  'aria-expanded': menuOpen, onClick: () => setMenuOpen((open) => !open),
                }, icon('more')),
                h('div', {
                  key: 'menu', ref: menuPanel, className: 'dbp-menuPanel', hidden: !menuOpen,
                  role: 'group', 'aria-label': featureText('浏览器菜单', 'Browser menu'),
                  onKeyDown: handleMenuKey,
                  onBlur: (event) => {
                    if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== menuButton.current) closeBrowserMenu()
                  },
                  onClickCapture: (event) => {
                    if (event.target.closest('button:not(:disabled)')) closeBrowserMenu(true)
                  },
                }, [
                  ...featureToolbarExtras.map((component, index) => h(component, { key: 'feature-menu-' + index, surface })),
                  h('div', { key: 'divider-1', className: 'dbp-menuDivider', role: 'separator' }),
                  system ? h('button', {
                    key: 'canvas-mode', type: 'button', className: 'dbp-menuUpdate',
                    title: featureText('画面异常时切换渲染方式', 'Switch rendering if the page looks wrong'),
                    onClick: () => {
                      const next = !directCanvas
                      try { window.localStorage.setItem('dsh-web-browser:direct-canvas', next ? '1' : '0') } catch (error) { /* ignore */ }
                      setSystemReady(false)
                      setViewerEpoch((value) => value + 1)
                      setDirectCanvas(next)
                    },
                  }, [
                    h('span', { key: 'icon', className: 'dbp-menuIcon' }, icon('display')),
                    h('span', { key: 'label', className: 'dbp-menuLabel' }, directCanvas
                      ? featureText('兼容模式（画面异常时使用）', 'Compatibility mode (if the picture looks wrong)')
                      : featureText('标准模式（推荐）', 'Standard mode (recommended)')),
                  ]) : null,
                  h('button', {
                    key: 'update', type: 'button', className: 'dbp-menuUpdate',
                    title: translate('updateHint'), onClick: reloadBrowserPage,
                  }, [
                    h('span', { key: 'icon', className: 'dbp-menuIcon' }, icon('reload')),
                    h('span', { key: 'label', className: 'dbp-menuLabel' }, featureText('重新加载插件', 'Reload plugin')),
                  ]),
                  h('div', { key: 'divider-2', className: 'dbp-menuDivider', role: 'separator' }),
                  ...featureMenuFooters.map((component, index) => h(component, { key: 'feature-menu-foot-' + index, surface })),
                  h('div', { key: 'build', className: 'dbp-menuMeta' }, [
                    h('span', { key: 'engine', title: engineLabel }, engineLabel),
                    h('span', { key: 'release', title: formatUpdatedFull(PLUGIN_UPDATED_AT) }, 'v' + PLUGIN_VERSION),
                  ]),
                ]),
              ]),
            ]
          ),
          h('div', {
            key: 'loadingBar',
            className: 'dbp-loadingBar',
            'data-on': activeTab && activeTab.loading ? 'true' : 'false',
          }),
          !builtin && !system
            ? h('div', { key: 'notice', className: 'dbp-notice' }, featureText('网页兼容模式。部分站点需在独立窗口打开。', 'Web compatibility mode. Some sites require a separate window.'))
            : null,
          addressError ? h('div', { key: 'addressError', className: 'dbp-notice', role: 'alert' }, addressError) : null,
          toast ? h('div', { key: 'toast', className: 'dbp-toast', role: 'status' }, toast) : null,
          fallback ? h('div', { key: 'fallback', className: 'dbp-notice dbp-recovery', role: 'status' }, [
            h('span', { key: 'message', className: 'dbp-loginWallText', }, [
              featureText('系统浏览器暂不可用，已切换到内置浏览器。', 'The system browser is unavailable. Switched to the built-in browser.'),
              fallback.message ? h('span', { key: 'detail', className: 'dbp-recoveryDetail' }, fallback.message) : null,
            ]),
            h('button', { key: 'retry', type: 'button', className: 'dbp-loginWallAction', onClick: () => setEngineMode('system', { ...fallback.settings, retry: true }) }, featureText('重试系统浏览器', 'Retry system browser')),
            h('button', { key: 'dismiss', type: 'button', className: 'dbp-tool', 'aria-label': featureText('关闭提示', 'Dismiss notice'), onClick: () => setFallback(null) }, icon('close')),
          ]) : null,
          activeTab && hasLogoutMarker(activeTab.url)
            ? h(
                'div',
                { key: 'loginWall', className: 'dbp-notice dbp-loginWall', role: 'status' },
                [
                  h('span', { key: 'text', className: 'dbp-loginWallText' }, translate('loginWall')),
                  h('button', {
                    key: 'fix',
                    type: 'button',
                    className: 'dbp-loginWallAction',
                    onClick: reopenCleanAddress,
                  }, translate('loginWallAction')),
                ]
              )
            : null,
          h(
            'div',
            { key: 'stack', className: 'dbp-viewportStack' },
            [
              system ? h('canvas', {
                key: 'system-canvas',
                ref: systemCanvas,
                className: 'dbp-systemCanvas',
                'data-visible': (directCanvas ? systemVisible && systemReady : systemVisible && !systemReady) ? 'true' : 'false',
                'aria-hidden': (directCanvas ? systemVisible && systemReady : systemVisible && !systemReady) ? undefined : true,
                tabIndex: directCanvas && systemVisible && systemReady ? 0 : -1,
                // aria-label, not title: a title on the canvas makes the browser
                // pop its native "系统引擎网页内容" tooltip over the page whenever
                // the pointer rests on it.
                'aria-label': featureText('系统引擎网页内容', 'System browser content'),
                onPointerDown: directCanvas ? onSystemPointerDown : undefined,
                onPointerMove: directCanvas ? onSystemPointerMove : undefined,
                onPointerUp: directCanvas ? onSystemPointerUp : undefined,
                onPointerCancel: directCanvas ? onSystemPointerUp : undefined,
                onWheel: directCanvas ? onSystemWheel : undefined,
                onKeyDown: directCanvas ? (event) => onSystemKey(event, 'down') : undefined,
                onKeyUp: directCanvas ? (event) => onSystemKey(event, 'up') : undefined,
                onContextMenu: directCanvas ? onSystemContextMenu : undefined,
              }) : null,
              system && !directCanvas ? h('iframe', {
                key: 'system-viewer-' + retryCount + '-' + viewerEpoch,
                ref: systemFrame,
                className: 'dbp-systemFrame',
                'data-visible': systemVisible && systemReady ? 'true' : 'false',
                'aria-hidden': systemVisible && systemReady ? undefined : true,
                tabIndex: systemVisible && systemReady ? undefined : -1,
                src: '/api/dsh-web-browser/viewer?' + systemQuery,
                title: featureText('系统引擎网页内容', 'System browser content'),
                allow: 'clipboard-read; clipboard-write',
                onLoad: syncSystem,
              }) : null,
              system && directCanvas ? h('textarea', {
                key: 'system-ime', ref: systemIme, className: 'dbp-systemIme', tabIndex: -1,
                onKeyDown: (event) => onSystemImeKey(event, 'down'),
                onKeyUp: (event) => onSystemImeKey(event, 'up'),
                onCompositionStart: (event) => onSystemImeComposition('start', event),
                onCompositionUpdate: (event) => onSystemImeComposition('update', event),
                onCompositionEnd: (event) => onSystemImeComposition('end', event),
                onInput: onSystemImeInput,
                onPaste: onSystemPaste,
              }) : null,
              ...(system ? [] : state.tabs).map((tab) =>
                h('div', {
                  key: 'view-' + tab.id,
                  className: 'dbp-viewport',
                  style: { display: tab.id === activeTab.id ? 'flex' : 'none' },
                  ref: (element) => registerContainer(tab.id, element),
                })
              ),
              !system && !builtin && activeTab?.url
                ? h('iframe', {
                    key: 'frame-' + activeTab.id + '-' + reloadKey,
                    className: 'dbp-frame',
                    src: activeTab.url || 'about:blank',
                    sandbox: 'allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox',
                    style: {
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      border: 0,
                      background: 'var(--dsw-alias-bg-base)',
                    },
                    title: activeTab.title || activeTab.url || translate('newTab'),
                  })
                : null,
              !systemPending && activeTab && !activeTab.url && !activeTab.error
                ? h(
                    'div',
                    {
                      key: 'start',
                      className: 'dbp-start',
                      style: typeof featureStartBackground === 'function' ? featureStartBackground() : undefined,
                    },
                    [
                      h('div', { key: 'title', className: 'dbp-startTitle' }, [
                        h('span', { key: 'brand', className: 'dbp-brand' }, [
                          h(
                            'svg',
                            {
                              key: 'fish',
                              width: 36,
                              height: 27,
                              viewBox: '0 0 23.16 17.04',
                              fill: 'none',
                              'aria-hidden': true,
                              style: { display: 'block', flex: 'none' },
                            },
                            h('path', { d: DEEPSEEK_FISH_PATH, fill: 'var(--dsw-static-deepseek-500)' })
                          ),
                          h(
                            'svg',
                            {
                              key: 'word',
                              width: 88,
                              height: 22,
                              viewBox: '26 0 96 24',
                              fill: 'none',
                              'aria-hidden': true,
                              style: { display: 'block', flex: 'none' },
                            },
                            DEEPSEEK_WORD_PATHS.map((d, index) =>
                              h('path', {
                                key: index,
                                d,
                                fill: 'var(--dsw-static-deepseek-500)',
                              })
                            )
                          ),
                          // Wordmark + product badge, same lockup as the sibling
                          // browser panel: the DeepSeek mark reads as the brand and
                          // "WebBrowser" says which product this panel is.
                          h('span', { key: 'badge', className: 'dbp-startBadge' }, 'WebBrowser'),
                        ]),
                      ]),
                      h('form', {
                        key: 'startSearch',
                        className: 'dbp-startSearch',
                        role: 'search',
                        onSubmit: (event) => {
                          event.preventDefault()
                          const value = event.currentTarget.elements.namedItem('q')?.value
                          if (value && value.trim()) openUrl(value)
                        },
                      }, [
                        h('span', { key: 'icon', className: 'dbp-startSearchIcon', 'aria-hidden': true }, icon('search')),
                        h('input', {
                          key: 'input', name: 'q', type: 'search', className: 'dbp-startSearchInput',
                          placeholder: translate('address'), 'aria-label': translate('address'),
                          autoComplete: 'off', spellCheck: false,
                        }),
                        h('button', { key: 'go', type: 'submit', className: 'dbp-startSearchGo' }, featureText('搜索', 'Search')),
                      ]),
                      featureQuickLinksRenderer
                        ? h(
                            'div',
                            { key: 'links', className: 'dbp-featureLinks' },
                            h(featureQuickLinksRenderer, { surface })
                          )
                        : h(
                            'div',
                            { key: 'links', className: 'dbp-links' },
                            QUICK_LINKS.map((link) =>
                              h('button', {
                                key: link.url,
                                type: 'button',
                                className: 'dbp-link',
                                onClick: () => openUrl(link.url),
                              }, link.label)
                            )
                          ),
                      ...featureStartSections.map((component, index) =>
                        h(component, { key: 'feature-start-' + index, surface })
                      ),
                    ]
                  )
                : null,
              systemPending ? h('div', { key: 'engine-loading', className: 'dbp-overlay dbp-engineWait' }, [
                h('div', { key: 'status', role: 'status', className: 'dbp-engineWaitTitle' }, systemState
                  ? featureText('正在连接网页画面…', 'Connecting to the page…')
                  : featureText('正在准备页面…', 'Preparing the page…')),
                systemError ? h('div', { key: 'detail', className: 'dbp-errorMsg' }, systemError) : null,
                h('button', { key: 'builtin', type: 'button', className: 'dbp-btn', onClick: () => setEngineMode('webview') }, featureText('使用内置浏览器', 'Use built-in browser')),
              ]) : null,
              activeTab && activeTab.error
                ? h(
                    'div',
                    { key: 'error', className: 'dbp-overlay' },
                    [
                      h('div', { key: 'title', className: 'dbp-errorTitle' }, translate('errorTitle')),
                      h('div', { key: 'msg', className: 'dbp-errorMsg' }, activeTab.error),
                      h(
                        'div',
                        { key: 'actions', className: 'dbp-actions' },
                        [
                          h('button', {
                            key: 'retry',
                            type: 'button',
                            className: 'dbp-btn',
                            onClick: retry,
                          }, translate('retry')),
                          h('button', {
                            key: 'external',
                            type: 'button',
                            className: 'dbp-btn',
                            onClick: openExternal,
                          }, translate('openExternal')),
                        ]
                      ),
                    ]
                  )
                : null,
              view && featureViews[view]
                ? h(
                    'div',
                    { key: 'feature-view-' + view, className: 'dbp-featureView' },
                    h(featureViews[view], { surface })
                  )
                : null,
            ]
          ),
          h('div', { key: 'footer', className: 'dbp-footer' }, [
            h('div', { key: 'left', className: 'dbp-footerLeft' }, [
              h('span', { key: 'engine', className: 'dbp-engineLabel', title: engineLabel }, engineLabel),
              h('span', { key: 'dot', className: 'dbp-footerDot' }, '·'),
              h('span', { key: 'tab-count', className: 'dbp-footerCount' }, tabs.length + featureText(' 个标签', tabs.length === 1 ? ' tab' : ' tabs')),
              activeTab?.loading ? h('span', { key: 'loading' }, translate('loading')) : null,
            ]),
            h('div', { key: 'center', className: 'dbp-footerCenter', title: activeTab?.title || undefined }, activeTab?.title || ''),
            h('div', { key: 'right', className: 'dbp-footerRight' }, [
              h('span', { key: 'version', className: 'dbp-footerVersion' }, 'v' + PLUGIN_VERSION),
            ]),
          ]),
          ...featureOverlays.map((component, index) =>
            h(component, { key: 'feature-overlay-' + index, surface })
          ),
        ]
      )
    }

    /* __FEATURES__ */

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        try {
          const snapshot = ctx.locale.getLocale()
          const next = snapshot && (snapshot.locale || snapshot.id || snapshot.language)
          if (typeof next === 'string' && next) appLocaleId = next
        } catch (error) {
          /* keep the default locale id */
        }
        ctx.effect(
          () => ctx.locale.register(NS, COPY),
          'browser-panel.copy'
        )
        ctx.effect(
          () =>
            ctx.slots.inject('sidebar.panellist', () =>
              ctx.slots.register(
                {
                  name: 'sidebar.panellist',
                  id: PANEL_ID,
                  order: 15,
                  label: () => t('panel'),
                  locale: NS,
                  registrant: 'dsh-web-browser',
                },
                BrowserIcon
              )
            ),
          'browser-panel.panellist'
        )
        ctx.effect(
          () =>
            ctx.slots.inject('main', () =>
              ctx.slots.register(
                {
                  name: 'main',
                  key: PANEL_ID,
                  locale: NS,
                  registrant: 'dsh-web-browser',
                },
                BrowserPage
              )
            ),
          'browser-panel.main'
        )
      },
    }
  },
})
