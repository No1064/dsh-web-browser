// Packaging guard: every local module the Host imports must be listed in
// package.json "files", otherwise the published tarball fails to load the plugin
// (this happened once with src/open-external.js).
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const files = Array.isArray(pkg.files) ? pkg.files : []

function coveredByFiles(relPath) {
  return files.some((entry) => {
    const value = String(entry).replace(/^\.\//, '')
    if (value === relPath) return true
    if (value.endsWith('/')) return relPath.startsWith(value)
    if (value.includes('*')) {
      const pattern = new RegExp('^' + value.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$')
      return pattern.test(relPath)
    }
    // "engine" covers "engine/..." because npm ships the whole directory.
    return relPath.startsWith(value + '/')
  })
}

const entryFiles = ['index.js', ...(await readFile(join(root, 'index.js'), 'utf8'))
  .split('\n')
  .map((line) => line.match(/from '\.\/([^']+)'/)?.[1])
  .filter(Boolean)]

for (const rel of entryFiles) {
  assert.ok(coveredByFiles(rel), 'package.json "files" is missing ' + rel)
}
assert.ok(entryFiles.some((rel) => rel.includes('open-external')), 'index.js should import the default-browser helper')
console.log('PASS package files cover every Host import (' + entryFiles.length + ' entry modules)')
