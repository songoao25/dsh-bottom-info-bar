// 腾讯云 Token Plan 个人版订阅额度测试：TC3 签名已知向量、双池（通用/Hy）加权合并、
// PackageStatus 降级、错误信封与鉴权分类、属性检查。
// 用法：node tests/test-tencent-token-plan.cjs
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
const TENCENT_TOKEN_PLAN_HOST = 'tokenhub.tencentcloudapi.com'
const TENCENT_TOKEN_PLAN_SERVICE = 'tokenhub'
const TENCENT_TOKEN_PLAN_ACTION = 'DescribeTokenPlanPersonalPackage'
const TENCENT_TOKEN_PLAN_VERSION = '2026-03-22'
const TENCENT_TOKEN_PLAN_REGION = 'ap-guangzhou'
const TENCENT_TOKEN_PLAN_CONTENT_TYPE = 'application/json; charset=utf-8'

const parseFiniteNonNegativeAmount = extractFn('parseFiniteNonNegativeAmount')
const normalizeResetAt = extractFn('normalizeResetAt')
const volcengineSha256Hex = extractFn('volcengineSha256Hex')
const volcengineHmac = extractFn('volcengineHmac')
const tencentTokenPlanSignedRequest = extractFn('tencentTokenPlanSignedRequest')
const tencentTokenPlanResponseError = extractFn('tencentTokenPlanResponseError')
const tencentTokenPlanIsAuthError = extractFn('tencentTokenPlanIsAuthError')
const parseTencentTokenPlanPackage = extractFn('parseTencentTokenPlanPackage')
const parseTencentTokenPlanUsage = extractFn('parseTencentTokenPlanUsage')

let pass = 0
let fail = 0
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) { pass++; console.log('PASS  ' + label + ' → ' + JSON.stringify(actual)) }
  else { fail++; console.log('FAIL  ' + label + ' → 期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual)) }
}

// ---- 签名已知向量（独立 Python hmac 实现算出，固定 SecretId/SecretKey/时刻）----
const signed = tencentTokenPlanSignedRequest('AKIDTESTEXAMPLE', 'test-secret-example', 'personal', new Date('2026-12-18T02:34:00Z'))
check('签名：URL', signed.url, 'https://tokenhub.tencentcloudapi.com/')
check('签名：body', signed.body, '{"ProductType":"personal"}')
check('签名：X-TC-Timestamp', signed.headers['X-TC-Timestamp'], '1797561240')
check('签名：Authorization 已知向量', signed.headers.Authorization,
  'TC3-HMAC-SHA256 Credential=AKIDTESTEXAMPLE/2026-12-18/tokenhub/tc3_request, SignedHeaders=content-type;host;x-tc-action, Signature=5d41755d421364516e7e2d3264ffd63b0cccabb0c46162dc64bd440bee086f92')
check('签名：换 ProductType 签名必变',
  tencentTokenPlanSignedRequest('AKIDTESTEXAMPLE', 'test-secret-example', 'personal-hunyuan', new Date('2026-12-18T02:34:00Z')).headers.Authorization === signed.headers.Authorization, false)
check('签名：不泄露 SecretKey', JSON.stringify(signed).includes('test-secret-example'), false)

// ---- 单池解析 ----
function pkg(overrides) {
  return { Response: Object.assign({
    ProductType: 'personal', PackageStatus: 'active',
    TotalCredits: '780', TotalUsed: '195', CycleCredits: '780',
    PeriodEndDate: '2027-01-15T00:00:00Z', RequestId: 'x',
  }, overrides || {}) }
}
check('单池：active 已用 25%', parseTencentTokenPlanUsage([pkg()], WINDOW_LABELS).windows.map((w) => [w.key, w.usedPercent]), [['monthly', 25]])
check('单池：重置时刻', parseTencentTokenPlanUsage([pkg()], WINDOW_LABELS).windows[0].resetsAt, Date.parse('2027-01-15T00:00:00Z'))
check('单池：TotalCredits 缺失回退 CycleCredits',
  parseTencentTokenPlanUsage([pkg({ TotalCredits: undefined, CycleCredits: '100', TotalUsed: '40' })], WINDOW_LABELS).windows[0].usedPercent, 40)
check('单池：used_up 恒 100%（不看 TotalUsed）',
  parseTencentTokenPlanUsage([pkg({ PackageStatus: 'used_up', TotalUsed: '10' })], WINDOW_LABELS).windows[0].usedPercent, 100)
check('单池：超额截断 100',
  parseTencentTokenPlanUsage([pkg({ TotalUsed: '9999' })], WINDOW_LABELS).windows[0].usedPercent, 100)
for (const status of ['unpurchased', 'isolated', 'destroyed', 'stopped', 'failed']) {
  check('单池：' + status + ' = 零窗口无套餐', parseTencentTokenPlanUsage([pkg({ PackageStatus: status })], WINDOW_LABELS).windows, [])
}
check('单池：processing 不伪造（零窗口）', parseTencentTokenPlanUsage([pkg({ PackageStatus: 'processing' })], WINDOW_LABELS).windows, [])
check('单池：active 但额度字段缺失不伪造 0%',
  parseTencentTokenPlanUsage([pkg({ TotalCredits: undefined, CycleCredits: undefined })], WINDOW_LABELS).windows, [])
check('单池：无 Response 不认识', parseTencentTokenPlanUsage([{ hello: 1 }], WINDOW_LABELS), null)
check('单池：无 PackageStatus 不认识', parseTencentTokenPlanUsage([{ Response: { TotalCredits: '1' } }], WINDOW_LABELS), null)
check('单池：套餐名', parseTencentTokenPlanUsage([pkg()], WINDOW_LABELS).plan, 'Tencent Token Plan')

// ---- 双池合并（通用版 + Hy 版同时持有）----
const dual = parseTencentTokenPlanUsage([
  pkg({ TotalCredits: '1000', TotalUsed: '500', PeriodEndDate: '2027-02-01T00:00:00Z' }),
  pkg({ ProductType: 'personal-hunyuan', TotalCredits: '3000', TotalUsed: '500', PeriodEndDate: '2027-01-20T00:00:00Z' }),
], WINDOW_LABELS)
check('双池：按积分加权合并 (500+500)/(1000+3000)=25%', dual.windows.map((w) => [w.key, w.usedPercent]), [['monthly', 25]])
check('双池：重置取较早到期日', dual.windows[0].resetsAt, Date.parse('2027-01-20T00:00:00Z'))
check('双池：一池未购买不拖累另一池',
  parseTencentTokenPlanUsage([pkg(), pkg({ ProductType: 'personal-hunyuan', PackageStatus: 'unpurchased' })], WINDOW_LABELS).windows[0].usedPercent, 25)
check('双池：一池不认识不拖累另一池',
  parseTencentTokenPlanUsage([pkg(), { hello: 1 }], WINDOW_LABELS).windows[0].usedPercent, 25)
check('双池：两池都未购买 = 零窗口',
  parseTencentTokenPlanUsage([pkg({ PackageStatus: 'unpurchased' }), pkg({ PackageStatus: 'unpurchased' })], WINDOW_LABELS).windows, [])

// ---- 错误信封与鉴权分类 ----
check('错误信封提取', tencentTokenPlanResponseError({ Response: { Error: { Code: 'AuthFailure.SignatureFailure', Message: 'bad' } } }),
  { code: 'AuthFailure.SignatureFailure', message: 'bad' })
check('无错误信封', tencentTokenPlanResponseError(pkg()), null)
check('鉴权错误码分类', [
  tencentTokenPlanIsAuthError('AuthFailure.SecretIdNotFound', 200),
  tencentTokenPlanIsAuthError('UnauthorizedOperation', 200),
  tencentTokenPlanIsAuthError('', 403),
  tencentTokenPlanIsAuthError('InvalidParameter', 400),
], [true, true, true, false])

// ---- 属性检查：任意 TotalUsed/TotalCredits 组合结果恒在 [0,100] 整数或零窗口 ----
let propOk = true
for (const used of [undefined, null, -5, 0, 0.5, 33.3, 100, 101, 1e9, '50', 'x', NaN]) {
  for (const total of [undefined, null, 0, -3, 100, '780', 'x']) {
    const parsed = parseTencentTokenPlanUsage([pkg({ TotalUsed: used, TotalCredits: total, CycleCredits: total })], WINDOW_LABELS)
    if (!parsed) { propOk = false; continue }
    for (const w of parsed.windows) {
      if (!(Number.isInteger(w.usedPercent) && w.usedPercent >= 0 && w.usedPercent <= 100)) propOk = false
    }
  }
}
check('属性：已用百分比恒在 [0,100] 整数或零窗口', propOk, true)

// ---- 登记一致性 ----
for (const pid of ['tokenhub-plan', 'tencent-tokenplan', 'tencent-token-plan']) {
  check('登记：SUBSCRIPTION_PROVIDERS 含 ' + pid, new RegExp("SUBSCRIPTION_PROVIDERS = \\[[^\\]]*'" + pid + "'").test(constantsSrc), true)
}
check('登记：身份表', constantsSrc.includes("'tokenhub-plan': { account: 'tencent-token-plan', subscription: 'tencent-token-plan', billing: null }"), true)
check('登记：币种 CNY', constantsSrc.includes("'tokenhub-plan': 'CNY'"), true)
check('登记：凭据目录 inline', constantsSrc.includes("id: 'tencent-token-plan'") && constantsSrc.includes("ref: 'TENCENTCLOUD_SECRET_ID'"), true)
check('登记：宿主订阅源', hostSrc.includes("'tencent-token-plan': { fetch:"), true)
check('登记：接口动作', hostSrc.includes("TENCENT_TOKEN_PLAN_ACTION = 'DescribeTokenPlanPersonalPackage'"), true)
check('登记：客户端服务名', clientSrc.includes("return 'Tencent Token Plan';"), true)
for (const key of ['tencent-not-configured', 'tencent-auth-failed', 'tencent-unrecognized', 'tencent-no-plan',
  'credentialTencentIdLabel', 'credentialTencentHint']) {
  check('登记：13 语文案 ' + key, localesSrc.split(key).length - 1, 13)
}

console.log('\n' + pass + ' passed, ' + fail + ' failed')
process.exit(fail > 0 ? 1 : 0)
