<div align="center">
  <h1>
    <img src="assets/icon-180.png" alt="dsh-web-browser" width="48" align="absmiddle" /> dsh-web-browser
  </h1>
  <p>
    <b>DeepSeek Harness Desktop 的整页浏览器面板：多标签、地址栏、右键菜单、起始页快捷方式与浏览历史</b>
  </p>
  <p>
    <b>A full-page browser panel for DeepSeek Harness Desktop: tabs, address bar, context menu, start-page shortcuts and browsing history</b>
  </p>
  <p>
    <a href="https://github.com/No1064/dsh-web-browser/stargazers"><img src="https://img.shields.io/github/stars/No1064/dsh-web-browser?style=social" alt="GitHub Stars" /></a>
    <a href="https://github.com/No1064/dsh-web-browser/forks"><img src="https://img.shields.io/github/forks/No1064/dsh-web-browser?style=social" alt="GitHub Forks" /></a>
    <a href="https://www.npmjs.com/package/dsh-web-browser"><img src="https://img.shields.io/npm/v/dsh-web-browser" alt="npm version" /></a>
    <a href="https://www.npmjs.com/package/dsh-web-browser"><img src="https://img.shields.io/npm/dm/dsh-web-browser" alt="npm downloads" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="License" /></a>
    <img src="https://img.shields.io/badge/platform-DSH%20Desktop-6E56CF" alt="Platform" />
  </p>
  <p>
    <b>简体中文</b> | <a href="README.en.md">English</a>
  </p>
  <p>
    <a href="#概述">概述</a> &nbsp;|&nbsp;
    <a href="#功能">功能</a> &nbsp;|&nbsp;
    <a href="#界面">界面</a> &nbsp;|&nbsp;
    <a href="#安装">安装</a> &nbsp;|&nbsp;
    <a href="#使用">使用</a> &nbsp;|&nbsp;
    <a href="#兼容性">兼容性</a> &nbsp;|&nbsp;
    <a href="#已知限制">已知限制</a>
  </p>
</div>

![浏览器界面](screenshots/01-start.jpg)

## 概述

dsh-web-browser 为 DeepSeek Harness Desktop 提供一个整页浏览器面板。在左侧功能菜单中选择「浏览器」，面板即占用主内容区，提供多标签、地址栏、右键菜单、起始页快捷方式、书签与浏览历史。

**典型用途：在 DSH 内访问 DeepSeek 网页版。** 起始页首项为 DeepSeek 快捷方式，点击即在面板内加载 chat.deepseek.com，对话、上传文件、深度思考与智能搜索均在面板内完成。登录状态保存在插件自己的浏览器目录中，重新打开面板后仍然有效，且与工作区、会话数据相互独立。

本插件不向 AI 注册任何工具、提示词或会话事件，仅供人工操作。

> ⭐ 如果这个插件对你有帮助，欢迎点个 Star，帮助更多人发现它。

## 功能

- **双引擎**：默认使用插件自带的 Chromium（Chrome for Testing），开箱即用、不依赖本机装浏览器；也可切换到本机 Chrome / Edge / Chromium。两者各自使用独立 profile，不接管日常浏览器，内置 WebView 作为兼容回退。
- **整页面板与多标签**：占据主内容区整页；标签可新建、切换与拖拽排序，标签与 URL 持久化，重启后恢复。
- **直接画布渲染**：画面绘制在主页面 `<canvas>` 上，点击、滚轮、键盘、中文输入法、光标样式与右键菜单直连引擎；可随时切换到 iframe 兼容视图。
- **地址栏与导航**：网址直达、文字搜索，前进 / 后退 / 刷新 / 停止，页面新窗口请求转为新标签页。
- **起始页与快捷方式**：DeepSeek 标识与 `WebBrowser` 徽标、居中搜索框与快捷方式卡片；内置 4 张壁纸，也可选渐变、纯色、图片 URL 或本地图片，选择后立即生效；快捷方式可增删改与钉住，工具栏星标可钉住当前页。
- **历史与下载**：独立历史页支持搜索、按日期分组、删除与清空，数据写入 IndexedDB；下载集中在下载页，可查看进度并打开所在目录。
- **权限与文件**：查看 TLS 证书，按站点设置定位、通知、摄像头、麦克风与剪贴板权限；网页文件选择直接调用系统选择器。
- **用默认浏览器打开**：工具栏可将当前页交给系统默认浏览器。
- **分类设置**：分为外观与起始页、书签 · 快捷方式、浏览引擎三组，并提供「恢复默认设置」。
- **反馈与建议**：在面板内打开表单标签页，同时把环境信息复制到剪贴板。
- **主题与持久化**：跟随 DSH 的浅色 / 深色主题与中英文界面；标签、当前页与起始页配置保存在本地。

## 界面

**起始页**

![起始页](screenshots/01-start.jpg)

**浏览页（示例：在 DSH 内打开 DeepSeek 网页版）**

![浏览页](screenshots/02-browse.jpg)

**浏览器菜单**

![浏览器菜单](screenshots/03-menu.jpg)

**浏览器设置**

![浏览器设置](screenshots/04-settings.jpg)

## 安装

从 npm 安装（推荐；发布包为预构建产物，安装期无需执行构建）：

```bash
dsh plugin --profile desktop add dsh-web-browser
```

或从 GitHub 安装：

```bash
dsh plugin --profile desktop add github:No1064/dsh-web-browser
```

安装后重启 DSH 以加载插件。

## 使用

1. 在左侧功能菜单中选择「浏览器」，进入整页面板。
2. 在地址栏输入网址或搜索词，回车打开。
3. 需要并行浏览时新建标签，标签可随时切换。
4. 常用站点可在起始页添加快捷方式，或用工具栏星标钉住当前页。
5. 通过工具栏的历史图标查看、搜索与清理浏览记录。
6. 需要时使用工具栏的「用默认浏览器打开」，交由系统默认浏览器继续浏览。
7. 站点将未登录访客跳回首页时（豆包较为常见），面板会自动去除地址中的 `from_logout=1`，并在顶部提供「重新打开干净地址」入口。内置引擎的网站会话由 DSH 宿主管理，重启后可能需要重新登录；系统引擎使用插件的独立浏览器目录，两者的登录状态互不影响。
8. 需要反馈时，从浏览器菜单进入「反馈与建议」，表单在面板内打开，环境信息已复制到剪贴板。

## 环境要求

- **DSH Desktop**：内置引擎依赖桌面端的 webview 桥；系统引擎要求本机已安装兼容的 Chromium 浏览器。
- **DSH Web**：使用 iframe 兼容模式，限制嵌入的站点可在独立窗口打开。

> 系统引擎默认使用直接画布渲染。若在特定显卡或远程桌面环境下出现画面异常，可从浏览器菜单切换到「兼容视图」回到 iframe 渲染，选择会被记住。

## 兼容性

| 项目 | 要求 |
| --- | --- |
| DSH Desktop | `>=0.2.2-rc.1 <0.4.0`（实测验证 0.2.2-rc.5、0.3.0-rc.1） |
| Node.js | `^22.19.0` 或 `>=24.0.0`（随 DSH 内置运行时，无需单独安装） |
| 系统引擎 | 本机已安装的 Chrome / Edge / Chromium；默认引擎为插件自带的 Chrome for Testing，无需预装 |

兼容范围以 `package.json` 中的 `engines.dsh` 与 `dsh.compatibility.dshReleases` 为准。低于 0.2.2-rc.1 的 DSH 版本未做适配与验证；0.3.x 已在 0.3.0-rc.1 上验证主机端接口与面板加载。

## 已知限制

- 使用「本机浏览器」引擎时，系统内点击的网页链接可能由插件的浏览器接管（macOS 会把打开链接的请求交给正在运行的同一应用进程）。需要完全互不干扰时，请使用自带的 Chromium。
- 页面脚本修改 `document.title` 后，标签标题由引擎轮询同步，存在约 2.5 秒延迟。
- 直接画布模式的客户端逻辑以隔离环境手动回归为主，仓库内自动化覆盖 Host、引擎、浏览器选择与反馈入口。

## 开发

`client.js` 为构建产物，由 `src/` 拼装生成并提交到仓库（安装期不执行构建）：

```bash
node scripts/build.mjs     # src/core.js + src/features/*.js → client.js
node --check client.js     # 语法校验
```

改动写在 `src/` 下；以软链方式本地安装时，重新构建后需重启 DSH 生效（宿主在启动时缓存客户端包，仅刷新页面不足够）。`src/FEATURES.md` 说明 feature 文件的契约与可用扩展点。

### 发布

版本号写在 `package.json`。改版本、同步 `CHANGELOG.md`、提交推送后打 tag，GitHub Actions 通过 npm Trusted Publishing（OIDC）发布，仓库与 CI 都不保存 npm 令牌：

```bash
git tag v0.3.3 && git push origin v0.3.3
```

`.github/workflows/publish.yml` 先校验 tag 与 `package.json` 版本一致，再执行 `npm publish --provenance --access public`。npm 包设置需绑定 Trusted Publisher：用户 `No1064`、仓库 `dsh-web-browser`、workflow `publish.yml`，并勾选允许直接 `npm publish`。

## 目录结构

```
dsh-web-browser/
├─ README.md                     # 中文说明
├─ README.en.md                  # English README
├─ LICENSE
├─ package.json                  # dsh.bundle.patch + dsh.client
├─ cordis.patch.yml              # bundle patch 层
├─ index.js                      # Host 半
├─ client.js                     # 构建产物
├─ icon.svg
├─ assets/icon-180.png           # 位图图标
├─ assets/backgrounds/           # 内置壁纸
├─ screenshots/                  # README 截图
├─ locale/{zh,en}.json
├─ src/
│  ├─ core.js                    # 面板核心：入口 / 标签 / 地址栏 / 引擎 / 扩展点
│  ├─ FEATURES.md                # feature 契约
│  └─ features/
│     ├─ 30-context-menu.js      # 右键菜单
│     ├─ 50-home-bookmarks.js    # 起始页 / 快捷方式 / 书签
│     └─ 70-history.js           # 浏览历史
├─ scripts/build.mjs             # 构建脚本
└─ .github/workflows/publish.yml  # Trusted Publishing 发布
```

## 许可

[MIT](LICENSE)
