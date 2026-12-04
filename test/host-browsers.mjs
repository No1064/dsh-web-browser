// Host route contract: same-origin GET returns the browser catalog; other
// methods are rejected. Uses the real local platform discovery with a fake
// registration context.
import { apply, API_PREFIX } from '../index.js'

const checks = []
function check(name, condition) {
  checks.push({ name, ok: Boolean(condition) })
  if (!condition) throw new Error(name)
}
const routes = []
const ctx = {
  connection: { fetch: { register(value) { routes.push(value); return () => {} } } },
  effect(fn) { return fn() },
}
apply(ctx)
const route = routes.find((value) => value.path === `${API_PREFIX}/browsers`)
check('route registered', route)
check('route is GET', route.methods.length === 1 && route.methods[0] === 'GET')
const response = await route.fetch(new Request(`http://localhost${API_PREFIX}/browsers`, { method: 'GET' }))
check('route status 200', response.status === 200)
const data = await response.json()
check('route returns ok catalog', data.ok === true && Array.isArray(data.browsers) && typeof data.platform === 'string')
check('catalog has recommendation field', typeof data.recommended === 'string')
const rejected = await route.fetch(new Request(`http://localhost${API_PREFIX}/browsers`, { method: 'POST' }))
check('POST rejected', rejected.status === 405)
console.log(JSON.stringify({ ok: true, checks: checks.length, passed: checks.filter((c) => c.ok).length }))
