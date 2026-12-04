// Host half of dsh-web-browser:
// - local Chromium browser catalog for the chooser;
// - lazy Chrome engine lifecycle + same-origin proxy;
// - an embedded canvas viewer used by the system-browser mode.
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { discoverBrowserCatalog } from './src/browsers.js'
import { applyEngineHost } from './src/engine-host.js'
import { openInDefaultBrowser } from './src/open-external.js'

export const inject = ['connection']

export const API_PREFIX = '/api/dsh-web-browser'
const CACHE_MS = 15_000
const EMBED_DIR = join(dirname(fileURLToPath(import.meta.url)), 'embed')
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}
const EMBED_FILES = {
  '/viewer': ['index.html', '.html'],
  '/viewer.js': ['viewer.js', '.js'],
  '/viewer.css': ['viewer.css', '.css'],
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

async function embedResponse(path) {
  const spec = EMBED_FILES[path]
  if (!spec) return new Response('not found', { status: 404 })
  try {
    const body = await readFile(join(EMBED_DIR, spec[0]))
    return new Response(body, {
      status: 200,
      headers: { 'content-type': MIME[spec[1]] || 'application/octet-stream', 'cache-control': 'no-store' },
    })
  } catch {
    return new Response('viewer unavailable', { status: 503 })
  }
}

export function apply(ctx, config = {}) {
  if (typeof ctx?.connection?.fetch?.register !== 'function') {
    console.warn('[dsh-web-browser] connection.fetch is unavailable; browser Host disabled')
    return
  }
  // The engine Host owns /health, /events, /command, /client-log and /download.
  applyEngineHost(ctx, config)

  ctx.effect(() => {
    let cache = { at: 0, value: null }
    const catalog = async () => {
      const now = Date.now()
      if (cache.value && now - cache.at < CACHE_MS) return cache.value
      const value = await discoverBrowserCatalog()
      cache = { at: now, value }
      return value
    }
    const disposers = []
    disposers.push(ctx.connection.fetch.register({
      path: `${API_PREFIX}/browsers`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (request.method !== 'GET') return json(405, { ok: false, error: 'method not allowed' })
        try {
          const value = await catalog()
          return json(200, { ok: true, ...value })
        } catch (error) {
          return json(500, { ok: false, error: String(error?.message || error) })
        }
      },
    }))
    // Toolbar / context menu "open in default browser": the Host decides, so the
    // panel does not depend on window.open or on a specific browser install.
    disposers.push(ctx.connection.fetch.register({
      path: `${API_PREFIX}/open-external`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (request.method !== 'POST') return json(405, { ok: false, error: 'method not allowed' })
        let body
        try {
          body = await request.json()
        } catch {
          return json(400, { ok: false, error: 'invalid JSON body' })
        }
        try {
          const result = await openInDefaultBrowser(body?.url, { enabled: config.reveal !== false })
          return json(200, { ok: true, ...result })
        } catch (error) {
          return json(400, { ok: false, error: String(error?.message || error) })
        }
      },
    }))
    for (const path of Object.keys(EMBED_FILES)) {
      disposers.push(ctx.connection.fetch.register({
        path: `${API_PREFIX}${path}`,
        methods: ['GET'],
        requestBody: 'buffered',
        fetch: async (request) => {
          if (request.method !== 'GET') return new Response('method not allowed', { status: 405 })
          return embedResponse(path)
        },
      }))
    }
    return () => {
      for (const dispose of disposers) {
        try {
          dispose?.()
        } catch {
          /* route already unregistered */
        }
      }
    }
  }, 'dsh-web-browser: browser catalog + viewer')
}
