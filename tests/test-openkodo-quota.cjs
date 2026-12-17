// OpenKodo 订阅额度解析测试：官方 /api/plugin/usage 形态（字段口径对齐官方插件
// OpenKodo/OpenKodo-magpie-plugin）、百分比优先、micros 推算、旧服务端块起点、无套餐降级。
// 用法：node tests/test-openkodo-quota.cjs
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
const OPENKODO_FIVE_HOURS_MS = 5 * 60 * 60 * 1000
const OPENKODO_SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000
const parseFiniteNonNegativeAmount = extractFn('parseFiniteNonNegativeAmount')
const parsePercent = extractFn('parsePercent')
const normalizeResetAt = extractFn('normalizeResetAt')
const openKodoUsedPercent = extractFn('openKodoUsedPercent')
const openKodoResetAt = extractFn('openKodoResetAt')
const parseOpenKodoUsage = extractFn('parseOpenKodoUsage')

let pass = 0
let fail = 0
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) { pass++; console.log('PASS  ' + label + ' → ' + JSON.stringify(actual)) }
  else { fail++; console.log('FAIL  ' + label + ' → 期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual)) }
}

// 官方插件测试同款形态：百分比字段 + micros + 固定块重置时刻
const full = parseOpenKodoUsage({
  plan: 'Go',
  email: 'go@example.com',
  credits_remaining_micros: 73_400_000,
  credits_included_micros: 100_000_000,
  credits_per_5h_micros: 25_000_000,
  cost_5h_micros: 4_200_000,
  credits_per_week_micros: 50_000_000,
  cost_7d_micros: 18_900_000,
  plan_used_pct: 26.6,
  window_5h_used_pct: 16.8,
  window_7d_used_pct: 37.8,
  resets_5h_at: '2026-11-18T20:00:00Z',
  resets_7d_at: '2026-11-21T09:30:00Z',
  period_end: '2026-12-18T00:00:00Z',
  model_window: {},
}, WINDOW_LABELS)
check('完整响应：套餐名', full && full.plan, 'OpenKodo Go')
check('完整响应：5 小时 / 周 / 月窗口顺序', full && full.windows.map((w) => w.key), ['five_hour', 'seven_day', 'monthly'])
check('完整响应：百分比字段优先于 micros 推算', full && full.windows.map((w) => w.usedPercent), [17, 38, 27])
check('完整响应：重置时刻', full && full.windows.map((w) => w.resetsAt), [
  Date.parse('2026-11-18T20:00:00Z'),
  Date.parse('2026-11-21T09:30:00Z'),
  Date.parse('2026-12-18T00:00:00Z'),
])
check('完整响应：不带金额/余额字段（官方口径只显示百分比）', full && full.windows.every((w) => !('balance' in w) && !('amount' in w)), true)

// 百分比缺失：micros 推算（月度 = (included - remaining) / included）
const derived = parseOpenKodoUsage({
  plan: 'Pro',
  credits_remaining_micros: 187_500_000,
  credits_included_micros: 250_000_000,
  credits_per_5h_micros: 50_000_000,
  cost_5h_micros: 25_000_000,
  credits_per_week_micros: 100_000_000,
  cost_7d_micros: 10_000_000,
}, WINDOW_LABELS)
check('micros 推算：套餐名', derived && derived.plan, 'OpenKodo Pro')
check('micros 推算：三窗口已用比例', derived && derived.windows.map((w) => w.usedPercent), [50, 10, 25])
check('micros 推算：无重置字段时 resetsAt 为 null 不编造', derived && derived.windows.map((w) => w.resetsAt), [null, null, null])

// 旧服务端：只有块起点 oldest_*，重置 = 起点 + 窗口时长
const legacy = parseOpenKodoUsage({
  plan: 'Go',
  credits_per_5h_micros: 25_000_000,
  cost_5h_micros: 0,
  credits_per_week_micros: 50_000_000,
  cost_7d_micros: 0,
  oldest_5h: '2026-11-18T15:00:00Z',
  oldest_7d: null,
}, WINDOW_LABELS)
check('旧服务端：5 小时重置 = oldest_5h + 5h', legacy && legacy.windows[0].resetsAt, Date.parse('2026-11-18T20:00:00Z'))
check('旧服务端：oldest_7d 为空时周窗口无重置时刻', legacy && legacy.windows[1].resetsAt, null)
check('旧服务端：零用量窗口保留显示 0%', legacy && legacy.windows.map((w) => w.usedPercent), [0, 0])

// 耗尽与超额：窗口保留并截断到 100%，不消失、不超 100
const exhausted = parseOpenKodoUsage({
  plan: 'Go',
  window_5h_used_pct: 99.96,
  window_7d_used_pct: 140,
  plan_used_pct: 100,
}, WINDOW_LABELS)
check('耗尽/超额：三窗口保留且截断到 100', exhausted && exhausted.windows.map((w) => w.usedPercent), [100, 100, 100])

// 无套餐：cap 全 0、无百分比 → 零窗口带 plan 返回（调用方降级提示，不伪造 0%）
const noPlan = parseOpenKodoUsage({
  plan: 'No plan',
  credits_remaining_micros: 0,
  credits_included_micros: 0,
  credits_per_5h_micros: 0,
  credits_per_week_micros: 0,
  model_window: {},
}, WINDOW_LABELS)
check('无套餐：零窗口', noPlan && noPlan.windows, [])
check('无套餐：套餐名不拼 No plan', noPlan && noPlan.plan, 'OpenKodo')

// 畸形响应：完全不认识 → null（保留上一份好快照）
check('畸形：非对象返回 null', parseOpenKodoUsage('nope', WINDOW_LABELS), null)
check('畸形：空对象返回 null', parseOpenKodoUsage({}, WINDOW_LABELS), null)
check('畸形：数组返回 null', parseOpenKodoUsage([], WINDOW_LABELS), null)
const garbage = parseOpenKodoUsage({
  plan: 'Go',
  window_5h_used_pct: 'bad',
  credits_per_5h_micros: 'bad',
  cost_5h_micros: 'bad',
  resets_5h_at: 'not-a-date',
}, WINDOW_LABELS)
check('畸形：坏百分比+坏 micros 不伪造窗口', garbage && garbage.windows, [])

// 重置时刻形态：秒级数字 / 纯数字字符串 / 无效日期回退块起点
const epoch = parseOpenKodoUsage({
  plan: 'Go',
  window_5h_used_pct: 10,
  window_7d_used_pct: 20,
  resets_5h_at: 1763524800,
  resets_7d_at: '1763524800',
}, WINDOW_LABELS)
check('重置时刻：秒级数字与数字字符串归一为毫秒', epoch && epoch.windows.map((w) => w.resetsAt), [1763524800000, 1763524800000])
const badReset = parseOpenKodoUsage({
  plan: 'Go',
  window_5h_used_pct: 10,
  resets_5h_at: '0001-01-01T00:00:00Z',
  oldest_5h: '2026-11-18T15:00:00Z',
}, WINDOW_LABELS)
check('重置时刻：无效 resets 回退块起点推算', badReset && badReset.windows[0].resetsAt, Date.parse('2026-11-18T20:00:00Z'))

// 属性检查：任意百分比/micros 组合下，已用百分比恒为 null 或 [0,100] 整数，窗口键恒为三键子集且顺序固定
let propertyOk = true
const pctValues = [undefined, null, 0, 0.05, 50, 99.96, 100, 140, -5, '33.3', 'bad', NaN]
const microsValues = [undefined, null, 0, 1, 25_000_000, 200_000_000, -1, 'bad']
for (const p5 of pctValues) {
  for (const cap of microsValues) {
    for (const used of microsValues) {
      const v = openKodoUsedPercent(p5, used, cap)
      if (!(v === null || (Number.isInteger(v) && v >= 0 && v <= 100))) propertyOk = false
      const parsed = parseOpenKodoUsage({
        plan: 'Go',
        window_5h_used_pct: p5,
        credits_per_5h_micros: cap,
        cost_5h_micros: used,
        window_7d_used_pct: p5,
        credits_per_week_micros: cap,
        cost_7d_micros: used,
        plan_used_pct: p5,
        credits_included_micros: cap,
        credits_remaining_micros: used,
      }, WINDOW_LABELS)
      const keys = parsed ? parsed.windows.map((w) => w.key) : []
      const order = ['five_hour', 'seven_day', 'monthly']
      if (JSON.stringify(keys) !== JSON.stringify(order.filter((k) => keys.includes(k)))) propertyOk = false
      if (parsed && !parsed.windows.every((w) => Number.isInteger(w.usedPercent) && w.usedPercent >= 0 && w.usedPercent <= 100)) propertyOk = false
    }
  }
}
check('属性：百分比恒为 null 或 [0,100] 整数、窗口顺序恒定', propertyOk, true)

// 登记一致性：订阅集合 / 身份表 / 凭据目录 / 币种 / 客户端服务名 / 抓取登记
check('登记：SUBSCRIPTION_PROVIDERS 含 openkodo', /SUBSCRIPTION_PROVIDERS = \[[^\]]*'openkodo'/.test(constantsSrc), true)
check('登记：PROVIDER_IDENTITY openkodo 订阅源', constantsSrc.includes("'openkodo': { account: 'openkodo', subscription: 'openkodo', billing: null }"), true)
check('登记：凭据目录 OPENKODO_API_KEY 复用推理 Key', constantsSrc.includes("ref: 'OPENKODO_API_KEY', inline: false"), true)
check('登记：默认币种 USD', constantsSrc.includes("'openkodo': 'USD'"), true)
check('登记：宿主订阅源登记 openkodo', hostSrc.includes("openkodo: { fetch: function () { return fetchOpenKodoUsage()"), true)
check('登记：官方用量接口地址', /OPENKODO_USAGE_URL = 'https:\/\/api\.openkodo\.dev\/api\/plugin\/usage'/.test(hostSrc), true)
check('登记：客户端订阅服务名 OpenKodo', clientSrc.includes("if (provider === 'openkodo') return 'OpenKodo';"), true)

console.log('\n结果：' + pass + ' PASS / ' + fail + ' FAIL')
process.exit(fail > 0 ? 1 : 0)
