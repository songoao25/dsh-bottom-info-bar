// Vendored from dsh-plugin-update-kit/src/index.js — see docs/UPDATE-KIT.md.
// dsh-plugin-update-kit — shared, zero-dependency update engine for DSH plugins.
//
// Scope and hard boundaries:
//   * Writes only files inside the configured package directory, from the verified
//     npm tarball of a strictly newer version.
//   * Never runs pnpm/npm, never edits the profile manifest/lockfile, never touches
//     runtime dependencies. A version that changes dependency metadata is refused.
//   * Verifies sha512 integrity, package name/version, tar entry safety and limits,
//     payload path safety, and DSH bundle preservation before any write.
//   * Backs up every payload file first; individual writes are atomic. A journal
//     lets the next loadState() roll back an update interrupted mid-write.
//   * Prefers no surprises: no downgrade, prereleases are skipped unless allowed,
//     checks and installs are separate operations, installs are serialized.

import { createHash, randomBytes } from 'node:crypto'
import {
  closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync,
  readdirSync, renameSync, rmSync, writeFileSync, writeSync,
} from 'node:fs'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { gunzipSync } from 'node:zlib'

export const DEFAULT_REGISTRY = 'https://registry.npmjs.org'

export const SELF_UPDATE_DEFAULT_DELAY_MS = 30000
export const SELF_UPDATE_JITTER_MS = 5000
export const SELF_UPDATE_MAX_DELAY_MS = 6 * 60 * 60 * 1000
export const SELF_UPDATE_DEFAULT_INTERVAL_MS = 6 * 60 * 60 * 1000
export const SELF_UPDATE_INTERVAL_JITTER_MS = 5 * 60 * 1000
export const SELF_UPDATE_DEFAULT_RETRY_MS = 15 * 60 * 1000

export const UPDATE_ERROR_KINDS = [
  'incomplete-download', 'integrity-mismatch', 'too-large', 'download-failed',
  'payload-mismatch', 'payload-unsafe', 'check-failed', 'dependencies-changed',
  'incompatible', 'unknown',
]

// ---------- SemVer 2.0.0 precedence ----------

const VERSION_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/

export function parseVersion(value) {
  if (typeof value !== 'string') return null
  const match = value.trim().match(VERSION_PATTERN)
  if (!match) return null
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])
  if (![major, minor, patch].every(Number.isSafeInteger)) return null
  if ([match[1], match[2], match[3]].some((part) => part.length > 1 && part.startsWith('0'))) return null
  const prerelease = match[4] ? match[4].split('.') : []
  for (const part of prerelease) {
    if (/^\d+$/.test(part) && part.length > 1 && part.startsWith('0')) return null
  }
  return { major, minor, patch, prerelease, build: match[5] ? match[5].split('.') : [] }
}

export function isPrereleaseVersion(value) {
  const parsed = parseVersion(value)
  return !!parsed && parsed.prerelease.length > 0
}

export function compareVersions(left, right) {
  const a = parseVersion(left)
  const b = parseVersion(right)
  if (!a || !b) return 0
  for (const key of ['major', 'minor', 'patch']) {
    if (a[key] !== b[key]) return a[key] > b[key] ? 1 : -1
  }
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0
  if (a.prerelease.length === 0) return 1
  if (b.prerelease.length === 0) return -1
  const length = Math.max(a.prerelease.length, b.prerelease.length)
  for (let i = 0; i < length; i++) {
    if (a.prerelease[i] === undefined) return -1
    if (b.prerelease[i] === undefined) return 1
    const x = a.prerelease[i]
    const y = b.prerelease[i]
    if (x === y) continue
    const xNumeric = /^\d+$/.test(x)
    const yNumeric = /^\d+$/.test(y)
    if (xNumeric && yNumeric) return Number(x) > Number(y) ? 1 : -1
    if (xNumeric !== yNumeric) return xNumeric ? -1 : 1
    return x > y ? 1 : -1
  }
  return 0
}

// ---------- scheduling helpers ----------

function boundedDelay(env, envVar, fallbackMs, maxMs) {
  const raw = env && env[envVar]
  const parsed = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN
  return Number.isInteger(parsed) && parsed >= 0 ? Math.min(parsed, maxMs) : fallbackMs
}

function jittered(base, random, jitterMs) {
  const sample = typeof random === 'function' ? Number(random()) : 0
  const fraction = Number.isFinite(sample) ? Math.min(Math.max(sample, 0), 1) : 0
  return base + (jitterMs > 0 ? Math.floor(fraction * jitterMs) : 0)
}

// First check after a host boot window, with jitter so plugins do not stampede.
export function selfUpdateDelayMs(env, random, options) {
  const opts = options || {}
  const base = boundedDelay(env, opts.envVar || 'DSH_PLUGIN_UPDATE_DELAY_MS',
    Number.isFinite(opts.defaultDelayMs) ? opts.defaultDelayMs : SELF_UPDATE_DEFAULT_DELAY_MS,
    Number.isFinite(opts.maxDelayMs) ? opts.maxDelayMs : SELF_UPDATE_MAX_DELAY_MS)
  return jittered(base, random, Number.isFinite(opts.jitterMs) ? opts.jitterMs : SELF_UPDATE_JITTER_MS)
}

// Re-check interval for a host left open for days. Return 0 to disable periodic checks.
export function selfUpdateIntervalMs(env, random, options) {
  const opts = options || {}
  const base = boundedDelay(env, opts.envVar || 'DSH_PLUGIN_UPDATE_INTERVAL_MS',
    Number.isFinite(opts.defaultIntervalMs) ? opts.defaultIntervalMs : SELF_UPDATE_DEFAULT_INTERVAL_MS,
    Number.isFinite(opts.maxIntervalMs) ? opts.maxIntervalMs : 7 * 24 * 60 * 60 * 1000)
  if (base === 0) return 0
  return jittered(base, random, Number.isFinite(opts.jitterMs) ? opts.jitterMs : SELF_UPDATE_INTERVAL_JITTER_MS)
}

// ---------- path safety ----------

const MAX_PAYLOAD_PATH_LENGTH = 1024

export function normalizePayloadPath(relative) {
  if (typeof relative !== 'string' || relative.length === 0 || relative.length > MAX_PAYLOAD_PATH_LENGTH) return null
  const normalized = relative.split('\\').join('/')
  if (normalized.startsWith('/') || isAbsolute(relative)) return null
  if (/^[A-Za-z]:/.test(normalized)) return null
  if (normalized.includes('\0')) return null
  const parts = normalized.split('/')
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return null
  return parts.join('/')
}

// npm packages should only replace their own distributed content. This default
// policy allows ordinary package files but refuses install trees, VCS data,
// package-manager lock/rc files, and local env files that can hold secrets.
export function isDefaultAllowedPayloadPath(relative) {
  const path = normalizePayloadPath(relative)
  if (!path) return false
  if (path === 'package.json') return true
  const segments = path.split('/')
  if (segments.some((part) => part === 'node_modules' || part === '.git' || part === '.hg' || part === '.svn' || part === '.DS_Store')) return false
  if (/^\.(?:npmrc|yarnrc|pnpmfile\.cjs|pnpm-workspace\.yaml)$/.test(path)) return false
  if (/^(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock)$/.test(path)) return false
  if (/^\.env(?:\.|$)/.test(path) && !/\.(?:example|sample|template)$/.test(path)) return false
  return true
}

export function isAllowedPayloadPath(relative) {
  return isDefaultAllowedPayloadPath(relative)
}

export function resolveSafePath(baseDir, relative) {
  const normalized = normalizePayloadPath(relative)
  if (!normalized) return null
  const base = resolve(baseDir)
  const full = resolve(base, normalized)
  const boundary = base.endsWith(sep) ? base : base + sep
  if (full !== base && !full.startsWith(boundary)) return null
  return full
}

function resolveSafePayloadTarget(baseDir, relative, allowPath) {
  const normalized = normalizePayloadPath(relative)
  if (!normalized || !allowPath(normalized)) return null
  const full = resolveSafePath(baseDir, normalized)
  if (!full) return null
  const base = resolve(baseDir)
  try {
    if (lstatSync(base).isSymbolicLink()) return null
    let cursor = dirname(full)
    while (cursor !== base) {
      if (existsSync(cursor) && lstatSync(cursor).isSymbolicLink()) return null
      const parent = dirname(cursor)
      if (parent === cursor) return null
      cursor = parent
    }
  } catch {
    return null
  }
  return full
}

// ---------- error normalization ----------

const UPDATE_ERROR_PATTERNS = [
  ['incomplete-download', /unexpected end of file|invalid tar|incorrect header check|invalid distance|invalid checksum|too short|not in gzip|unexpected tar EOF|truncated/i],
  ['integrity-mismatch', /integrity mismatch/i],
  ['too-large', /too large|maxoutputlength|larger than|max.*bytes|too many files|entry too large/i],
  ['dependencies-changed', /changes runtime dependencies|dependency metadata changed/i],
  ['incompatible', /incompatible with this runtime/i],
  ['download-failed', /download failed|empty body|fetch failed|abort|http \d+/i],
  ['payload-mismatch', /package name mismatch|version mismatch|has no package\.json|not valid JSON|not semver|not a DSH bundle/i],
  ['payload-unsafe', /path not allowed|path escapes|refusing to write outside|unsupported tar entry|tar header checksum|refusing to write/i],
  ['check-failed', /check-failed/i],
]

export function describeUpdateError(value) {
  const text = typeof value === 'string' ? value : (value && value.message) || ''
  if (text.length === 0) return 'unknown'
  if (UPDATE_ERROR_KINDS.includes(text)) return text
  for (const [kind, pattern] of UPDATE_ERROR_PATTERNS) {
    if (pattern.test(text)) return kind
  }
  return 'unknown'
}

export function classifyRestart(payload) {
  const disk = payload && payload.diskVersion
  const running = payload && payload.runningVersion
  const held = payload && payload.holdVersion
  const delta = compareVersions(disk, running)
  if (delta > 0) return 'update'
  if (delta === 0) return null
  const proven = typeof held === 'string' && held.length > 0 && held === running
  return proven ? 'rollback' : 'downgrade'
}

// ---------- tar (gzip + ustar/pax/GNU long name) ----------

function readTarText(header, start, length) {
  const slice = header.subarray(start, start + length)
  let end = slice.length
  while (end > 0 && (slice[end - 1] === 0 || slice[end - 1] === 0x20)) end--
  return slice.subarray(0, end).toString('utf8')
}

function readTarOctal(header, start, length) {
  const text = readTarText(header, start, length).replace(/[^0-7]/g, '')
  if (text.length === 0) return NaN
  const value = parseInt(text, 8)
  return Number.isFinite(value) ? value : NaN
}

function checksumOf(header) {
  let sum = 0
  for (let i = 0; i < header.length; i++) sum += i >= 148 && i < 156 ? 0x20 : header[i]
  return sum
}

function readPaxPath(chunk) {
  const text = chunk.toString('utf8')
  let cursor = 0
  let path = null
  while (cursor < text.length) {
    const space = text.indexOf(' ', cursor)
    if (space < 0) break
    const length = Number(text.slice(cursor, space))
    if (!Number.isFinite(length) || length <= 0 || cursor + length > text.length) break
    const record = text.slice(space + 1, cursor + length)
    const eq = record.indexOf('=')
    if (eq > 0 && record.slice(0, eq) === 'path') path = record.slice(eq + 1).replace(/\n$/, '')
    cursor += length
  }
  return path
}

export function parseTar(buffer, options) {
  if (!Buffer.isBuffer(buffer)) throw new Error('tar buffer is invalid')
  const maxEntries = Number.isInteger(options && options.maxEntries) && options.maxEntries > 0 ? options.maxEntries : 20000
  const entries = []
  let offset = 0
  let paxPath = null
  let gnuPath = null
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512)
    let allZero = true
    for (let i = 0; i < header.length; i++) {
      if (header[i] !== 0) { allZero = false; break }
    }
    if (allZero) break
    const expected = readTarOctal(header, 148, 8)
    if (!Number.isFinite(expected) || checksumOf(header) !== expected) {
      throw new Error('invalid tar header checksum')
    }
    const rawName = readTarText(header, 0, 100)
    const size = readTarOctal(header, 124, 12)
    if (!Number.isFinite(size) || size < 0) throw new Error('invalid tar entry size')
    const typeflag = String.fromCharCode(header[156] || 0x30)
    const prefix = readTarText(header, 345, 155)
    const dataStart = offset + 512
    const dataEnd = dataStart + size
    const next = dataStart + Math.ceil(size / 512) * 512
    if (dataEnd > buffer.length || next > buffer.length + 512) throw new Error('unexpected end of file while reading tar')
    if (typeflag === 'x' || typeflag === 'g') {
      const nextPax = readPaxPath(buffer.subarray(dataStart, dataEnd))
      if (typeflag === 'x' && nextPax !== null) paxPath = nextPax
      offset = next
      continue
    }
    if (typeflag === 'L') {
      gnuPath = readTarText(buffer.subarray(dataStart, dataEnd), 0, size)
      offset = next
      continue
    }
    const name = paxPath || gnuPath || (prefix.length > 0 ? prefix + '/' + rawName : rawName)
    paxPath = null
    gnuPath = null
    if (typeflag === '5') {
      offset = next
      continue
    }
    if (typeflag === '0' || typeflag === '\0') {
      if (entries.length >= maxEntries) throw new Error('too many files in payload')
      entries.push({ path: name, data: buffer.subarray(dataStart, dataEnd) })
    } else if (typeflag !== 'g') {
      // Symlinks/hardlinks/devices are not safe payload material.
      throw new Error('unsupported tar entry type: ' + JSON.stringify(typeflag))
    }
    offset = next
  }
  return entries
}

export function extractPackageFiles(tarballBuffer, options) {
  const opts = options || {}
  const maxUnpackedBytes = Number.isFinite(opts.maxUnpackedBytes) ? opts.maxUnpackedBytes : 32 * 1024 * 1024
  const maxFileBytes = Number.isFinite(opts.maxFileBytes) ? opts.maxFileBytes : 8 * 1024 * 1024
  const maxFiles = Number.isInteger(opts.maxFiles) && opts.maxFiles > 0 ? opts.maxFiles : 5000
  let unpacked
  try {
    unpacked = gunzipSync(tarballBuffer, { maxOutputLength: maxUnpackedBytes })
  } catch (error) {
    if (/maxOutputLength|larger than|Cannot create a Buffer/i.test(String(error && error.message))) {
      throw new Error('download failed: unpacked payload too large')
    }
    throw error
  }
  if (unpacked.length > maxUnpackedBytes) throw new Error('download failed: unpacked payload too large')
  const entries = parseTar(unpacked, { maxEntries: maxFiles + 1000 })
  const files = []
  let total = 0
  for (const entry of entries) {
    const normalized = entry.path.split('\\').join('/')
    if (!normalized.startsWith('package/')) continue
    const relative = normalized.slice('package/'.length)
    if (relative.length === 0) continue
    const path = normalizePayloadPath(relative)
    if (!path) throw new Error('payload path escapes: ' + relative)
    if (entry.data.length > maxFileBytes) throw new Error('payload entry too large: ' + path)
    total += entry.data.length
    if (total > maxUnpackedBytes) throw new Error('payload too large: unpacked files exceed limit')
    files.push({ path, data: entry.data })
    if (files.length > maxFiles) throw new Error('too many files in payload')
  }
  return files
}

// ---------- payload verification ----------

function dependencySuite(manifest) {
  const suite = {}
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    const value = manifest && manifest[field]
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const keys = Object.keys(value).sort()
    if (keys.length === 0) continue
    suite[field] = {}
    for (const key of keys) suite[field][key] = value[key]
  }
  return suite
}

export function isDshBundleManifest(manifest) {
  return !!(manifest && manifest.dsh && manifest.dsh.bundle && typeof manifest.dsh.bundle.patch === 'string' && manifest.dsh.bundle.patch.length > 0)
}

export function verifyPayload(files, options) {
  const opts = options || {}
  const {
    integrity, version, tarball, packageName, currentManifest,
    allowPath = isDefaultAllowedPayloadPath, requireDshBundle = false,
  } = opts
  if (!Array.isArray(files)) throw new Error('payload files are invalid')
  const seenPaths = new Set()
  const normalizedFiles = []
  for (const file of files) {
    if (!file || typeof file.path !== 'string') throw new Error('payload has duplicate or invalid path: ' + String(file && file.path))
    const path = normalizePayloadPath(file.path)
    if (!path) throw new Error('payload path escapes: ' + String(file.path))
    if (seenPaths.has(path)) throw new Error('payload has duplicate or invalid path: ' + String(file.path))
    seenPaths.add(path)
    if (!allowPath(path)) throw new Error('payload path not allowed: ' + path)
    normalizedFiles.push({ path, data: file.data })
  }
  const manifestFile = normalizedFiles.find((file) => file.path === 'package.json')
  if (!manifestFile) throw new Error('payload has no package.json')
  let manifest
  try {
    manifest = JSON.parse(Buffer.from(manifestFile.data).toString('utf8'))
  } catch {
    throw new Error('payload package.json is not valid JSON')
  }
  if (!manifest || typeof manifest.name !== 'string') throw new Error('payload package name mismatch: ' + String(manifest && manifest.name))
  if (packageName && manifest.name !== packageName) throw new Error('payload package name mismatch: ' + String(manifest.name))
  if (version && manifest.version !== version) throw new Error('payload version mismatch: ' + String(manifest.version) + ' != ' + version)
  if (parseVersion(manifest.version) === null) throw new Error('payload version is not semver: ' + String(manifest.version))
  if (requireDshBundle === true || (requireDshBundle === 'preserve' && isDshBundleManifest(currentManifest))) {
    if (!isDshBundleManifest(manifest)) throw new Error('payload is not a DSH bundle')
  }
  if (currentManifest) {
    if (JSON.stringify(dependencySuite(manifest)) !== JSON.stringify(dependencySuite(currentManifest))) {
      throw new Error('payload changes runtime dependencies; reinstall required')
    }
  }
  if (typeof integrity === 'string' && integrity.length > 0) {
    const [algorithm, expected] = integrity.split('-')
    if (algorithm !== 'sha512' || !expected) throw new Error('payload integrity uses an unsupported algorithm: ' + String(algorithm))
    if (!Buffer.isBuffer(tarball) && !(tarball instanceof Uint8Array)) throw new Error('payload integrity cannot be checked without tarball')
    const digest = createHash('sha512').update(tarball).digest('base64')
    if (digest !== expected) throw new Error('payload integrity mismatch')
  }
  return manifest
}

// ---------- backup, atomic per-file replacement, rollback ----------

function listPayloadFiles(baseDir, allowPath) {
  const allowed = allowPath || isDefaultAllowedPayloadPath
  const found = []
  const walk = (dir, prefix) => {
    let names
    try { names = readdirSync(dir) } catch { return }
    for (const name of names) {
      const full = join(dir, name)
      const relative = prefix ? prefix + '/' + name : name
      let info
      try { info = lstatSync(full) } catch { continue }
      if (info.isSymbolicLink()) continue
      if (info.isDirectory()) walk(full, relative)
      else if (allowed(relative)) found.push(relative)
    }
  }
  walk(baseDir, '')
  return found
}

export function applyPayload(files, context) {
  const options = context || {}
  const { packageDir, backupDir, log } = options
  const allowPath = options.allowPath || isDefaultAllowedPayloadPath
  if (!packageDir || !backupDir) throw new Error('applyPayload needs packageDir and backupDir')
  if (!Array.isArray(files)) throw new Error('applyPayload needs files')
  const seen = new Set()
  const targets = files.map((file) => {
    const raw = file && file.path
    if (typeof raw !== 'string') throw new Error('refusing to write outside package: ' + String(raw))
    const path = normalizePayloadPath(raw)
    if (seen.has(path)) throw new Error('payload has duplicate or invalid path: ' + String(raw))
    if (path) seen.add(path)
    const target = resolveSafePayloadTarget(packageDir, raw, allowPath)
    if (!target) throw new Error('refusing to write outside package or through a symbolic link: ' + String(raw))
    return { file: path ? { path, data: file.data } : file, target }
  })
  const before = listPayloadFiles(packageDir, allowPath)
  const partialDir = backupDir + '.partial'
  rmSync(backupDir, { recursive: true, force: true })
  rmSync(partialDir, { recursive: true, force: true })
  mkdirSync(partialDir, { recursive: true })
  try {
    for (const relative of before) {
      const source = resolveSafePath(packageDir, relative)
      const target = resolveSafePath(partialDir, relative)
      if (!source || !target || !existsSync(source)) continue
      mkdirSync(dirname(target), { recursive: true })
      copyFileSync(source, target)
    }
    renameSync(partialDir, backupDir)
  } catch (error) {
    rmSync(partialDir, { recursive: true, force: true })
    throw error
  }
  const backedUp = before
  const written = []
  try {
    for (const entry of targets) {
      const { file, target } = entry
      mkdirSync(dirname(target), { recursive: true })
      const temp = target + '.update-tmp'
      try {
        writeFileSync(temp, file.data)
        renameSync(temp, target)
      } catch (error) {
        rmSync(temp, { force: true })
        throw error
      }
      written.push(file.path)
    }
  } catch (error) {
    rollbackPayload({ packageDir, backupDir, before: backedUp, written, allowPath })
    rmSync(backupDir, { recursive: true, force: true })
    rmSync(partialDir, { recursive: true, force: true })
    if (typeof log === 'function') log('update rolled back: ' + error.message)
    throw error
  }
  return { before: backedUp, written, backupDir }
}

export function rollbackPayload(context) {
  const options = context || {}
  const { packageDir, backupDir, before, written } = options
  const allowPath = options.allowPath || isDefaultAllowedPayloadPath
  if (!packageDir || !backupDir) return { restored: [], removed: [] }
  const keep = new Set(Array.isArray(before) ? before.slice() : [])
  const removed = []
  for (const relative of Array.isArray(written) ? written : []) {
    if (keep.has(relative)) continue
    const target = resolveSafePayloadTarget(packageDir, relative, allowPath)
    if (!target) continue
    rmSync(target, { force: true })
    removed.push(relative)
  }
  const restored = []
  if (existsSync(backupDir)) {
    for (const relative of keep) {
      const source = resolveSafePayloadTarget(backupDir, relative, allowPath)
      const target = resolveSafePayloadTarget(packageDir, relative, allowPath)
      if (!source || !target || !existsSync(source)) continue
      mkdirSync(dirname(target), { recursive: true })
      const temp = target + '.update-tmp'
      try {
        copyFileSync(source, temp)
        renameSync(temp, target)
      } catch (error) {
        rmSync(temp, { force: true })
        throw error
      }
      restored.push(relative)
    }
  }
  return { restored, removed }
}

// ---------- registry and engine ----------

function normalizeRegistry(value) {
  const text = typeof value === 'string' ? value.trim().replace(/\/+$/, '') : ''
  if (!text) return DEFAULT_REGISTRY
  try {
    const url = new URL(text)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return DEFAULT_REGISTRY
    if (url.username || url.password || url.search || url.hash) return DEFAULT_REGISTRY
    return url.toString().replace(/\/+$/, '')
  } catch {
    return DEFAULT_REGISTRY
  }
}

function registryPathFor(packageName) {
  const parts = packageName.split('/')
  return parts.map((part, index) => {
    const text = index === 0 && part.startsWith('@') ? '@' + encodeURIComponent(part.slice(1)) : encodeURIComponent(part)
    return text
  }).join('%2f')
}

function npmTarballUrl(registry, packageName, version, advertised) {
  if (typeof advertised === 'string' && advertised.length > 0) {
    try {
      const advertisedUrl = new URL(advertised)
      const registryUrl = new URL(registry)
      if ((advertisedUrl.protocol === 'https:' || advertisedUrl.protocol === 'http:') && advertisedUrl.origin === registryUrl.origin) {
        return advertisedUrl.toString()
      }
    } catch { /* fall through to the deterministic URL */ }
  }
  const encoded = registryPathFor(packageName)
  const filename = packageName.slice(packageName.lastIndexOf('/') + 1) + '-' + version + '.tgz'
  return registry + '/' + encoded + '/-/' + filename
}

function sameDependencySuite(left, right) {
  return JSON.stringify(dependencySuite(left)) === JSON.stringify(dependencySuite(right))
}

function readManifestAt(packageDir) {
  try {
    const parsed = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch { return null }
}

function safeWriteJson(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  const temp = file + '.tmp'
  writeFileSync(temp, JSON.stringify(value, null, 2) + '\n')
  renameSync(temp, file)
}

export function createSelfUpdater(options) {
  const config = options || {}
  const packageDir = config.packageDir
  const dataDir = config.dataDir
  if (!packageDir || !dataDir) throw new Error('createSelfUpdater needs packageDir and dataDir')
  const initialManifest = readManifestAt(packageDir)
  const packageName = typeof config.packageName === 'string' && config.packageName.length > 0
    ? config.packageName
    : (initialManifest && typeof initialManifest.name === 'string' ? initialManifest.name : '')
  if (!packageName) throw new Error('createSelfUpdater could not determine the package name')
  const runningVersion = typeof config.runningVersion === 'string' && config.runningVersion.length > 0
    ? config.runningVersion
    : (initialManifest && typeof initialManifest.version === 'string' ? initialManifest.version : '0.0.0')
  const registry = normalizeRegistry(config.registry)
  const fetchImpl = config.fetch || ((...args) => fetch(...args))
  const now = config.now || (() => Date.now())
  const log = typeof config.log === 'function' ? config.log : () => {}
  const allowPath = typeof config.allowPath === 'function' ? config.allowPath : isDefaultAllowedPayloadPath
  const requireDshBundle = config.requireDshBundle === undefined ? 'preserve' : config.requireDshBundle
  const keepBackups = Number.isInteger(config.keepBackups) && config.keepBackups >= 0 ? config.keepBackups : 3
  const timeoutMs = Number.isFinite(config.timeoutMs) && config.timeoutMs > 0 ? config.timeoutMs : 60000
  const maxDownloadBytes = Number.isFinite(config.maxDownloadBytes) && config.maxDownloadBytes > 0 ? config.maxDownloadBytes : 8 * 1024 * 1024
  const maxUnpackedBytes = Number.isFinite(config.maxUnpackedBytes) && config.maxUnpackedBytes > 0 ? config.maxUnpackedBytes : 32 * 1024 * 1024
  const maxFileBytes = Number.isFinite(config.maxFileBytes) && config.maxFileBytes > 0 ? config.maxFileBytes : 8 * 1024 * 1024
  const maxFiles = Number.isInteger(config.maxFiles) && config.maxFiles > 0 ? config.maxFiles : 5000
  const allowPrerelease = config.allowPrerelease === true
  const lockStaleMs = Number.isFinite(config.lockStaleMs) && config.lockStaleMs >= 1000 ? config.lockStaleMs : 10 * 60 * 1000
  const autoInstallAllowed = typeof config.autoInstallAllowed === 'function' ? config.autoInstallAllowed : () => true
  const compatibility = typeof config.compatibility === 'function' ? config.compatibility : null
  const stateFile = join(dataDir, 'update-state.json')
  const logFile = join(dataDir, 'update-log.jsonl')
  const journalFile = join(dataDir, 'update-journal.json')
  const backupRoot = join(dataDir, 'update-backup')
  const lockFile = join(dataDir, 'update.lock')

  // Update source is the integrating plugin's choice: 'self' means its own
  // full-auto updater (the default); 'official' lets the DSH plugin page handle
  // updates. The kit stores the preference, while the caller checks whether the
  // host can manage this install before honoring 'official'.
  let state = { autoUpdate: true, updateSource: 'self', pendingVersion: null, holdVersion: null, updatedAt: null, lastError: null, lastCheckAt: null }
  const inFlight = { check: null, install: null }

  function diskManifest() { return readManifestAt(packageDir) }
  function diskVersion() {
    const manifest = diskManifest()
    return manifest && typeof manifest.version === 'string' ? manifest.version : null
  }

  function appendLog(entry) {
    try {
      mkdirSync(dataDir, { recursive: true })
      writeFileSync(logFile, JSON.stringify(Object.assign({ ts: now() }, entry)) + '\n', { flag: 'a' })
    } catch { /* logging must never break the update */ }
  }

  function saveState() {
    try {
      safeWriteJson(stateFile, state)
    } catch (error) {
      log('failed to persist update state: ' + error.message)
    }
  }

  function readStateFile() {
    try {
      const parsed = JSON.parse(readFileSync(stateFile, 'utf8'))
      return parsed && typeof parsed === 'object' ? parsed : null
    } catch { return null }
  }

  function clearJournal() {
    rmSync(journalFile, { force: true })
  }

  function cleanupPartialBackup() {
    try {
      const names = readdirSync(backupRoot).filter((name) => name.endsWith('.partial'))
      for (const name of names) rmSync(join(backupRoot, name), { recursive: true, force: true })
    } catch { /* no backup directory */ }
  }

  // If a previous process died during applyPayload, restore its backup before anything else.
  function recoverInterruptedUpdate() {
    if (!existsSync(journalFile)) return false
    let journal
    try { journal = JSON.parse(readFileSync(journalFile, 'utf8')) } catch { clearJournal(); return false }
    if (!journal || typeof journal.version !== 'string' || typeof journal.backupDir !== 'string') {
      clearJournal()
      return false
    }
    try {
      const rawState = readStateFile()
      const committed = rawState && rawState.pendingVersion === journal.version && diskVersion() === journal.version && existsSync(journal.backupDir)
      if (!committed && existsSync(journal.backupDir)) {
        const before = listPayloadFiles(journal.backupDir, allowPath)
        const current = listPayloadFiles(packageDir, allowPath)
        rollbackPayload({ packageDir, backupDir: journal.backupDir, before, written: current, allowPath })
        rmSync(journal.backupDir, { recursive: true, force: true })
        appendLog({ event: 'recovered', version: journal.version })
      }
      rmSync(journal.backupDir + '.partial', { recursive: true, force: true })
      clearJournal()
      cleanupPartialBackup()
      return !committed
    } catch (error) {
      log('failed to recover interrupted update: ' + error.message)
      return false
    }
  }

  function loadState() {
    recoverInterruptedUpdate()
    try {
      const parsed = readStateFile()
      if (parsed) {
        state = {
          autoUpdate: parsed.autoUpdate !== false,
          updateSource: parsed.updateSource === 'official' ? 'official' : 'self',
          pendingVersion: typeof parsed.pendingVersion === 'string' ? parsed.pendingVersion : null,
          holdVersion: typeof parsed.holdVersion === 'string' ? parsed.holdVersion : null,
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : null,
          lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
          lastCheckAt: typeof parsed.lastCheckAt === 'number' ? parsed.lastCheckAt : null,
        }
      }
    } catch { /* keep defaults */ }
    return state
  }

  function acquireLock() {
    try {
      mkdirSync(dataDir, { recursive: true })
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const fd = openSync(lockFile, 'wx', 0o600)
          const token = randomBytes(12).toString('hex')
          try { writeSync(fd, JSON.stringify({ pid: process.pid, token, at: Date.now() })) } finally { closeSync(fd) }
          return {
            token,
            release() {
              try {
                const current = JSON.parse(readFileSync(lockFile, 'utf8'))
                if (current && current.token === token) rmSync(lockFile, { force: true })
              } catch { /* gone or replaced */ }
            },
          }
        } catch (error) {
          if (!error || error.code !== 'EEXIST') return null
          let stale = false
          try {
            const current = JSON.parse(readFileSync(lockFile, 'utf8'))
            const age = Date.now() - Number(current && current.at)
            stale = !Number.isFinite(age) || age > lockStaleMs
            if (!stale && Number.isInteger(current && current.pid) && current.pid !== process.pid) {
              try { process.kill(current.pid, 0) } catch (error) { if (error && error.code === 'ESRCH') stale = true }
            }
          } catch { stale = true }
          if (!stale) return null
          rmSync(lockFile, { force: true })
        }
      }
    } catch { /* fall through */ }
    return null
  }

  async function fetchLatestRelease() {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const headers = Object.assign({ accept: 'application/json' }, typeof config.headers === 'function' ? config.headers('metadata') : config.headers)
      const response = await fetchImpl(registry + '/' + registryPathFor(packageName) + '/latest', { headers, signal: controller.signal })
      if (!response || !response.ok) return null
      const body = await response.json()
      if (!body || typeof body.version !== 'string') return null
      if (parseVersion(body.version) === null) return null
      if (isPrereleaseVersion(body.version) && !allowPrerelease) return null
      const integrity = body.dist && typeof body.dist.integrity === 'string' ? body.dist.integrity : null
      if (!integrity) return null
      return { version: body.version, integrity, tarball: body.dist && typeof body.dist.tarball === 'string' ? body.dist.tarball : null }
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  async function readResponseBody(response, controller) {
    const declared = Number(response.headers && typeof response.headers.get === 'function' ? response.headers.get('content-length') : NaN)
    if (Number.isFinite(declared) && declared > maxDownloadBytes) {
      throw new Error('download failed: too large (' + declared + ' bytes)')
    }
    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader()
      const chunks = []
      let total = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        total += value.byteLength
        if (total > maxDownloadBytes) {
          try { await reader.cancel() } catch { /* best effort */ }
          try { controller.abort() } catch { /* best effort */ }
          throw new Error('download failed: too large (over ' + maxDownloadBytes + ' bytes)')
        }
        chunks.push(Buffer.from(value))
      }
      return Buffer.concat(chunks, total)
    }
    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.length > maxDownloadBytes) throw new Error('download failed: too large (' + buffer.length + ' bytes)')
    return buffer
  }

  async function downloadTarball(target) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const url = npmTarballUrl(registry, packageName, target.version, target.tarball)
      const headers = Object.assign({ accept: 'application/octet-stream' }, typeof config.headers === 'function' ? config.headers('tarball') : config.headers)
      const response = await fetchImpl(url, { headers, signal: controller.signal })
      if (!response || !response.ok) throw new Error('download failed: http ' + (response && response.status))
      const buffer = await readResponseBody(response, controller)
      if (buffer.length === 0) throw new Error('download failed: empty body')
      if (buffer.length > maxDownloadBytes) throw new Error('download failed: too large (' + buffer.length + ' bytes)')
      return buffer
    } finally {
      clearTimeout(timer)
    }
  }

  function pruneBackups() {
    try {
      const names = readdirSync(backupRoot).filter((name) => name !== 'previous' && !name.endsWith('.partial') && parseVersion(name) !== null)
      names.sort(compareVersions)
      for (const name of names.slice(0, Math.max(0, names.length - keepBackups))) {
        rmSync(join(backupRoot, name), { recursive: true, force: true })
      }
    } catch { /* directory does not exist */ }
  }

  async function performUpdate(target, manual) {
    const tarball = await downloadTarball(target)
    const files = extractPackageFiles(tarball, { maxUnpackedBytes, maxFileBytes, maxFiles })
    const current = diskManifest()
    const manifest = verifyPayload(files, {
      integrity: target.integrity, version: target.version, tarball, packageName,
      currentManifest: current, allowPath, requireDshBundle,
    })
    if (!sameDependencySuite(manifest, current)) throw new Error('payload changes runtime dependencies; reinstall required')
    if (compatibility) {
      const accepted = await compatibility(manifest, { current, runningVersion, nodeVersion: process.version })
      if (!accepted) throw new Error('payload is incompatible with this runtime')
    }
    // The settings page may have opened while the download was running.
    if (!manual && !autoInstallAllowed()) return false
    const backupDir = join(backupRoot, target.version)
    const journal = { version: target.version, backupDir, startedAt: now(), files: files.map((file) => file.path) }
    mkdirSync(dataDir, { recursive: true })
    safeWriteJson(journalFile, journal)
    try {
      applyPayload(files, { packageDir, backupDir, allowPath, log })
    } catch (error) {
      clearJournal()
      throw error
    }
    return true
  }

  async function runOnce(options) {
    const manual = !!(options && options.manual)
    const force = !!(options && options.force)
    const checkOnly = !!(options && options.mode === 'check')
    const latest = await fetchLatestRelease()
    state.lastCheckAt = now()
    if (!latest) {
      state.lastError = manual ? 'check-failed' : state.lastError
      saveState()
      appendLog({ event: 'check-failed' })
      return Object.assign({}, state, { latest: null })
    }
    if (compareVersions(latest.version, runningVersion) <= 0) {
      state.lastError = null
      saveState()
      return Object.assign({}, state, { latest: latest.version })
    }
    if (checkOnly) {
      if (state.lastError && describeUpdateError(state.lastError) === 'check-failed') state.lastError = null
      saveState()
      return Object.assign({}, state, { latest: latest.version, checkedOnly: true })
    }
    if (state.holdVersion && latest.version === state.holdVersion && !force) {
      saveState()
      return Object.assign({}, state, { latest: latest.version, skipped: 'held' })
    }
    if (diskVersion() === latest.version) {
      state.pendingVersion = latest.version
      state.lastError = null
      saveState()
      return Object.assign({}, state, { latest: latest.version })
    }
    if (!state.autoUpdate && !manual) {
      saveState()
      return Object.assign({}, state, { latest: latest.version, skipped: 'auto-disabled' })
    }
    if (!manual && !autoInstallAllowed()) {
      saveState()
      return Object.assign({}, state, { latest: latest.version, skipped: 'page-visited' })
    }
    const lock = config.lock === false ? { release() {} } : acquireLock()
    if (!lock) {
      appendLog({ event: 'busy', version: latest.version })
      return Object.assign({}, state, { latest: latest.version, skipped: 'busy' })
    }
    try {
      if (!await performUpdate(latest, manual)) {
        saveState()
        return Object.assign({}, state, { latest: latest.version, skipped: 'page-visited' })
      }
      state.pendingVersion = latest.version
      state.holdVersion = null
      state.updatedAt = now()
      state.lastError = null
      saveState()
      clearJournal()
      pruneBackups()
      appendLog({ event: 'updated', version: latest.version })
    } catch (error) {
      clearJournal()
      const raw = error && error.message ? error.message : 'update-failed'
      state.lastError = describeUpdateError(raw)
      saveState()
      appendLog({ event: 'update-failed', version: latest.version, kind: state.lastError, message: raw })
    } finally {
      lock.release()
    }
    return Object.assign({}, state, { latest: latest.version })
  }

  const updater = {
    loadState,
    getState() {
      return Object.assign({}, state, {
        runningVersion,
        diskVersion: diskVersion(),
        updated: state.pendingVersion !== null && state.pendingVersion !== runningVersion,
        lastErrorKind: state.lastError ? describeUpdateError(state.lastError) : null,
      })
    },
    run(options) {
      const slot = options && options.mode === 'check' ? 'check' : 'install'
      if (slot === 'install' && options && options.manual && inFlight.install) {
        return inFlight.install.then(() => updater.run(options))
      }
      if (inFlight[slot]) return inFlight[slot]
      const pending = runOnce(options).finally(() => { inFlight[slot] = null })
      inFlight[slot] = pending
      return pending
    },
    setAutoUpdate(enabled) {
      state.autoUpdate = enabled !== false
      saveState()
      return updater.getState()
    },
    // Two-path integrations persist which update source the user picked. The
    // default is the plugin's own full-auto updater ('self'). This method only
    // stores the preference; it never invokes either update engine.
    setUpdateSource(source) {
      state.updateSource = source === 'official' ? 'official' : 'self'
      saveState()
      return updater.getState()
    },
    rollback() {
      const target = state.pendingVersion
      if (!target) return { restored: false, reason: 'nothing-to-roll-back' }
      const backupDir = join(backupRoot, target)
      if (!existsSync(backupDir)) return { restored: false, reason: 'no-backup' }
      const backupManifest = readManifestAt(backupDir)
      if (!backupManifest || backupManifest.name !== packageName || parseVersion(backupManifest.version) === null || backupManifest.version === target) {
        return { restored: false, reason: 'bad-backup' }
      }
      const lock = config.lock === false ? { release() {} } : acquireLock()
      if (!lock) return { restored: false, reason: 'busy' }
      try {
        const before = listPayloadFiles(backupDir, allowPath)
        const current = listPayloadFiles(packageDir, allowPath)
        const result = rollbackPayload({ packageDir, backupDir, before, written: current, allowPath })
        state.pendingVersion = null
        state.holdVersion = target
        state.updatedAt = now()
        state.lastError = null
        saveState()
        appendLog({ event: 'rolled-back', version: target, restored: result.restored.length })
        return { restored: true, version: target, holdVersion: target, files: result.restored.length }
      } finally {
        lock.release()
      }
    },
    _internal: {
      fetchLatestRelease, downloadTarball, performUpdate, listPayloadFiles,
      recoverInterruptedUpdate, clearJournal,
    },
  }
  return updater
}


// ---------- DSH native update helpers ----------
//
// DSH 0.2.2-rc.1+ exposes pluginManager.listVersions/updateBundle. Prefer that
// path whenever the installed bundle is hosted as a registry dependency or a
// Git spec pinned to a full commit: the host owns dependency installation,
// compatibility checks, cancellation and failure restoration. The fallback
// engine above exists for older hosts and for installs the host refuses to
// manage (typically a GitHub branch spec).

function pluginManagerOf(ctx) {
  if (!ctx || typeof ctx !== 'object') return null
  try {
    if (typeof ctx.get === 'function') {
      const service = ctx.get('pluginManager')
      if (service) return service
    }
  } catch { /* old host or no such service */ }
  try {
    if (ctx.pluginManager) return ctx.pluginManager
  } catch { /* cordis without inject */ }
  return null
}

function hostPackageName(packageName) {
  return typeof packageName === 'string' && packageName.length > 0 ? packageName : null
}

/**
 * Decide which update path is appropriate for the installed bundle.
 * @returns {Promise<{backend:'host', strategy:'registry'|'git', installed?:string, source?:string}
 *   | {backend:'self', reason:string}
 *   | {backend:'none', reason:string}>}
 */
export async function resolveDshUpdateRoute(ctx, packageName, options) {
  const name = hostPackageName(packageName)
  const opts = options || {}
  if (!name) return { backend: 'none', reason: 'package-name-required' }
  const manager = pluginManagerOf(ctx)
  if (!manager || typeof manager.listBundles !== 'function') return { backend: 'self', reason: 'host-update-api-unavailable' }
  let bundle = null
  try {
    const listed = await manager.listBundles({ names: [name] })
    bundle = Array.isArray(listed) ? listed[0] : null
  } catch {
    return { backend: 'self', reason: 'host-inventory-failed' }
  }
  if (!bundle) return { backend: 'self', reason: 'bundle-not-listed' }
  const source = typeof bundle.source === 'string' ? bundle.source : ''
  if (bundle.update === 'registry' || bundle.update === 'git') {
    return { backend: 'host', strategy: bundle.update, installed: typeof bundle.version === 'string' ? bundle.version : undefined, source }
  }
  if (bundle.official === true) return { backend: 'none', reason: 'official-bundle' }
  if (/^(?:link:|file:)/.test(source)) return { backend: 'none', reason: 'local-install' }
  if (opts.allowUnmanagedFallback === false) return { backend: 'none', reason: 'host-cannot-update' }
  // A GitHub branch spec is the common case: the host deliberately declines it,
  // but the package is still installed in the profile and may publish versions.
  return { backend: 'self', reason: 'host-cannot-update' }
}

/**
 * Read newer versions through the host's compatibility-aware listing.
 * Picks the newest non-prerelease, non-deprecated, compatible bundle version.
 */
export async function listDshVersions(ctx, packageName, options) {
  const name = hostPackageName(packageName)
  const opts = options || {}
  if (!name) return { status: 'refused', problem: 'invalid-name', versions: [], reason: 'package name is required' }
  const manager = pluginManagerOf(ctx)
  if (!manager || typeof manager.listVersions !== 'function') {
    return { status: 'refused', problem: 'host-unavailable', versions: [], reason: 'host has no pluginManager.listVersions' }
  }
  let listed
  try {
    listed = await manager.listVersions(name, opts.registry ? { registry: opts.registry } : {})
  } catch (error) {
    return { status: 'refused', problem: 'unknown', versions: [], reason: error && error.message ? error.message : String(error) }
  }
  if (!listed || listed.status !== 'listed') {
    return {
      status: 'refused', problem: (listed && listed.problem) || 'unknown', versions: [],
      reason: listed && listed.reason ? listed.reason : 'version listing failed',
      attempts: listed && listed.attempts ? listed.attempts : [],
    }
  }
  const usable = []
  for (const row of Array.isArray(listed.versions) ? listed.versions : []) {
    if (!row || parseVersion(row.version) === null) continue
    if (row.bundle === false) continue
    if (row.deprecated && opts.allowDeprecated !== true) continue
    if (row.incompatible && opts.allowIncompatible !== true) continue
    if (row.prerelease && opts.allowPrerelease !== true) continue
    if (parseVersion(row.version).prerelease.length > 0 && opts.allowPrerelease !== true) continue
    usable.push({ version: row.version, tags: row.tags || [], publishedAt: row.publishedAt, deprecated: row.deprecated, incompatible: row.incompatible })
  }
  usable.sort((left, right) => compareVersions(right.version, left.version))
  return {
    status: 'listed', installed: listed.installed, registry: listed.registry,
    versions: usable.map((row) => row.version), latest: usable.length > 0 ? usable[0].version : null,
    rows: usable, omitted: listed.omitted || 0, attempts: listed.attempts || [],
  }
}

/**
 * Ask the host to replace a bundle with an exact newer version.
 * The host removes/reinstalls the bundle and validates compatibility/identity.
 * Check cancellation/result.application before reporting success.
 */
export async function installDshUpdate(ctx, packageName, version, options) {
  const name = hostPackageName(packageName)
  const opts = options || {}
  if (!name) return { ok: false, application: 'failed', error: 'package name is required' }
  if (parseVersion(version) === null) return { ok: false, application: 'failed', error: 'version must be exact semver' }
  const manager = pluginManagerOf(ctx)
  if (!manager || typeof manager.updateBundle !== 'function') {
    return { ok: false, application: 'failed', error: 'host has no pluginManager.updateBundle' }
  }
  const payload = { requestId: opts.requestId }
  if (opts.registry !== undefined) payload.registry = opts.registry
  if (opts.spec !== undefined) payload.spec = opts.spec
  if (Array.isArray(opts.approvedBuilds) && opts.approvedBuilds.length > 0) payload.approvedBuilds = opts.approvedBuilds
  try {
    const raw = await manager.updateBundle(name, version, payload)
    const result = raw && raw.result ? raw.result : null
    const application = result && result.application ? result.application : 'failed'
    const ok = (application === 'applied' || application === 'restart-required' || application === 'overridden')
      && !(raw && raw.restore && raw.restore.application === 'failed')
    return {
      ok,
      from: raw && raw.from, to: raw && raw.to, step: raw && raw.step,
      application, restartRequired: application === 'restart-required',
      result, restore: raw && raw.restore, raw,
    }
  } catch (error) {
    return { ok: false, application: 'failed', error: error && error.message ? error.message : String(error), raw: error }
  }
}

/**
 * One automatic update cycle through the host's native update engine.
 *
 * The caller owns scheduling. This helper only handles a registry bundle that
 * DSH lists as natively updatable: ask the host for newer, compatible
 * versions and - unless autoInstall is false - call updateBundle. It never
 * replaces package files itself. For Git bundles, local links, old hosts or
 * bundles the host cannot manage it returns handled: false (fallback allowed).
 *
 * @param {object} ctx - DSH host context exposing ctx.get('pluginManager').
 * @param {string} packageName - Bundle/package name.
 * @param {object} [options]
 * @param {boolean} [options.autoInstall=true] - false checks only.
 * @param {string} [options.runningVersion] - In-memory version, to avoid
 *   installing over a newer on-disk version that is waiting for a restart.
 * @param {object} [options.route] - Already resolved route, to avoid repeat probes.
 * @param {string} [options.requestId] - Host update request id.
 * @returns {Promise<object>} { handled, route, listed?, latest?, available?, installed?, result? }
 */
export async function autoUpdateThroughDshHost(ctx, packageName, options) {
  const name = hostPackageName(packageName)
  const opts = options || {}
  if (!name) return { handled: false, code: 'invalid-name' }
  const route = opts.route || await resolveDshUpdateRoute(ctx, name, opts)
  if (!route || route.backend !== 'host') return { handled: false, route }
  if (route.strategy !== 'registry') {
    return { handled: true, route, installed: false, available: false, reason: 'git-version-listing-unsupported' }
  }
  const listed = await listDshVersions(ctx, name, {
    registry: opts.registry,
    allowPrerelease: opts.allowPrerelease,
    allowDeprecated: opts.allowDeprecated,
    allowIncompatible: opts.allowIncompatible,
  })
  if (listed.status !== 'listed') {
    return { handled: true, route, listed, installed: false, available: false }
  }
  const latest = listed.latest
  const installedVersion = typeof opts.runningVersion === 'string' && opts.runningVersion.length > 0
    ? opts.runningVersion
    : listed.installed
  let available = false
  if (typeof latest === 'string') {
    available = typeof installedVersion !== 'string' || parseVersion(installedVersion) === null
      ? true
      : compareVersions(latest, installedVersion) > 0
  }
  if (!available || opts.autoInstall === false) {
    return { handled: true, route, listed, installed: false, available, latest: latest || null }
  }
  const result = await installDshUpdate(ctx, name, latest, {
    registry: typeof listed.registry === 'string' ? listed.registry : undefined,
    requestId: opts.requestId,
  })
  return { handled: true, route, listed, installed: result.ok === true, available: true, latest, result }
}
