# 系统浏览器发现与选择

## 支持范围

引擎使用 CDP，只支持 Chromium 系浏览器：

- Google Chrome
- Microsoft Edge
- Chromium
- Brave
- Vivaldi

Safari、Firefox 不能作为扩展引擎；它们可以继续作为系统默认浏览器，但 DSH 面板必须回退 WebView 或让用户选择已安装的 Chromium。

## 探测

Host 通过 `/api/dsh-web-browser/browsers` 返回：

```json
{
  "platform": "win32",
  "browsers": [{ "id": "edge", "name": "Microsoft Edge", "path": "...", "supported": true, "default": true }],
  "defaultBrowser": { "id": "edge", "name": "Microsoft Edge", "supported": true },
  "defaultSupported": true,
  "recommended": "edge"
}
```

- Windows：Chrome、Edge、Chromium、Brave、Vivaldi 的常见安装路径。
- macOS：`/Applications` 与 `~/Applications`；默认浏览器用 LaunchServices plist 探测。
- Linux：PATH 中的 chrome/chromium/edge/brave/vivaldi；默认浏览器用 `xdg-settings`/`xdg-mime`。
- 结果缓存 15 秒，不执行浏览器，不读取 profile。

## 默认策略

1. **只有一个 Chromium**：直接选它，不再弹窗。
2. **多个 Chromium**：弹选择器，默认选中系统默认（若支持）或推荐项。
3. **用户不选 / 点“稍后设置” / 关闭选择器**：使用系统浏览器模式，并优先固定为**系统默认浏览器**的实际路径：
   - 系统默认是 Chromium → 直接记录它的 path；
   - 否则选推荐的已安装 Chromium（macOS 推荐 Chrome/Edge，Windows 推荐 Edge）；
   - 都没有 → WebView。
   - 只有 Host 探测失败时才退回 `browser=auto`，由引擎重新探测。
4. **用户明确选择**：持久化 browser id + path，优先使用该浏览器。
5. **“继续使用内置浏览器”**：明确切回 WebView。

macOS 的系统默认通常是 Safari；Safari 不能走 CDP，所以默认策略会落到已安装的 Chrome/Edge，若都没有则 WebView。这是平台能力限制，不是产品选择。

## 持久化

`localStorage` 键：

- `dsh-web-browser:engine:v1`：

```json
{ "mode": "system", "browser": "auto", "browserPath": "" }
```

- `mode`: `system` | `webview`
- `browser`: `auto` 或浏览器 id（默认/稍后策略会记录实际默认浏览器 id）
- `browserPath`: 默认策略或明确选择时的可执行文件路径

原有 `dsh-web-browser:state:v1`（标签）和 IndexedDB（历史/主页）不变；系统浏览器使用独立 profile，登录态与 WebView 分开。
