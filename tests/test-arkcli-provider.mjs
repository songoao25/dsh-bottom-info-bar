// ArkCLI 的 DSH 接入按套餐类型生成 provider（arkcli-<planType>），底栏必须按火山方舟订阅额度识别。
// 用法：node tests/test-arkcli-provider.mjs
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

const AGENT_PROVIDERS = ['arkcli-agent-plan', 'arkcli-agent-plan-team']
const CODING_PROVIDERS = ['arkcli-coding-plan', 'arkcli-coding-plan-team']

for (const id of [...AGENT_PROVIDERS, ...CODING_PROVIDERS]) {
  const expected = {
    account: 'volcengine-ark',
    subscription: AGENT_PROVIDERS.includes(id) ? 'volcengine-agent' : 'volcengine-coding',
    billing: null,
  }
  await check(id + ' 在订阅 provider 集合中', () => {
    assert.ok(SUBSCRIPTION_PROVIDERS.includes(id))
  })
  await check(id + ' 被火山方舟凭据目录覆盖', () => {
    const entry = CREDENTIAL_CATALOG.find((item) => item.id === 'volcengine-ark')
    assert.ok(entry && entry.providers.includes(id))
  })
  await check(id + ' 账本币种显式登记为 CNY', () => {
    assert.equal(PROVIDER_DEFAULT_CURRENCY[id], 'CNY')
  })
  await check(id + ' 身份映射指向对应火山方舟套餐源', () => {
    assert.deepEqual(providerIdentityFor(id), expected)
    assert.equal(accountForProvider(id), 'volcengine-ark')
  })
}

await check('客户端把 ArkCLI 火山套餐显示为 Volcengine Ark', () => {
  const clientSrc = readFileSync(join(import.meta.dirname, '..', 'src', 'client-bundle.js'), 'utf8')
  const match = clientSrc.match(/function subscriptionServiceName\(provider\) \{[\s\S]*?\n      \}/)
  assert.ok(match, '找不到 subscriptionServiceName')
  const subscriptionServiceName = new Function('t', '"use strict"; ' + match[0] + '\nreturn subscriptionServiceName')((key) => key)
  for (const id of [...AGENT_PROVIDERS, ...CODING_PROVIDERS]) assert.equal(subscriptionServiceName(id), 'Volcengine Ark')
})

const tmpData = mkdtempSync(join(tmpdir(), 'bib-arkcli-provider-'))
process.env.DSH_BOTTOM_INFO_BAR_DATA_DIR = tmpData
process.env.DSH_BOTTOM_INFO_BAR_SELF_UPDATE = 'off'
process.env.DSH_BOTTOM_INFO_BAR_OPENCODE_AUTH = join(tmpData, 'no-opencode-auth.json')
process.env.DSH_BOTTOM_INFO_BAR_CODEX_AUTH = join(tmpData, 'no-codex-auth.json')
process.env.DSH_BOTTOM_INFO_BAR_COMMAND_CODE_AUTH = join(tmpData, 'no-command-code-auth.json')

const realFetch = globalThis.fetch
const plugin = (await import('../src/host.js')).default

function makeHarness(options = {}) {
  const provider = options.provider || 'arkcli-agent-plan'
  const captured = { route: null, credentialRefs: [], fetchCalls: [] }
  const ctx = {
    get(name) {
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider, model: 'deepseek-v4.1-flash' }) }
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

const agentResponse = {
  ResponseMetadata: { RequestId: 'req-test', Action: 'GetAFPUsage' },
  Result: {
    Tier: 'medium',
    AFPFiveHour: { Quota: 1000, Used: 250, Percent: 25, ResetTimestamp: 1797500000 },
    AFPWeekly: { Quota: 5000, Used: 4000, Percent: 80 },
    AFPMonthly: { Quota: 20000, Used: 14200, Percent: 71 },
  },
}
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
const credentials = { VOLC_ACCESS_KEY: 'AKLT-TEST', VOLC_SECRET_KEY: 'secret-test' }

try {
  for (const provider of AGENT_PROVIDERS) {
    const selection = { selection: { provider, model: 'deepseek-v4.1-flash' } }
    await check(provider + ' 会话识别为订阅制', async () => {
      const { captured, dispose } = makeHarness({ provider })
      try {
        const mode = await invoke(captured.route, 'getBillingMode', selection)
        assert.equal(mode.status, 200)
        assert.equal(mode.payload.mode, 'subscription')
        assert.equal(mode.payload.provider, provider)
        assert.equal(mode.payload.reason, 'provider:' + provider)
      } finally { dispose() }
    })

    await check(provider + ' 只查 Agent Plan 额度并解析三窗口', async () => {
      const { captured, dispose } = makeHarness({
        provider,
        credentials,
        fetchResponse: { ok: true, status: 200, json: async () => agentResponse },
      })
      try {
        const r = await invoke(captured.route, 'getSubscriptionSnapshot', selection)
        assert.equal(r.status, 200)
        assert.equal(r.payload.mode, 'subscription')
        assert.equal(r.payload.provider, provider)
        assert.equal(r.payload.source, 'volcengine-agent')
        assert.equal(r.payload.error, null)
        assert.equal(r.payload.plan, 'Volcengine Ark Agent Plan medium')
        assert.deepEqual(r.payload.windows.map((w) => [w.key, w.usedPercent]), [['five_hour', 25], ['seven_day', 80], ['monthly', 71]])
        assert.equal(captured.fetchCalls.filter((entry) => entry.url.includes('Action=GetAFPUsage')).length, 1)
        assert.equal(captured.fetchCalls.filter((entry) => entry.url.includes('Action=GetCodingPlanUsage')).length, 0)
        assert.deepEqual(captured.credentialRefs.slice(0, 2).sort(), ['VOLC_ACCESS_KEY', 'VOLC_SECRET_KEY'])
      } finally { dispose() }
    })
  }

  for (const provider of CODING_PROVIDERS) {
    const selection = { selection: { provider, model: 'deepseek-v4.1-flash' } }
    await check(provider + ' 只查 Coding Plan 额度并解析三窗口', async () => {
      const { captured, dispose } = makeHarness({
        provider,
        credentials,
        fetchResponse: { ok: true, status: 200, json: async () => codingResponse },
      })
      try {
        const r = await invoke(captured.route, 'getSubscriptionSnapshot', selection)
        assert.equal(r.status, 200)
        assert.equal(r.payload.mode, 'subscription')
        assert.equal(r.payload.provider, provider)
        assert.equal(r.payload.source, 'volcengine-coding')
        assert.equal(r.payload.error, null)
        assert.equal(r.payload.plan, 'Volcengine Ark Coding Plan')
        assert.deepEqual(r.payload.windows.map((w) => [w.key, w.usedPercent]), [['five_hour', 10], ['seven_day', 20], ['monthly', 30]])
        assert.equal(captured.fetchCalls.filter((entry) => entry.url.includes('Action=GetAFPUsage')).length, 0)
        assert.equal(captured.fetchCalls.filter((entry) => entry.url.includes('Action=GetCodingPlanUsage')).length, 1)
      } finally { dispose() }
    })
  }
} finally {
  globalThis.fetch = realFetch
  rmSync(tmpData, { recursive: true, force: true })
}

console.log('\n结果：' + pass + ' PASS / ' + fail + ' FAIL')
process.exit(fail > 0 ? 1 : 0)
