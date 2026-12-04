    // ---------------------------------------------------------------------------
    // Feature: home page + quick links + pinned sites (50-home-bookmarks.js)
    //
    // Plain JS fragment inlined into the client factory body by
    // scripts/build.mjs — see src/FEATURES.md. It intentionally uses the
    // factory-scope React / h / feature registries and never imports anything.
    //
    // Data model (one global set for every workspace):
    //   { homeUrl: string, newTabMode: 'start' | 'home',
    //     items: [{ id, url, title, favicon, pinned, createdAt }] }
    // Persisted in localStorage under BM_STORAGE_KEY.
    //
    // Registered here:
    //   featureAddressActions  -> pinned-page star button at the address-bar end
    //   featureBookmarkBars    -> Chrome-style pinned-only bookmarks bar
    //   featureToolbarExtras   -> settings entry shown inside the toolbar popover
    //   featureQuickLinksRenderer -> start-page search + shortcut tiles
    //   featureOverlays        -> settings dialog
    //   featureGuestHooks      -> favicon cache from page-favicon-updated
    //   featureHomeProvider    -> configured home URL for the core Home action
    //   featureNewTabProvider  -> new tab opens homeUrl when newTabMode === 'home'
    // ---------------------------------------------------------------------------

    const BM_STORAGE_KEY = 'dsh-web-browser:home:v1'
    const BM_MAX_FAVICON_CACHE = 300
    // Seeded shortcuts: the AI assistants this panel is usually opened for.
    const BM_DEFAULT_LINKS = [
      { url: 'https://chat.deepseek.com/', zh: 'DeepSeek', en: 'DeepSeek' },
      { url: 'https://chatgpt.com/', zh: 'ChatGPT', en: 'ChatGPT' },
      { url: 'https://claude.ai/new', zh: 'Claude', en: 'Claude' },
      { url: 'https://gemini.google.com/app', zh: 'Gemini', en: 'Gemini' },
      { url: 'https://www.doubao.com/chat/', zh: '豆包', en: 'Doubao' },
      { url: 'https://github.com/', zh: 'GitHub', en: 'GitHub' },
    ]

    // Best-effort icons for the seeded shortcuts; a failed load falls back to the
    // hue-tinted letter tile.
    const BM_DEFAULT_FAVICONS = {
      'https://chat.deepseek.com/': 'https://fe-static.deepseek.com/chat/favicon.svg',
      'https://chatgpt.com/': 'https://chatgpt.com/favicon.ico',
      'https://claude.ai/new': 'https://claude.ai/favicon.ico',
      'https://gemini.google.com/app': 'https://www.gstatic.com/lamda/images/gemini_favicon_f069958c85030456e93de685481c559f160ea06b.png',
      'https://www.doubao.com/chat/': 'https://www.doubao.com/favicon.ico',
      'https://github.com/': 'https://github.com/favicon.ico',
    }

    function bmDefaultFavicon(url) {
      return BM_DEFAULT_FAVICONS[url] || ''
    }

    // Bundled wallpapers (served by the Host from assets/backgrounds/). The first
    // one is the out-of-the-box start page look; all four are offered in the
    // appearance settings.
    const BM_BACKGROUND_PRESETS = [
      { file: 'bg-1.webp', zh: '荷塘少女', en: 'Lotus pond' },
      { file: 'bg-2.webp', zh: '雪桥', en: 'Snowy bridge' },
      { file: 'bg-3.webp', zh: '晴空', en: 'Clear sky' },
      { file: 'bg-4.webp', zh: '暖光', en: 'Warm light' },
    ]

    function bmPresetUrl(file) {
      return '/api/dsh-web-browser/background?name=' + encodeURIComponent(file)
    }

    const BM_DEFAULT_BACKGROUND = { kind: 'image', color: '#eef2ff', image: bmPresetUrl('bg-1.webp') }

    function bmSafeImageUrl(value) {
      const raw = typeof value === 'string' ? value.trim() : ''
      if (!raw) return ''
      if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(raw)) return raw
      if (/^https?:\/\//i.test(raw)) return raw
      // Same-origin path: the bundled wallpapers are served by the Host at
      // /api/dsh-web-browser/background?name=..., and rejecting relative paths
      // here made every preset click silently reset to "no image".
      if (/^\/(?!\/)/.test(raw)) return raw
      return ''
    }

    function bmNormalizeBackground(input) {
      const source = input && typeof input === 'object' ? input : {}
      const kind = source.kind === 'color' || source.kind === 'image' ? source.kind : 'default'
      const color = /^#[0-9a-fA-F]{6}$/.test(String(source.color || ''))
        ? String(source.color)
        : BM_DEFAULT_BACKGROUND.color
      const image = bmSafeImageUrl(source.image)
      return { kind, color, image }
    }

    const BM_HOME_CSS = [
      ".dbp-bm-toolPin[data-on=\"true\"]{color:var(--dsw-alias-brand-primary)}",
      ".dbp-bm-toolPin:disabled{opacity:.4;cursor:default}",
      ".dbp-bm-menuItem{display:flex;align-items:center;justify-content:flex-start;gap:10px;width:100%;min-width:180px;height:auto;padding:8px 10px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font-size:13px;font-family:inherit;text-align:left;cursor:pointer}",
      ".dbp-bm-menuItem:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)}",
      ".dbp-bm-menuIcon{display:inline-flex;flex:none;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary)}",
      ".dbp-bm-menuItem:hover .dbp-bm-menuIcon{color:var(--dsw-alias-label-primary)}",
      ".dbp-menuLabel{flex:auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dbp-bmb{display:flex;align-items:center;gap:2px;flex:none;height:32px;padding:0 8px;border-bottom:.5px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);overflow-x:auto;overflow-y:hidden}",
      ".dbp-bmb-item{display:inline-flex;align-items:center;flex:none;max-width:180px;border-radius:6px}",
      ".dbp-bmb-link{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%;height:24px;padding:0 6px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;font-family:inherit;cursor:pointer}",
      ".dbp-bmb-link:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)}",
      ".dbp-bmb .dbp-bm-fav{width:16px;height:16px;border-radius:4px;background:transparent;box-shadow:none}",
      ".dbp-bmb .dbp-bm-fav img{width:16px;height:16px;border-radius:3px}",
      ".dbp-bmb .dbp-bm-favLetter{font-size:9px}",
      ".dbp-bmb-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dbp-bmb-unpin{display:inline-flex;align-items:center;justify-content:center;flex:none;width:18px;height:18px;padding:0;border:0;border-radius:4px;background:transparent;color:var(--dsw-alias-brand-primary);opacity:0;pointer-events:none;cursor:pointer}",
      ".dbp-bmb-item:hover .dbp-bmb-unpin,.dbp-bmb-unpin:focus-visible{opacity:1;pointer-events:auto}",
      ".dbp-bmb-unpin:hover{background:color-mix(in srgb, var(--dsw-alias-label-primary) 12%, transparent)}",
      ".dbp-bmb-sep{flex:none;width:.5px;height:14px;margin:0 4px;background:var(--dsw-alias-border-l1)}",
      ".dbp-bmb-manage{display:inline-flex;align-items:center;gap:5px;flex:none;height:24px;padding:0 8px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;font-family:inherit;cursor:pointer}",
      ".dbp-bmb-manage:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)}",
      ".dbp-bmb-empty{padding:10px 8px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5}",
      ".dbp-bm-quick{display:flex;flex-direction:column;align-items:center;gap:20px;width:100%;max-width:720px;margin:0 auto;text-align:center}",
      ".dbp-bm-search{display:flex;align-items:center;gap:10px;width:min(620px,100%);height:46px;padding:0 8px 0 18px;border:.5px solid var(--dsw-alias-border-l2);border-radius:23px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 1px 2px color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent)}",
      ".dbp-bm-search:focus-within{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent)}",
      ".dbp-bm-quick[data-wallpaper=\"true\"] .dbp-bm-search{background:color-mix(in srgb, var(--dsw-alias-bg-base) 86%, transparent);backdrop-filter:blur(12px)}",
      ".dbp-bm-searchIcon{display:inline-flex;flex:none;color:var(--dsw-alias-label-secondary)}",
      ".dbp-bm-searchInput{flex:auto;min-width:0;height:100%;border:0;outline:0;background:transparent;color:var(--dsw-alias-label-primary);font-size:14px;font-family:inherit}",
      ".dbp-bm-searchInput::placeholder{color:var(--dsw-alias-label-secondary)}",
      ".dbp-bm-searchGo{flex:none;height:32px;padding:0 15px;border:0;border-radius:16px;background:color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);color:var(--dsw-alias-brand-primary);font-size:12.5px;font-weight:600;font-family:inherit;cursor:pointer}",
      ".dbp-bm-searchGo:hover{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 20%, transparent)}",
      ".dbp-bm-shortcuts{display:flex;flex-wrap:wrap;justify-content:center;align-items:flex-start;gap:8px 6px;width:100%;max-width:720px}",
      ".dbp-bm-card{position:relative;display:flex;flex-direction:column;width:92px;flex:none;min-width:0;border:0;border-radius:12px;background:transparent;transition:background .12s ease}",
      ".dbp-bm-card:hover{background:color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent)}",
      ".dbp-bm-quick[data-wallpaper=\"true\"] .dbp-bm-card{background:color-mix(in srgb, var(--dsw-alias-bg-base) 34%, transparent);backdrop-filter:blur(8px)}",
      ".dbp-bm-quick[data-wallpaper=\"true\"] .dbp-bm-card:hover{background:color-mix(in srgb, var(--dsw-alias-bg-base) 48%, transparent)}",
      ".dbp-bm-cardMain{display:flex;flex-direction:column;align-items:center;gap:8px;width:100%;padding:8px 6px 7px;border:0;border-radius:12px;background:transparent;color:var(--dsw-alias-label-primary);font-size:12px;cursor:pointer}",
      ".dbp-bm-cardTitle{width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center;color:var(--dsw-alias-label-secondary);font-size:12.5px;font-weight:500}",
      ".dbp-bm-card:hover .dbp-bm-cardTitle,.dbp-bm-cardMain:focus-visible .dbp-bm-cardTitle{color:var(--dsw-alias-label-primary)}",
      ".dbp-bm-quick[data-wallpaper=\"true\"] .dbp-bm-cardTitle{color:#fff;text-shadow:0 1px 3px rgba(0,0,0,.6)}",
      ".dbp-bm-cardDel{position:absolute;top:3px;right:5px;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;padding:0;border:0;border-radius:6px;background:color-mix(in srgb, var(--dsw-alias-bg-base) 88%, transparent);color:var(--dsw-alias-label-secondary);opacity:0;cursor:pointer;transition:opacity .12s ease}",
      ".dbp-bm-card:hover .dbp-bm-cardDel,.dbp-bm-cardDel:focus-visible{opacity:1}",
      ".dbp-bm-cardDel:hover{color:var(--dsw-alias-state-error-primary)}",
      ".dbp-bm-fav{display:inline-flex;align-items:center;justify-content:center;flex:none;width:46px;height:46px;border-radius:14px;overflow:hidden;background:var(--dsw-alias-bg-layer-1);box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l1)}",
      ".dbp-bm-fav img{display:block;width:24px;height:24px;border-radius:6px;object-fit:contain}",
      ".dbp-bm-favLetter{display:inline-flex;align-items:center;justify-content:center;width:100%;height:100%;background:transparent;color:var(--dsw-alias-brand-primary);font-size:18px;font-weight:600}",
      ".dbp-bm-quick[data-wallpaper=\"true\"] .dbp-bm-fav{background:color-mix(in srgb, var(--dsw-alias-bg-base) 78%, transparent);box-shadow:inset 0 0 0 .5px color-mix(in srgb, #fff 26%, transparent);backdrop-filter:blur(8px)}",
      ".dbp-bm-pin{position:absolute;top:1px;right:12px;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 .5px var(--dsw-alias-border-l1)}",
      ".dbp-bm-addTile{display:flex;flex-direction:column;align-items:center;gap:8px;padding:8px 6px 7px;border:0;border-radius:12px;background:transparent;cursor:pointer;font-family:inherit}",
      ".dbp-bm-addTile:hover{background:color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent)}",
      ".dbp-bm-addFav{border:1px dashed var(--dsw-alias-border-l2);background:transparent;box-shadow:none;color:var(--dsw-alias-label-secondary)}",
      ".dbp-bm-meta{display:flex;align-items:center;gap:10px;color:var(--dsw-alias-label-secondary);font-size:12px;font-weight:500}",
      ".dbp-bm-metaText{white-space:nowrap}",
      ".dbp-bm-linkBtn{padding:2px 6px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-brand-primary);font-size:12.5px;font-weight:500;font-family:inherit;cursor:pointer}",
      ".dbp-bm-linkBtn:hover{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent)}",
      ".dbp-bm-empty{display:flex;flex-direction:column;align-items:center;gap:6px;padding:4px 0;color:var(--dsw-alias-label-secondary);font-size:12px;text-align:center}",
      ".dbp-bm-overlay{position:absolute;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;padding:24px;background:color-mix(in srgb, var(--dsw-alias-bg-base) 62%, transparent)}",
      ".dbp-bm-dialog{display:flex;flex-direction:column;width:min(720px,100%);max-height:100%;border:.5px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 16px 48px color-mix(in srgb, var(--dsw-alias-label-primary) 22%, transparent);overflow:hidden}",
      ".dbp-bm-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex:none;padding:14px 18px;border-bottom:.5px solid var(--dsw-alias-border-l1)}",
      ".dbp-bm-title{color:var(--dsw-alias-label-primary);font-size:14px;font-weight:600}",
      ".dbp-engineCards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:12px}",
      ".dbp-engineCardArt{display:flex;flex:none;align-self:flex-start;align-items:center;justify-content:center;width:56px;height:56px;color:var(--dsw-alias-label-secondary);transition:color .12s ease}",
      ".dbp-engineCard:hover .dbp-engineCardArt,.dbp-engineCard[data-current=true] .dbp-engineCardArt{color:var(--dsw-alias-brand-primary)}",
      ".dbp-engineModes{display:flex;gap:4px;padding:3px;border:.5px solid var(--dsw-alias-border-l2);border-radius:9px;background:var(--dsw-alias-bg-base)}",
      ".dbp-engineModeBtn{position:relative;display:flex;flex:1;align-items:center;justify-content:center;min-width:0;height:28px;padding:0 8px;border-radius:6px;color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer;user-select:none;white-space:nowrap}",
      ".dbp-engineModeBtn:hover{color:var(--dsw-alias-label-primary)}",
      ".dbp-engineModeBtn[data-on=\"true\"]{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,transparent);color:var(--dsw-alias-brand-primary);font-weight:600}",
      ".dbp-engineModeBtn[data-disabled=\"true\"]{opacity:.45;cursor:default}",
      ".dbp-engineModeBtn[data-disabled=\"true\"]:hover{color:var(--dsw-alias-label-secondary)}",
      ".dbp-engineModeBtn:has(.dbp-engineModeInput:focus-visible){outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}",
      ".dbp-engineModeInput{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:inherit}",
      ".dbp-engineModeText{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dbp-enginePicker{display:flex;flex-direction:column;gap:6px;min-width:0}",
      ".dbp-enginePickerLabel{color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:600;letter-spacing:.02em}",
      ".dbp-engineSelect{width:100%;height:34px;padding:0 28px 0 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:9px;background-color:var(--dsw-alias-bg-base);background-image:linear-gradient(45deg,transparent 50%,var(--dsw-alias-label-secondary) 50%),linear-gradient(135deg,var(--dsw-alias-label-secondary) 50%,transparent 50%);background-position:calc(100% - 15px) 50%,calc(100% - 10px) 50%;background-size:5px 5px,5px 5px;background-repeat:no-repeat;color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;cursor:pointer;appearance:none;-webkit-appearance:none}",
      ".dbp-engineSelect:hover{border-color:var(--dsw-alias-border-l2)}",
      ".dbp-engineSelect:focus-visible{outline:none;border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-brand-primary) 16%,transparent)}",
      ".dbp-engineSelect:disabled{opacity:.55;cursor:default}",
      ".dbp-engineSelectPath{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1.4}",
      ".dbp-engineCard{display:flex;flex-direction:column;align-items:stretch;gap:10px;padding:14px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 92%,transparent);transition:border-color .12s ease,box-shadow .12s ease}",
      ".dbp-engineCard:hover{border-color:var(--dsw-alias-border-l2)}",
      ".dbp-engineCard[data-current=true]{border-color:var(--dsw-alias-brand-primary);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--dsw-alias-brand-primary) 35%,transparent)}",
      ".dbp-engineCard[data-clickable=\"true\"]{cursor:pointer}",
      ".dbp-engineCard[data-clickable=\"true\"]:hover{background:color-mix(in srgb,var(--dsw-alias-bg-base) 82%,var(--dsw-alias-bg-layer-2))}",
      ".dbp-engineCard:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}",
      ".dbp-engineCardHeader{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;font-size:13px}",
      ".dbp-engineCardHeader span,.dbp-engineCard p{color:var(--dsw-alias-label-secondary);font-size:12px}",
      ".dbp-engineCard p{margin:0;line-height:1.55}",
      ".dbp-engineTraits{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:12px;padding-top:2px}",
      ".dbp-engineTrait{display:flex;flex-direction:column;gap:3px;min-width:0}",
      ".dbp-engineTraitLabel{font-size:11px;font-weight:600;letter-spacing:.02em;color:var(--dsw-alias-label-primary)}",
      ".dbp-engineTraitItem{position:relative;padding-left:10px;font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-secondary)}",
      ".dbp-engineTraitItem:before{content:'';position:absolute;left:1px;top:.62em;width:4px;height:4px;border-radius:50%;background:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));opacity:.55}",
      ".dbp-bm-body{display:flex;flex-direction:column;gap:0;padding:0;overflow:auto}",
      ".dbp-bm-sections{display:flex;gap:4px;flex:none;padding:7px 12px;border-bottom:.5px solid var(--dsw-alias-border-l1);background:color-mix(in srgb, var(--dsw-alias-bg-layer-2) 55%, transparent)}",
      ".dbp-bm-sectionTab{height:28px;padding:0 10px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;font-family:inherit;cursor:pointer}",
      ".dbp-bm-sectionTab:hover{background:color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);color:var(--dsw-alias-label-primary)}",
      ".dbp-bm-sectionTab[data-on=\"true\"]{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent);color:var(--dsw-alias-brand-primary);font-weight:600}",
      ".dbp-bm-field{display:flex;flex-direction:column;gap:8px;padding:16px 18px;border-bottom:.5px solid var(--dsw-alias-border-l1)}",
      ".dbp-bm-field:last-child{border-bottom:0}",
      ".dbp-bm-label{color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}",
      ".dbp-bm-hint{color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.5}",
      ".dbp-bm-err{color:var(--dsw-alias-state-error-primary);font-size:11.5px}",
      ".dbp-bm-wallpaperLabel{color:var(--dsw-alias-label-primary);font-size:11.5px;font-weight:500}",
      ".dbp-bm-input{height:30px;min-width:0;padding:0 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:12.5px;outline:0}",
      ".dbp-bm-input:focus{border-color:var(--dsw-alias-brand-primary)}",
      ".dbp-bm-input::placeholder{color:var(--dsw-alias-label-secondary)}",
      ".dbp-bm-list{display:flex;flex-direction:column;gap:6px;max-height:300px;overflow:auto}",
      ".dbp-bm-row{display:flex;align-items:center;gap:9px;min-height:44px;padding:6px 8px 6px 10px;border:.5px solid var(--dsw-alias-border-l1);border-radius:9px;background:var(--dsw-alias-bg-base)}",
      ".dbp-bm-rowEdit{flex-wrap:wrap}",
      ".dbp-bm-row .dbp-bm-fav{width:30px;height:30px;border-radius:8px}",
      ".dbp-bm-row .dbp-bm-fav img{width:16px;height:16px}",
      ".dbp-bm-row .dbp-bm-favLetter{font-size:13px}",
      ".dbp-bm-rowText{display:flex;flex-direction:column;gap:1px;flex:auto;min-width:0}",
      ".dbp-bm-rowTitle{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary);font-size:12.5px;font-weight:500}",
      ".dbp-bm-rowUrl{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary);font-size:11px}",
      ".dbp-bm-actions{display:flex;align-items:center;gap:2px;flex:none}",
      ".dbp-bm-mini{display:inline-flex;align-items:center;justify-content:center;flex:none;width:26px;height:26px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}",
      ".dbp-bm-mini:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)}",
      ".dbp-bm-mini:disabled{opacity:.35;cursor:default}",
      ".dbp-bm-mini[data-on=\"true\"]{color:var(--dsw-alias-brand-primary)}",
      ".dbp-bm-add{display:flex;align-items:center;gap:6px;flex-wrap:wrap}",
      ".dbp-bm-add .dbp-bm-input{flex:auto;min-width:120px}",
      ".dbp-bm-rowEdit .dbp-bm-input{flex:auto;min-width:110px}",
      ".dbp-bm-sectionHead{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:18px;color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}",
      ".dbp-bm-bgRow{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
      ".dbp-bm-bgRow .dbp-bm-input{flex:auto;min-width:130px}",
      ".dbp-bm-color{flex:none;width:46px;height:30px;padding:2px;border:.5px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-base);cursor:pointer}",
      ".dbp-bm-file{display:inline-flex;align-items:center;justify-content:center;height:30px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;font-family:inherit;white-space:nowrap;cursor:pointer}",
      ".dbp-bm-file:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)}",
      ".dbp-bm-seg{display:inline-flex;gap:4px;padding:3px;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base)}",
      ".dbp-bm-segBtn{height:26px;padding:0 12px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;font-family:inherit;cursor:pointer}",
      ".dbp-bm-segBtn[data-on=\"true\"]{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent);color:var(--dsw-alias-brand-primary);font-weight:600}",
      ".dbp-bm-primary{height:30px;padding:0 12px;border:0;border-radius:7px;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);font-size:12.5px;font-family:inherit;cursor:pointer}",
      ".dbp-bm-primary:disabled{opacity:.5;cursor:default}",
      ".dbp-bm-ghost{height:30px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12.5px;font-family:inherit;cursor:pointer}",
      ".dbp-bm-ghost:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)}",
      ".dbp-bm-foot{display:flex;align-items:center;justify-content:flex-end;gap:6px;flex:none;padding:12px 18px;border-top:.5px solid var(--dsw-alias-border-l1)}",
    ].join('\n')
    // Quick links page (opened as its own tab from the start page). BM_HOME_CSS is
    // a joined string, so this is a concat, not a push.
    const BM_PAGE_CSS = [
      '.dbp-bmpage{box-sizing:border-box;display:flex;flex-direction:column;gap:14px;height:100%;overflow:auto;padding:22px clamp(16px,4cqi,40px) 32px}',
      '.dbp-bmpageHead{display:flex;flex-direction:column;gap:6px}',
      '.dbp-bmpageTitle{margin:0;font-size:16px;font-weight:650;color:var(--dsw-alias-label-primary)}',
      '.dbp-bmpage .dbp-bm-list{display:flex;flex-direction:column;gap:6px}',
      '.dbp-bm-presets{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:2px 0 4px}',
      '.dbp-bm-preset{position:relative;display:flex;flex-direction:column;align-items:stretch;gap:5px;padding:5px;border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font-size:11px;font-family:inherit;cursor:pointer;overflow:hidden}',
      '.dbp-bm-preset[data-on="true"]{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 1px var(--dsw-alias-brand-primary)}',
      '.dbp-bm-presetImg{display:block;width:100%;height:46px;border-radius:6px;object-fit:cover}',
      '.dbp-bm-presetLabel{text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    ].join('\n')
    featureCss.push(BM_HOME_CSS + '\n' + BM_PAGE_CSS)

    // ---------------------------------------------------------------------------
    // Small helpers
    // ---------------------------------------------------------------------------

    function bmNewId() {
      return 'bm-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7)
    }

    function bmNormalizeUrl(input) {
      const raw = String(input == null ? '' : input).trim()
      if (!raw) return ''
      const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) ? raw : 'https://' + raw
      let parsed
      try {
        parsed = new URL(candidate)
      } catch (error) {
        return ''
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''
      if (!parsed.hostname) return ''
      return parsed.href
    }

    function bmTitleFromUrl(url) {
      try {
        const parsed = new URL(url)
        const host = parsed.hostname.replace(/^www\./i, '')
        return host || String(url)
      } catch (error) {
        return String(url || '')
      }
    }

    // Hash is dropped for comparison only: pinning `https://x/#a` should still
    // light up the star on `https://x/`.
    function bmCompareKey(value) {
      const normalized = bmNormalizeUrl(value)
      if (!normalized) return ''
      const hashIndex = normalized.indexOf('#')
      return hashIndex >= 0 ? normalized.slice(0, hashIndex) : normalized
    }

    function bmSameUrl(a, b) {
      const left = String(a == null ? '' : a)
      const right = String(b == null ? '' : b)
      if (!left || !right) return false
      if (left === right) return true
      const ka = bmCompareKey(left)
      const kb = bmCompareKey(right)
      return !!ka && ka === kb
    }

    function bmCleanFavicon(value) {
      const raw = typeof value === 'string' ? value.trim() : ''
      if (!raw) return ''
      if (/^data:image\//i.test(raw)) return raw
      if (/^https?:\/\//i.test(raw)) return raw
      return ''
    }

    function bmSeedData() {
      const now = Date.now()
      return {
        homeUrl: '',
        newTabMode: 'start',
        background: bmNormalizeBackground(BM_DEFAULT_BACKGROUND),
        items: BM_DEFAULT_LINKS.map((link, index) => ({
          id: 'bm-seed-' + index,
          url: link.url,
          title: featureText(link.zh, link.en),
          favicon: bmDefaultFavicon(link.url),
          pinned: false,
          createdAt: now + index,
        })),
      }
    }

    function bmLoadData() {
      const fallback = bmSeedData()
      let raw = null
      try {
        raw = window.localStorage.getItem(BM_STORAGE_KEY)
      } catch (error) {
        return fallback
      }
      if (!raw) return fallback
      let parsed
      try {
        parsed = JSON.parse(raw)
      } catch (error) {
        return fallback
      }
      if (!parsed || typeof parsed !== 'object') return fallback
      if (!Array.isArray(parsed.items)) return fallback
      const items = []
      const seen = Object.create(null)
      for (const entry of parsed.items) {
        if (!entry || typeof entry !== 'object') continue
        const url = bmNormalizeUrl(entry.url)
        if (!url || seen[url]) continue
        seen[url] = true
        items.push({
          id: typeof entry.id === 'string' && entry.id ? entry.id : bmNewId(),
          url,
          title: typeof entry.title === 'string' ? entry.title : '',
          favicon: bmCleanFavicon(entry.favicon) || bmDefaultFavicon(url),
          pinned: !!entry.pinned,
          createdAt:
            typeof entry.createdAt === 'number' && isFinite(entry.createdAt)
              ? entry.createdAt
              : Date.now(),
        })
      }
      return {
        homeUrl: bmNormalizeUrl(parsed.homeUrl),
        newTabMode: parsed.newTabMode === 'home' ? 'home' : 'start',
        background: bmNormalizeBackground(parsed.background),
        items,
      }
    }

    // ---------------------------------------------------------------------------
    // Store: module-level state + a tiny subscription so every entry point
    // (toolbar, start page, dialog) sees the same data without prop drilling.
    // ---------------------------------------------------------------------------

    let bmData = null
    let bmOpen = false
    let bmSnapshot = null
    const bmSubs = new Set()
    const bmFavicons = new Map()

    function bmGetData() {
      if (bmData === null) bmData = bmLoadData()
      return bmData
    }

    function bmGetSnapshot() {
      if (bmSnapshot === null) bmSnapshot = { data: bmGetData(), open: bmOpen }
      return bmSnapshot
    }

    function bmEmit() {
      bmSnapshot = { data: bmGetData(), open: bmOpen }
      for (const listener of Array.from(bmSubs)) {
        try {
          listener()
        } catch (error) {
          /* a broken subscriber must not break the panel */
        }
      }
    }

    function bmCommit(next) {
      bmData = next
      try {
        window.localStorage.setItem(BM_STORAGE_KEY, JSON.stringify(next))
      } catch (error) {
        /* storage may be unavailable; in-memory state still works */
      }
      bmEmit()
    }

    function bmUseStore() {
      const [snap, setSnap] = React.useState(bmGetSnapshot)
      React.useEffect(() => {
        let live = true
        const sync = () => {
          if (live) setSnap(bmGetSnapshot())
        }
        bmSubs.add(sync)
        sync()
        return () => {
          live = false
          bmSubs.delete(sync)
        }
      }, [])
      return snap
    }

    // Section the settings dialog should open on next time it mounts.
    let bmOpenSection = ''

    function bmSetOpen(open) {
      const next = !!open
      if (!next) bmOpenSection = ''
      if (bmOpen === next) return
      bmOpen = next
      bmEmit()
    }

    function bmFaviconFor(url) {
      const key = bmNormalizeUrl(url)
      return key ? bmFavicons.get(key) || '' : ''
    }

    function bmRememberFavicon(rawUrl, favicon) {
      const url = bmNormalizeUrl(rawUrl)
      const clean = bmCleanFavicon(favicon)
      if (!url || !clean) return
      if (bmFavicons.size > BM_MAX_FAVICON_CACHE) bmFavicons.clear()
      bmFavicons.set(url, clean)
      const data = bmGetData()
      let changed = false
      const items = data.items.map((item) => {
        if (!bmSameUrl(item.url, url)) return item
        if (item.favicon === clean) return item
        changed = true
        return Object.assign({}, item, { favicon: clean })
      })
      if (changed) bmCommit(Object.assign({}, data, { items }))
    }

    function bmFindItemByUrl(items, url) {
      for (const item of items) {
        if (bmSameUrl(item.url, url)) return item
      }
      return null
    }

    // ---------------------------------------------------------------------------
    // Data operations
    // ---------------------------------------------------------------------------

    function bmAddItem(input) {
      const data = bmGetData()
      const url = bmNormalizeUrl(input && input.url)
      if (!url) return 'invalid'
      const existing = bmFindItemByUrl(data.items, url)
      const title = String((input && input.title) || '').trim()
      if (existing) {
        if (title && title !== existing.title) {
          bmCommit(
            Object.assign({}, data, {
              items: data.items.map((item) =>
                item.id === existing.id ? Object.assign({}, item, { title }) : item
              ),
            })
          )
        }
        return 'exists'
      }
      const item = {
        id: bmNewId(),
        url,
        title: title || bmTitleFromUrl(url),
        favicon: bmCleanFavicon(input && input.favicon) || bmFaviconFor(url),
        pinned: !!(input && input.pinned),
        createdAt: Date.now(),
      }
      bmCommit(Object.assign({}, data, { items: [item].concat(data.items) }))
      return 'added'
    }

    function bmRemoveItem(id) {
      const data = bmGetData()
      const items = data.items.filter((item) => item.id !== id)
      if (items.length === data.items.length) return
      bmCommit(Object.assign({}, data, { items }))
    }

    function bmPatchItem(id, patch) {
      const data = bmGetData()
      let changed = false
      const items = data.items.map((item) => {
        if (item.id !== id) return item
        changed = true
        return Object.assign({}, item, patch)
      })
      if (changed) bmCommit(Object.assign({}, data, { items }))
    }

    function bmTogglePinItem(id) {
      const data = bmGetData()
      const target = data.items.find((item) => item.id === id)
      if (!target) return
      bmPatchItem(id, { pinned: !target.pinned })
    }

    function bmMoveItem(id, delta) {
      const data = bmGetData()
      const index = data.items.findIndex((item) => item.id === id)
      if (index < 0) return
      const target = index + delta
      if (target < 0 || target >= data.items.length) return
      const items = data.items.slice()
      const moved = items.splice(index, 1)[0]
      items.splice(target, 0, moved)
      bmCommit(Object.assign({}, data, { items }))
    }

    function bmSetHomeUrl(rawUrl) {
      const data = bmGetData()
      const trimmed = String(rawUrl == null ? '' : rawUrl).trim()
      const homeUrl = trimmed ? bmNormalizeUrl(trimmed) : ''
      if (trimmed && !homeUrl) return false
      if (homeUrl === data.homeUrl) return true
      bmCommit(Object.assign({}, data, { homeUrl }))
      return true
    }

    function bmSetNewTabMode(mode) {
      const data = bmGetData()
      const next = mode === 'home' ? 'home' : 'start'
      if (data.newTabMode === next) return
      bmCommit(Object.assign({}, data, { newTabMode: next }))
    }

    // Used by the toolbar star: pin / unpin the active page, adding it first
    // when it is not in the list yet (favicon comes from the guest hook cache).
    function bmTogglePinnedForTab(surface) {
      const tab = surface && surface.activeTab ? surface.activeTab : null
      const rawUrl = tab && tab.url ? String(tab.url) : ''
      if (!rawUrl) return
      const url = bmNormalizeUrl(rawUrl) || rawUrl
      const data = bmGetData()
      const existing = bmFindItemByUrl(data.items, url)
      const title = tab && typeof tab.title === 'string' ? tab.title.trim() : ''
      const favicon = bmFaviconFor(url)
      if (existing) {
        const next = Object.assign({}, existing, { pinned: !existing.pinned })
        if (!next.title && title) next.title = title
        if (favicon && favicon !== existing.favicon) next.favicon = favicon
        bmCommit(
          Object.assign({}, data, {
            items: data.items.map((item) => (item.id === existing.id ? next : item)),
          })
        )
        return
      }
      bmAddItem({ url, title, favicon, pinned: true })
    }

    // ---------------------------------------------------------------------------
    // Icons (stroke-based, currentColor, same visual weight as core icons)
    // ---------------------------------------------------------------------------

    function bmIcon(kind, size) {
      const edge = typeof size === 'number' && size > 0 ? size : 15
      const common = {
        width: edge,
        height: edge,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        style: { display: 'block', pointerEvents: 'none' },
      }
      const starPath = 'm12 3.6 2.6 5.4 5.9.8-4.3 4.2 1.1 5.9L12 17l-5.3 2.9 1.1-5.9L3.5 9.8l5.9-.8z'
      if (kind === 'home') {
        return h('svg', common, [
          h('path', { key: 'a', d: 'M4 10.5 12 4l8 6.5' }),
          h('path', { key: 'b', d: 'M6 9.8V20h12V9.8' }),
          h('path', { key: 'c', d: 'M10.5 20v-5h3v5' }),
        ])
      }
      if (kind === 'star') return h('svg', common, h('path', { d: starPath }))
      if (kind === 'starFilled') {
        return h('svg', Object.assign({}, common, { fill: 'currentColor' }), h('path', { d: starPath }))
      }
      if (kind === 'gear') {
        return h('svg', common, [
          h('circle', { key: 'a', cx: 12, cy: 12, r: 3.1 }),
          h('path', {
            key: 'b',
            d: 'M12 3.2v2.1M12 18.7v2.1M4.8 12H2.7M21.3 12h-2.1M6.9 6.9 5.4 5.4M18.6 18.6l-1.5-1.5M17.1 6.9l1.5-1.5M5.4 18.6l1.5-1.5',
          }),
        ])
      }
      if (kind === 'close') {
        return h('svg', common, [
          h('path', { key: 'a', d: 'm6 6 12 12' }),
          h('path', { key: 'b', d: 'm18 6-12 12' }),
        ])
      }
      if (kind === 'up') {
        return h('svg', common, [h('path', { key: 'a', d: 'M12 19V5' }), h('path', { key: 'b', d: 'm6 11 6-6 6 6' })])
      }
      if (kind === 'down') {
        return h('svg', common, [h('path', { key: 'a', d: 'M12 5v14' }), h('path', { key: 'b', d: 'm6 13 6 6 6-6' })])
      }
      if (kind === 'pencil') {
        return h('svg', common, [
          h('path', { key: 'a', d: 'm4 20 1.2-4.2L16 5a2.1 2.1 0 0 1 3 3L8.2 18.8z' }),
          h('path', { key: 'b', d: 'm14.5 6.5 3 3' }),
        ])
      }
      if (kind === 'trash') {
        return h('svg', common, [
          h('path', { key: 'a', d: 'M4 7h16' }),
          h('path', { key: 'b', d: 'M9.5 7V4.8h5V7' }),
          h('path', { key: 'c', d: 'M6.5 7 7.4 20h9.2L17.5 7' }),
          h('path', { key: 'd', d: 'M10 11v6M14 11v6' }),
        ])
      }
      if (kind === 'search') {
        return h('svg', common, [
          h('circle', { key: 'a', cx: 11, cy: 11, r: 6.4 }),
          h('path', { key: 'b', d: 'm16 16 4.2 4.2' }),
        ])
      }
      if (kind === 'external') {
        return h('svg', common, [
          h('path', { key: 'a', d: 'M14 4h6v6' }),
          h('path', { key: 'b', d: 'M20 4 11 13' }),
          h('path', { key: 'c', d: 'M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5' }),
        ])
      }
      if (kind === 'plus') {
        return h('svg', common, [h('path', { key: 'a', d: 'M12 5v14' }), h('path', { key: 'b', d: 'M5 12h14' })])
      }
      return null
    }

    // Small line-art illustrations for the three engine cards. Inline SVG on
    // purpose: it inherits the current text colour (so it follows the theme and
    // the "in use" highlight), needs no network request and stays crisp on any
    // display. Each metaphor is distinct: an isolated window, a monitor and an
    // embedded frame.
    function bmEngineArt(kind) {
      const common = {
        width: 56,
        height: 56,
        viewBox: '0 0 56 56',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
        style: { display: 'block' },
      }
      const dot = (key, cx, opacity) => h('circle', {
        key,
        cx,
        cy: 18,
        r: 1.25,
        fill: 'currentColor',
        stroke: 'none',
        fillOpacity: opacity,
      })
      if (kind === 'dedicated') {
        return h('svg', common, [
          h('rect', { key: 'isolation', x: 3.5, y: 7.5, width: 49, height: 41, rx: 9, strokeOpacity: 0.3, strokeDasharray: '3.5 3.5' }),
          h('rect', { key: 'window', x: 10.5, y: 14.5, width: 35, height: 27, rx: 4.5 }),
          h('path', { key: 'bar', d: 'M10.5 21.5h35', strokeOpacity: 0.55 }),
          dot('dot1', 15.2, 0.75),
          dot('dot2', 19.7, 0.45),
          dot('dot3', 24.2, 0.28),
          h('path', { key: 'line1', d: 'M17 28h10', strokeOpacity: 0.55, strokeWidth: 1.5 }),
          h('path', { key: 'line2', d: 'M17 33h14', strokeOpacity: 0.45, strokeWidth: 1.5 }),
          h('path', { key: 'line3', d: 'M17 38h8', strokeOpacity: 0.35, strokeWidth: 1.5 }),
        ])
      }
      if (kind === 'system') {
        return h('svg', common, [
          h('rect', { key: 'screen', x: 5, y: 7, width: 46, height: 32, rx: 5 }),
          h('path', { key: 'bar', d: 'M5 15.5h46', strokeOpacity: 0.55 }),
          h('circle', { key: 'dot1', cx: 10.6, cy: 11.3, r: 1.25, fill: 'currentColor', stroke: 'none', fillOpacity: 0.7 }),
          h('circle', { key: 'dot2', cx: 15, cy: 11.3, r: 1.25, fill: 'currentColor', stroke: 'none', fillOpacity: 0.4 }),
          h('circle', { key: 'globe', cx: 28, cy: 26.5, r: 7.6 }),
          h('path', { key: 'equator', d: 'M20.4 26.5h15.2', strokeOpacity: 0.5, strokeWidth: 1.4 }),
          h('path', { key: 'meridian', d: 'M28 18.9c3 2.7 3 12.5 0 15.2M28 18.9c-3 2.7-3 12.5 0 15.2', strokeOpacity: 0.42, strokeWidth: 1.3 }),
          h('path', { key: 'stand', d: 'M28 39v6' }),
          h('path', { key: 'base', d: 'M19 50.2h18' }),
        ])
      }
      if (kind === 'webview') {
        return h('svg', common, [
          h('rect', { key: 'panel', x: 5, y: 8, width: 46, height: 40, rx: 6 }),
          h('path', { key: 'bar', d: 'M5 17h46', strokeOpacity: 0.55 }),
          h('circle', { key: 'dot1', cx: 10.6, cy: 12.6, r: 1.25, fill: 'currentColor', stroke: 'none', fillOpacity: 0.7 }),
          h('circle', { key: 'dot2', cx: 15, cy: 12.6, r: 1.25, fill: 'currentColor', stroke: 'none', fillOpacity: 0.4 }),
          h('rect', { key: 'embedded', x: 16, y: 23.5, width: 24, height: 17, rx: 4, strokeOpacity: 0.85, strokeDasharray: '3.2 2.6' }),
          h('path', { key: 'line1', d: 'M22 29.5h12', strokeOpacity: 0.5, strokeWidth: 1.4 }),
          h('path', { key: 'line2', d: 'M22 34h8', strokeOpacity: 0.38, strokeWidth: 1.4 }),
        ])
      }
      return null
    }

    function bmLetter(item) {
      const title = item && typeof item.title === 'string' ? item.title.trim() : ''
      const source = title || bmTitleFromUrl((item && item.url) || '')
      return (source.charAt(0) || '?').toUpperCase()
    }

    function bmLettersHue(url) {
      const text = String(url || '')
      let hash = 0
      for (let index = 0; index < text.length; index += 1) {
        hash = (hash * 31 + text.charCodeAt(index)) % 360
      }
      return hash
    }

    function bmLetterStyle(item) {
      const hue = bmLettersHue((item && item.url) || '')
      return {
        background:
          'color-mix(in srgb, hsl(' +
          hue +
          ' 68% 52%) 20%, var(--dsw-alias-bg-layer-2))',
        color:
          'color-mix(in srgb, hsl(' +
          hue +
          ' 62% 42%) 78%, var(--dsw-alias-label-primary))',
      }
    }

    // ---------------------------------------------------------------------------
    // Start page
    // ---------------------------------------------------------------------------

    function BMFavicon({ item }) {
      const src = item && item.favicon ? item.favicon : ''
      const [failed, setFailed] = React.useState(false)
      React.useEffect(() => {
        setFailed(false)
      }, [src])
      if (!src || failed) {
        return h(
          'span',
          { className: 'dbp-bm-fav', 'aria-hidden': true },
          h('span', { className: 'dbp-bm-favLetter', style: bmLetterStyle(item) }, bmLetter(item))
        )
      }
      return h(
        'span',
        { className: 'dbp-bm-fav', 'aria-hidden': true },
        h('img', {
          src,
          alt: '',
          draggable: false,
          onError: () => setFailed(true),
        })
      )
    }

    function BMQuickCard({ item, onOpen, onRemove }) {
      const label = (item && item.title) || bmTitleFromUrl(item && item.url)
      return h('div', { className: 'dbp-bm-card' }, [
        h(
          'button',
          {
            key: 'main',
            type: 'button',
            className: 'dbp-bm-cardMain',
            title: item.url,
            onClick: () => onOpen(item.url),
          },
          [h(BMFavicon, { key: 'fav', item }), h('span', { key: 'title', className: 'dbp-bm-cardTitle' }, label)]
        ),
        item.pinned
          ? h(
              'span',
              { key: 'pin', className: 'dbp-bm-pin', 'aria-hidden': true },
              bmIcon('starFilled', 10)
            )
          : null,
        h(
          'button',
          {
            key: 'remove',
            type: 'button',
            className: 'dbp-bm-cardDel',
            title: featureText('从常用网址中删除', 'Remove from quick links'),
            'aria-label': featureText('从常用网址中删除', 'Remove from quick links'),
            onClick: (event) => {
              if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
              onRemove(item.id)
            },
          },
          bmIcon('close', 12)
        ),
      ])
    }

    function BMSearchBar({ surface }) {
      const [value, setValue] = React.useState('')
      function submit(event) {
        if (event) event.preventDefault()
        const text = String(value || '').trim()
        if (!text) return
        try {
          if (surface && typeof surface.openUrl === 'function') surface.openUrl(text)
        } catch (error) {
          /* navigation is best-effort */
        }
        setValue('')
      }
      return h('form', { className: 'dbp-bm-search', onSubmit: submit }, [
        h('span', { key: 'icon', className: 'dbp-bm-searchIcon' }, bmIcon('search', 18)),
        h('input', {
          key: 'input',
          className: 'dbp-bm-searchInput',
          type: 'text',
          value,
          placeholder: featureText('搜索或输入网址', 'Search or enter a URL'),
          'aria-label': featureText('搜索或输入网址', 'Search or enter a URL'),
          spellCheck: false,
          autoComplete: 'off',
          onChange: (event) => setValue(event.target.value),
        }),
        h(
          'button',
          { key: 'go', type: 'submit', className: 'dbp-bm-searchGo' },
          featureText('前往', 'Go')
        ),
      ])
    }

    function BMQuickLinks({ surface }) {
      bmSurface = surface
      const snap = bmUseStore()
      const data = snap.data
      const pinned = []
      const others = []
      for (const item of data.items) (item.pinned ? pinned : others).push(item)
      const ordered = pinned.concat(others)
      const openLink = (url) => {
        try {
          if (surface && typeof surface.openUrl === 'function') surface.openUrl(url)
        } catch (error) {
          /* invalid stored URL: nothing to open */
        }
      }
      // "Manage" and "Add shortcut" open the quick-links section of the settings
      // dialog: these are quick edits, so a modal is the right weight (a full tab
      // pushed the start page away).
      const manage = () => {
        bmOpenSection = 'bookmarks'
        bmSetOpen(true)
      }
      const tiles = ordered.map((item) =>
        h(BMQuickCard, {
          key: item.id,
          item,
          onOpen: openLink,
          onRemove: bmRemoveItem,
        })
      )
      tiles.push(
        h(
          'button',
          {
            key: 'add-tile',
            type: 'button',
            className: 'dbp-bm-card dbp-bm-addTile',
            title: featureText('添加快捷方式', 'Add shortcut'),
            'aria-label': featureText('添加快捷方式', 'Add shortcut'),
            onClick: manage,
          },
          [
            h('span', { key: 'fav', className: 'dbp-bm-fav dbp-bm-addFav' }, bmIcon('plus', 22)),
            h(
              'span',
              { key: 'title', className: 'dbp-bm-cardTitle' },
              featureText('添加快捷方式', 'Add shortcut')
            ),
          ]
        )
      )
      const wallpaper = !!(data.background && data.background.kind === 'image' && data.background.image)
      return h('div', { className: 'dbp-bm-quick', 'data-wallpaper': wallpaper ? 'true' : 'false' }, [
        h('div', { key: 'tiles', className: 'dbp-bm-shortcuts' }, tiles),
        h('div', { key: 'meta', className: 'dbp-bm-meta' }, [
          h(
            'span',
            { key: 'counts', className: 'dbp-bm-metaText' },
            featureText(
              '已钉 ' + pinned.length + ' · 常用 ' + others.length,
              pinned.length + ' pinned · ' + others.length + ' quick links'
            )
          ),
          h(
            'button',
            { key: 'manage', type: 'button', className: 'dbp-bm-linkBtn', onClick: manage },
            featureText('管理', 'Manage')
          ),
        ]),
      ])
    }

    // ---------------------------------------------------------------------------
    // Toolbar actions: pin (address-bar end), settings menu entry, bookmarks bar
    // ---------------------------------------------------------------------------

    function BMAddressPin({ surface }) {
      const snap = bmUseStore()
      const data = snap.data
      const activeTab = surface && surface.activeTab ? surface.activeTab : null
      const activeUrl = activeTab && activeTab.url ? String(activeTab.url) : ''
      const item = activeUrl ? bmFindItemByUrl(data.items, activeUrl) : null
      const pinned = !!(item && item.pinned)
      const pinTitle = !activeUrl
        ? featureText('当前页不可钉住', 'This page cannot be pinned')
        : pinned
          ? featureText('取消钉住当前页', 'Unpin this page')
          : featureText('钉住当前页', 'Pin this page')
      return h(
        'button',
        {
          type: 'button',
          className: 'dbp-tool dbp-bm-toolPin',
          'data-on': pinned ? 'true' : 'false',
          title: pinTitle,
          'aria-label': pinTitle,
          'aria-pressed': pinned,
          disabled: !activeUrl,
          onClick: () => bmTogglePinnedForTab(surface),
        },
        bmIcon(pinned ? 'starFilled' : 'star')
      )
    }

    function BMSettingsMenu({ surface }) {
      return h(
        'button',
        {
          type: 'button',
          className: 'dbp-tool dbp-bm-menuItem',
          title: featureText('浏览器设置', 'Browser settings'),
          'aria-label': featureText('浏览器设置', 'Browser settings'),
          onClick: () => bmSetOpen(true),
        },
        [
          h('span', { key: 'icon', className: 'dbp-bm-menuIcon' }, bmIcon('gear', 16)),
          h('span', { key: 'label', className: 'dbp-menuLabel' }, featureText('浏览器设置', 'Browser settings')),
        ]
      )
    }

    function BMBookmarksBar({ surface }) {
      const snap = bmUseStore()
      const data = snap.data
      const pinned = data.items.filter((item) => item.pinned)
      const openLink = (url) => {
        try {
          if (surface && typeof surface.openUrl === 'function') surface.openUrl(url)
        } catch (error) {
          /* invalid stored URL: nothing to open */
        }
      }
      const entries = pinned.map((item) => {
        const label = item.title || bmTitleFromUrl(item.url)
        return h('div', { key: item.id, className: 'dbp-bmb-item' }, [
          h(
            'button',
            {
              key: 'link',
              type: 'button',
              className: 'dbp-bmb-link',
              title: label + ' — ' + item.url,
              onClick: () => openLink(item.url),
            },
            [
              h(BMFavicon, { key: 'fav', item }),
              h('span', { key: 'label', className: 'dbp-bmb-label' }, label),
            ]
          ),
          h(
            'button',
            {
              key: 'unpin',
              type: 'button',
              className: 'dbp-bmb-unpin',
              title: featureText('取消钉住', 'Unpin'),
              'aria-label': featureText('取消钉住', 'Unpin'),
              onClick: (event) => {
                if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
                bmPatchItem(item.id, { pinned: false })
              },
            },
            bmIcon('starFilled', 11)
          ),
        ])
      })
      if (!entries.length) {
        entries.push(h('div', { key: 'empty', className: 'dbp-bmb-empty' }, featureText('还没有固定的书签。用地址栏星标固定当前页。', 'No pinned bookmarks yet. Use the star in the address bar to pin a page.')))
      }
      entries.push(h('span', { key: 'sep', className: 'dbp-bmb-sep', 'aria-hidden': true }))
      entries.push(
        h(
          'button',
          {
            key: 'manage',
            type: 'button',
            className: 'dbp-bmb-manage',
            title: featureText('管理快捷方式', 'Manage shortcuts'),
            'aria-label': featureText('管理快捷方式', 'Manage shortcuts'),
            onClick: () => {
              // Same destination as the start page's Manage / Add shortcut entries.
              bmOpenSection = 'bookmarks'
              bmSetOpen(true)
            },
          },
          [h('span', { key: 'icon', className: 'dbp-bm-menuIcon' }, bmIcon('gear', 13)), h('span', { key: 't' }, featureText('管理', 'Manage'))]
        )
      )
      return h(
        'div',
        { className: 'dbp-bmb', role: 'toolbar', 'aria-label': featureText('书签栏', 'Bookmarks bar') },
        entries
      )
    }

    // ---------------------------------------------------------------------------
    // Settings dialog
    // ---------------------------------------------------------------------------

    function BMItemRow({ item, index, total, surface }) {
      const [editing, setEditing] = React.useState(false)
      const [titleDraft, setTitleDraft] = React.useState(item.title || '')
      const [urlDraft, setUrlDraft] = React.useState(item.url || '')
      const [error, setError] = React.useState('')
      const label = item.title || bmTitleFromUrl(item.url)

      function startEdit() {
        setTitleDraft(item.title || '')
        setUrlDraft(item.url || '')
        setError('')
        setEditing(true)
      }

      function saveEdit() {
        const normalized = bmNormalizeUrl(urlDraft)
        if (!normalized) {
          setError(featureText('请输入 http/https 网址', 'Enter an http/https URL'))
          return
        }
        bmPatchItem(item.id, {
          url: normalized,
          title: String(titleDraft || '').trim() || bmTitleFromUrl(normalized),
        })
        setEditing(false)
        setError('')
      }

      if (editing) {
        return h(React.Fragment, null, [
          h('div', { key: 'row', className: 'dbp-bm-row dbp-bm-rowEdit' }, [
            h('input', {
              key: 'title',
              className: 'dbp-bm-input',
              type: 'text',
              value: titleDraft,
              placeholder: featureText('标题', 'Title'),
              'aria-label': featureText('标题', 'Title'),
              spellCheck: false,
              onChange: (event) => setTitleDraft(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  saveEdit()
                }
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setEditing(false)
                }
              },
            }),
            h('input', {
              key: 'url',
              className: 'dbp-bm-input',
              type: 'text',
              value: urlDraft,
              placeholder: 'https://',
              'aria-label': featureText('网址', 'URL'),
              spellCheck: false,
              onChange: (event) => setUrlDraft(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  saveEdit()
                }
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setEditing(false)
                }
              },
            }),
            h(
              'button',
              { key: 'save', type: 'button', className: 'dbp-bm-primary', onClick: saveEdit },
              featureText('保存', 'Save')
            ),
            h(
              'button',
              { key: 'cancel', type: 'button', className: 'dbp-bm-ghost', onClick: () => setEditing(false) },
              featureText('取消', 'Cancel')
            ),
          ]),
          error ? h('div', { key: 'error', className: 'dbp-bm-err' }, error) : null,
        ])
      }

      return h('div', { className: 'dbp-bm-row' }, [
        h(BMFavicon, { key: 'fav', item }),
        h('div', { key: 'text', className: 'dbp-bm-rowText' }, [
          h('span', { key: 'title', className: 'dbp-bm-rowTitle', title: label }, label),
          h('span', { key: 'url', className: 'dbp-bm-rowUrl', title: item.url }, item.url),
        ]),
        h('div', { key: 'actions', className: 'dbp-bm-actions' }, [
          h(
            'button',
            {
              key: 'open',
              type: 'button',
              className: 'dbp-bm-mini',
              title: featureText('打开', 'Open'),
              'aria-label': featureText('打开', 'Open'),
              onClick: () => {
                try {
                  if (surface && typeof surface.openUrl === 'function') surface.openUrl(item.url)
                } catch (error) {
                  /* nothing to open */
                }
              },
            },
            bmIcon('external', 13)
          ),
          h(
            'button',
            {
              key: 'pin',
              type: 'button',
              className: 'dbp-bm-mini',
              'data-on': item.pinned ? 'true' : 'false',
              title: item.pinned ? featureText('取消钉住', 'Unpin') : featureText('钉住', 'Pin'),
              'aria-label': item.pinned ? featureText('取消钉住', 'Unpin') : featureText('钉住', 'Pin'),
              onClick: () => bmTogglePinItem(item.id),
            },
            bmIcon(item.pinned ? 'starFilled' : 'star', 13)
          ),
          h(
            'button',
            {
              key: 'up',
              type: 'button',
              className: 'dbp-bm-mini',
              title: featureText('上移', 'Move up'),
              'aria-label': featureText('上移', 'Move up'),
              disabled: index === 0,
              onClick: () => bmMoveItem(item.id, -1),
            },
            bmIcon('up', 13)
          ),
          h(
            'button',
            {
              key: 'down',
              type: 'button',
              className: 'dbp-bm-mini',
              title: featureText('下移', 'Move down'),
              'aria-label': featureText('下移', 'Move down'),
              disabled: index === total - 1,
              onClick: () => bmMoveItem(item.id, 1),
            },
            bmIcon('down', 13)
          ),
          h(
            'button',
            {
              key: 'edit',
              type: 'button',
              className: 'dbp-bm-mini',
              title: featureText('编辑', 'Edit'),
              'aria-label': featureText('编辑', 'Edit'),
              onClick: startEdit,
            },
            bmIcon('pencil', 13)
          ),
          h(
            'button',
            {
              key: 'del',
              type: 'button',
              className: 'dbp-bm-mini',
              title: featureText('删除', 'Remove'),
              'aria-label': featureText('删除', 'Remove'),
              onClick: () => bmRemoveItem(item.id),
            },
            bmIcon('trash', 13)
          ),
        ]),
      ])
    }

    function BMSettingsDialog({ data, surface, initialSection }) {
      const [homeDraft, setHomeDraft] = React.useState(data.homeUrl || '')
      const [homeError, setHomeError] = React.useState('')
      const [addTitle, setAddTitle] = React.useState('')
      const [addUrl, setAddUrl] = React.useState('')
      const [addError, setAddError] = React.useState('')
      const [addNotice, setAddNotice] = React.useState('')
      const [bgError, setBgError] = React.useState('')
      // Section comes in as a prop: reading a module-level flag inside the state
      // initialiser broke under React's double-invoked initialisers.
      const [section, setSection] = React.useState(initialSection || 'appearance')
      const engineMode = surface.engineMode
      const [engineCatalog, setEngineCatalog] = React.useState(null)
      const [engineCatalogError, setEngineCatalogError] = React.useState('')
      React.useEffect(() => {
        if (!surface.systemAvailable) return
        let alive = true
        fetch('/api/dsh-web-browser/browsers', { headers: { accept: 'application/json' } })
          .then((response) => response.json().then((data) => ({ response, data })))
          .then(({ response, data }) => {
            if (!alive) return
            if (!response.ok || !data || !data.ok) throw new Error((data && data.error) || '暂时读不到浏览器列表，请稍后重试')
            setEngineCatalog(data)
          })
          .catch((error) => { if (alive) setEngineCatalogError(String(error && error.message ? error.message : error)) })
        return () => { alive = false }
      }, [])
      const dedicated = engineCatalog?.browsers?.find((browser) => browser.dedicated)
      const systemBrowser = engineCatalog?.browsers?.find((browser) => !browser.dedicated && browser.supported !== false)
      // The engine no longer requires a plugin-owned Chromium: a system Edge or
      // Chrome is a supported target, so never present it as "unavailable".
      const engineFeedback = surface.fallback?.message || engineCatalogError || (engineCatalog && !dedicated && !systemBrowser
        ? featureText('没有检测到 Chrome / Edge / Chromium，系统引擎暂不可用。', 'No Chrome / Edge / Chromium was found, so the system engine is unavailable.')
        : engineCatalog && !dedicated && systemBrowser
          ? featureText('未检测到独立 Chromium，将使用本机浏览器 ' + systemBrowser.name + '。',
            'Dedicated Chromium was not found; the local ' + systemBrowser.name + ' will be used.')
          : '')
      const engineSettings = surface.engineSettings || {}
      const catalogBrowsers = Array.isArray(engineCatalog && engineCatalog.browsers) ? engineCatalog.browsers : []
      const installedBrowsers = Array.isArray(engineCatalog && engineCatalog.installedBrowsers) ? engineCatalog.installedBrowsers : []
      // Only browsers installed on this machine belong in the dropdown: the
      // plugin-owned Chromium is the other mode of the local-engine card, and
      // "auto" would silently prefer it again, which would make the dropdown lie.
      const localBrowsers = []
      for (const browser of catalogBrowsers.concat(installedBrowsers)) {
        if (!browser || !browser.id || browser.dedicated || browser.supported === false) continue
        if (localBrowsers.some((item) => item.id === browser.id && item.path === browser.path)) continue
        localBrowsers.push(browser)
      }
      function browserKey(browser) {
        return browser.path || browser.id
      }
      // The dropdown shows the saved selection (browserPath is the durable part);
      // when the plugin-owned Chromium is in use it falls back to the first
      // detected local browser, which is the local mode's default.
      const savedLocal = localBrowsers.find((browser) => engineSettings.browserPath
        ? browser.path === engineSettings.browserPath
        : Boolean(engineSettings.browser) && engineSettings.browser !== 'auto' && engineSettings.browser !== 'dedicated' && engineSettings.browser === browser.id)
      const selectedLocal = savedLocal || localBrowsers[0] || null
      // Core keeps both local-engine variants under one engine ("system"), so the
      // active mode is derived from the saved settings exactly like the old
      // separate cards did: browser "dedicated" (or the auto default that prefers
      // it) is the plugin-owned Chromium, a concrete browser path is a local
      // browser. A first-class "dedicated" mode is honoured when core exposes it.
      const dedicatedSettings = engineSettings.browser === 'dedicated' ||
        (Boolean(dedicated) && !engineSettings.browserPath && (!engineSettings.browser || engineSettings.browser === 'auto'))
      const localEngineCurrent = engineMode === 'system' || engineMode === 'dedicated'
      const dedicatedRunning = localEngineCurrent &&
        (engineMode === 'dedicated' || engineSettings.mode === 'dedicated' || dedicatedSettings)
      const dedicatedPreferred = dedicatedRunning ||
        (!localEngineCurrent && (engineSettings.mode === 'dedicated' || dedicatedSettings))
      const engineChoice = dedicatedPreferred ? 'dedicated' : 'system'
      function pickLocalBrowser(browser) {
        if (!browser) return
        surface.setEngineMode('system', {
          browser: browser.id,
          browserPath: browser.path,
          retry: true,
        })
      }
      function chooseLocalBrowser(event) {
        const value = String(event && event.target ? event.target.value : '')
        pickLocalBrowser(localBrowsers.find((browser) => browserKey(browser) === value))
      }
      function activateDedicatedEngine() {
        // Integrator note: core's setEngineMode() understands "system" and
        // "webview" only and maps every other mode to webview, so the
        // plugin-owned Chromium is still activated as the system engine with
        // browser "dedicated" (what the old separate card called). If core grows
        // a first-class "dedicated" mode, this single call becomes
        // surface.setEngineMode('dedicated', { browserPath: '', retry: true }).
        if (!dedicated) return
        // The Host addresses engines by executable path and treats an empty value
        // as "auto", so the plugin-owned Chromium's real path has to travel with
        // the request: without it the switch silently kept the current browser.
        surface.setEngineMode('system', { browser: 'dedicated', browserPath: dedicated.path || '', retry: true })
      }
      function activateEngine(engine) {
        if (engine === 'webview') {
          if (engineMode !== 'webview') surface.setEngineMode('webview')
          return
        }
        if (engine === 'dedicated') {
          if (localEngineCurrent && dedicatedRunning) return
          activateDedicatedEngine()
          return
        }
        if (localEngineCurrent && !dedicatedRunning) return
        pickLocalBrowser(selectedLocal)
      }
      function chooseEngineMode(mode) {
        if (mode === 'dedicated') {
          if (!dedicated) return
          if (localEngineCurrent && dedicatedRunning) return
          activateDedicatedEngine()
          return
        }
        if (localBrowsers.length === 0) return
        if (localEngineCurrent && !dedicatedRunning) return
        pickLocalBrowser(selectedLocal)
      }
      const localEngineDescription = engineChoice === 'dedicated'
        ? (dedicated
            ? featureText('插件自带的 Chrome for Testing，独立进程和 profile 运行，不占用日常浏览器。',
              'The plugin’s own Chrome for Testing, running in a dedicated process and profile that leave your everyday browser alone.')
            : featureText('还没有检测到插件自带的 Chrome for Testing。可以先使用本机浏览器，安装后再回来切换。',
              'The plugin’s own Chrome for Testing is not installed yet. Use a local browser for now and switch once it is.'))
        : (selectedLocal
            ? featureText('使用本机已安装的 ' + selectedLocal.name + '，运行在插件自己的 profile 里。',
              'Uses the ' + selectedLocal.name + ' installed here, in the plugin’s own profile.')
            : localBrowsers.length
              ? featureText('使用本机已安装的浏览器，运行在插件自己的 profile 里。',
                'Uses a browser installed here, in the plugin’s own profile.')
              : featureText('没有检测到可用的 Chrome / Edge / Chromium。', 'No usable Chrome / Edge / Chromium was found.'))
      const localEnginePros = engineChoice === 'dedicated'
        ? [
            featureText('完整 Chromium，网站兼容性最好', 'Full Chromium: best site compatibility'),
            featureText('插件独立 profile，登录态与日常浏览器分开', 'Isolated plugin profile, separate sign-in state'),
            featureText('不依赖本机安装的浏览器', 'Does not depend on a browser installed on this machine'),
          ]
        : [
            featureText('直接用本机已安装的浏览器，不必额外下载', 'Uses a browser already installed here'),
            featureText('插件独立 profile，登录态与日常浏览器分开', 'Isolated plugin profile, separate sign-in state'),
            featureText('页面权限、下载、文件选择都直连引擎', 'Permissions, downloads and file pickers talk to the engine'),
          ]
      const localEngineCons = engineChoice === 'dedicated'
        ? [
            featureText('需要额外安装插件自带的 Chromium', 'Needs the plugin’s bundled Chromium installed'),
            featureText('企业策略或隔离环境可能限制独立进程', 'Some corporate policies block the extra process'),
          ]
        : [
            featureText('需要本机安装 Chrome / Edge / Chromium', 'Needs Chrome / Edge / Chromium installed'),
            featureText('企业策略或隔离环境可能限制独立进程', 'Some corporate policies block the extra process'),
            // macOS hands an "open URL" request to the running app instance, which
            // is this engine: links clicked anywhere else can land in the panel.
            featureText(
              '系统里点击的网页链接可能由插件的浏览器接走（同一应用实例），需要互不干扰请用独立 Chromium',
              'Links opened elsewhere can be taken over by the plugin browser (same app instance); use the dedicated Chromium for isolation',
            ),
          ]
      function renderBrowserSelect() {
        const selectedKey = selectedLocal ? browserKey(selectedLocal) : ''
        const placeholder = engineCatalogError
          ? featureText('读取浏览器列表失败，请稍后重试', 'Could not read the browser list; try again later')
          : engineCatalog
            ? featureText('未检测到本机浏览器', 'No local browser found')
            : featureText('正在读取本机浏览器…', 'Reading installed browsers…')
        return h('div', {
          key: 'browserPicker',
          className: 'dbp-enginePicker',
          'data-engine-interactive': 'true',
          onClick: (event) => event.stopPropagation(),
          onKeyDown: (event) => event.stopPropagation(),
        }, [
          h('label', {
            key: 'label',
            className: 'dbp-enginePickerLabel',
            htmlFor: 'dbp-engine-browser-select',
          }, featureText('本机检索到的浏览器', 'Browsers found on this machine')),
          h('select', {
            key: 'select',
            id: 'dbp-engine-browser-select',
            className: 'dbp-engineSelect',
            value: selectedKey,
            title: selectedKey || placeholder,
            disabled: localBrowsers.length === 0,
            'aria-label': featureText('本机检索到的浏览器', 'Browsers found on this machine'),
            onChange: chooseLocalBrowser,
          }, localBrowsers.length > 0
            ? localBrowsers.map((browser) => h('option', {
                key: browserKey(browser),
                value: browserKey(browser),
                title: browser.path,
              }, browser.name))
            : h('option', { key: 'empty', value: '' }, placeholder)),
          selectedKey ? h('div', { key: 'path', className: 'dbp-engineSelectPath', title: selectedKey }, selectedKey) : null,
        ])
      }
      function renderEngineModeSwitch() {
        const option = (mode, label, enabled) => h('label', {
          key: mode,
          className: 'dbp-engineModeBtn',
          'data-on': engineChoice === mode ? 'true' : 'false',
          'data-disabled': enabled ? 'false' : 'true',
          onClick: (event) => {
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
            // Clicking the already checked radio emits no change event; treat it
            // as "select this engine", exactly like clicking anywhere on the card.
            if (engineChoice === mode) activateEngine(mode)
          },
        }, [
          h('input', {
            key: 'radio',
            type: 'radio',
            className: 'dbp-engineModeInput',
            name: 'dbp-engine-mode',
            value: mode,
            checked: engineChoice === mode,
            disabled: !enabled,
            onChange: () => chooseEngineMode(mode),
          }),
          h('span', { key: 'text', className: 'dbp-engineModeText' }, label),
        ])
        return h('div', {
          key: 'engineModes',
          className: 'dbp-engineModes',
          role: 'radiogroup',
          'aria-label': featureText('本地引擎模式', 'Local engine mode'),
        }, [
          option('dedicated', featureText('独立 Chromium', 'Dedicated Chromium'), Boolean(dedicated)),
          option('system', featureText('本机浏览器', 'Local browser'), localBrowsers.length > 0),
        ])
      }
      function renderEngineCard(options) {
        const current = Boolean(options.current)
        const waiting = current && options.system && !surface.systemReady
        return h('section', {
          key: options.key,
          className: 'dbp-engineCard',
          'data-current': current ? 'true' : 'false',
          'data-clickable': 'true',
          role: 'group',
          tabIndex: 0,
          'aria-label': options.name,
          'aria-current': current ? 'true' : undefined,
          onClick: (event) => {
            const target = event && event.target
            if (target && typeof target.closest === 'function' && target.closest('[data-engine-interactive]')) return
            options.onActivate()
          },
          onKeyDown: (event) => {
            // Only the card itself activates on Enter/Space; the mode radios and
            // the browser select keep their own keyboard behaviour.
            if (!event || event.target !== event.currentTarget) return
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            options.onActivate()
          },
        }, [
          h('div', { key: 'header', className: 'dbp-engineCardHeader' }, [
            h('strong', { key: 'name' }, options.name),
            current ? h('span', { key: 'status', role: 'status' }, waiting
              ? featureText('正在启动…', 'Starting…') : featureText('使用中', 'In use')) : null,
          ]),
          h('div', { key: 'art', className: 'dbp-engineCardArt' }, bmEngineArt(options.art)),
          options.extra || null,
          h('p', { key: 'desc' }, options.description),
          options.extraAfter || null,
          h('div', { key: 'traits', className: 'dbp-engineTraits' }, [
            h('div', { key: 'pros', className: 'dbp-engineTrait' }, [
              h('span', { key: 'label', className: 'dbp-engineTraitLabel' }, featureText('优点', 'Pros')),
              ...(options.pros || []).map((text, index) =>
                h('span', { key: 'pro' + index, className: 'dbp-engineTraitItem' }, text)),
            ]),
            h('div', { key: 'cons', className: 'dbp-engineTrait' }, [
              h('span', { key: 'label', className: 'dbp-engineTraitLabel' }, featureText('注意', 'Trade-offs')),
              ...(options.cons || []).map((text, index) =>
                h('span', { key: 'con' + index, className: 'dbp-engineTraitItem' }, text)),
            ]),
          ]),
        ])
      }
      const background = bmNormalizeBackground(data.background)
      const [bgUrl, setBgUrl] = React.useState(() => {
        return background.kind === 'image' && !background.image.startsWith('data:') ? background.image : ''
      })
      // Keep the URL field in step with the stored background: picking a bundled
      // preset used to leave the previous address showing next to the new preview.
      React.useEffect(() => {
        setBgUrl(background.kind === 'image' && !background.image.startsWith('data:') ? background.image : '')
      }, [background.kind, background.image])

      function commitBgUrl() {
        const trimmed = String(bgUrl || '').trim()
        if (!trimmed) {
          setBgError('')
          bmSetBackground({ kind: 'image', image: '' })
          return
        }
        const safe = bmSafeImageUrl(trimmed)
        if (!safe) {
          setBgError(featureText('请输入 http/https 图片地址', 'Enter an http/https image URL'))
          return
        }
        setBgError('')
        bmSetBackground({ kind: 'image', image: safe })
        setBgUrl(safe)
      }

      function pickBackgroundFile(event) {
        const input = event && event.target
        const file = input && input.files && input.files[0]
        if (input) input.value = ''
        if (!file) return
        if (!/^image\//i.test(String(file.type || ''))) {
          setBgError(featureText('请选择图片文件', 'Choose an image file'))
          return
        }
        if (file.size > 2000000) {
          setBgError(featureText('图片超过 2MB，请换小图或使用图片 URL', 'Image is over 2MB; use a smaller file or an image URL'))
          return
        }
        try {
          const reader = new FileReader()
          reader.onload = () => {
            const value = typeof reader.result === 'string' ? reader.result : ''
            if (!value) {
              setBgError(featureText('读取图片失败', 'Could not read the image'))
              return
            }
            setBgError('')
            bmSetBackground({ kind: 'image', image: value })
            setBgUrl('')
          }
          reader.onerror = () => setBgError(featureText('读取图片失败', 'Could not read the image'))
          reader.readAsDataURL(file)
        } catch (error) {
          setBgError(featureText('读取图片失败', 'Could not read the image'))
        }
      }

      function commitHome() {
        const trimmed = String(homeDraft || '').trim()
        if (!trimmed) {
          setHomeError('')
          bmSetHomeUrl('')
          setHomeDraft('')
          return true
        }
        const normalized = bmNormalizeUrl(trimmed)
        if (!normalized) {
          setHomeError(featureText('请输入 http/https 网址', 'Enter an http/https URL'))
          return false
        }
        setHomeError('')
        bmSetHomeUrl(normalized)
        setHomeDraft(normalized)
        return true
      }

      function close() {
        commitHome()
        bmSetOpen(false)
      }

      function submitAdd(event) {
        if (event) event.preventDefault()
        const result = bmAddItem({ url: addUrl, title: addTitle, pinned: false })
        if (result === 'invalid') {
          setAddNotice('')
          setAddError(featureText('请输入 http/https 网址', 'Enter an http/https URL'))
          return
        }
        if (result === 'exists') {
          setAddError('')
          setAddNotice(featureText('该网址已在列表中', 'This URL is already in the list'))
          setAddTitle('')
          setAddUrl('')
          return
        }
        setAddError('')
        setAddNotice('')
        setAddTitle('')
        setAddUrl('')
      }

      const dialogRef = React.useRef(null)
      React.useEffect(() => {
        const previousFocus = document.activeElement
        const dialog = dialogRef.current
        dialog?.querySelector('button')?.focus()
        return () => {
          if (previousFocus?.isConnected) previousFocus.focus()
          if (bmOpen) {
            bmOpen = false
            bmSnapshot = null
          }
        }
      }, [])

      function handleDialogKey(event) {
        if (event.key === 'Escape') {
          event.preventDefault()
          close()
        }
        if (event.key !== 'Tab') return
        const controls = [...dialogRef.current.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href]')]
          .filter((control) => control.getClientRects().length > 0)
        const first = controls[0]
        const last = controls.at(-1)
        if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
          event.preventDefault()
          if (event.shiftKey) last?.focus()
          else first?.focus()
        }
      }

      const title = featureText('浏览器设置', 'Browser settings')

      return h(
        'div',
        {
          className: 'dbp-bm-overlay',
          onClick: (event) => {
            if (event.target === event.currentTarget) close()
          },
        },
        h(
          'div',
          {
            className: 'dbp-bm-dialog',
            ref: dialogRef,
            onKeyDown: handleDialogKey,
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': title,
            onClick: (event) => event.stopPropagation(),
          },
          [
            h('div', { key: 'head', className: 'dbp-bm-head' }, [
              h('div', { key: 'title', className: 'dbp-bm-title' }, title),
              h(
                'button',
                {
                  key: 'close',
                  type: 'button',
                  className: 'dbp-bm-mini',
                  title: featureText('关闭', 'Close'),
                  'aria-label': featureText('关闭', 'Close'),
                  onClick: close,
                },
                bmIcon('close', 14)
              ),
            ]),
            h('div', { key: 'sections', className: 'dbp-bm-sections', role: 'tablist', 'aria-label': featureText('设置分类', 'Settings sections') },
              [
                // Engine last: it is set once and then rarely touched, while the
                // start page and shortcuts are what people keep adjusting.
                ['appearance', featureText('外观与起始页', 'Appearance')],
                ['bookmarks', featureText('书签 · 快捷方式', 'Bookmarks · Shortcuts')],
                ['engine', featureText('浏览引擎', 'Engine')],
              ].filter(([id]) => id !== 'engine' || surface.systemAvailable).map(([id, label]) =>
                h('button', {
                  key: id, type: 'button', role: 'tab', className: 'dbp-bm-sectionTab',
                  'data-on': section === id ? 'true' : 'false', 'aria-selected': section === id,
                  onClick: () => setSection(id),
                }, label)
              )
            ),
            h('div', { key: 'body', className: 'dbp-bm-body' }, [
              surface.systemAvailable ? h('div', { key: 'engine', className: 'dbp-bm-field', style: { display: section === 'engine' ? '' : 'none' } }, [
                h('div', { key: 'label', className: 'dbp-bm-label' }, featureText('浏览引擎', 'Browser engine')),
                h('div', { key: 'modes', className: 'dbp-engineCards' }, [
                  renderEngineCard({
                    key: 'local',
                    system: true,
                    name: featureText('本地引擎', 'Local engine'),
                    description: localEngineDescription,
                    art: engineChoice === 'dedicated' ? 'dedicated' : 'system',
                    current: localEngineCurrent,
                    extra: renderEngineModeSwitch(),
                    extraAfter: engineChoice === 'system' ? renderBrowserSelect() : null,
                    pros: localEnginePros,
                    cons: localEngineCons,
                    onActivate: () => activateEngine(engineChoice),
                  }),
                  renderEngineCard({
                    key: 'webview',
                    name: featureText('内置浏览器', 'Built-in browser'),
                    description: featureText('不启动额外浏览器进程，直接在 DSH 内嵌渲染，本地浏览器起不来时仍可浏览。',
                      'No extra browser process: renders inside DSH and keeps working when a local browser cannot start.'),
                    art: 'webview',
                    current: engineMode === 'webview',
                    pros: [
                      featureText('不用额外进程，启动快、占用低', 'No extra process: fast start, low overhead'),
                      featureText('系统浏览器起不来时也能继续用', 'Keeps working when the system browser cannot start'),
                      featureText('适合 Web 端和受限环境', 'Good for the Web UI and restricted environments'),
                    ],
                    cons: [
                      featureText('能力受 DSH 宿主限制，部分站点无法嵌入', 'Limited by the DSH host; some sites refuse embedding'),
                      featureText('依赖系统 WebView 版本', 'Depends on the system WebView version'),
                    ],
                    onActivate: () => activateEngine('webview'),
                  }),
                ]),
                engineFeedback ? h('div', { key: 'feedback', className: 'dbp-bm-hint', role: 'status' }, engineFeedback) : null,
              ]) : null,
              h('div', { key: 'home', className: 'dbp-bm-field', style: { display: section === 'appearance' ? '' : 'none' } }, [
                h('div', { key: 'label', className: 'dbp-bm-label' }, featureText('主页网址', 'Home URL')),
                h('input', {
                  key: 'input',
                  className: 'dbp-bm-input',
                  type: 'text',
                  value: homeDraft,
                  placeholder: 'https://www.example.com/',
                  'aria-label': featureText('主页网址', 'Home URL'),
                  spellCheck: false,
                  onChange: (event) => {
                    setHomeDraft(event.target.value)
                    if (homeError) setHomeError('')
                  },
                  onBlur: () => {
                    commitHome()
                  },
                  onKeyDown: (event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      commitHome()
                      if (event.currentTarget && typeof event.currentTarget.blur === 'function') {
                        event.currentTarget.blur()
                      }
                    }
                  },
                }),
                homeError ? h('div', { key: 'error', className: 'dbp-bm-err' }, homeError) : null,
                h(
                  'div',
                  { key: 'hint', className: 'dbp-bm-hint' },
                  featureText(
                    '工具栏的主页按钮会打开这个网址；留空表示不设置主页。',
                    'The Home button in the toolbar opens this URL. Leave it empty for no home page.'
                  )
                ),
              ]),
              h('div', { key: 'mode', className: 'dbp-bm-field', style: { display: section === 'appearance' ? '' : 'none' } }, [
                h(
                  'div',
                  { key: 'label', className: 'dbp-bm-label' },
                  featureText('新标签页打开', 'New tab opens')
                ),
                h('div', { key: 'seg', className: 'dbp-bm-seg' }, [
                  h(
                    'button',
                    {
                      key: 'start',
                      type: 'button',
                      className: 'dbp-bm-segBtn',
                      'data-on': data.newTabMode === 'start' ? 'true' : 'false',
                      onClick: () => bmSetNewTabMode('start'),
                    },
                    featureText('起始页', 'Start page')
                  ),
                  h(
                    'button',
                    {
                      key: 'home',
                      type: 'button',
                      className: 'dbp-bm-segBtn',
                      'data-on': data.newTabMode === 'home' ? 'true' : 'false',
                      onClick: () => bmSetNewTabMode('home'),
                    },
                    featureText('主页', 'Home page')
                  ),
                ]),
                data.newTabMode === 'home' && !data.homeUrl
                  ? h(
                      'div',
                      { key: 'warn', className: 'dbp-bm-hint' },
                      featureText(
                        '还没有设置主页网址，新标签页仍会显示起始页。',
                        'No home URL set yet, so new tabs still show the start page.'
                      )
                    )
                  : null,
              ]),
              h('div', { key: 'background', className: 'dbp-bm-field', style: { display: section === 'appearance' ? '' : 'none' } }, [
                h(
                  'div',
                  { key: 'label', className: 'dbp-bm-label' },
                  featureText('起始页背景', 'Start page background')
                ),
                h('div', { key: 'seg', className: 'dbp-bm-seg' }, [
                  h(
                    'button',
                    {
                      key: 'default',
                      type: 'button',
                      className: 'dbp-bm-segBtn',
                      'data-on': background.kind === 'default' ? 'true' : 'false',
                      onClick: () => bmSetBackground({ kind: 'default' }),
                    },
                    featureText('默认', 'Default')
                  ),
                  h(
                    'button',
                    {
                      key: 'color',
                      type: 'button',
                      className: 'dbp-bm-segBtn',
                      'data-on': background.kind === 'color' ? 'true' : 'false',
                      onClick: () => bmSetBackground({ kind: 'color' }),
                    },
                    featureText('纯色', 'Solid')
                  ),
                  h(
                    'button',
                    {
                      key: 'image',
                      type: 'button',
                      className: 'dbp-bm-segBtn',
                      'data-on': background.kind === 'image' ? 'true' : 'false',
                      onClick: () => bmSetBackground({ kind: 'image' }),
                    },
                    featureText('图片', 'Image')
                  ),
                ]),
                h('div', { key: 'presets', className: 'dbp-bm-presets', role: 'group', 'aria-label': featureText('内置壁纸', 'Bundled wallpapers') },
                  BM_BACKGROUND_PRESETS.map((preset) =>
                    h('button', {
                      key: preset.file,
                      type: 'button',
                      className: 'dbp-bm-preset',
                      'data-on': background.image === bmPresetUrl(preset.file) ? 'true' : 'false',
                      title: featureText(preset.zh, preset.en),
                      onClick: () => bmSetBackground({ kind: 'image', image: bmPresetUrl(preset.file) }),
                    }, [
                      h('img', {
                        key: 'img',
                        className: 'dbp-bm-presetImg',
                        src: bmPresetUrl(preset.file),
                        alt: '',
                        loading: 'lazy',
                        referrerPolicy: 'no-referrer',
                      }),
                      h('span', { key: 'label', className: 'dbp-bm-presetLabel' }, featureText(preset.zh, preset.en)),
                    ])
                  )
                ),
                background.kind === 'color'
                  ? h('div', { key: 'colorRow', className: 'dbp-bm-bgRow' }, [
                      h('input', {
                        key: 'color',
                        type: 'color',
                        className: 'dbp-bm-color',
                        value: background.color,
                        'aria-label': featureText('背景色', 'Background color'),
                        onChange: (event) => bmSetBackground({ kind: 'color', color: event.target.value }),
                      }),
                      h(
                        'span',
                        { key: 'hint', className: 'dbp-bm-hint' },
                        featureText(
                          '内容区会自动叠加可读性遮罩。',
                          'A readability overlay is added automatically.'
                        )
                      ),
                    ])
                  : null,
                background.kind === 'image'
                  ? h('div', { key: 'imageRow', className: 'dbp-bm-bgRow' }, [
                      h('input', {
                        key: 'url',
                        className: 'dbp-bm-input',
                        type: 'text',
                        value: bgUrl,
                        placeholder: 'https://…/background.jpg',
                        'aria-label': featureText('背景图片地址', 'Background image URL'),
                        spellCheck: false,
                        onChange: (event) => {
                          setBgUrl(event.target.value)
                          if (bgError) setBgError('')
                        },
                        onBlur: () => commitBgUrl(),
                        onKeyDown: (event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            commitBgUrl()
                          }
                        },
                      }),
                      h(
                        'label',
                        { key: 'file', className: 'dbp-bm-file' },
                        [
                          featureText('本地图片', 'Local image'),
                          h('input', {
                            key: 'input',
                            type: 'file',
                            accept: 'image/*',
                            style: { display: 'none' },
                            onChange: pickBackgroundFile,
                          }),
                        ]
                      ),
                      h(
                        'button',
                        {
                          key: 'clear',
                          type: 'button',
                          className: 'dbp-bm-ghost',
                          onClick: () => {
                            setBgUrl('')
                            setBgError('')
                            bmSetBackground({ kind: 'image', image: '' })
                          },
                        },
                        featureText('清除', 'Clear')
                      ),
                    ])
                  : null,
                background.kind === 'image' && background.image
                  ? h('div', { key: 'wallpaper', className: 'dbp-bm-wallpaperLabel' }, featureText('当前壁纸：', 'Current wallpaper: ') + (background.image.startsWith('data:') ? featureText('本地图片', 'Local image') : bmTitleFromUrl(background.image)))
                  : null,
                bgError ? h('div', { key: 'error', className: 'dbp-bm-err' }, bgError) : null,
                background.kind === 'default'
                  ? h(
                      'div',
                      { key: 'hint', className: 'dbp-bm-hint' },
                      featureText('默认使用柔和渐变背景。', 'The default is a soft gradient.')
                    )
                  : null,
              ]),
              h('div', { key: 'items', className: 'dbp-bm-field', style: { display: section === 'bookmarks' ? '' : 'none' } }, [
                h('div', { key: 'head', className: 'dbp-bm-sectionHead' }, [
                  h(
                    'span',
                    { key: 'label' },
                    featureText('书签 · 快捷方式', 'Bookmarks · Shortcuts') + ' · ' + data.items.length
                  ),
                ]),
                data.items.length > 0
                  ? h(
                      'div',
                      { key: 'list', className: 'dbp-bm-list' },
                      data.items.map((item, index) =>
                        h(BMItemRow, {
                          key: item.id,
                          item,
                          index,
                          total: data.items.length,
                          surface,
                        })
                      )
                    )
                  : h(
                      'div',
                      { key: 'empty', className: 'dbp-bm-hint' },
                      featureText('还没有常用网址，在下面添加一个。', 'No quick links yet — add one below.')
                    ),
                h('div', { key: 'add', className: 'dbp-bm-add' }, [
                  h('input', {
                    key: 'title',
                    className: 'dbp-bm-input',
                    type: 'text',
                    value: addTitle,
                    placeholder: featureText('标题（可选）', 'Title (optional)'),
                    'aria-label': featureText('标题', 'Title'),
                    spellCheck: false,
                    onChange: (event) => setAddTitle(event.target.value),
                  }),
                  h('input', {
                    key: 'url',
                    className: 'dbp-bm-input',
                    type: 'text',
                    value: addUrl,
                    placeholder: 'https://',
                    'aria-label': featureText('网址', 'URL'),
                    spellCheck: false,
                    onChange: (event) => {
                      setAddUrl(event.target.value)
                      if (addError) setAddError('')
                      if (addNotice) setAddNotice('')
                    },
                    onKeyDown: (event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        submitAdd()
                      }
                    },
                  }),
                  h(
                    'button',
                    { key: 'submit', type: 'button', className: 'dbp-bm-primary', onClick: submitAdd },
                    featureText('添加', 'Add')
                  ),
                ]),
                addError ? h('div', { key: 'error', className: 'dbp-bm-err' }, addError) : null,
                addNotice ? h('div', { key: 'notice', className: 'dbp-bm-hint' }, addNotice) : null,
                h(
                  'div',
                  { key: 'scope', className: 'dbp-bm-hint' },
                  featureText(
                    '这些网址由所有工作区共用，可钉住、排序和删除。',
                    'These links are shared across all workspaces. Pin, reorder or remove them here.'
                  )
                ),
              ]),
            ]),
            h('div', { key: 'foot', className: 'dbp-bm-foot' }, [
              h(
                'button',
                {
                  key: 'reset',
                  type: 'button',
                  style: {
                    marginRight: 'auto',
                    border: 0,
                    background: 'transparent',
                    color: 'inherit',
                    opacity: 0.65,
                    cursor: 'pointer',
                    fontSize: 12,
                    padding: '0 4px',
                    fontFamily: 'inherit',
                  },
                  onClick: () => resetPluginState(surface),
                },
                featureText('恢复默认设置…', 'Reset to defaults…')
              ),
              h(
                'button',
                { key: 'done', type: 'button', className: 'dbp-bm-primary', onClick: close },
                featureText('完成', 'Done')
              ),
            ]),
          ]
        )
      )
    }

    /**
     * Restore the plugin to a fresh-install state: wipe the on-disk profile (the
     * Host keeps downloaded files) and every dsh-web-browser localStorage key, then
     * reload so the panel starts from defaults. Used for release verification.
     */
    async function resetPluginState(surface) {
      const confirmed = window.confirm(
        featureText(
          '清除插件数据并恢复默认设置？\n\n会删除：浏览器配置与登录态、标签会话、插件设置。\n保留：已下载的文件。\n\n清除后页面会重新加载。',
          'Clear plugin data and restore defaults?\n\nRemoves: browser profile and sign-ins, tab sessions, plugin settings.\nKeeps: downloaded files.\n\nThe page reloads afterwards.',
        )
      )
      if (!confirmed) return
      let cleared = false
      let error = ''
      try {
        const response = await window.fetch('/api/dsh-web-browser/reset', { method: 'POST' })
        const data = await response.json().catch(() => ({}))
        cleared = response.ok && data.ok !== false
        if (!cleared) error = String(data.error || response.statusText || '')
      } catch (failure) {
        error = String(failure?.message || failure)
      }
      try {
        const keys = Object.keys(window.localStorage).filter((key) => key.indexOf('dsh-web-browser') === 0)
        for (const key of keys) window.localStorage.removeItem(key)
      } catch (failure) {
        /* storage may be unavailable */
      }
      if (!cleared) {
        // An older Host may not expose the reset route yet (it is registered by
        // the main process, so it only appears after a DSH restart). The stored
        // settings are cleared either way; report the disk part and reload so the
        // panel starts from defaults.
        console.warn('[dsh-web-browser] reset route unavailable:', error || 'unknown')
      }
      window.location.reload()
    }

    function BMSettings({ surface }) {
      bmSurface = surface
      const snap = bmUseStore()
      if (!snap.open) return null
      return h(BMSettingsDialog, { data: snap.data, surface, initialSection: bmOpenSection })
    }

    // ---------------------------------------------------------------------------
    // Registrations (run when the feature file is loaded, i.e. before apply()).
    // ---------------------------------------------------------------------------

    function bmSetBackground(patch) {
      const data = bmGetData()
      const next = bmNormalizeBackground(Object.assign({}, data.background, patch))
      bmCommit(Object.assign({}, data, { background: next }))
      // Kick the decode right away and repaint the start page once it is ready, so a
      // preset applies while the dialog is still open instead of on the next tab switch.
      if (next.kind === 'image' && next.image) bmWallpaperSrc(next.image)
      bmRefreshStart()
    }

    // Wallpaper bytes fetched once and turned into a data: URL. A CSS url() against
    // the plugin proxy did not paint (the request is fine for <img>, but the style
    // layer stayed blank), and a data URL always renders. In-memory only: the image
    // is a few hundred KB and re-fetched once per panel load, which HTTP caches.
    const bmWallpaperImages = new Map()
    // Last surface seen by any panel component: bmStartBackground() is called by the
    // core renderer without arguments, so async work needs a handle to ask the panel
    // to re-render (feature-store emits only refresh feature components).
    let bmSurface = null

    function bmRefreshStart() {
      try {
        if (bmSurface && typeof bmSurface.refreshStart === 'function') bmSurface.refreshStart()
      } catch (error) {
        /* refresh is cosmetic */
      }
    }

    function bmWallpaperSrc(url) {
      if (!/^\/(?!\/)/.test(url)) return url
      if (bmWallpaperImages.has(url)) return bmWallpaperImages.get(url)
      window
        .fetch(url)
        .then((response) => (response.ok ? response.blob() : null))
        .then((blob) => {
          if (!blob) return ''
          return new Promise((resolve) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result || ''))
            reader.onerror = () => resolve('')
            reader.readAsDataURL(blob)
          })
        })
        .then((dataUrl) => {
          if (!dataUrl) return
          bmWallpaperImages.set(url, dataUrl)
          bmEmit()
          bmRefreshStart()
        })
        .catch(() => {
          /* keep the gradient fallback */
        })
      return ''
    }

    function bmStartBackground() {
      const data = bmGetData()
      const background = bmNormalizeBackground(data.background)
      if (background.kind === 'color') {
        return {
          background: background.color,
          backgroundImage:
            'linear-gradient(color-mix(in srgb, var(--dsw-alias-bg-base) 12%, transparent), color-mix(in srgb, var(--dsw-alias-bg-base) 26%, transparent))',
        }
      }
      if (background.kind === 'image' && background.image) {
        const ready = bmWallpaperSrc(background.image)
        if (!ready) return null
        const url = ready.replace(/["'\\]/g, '')
        // Only soften the area behind the search/links; keep the rest of the
        // photo clear instead of washing the whole image out.
        return {
          backgroundImage:
            'radial-gradient(ellipse 470px 300px at 50% 47%, color-mix(in srgb, var(--dsw-alias-bg-base) 64%, transparent) 0%, color-mix(in srgb, var(--dsw-alias-bg-base) 52%, transparent) 52%, color-mix(in srgb, var(--dsw-alias-bg-base) 18%, transparent) 82%, transparent 100%), url("' +
            url +
            '")',
          backgroundSize: 'auto, cover',
          backgroundPosition: 'center center, center center',
          backgroundRepeat: 'no-repeat, no-repeat',
        }
      }
      return null
    }

    featureQuickLinksRenderer = BMQuickLinks
    featureAddressActions.push(BMAddressPin)
    featureBookmarkBars.push(BMBookmarksBar)
    featureMenuFooters.push(BMSettingsMenu)
    featureOverlays.push(BMSettings)
    featureStartBackground = bmStartBackground

    featureHomeProvider = function bmHomeProvider() {
      try {
        return bmGetData().homeUrl || ''
      } catch (error) {
        return ''
      }
    }
    featureNewTabProvider = function bmNewTabProvider() {
      try {
        const data = bmGetData()
        if (data.newTabMode === 'home' && data.homeUrl) return data.homeUrl
      } catch (error) {
        /* fall back to the start page */
      }
      return ''
    }

    // ---------------------------------------------------------------------------
    // Quick links page (featureViews.bookmarks). The start page's "Manage" and
    // "Add shortcut" open this as a tab, the same way history and downloads open.
    // ---------------------------------------------------------------------------
    function BMBookmarksPage({ surface }) {
      const snap = bmUseStore()
      const data = snap && snap.data ? snap.data : bmSeedData()
      const [title, setTitle] = React.useState('')
      const [url, setUrl] = React.useState('')
      const [error, setError] = React.useState('')
      const [notice, setNotice] = React.useState('')

      function submitAdd() {
        const result = bmAddItem({ url, title })
        if (result === 'invalid') {
          setError(featureText('这个网址看起来不对，检查一下再试。', 'That URL does not look right — check it and try again.'))
          return
        }
        setError('')
        setNotice(result === 'exists' ? featureText('这个网址已经在列表里了。', 'That link is already in the list.') : '')
        setTitle('')
        setUrl('')
      }

      return h('section', { className: 'dbp-bmpage', 'aria-label': featureText('常用网址', 'Quick links') }, [
        h('div', { key: 'head', className: 'dbp-bmpageHead' }, [
          h('h2', { key: 'title', className: 'dbp-bmpageTitle' }, featureText('常用网址', 'Quick links')),
          h('p', { key: 'hint', className: 'dbp-bm-hint' }, featureText(
            '这些网址由所有工作区共用，可钉住、排序和删除；钉住的会显示在地址栏下方。',
            'Shared across workspaces: pin, reorder or remove them here. Pinned links also appear under the address bar.'
          )),
        ]),
        data.items.length
          ? h('div', { key: 'list', className: 'dbp-bm-list' }, data.items.map((item, index) =>
              h(BMItemRow, { key: item.id, item, index, total: data.items.length, surface })
            ))
          : h('div', { key: 'empty', className: 'dbp-bm-hint' }, featureText('还没有常用网址，在下面添加一个。', 'No quick links yet — add one below.')),
        h('div', { key: 'add', className: 'dbp-bm-add' }, [
          h('input', {
            key: 'title', className: 'dbp-bm-input', type: 'text', value: title,
            placeholder: featureText('标题（可选）', 'Title (optional)'),
            'aria-label': featureText('标题', 'Title'), spellCheck: false,
            onChange: (event) => setTitle(event.target.value),
          }),
          h('input', {
            key: 'url', className: 'dbp-bm-input', type: 'text', value: url,
            placeholder: 'https://', 'aria-label': featureText('网址', 'URL'), spellCheck: false,
            onChange: (event) => {
              setUrl(event.target.value)
              if (error) setError('')
              if (notice) setNotice('')
            },
            onKeyDown: (event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                submitAdd()
              }
            },
          }),
          h('button', { key: 'submit', type: 'button', className: 'dbp-bm-primary', onClick: submitAdd }, featureText('添加', 'Add')),
        ]),
        error ? h('div', { key: 'error', className: 'dbp-bm-err' }, error) : null,
        notice ? h('div', { key: 'notice', className: 'dbp-bm-hint' }, notice) : null,
      ])
    }
    featureViews.bookmarks = BMBookmarksPage

    featureGuestHooks.push(function bmFaviconHook(context) {
      const element = context && context.element
      if (!element || typeof element.addEventListener !== 'function') return
      element.addEventListener('page-favicon-updated', (event) => {
        try {
          const favicons = event && event.favicons
          if (!favicons || !favicons.length) return
          let url = ''
          try {
            url = typeof element.getURL === 'function' ? element.getURL() : ''
          } catch (error) {
            url = ''
          }
          if (!url) return
          bmRememberFavicon(url, favicons[0])
        } catch (error) {
          /* a broken favicon must not break browsing */
        }
      })
    })
