// Bottom Info Bar — OpenAI 本月花费（官方 Costs API）端到端验证
// ---------------------------------------------------------------------------
// 真实 plugin.apply() + 桩 ctx（credentials.resolve 受控）+ 拦截 globalThis.fetch（零真实网络），
// 经真实 RPC（getBillingStatus / getBalanceSnapshot）断言对外可观察结果。
//
// 覆盖：
//   ① 无 OPENAI_ADMIN_KEY → no-key + setup:'plugin' 引导，且不发任何请求
//   ② 请求形态：GET api.openai.com/v1/organization/costs，start_time = 本月 UTC 月初，bucket_width=1d，limit=31，Bearer Admin Key
//   ③ 多桶求和（空桶按 0、字符串金额）、按分取整
//   ④ has_more / next_page 续翻并求和；超过页数上限按无法识别处理
//   ⑤ 401 / 403 / 500 / 坏 JSON / 非 usd 币种 / 畸形 body → 明确错误，不显示假数字
//   ⑥ 失败保留上一份成功快照
//   ⑦ 密钥不进错误文案
//   ⑧ openai 不再走余额估算；客户端账单品牌名与配置引导接线
import { mkdtempSync, readFileSync, existsSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = dirname(HERE)

const dataDir = mkdtempSync(join(tmpdir(), 'bib-openai-costs-'))
process.env.DSH_BOTTOM_INFO_BAR_DATA_DIR = dataDir
process.env.DSH_BOTTOM_INFO_BAR_PROFILE_ROOT = join(dataDir, 'profiles')
process.env.DSH_BOTTOM_INFO_BAR_CODEX_AUTH = join(dataDir, 'absent-codex-auth.json')
process.env.DSH_BOTTOM_INFO_BAR_OPENCODE_AUTH = join(dataDir, 'absent-opencode-auth.json')
process.env.DSH_BOTTOM_INFO_BAR_COMMAND_CODE_AUTH = join(dataDir, 'absent-commandcode-auth.json')

// 被测 = 构建产物（src/host.js 的集合是构建期注入锚点，直接 import src 会让 billing 集合为空）。
const LIB_HOST = join(ROOT, 'lib', 'index.js')
const LIB_CLIENT = join(ROOT, 'lib', 'client.js')
const SRC_FILES = ['host.js', 'native.js', 'constants.js', 'client-bundle.js', 'locales.js'].map((f) => join(ROOT, 'src', f))
function libIsStale() {
  if (!existsSync(LIB_HOST) || !existsSync(LIB_CLIENT)) return true
  const newestSrc = Math.max(...SRC_FILES.map((f) => statSync(f).mtimeMs))
  return statSync(LIB_HOST).mtimeMs < newestSrc || statSync(LIB_CLIENT).mtimeMs < newestSrc
}
if (libIsStale()) {
  const built = spawnSync(process.execPath, ['scripts/build.mjs'], { cwd: ROOT, encoding: 'utf8' })
  if (built.status !== 0) {
    console.error('lib/ 产物陈旧且重建失败：' + (built.stderr || built.stdout))
    process.exit(1)
  }
}

const LOCALES = (await import(pathToFileURL(join(ROOT, 'src', 'locales.js')).href)).LOCALES
const plugin = (await import(pathToFileURL(LIB_HOST).href)).default
const clientSrc = readFileSync(LIB_CLIENT, 'utf8')

let failures = 0
function check(name, cond, detail) {
  if (cond) console.log('PASS  ' + name)
  else { failures += 1; console.log('FAIL  ' + name + (detail === undefined ? '' : ' — ' + JSON.stringify(detail))) }
}

// ---------- fetch 桩：只接 api.openai.com，其余一律 404（版本检查/价目刷新不影响断言） ----------
const fetchLog = []
let openaiHandler = null
globalThis.fetch = async function (url, options) {
  const entry = { url: String(url), options: options || {}, hostname: '' }
  try { entry.hostname = new URL(entry.url).hostname } catch { /* 非法 URL 按未命中处理 */ }
  fetchLog.push(entry)
  let desc = entry.hostname === 'api.openai.com' && openaiHandler ? openaiHandler(entry) : { status: 404, body: {} }
  if (desc.throws) throw desc.throws
  return {
    ok: desc.status >= 200 && desc.status < 300,
    status: desc.status,
    json: async () => { if (desc.badJson) throw new SyntaxError('Unexpected token <'); return desc.body },
    text: async () => JSON.stringify(desc.body),
  }
}
function openaiCalls() { return fetchLog.filter((e) => e.hostname === 'api.openai.com') }

function makeCtx(credentials) {
  const creds = credentials || {}
  const captured = { route: null }
  const ctx = {
    get(name) {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'openai', model: 'gpt-4o' }) }
      return undefined
    },
    credentials: {
      resolve: async (name) => (typeof creds[name] === 'string' && creds[name] ? { value: creds[name] } : undefined),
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
      } else {
        ret = cb({})
      }
      return typeof ret === 'function' ? ret : () => {}
    },
  }
  return { captured, ctx }
}
async function withPlugin(credentials, fn) {
  const h = makeCtx(credentials)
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
const SEL = { selection: { provider: 'openai', model: 'gpt-4o' }, force: true }
const KEY = 'sk-admin-TESTONLY-abcdef123456'
function page(buckets, more) {
  return Object.assign({ object: 'page', data: buckets.map((results, i) => ({ object: 'bucket', start_time: 1798761600 + i * 86400, end_time: 1798848000 + i * 86400, results })) },
    more ? { has_more: true, next_page: more } : { has_more: false, next_page: null })
}
function cost(value, currency) {
  return { object: 'organization.costs.result', amount: { value, currency: currency || 'usd' }, line_item: null, project_id: null }
}
function localeHas(key, message) { return Object.keys(LOCALES).some((l) => LOCALES[l][key] === message) }

// ① 无 Key
fetchLog.length = 0
openaiHandler = () => ({ status: 200, body: page([[cost(1)]]) })
await withPlugin({}, async (h) => {
  const r = await rpc(h, 'getBillingStatus', SEL)
  check('① provider=openai → billing 模式，源 openai', r && r.mode === 'billing' && r.type === 'openai', r && { mode: r.mode, type: r.type })
  check('① 无 OPENAI_ADMIN_KEY → no-key', r && r.error && r.error.kind === 'no-key' && r.error.code === 'billing.openai-not-configured', r && r.error)
  check('① no-key 文案来自字典', r && r.error && localeHas('error.billing.openai-not-configured', r.error.message), r && r.error && r.error.message)
  check('① 引导到插件设置 → 额度凭据（setup:plugin + Admin Key 标签）',
    r && r.error && r.error.params && r.error.params.setup === 'plugin'
      && JSON.stringify(r.error.params.credentialKeys) === JSON.stringify(['ui.credentialOpenaiAdminLabel']), r && r.error && r.error.params)
  check('① 无数据（不显示假 0）', r && r.data === null, r && r.data)
  check('① 无 Key 时零请求', openaiCalls().length === 0, openaiCalls().map((c) => c.url))
})

// ② ③ 单页求和 + 请求形态
fetchLog.length = 0
openaiHandler = () => ({ status: 200, body: page([[cost(1.234)], [], [cost('2.5'), cost(0.001)]]) })
await withPlugin({ OPENAI_ADMIN_KEY: KEY }, async (h) => {
  const r = await rpc(h, 'getBillingStatus', SEL)
  check('③ 多桶求和、空桶按 0、字符串金额、按分取整 → 3.74', r && r.data && r.data.currentPeriodSpend === 3.74, r && r.data)
  check('③ 币种 USD', r && r.data && r.data.currency === 'USD', r && r.data)
  check('③ note 来自字典 host.actualMonthlyBillFromOpenAI', r && r.data && localeHas('host.actualMonthlyBillFromOpenAI', r.data.note), r && r.data && r.data.note)
  check('③ 无错误', r && r.error === null, r && r.error)
  const calls = openaiCalls()
  check('② 只发 1 个请求', calls.length === 1, calls.map((c) => c.url))
  const u = calls[0] ? new URL(calls[0].url) : null
  const d = new Date()
  const monthStart = Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000)
  check('② 端点 /v1/organization/costs', u && u.pathname === '/v1/organization/costs', u && u.pathname)
  check('② start_time = 本月 1 日 00:00 UTC', u && u.searchParams.get('start_time') === String(monthStart), u && u.searchParams.get('start_time'))
  check('② bucket_width=1d、limit=31', u && u.searchParams.get('bucket_width') === '1d' && u.searchParams.get('limit') === '31', u && u.search)
  check('② Bearer Admin Key', calls[0] && calls[0].options.headers && calls[0].options.headers.Authorization === 'Bearer ' + KEY)
  check('② 带超时信号', calls[0] && calls[0].options.signal != null)
})

// ④ 续翻
fetchLog.length = 0
openaiHandler = (e) => (new URL(e.url).searchParams.get('page') === 'p2'
  ? { status: 200, body: page([[cost(0.5)]]) }
  : { status: 200, body: page([[cost(1)], [cost(2)]], 'p2') })
await withPlugin({ OPENAI_ADMIN_KEY: KEY }, async (h) => {
  const r = await rpc(h, 'getBillingStatus', SEL)
  check('④ has_more → 按 next_page 续翻并求和 → 3.5', r && r.data && r.data.currentPeriodSpend === 3.5, r && r.data)
  check('④ 共 2 个请求，第二个带 page=p2', openaiCalls().length === 2 && new URL(openaiCalls()[1].url).searchParams.get('page') === 'p2', openaiCalls().map((c) => c.url))
})
fetchLog.length = 0
openaiHandler = () => ({ status: 200, body: page([[cost(1)]], 'again') })
await withPlugin({ OPENAI_ADMIN_KEY: KEY }, async (h) => {
  const r = await rpc(h, 'getBillingStatus', SEL)
  check('④ 页数超上限 → 无法识别，不显示部分金额', r && r.data === null && r.error && r.error.kind === 'parse', r)
  check('④ 最多 3 页', openaiCalls().length === 3, openaiCalls().length)
})

// ⑤ 错误矩阵
const errorCases = [
  ['401', { status: 401, body: { error: { message: 'Incorrect API key' } } }, (e) => e.kind === 'http' && e.params && e.params.status === 401],
  ['403', { status: 403, body: {} }, (e) => e.kind === 'http' && e.params && e.params.status === 403],
  ['500', { status: 500, body: {} }, (e) => e.kind === 'http' && e.params && e.params.status === 500],
  ['坏 JSON', { status: 200, badJson: true }, (e) => e.kind === 'exception'],
  ['非 usd 币种', { status: 200, body: page([[cost(1, 'eur')]]) }, (e) => e.kind === 'parse'],
  ['金额非数字', { status: 200, body: page([[cost('12oops')]]) }, (e) => e.kind === 'parse'],
  ['缺 data', { status: 200, body: { object: 'page' } }, (e) => e.kind === 'parse'],
  ['桶缺 results', { status: 200, body: { object: 'page', data: [{ object: 'bucket' }] } }, (e) => e.kind === 'parse'],
  ['网络异常', { throws: new Error('socket hang up') }, (e) => e.kind === 'exception'],
]
for (const [name, desc, match] of errorCases) {
  openaiHandler = () => desc
  await withPlugin({ OPENAI_ADMIN_KEY: KEY }, async (h) => {
    const r = await rpc(h, 'getBillingStatus', SEL)
    check('⑤ ' + name + ' → 明确错误、无数据', r && r.data === null && r.error && match(r.error), r && { data: r.data, error: r.error })
    check('⑦ ' + name + '：错误文案不含密钥', !(r && r.error && String(r.error.message || '').includes('TESTONLY')))
  })
}

// ⑥ 成功 → 失败：保留上一份快照
{
  let fail = false
  openaiHandler = () => (fail ? { status: 500, body: {} } : { status: 200, body: page([[cost(7.5)]]) })
  await withPlugin({ OPENAI_ADMIN_KEY: KEY }, async (h) => {
    const first = await rpc(h, 'getBillingStatus', SEL)
    fail = true
    const second = await rpc(h, 'getBillingStatus', SEL)
    check('⑥ 首次成功 7.5', first && first.data && first.data.currentPeriodSpend === 7.5, first && first.data)
    check('⑥ 再次失败：保留 7.5 并附错误', second && second.data && second.data.currentPeriodSpend === 7.5 && second.error && second.error.kind === 'http', second)
  })
}

// ⑧ 不再估算余额 + 客户端接线
openaiHandler = () => ({ status: 200, body: page([]) })
await withPlugin({ OPENAI_ADMIN_KEY: KEY, OPENAI_API_KEY: 'sk-normal' }, async (h) => {
  const b = await rpc(h, 'getBalanceSnapshot', { selection: { provider: 'openai', model: 'gpt-4o' } })
  check('⑧ openai 余额快照不再给估算数字', b && !(b.data && typeof b.data.total === 'number') && !('estimate' in b), b)
  const empty = await rpc(h, 'getBillingStatus', SEL)
  check('⑧ 本月无花费 → 0（真实 0，不是兜底）', empty && empty.data && empty.data.currentPeriodSpend === 0, empty && empty.data)
})
check('⑧ 客户端账单品牌名 openai → OpenAI', clientSrc.includes("if (provider === 'openai') return 'OpenAI';"))
check('⑧ 客户端账单制配置引导接线', clientSrc.includes('const setupHint = billingSetupHint(bill.error);')
  && clientSrc.includes("t('ui.billingCredentialSetupText'"))
check('⑧ 字典齐全（13 种语言都有新增 6 个键）', Object.keys(LOCALES).length === 13 && Object.keys(LOCALES).every((l) =>
  ['error.billing.openai-not-configured', 'host.actualMonthlyBillFromOpenAI', 'ui.credentialOpenaiAdminLabel', 'ui.credentialOpenaiAdminHint', 'ui.billingCredentialSetupTitle', 'ui.billingCredentialSetupText']
    .every((k) => typeof LOCALES[l][k] === 'string' && LOCALES[l][k].length > 0)))

console.log(failures === 0 ? '结果：全部 PASS' : '结果：' + failures + ' 项 FAIL')
process.exit(failures === 0 ? 0 : 1)
