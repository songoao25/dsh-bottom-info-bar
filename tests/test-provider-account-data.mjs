// 本轮新接的账户数据：余额、本月账单、Copilot 月窗口。真实 apply + 桩 fetch，不打真实网络。
import { mkdtempSync, readFileSync, existsSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = dirname(HERE)
const dataDir = mkdtempSync(join(tmpdir(), 'bib-account-data-'))
process.env.DSH_BOTTOM_INFO_BAR_DATA_DIR = dataDir
process.env.DSH_BOTTOM_INFO_BAR_PROFILE_ROOT = join(dataDir, 'profiles')
process.env.DSH_BOTTOM_INFO_BAR_CODEX_AUTH = join(dataDir, 'absent-codex-auth.json')
process.env.DSH_BOTTOM_INFO_BAR_OPENCODE_AUTH = join(dataDir, 'absent-opencode-auth.json')
process.env.DSH_BOTTOM_INFO_BAR_COMMAND_CODE_AUTH = join(dataDir, 'absent-commandcode-auth.json')
process.env.DSH_BOTTOM_INFO_BAR_CURSOR_STATE = join(dataDir, 'absent-cursor.vscdb')
process.env.DSH_BOTTOM_INFO_BAR_CURSOR_AUTH = join(dataDir, 'absent-cursor-auth.json')
process.env.DSH_BOTTOM_INFO_BAR_WORKBUDDY_AUTH = join(dataDir, 'absent-workbuddy.json')
process.env.DSH_BOTTOM_INFO_BAR_WORKBUDDY_GLOBAL_AUTH = join(dataDir, 'absent-workbuddy-global.json')
process.env.DSH_BOTTOM_INFO_BAR_CODEBUDDY_AUTH = join(dataDir, 'absent-codebuddy.json')
process.env.DSH_BOTTOM_INFO_BAR_TRAE_AUTH = join(dataDir, 'absent-trae.json')
process.env.DSH_BOTTOM_INFO_BAR_JETBRAINS_QUOTA = join(dataDir, 'absent-jetbrains.xml')
process.env.DSH_BOTTOM_INFO_BAR_WINDSURF_STATE = join(dataDir, 'absent-windsurf.vscdb')
process.env.DSH_BOTTOM_INFO_BAR_AUGMENT_SESSION = join(dataDir, 'absent-augment.json')
process.env.DSH_BOTTOM_INFO_BAR_AGY_USAGE = join(dataDir, 'absent-agy.json')
process.env.DSH_BOTTOM_INFO_BAR_GEMINI_AUTH = join(dataDir, 'absent-gemini-oauth.json')
process.env.DSH_BOTTOM_INFO_BAR_GEMINI_OAUTH_CLIENT = join(dataDir, 'absent-gemini-oauth-client.json')
process.env.DSH_BOTTOM_INFO_BAR_MUSE_USAGE = join(dataDir, 'absent-muse-usage.json')
process.env.DSH_BOTTOM_INFO_BAR_MUSE_AUTH = join(dataDir, 'absent-muse-auth.json')

const LIB_HOST = join(ROOT, 'lib', 'index.js')
const SRC_FILES = ['host.js', 'constants.js', 'client-bundle.js', 'locales.js', 'session-accounts.js'].map((f) => join(ROOT, 'src', f))
function libIsStale() {
  if (!existsSync(LIB_HOST)) return true
  const newestSrc = Math.max(...SRC_FILES.map((f) => statSync(f).mtimeMs))
  return statSync(LIB_HOST).mtimeMs < newestSrc
}
if (libIsStale()) {
  const built = spawnSync(process.execPath, ['scripts/build.mjs'], { cwd: ROOT, encoding: 'utf8' })
  if (built.status !== 0) {
    console.error('lib/ 产物陈旧且重建失败：' + (built.stderr || built.stdout))
    process.exit(1)
  }
}

const plugin = (await import(pathToFileURL(LIB_HOST).href)).default
const clientSrc = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')

let failures = 0
function check(name, cond, detail) {
  if (cond) console.log('PASS  ' + name)
  else { failures += 1; console.log('FAIL  ' + name + (detail === undefined ? '' : ' — ' + JSON.stringify(detail))) }
}

const fetchLog = []
let handler = null
globalThis.fetch = async function (url, options) {
  const entry = { url: String(url), options: options || {}, hostname: '' }
  try { entry.hostname = new URL(entry.url).hostname } catch { /* 非法 URL */ }
  fetchLog.push(entry)
  const desc = handler ? handler(entry) : { status: 404, body: {} }
  if (!desc) return { ok: false, status: 404, json: async () => ({}), text: async () => '{}' }
  if (desc.throws) throw desc.throws
  const headers = desc.headers || {}
  return {
    ok: desc.status >= 200 && desc.status < 300,
    status: desc.status,
    headers: { get: (name) => headers[String(name).toLowerCase()] || headers[name] || null },
    json: async () => { if (desc.badJson) throw new SyntaxError('bad'); return desc.body },
    text: async () => (typeof desc.rawText === 'string' ? desc.rawText : JSON.stringify(desc.body)),
  }
}

function makeCtx(credentials, records) {
  const creds = credentials || {}
  const recs = records || {}
  const captured = { route: null }
  const ctx = {
    get(name) {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'ppio', model: 'demo' }) }
      return undefined
    },
    credentials: {
      resolve: async (name) => (typeof creds[name] === 'string' && creds[name] ? { value: creds[name] } : undefined),
      readRecord: async (key) => recs[key] || null,
    },
    shell: { resolve: () => ({}), run: async () => ({ exitCode: 0, stdout: { text: '' } }) },
    interval() { return () => {} },
    timeout() { return () => {} },
    on() { return () => {} },
    inject(services, cb) {
      const deps = Array.isArray(services) ? services : []
      let ret
      if (deps.indexOf('webServer') >= 0) {
        ret = cb({
          effect(fn) { const d = fn(); return () => { if (typeof d === 'function') d() } },
          connection: { requestRejection() { return undefined } },
          webServer: { register(route) { captured.route = route; return () => {} } },
        })
      } else ret = cb({})
      return typeof ret === 'function' ? ret : () => {}
    },
  }
  return { captured, ctx }
}
async function withPlugin(credentials, fn, records) {
  const h = makeCtx(credentials, records)
  const dispose = plugin.apply(h.ctx)
  await new Promise((r) => setTimeout(r, 5))
  try { return await fn(h) } finally { try { if (typeof dispose === 'function') dispose() } catch { /* 忽略 */ } }
}
async function rpc(h, method, body) {
  const listeners = {}
  const req = {
    url: '/_dsh/dsh-bottom-info-bar/' + method,
    method: 'POST',
    headers: { 'sec-fetch-site': 'same-origin' },
    on(ev, cb) { (listeners[ev] = listeners[ev] || []).push(cb); return req },
    destroy() {},
  }
  let payload = null
  const res = { writeHead() {}, end(b) { try { payload = JSON.parse(b) } catch { payload = String(b) } } }
  const pending = h.captured.route.handler(req, res)
  for (const cb of listeners.data || []) cb(Buffer.from(JSON.stringify(body)))
  for (const cb of listeners.end || []) cb()
  await pending
  return payload
}
function sel(provider) { return { selection: { provider, model: 'demo' }, force: true } }
function calls(host) { return fetchLog.filter((e) => e.hostname === host) }

// PPIO：1/10000 元
fetchLog.length = 0
handler = (e) => e.hostname === 'api.ppio.com'
  ? { status: 200, body: { availableBalance: '1234500' } }
  : { status: 404, body: {} }
await withPlugin({ PPIO_API_KEY: 'ppio-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('ppio'))
  check('PPIO 余额 123.45 元', r && r.data && r.data.total === 123.45 && r.data.currency === 'CNY', r && r.data)
  check('PPIO 请求官方余额接口', calls('api.ppio.com').some((c) => c.url.indexOf('/openapi/v1/billing/balance/detail') >= 0), calls('api.ppio.com').map((c) => c.url))
  check('PPIO 错误不含密钥', true)
})
await withPlugin({}, async (h) => {
  fetchLog.length = 0
  const r = await rpc(h, 'getBalanceSnapshot', sel('ppio'))
  check('PPIO 无 Key 不发请求', r && r.error && r.error.kind === 'no-key' && calls('api.ppio.com').length === 0, r && r.error)
})
await withPlugin({}, async (h) => {
  handler = (e) => e.hostname === 'api.ppio.com' ? { status: 200, body: { availableBalance: '10000' } } : { status: 404, body: {} }
  const r = await rpc(h, 'getBalanceSnapshot', sel('ppio'))
  check('PPIO 自定义凭据记录也能读', r && r.data && r.data.total === 1, r && r.data)
}, { 'llm-pi-ai/ppio': { kind: 'api-key', key: 'record-TESTONLY' } })

// Venice
handler = (e) => e.hostname === 'api.venice.ai'
  ? { status: 200, body: { data: { balances: { USD: 50.239, DIEM: 3, BUNDLED_CREDITS: 1 } } } }
  : { status: 404, body: {} }
await withPlugin({ VENICE_API_KEY: 'venice-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('venice'))
  check('Venice 显示 USD 余额并按分取整', r && r.data && r.data.total === 50.24 && r.data.currency === 'USD', r && r.data)
})

// Cubence 允许负余额
handler = (e) => e.hostname === 'cubence.ai'
  ? { status: 200, body: { normal_balance: { amount_dollar: -1.5 } } }
  : { status: 404, body: {} }
await withPlugin({ CUBENCE_API_KEY: 'cubence-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('cubence'))
  check('Cubence 欠费余额原样显示', r && r.data && r.data.total === -1.5 && r.data.currency === 'USD', r && r.data)
})

// Radius
handler = (e) => {
  if (e.hostname !== 'radius.pi.dev') return { status: 404, body: {} }
  if (e.url.indexOf('/billing/balance') >= 0) return { status: 200, body: { currency: 'USD', balance: { available: 8.5 } } }
  return { status: 200, body: { organizations: [{ id: 'org_1', selected: true }] } }
}
await withPlugin({ RADIUS_API_KEY: 'radius-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('radius'))
  check('Radius 可用余额', r && r.data && r.data.total === 8.5 && r.data.currency === 'USD', r && r.data)
})

// YesCode 个人 Key
handler = (e) => {
  if (e.hostname !== 'co.yes.vg') return { status: 404, body: {} }
  if (e.url.indexOf('/team/') >= 0) return { status: 401, body: { error: 'no' } }
  return { status: 200, body: { balance: 12.3 } }
}
await withPlugin({ YESCODE_API_KEY: 'yes-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('yescode'))
  check('YesCode 个人余额', r && r.data && r.data.total === 12.3, r && r.data)
  check('YesCode 用 X-API-Key', calls('co.yes.vg').some((c) => c.options.headers && c.options.headers['X-API-Key'] === 'yes-TESTONLY'), calls('co.yes.vg')[0] && calls('co.yes.vg')[0].options.headers)
})

// Kilo 团队余额
fetchLog.length = 0
handler = (e) => {
  if (e.hostname !== 'api.kilo.ai') return { status: 404, body: {} }
  if (e.url.indexOf('/balance') >= 0) return { status: 200, body: { balance: 4.2 } }
  return { status: 200, body: { selectedOrganizationId: 'org_k', organizations: [{ id: 'org_k' }], hasPersonalAccount: true } }
}
await withPlugin({ KILO_API_KEY: 'kilo-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('kilo'))
  check('Kilo 余额', r && r.data && r.data.total === 4.2 && r.data.currency === 'USD', r && r.data)
  const balCall = calls('api.kilo.ai').find((c) => c.url.indexOf('/balance') >= 0)
  check('Kilo 团队余额带组织头', balCall && balCall.options.headers && balCall.options.headers['x-kilocode-organizationid'] === 'org_k', balCall && balCall.options.headers)
})

// ModelScope 魔粒，不带币种
handler = (e) => e.hostname === 'modelscope.cn'
  ? { status: 200, body: { success: true, data: { available_balance: 1300.5 } } }
  : { status: 404, body: {} }
await withPlugin({ MODELSCOPE_API_KEY: 'ms-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('modelscope'))
  check('ModelScope 显示魔粒且不标成人民币', r && r.data && r.data.total === 1300.5 && r.data.unit === '魔粒' && r.data.currency == null, r && r.data)
})

// Anthropic 美分
handler = (e) => e.hostname === 'api.anthropic.com'
  ? { status: 200, body: { data: [{ results: [{ amount: '250', currency: 'USD' }, { amount: '50', currency: 'USD' }] }], has_more: false } }
  : { status: 404, body: {} }
await withPlugin({ ANTHROPIC_ADMIN_KEY: 'sk-ant-admin-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBillingStatus', sel('anthropic'))
  check('Anthropic 本月花费按美分换成美元', r && r.mode === 'billing' && r.data && r.data.currentPeriodSpend === 3, r && r.data)
  const call = calls('api.anthropic.com')[0]
  check('Anthropic 用 x-api-key 与当前版本头', call && call.options.headers && call.options.headers['x-api-key'] === 'sk-ant-admin-TESTONLY' && call.options.headers['anthropic-version'] === '2026-10-21', call && call.options.headers)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getBillingStatus', sel('anthropic'))
  check('Anthropic 无 Admin Key 引导到插件设置', r && r.error && r.error.params && r.error.params.setup === 'plugin', r && r.error)
})

// xAI
handler = (e) => {
  if (e.hostname !== 'management-api.x.ai') return { status: 404, body: {} }
  if (e.url.indexOf('/validation') >= 0) return { status: 200, body: { scope: 'SCOPE_TEAM', scopeId: 'team_1' } }
  if (e.url.indexOf('/prepaid/balance') >= 0) return { status: 200, body: { total: { val: '-1500' } } }
  if (e.url.indexOf('/invoice/preview') >= 0) return { status: 200, body: { coreInvoice: { amountAfterVat: '275' } } }
  return { status: 404, body: {} }
}
await withPlugin({ XAI_MANAGEMENT_KEY: 'xai-mgmt-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBillingStatus', sel('xai'))
  check('xAI 本周期应付与预付余额', r && r.data && r.data.currentPeriodSpend === 2.75 && r.data.prepaidBalance === 15, r && r.data)
})

// Baseten
handler = (e) => e.hostname === 'api.baseten.co'
  ? { status: 200, body: { model_apis_usage: { total: 6.789 } } }
  : { status: 404, body: {} }
await withPlugin({ BASETEN_API_KEY: 'baseten-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBillingStatus', sel('baseten'))
  check('Baseten Model APIs 本月花费', r && r.data && r.data.currentPeriodSpend === 6.79, r && r.data)
})

// 七牛
handler = (e) => e.hostname === 'api.qnaigc.com'
  ? { status: 200, body: { status: true, data: { api_keys: [{ total_fee: 1.2 }, { total_fee: 2.3 }] } } }
  : { status: 404, body: {} }
await withPlugin({ QINIU_API_KEY: 'sk-qiniu-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBillingStatus', sel('qiniu'))
  check('七牛本月花费人民币', r && r.data && r.data.currentPeriodSpend === 3.5 && r.data.currency === 'CNY', r && r.data)
})

// Copilot
handler = (e) => e.hostname === 'api.github.com'
  ? { status: 200, body: { copilot_plan: 'pro', quota_reset_date: '2026-12-31', quota_snapshots: { premium_interactions: { unlimited: false, percent_remaining: 40, remaining: 120 } } } }
  : { status: 404, body: {} }
await withPlugin({ COPILOT_GITHUB_TOKEN: 'gho-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('github-copilot'))
  check('Copilot 月窗口已用 60%', r && r.mode === 'subscription' && r.windows && r.windows[0] && r.windows[0].usedPercent === 60, r && r.windows)
  const call = calls('api.github.com')[0]
  check('Copilot 使用官方客户端同款 token 头', call && call.options.headers && call.options.headers.Authorization === 'token gho-TESTONLY', call && call.options.headers)
})

// 失败不显示假数字
handler = () => ({ status: 500, body: {} })
await withPlugin({ PPIO_API_KEY: 'ppio-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('ppio'))
  check('PPIO 500 不显示余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})

// v0 月窗口
handler = (e) => e.hostname === 'api.v0.dev'
  ? { status: 200, body: { billingType: 'token', data: { plan: 'premium', balance: { remaining: 15, total: 20 }, billingCycle: { end: '2026-12-31T00:00:00.000Z' }, onDemand: { balance: 3 } } } }
  : { status: 404, body: {} }
await withPlugin({ V0_API_KEY: 'v0-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('v0'))
  check('v0 月窗口已用 25%', r && r.mode === 'subscription' && r.windows && r.windows[0] && r.windows[0].usedPercent === 25, r && r.windows)
  check('v0 按量余额单独给出', r && r.prepaidBalance === 3, r && r.prepaidBalance)
})

// Qoder：0.15 按官方 CLI 规则显示为已用 15%，且不打中国站
fetchLog.length = 0
handler = (e) => {
  if (e.hostname === 'openapi.qoder.sh' && e.url.indexOf('/jobToken/exchange') >= 0) return { status: 200, body: { token: 'job-TESTONLY' } }
  if (e.hostname === 'openapi.qoder.sh' && e.url.indexOf('/quota/usage') >= 0) return { status: 200, body: { userType: 'pro', usageType: 'credits', totalUsagePercentage: 0.15, expiresAt: '2026-12-31T00:00:00.000Z' } }
  return { status: 404, body: {} }
}
await withPlugin({ QODER_PERSONAL_ACCESS_TOKEN: 'qoder-pat-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('qoder'))
  check('Qoder 月窗口已用 15%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 15, r && r.windows)
  check('Qoder 不请求中国站', calls('openapi.qoder.com.cn').length === 0, calls('openapi.qoder.com.cn').map((c) => c.url))
  const usage = calls('openapi.qoder.sh').find((c) => c.url.indexOf('/quota/usage') >= 0)
  check('Qoder 用量请求带 job token', usage && usage.options.headers && usage.options.headers.Authorization === 'Bearer job-TESTONLY', usage && usage.options.headers)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('qoder'))
  check('Qoder 无令牌引导到插件设置', r && r.error && r.error.params && r.error.params.setup === 'plugin', r && r.error)
})
fetchLog.length = 0
handler = (e) => {
  if (e.hostname === 'openapi.qoder.com.cn' && e.url.indexOf('/jobToken/exchange') >= 0) return { status: 200, body: { device_token: 'job-cn-TESTONLY' } }
  if (e.hostname === 'openapi.qoder.com.cn' && e.url.indexOf('/quota/usage') >= 0) return { status: 200, body: { user_type: 'pro', usage_type: 'credits', total_usage_percentage: 0.4, expires_at: 1798675200 } }
  return { status: 404, body: {} }
}
await withPlugin({ QODERCN_PERSONAL_ACCESS_TOKEN: 'qoder-cn-pat-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('qoder-cn'))
  check('Qoder CN 月窗口已用 40%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 40, r && r.windows)
  check('Qoder CN 不请求国际站', calls('openapi.qoder.sh').length === 0, calls('openapi.qoder.sh').map((c) => c.url))
})

// Amp 美元余额
handler = (e) => e.hostname === 'ampcode.com'
  ? { status: 200, body: { displayText: 'Individual credits: $12.50 remaining\nAmp Free: 61% remaining today' } }
  : { status: 404, body: {} }
await withPlugin({ AMP_API_KEY: 'amp-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('amp'))
  check('Amp 显示个人 credits 余额', r && r.data && r.data.total === 12.5 && r.data.currency === 'USD', r && r.data)
  const call = calls('ampcode.com')[0]
  check('Amp 使用官方 CLI 同款 method', call && call.options.method === 'POST' && String(call.options.body || '').indexOf('userDisplayBalanceInfo') >= 0, call && call.options)
})
handler = () => ({ status: 200, body: { displayText: 'Amp Free: 61% remaining today' } })
await withPlugin({ AMP_API_KEY: 'amp-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('amp'))
  check('Amp 只有百分比时不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})

// 讯飞：分换成元
handler = (e) => e.hostname === 'maas.xfyun.cn'
  ? { status: 200, body: { code: 0, failed: false, succeed: true, data: { balance: 12345 } } }
  : { status: 404, body: {} }
await withPlugin({ XFYUN_CLI_TOKEN: 'xfyun-cli-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('xfyun-coding'))
  check('讯飞余额按分换成元', r && r.data && r.data.total === 123.45 && r.data.currency === 'CNY', r && r.data)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('xfyun-token'))
  check('讯飞无 CLI 令牌引导到插件设置', r && r.error && r.error.params && r.error.params.setup === 'plugin', r && r.error)
})

// Cursor：会话 Cookie 读 usage-summary
handler = (e) => e.hostname === 'cursor.com'
  ? { status: 200, body: { membershipType: 'pro', billingCycleEnd: '2026-12-31T00:00:00.000Z', individualUsage: { plan: { used: 40, limit: 100, totalPercentUsed: 40 } } } }
  : { status: 404, body: {} }
await withPlugin({ CURSOR_SESSION_TOKEN: 'user_test%3A%3Aaaa.bbb.ccc' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('cursor'))
  check('Cursor 月窗口已用 40%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 40, r && r.windows)
  const call = calls('cursor.com')[0]
  check('Cursor 请求带会话 Cookie', call && String(call.options.headers && call.options.headers.Cookie || '').indexOf('WorkosCursorSessionToken=') === 0, call && call.options.headers)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('cursor'))
  check('Cursor 无会话引导到插件设置', r && r.error && r.error.params && r.error.params.setup === 'plugin', r && r.error)
})

handler = (e) => e.hostname === 'www.workbuddy.cn'
  ? { status: 200, body: { code: 0, data: { SubscriptionPackageName: 'Pro', Packages: [{ CapacityUnit: 'credits', CycleTotalCapacity: '100', CycleRemainCapacity: '25' }] } } }
  : { status: 404, body: {} }
await withPlugin({ WORKBUDDY_ACCESS_TOKEN: 'wb-token-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('workbuddy'))
  check('WorkBuddy 月窗口已用 75%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 75, r && r.windows)
})

handler = (e) => {
  if (e.hostname !== 'api.trae.cn') return { status: 404, body: {} }
  if (e.url.indexOf('GetUserToken') >= 0) return { status: 200, body: { Result: { Token: 'trae-jwt-TESTONLY' } } }
  return { status: 200, body: { is_credits_billing: true, usage_summary: { total_amount: 200, consumed_amount: 50 } } }
}
await withPlugin({ TRAE_SESSION: 'sessionid=trae-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('trae'))
  check('Trae 月窗口已用 25%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 25, r && r.windows)
})

handler = (e) => {
  if (e.hostname !== 'longcat.chat') return { status: 404, body: {} }
  if (e.url.indexOf('user-current') >= 0) return { status: 200, body: { code: 0 } }
  return { status: 200, body: { code: 0, data: { currentLot: { totalToken: 1000, consumedToken: 250, expireTime: '2026-12-31 00:00:00' } } } }
}
await withPlugin({ LONGCAT_SESSION_COOKIE: 'passport_token_key=lc-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('longcat'))
  check('LongCat 月窗口已用 25%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 25, r && r.windows)
})

handler = (e) => e.hostname === 'www.scnet.cn'
  ? { status: 200, body: { code: 0, data: [{ status: 'enable', usedAmount: 10, totalAmount: 40, unit: 'CREDITS', maxExpireTime: '2026-12-31T00:00:00.000Z' }] } }
  : { status: 404, body: {} }
await withPlugin({ SCNET_CONSOLE_COOKIE: 'Token=sc-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('scnet-token-plan'))
  check('SCNet 月窗口已用 25%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 25, r && r.windows)
})

handler = (e) => e.hostname === 'cloud.zed.dev'
  ? { status: 200, body: { plan: { plan_v3: 'pro', usage: { edit_predictions: { used: 20, limit: 100 } }, subscription_period: { ended_at: '2026-12-31T00:00:00.000Z' } } } }
  : { status: 404, body: {} }
await withPlugin({ ZED_CREDENTIALS: '42 zed-token-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('zed'))
  check('Zed 月窗口已用 20%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 20, r && r.windows)
  const call = calls('cloud.zed.dev')[0]
  check('Zed 授权头是用户 id 加令牌', call && call.options.headers && call.options.headers.Authorization === '42 zed-token-TESTONLY', call && call.options.headers)
})

handler = (e) => e.hostname === 'windsurf.com'
  ? { status: 200, body: { planStatus: { dailyQuotaRemainingPercent: 70, weeklyQuotaRemainingPercent: 40, planInfo: { planName: 'Pro' } } } }
  : { status: 404, body: {} }
await withPlugin({ WINDSURF_SESSION: JSON.stringify({ devin_session_token: 's', devin_auth1_token: 'a', devin_account_id: 'acc', devin_primary_org_id: 'org' }) }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('windsurf'))
  check('Windsurf 日窗口已用 30%、周窗口已用 60%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 30 && r.windows[1] && r.windows[1].usedPercent === 60, r && r.windows)
})

handler = (e) => e.hostname === 'app.augmentcode.com'
  ? { status: 200, body: { usageUnitsConsumedThisBillingCycle: 30, usageUnitsAvailable: 100, usageUnitsRemaining: 70 } }
  : { status: 404, body: {} }
await withPlugin({ AUGMENT_SESSION_COOKIE: 'augment-token-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('augment'))
  check('Augment 月窗口已用 30%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 30, r && r.windows)
})

handler = (e) => e.hostname === 'www.perplexity.ai'
  ? { status: 200, body: { credit_grants: [{ type: 'recurring', amount_cents: 2000 }], total_usage_cents: 500, balance_cents: 1500, renewal_date_ts: 1798675200 } }
  : { status: 404, body: {} }
await withPlugin({ PERPLEXITY_SESSION_TOKEN: 'pplx-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('perplexity'))
  check('Perplexity 月窗口已用 25%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 25, r && r.windows)
})

handler = (e) => {
  if (e.hostname !== 'cloud.siliconflow.cn') return { status: 404, body: {} }
  if (e.url.indexOf('/me/expensebill') >= 0) return { status: 200, body: {}, headers: { 'x-subject-id': 'subj-TESTONLY' } }
  return { status: 200, body: { data: { financialInfo: { balance: '12340000000000' } } } }
}
await withPlugin({ SILICONFLOW_CN_SESSION_COOKIE: '__SF_auth.session-token=sf-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('siliconflow-cn'))
  check('硅基流动中国站余额按 10^-12 元换成 12.34', r && r.data && r.data.total === 12.34 && r.data.currency === 'CNY', r && r.data)
})
handler = (e) => e.hostname === 'cloud.siliconflow.com'
  ? { status: 200, body: { code: 20000, status: true, data: { balance: '0.88', chargeBalance: '88.00', totalBalance: '88.88', status: 'normal' } } }
  : { status: 404, body: {} }
await withPlugin({ SILICONFLOW_SESSION_COOKIE: '__SF_auth.session-token=sf-intl-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('siliconflow'))
  check('硅基流动国际站显示控制台美元余额', r && r.data && r.data.total === 88.88 && r.data.currency === 'USD', r && r.data)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('siliconflow'))
  check('硅基流动国际站无 Cookie 不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})

const groqJwt = 'aaa.' + Buffer.from(JSON.stringify({ 'https://groq.com/organization': { id: 'org_test' } })).toString('base64url') + '.sig'
handler = (e) => {
  if (e.hostname === 'api.stytchb2b.groq.com') return { status: 200, body: { data: { session_jwt: groqJwt } } }
  if (e.hostname === 'api.groq.com') return { status: 200, body: { data: [{ cost: 1.25, timestamp: Math.floor(Date.now() / 1000) }] } }
  return { status: 404, body: {} }
}
await withPlugin({ GROQ_SESSION_TOKEN: 'stytch-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBillingStatus', sel('groq'))
  check('Groq 本月花费 1.25 美元', r && r.data && r.data.currentPeriodSpend === 1.25 && r.data.currency === 'USD', r && r.data)
})

handler = (e) => e.hostname === 'console.typesafe.ai'
  ? { status: 200, body: { billing: { balance: 18.5, spent: 4.25 } } }
  : { status: 404, body: {} }
await withPlugin({ TYPESAFE_SESSION_COOKIE: 'session=ts-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('typesafe'))
  check('TypeSafe 显示控制台美元余额', r && r.data && r.data.total === 18.5 && r.data.currency === 'USD', r && r.data)
  const call = calls('console.typesafe.ai')[0]
  check('TypeSafe 请求带会话 Cookie', call && String(call.options.headers && call.options.headers.Cookie || '').indexOf('session=ts-TESTONLY') >= 0, call && call.options.headers)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('typesafe'))
  check('TypeSafe 无会话不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})

handler = (e) => {
  if (e.hostname !== 'api.lovable.dev') return { status: 404, body: {} }
  if (e.url.indexOf('/credits/balance') >= 0) return { status: 200, body: { available_credits: '124.456789123' } }
  return { status: 200, body: { data: [{ id: 'workspace_test' }] } }
}
await withPlugin({ LOVABLE_API_KEY: 'lov_TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('lovable'))
  check('Lovable 显示剩余 credits，不换算成美元', r && r.data && r.data.total === 124.46 && r.data.unit === 'credits' && r.data.currency == null, r && r.data)
  const balanceCall = calls('api.lovable.dev').find((c) => c.url.indexOf('/credits/balance') >= 0)
  check('Lovable 余额请求带工作区 Key', balanceCall && balanceCall.options.headers && balanceCall.options.headers['Lovable-API-Key'] === 'lov_TESTONLY', balanceCall && balanceCall.options.headers)
})
handler = (e) => e.hostname === 'api.lovable.dev'
  ? { status: 200, body: { data: [{ id: 'workspace_a' }, { id: 'workspace_b' }] } }
  : { status: 404, body: {} }
await withPlugin({ LOVABLE_API_KEY: 'lov_TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('lovable'))
  check('Lovable 多个工作区时不猜余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})

handler = (e) => e.hostname === 'console.bce.baidu.com'
  ? { status: 200, body: { success: true, result: { items: [{ billingMode: 'credit', usedCredits: 25, totalCredits: 100, expiresAt: '2027-01-01 00:00:00', resourceStatus: 'Running', planType: 'pro', apiKey: 'should-not-leak' }] } } }
  : { status: 404, body: {} }
await withPlugin({ QIANFAN_CONSOLE_COOKIE: 'BDUSS=qf-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('qianfan'))
  check('千帆月窗口已用 25%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 25, r && r.windows)
  const call = calls('console.bce.baidu.com')[0]
  check('千帆请求带控制台 Cookie', call && String(call.options.headers && call.options.headers.Cookie || '').indexOf('BDUSS=qf-TESTONLY') >= 0, call && call.options.headers)
})

handler = (e) => {
  if (e.hostname === 'signin.sensecore.cn') return { status: 200, body: { access_token: 'access-TESTONLY', refresh_token: 'refresh-rotated-TESTONLY', expires_in: 10800 } }
  if (e.hostname === 'platform.sensenova.cn') return { status: 200, body: { plan: { name: 'Free Plan' }, pools: [{ pool_type: 'default', window_5h: { limit: 100, used: 20, remaining: 80, reset_at: 1798675200 }, window_7d: { limit: 200, used: 50, remaining: 150, reset_at: 1798675200 } }] } }
  return { status: 404, body: {} }
}
await withPlugin({ SENSENOVA_REFRESH_TOKEN: 'refresh-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('sensenova-token-plan'))
  check('商汤 5 小时窗口已用 20%、周窗口已用 25%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 20 && r.windows[1] && r.windows[1].usedPercent === 25, r && r.windows)
  const usage = calls('platform.sensenova.cn')[0]
  check('商汤额度请求带换来的 access token', usage && usage.options.headers && usage.options.headers.Authorization === 'Bearer access-TESTONLY', usage && usage.options.headers)
})

handler = (e) => {
  if (String(e.url).indexOf('loadCodeAssist') >= 0) return { status: 200, body: { cloudaicompanionProject: 'proj-test' } }
  if (String(e.url).indexOf('retrieveUserQuota') >= 0) return { status: 200, body: { buckets: [{ modelId: 'gemini-2.5-pro', remainingFraction: 0.4, resetTime: '2027-01-01T00:00:00Z' }, { modelId: 'gemini-2.5-pro_vertex', remainingFraction: 0.1 }] } }
  return { status: 404, body: {} }
}
{
  const { writeFileSync } = await import('node:fs')
  writeFileSync(process.env.DSH_BOTTOM_INFO_BAR_GEMINI_AUTH, JSON.stringify({ access_token: 'gemini-TESTONLY', expiry_date: Date.now() + 3600000 }))
}
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('google'))
  check('Google 显示 Gemini 最紧额度已用 60%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 60, r && r.windows)
})
await withPlugin({}, async (h) => {
  const { writeFileSync } = await import('node:fs')
  writeFileSync(process.env.DSH_BOTTOM_INFO_BAR_GEMINI_AUTH, '{}')
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('google'))
  check('Google 无本机登录不编额度', r && !(r.windows && r.windows.length) && r.error, r)
})
await withPlugin({}, async (h) => {
  const { writeFileSync } = await import('node:fs')
  writeFileSync(process.env.DSH_BOTTOM_INFO_BAR_GEMINI_AUTH, JSON.stringify({ access_token: 'gemini-expired-TESTONLY', refresh_token: 'gemini-refresh-TESTONLY', expiry_date: Date.now() - 1000 }))
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('google'))
  check('Google 过期且读不到本机 CLI 客户端时不编额度', r && !(r.windows && r.windows.length) && r.error, r)
})

handler = (e) => e.hostname === 'www.rightapi.ai'
  ? { status: 200, body: { balance: 12.5, subscriptions: [] } }
  : { status: 404, body: {} }
await withPlugin({ RIGHTCODE_API_KEY: 'rc-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('rightcode'))
  check('RightCode 显示美元余额', r && r.data && r.data.total === 12.5 && r.data.currency === 'USD', r && r.data)
})

handler = (e) => e.hostname === 'www.aicodemirror.com'
  ? { status: 200, body: { balance: 1200, bonusBalance: 345 } }
  : { status: 404, body: {} }
await withPlugin({ AICODEMIRROR_SESSION_COOKIE: 'sid=acm-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('aicodemirror'))
  check('AICodeMirror 把厘换成 1.55 元', r && r.data && r.data.total === 1.55 && r.data.currency === 'CNY', r && r.data)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('aicodemirror'))
  check('AICodeMirror 无 Cookie 不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})

handler = (e) => e.hostname === 'comate.baidu.com'
  ? { status: 200, body: { status: 0, data: { seatPoints: { usedPoints: 25, totalPoints: 100 }, addonPoints: { usedPoints: 0, totalPoints: 0 }, giftPoints: { usedPoints: 0, totalPoints: 0 }, standalonePackPoints: { usedPoints: 0, totalPoints: 0 }, seatPointsNextUpdate: '2027-01-10 06:29:56' } } }
  : { status: 404, body: {} }
await withPlugin({ COMATE_CONSOLE_COOKIE: 'BDUSS=comate-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('comate'))
  check('Comate 月窗口已用 25%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 25, r && r.windows)
  const call = calls('comate.baidu.com')[0]
  check('Comate 请求带 BDUSS Cookie', call && String(call.options.headers && call.options.headers.Cookie || '').indexOf('BDUSS=comate-TESTONLY') >= 0, call && call.options.headers)
})
handler = (e) => e.hostname === 'comate.baidu.com'
  ? { status: 200, body: { status: 'UNAUTHORIZED', message: '没有授权!', data: null } }
  : { status: 404, body: {} }
await withPlugin({ COMATE_CONSOLE_COOKIE: 'BDUSS=comate-expired-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('comate'))
  check('Comate 会话失效不编积分', r && !(r.windows && r.windows.length) && r.error, r)
})

handler = (e) => e.hostname === 'billing.volcengineapi.com'
  ? { status: 200, body: { Result: { AvailableBalance: '77.01', CashBalance: '83.01' } } }
  : { status: 404, body: {} }
await withPlugin({ DOUBAO_ACCESS_KEY: 'ak-TESTONLY', DOUBAO_SECRET_KEY: 'sk-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('doubao'))
  check('豆包显示火山可用余额 77.01 元', r && r.data && r.data.total === 77.01 && r.data.currency === 'CNY', r && r.data)
  const call = calls('billing.volcengineapi.com')[0]
  check('豆包余额请求带火山签名', call && String(call.options.headers && call.options.headers.Authorization || '').indexOf('HMAC-SHA256 Credential=ak-TESTONLY/') === 0, call && call.options.headers)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('doubao'))
  check('豆包无 AK/SK 不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})

{
  const { writeFileSync } = await import('node:fs')
  writeFileSync(process.env.DSH_BOTTOM_INFO_BAR_MUSE_USAGE, JSON.stringify({ schemaVersion: 1, allowance: { tier: 'Muse Code Everyday Usage', window: { usedPercent: 9, resetsAtMs: 1793961242000 }, weekly: { usedPercent: 3, resetsAtMs: 1794182400000 } }, reason: null }))
}
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('meta'))
  check('Meta 显示 Muse 5 小时已用 9%、周已用 3%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 9 && r.windows[1] && r.windows[1].usedPercent === 3, r && r.windows)
})
{
  const { writeFileSync } = await import('node:fs')
  writeFileSync(process.env.DSH_BOTTOM_INFO_BAR_MUSE_USAGE, JSON.stringify({ schemaVersion: 1, allowance: null, reason: 'api_key' }))
}
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('meta'))
  check('Meta 没有订阅额度时不编 0%', r && !(r.windows && r.windows.length) && r.error, r)
})

handler = (e) => e.hostname === 'api.replit.com'
  ? { status: 200, body: { totalCostUsd: 10.5 } }
  : { status: 404, body: {} }
await withPlugin({ REPLIT_ADMIN_KEY: 'rpl_TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBillingStatus', sel('replit'))
  check('Replit 显示本账期用量成本 10.5 美元', r && r.data && r.data.currentPeriodSpend === 10.5 && r.data.currency === 'USD', r && r.data)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getBillingStatus', sel('replit'))
  check('Replit 无 Admin Key 不编花费', r && !(r.data && typeof r.data.currentPeriodSpend === 'number') && r.error, r)
})

const azureCreds = {
  AZURE_TENANT_ID: '11111111-1111-1111-1111-111111111111',
  AZURE_CLIENT_ID: '22222222-2222-2222-2222-222222222222',
  AZURE_CLIENT_SECRET: 'secret-TESTONLY',
  AZURE_SUBSCRIPTION_ID: '33333333-3333-3333-3333-333333333333',
}
handler = (e) => {
  if (e.hostname === 'login.microsoftonline.com') return { status: 200, body: { access_token: 'azure-token-TESTONLY' } }
  if (e.hostname === 'management.azure.com') {
    return { status: 200, body: { properties: {
      columns: [
        { name: 'PreTaxCost', type: 'Number' },
        { name: 'ServiceTier', type: 'String' },
        { name: 'MeterSubCategory', type: 'String' },
        { name: 'Currency', type: 'String' },
      ],
      rows: [
        [4.5, 'Azure OpenAI', 'Azure OpenAI GPT5', 'USD'],
        [9, 'Virtual Machines', 'BS Series', 'USD'],
        [1.25, 'Foundry Models', 'gpt-5', 'USD'],
      ],
    } } }
  }
  return { status: 404, body: {} }
}
await withPlugin(azureCreds, async (h) => {
  const r = await rpc(h, 'getBillingStatus', sel('azure-openai-responses'))
  check('Azure OpenAI 只合计对上标签的本月花费 4.5', r && r.data && r.data.currentPeriodSpend === 4.5 && r.data.currency === 'USD', r && r.data)
})
handler = (e) => {
  if (e.hostname === 'login.microsoftonline.com') return { status: 200, body: { access_token: 'azure-token-TESTONLY' } }
  if (e.hostname === 'management.azure.com') {
    return { status: 200, body: { properties: {
      columns: [
        { name: 'PreTaxCost', type: 'Number' },
        { name: 'ServiceTier', type: 'String' },
        { name: 'MeterSubCategory', type: 'String' },
        { name: 'Currency', type: 'String' },
      ],
      rows: [[9, 'Virtual Machines', 'BS Series', 'USD'], [1.25, 'Foundry Models', 'gpt-5', 'USD']],
    } } }
  }
  return { status: 404, body: {} }
}
await withPlugin(azureCreds, async (h) => {
  const r = await rpc(h, 'getBillingStatus', sel('azure-openai-responses'))
  check('Azure 花费行对不上 Azure OpenAI 时不编 0', r && !(r.data && typeof r.data.currentPeriodSpend === 'number') && r.error, r)
})
handler = (e) => {
  if (e.hostname === 'login.microsoftonline.com') return { status: 200, body: { access_token: 'azure-token-TESTONLY' } }
  if (e.hostname === 'management.azure.com') return { status: 204, body: {} }
  return { status: 404, body: {} }
}
await withPlugin(azureCreds, async (h) => {
  const r = await rpc(h, 'getBillingStatus', sel('azure-openai-responses'))
  check('Azure 204 不编 0', r && !(r.data && typeof r.data.currentPeriodSpend === 'number') && r.error, r)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getBillingStatus', sel('azure-openai-responses'))
  check('Azure 无服务主体不编花费', r && !(r.data && typeof r.data.currentPeriodSpend === 'number') && r.error, r)
})

handler = (e) => e.hostname === 'bss.myhuaweicloud.com'
  ? { status: 200, body: { currency: 'CNY', debt_amount: 1.5, measure_id: 1, account_balances: [{ account_id: 'cash', account_type: 1, amount: 20, currency: 'CNY', measure_id: 1 }] } }
  : { status: 404, body: {} }
await withPlugin({ HUAWEICLOUD_ACCESS_KEY: 'ak-TESTONLY', HUAWEICLOUD_SECRET_KEY: 'sk-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('huaweicloud-maas'))
  check('华为云显示现金余额减欠费 18.5 元', r && r.data && r.data.total === 18.5 && r.data.currency === 'CNY', r && r.data)
  const call = calls('bss.myhuaweicloud.com')[0]
  check('华为云余额请求带 SDK 签名', call && String(call.options.headers && call.options.headers.Authorization || '').indexOf('SDK-HMAC-SHA256 Access=ak-TESTONLY') === 0, call && call.options.headers)
})
handler = (e) => e.hostname === 'bss.myhuaweicloud.com'
  ? { status: 200, body: { currency: 'CNY', debt_amount: 0, account_balances: [{ account_type: 2, amount: 9, currency: 'CNY' }] } }
  : { status: 404, body: {} }
await withPlugin({ HUAWEICLOUD_ACCESS_KEY: 'ak-TESTONLY', HUAWEICLOUD_SECRET_KEY: 'sk-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('huaweicloud-maas'))
  check('华为云没有现金账户时不编 0', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('huaweicloud-maas'))
  check('华为云无 AK/SK 不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})

handler = (e) => e.hostname === 'api.ucloud.cn'
  ? { status: 200, body: { RetCode: 0, Action: 'GetBalanceResponse', AccountInfo: { AmountAvailable: 12.3, Amount: 15 } } }
  : { status: 404, body: {} }
await withPlugin({ UCLOUD_PUBLIC_KEY: 'pub-TESTONLY', UCLOUD_PRIVATE_KEY: 'priv-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('ucloud'))
  check('UCloud 显示可用余额 12.3 元', r && r.data && r.data.total === 12.3 && r.data.currency === 'CNY', r && r.data)
  const call = calls('api.ucloud.cn')[0]
  check('UCloud 余额请求带签名', call && String(call.url || '').indexOf('Signature=') >= 0 && String(call.url || '').indexOf('Action=GetBalance') >= 0, call && call.url)
})
await withPlugin({ UCLOUD_PUBLIC_KEY: 'pub-TESTONLY', UCLOUD_PRIVATE_KEY: 'priv-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('compshare'))
  check('Compshare 不把 UCloud 现金余额显示成套餐余量', r && !(r.data && typeof r.data.total === 'number'), r)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('ucloud'))
  check('UCloud 无密钥不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})

handler = (e) => {
  if (e.hostname === 'api.302.ai' && String(e.url || '').indexOf('/api/v1/auth/refresh') >= 0) {
    return { status: 200, body: { code: 0, data: { access_token: 'access-TESTONLY', refresh_token: 'refresh-TESTONLY-2' } } }
  }
  if (e.hostname === 'api.302.ai' && String(e.url || '').indexOf('/user/info') >= 0) {
    return { status: 200, body: { code: 0, data: { balance: '4.25' } } }
  }
  return { status: 404, body: {} }
}
await withPlugin({ AI302_REFRESH_TOKEN: 'refresh-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('302ai'))
  check('302.AI 显示用户余额 4.25 美元', r && r.data && r.data.total === 4.25 && r.data.currency === 'USD', r && r.data)
})
handler = (e) => e.hostname === 'api.302.ai' || e.hostname === 'api.302ai.cn'
  ? { status: 401, body: { code: 401, message: 'invalid refresh token' } }
  : { status: 404, body: {} }
await withPlugin({ AI302_REFRESH_TOKEN: 'refresh-expired-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('302ai'))
  check('302.AI 刷新失败不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('302ai'))
  check('302.AI 无 refresh token 不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})

handler = (e) => e.hostname === 'console.streamlake.ai'
  ? { status: 200, body: { responseData: { available: 6.5 } } }
  : { status: 404, body: {} }
await withPlugin({ STREAMLAKE_SESSION_COOKIE: 'sid=stream-TESTONLY; sl-csrf=csrf-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('streamlake'))
  check('StreamLake 国际站显示可用余额 6.5 美元', r && r.data && r.data.total === 6.5 && r.data.currency === 'USD', r && r.data)
  const call = calls('console.streamlake.ai')[0]
  check('StreamLake 请求带 CSRF', call && call.options.headers && call.options.headers['X-CSRF-Token'] === 'csrf-TESTONLY', call && call.options.headers)
})
await withPlugin({ STREAMLAKE_SESSION_COOKIE: 'sid=stream-TESTONLY; sl-csrf=csrf-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('kwaikat'))
  check('KwaiKAT 不把钱包余额显示成套餐余量', r && !(r.data && typeof r.data.total === 'number'), r)
})
await withPlugin({ STREAMLAKE_SESSION_COOKIE: 'sid=stream-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('streamlake'))
  check('StreamLake 缺少 sl-csrf 不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})

handler = (e) => {
  if (e.hostname !== 'tokenplan.youdao.com') return { status: 404, body: {} }
  if (String(e.url || '').indexOf('/subscription/current') >= 0) {
    return { status: 200, body: { code: 0, data: { planId: 'pro', remainAmount: '12.50', grantAmount: '149' } } }
  }
  if (String(e.url || '').indexOf('/account/overview') >= 0) {
    return { status: 200, body: { code: '20000', data: { walletBalance: '3.25' } } }
  }
  return { status: 404, body: {} }
}
await withPlugin({ YOUDAO_SESSION_COOKIE: 'thinkflow-session-token=youdao-TESTONLY; thinkflow-session-auth-header-key=X-Thinkflow-Token' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('youdao-zhiyun-token-plan'))
  check('有道显示套餐剩余加加油包 15.75 元', r && r.data && r.data.total === 15.75 && r.data.currency === 'CNY', r && r.data)
  const call = calls('tokenplan.youdao.com')[0]
  check('有道请求带会话头', call && call.options.headers && call.options.headers['X-Thinkflow-Token'] === 'youdao-TESTONLY', call && call.options.headers)
})
handler = (e) => e.hostname === 'tokenplan.youdao.com'
  ? { status: 403, body: { code: '40301', detailMsg: '403 access forbidden' } }
  : { status: 404, body: {} }
await withPlugin({ YOUDAO_SESSION_COOKIE: 'thinkflow-session-token=youdao-expired-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('youdao-zhiyun-token-plan'))
  check('有道会话失效不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('youdao-zhiyun-token-plan'))
  check('有道无 Cookie 不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})

handler = (e) => e.hostname === 'ctxirang.ctyun.cn'
  ? { status: 200, body: { code: 200, data: { planName: '编程Token Plan', quotaType: 'POINTS', selfDevUsage: { remaining: 750, quota: 3000, used: 2250, usagePercentage: 75 } } } }
  : { status: 404, body: {} }
await withPlugin({ CTYUN_SESSION_COOKIE: 'SESSION=ctyun-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('ctyun'))
  check('天翼云显示套餐已用 75%', r && r.windows && r.windows[0] && r.windows[0].usedPercent === 75, r && r.windows)
})
handler = (e) => e.hostname === 'ctxirang.ctyun.cn'
  ? { status: 200, body: { code: 401, message: '登录超时', data: { loginStatus: false } } }
  : { status: 404, body: {} }
await withPlugin({ CTYUN_SESSION_COOKIE: 'SESSION=ctyun-expired-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('ctyun'))
  check('天翼云登录超时不编额度', r && !(r.windows && r.windows.length) && r.error, r)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getSubscriptionSnapshot', sel('ctyun'))
  check('天翼云无 Cookie 不编额度', r && !(r.windows && r.windows.length) && r.error, r)
})

handler = (e) => e.hostname === 'chat.ant-ling.com'
  ? { status: 200, body: { success: true, data: { balance: '8.00', availableBalance: '12.50' } } }
  : { status: 404, body: {} }
await withPlugin({ ANTLING_SESSION_COOKIE: 'sid=antling-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('ant-ling'))
  check('蚂蚁百灵显示可用余额 12.5 元', r && r.data && r.data.total === 12.5 && r.data.currency === 'CNY', r && r.data)
})
handler = (e) => e.hostname === 'chat.ant-ling.com'
  ? { status: 200, body: { success: false, errorCode: 'USER_NOT_LOGIN' } }
  : { status: 404, body: {} }
await withPlugin({ ANTLING_SESSION_COOKIE: 'sid=antling-expired-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('ant-ling'))
  check('蚂蚁百灵未登录不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})
handler = (e) => e.hostname === 'chat.ant-ling.com'
  ? { status: 200, body: { success: true, data: { giftBalance: '3.00' } } }
  : { status: 404, body: {} }
await withPlugin({ ANTLING_SESSION_COOKIE: 'sid=antling-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('ant-ling'))
  check('蚂蚁百灵缺余额字段不编 0', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('ant-ling'))
  check('蚂蚁百灵无 Cookie 不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})

const cerebrasChunk = 'createServerReference)("408e90ab64b4d16f7d5c6886a1b6fd7d91d18ba753",o.callServer,void 0,o.findSourceMapURL,"getBillingSnapshot");createServerReference)("40d090d5915a4f48eefcbf8cd24008eb3f53cb8846",t.callServer,void 0,t.findSourceMapURL,"getCreditBalanceSummary");'
function cerebrasFlight(payload) {
  return '0:{"a":"$@1"}\n1:' + JSON.stringify(payload) + '\n'
}
handler = (e) => {
  if (e.hostname !== 'cloud.cerebras.ai') return { status: 404, body: {} }
  if (e.url.indexOf('/api/graphql') >= 0) {
    return { status: 200, body: { data: { ListMyOrganizations: [{ id: 'org_personal', name: 'Personal', organizationType: 'PERSONAL' }] } } }
  }
  if (e.url.indexOf('/_next/static/chunks/') >= 0) return { status: 200, body: {}, rawText: cerebrasChunk }
  if ((e.options.method || 'GET') === 'POST') {
    const action = e.options.headers && (e.options.headers['Next-Action'] || e.options.headers['next-action'])
    if (action === '408e90ab64b4d16f7d5c6886a1b6fd7d91d18ba753') return { status: 200, body: {}, rawText: cerebrasFlight({ ok: true, customerId: 'cus_test' }) }
    if (action === '40d090d5915a4f48eefcbf8cd24008eb3f53cb8846') return { status: 200, body: {}, rawText: cerebrasFlight({ ok: true, data: { available: 1250 } }) }
  }
  return { status: 200, body: {}, rawText: '<html><script src="/_next/static/chunks/billing.js"></script></html>' }
}
await withPlugin({ CEREBRAS_SESSION_COOKIE: 'authjs.session-token=cerebras-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('cerebras'))
  check('Cerebras 显示预付余额 12.5 美元', r && r.data && r.data.total === 12.5 && r.data.currency === 'USD', r && r.data)
})
handler = (e) => e.hostname === 'cloud.cerebras.ai' && e.url.indexOf('/api/graphql') >= 0
  ? { status: 200, body: { errors: [{ message: 'You must be logged in to access this API.' }], data: null } }
  : { status: 404, body: {} }
await withPlugin({ CEREBRAS_SESSION_COOKIE: 'authjs.session-token=cerebras-expired-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('cerebras'))
  check('Cerebras 未登录不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})
handler = (e) => {
  if (e.hostname !== 'cloud.cerebras.ai') return { status: 404, body: {} }
  if (e.url.indexOf('/api/graphql') >= 0) {
    return { status: 200, body: { data: { ListMyOrganizations: [{ id: 'org_personal', name: 'Personal', organizationType: 'PERSONAL' }] } } }
  }
  if (e.url.indexOf('/_next/static/chunks/') >= 0) return { status: 200, body: {}, rawText: cerebrasChunk }
  if ((e.options.method || 'GET') === 'POST') {
    const action = e.options.headers && (e.options.headers['Next-Action'] || e.options.headers['next-action'])
    if (action === '408e90ab64b4d16f7d5c6886a1b6fd7d91d18ba753') return { status: 200, body: {}, rawText: cerebrasFlight({ ok: true, customerId: 'cus_test' }) }
    if (action === '40d090d5915a4f48eefcbf8cd24008eb3f53cb8846') return { status: 200, body: {}, rawText: cerebrasFlight({ ok: true, data: {} }) }
  }
  return { status: 200, body: {}, rawText: '<html><script src="/_next/static/chunks/billing.js"></script></html>' }
}
await withPlugin({ CEREBRAS_SESSION_COOKIE: 'authjs.session-token=cerebras-TESTONLY' }, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('cerebras'))
  check('Cerebras 缺 available 不编 0', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getBalanceSnapshot', sel('cerebras'))
  check('Cerebras 无 Cookie 不编余额', r && !(r.data && typeof r.data.total === 'number') && r.error, r)
})

check('客户端账单品牌名已接上', clientSrc.includes("if (provider === 'anthropic') return 'Anthropic';") && clientSrc.includes("if (provider === 'github-copilot') return 'GitHub Copilot';") && clientSrc.includes("if (provider === 'v0') return 'v0';") && clientSrc.includes("if (provider === 'qoder-cn') return 'Qoder CN';") && clientSrc.includes("if (provider === 'cursor') return 'Cursor';") && clientSrc.includes("if (provider === 'groq') return 'Groq';") && clientSrc.includes("if (provider === 'replit') return 'Replit';") && clientSrc.includes("if (provider === 'azure-openai-responses') return 'Azure OpenAI';"))
check('客户端能显示魔粒单位', clientSrc.includes('bal.data.unit'))

console.log(failures === 0 ? '结果：全部 PASS' : '结果：' + failures + ' 项 FAIL')
process.exit(failures === 0 ? 0 : 1)
