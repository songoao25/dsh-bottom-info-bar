// Copy dsh-plugin-update-kit's single source file into this repository.
// Usage: node scripts/sync-update-kit.mjs [path/to/dsh-plugin-update-kit/src/index.js]
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const source = resolve(process.argv[2] || resolve(root, '..', 'dsh-plugin-update-kit', 'src', 'index.js'))
const text = readFileSync(source, 'utf8')
if (!text.includes('dsh-plugin-update-kit') || !text.includes('export function createSelfUpdater')) {
  console.error('Not a dsh-plugin-update-kit source file: ' + source)
  process.exit(1)
}
const header = '// Vendored from dsh-plugin-update-kit/src/index.js — see docs/UPDATE-KIT.md.\n'
writeFileSync(resolve(root, 'src', 'update-kit.js'), header + text)
console.log('synced src/update-kit.js from ' + source + ' (' + text.length + ' chars)')
