// Vercel Token Pass 适配测试（2026-12-22 每日扫描）：官方 REST 文档
// GET /v1/credits 同一响应含预付 balance 与 token_pass
// （remaining/resets_at/5 小时 window，window.limit 为月授予额 20%）。
// 用法：node tests/test-vercel-token-pass.cjs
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
const parseFiniteNonNegativeAmount = extractFn('parseFiniteNonNegativeAmount')
const normalizeResetAt = extractFn('normalizeResetAt')
const usedRatioPercent = extractFn('usedRatioPercent')
const parseVercelAiGatewayUsage = extractFn('parseVercelAiGatewayUsage')

let pass = 0
let fail = 0
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) { pass++; console.log('PASS  ' + label + ' → ' + JSON.stringify(actual)) }
  else { fail++; console.log('FAIL  ' + label + ' → 期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual)) }
}
function windowsOf(parsed) {
  return parsed ? parsed.windows.map((w) => [w.key, w.usedPercent]) : null
}

// 官方文档示例形态：balance 95.50 / token_pass.remaining 12.34 /
// window limit 4.00 used 1.25 → 5h 31%，月授予额 20 → 月已用 38%
const official = parseVercelAiGatewayUsage({
  balance: '95.50',
  token_pass: {
    remaining: '12.34',
    resets_at: '2026-12-01T00:00:00.000Z',
    window: {
      limit: '4.00', used: '1.25',
      started_at: '2026-11-15T12:00:00.000Z',
      resets_at: '2026-11-15T17:00:00.000Z',
    },
  },
  total_used: '4.50',
}, WINDOW_LABELS)
check('官方示例 5h/月双窗口', windowsOf(official), [['five_hour', 31], ['monthly', 38]])
check('官方示例套餐名', official.plan, 'Vercel Token Pass')
check('官方示例剩余与预付分开', [official.balance, official.prepaidBalance, official.balanceCurrency], [12.34, 95.5, 'USD'])
check('月窗重置取 token_pass.resets_at', official.windows[1].resetsAt, Date.parse('2026-12-01T00:00:00.000Z'))
check('5h 窗重置取 window.resets_at', official.windows[0].resetsAt, Date.parse('2026-11-15T17:00:00.000Z'))

// 无 Token Pass：token_pass=null → 预付余额形态，不显示假窗口
const noPass = parseVercelAiGatewayUsage({ balance: '20.00', token_pass: null, total_used: '5' }, WINDOW_LABELS)
check('无 Token Pass 显示预付余额', [noPass.windows.length, noPass.balance, noPass.balanceCurrency], [0, 20, 'USD'])

// Plus/legacy：window=null → 只显示剩余金额，不编月百分比
const plus = parseVercelAiGatewayUsage({
  balance: '3.50',
  token_pass: { remaining: '150.00', resets_at: '2027-01-01T00:00:00.000Z', window: null },
  total_used: '0',
}, WINDOW_LABELS)
check('Plus 无窗只显示剩余金额', [plus.windows.length, plus.balance, plus.prepaidBalance], [0, 150, 3.5])
check('Plus 月重置时刻保留', plus.balanceResetsAt, Date.parse('2027-01-01T00:00:00.000Z'))

// 用尽：remaining "0" 是真实 0，月窗 100%
const exhausted = parseVercelAiGatewayUsage({
  balance: '0',
  token_pass: {
    remaining: '0', resets_at: '2027-01-01T00:00:00.000Z',
    window: { limit: '4.00', used: '4.00', started_at: null, resets_at: null },
  },
}, WINDOW_LABELS)
check('用尽双窗 100%', windowsOf(exhausted), [['five_hour', 100], ['monthly', 100]])

// remaining 暂时读不到（null）但有窗：只显示 5h，不编月窗
const unreadableWithWindow = parseVercelAiGatewayUsage({
  balance: '10',
  token_pass: {
    remaining: null, resets_at: '2027-01-01T00:00:00.000Z',
    window: { limit: '4.00', used: '1.00', started_at: '2026-12-22T00:00:00.000Z', resets_at: '2026-12-22T05:00:00.000Z' },
  },
}, WINDOW_LABELS)
check('remaining 读不到只显示 5h', windowsOf(unreadableWithWindow), [['five_hour', 25]])
check('remaining 读不到余额为 null 不冒充', unreadableWithWindow.balance, null)

// remaining 读不到且无窗：null 保留旧快照，不拿预付余额冒充套餐
check('remaining 读不到且无窗返回 null', parseVercelAiGatewayUsage({
  balance: '10',
  token_pass: { remaining: null, resets_at: null, window: null },
}, WINDOW_LABELS), null)

// 窗口未激活：used "0"、started/resets 为 null → 5h 真实 0%
const inactive = parseVercelAiGatewayUsage({
  balance: '10',
  token_pass: {
    remaining: '20.00', resets_at: '2027-01-01T00:00:00.000Z',
    window: { limit: '4.00', used: '0', started_at: null, resets_at: null },
  },
}, WINDOW_LABELS)
check('窗口未激活 5h/月真实 0%', windowsOf(inactive), [['five_hour', 0], ['monthly', 0]])

// 垃圾响应一律 null
check('缺 balance 返回 null', parseVercelAiGatewayUsage({ token_pass: null }, WINDOW_LABELS), null)
check('token_pass 类型错误返回 null', parseVercelAiGatewayUsage({ balance: '1', token_pass: 'yes' }, WINDOW_LABELS), null)
check('空响应返回 null', parseVercelAiGatewayUsage({}, WINDOW_LABELS), null)
check('负余额返回 null', parseVercelAiGatewayUsage({ balance: '-1', token_pass: null }, WINDOW_LABELS), null)

// 属性检查：5h/月百分比恒在 [0,100]，且随已用单调不减、随剩余单调不增
let propertyOk = true
let prevFive = -1
let prevMonth = -1
for (let used = 0; used <= 8.01; used += 0.37) {
  const remaining = Math.max(0, 20 - used * 2.5)
  const parsed = parseVercelAiGatewayUsage({
    balance: '1',
    token_pass: {
      remaining: String(remaining), resets_at: null,
      window: { limit: '4.00', used: String(used), started_at: null, resets_at: null },
    },
  }, WINDOW_LABELS)
  const five = parsed.windows[0].usedPercent
  const month = parsed.windows[1].usedPercent
  if (five < 0 || five > 100 || month < 0 || month > 100) propertyOk = false
  if (five < prevFive || month < prevMonth) propertyOk = false
  prevFive = five
  prevMonth = month
}
check('属性：百分比恒在 [0,100] 且单调', propertyOk, true)

// 登记一致性：订阅集合/身份表/凭据目录/客户端服务名
check('订阅集合含 vercel-ai-gateway', /SUBSCRIPTION_PROVIDERS = \[[^\]]*'vercel-ai-gateway'/.test(constantsSrc), true)
check('身份表订阅源为 vercel-ai-gateway', constantsSrc.includes("'vercel-ai-gateway': { account: 'vercel-ai-gateway', subscription: 'vercel-ai-gateway'"), true)
check('凭据目录 mode 为 subscription', /id: 'vercel-ai-gateway',\s+label: 'Vercel AI Gateway',\s+mode: 'subscription'/.test(constantsSrc), true)
check('客户端服务名含 Vercel AI Gateway', clientSrc.includes("provider === 'vercel-ai-gateway') return 'Vercel AI Gateway'"), true)
check('旧余额适配器已删除（无死代码）', hostSrc.includes("balanceAPI: 'https://ai-gateway.vercel.sh/v1/credits'"), false)

console.log('\n' + pass + ' passed, ' + fail + ' failed')
process.exit(fail === 0 ? 0 : 1)
