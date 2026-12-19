// 阶跃星辰 Step Plan 订阅额度解析测试：官方 GET /step_plan/v1/usage 形态
// （字段口径对齐官方文档 platform.stepfun.com/docs/zh/step-plan/usage）、
// Credit 桶加权合并、旧 Coding Plan 窗口、无套餐降级、属性检查。
// 用法：node tests/test-stepfun-step-plan.cjs
const fs = require('fs')

const hostSrc = fs.readFileSync(__dirname + '/../src/host.js', 'utf8')
const constantsSrc = fs.readFileSync(__dirname + '/../src/constants.js', 'utf8')
const clientSrc = fs.readFileSync(__dirname + '/../src/client-bundle.js', 'utf8')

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
const STEPFUN_PLAN_WINDOW_TYPES = {
  five_hour: 'five_hour', '5_hour': 'five_hour', '5h': 'five_hour',
  weekly: 'seven_day', week: 'seven_day', '7d': 'seven_day',
  monthly: 'monthly', month: 'monthly',
}
const parseFiniteNonNegativeAmount = extractFn('parseFiniteNonNegativeAmount')
const parsePercent = extractFn('parsePercent')
const normalizeResetAt = extractFn('normalizeResetAt')
const stepFunPlanWindowKey = extractFn('stepFunPlanWindowKey')
const parseStepFunPlanUsage = extractFn('parseStepFunPlanUsage')

let pass = 0
let fail = 0
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) { pass++; console.log('PASS  ' + label + ' → ' + JSON.stringify(actual)) }
  else { fail++; console.log('FAIL  ' + label + ' → 期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual)) }
}

// 官方文档示例形态：订阅桶 total/remaining 整数字符串 + used_percent + 到期
const full = parseStepFunPlanUsage({
  schema_version: 1,
  observed_at_ms: 1767196800000,
  scope: 'personal_account',
  account: { id: '123456789012345678' },
  plan: {
    state: 'known', family: 'token', name: 'Token-Plus-月付-官方原价',
    subscription: { id: '123456', expires_at_ms: 1769875200000 },
  },
  quota: {
    state: 'known', allowed: true, reason: null, windows: [],
    credit_buckets: [{
      type: 'subscription', total: '1600000000', remaining: '983000000',
      used_percent: 38.5625, resets_at_ms: null, expires_at_ms: 1769875200000,
    }],
  },
})
check('官方示例：套餐名', full.plan, 'Token-Plus-月付-官方原价')
check('官方示例：单月窗口', full.windows.length, 1)
check('官方示例：月窗口键', full.windows[0].key, 'monthly')
check('官方示例：已用百分比（617M/1600M）', full.windows[0].usedPercent, 39)
check('官方示例：重置回退订阅到期', full.windows[0].resetsAt, 1769875200000)
check('官方示例：expiryAt', full.expiryAt, 1769875200000)
check('官方示例：noPlan=false', full.noPlan, false)

// 订阅桶 + 加油包桶加权合并：(1600+400 总, 800+100 剩) → 已用 55%
const merged = parseStepFunPlanUsage({
  plan: { family: 'token', name: 'Plus', subscription: { expires_at_ms: 1769875200000 } },
  quota: {
    allowed: true, windows: [],
    credit_buckets: [
      { type: 'subscription', total: '1600000000', remaining: '800000000', resets_at_ms: 1768000000000 },
      { type: 'topup', total: '400000000', remaining: '100000000', resets_at_ms: 1769000000000 },
    ],
  },
})
check('双桶合并：已用百分比加权', merged.windows[0].usedPercent, 55)
check('双桶合并：重置取订阅桶', merged.windows[0].resetsAt, 1768000000000)

// 只有 used_percent 的桶按 100 计权
const pctOnly = parseStepFunPlanUsage({
  plan: { family: 'token' },
  quota: { allowed: true, credit_buckets: [{ type: 'subscription', used_percent: 25 }] },
})
check('百分比桶：已用 25%', pctOnly.windows[0].usedPercent, 25)
check('无套餐名回退 StepFun Step Plan', pctOnly.plan, 'StepFun Step Plan')

// 旧 Coding Plan 窗口：5 小时/周 + Credit 月窗口并存，顺序固定
const legacy = parseStepFunPlanUsage({
  plan: { family: 'coding', name: 'Coding Plan' },
  quota: {
    allowed: true,
    windows: [
      { type: 'weekly', used_percent: 10, resets_at_ms: 1768000000000 },
      { type: 'five_hour', used_percent: 60.4, resets_at_ms: 1767200000000 },
      { type: 'daily', used_percent: 99 },
    ],
    credit_buckets: [{ type: 'subscription', total: '100', remaining: '50' }],
  },
})
check('旧窗口：三窗口顺序', legacy.windows.map(function (w) { return w.key }), ['five_hour', 'seven_day', 'monthly'])
check('旧窗口：5 小时百分比取整', legacy.windows[0].usedPercent, 60)
check('旧窗口：未知 daily 窗口跳过不猜', legacy.windows.length, 3)

// 窗口只有 total/remaining 时推算百分比
const winDerived = parseStepFunPlanUsage({
  plan: { family: 'coding' },
  quota: { allowed: true, windows: [{ name: '5h', total: '200', remaining: '50', resets_at_ms: 1767200000000 }] },
})
check('窗口推算：已用 75%', winDerived.windows[0].usedPercent, 75)

// 无生效套餐：family=none / reason=no_active_subscription → noPlan，零窗口
const noPlan = parseStepFunPlanUsage({
  plan: { state: 'known', family: 'none', name: null, subscription: null },
  quota: { allowed: false, reason: 'no_active_subscription', windows: [], credit_buckets: [] },
})
check('无套餐：noPlan=true', noPlan.noPlan, true)
check('无套餐：零窗口不伪造 0%', noPlan.windows.length, 0)

// allowed=false 但有桶数据：照常显示真实百分比，不硬改 100%
const blocked = parseStepFunPlanUsage({
  plan: { family: 'token', name: 'Plus' },
  quota: { allowed: false, reason: 'peak_restricted', credit_buckets: [{ type: 'subscription', total: '100', remaining: '80' }] },
})
check('allowed=false 有数据：真实 20%', blocked.windows[0].usedPercent, 20)
check('allowed=false 有数据：noPlan=false', blocked.noPlan, false)

// 耗尽：remaining=0 → 100%；remaining 超 total 截断 → 0%
const exhausted = parseStepFunPlanUsage({
  plan: { family: 'token' },
  quota: { allowed: true, credit_buckets: [{ type: 'subscription', total: '100', remaining: '0' }] },
})
check('耗尽：100%', exhausted.windows[0].usedPercent, 100)
const over = parseStepFunPlanUsage({
  plan: { family: 'token' },
  quota: { allowed: true, credit_buckets: [{ type: 'subscription', total: '100', remaining: '150' }] },
})
check('剩余超总额截断：0%', over.windows[0].usedPercent, 0)

// 完全不认识的响应 → null（调用方保留上一份好快照）
check('空对象 → null', parseStepFunPlanUsage({}), null)
check('数组 → null', parseStepFunPlanUsage([]), null)
check('null → null', parseStepFunPlanUsage(null), null)
check('无关字段 → null', parseStepFunPlanUsage({ foo: 1 }), null)

// 属性检查：任意桶组合下月窗口百分比恒在 [0,100] 整数，且 remaining 越大已用越小（单调）
let propOk = true
let prevUsed = 101
for (let remaining = 0; remaining <= 1000; remaining += 37) {
  const parsed = parseStepFunPlanUsage({
    plan: { family: 'token' },
    quota: {
      allowed: true,
      credit_buckets: [
        { type: 'subscription', total: '1000', remaining: String(remaining) },
        { type: 'topup', total: '500', remaining: String(remaining / 2) },
      ],
    },
  })
  const used = parsed.windows[0].usedPercent
  if (!Number.isInteger(used) || used < 0 || used > 100 || used > prevUsed) propOk = false
  prevUsed = used
}
check('属性：百分比恒在 [0,100] 且随剩余单调不增', propOk, true)

// 登记一致性：订阅集合/身份表/凭据目录/显示名/双站接口都在
check('constants 登记 stepfun-plan', constantsSrc.includes("'stepfun-plan', 'step-plan', 'stepfun-plan-intl'"), true)
check('constants 凭据 STEP_PLAN_API_KEY', constantsSrc.includes("ref: 'STEP_PLAN_API_KEY'"), true)
check('host 国内站接口', /api\.stepfun\.com\/step_plan\/v1\/usage/.test(hostSrc), true)
check('host 国际站接口', /api\.stepfun\.ai\/step_plan\/v1\/usage/.test(hostSrc), true)
check('host 双源登记', hostSrc.includes("'stepfun-plan-intl': { fetch:"), true)
check('client 显示名', clientSrc.includes("return 'StepFun Step Plan'"), true)

console.log('\n' + pass + ' passed, ' + fail + ' failed')
process.exit(fail === 0 ? 0 : 1)
