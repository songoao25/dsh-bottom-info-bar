// 官方 dsh-volcengine-plugin 的模型 provider 是 `volcengine`（不是 volcengine-ark）。
// 底栏必须把它识别为火山方舟订阅额度，并沿用 auto 源（先 Agent Plan，未开通再 Coding Plan）。
// 用法：node tests/test-volcengine-plugin-provider.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CREDENTIAL_CATALOG, PROVIDER_DEFAULT_CURRENCY, SUBSCRIPTION_PROVIDERS } from '../src/constants.js'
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
await check('volcengine 在订阅 provider 集合中', () => {
  assert.ok(SUBSCRIPTION_PROVIDERS.includes('volcengine'))
})
await check('volcengine-ark 凭据目录覆盖 volcengine', () => {
  const entry = CREDENTIAL_CATALOG.find((item) => item.id === 'volcengine-ark')
  assert.ok(entry && entry.providers.includes('volcengine'))
})
await check('volcengine 账本币种显式登记为 CNY', () => {
  assert.equal(PROVIDER_DEFAULT_CURRENCY.volcengine, 'CNY')
})
await check('volcengine 花费并入火山方舟账户、走通用 auto 订阅源', () => {
  assert.deepEqual(providerIdentityFor('volcengine'), { account: 'volcengine-ark', subscription: 'volcengine-ark', billing: null })
  assert.equal(accountForProvider('volcengine'), 'volcengine-ark')
})
await check('客户端把 volcengine 显示为 Volcengine Ark', () => {
  const clientSrc = readFileSync(join(import.meta.dirname, '..', 'src', 'client-bundle.js'), 'utf8')
  const match = clientSrc.match(/function subscriptionServiceName\(provider\) \{[\s\S]*?\n      \}/)
  assert.ok(match, '找不到 subscriptionServiceName')
  const subscriptionServiceName = new Function('t', '"use strict"; ' + match[0] + '\nreturn subscriptionServiceName')((key) => key)
  assert.equal(subscriptionServiceName('volcengine'), 'Volcengine Ark')
})

// ---------- host 实际 apply + RPC ----------
const tmpData = mkdtempSync(join(tmpdir(), 'bib-volcengine-provider-'))
process.env.DSH_BOTTOM_INFO_BAR_DATA_DIR = tmpData
process.env.DSH_BOTTOM_INFO_BAR_SELF_UPDATE = 'off'
process.env.DSH_BOTTOM_INFO_BAR_OPENCODE_AUTH = join(tmpData, 'no-opencode-auth.json')
process.env.DSH_BOTTOM_INFO_BAR_CODEX_AUTH = join(tmpData, 'no-codex-auth.json')
process.env.DSH_BOTTOM_INFO_BAR_COMMAND_CODE_AUTH = join(tmpData, 'no-command-code-auth.json')

const realFetch = globalThis.fetch
const plugin = (await import('../src/host.js')).default

function makeHarness(options = {}) {
  const captured = { route: null, credentialRefs: [], fetchCalls: [] }
  const ctx = {
    get(name) {
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'volcengine', model: 'deepseek-v4.1-flash' }) }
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
      callback({
        effect(fn) { const dispose = fn(); return () => { if (typeof dispose === 'function') dispose() } },
        connection: { requestRejection() { return undefined } },
        webServer: { register(route) { captured.route = route; return () => {} } },
      })
      return () => {}
    },
  }
  globalThis.fetch = async (url, init) => {
    captured.fetchCalls.push({ url: String(url), init })
    if (typeof options.fetchResponse === 'function') return options.fetchResponse(String(url))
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

const selection = { selection: { provider: 'volcengine', model: 'deepseek-v4.1-flash' } }
const agentResponse = {
  ResponseMetadata: { RequestId: 'req-test', Action: 'GetAFPUsage' },
  Result: {
    Tier: 'medium',
    AFPFiveHour: { Quota: 1000, Used: 250, Percent: 25, ResetTimestamp: 1797500000 },
    AFPWeekly: { Quota: 5000, Used: 4000, Percent: 80 },
    AFPMonthly: { Quota: 20000, Used: 14200, Percent: 71 },
  },
}

try {
  await check('volcengine 会话识别为订阅制', async () => {
    const { captured, dispose } = makeHarness({})
    try {
      assert.ok(captured.route, 'webServer 路由未注册')
      const r = await invoke(captured.route, 'getBillingMode', selection)
      assert.equal(r.status, 200)
      assert.equal(r.payload.mode, 'subscription')
      assert.equal(r.payload.provider, 'volcengine')
      assert.equal(r.payload.reason, 'provider:volcengine')
    } finally { dispose() }
  })

  await check('volcengine 额度走火山方舟 auto 源并解析 Agent Plan 三窗口', async () => {
    const { captured, dispose } = makeHarness({
      credentials: { VOLC_ACCESS_KEY: 'AKLT-TEST', VOLC_SECRET_KEY: 'secret-test' },
      fetchResponse: { ok: true, status: 200, json: async () => agentResponse },
    })
    try {
      assert.ok(captured.route, 'webServer 路由未注册')
      const r = await invoke(captured.route, 'getSubscriptionSnapshot', selection)
      assert.equal(r.status, 200)
      assert.equal(r.payload.mode, 'subscription')
      assert.equal(r.payload.provider, 'volcengine')
      assert.equal(r.payload.source, 'volcengine-ark')
      assert.equal(r.payload.error, null)
      assert.equal(r.payload.plan, 'Volcengine Ark Agent Plan medium')
      assert.deepEqual(r.payload.windows.map((w) => [w.key, w.usedPercent]), [['five_hour', 25], ['seven_day', 80], ['monthly', 71]])
      const usageFetches = captured.fetchCalls.filter((entry) => entry.url.includes('Action=GetAFPUsage'))
      assert.equal(usageFetches.length, 1)
      assert.ok(usageFetches[0].init.headers.Authorization.includes('Credential=AKLT-TEST/'))
      assert.deepEqual(captured.credentialRefs.slice(0, 2).sort(), ['VOLC_ACCESS_KEY', 'VOLC_SECRET_KEY'])
    } finally { dispose() }
  })

  await check('volcengine 无 Agent Plan 时回落 Coding Plan 三窗口', async () => {
    const codingResponse = {
      ResponseMetadata: { RequestId: 'req-test-coding', Action: 'GetCodingPlanUsage' },
      Result: {
        Status: 'Running',
        QuotaUsage: [
          { Level: 'session', Percent: 10, ResetTimestamp: 1797500000 },
          { Level: 'weekly', Percent: 20, ResetTimestamp: 1798000000 },
          { Level: 'monthly', Percent: 30, ResetTimestamp: 1799000000 },
        ],
      },
    }
    const { captured, dispose } = makeHarness({
      credentials: { VOLC_ACCESS_KEY: 'AKLT-TEST', VOLC_SECRET_KEY: 'secret-test' },
      fetchResponse: (url) => url.includes('Action=GetAFPUsage')
        ? { ok: true, status: 200, json: async () => ({ Result: { AFPFiveHour: { Quota: 0, Used: 0, Percent: 0 } } }) }
        : { ok: true, status: 200, json: async () => codingResponse },
    })
    try {
      const r = await invoke(captured.route, 'getSubscriptionSnapshot', selection)
      assert.equal(r.status, 200)
      assert.equal(r.payload.error, null)
      assert.equal(r.payload.plan, 'Volcengine Ark Coding Plan')
      assert.deepEqual(r.payload.windows.map((w) => [w.key, w.usedPercent]), [['five_hour', 10], ['seven_day', 20], ['monthly', 30]])
      assert.equal(captured.fetchCalls.filter((entry) => entry.url.includes('Action=GetAFPUsage')).length, 1)
      assert.equal(captured.fetchCalls.filter((entry) => entry.url.includes('Action=GetCodingPlanUsage')).length, 1)
    } finally { dispose() }
  })
} finally {
  globalThis.fetch = realFetch
  rmSync(tmpData, { recursive: true, force: true })
}

console.log('\n结果：' + pass + ' PASS / ' + fail + ' FAIL')
process.exit(fail > 0 ? 1 : 0)
