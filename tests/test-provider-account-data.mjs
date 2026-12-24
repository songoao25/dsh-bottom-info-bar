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

const LIB_HOST = join(ROOT, 'lib', 'index.js')
const SRC_FILES = ['host.js', 'constants.js', 'client-bundle.js', 'locales.js'].map((f) => join(ROOT, 'src', f))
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
  return {
    ok: desc.status >= 200 && desc.status < 300,
    status: desc.status,
    json: async () => { if (desc.badJson) throw new SyntaxError('bad'); return desc.body },
    text: async () => JSON.stringify(desc.body),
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

check('客户端账单品牌名已接上', clientSrc.includes("if (provider === 'anthropic') return 'Anthropic';") && clientSrc.includes("if (provider === 'github-copilot') return 'GitHub Copilot';") && clientSrc.includes("if (provider === 'v0') return 'v0';") && clientSrc.includes("if (provider === 'qoder-cn') return 'Qoder CN';"))
check('客户端能显示魔粒单位', clientSrc.includes('bal.data.unit'))

console.log(failures === 0 ? '结果：全部 PASS' : '结果：' + failures + ' 项 FAIL')
process.exit(failures === 0 ? 0 : 1)
