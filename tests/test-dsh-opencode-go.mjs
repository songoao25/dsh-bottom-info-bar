// Issue #371: dsh-opencode-go 的模型 provider 是 dsh-opencode-go，不是内置的 opencode-go。
// 底栏必须把它识别为 OpenCode Go 订阅，并优先走该插件注册的 opencodeGoUsage 服务。
// 用法：node tests/test-dsh-opencode-go.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CREDENTIAL_CATALOG, SUBSCRIPTION_PROVIDERS } from '../src/constants.js'
import { accountForProvider, providerIdentityFor } from '../src/accounting.js'

let pass = 0
let fail = 0
async function check(label, body) {
  try {
    await body()
    pass++
    console.log('PASS  ' + label)
  } catch (err) {
    fail++
    console.error('FAIL  ' + label + ' → ' + ((err && err.stack) || err))
  }
}

// ---------- provider 身份 ----------
await check('dsh-opencode-go 在订阅 provider 集合中', () => {
  assert.ok(SUBSCRIPTION_PROVIDERS.includes('dsh-opencode-go'))
})
await check('opencode-go 凭据目录覆盖 dsh-opencode-go', () => {
  const entry = CREDENTIAL_CATALOG.find((item) => item.id === 'opencode-go')
  assert.ok(entry && entry.providers.includes('dsh-opencode-go'))
})
await check('dsh-opencode-go 花费并入 opencode-go 账户、订阅独立成源（防与内置账号串额度）', () => {
  assert.deepEqual(providerIdentityFor('dsh-opencode-go'), { account: 'opencode-go', subscription: 'dsh-opencode-go', billing: null })
  assert.equal(accountForProvider('dsh-opencode-go'), 'opencode-go')
})
await check('派生协议后缀沿用 dsh-opencode-go 身份', () => {
  assert.equal(providerIdentityFor('dsh-opencode-go-responses')?.subscription, 'dsh-opencode-go')
  assert.equal(accountForProvider('dsh-opencode-go-responses'), 'opencode-go')
})
await check('客户端把 dsh-opencode-go 显示为 OpenCode Go', () => {
  const clientSrc = readFileSync(join(import.meta.dirname, '..', 'src', 'client-bundle.js'), 'utf8')
  const match = clientSrc.match(/function subscriptionServiceName\(provider\) \{[\s\S]*?\n      \}/)
  assert.ok(match, '找不到 subscriptionServiceName')
  const subscriptionServiceName = new Function('t', '"use strict"; ' + match[0] + '\nreturn subscriptionServiceName')((key) => key)
  assert.equal(subscriptionServiceName('dsh-opencode-go'), 'OpenCode Go')
})

// ---------- host 实际 apply + RPC ----------
const tmpData = mkdtempSync(join(tmpdir(), 'bib-dsh-opencode-go-'))
process.env.DSH_BOTTOM_INFO_BAR_DATA_DIR = tmpData
process.env.DSH_BOTTOM_INFO_BAR_SELF_UPDATE = 'off'
process.env.DSH_BOTTOM_INFO_BAR_OPENCODE_AUTH = join(tmpData, 'no-opencode-auth.json')
process.env.DSH_BOTTOM_INFO_BAR_CODEX_AUTH = join(tmpData, 'no-codex-auth.json')
process.env.DSH_BOTTOM_INFO_BAR_COMMAND_CODE_AUTH = join(tmpData, 'no-command-code-auth.json')

const realFetch = globalThis.fetch
const plugin = (await import('../src/host.js')).default
const OPENCODE_USAGE_URL = 'https://opencode.ai/zen/go/v1/usage'

function makeHarness(options = {}) {
  const captured = { route: null, readCalls: 0, credentialRefs: [], fetchCalls: [] }
  const ctx = {
    get(name) {
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'dsh-opencode-go', model: 'deepseek-v4.1-flash' }) }
      }
      if (name === 'opencodeGoUsage') {
        if (options.service === 'missing') return undefined
        if (options.service === 'throws') {
          return { read: async () => { captured.readCalls++; throw new Error('no account configured') } }
        }
        if (options.service === 'empty') {
          return { read: async () => { captured.readCalls++; return {} } }
        }
        if (options.service === 'hang') {
          return { read: () => { captured.readCalls++; return new Promise(() => {}) } }
        }
        return { read: async () => { captured.readCalls++; return options.usage } }
      }
      return undefined
    },
    credentials: {
      resolve: async (ref) => {
        captured.credentialRefs.push(ref)
        const credentials = options.credentials || {}
        return Object.hasOwn(credentials, ref) ? { value: credentials[ref] } : undefined
      },
    },
    shell: { resolve: () => ({}), run: async () => ({ exitCode: 0, stdout: { text: '' } }) },
    interval() { return () => {} },
    timeout() { return () => {} },
    on() { return () => {} },
    inject(services, callback) {
      const webCtx = {
        effect(fn) { const dispose = fn(); return () => { if (typeof dispose === 'function') dispose() } },
        connection: { requestRejection() { return undefined } },
        webServer: { register(route) { captured.route = route; return () => {} } },
      }
      callback(webCtx)
      return () => {}
    },
  }
  globalThis.fetch = async (url, init) => {
    captured.fetchCalls.push({ url: String(url), init })
    return options.fetchResponse ? options.fetchResponse : { ok: false, status: 500, json: async () => ({}) }
  }
  const dispose = plugin.apply(ctx)
  return { captured, dispose }
}

async function invoke(route, method, body) {
  const listeners = {}
  const req = {
    url: '/_dsh/dsh-bottom-info-bar/' + method,
    method: 'POST',
    headers: { 'sec-fetch-site': 'same-origin' },
    on(event, callback) { (listeners[event] ||= []).push(callback); return req },
    destroy() {},
  }
  let status = 0
  let text = ''
  const res = { writeHead(code) { status = code }, end(payload) { text = String(payload) } }
  const pending = route.handler(req, res)
  for (const callback of listeners.data || []) callback(Buffer.from(JSON.stringify(body)))
  for (const callback of listeners.end || []) callback()
  await pending
  return { status, payload: JSON.parse(text) }
}

const selection = { selection: { provider: 'dsh-opencode-go', model: 'deepseek-v4.1-flash' } }
const serviceUsage = {
  rolling: { status: 'ok', percent: 12, resetsAt: '2026-12-17T21:00:00.000Z' },
  weekly: { status: 'ok', percent: 34, resetsAt: '2026-12-24T00:00:00.000Z' },
  monthly: { status: 'rate-limited', percent: 2, resetsAt: '2027-01-01T00:00:00.000Z' },
}
const expectedWindows = [
  { key: 'five_hour', label: '5 小时', usedPercent: 12, resetsAt: Date.parse('2026-12-17T21:00:00.000Z') },
  { key: 'seven_day', label: '周', usedPercent: 34, resetsAt: Date.parse('2026-12-24T00:00:00.000Z') },
  { key: 'monthly', label: '月', usedPercent: 100, resetsAt: Date.parse('2027-01-01T00:00:00.000Z') },
]

try {
  await check('dsh-opencode-go 会话识别为订阅制', async () => {
    const { captured, dispose } = makeHarness({ usage: serviceUsage })
    try {
      assert.ok(captured.route, 'webServer 路由未注册')
      const r = await invoke(captured.route, 'getBillingMode', selection)
      assert.equal(r.status, 200)
      assert.equal(r.payload.mode, 'subscription')
      assert.equal(r.payload.provider, 'dsh-opencode-go')
      assert.equal(r.payload.reason, 'provider:dsh-opencode-go')
    } finally { dispose() }
  })

  await check('额度优先来自 opencodeGoUsage.read()，不解析旧凭据或发 HTTP', async () => {
    const { captured, dispose } = makeHarness({ usage: serviceUsage })
    try {
      assert.ok(captured.route, 'webServer 路由未注册')
      const r = await invoke(captured.route, 'getSubscriptionSnapshot', selection)
      assert.equal(r.status, 200)
      assert.equal(r.payload.mode, 'subscription')
      assert.equal(r.payload.provider, 'dsh-opencode-go')
      assert.equal(r.payload.source, 'dsh-opencode-go')
      assert.equal(r.payload.plan, 'OpenCode Go')
      assert.equal(r.payload.error, null)
      assert.deepEqual(r.payload.windows, expectedWindows)
      assert.ok(captured.readCalls >= 1, '应调用 opencodeGoUsage.read()')
      assert.deepEqual(captured.credentialRefs, [], '服务成功时不应解析旧凭据')
      assert.deepEqual(captured.fetchCalls.filter((entry) => entry.url === OPENCODE_USAGE_URL), [], '服务成功时不应发额度 HTTP 请求')
    } finally { dispose() }
  })

  const fallbackUsage = { usage: { rolling: { status: 'ok', percent: 50, resetsAt: '2026-12-18T00:00:00.000Z' } } }
  for (const service of ['missing', 'throws', 'empty']) {
    await check('opencodeGoUsage ' + service + ' → 回退 OPENCODE_API_KEY + HTTP', async () => {
      const { captured, dispose } = makeHarness({
        service,
        credentials: { OPENCODE_API_KEY: 'sk-default' },
        fetchResponse: { ok: true, status: 200, json: async () => fallbackUsage },
      })
      try {
        assert.ok(captured.route, 'webServer 路由未注册')
        const r = await invoke(captured.route, 'getSubscriptionSnapshot', selection)
        assert.equal(r.status, 200)
        assert.equal(r.payload.error, null)
        assert.equal(r.payload.source, 'dsh-opencode-go')
        assert.equal(r.payload.plan, 'OpenCode Go')
        assert.equal(r.payload.windows[0].key, 'five_hour')
        assert.equal(r.payload.windows[0].usedPercent, 50)
        assert.deepEqual(captured.credentialRefs, ['OPENCODE_GO_API_KEY', 'OPENCODE_API_KEY'])
        const usageFetches = captured.fetchCalls.filter((entry) => entry.url === OPENCODE_USAGE_URL)
        assert.equal(usageFetches.length, 1)
        assert.equal(usageFetches[0].init.headers.Authorization, 'Bearer sk-default')
      } finally { dispose() }
    })
  }

  await check('opencodeGoUsage 返回 { usage: {...} } 包裹形态也能解析', async () => {
    const { captured, dispose } = makeHarness({ usage: { usage: serviceUsage } })
    try {
      const r = await invoke(captured.route, 'getSubscriptionSnapshot', selection)
      assert.equal(r.payload.error, null)
      assert.deepEqual(r.payload.windows, expectedWindows)
    } finally { dispose() }
  })

  await check('opencodeGoUsage.read() 挂死 → 超时后回退凭据 + HTTP（不挂死快照引擎）', async () => {
    process.env.DSH_BOTTOM_INFO_BAR_OPENCODE_SERVICE_TIMEOUT_MS = '50'
    const { captured, dispose } = makeHarness({
      service: 'hang',
      credentials: { OPENCODE_API_KEY: 'sk-default' },
      fetchResponse: { ok: true, status: 200, json: async () => fallbackUsage },
    })
    try {
      const r = await invoke(captured.route, 'getSubscriptionSnapshot', selection)
      assert.equal(r.payload.error, null)
      assert.equal(r.payload.windows[0].usedPercent, 50)
    } finally {
      delete process.env.DSH_BOTTOM_INFO_BAR_OPENCODE_SERVICE_TIMEOUT_MS
      dispose()
    }
  })

  await check('内置 opencode-go 会话不读插件服务、也不借 OPENCODE_API_KEY', async () => {
    const { captured, dispose } = makeHarness({
      usage: serviceUsage,
      credentials: { OPENCODE_API_KEY: 'sk-zen-not-go' },
      fetchResponse: { ok: true, status: 200, json: async () => fallbackUsage },
    })
    try {
      const builtin = { selection: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' } }
      const r = await invoke(captured.route, 'getSubscriptionSnapshot', builtin)
      assert.equal(r.payload.source, 'opencode-go')
      assert.equal(captured.readCalls, 0, '内置源不应调用 opencodeGoUsage.read()')
      assert.deepEqual(captured.credentialRefs, ['OPENCODE_GO_API_KEY'])
      assert.equal(r.payload.error && r.payload.error.kind, 'no-key')
      assert.deepEqual(captured.fetchCalls.filter((entry) => entry.url === OPENCODE_USAGE_URL), [])
    } finally { dispose() }
  })
} finally {
  globalThis.fetch = realFetch
  rmSync(tmpData, { recursive: true, force: true })
}

console.log('\n结果：' + pass + ' PASS / ' + fail + ' FAIL')
process.exit(fail > 0 ? 1 : 0)
