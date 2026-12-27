// 火山方舟 Agent/Coding Plan + ClinePass 订阅额度测试：控制面 OpenAPI 签名已知向量、
// AFP/QuotaUsage 解析、Percent 语义（0.5 不放大）、无套餐降级、ClinePass 三窗口、属性检查。
// 用法：node tests/test-volcengine-clinepass-quota.cjs
const fs = require('fs')
const { createHash, createHmac } = require('crypto')

const hostSrc = fs.readFileSync(__dirname + '/../src/host.js', 'utf8')
const constantsSrc = fs.readFileSync(__dirname + '/../src/constants.js', 'utf8')
const clientSrc = fs.readFileSync(__dirname + '/../src/client-bundle.js', 'utf8')
const localesSrc = fs.readFileSync(__dirname + '/../src/locales.js', 'utf8')

function extractFn(name) {
  const start = hostSrc.indexOf('function ' + name)
  if (start < 0) throw new Error('未找到 function ' + name)
  let depth = 0
  let i = start
  let inStr = null
  while (i < hostSrc.length) {
    const c = hostSrc[i]
    if (inStr) {
      if (c === '\\') { i += 2; continue }
      if (c === inStr) inStr = null
    } else if (c === '"' || c === "'" || c === '`') {
      inStr = c
    } else if (c === '{') {
      depth++
    } else if (c === '}') {
      depth--
      if (depth === 0) break
    }
    i++
  }
  return eval('(' + hostSrc.slice(start, i + 1) + ')')
}

const WINDOW_LABELS = { five_hour: '5 小时', seven_day: '周', monthly: '月' }
const VOLCENGINE_OPENAPI_HOST = 'open.volcengineapi.com'
const VOLCENGINE_OPENAPI_VERSION = '2024-01-01'
const VOLCENGINE_REGION = 'cn-beijing'
const VOLCENGINE_SERVICE = 'ark'
const VOLCENGINE_CONTENT_TYPE = 'application/json; charset=utf-8'
const VOLCENGINE_SIGNED_HEADERS = 'host;x-date;x-content-sha256;content-type'
const VOLCENGINE_CODING_LEVELS = {
  session: 'five_hour', '5h': 'five_hour', fivehour: 'five_hour', five_hour: 'five_hour', rolling_5h: 'five_hour',
  weekly: 'seven_day', week: 'seven_day', '7d': 'seven_day',
  monthly: 'monthly', month: 'monthly',
}
const CLINEPASS_WINDOW_TYPES = { five_hour: 'five_hour', weekly: 'seven_day', monthly: 'monthly' }

const parseFiniteNonNegativeAmount = extractFn('parseFiniteNonNegativeAmount')
const parsePercent = extractFn('parsePercent')
const normalizeResetAt = extractFn('normalizeResetAt')
const volcengineSha256Hex = extractFn('volcengineSha256Hex')
const volcengineHmac = extractFn('volcengineHmac')
const volcengineSignedRequest = extractFn('volcengineSignedRequest')
const volcengineResponseError = extractFn('volcengineResponseError')
const volcengineIsAuthError = extractFn('volcengineIsAuthError')
const volcengineUsedPercent = extractFn('volcengineUsedPercent')
const volcengineResetAt = extractFn('volcengineResetAt')
const parseVolcengineAgentUsage = extractFn('parseVolcengineAgentUsage')
const parseVolcengineCodingUsage = extractFn('parseVolcengineCodingUsage')
const parseClinePassUsage = extractFn('parseClinePassUsage')

let pass = 0
let fail = 0
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) { pass++; console.log('PASS  ' + label + ' → ' + JSON.stringify(actual)) }
  else { fail++; console.log('FAIL  ' + label + ' → 期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual)) }
}

// ---- 签名已知向量（独立 Python hmac 实现算出，固定 AK/SK/时刻）----
const signed = volcengineSignedRequest('AKLTTESTEXAMPLE', 'test-secret-example', 'GetAFPUsage', new Date('2026-12-18T02:34:00Z'))
check('签名：URL', signed.url, 'https://open.volcengineapi.com/?Action=GetAFPUsage&Region=cn-beijing&Version=2024-01-01')
check('签名：X-Date 官方格式', signed.headers['X-Date'], '20261218T023400Z')
check('签名：空 body 哈希', signed.headers['X-Content-Sha256'], 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
check('签名：Authorization 已知向量', signed.headers.Authorization,
  'HMAC-SHA256 Credential=AKLTTESTEXAMPLE/20261218/cn-beijing/ark/request, SignedHeaders=host;x-date;x-content-sha256;content-type, Signature=38433958307eae85bdac1f20129a65ce6f76b9f548bdb16a3c7b439861d79477')
check('签名：换 Action 签名必变', volcengineSignedRequest('AKLTTESTEXAMPLE', 'test-secret-example', 'GetCodingPlanUsage', new Date('2026-12-18T02:34:00Z')).headers.Authorization === signed.headers.Authorization, false)
check('签名：不泄露 SK', JSON.stringify(signed).includes('test-secret-example'), false)

// ---- Agent Plan 解析 ----
const agent = parseVolcengineAgentUsage({
  Result: {
    Tier: 'medium',
    AFPFiveHour: { Quota: 1000, Used: 250, Percent: 25, ResetTimestamp: 1797500000 },
    AFPDaily: { Quota: 99999, Used: 1, Percent: 0 },
    AFPWeekly: { Quota: 5000, Used: 4000, ResetTime: '2026-12-25T00:00:00Z' },
    AFPMonthly: { Quota: 20000, Used: 100, Percent: 0.5, ResetTimestamp: 1799000000000 },
  },
}, WINDOW_LABELS)
check('Agent：套餐名带 Tier', agent.plan, 'Volcengine Ark Agent Plan medium')
check('Agent：三窗口（跳过 Daily）', agent.windows.map((w) => [w.key, w.usedPercent]), [['five_hour', 25], ['seven_day', 80], ['monthly', 1]])
check('Agent：0.5% 不放大成 50%（四舍五入为 1）', agent.windows[2].usedPercent, 1)
check('Agent：秒级重置转毫秒', agent.windows[0].resetsAt, 1797500000000)
check('Agent：Percent 缺失用 Used/Quota 推算', agent.windows[1].usedPercent, 80)
check('Agent：Quota=0 全跳过 = 零窗口无套餐', parseVolcengineAgentUsage({ Result: { AFPFiveHour: { Quota: 0, Used: 0 } } }, WINDOW_LABELS).windows, [])
check('Agent：无 AFP 键不认识', parseVolcengineAgentUsage({ Result: { Foo: 1 } }, WINDOW_LABELS), null)
check('Agent：无 Result 不认识', parseVolcengineAgentUsage({ hello: 1 }, WINDOW_LABELS), null)
check('Agent：超额截断 100', parseVolcengineAgentUsage({ Result: { AFPFiveHour: { Quota: 100, Used: 150 } } }, WINDOW_LABELS).windows[0].usedPercent, 100)

// ---- Coding Plan 解析 ----
const coding = parseVolcengineCodingUsage({
  Result: {
    Status: 'Running',
    QuotaUsage: [
      { Level: 'monthly', Percent: 42.4, ResetTimestamp: 1799000000 },
      { Level: 'session', Percent: 0.5, ResetTimestamp: 1797500000 },
      { Level: 'weekly', Percent: 84, ResetTimestamp: 1798000000 },
      { Level: 'session', Percent: 99, ResetTimestamp: 1 },
      { Level: 'yearly', Percent: 10 },
    ],
  },
}, WINDOW_LABELS)
check('Coding：套餐名', coding.plan, 'Volcengine Ark Coding Plan')
check('Coding：窗口排序+去重+未知 Level 跳过', coding.windows.map((w) => [w.key, w.usedPercent]), [['five_hour', 1], ['seven_day', 84], ['monthly', 42]])
check('Coding：空数组 = 零窗口无套餐', parseVolcengineCodingUsage({ Result: { QuotaUsage: [] } }, WINDOW_LABELS).windows, [])
check('Coding：无 QuotaUsage 不认识', parseVolcengineCodingUsage({ Result: {} }, WINDOW_LABELS), null)
check('Coding：Percent 字符串形态', parseVolcengineCodingUsage({ Result: { QuotaUsage: [{ Level: 'weekly', Percent: '33' }] } }, WINDOW_LABELS).windows[0].usedPercent, 33)

// ---- 错误信封与鉴权分类 ----
check('错误信封提取', volcengineResponseError({ ResponseMetadata: { Error: { Code: 'InvalidAccessKey', Message: 'bad' } } }), { code: 'InvalidAccessKey', message: 'bad' })
check('无错误信封', volcengineResponseError({ Result: {} }), null)
check('鉴权错误码分类', [volcengineIsAuthError('SignatureDoesNotMatch', 400), volcengineIsAuthError('AccessDenied', 200), volcengineIsAuthError('', 403), volcengineIsAuthError('InvalidParameter', 400)], [true, true, true, false])

// ---- ClinePass 解析 ----
const cline = parseClinePassUsage({
  success: true,
  data: {
    limits: [
      { type: 'monthly', percentUsed: 42, resetsAt: '2027-01-15T07:43:10Z' },
      { type: 'five_hour', percentUsed: 0, resetsAt: '2026-12-18T07:00:00Z' },
      { type: 'weekly', percentUsed: 84.6, resetsAt: '2026-12-23T07:43:10Z' },
      { type: 'daily', percentUsed: 10 },
    ],
  },
}, WINDOW_LABELS)
check('ClinePass：套餐名', cline.plan, 'ClinePass')
check('ClinePass：三窗口排序', cline.windows.map((w) => [w.key, w.usedPercent]), [['five_hour', 0], ['seven_day', 85], ['monthly', 42]])
check('ClinePass：data null = 零窗口无套餐', parseClinePassUsage({ success: true, data: null }, WINDOW_LABELS).windows, [])
check('ClinePass：success false 不认识', parseClinePassUsage({ success: false, data: { limits: [] } }, WINDOW_LABELS), null)
check('ClinePass：畸形不认识', parseClinePassUsage({ data: { limits: 'x' } }, WINDOW_LABELS), null)
check('ClinePass：超额截断', parseClinePassUsage({ data: { limits: [{ type: 'weekly', percentUsed: 130 }] } }, WINDOW_LABELS).windows[0].usedPercent, 100)

// ---- 属性检查：任意 Percent/Used/Quota 组合结果恒在 [0,100] 整数或 null ----
let propOk = true
for (const pct of [undefined, null, -5, 0, 0.5, 33.3, 100, 101, 1e9, '50', 'x', NaN]) {
  for (const used of [undefined, 0, 50, 200, -1]) {
    for (const quota of [undefined, 0, 100, -3]) {
      const v = volcengineUsedPercent({ Percent: pct, Used: used, Quota: quota })
      if (!(v === null || (Number.isInteger(v) && v >= 0 && v <= 100))) propOk = false
    }
  }
}
check('属性：已用百分比恒在 [0,100] 整数或 null', propOk, true)

// ---- 登记一致性 ----
for (const pid of ['volcengine', 'volcengine-ark', 'ark-agent-plan', 'ark-coding-plan', 'clinebot', 'clinepass', 'cline-pass']) {
  check('登记：SUBSCRIPTION_PROVIDERS 含 ' + pid, new RegExp("SUBSCRIPTION_PROVIDERS = \\[[^\\]]*'" + pid + "'").test(constantsSrc), true)
}
check('登记：火山方舟官方插件 volcengine 走 auto 源', constantsSrc.includes("'volcengine': { account: 'volcengine-ark', subscription: 'volcengine-ark', billing: null }"), true)
check('登记：火山三源身份', constantsSrc.includes("'ark-agent-plan': { account: 'volcengine-ark', subscription: 'volcengine-agent', billing: null }")
  && constantsSrc.includes("'ark-coding-plan': { account: 'volcengine-ark', subscription: 'volcengine-coding', billing: null }")
  && constantsSrc.includes("'volcengine-ark': { account: 'volcengine-ark', subscription: 'volcengine-ark', billing: null }"), true)
check('登记：ClinePass 身份', constantsSrc.includes("'clinebot': { account: 'clinepass', subscription: 'clinepass', billing: null }"), true)
check('登记：币种 CNY/USD', constantsSrc.includes("'volcengine-ark': 'CNY'") && constantsSrc.includes("'clinepass': 'USD'"), true)
check('登记：宿主订阅源', hostSrc.includes("'volcengine-agent': { fetch:") && hostSrc.includes("clinepass: { fetch:"), true)
check('登记：ClinePass 接口地址', hostSrc.includes("CLINEPASS_USAGE_URL = 'https://api.cline.bot/api/v1/users/me/plan/usage-limits'"), true)
check('登记：客户端服务名', clientSrc.includes("return 'Volcengine Ark';") && clientSrc.includes("return 'ClinePass';"), true)
for (const key of ['volcengine-not-configured', 'volcengine-auth-failed', 'volcengine-unrecognized', 'volcengine-no-plan',
  'clinepass-not-configured', 'clinepass-auth-failed', 'clinepass-unrecognized', 'clinepass-no-plan',
  'credentialVolcengineIdLabel', 'credentialVolcengineHint']) {
  check('登记：13 语文案 ' + key, localesSrc.split(key).length - 1, 13)
}

console.log('\n' + pass + ' passed, ' + fail + ' failed')
process.exit(fail > 0 ? 1 : 0)
