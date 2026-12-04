// Regression for the feedback entry.
//
// Two paths matter:
//  1. a hosted form is configured -> the menu row opens it as a panel tab and
//     copies the environment block on the way (no custom dialog, no external app)
//  2. no form configured -> the built-in dialog opens and submits to GitHub with
//     the report plus environment facts, never the page query.
import { readFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const source = await readFile(join(here, '..', 'src', 'features', '60-feedback.js'), 'utf8')
const formUrl = (source.match(/const FB_FORM_URL = '([^']*)'/) || [])[1] || ''
assert.ok(formUrl, 'the shipped build configures a hosted form')

const textOf = (node) => {
  if (typeof node === 'string') return node
  if (!node || typeof node !== 'object') return ''
  if (node.type === 'input' || node.type === 'textarea') return String(node.props.value || '')
  return (node.children || []).map(textOf).join('')
}
const collect = (node, predicate, hits = []) => {
  if (!node || typeof node !== 'object') return hits
  if (predicate(node)) hits.push(node)
  for (const child of node.children || []) collect(child, predicate, hits)
  return hits
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 20))

/** Evaluate the feature against minimal stubs and return its registries. */
function load(body) {
  const registries = { css: [], menu: [], overlays: [] }
  const opened = []
  const clipboard = []
  const toasts = []
  const hookStore = []
  let hookIndex = 0
  const React = {
    createElement(type, props, ...children) {
      const flat = []
      const push = (child) => {
        if (Array.isArray(child)) child.forEach(push)
        else if (child !== null && child !== undefined && child !== false) flat.push(child)
      }
      children.forEach(push)
      return { type, props: props || {}, children: flat }
    },
    useState(initial) {
      const index = hookIndex++
      if (!(index in hookStore)) hookStore[index] = typeof initial === 'function' ? initial() : initial
      return [hookStore[index], (value) => { hookStore[index] = typeof value === 'function' ? value(hookStore[index]) : value }]
    },
    useReducer(reducer, initial) {
      const index = hookIndex++
      if (!(index in hookStore)) hookStore[index] = initial
      return [hookStore[index], (action) => { hookStore[index] = reducer(hookStore[index], action) }]
    },
    useEffect() {},
    useRef(initial) { return { current: initial } },
  }
  const documentStub = {
    activeElement: null,
    body: { appendChild() {}, removeChild() {} },
    createElement() { return { style: {}, select() {}, setAttribute() {} } },
    execCommand() { return true },
  }
  const navigatorStub = {
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/152.0 Safari/537.36',
    language: 'zh-CN',
    clipboard: { writeText: async (text) => { clipboard.push(text) } },
  }
  const windowStub = {
    open() {},
    fetch(url, options) {
      opened.push({ url, options })
      return Promise.resolve({ json: async () => ({ ok: true }) })
    },
  }
  new Function(
    'React', 'h', 'featureText', 'featureCss', 'featureMenuFooters', 'featureOverlays', 'PLUGIN_VERSION',
    'window', 'document', 'navigator', body,
  )(React, React.createElement, (zh) => zh, registries.css, registries.menu, registries.overlays, '0.3.0-rc.92', windowStub, documentStub, navigatorStub)
  return { registries, opened, clipboard, toasts, resetHooks: () => { hookIndex = 0 } }
}

// --- 1. hosted form: the menu row opens a panel tab -------------------------
{
  const run = load(source)
  assert.equal(run.registries.menu.length, 1, 'one menu row')
  assert.equal(run.registries.overlays.length, 1, 'the dialog stays registered as a fallback')
  assert.equal(run.registries.css.length, 1, 'one CSS block')

  const added = []
  const surface = {
    engineMode: 'system',
    activeTab: { url: 'https://example.com/a/b?token=secret#frag' },
    addTab: (url) => added.push(url),
    showToast: (message) => run.toasts.push(message),
  }
  const row = run.registries.menu[0]({ surface })
  assert.equal(textOf(row), '反馈与建议', 'menu row is labelled')
  row.props.onClick()
  await tick()

  assert.deepEqual(added, [formUrl], 'the hosted form opens as a panel tab')
  assert.equal(run.opened.length, 0, 'nothing is handed to an external browser or window')
  assert.equal(run.toasts.length, 1, 'a toast explains what happened')
  const copied = run.clipboard.at(-1) || ''
  assert.match(copied, /环境信息/, 'the environment block is copied')
  assert.match(copied, /版本/, 'the environment block carries the version')
  assert.doesNotMatch(copied, /secret/, 'the page query is never copied')
}

// --- 2. no hosted form: dialog + GitHub submission --------------------------
{
  // Same feature, but built without the form link, which is the fallback path.
  const fallbackSource = source.replace(/const FB_FORM_URL = '[^']*'/, "const FB_FORM_URL = ''")
  const run = load(fallbackSource)
  const surface = { engineMode: 'webview', activeTab: { url: 'https://example.com/a/b?token=secret#frag' } }
  const render = () => {
    run.resetHooks()
    return run.registries.overlays[0]({ surface })
  }
  const button = (label) => {
    const hit = collect(render(), (node) => node.type === 'button' && textOf(node).includes(label)).pop()
    assert.ok(hit, 'button ' + label)
    hit.props.onClick()
  }

  run.registries.menu[0]({ surface }).props.onClick()
  const dialog = render()
  assert.ok(dialog, 'without a form the dialog opens from the menu row')
  const dialogText = textOf(dialog)
  for (const label of ['反馈与建议', '类型', '详细描述', '联系方式', '附带环境信息', '在 GitHub 提交']) {
    assert.ok(dialogText.includes(label), 'dialog shows ' + label)
  }
  assert.ok(dialogText.includes('v0.3.0-rc.92') && dialogText.includes('macOS'), 'environment facts are pre-filled')

  collect(render(), (node) => node.type === 'textarea')[0].props.onChange({ target: { value: '打开某页白屏，重新加载后恢复' } })
  render()
  button('在 GitHub 提交')
  await tick()

  assert.equal(run.opened.length, 1, 'one GitHub submit')
  const target = new URL(JSON.parse(run.opened[0].options.body).url)
  assert.equal(target.origin + target.pathname, 'https://github.com/No1064/dsh-web-browser/issues/new')
  assert.equal(target.searchParams.get('labels'), 'feedback')
  assert.match(target.searchParams.get('title') || '', /^\[问题\] /)
  const body = target.searchParams.get('body') || ''
  assert.match(body, /打开某页白屏/, 'body carries the description')
  assert.match(body, /版本/, 'body carries environment facts')
  assert.doesNotMatch(body, /secret/, 'page query is never attached by default')
  assert.ok((run.clipboard.at(-1) || '').includes('打开某页白屏'), 'the report is copied to the clipboard')
  assert.ok(textOf(render()).includes('已打开 GitHub 提交页'), 'the sent stage is shown')

  // Long reports stay under the URL limit: the body moves to the clipboard only.
  button('返回修改')
  render()
  const boxes = collect(render(), (node) => node.type === 'input' && node.props.type === 'checkbox')
  assert.ok(boxes.length > 0, 'the edit stage exposes attachment toggles')
  boxes[boxes.length - 1].props.onChange({ target: { checked: true } })
  collect(render(), (node) => node.type === 'textarea')[0].props.onChange({ target: { value: '复现步骤 '.repeat(400) } })
  render()
  button('在 GitHub 提交')
  await tick()
  const longTarget = new URL(JSON.parse(run.opened.at(-1).options.body).url)
  assert.equal(longTarget.searchParams.get('body'), null, 'the long body is left to the clipboard')
}

console.log('PASS feedback entry opens the hosted form as a tab, and falls back to GitHub')
