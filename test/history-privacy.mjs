import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { setImmediate as flush } from 'node:timers/promises'

const callbackBase = 'https://login.example.test/oauth/callback'
const callback = callbackBase + '?code=synthetic-code&state=synthetic-state#extra'
const normal = 'HTTPS://docs.example.test:443/search?code=example&q=a%20b&q=c#section'
const entries = new Map([
  [1, { id: 1, url: callback, title: 'synthetic-code', visitedAt: 100 }],
  [2, { id: 2, url: normal, title: 'Ordinary page', visitedAt: 200 }],
])
let nextId = 4
let version = 1
const request = (result) => {
  const req = { result }
  queueMicrotask(() => req.onsuccess?.())
  return req
}
const store = {
  indexNames: { contains: () => true },
  openCursor() {
    const iterator = entries.values()
    const req = {}
    function step() {
      const { value } = iterator.next()
      req.result = value ? {
        value,
        update: (entry) => entries.set(entry.id, entry),
        continue: () => queueMicrotask(step),
      } : null
      req.onsuccess()
    }
    queueMicrotask(step)
    return req
  },
  getAll: () => request([...entries.values()]),
  get: (id) => request(entries.get(id)),
  add(entry) {
    const id = nextId++
    entries.set(id, { ...entry, id })
    return request(id)
  },
  put(entry) {
    entries.set(entry.id, entry)
    return request(entry.id)
  },
}
const db = {
  objectStoreNames: { contains: () => true },
  transaction() {
    const tx = { objectStore: () => store }
    setImmediate(() => tx.oncomplete())
    return tx
  },
}
const indexedDB = {
  open(_name, targetVersion) {
    const req = { result: db, transaction: { objectStore: () => store } }
    queueMicrotask(() => {
      if (version < targetVersion) req.onupgradeneeded({ oldVersion: version })
      version = targetVersion
      setImmediate(() => req.onsuccess())
    })
    return req
  },
}

const source = await readFile(new URL('../src/features/70-history.js', import.meta.url), 'utf8')
const featureViews = {}
const featureGuestHooks = []
let state = []
const React = {
  useState: () => [state.shift(), () => {}],
  useReducer: () => [0, () => {}],
  useEffect: () => {},
}
const instrumented = source.replace('  featureCss.push(HIST_CSS)',
  '  Object.assign(testHooks, { histSanitizeVisit, histListEntries })\n  featureCss.push(HIST_CSS)')
assert.notEqual(instrumented, source)
const testHooks = {}
const context = { indexedDB, URLSearchParams, featureViews, featureGuestHooks, testHooks, React,
  featureCss: [], featureToolbarExtras: [], featureSystemVisit: null, featureText: (_, en) => en,
  h: (tag, props, children) => ({ tag, props, children }),
}
runInNewContext(instrumented, context)
const { histSanitizeVisit, histListEntries } = testHooks

for (const [url, expected] of [
  [callback, callbackBase],
  [callbackBase + '?code=synthetic-code', callbackBase],
  ['https://app.example.test/return#%69d_token=synthetic-token', 'https://app.example.test/return'],
  ['https://app.example.test/#/callback?code=synthetic-code', 'https://app.example.test/'],
  ['https://app.example.test/?error=denied&state=synthetic-state', 'https://app.example.test/'],
  ['https://app.example.test/?code=synthetic-code#state=synthetic-state', 'https://app.example.test/'],
  [normal, normal],
  ['https://app.example.test/search?state=open#results', 'https://app.example.test/search?state=open#results'],
]) {
  const safe = histSanitizeVisit(url, 'Title')
  assert.equal(safe.url, expected)
  assert.equal(safe.title, url === expected ? 'Title' : '')
}

await histListEntries()
assert.deepEqual({ ...entries.get(1) }, { id: 1, url: callbackBase, title: '', visitedAt: 100 })
assert.deepEqual({ ...entries.get(2) }, { id: 2, url: normal, title: 'Ordinary page', visitedAt: 200 })
assert.equal(version, 2)

// Exercise read-side protection independently of the version upgrade.
entries.set(3, { id: 3, url: callback, title: 'synthetic-title', visitedAt: 300 })
const rows = await histListEntries()
assert.deepEqual({ ...rows[0] }, { id: 3, url: callbackBase, title: '', visitedAt: 300 })
const reopened = []
function view(query) {
  state = [rows, false, query, 200, false, 0]
  return featureViews.history({ surface: { addTab: (url) => reopened.push(url) } })
}
function findOpen(node) {
  if (Array.isArray(node)) return node.map(findOpen).find(Boolean)
  if (node?.props?.className === 'dbp-hist-open') return node
  return node?.children && findOpen(node.children)
}
assert.equal(JSON.stringify(view('')).includes('synthetic'), false)
assert.ok(JSON.stringify(view('synthetic')).includes('No matching entries'))
findOpen(view('')).props.onClick()
findOpen(view('ordinary page')).props.onClick()
assert.deepEqual(reopened, [callbackBase, normal])

const handlers = new Map()
featureGuestHooks[0]({ element: {
  addEventListener: (name, fn) => handlers.set(name, fn),
  getURL: () => callback,
  getTitle: () => 'synthetic-initial-title',
} })
handlers.get('did-stop-loading')()
handlers.get('page-title-updated')({ title: 'synthetic-late-title' })
context.featureSystemVisit({ tabId: 'system-a', url: callback, title: 'synthetic-system-title' })
context.featureSystemVisit({ tabId: 'system-a', url: callback, title: 'synthetic-system-repeat' })
context.featureSystemVisit({ tabId: 'system-c', url: callback, title: 'synthetic-system-other-tab' })
context.featureSystemVisit({ tabId: 'system-b', url: normal, title: 'Initial title' })
context.featureSystemVisit({ tabId: 'system-b', url: normal, title: 'Updated title' })
await flush()
await flush()
const newRows = [...entries.values()].filter((row) => row.id >= 4)
assert.deepEqual(newRows.map(({ url, title }) => [url, title]), [
  [callbackBase, ''], [callbackBase, ''], [callbackBase, ''], [normal, 'Updated title'],
])
console.log('History callback privacy checks passed')
