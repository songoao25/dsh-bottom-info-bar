// Issue #427: DSH 0.4.0-alpha.2 renamed the timer service 'timer' -> 'std:timer'.
// A hard-coded top-level inject of either name leaves the plugin pending forever
// on the other host generation. Periodic refresh must be scheduled exactly once
// whichever name the host provides, and the plugin must still apply with neither.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tmpData = mkdtempSync(join(tmpdir(), 'bib-timer-compat-'))
process.env.DSH_BOTTOM_INFO_BAR_DATA_DIR = tmpData
process.env.DSH_BOTTOM_INFO_BAR_SELF_UPDATE = 'off'
process.env.DSH_BOTTOM_INFO_BAR_CODEX_AUTH = join(tmpData, 'no-codex-auth.json')
process.env.DSH_BOTTOM_INFO_BAR_OPENCODE_AUTH = join(tmpData, 'no-opencode-auth.json')
process.env.DSH_BOTTOM_INFO_BAR_COMMAND_CODE_AUTH = join(tmpData, 'no-command-code-auth.json')
delete process.env.COMMAND_CODE_API_KEY
delete process.env.CMD_API_KEY

const plugin = (await import('../lib/index.js')).default

// Source guard: no hard-coded timer name in the top-level inject, and no direct
// ctx.interval( calls outside the compat scheduler.
const host = readFileSync(new URL('../src/host.js', import.meta.url), 'utf8')
assert.match(host, /export default \{\n(?:.*\n)*?  inject: \['credentials'\],/)
assert.doesNotMatch(host, /ctx\.interval\(/)
assert.match(host, /\['std:timer', 'timer'\]/)

function makeCtx(available) {
  const captured = { intervals: [], injected: [] }
  const ctx = {
    get: () => undefined,
    credentials: { resolve: async () => undefined },
    on: () => () => {},
    inject(services, cb) {
      captured.injected.push(services.join('+'))
      const timerService = services.find((name) => name === 'std:timer' || name === 'timer')
      if (timerService) {
        if (available.includes(timerService)) {
          cb({ interval(fn, ms) { captured.intervals.push(ms); return () => {} } })
        }
        return () => {}
      }
      cb({
        effect(fn) { const d = fn(); return () => { if (typeof d === 'function') d() } },
        connection: { requestRejection: () => undefined },
        webServer: { register: () => () => {} },
      })
      return () => {}
    },
  }
  return { captured, ctx }
}

for (const [label, available] of [
  ['new host (std:timer only)', ['std:timer']],
  ['old host (timer only)', ['timer']],
  ['transition host (both names)', ['std:timer', 'timer']],
  ['no timer service at all', []],
]) {
  const { captured, ctx } = makeCtx(available)
  const dispose = plugin.apply(ctx)
  const expected = available.length ? 4 : 0
  assert.equal(captured.intervals.length, expected, label + ': periodic jobs scheduled exactly once')
  if (expected) {
    assert.deepEqual([...captured.intervals].sort((a, b) => a - b).slice(0, 3), [60000, 60000, 60000], label + ': three 60s refresh jobs')
  }
  assert.ok(captured.injected.includes('std:timer') && captured.injected.includes('timer'), label + ': both names probed')
  await dispose()
  console.log('PASS  ' + label)
}

rmSync(tmpData, { recursive: true, force: true })
console.log('test-timer-service-compat: all passed')
