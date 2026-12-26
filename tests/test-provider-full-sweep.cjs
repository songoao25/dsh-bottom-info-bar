// 2026-12-19 全量清仓新增订阅源解析测试：ZenMux / NanoGPT / Synthetic /
// Ollama Cloud / 通用网关（New API·One API·Sub2API）+ MiniMax M Plan 新形态
// + Kimi 月窗口 + B 档识别登记。字段口径对齐各家官方文档原文。
// 用法：node tests/test-provider-full-sweep.cjs
const fs = require('fs')

const hostSrc = fs.readFileSync(__dirname + '/../src/host.js', 'utf8')
const constantsSrc = fs.readFileSync(__dirname + '/../src/constants.js', 'utf8')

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

const WINDOW_LABELS = { five_hour: '5 小时', daily: '日', seven_day: '周', monthly: '月' }
const parseFiniteNonNegativeAmount = extractFn('parseFiniteNonNegativeAmount')
const parsePercent = extractFn('parsePercent')
const normalizeResetAt = extractFn('normalizeResetAt')
const fractionToUsedPercent = extractFn('fractionToUsedPercent')
const usedRatioPercent = extractFn('usedRatioPercent')
const parseZenMuxUsage = extractFn('parseZenMuxUsage')
const parseNanoGptUsage = extractFn('parseNanoGptUsage')
const parseSyntheticUsage = extractFn('parseSyntheticUsage')
const parseOllamaCloudUsage = extractFn('parseOllamaCloudUsage')
const parseSub2ApiUsage = extractFn('parseSub2ApiUsage')
const parseNewApiTokenUsage = extractFn('parseNewApiTokenUsage')
const parseNewApiBillingUsage = extractFn('parseNewApiBillingUsage')
const normalizeGatewayBaseUrl = extractFn('normalizeGatewayBaseUrl')
const minimaxNumericField = extractFn('minimaxNumericField')
const minimaxRemainingPercent = extractFn('minimaxRemainingPercent')
const minimaxRemainingFromEntry = extractFn('minimaxRemainingFromEntry')
const minimaxAggregateRemainingPercents = extractFn('minimaxAggregateRemainingPercents')
const zaiLimitNumber = extractFn('zaiLimitNumber')
const kimiWindowKeyFromMinutes = extractFn('kimiWindowKeyFromMinutes')
const kimiWindowFromDetail = extractFn('kimiWindowFromDetail')
const kimiUsageWindowKey = extractFn('kimiUsageWindowKey')
const parseKimiCodingUsages = extractFn('parseKimiCodingUsages')
const parseFireworksNexusUsage = extractFn('parseFireworksNexusUsage')
const MISTRAL_PLAN_NAMES = { FREE: 'Mistral Free', INDIVIDUAL: 'Mistral Individual', EDU: 'Mistral EDU', TEAM: 'Mistral Team' }
const parseMistralUsage = extractFn('parseMistralUsage')
const parseAtlasCloudBalance = extractFn('parseAtlasCloudBalance')
const parseMorphUsage = extractFn('parseMorphUsage')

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

// ---------- ZenMux 官方文档示例形态 ----------
const zenmux = parseZenMuxUsage({
  success: true,
  data: {
    plan: { tier: 'ultra', amount_usd: 200, interval: 'month', expires_at: '2026-04-12T08:26:56.000Z' },
    currency: 'usd',
    quota_5_hour: { usage_percentage: 0.0715, resets_at: '2026-03-24T08:35:09.000Z', remaining_resets: 1, max_flows: 800, used_flows: 57.2 },
    quota_7_day: { usage_percentage: 0.0673, resets_at: '2026-03-26T02:15:05.000Z', max_flows: 6182, used_flows: 416.11 },
    quota_monthly: { max_flows: 34560, max_value_usd: 1134.33 },
  },
}, WINDOW_LABELS)
check('ZenMux 双窗口分数转百分比', windowsOf(zenmux), [['five_hour', 7], ['seven_day', 7]])
check('ZenMux 套餐名带 tier', zenmux.plan, 'ZenMux ultra')
check('ZenMux 月窗只有上限不编已用', zenmux.windows.some((w) => w.key === 'monthly'), false)
const zenmuxFree = parseZenMuxUsage({
  data: {
    plan: { tier: 'free', expires_at: null },
    quota_5_hour: { usage_percentage: 0, resets_at: null, max_flows: 0 },
    quota_7_day: { usage_percentage: 0, resets_at: null, max_flows: 0 },
  },
}, WINDOW_LABELS)
check('ZenMux free 无窗口走 noPlan', [zenmuxFree.windows.length, zenmuxFree.noPlan], [0, true])
check('ZenMux 垃圾响应 null', parseZenMuxUsage({ hello: 1 }, WINDOW_LABELS), null)

// ---------- NanoGPT ----------
const nanogpt = parseNanoGptUsage({
  active: true, state: 'active',
  weeklyInputTokens: { percentUsed: 0.42, resetAt: 1798000000000 },
  dailyInputTokens: { percentUsed: 0.9, resetAt: 1797900000000 },
  period: { currentPeriodEnd: '2027-01-01T00:00:00Z' },
}, WINDOW_LABELS)
check('NanoGPT 周窗口（日窗口不硬塞）', windowsOf(nanogpt), [['seven_day', 42]])
check('NanoGPT degraded 返回 null 保留旧快照', parseNanoGptUsage({ active: true, degraded: true, weeklyInputTokens: null }, WINDOW_LABELS), null)
const nanogptInactive = parseNanoGptUsage({ active: false, state: 'inactive', weeklyInputTokens: null }, WINDOW_LABELS)
check('NanoGPT inactive 走 noPlan', [nanogptInactive.windows.length, nanogptInactive.noPlan], [0, true])
check('NanoGPT percentUsed 超 1 截断 100', windowsOf(parseNanoGptUsage({
  active: true, state: 'active', weeklyInputTokens: { percentUsed: 1.35, resetAt: 1798000000000 },
}, WINDOW_LABELS)), [['seven_day', 100]])

// ---------- Synthetic 官方示例形态 ----------
check('Synthetic 官方示例', windowsOf(parseSyntheticUsage({
  subscription: { limit: 135, requests: 27, renewsAt: '2026-12-26T14:36:14.288Z' },
}, WINDOW_LABELS)), [['seven_day', 20]])
check('Synthetic 无订阅字段 null', parseSyntheticUsage({}, WINDOW_LABELS), null)
check('Synthetic limit=0 不伪造', parseSyntheticUsage({ subscription: { limit: 0, requests: 0 } }, WINDOW_LABELS), null)

// ---------- Ollama Cloud ----------
check('Ollama 旧套餐 session/weekly 剩余转已用', windowsOf(parseOllamaCloudUsage({
  included: {
    session: { remaining_percent: 75, resets_at: '2026-12-19T18:00:00Z' },
    weekly: { remaining_percent: 40, resets_at: '2026-12-25T00:00:00Z' },
  },
  purchased: {},
}, WINDOW_LABELS)), [['five_hour', 25], ['seven_day', 60]])
check('Ollama 新套餐月度 credits', windowsOf(parseOllamaCloudUsage({
  included: { balance_usd: 45, allowance_usd: 60, period: { from: '2026-12-01T00:00:00Z', until: '2027-01-01T00:00:00Z' } },
  purchased: { balance_usd: 10 },
}, WINDOW_LABELS)), [['monthly', 25]])
check('Ollama 空 included null', parseOllamaCloudUsage({ included: {}, purchased: {} }, WINDOW_LABELS), null)

// ---------- 通用网关 Sub2API ----------
const sub2 = parseSub2ApiUsage({
  isValid: true, planName: 'Pro', mode: 'quota_limited',
  rate_limits: [
    { window: '5h', limit: 100, used: 30, remaining: 70, reset_at: '2026-12-19T18:00:00Z' },
    { window: '1d', limit: 300, used: 90, remaining: 210, reset_at: '2026-12-20T00:00:00Z' },
    { window: '7d', limit: 1000, used: 250, remaining: 750, reset_at: '2026-12-25T00:00:00Z' },
  ],
}, WINDOW_LABELS)
check('Sub2API rate_limits 5h/7d（1d 跳过）', windowsOf(sub2), [['five_hour', 30], ['seven_day', 25]])
check('Sub2API 套餐名', sub2.plan, 'Pro')
const sub2Sub = parseSub2ApiUsage({
  isValid: true, planName: 'Team',
  subscription: {
    daily_usage_usd: 5, daily_limit_usd: 50,
    weekly_usage_usd: 120, weekly_limit_usd: 200, weekly_window_start: '2026-12-15T00:00:00Z',
    monthly_usage_usd: 300, monthly_limit_usd: 600, monthly_window_start: '2026-12-01T00:00:00Z',
  },
}, WINDOW_LABELS)
check('Sub2API 订阅周/月窗口', windowsOf(sub2Sub), [['seven_day', 60], ['monthly', 50]])
check('Sub2API 周重置 = window_start + 7d', sub2Sub.windows[0].resetsAt, Date.parse('2026-12-22T00:00:00Z'))
check('Sub2API quota 额度池', windowsOf(parseSub2ApiUsage({
  isValid: true, quota: { limit: 500, used: 125 },
}, WINDOW_LABELS)), [['monthly', 25]])
check('Sub2API 垃圾响应 null', parseSub2ApiUsage({ foo: 'bar' }, WINDOW_LABELS), null)

// ---------- 通用网关 New API ----------
check('New API token 额度池', windowsOf(parseNewApiTokenUsage({
  code: true,
  data: { object: 'token_usage', name: 'packy', total_granted: 500000, total_used: 125000, total_available: 375000, unlimited_quota: false, expires_at: 1799000000 },
}, WINDOW_LABELS)), [['monthly', 25]])
const unlimited = parseNewApiTokenUsage({ data: { unlimited_quota: true, total_granted: 0, total_used: 10 } }, WINDOW_LABELS)
check('New API 无限额度不编百分比', [unlimited.windows.length, unlimited.unlimited], [0, true])
check('New API 计费兼容 cents 换算', windowsOf(parseNewApiBillingUsage(
  { hard_limit_usd: 100 }, { total_usage: 2500 }, WINDOW_LABELS)), [['monthly', 25]])
check('网关地址归一化剥 /v1 与尾斜杠', normalizeGatewayBaseUrl('https://www.packyapi.com/v1/'), 'https://www.packyapi.com')
check('网关地址保留子路径', normalizeGatewayBaseUrl('https://example.com/gateway/v1'), 'https://example.com/gateway')
check('网关地址拒绝内嵌凭据', normalizeGatewayBaseUrl('https://user:pass@example.com'), null)
check('网关地址拒绝非 http', normalizeGatewayBaseUrl('ftp://example.com'), null)
check('网关地址拒绝垃圾', normalizeGatewayBaseUrl('not a url'), null)

// ---------- MiniMax M Plan 新形态 ----------
const minimaxNew = minimaxAggregateRemainingPercents([{
  model_name: 'general',
  current_interval_used_percent: '8%', current_interval_total_percent: '100%', current_interval_status: 1,
  end_time: 1797900000000,
  current_weekly_used_percent: '30%', current_weekly_status: 1, weekly_end_time: 1798400000000,
}])
check('MiniMax 新形态已用百分比字符串反推剩余', [minimaxNew.fiveHourRemaining, minimaxNew.weeklyRemaining], [92, 70])
const minimaxExhausted = minimaxAggregateRemainingPercents([{
  current_interval_used_percent: '99%', current_interval_status: 2, end_time: 1797900000000,
  current_weekly_used_percent: '10%', current_weekly_status: 3, weekly_end_time: 1798400000000,
}])
check('MiniMax status=2 用尽 / status=3 无限制跳过', [minimaxExhausted.fiveHourRemaining, minimaxExhausted.weeklyRemaining], [0, null])
const minimaxOld = minimaxAggregateRemainingPercents([{
  current_interval_remaining_percent: 80, end_time: 1797900000000,
  current_weekly_remaining_percent: 55, weekly_end_time: 1798400000000,
}])
check('MiniMax 旧形态剩余百分比不变', [minimaxOld.fiveHourRemaining, minimaxOld.weeklyRemaining], [80, 55])

// ---------- Kimi 月窗口 ----------
check('Kimi 月时长归月窗口', kimiWindowKeyFromMinutes(43200), 'monthly')
const kimiMonthly = parseKimiCodingUsages({
  limits: [{ window: { duration: 300 }, detail: { limit: '100', remaining: '60', resetTime: new Date(Date.now() + 3600000).toISOString() } }],
  usage: { limit: '1000', remaining: '250', resetTime: new Date(Date.now() + 20 * 24 * 3600000).toISOString() },
}, WINDOW_LABELS)
check('Kimi 新会员 5h + 月总额', windowsOf(kimiMonthly), [['five_hour', 40], ['monthly', 75]])
const kimiWeekly = parseKimiCodingUsages({
  usage: { limit: '1000', remaining: '250', resetTime: new Date(Date.now() + 3 * 24 * 3600000).toISOString() },
}, WINDOW_LABELS)
check('Kimi 老会员顶层 usage 仍是周窗口', windowsOf(kimiWeekly), [['seven_day', 75]])
// 2026-12-23 官方取消周限制后新结构（公开 issue 实测形态）：usages 三键
// used_ratio + 顶层 usage/limits 兼容残留固定 100/100，只认新结构。
const kimiFresh = parseKimiCodingUsages({
  usage: { limit: '100', remaining: '100', resetTime: '2026-12-27T03:34:42.542350Z' },
  limits: [{ window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' }, detail: { limit: '100', remaining: '100', resetTime: '2026-12-23T15:34:42.542350Z' } }],
  usages: {
    limit_5h: { used_ratio: 0.001, reset_time: '2026-12-23T15:34:41Z' },
    limit_month_total: { used_ratio: 0.4599, reset_time: '2027-01-01T00:00:00Z' },
    limit_month_code: { used_ratio: 0.4471, reset_time: '2027-01-01T00:00:00Z' },
  },
}, WINDOW_LABELS)
check('Kimi 新结构 5h + 月总额 + 月 Code（残留不渲染）', windowsOf(kimiFresh), [['five_hour', 0], ['monthly', 46], ['monthly', 45]])
check('Kimi 新结构无假周窗口', kimiFresh.windows.some((w) => w.key === 'seven_day'), false)
check('Kimi 月 Code 窗标签区分', kimiFresh.windows[2].label, '月 Code')
check('Kimi 新结构重置时间取 reset_time', kimiFresh.windows[1].resetsAt, Date.parse('2027-01-01T00:00:00Z'))
check('Kimi 新结构单月窗可读', windowsOf(parseKimiCodingUsages({
  usages: { limit_month_total: { used_ratio: 0.5, reset_time: '2027-01-01T00:00:00Z' } },
}, WINDOW_LABELS)), [['monthly', 50]])
check('Kimi used_ratio 超 1 截断 100', windowsOf(parseKimiCodingUsages({
  usages: { limit_5h: { used_ratio: 1.4, reset_time: null } },
}, WINDOW_LABELS)), [['five_hour', 100]])
check('Kimi 新结构 ratio 全坏且无旧字段返回 null', parseKimiCodingUsages({
  usages: { limit_5h: { used_ratio: -0.2 }, limit_month_total: {} },
}, WINDOW_LABELS), null)
let kimiPropertyOk = true
let kimiPrev = -1
for (let r = 0; r <= 2.01; r += 0.07) {
  const parsed = parseKimiCodingUsages({ usages: { limit_month_total: { used_ratio: r } } }, WINDOW_LABELS)
  const pct = parsed && parsed.windows[0].usedPercent
  if (pct == null || pct < 0 || pct > 100 || pct < kimiPrev) kimiPropertyOk = false
  kimiPrev = pct
}
check('属性：Kimi used_ratio 百分比恒在 [0,100] 且单调', kimiPropertyOk, true)

// ---------- Fireworks Nexus（官方 Nexus CLI credit-standing 字段口径） ----------
const nexus = parseFireworksNexusUsage({
  monthly: { usedPercent: 42.4 },
  rollingWindow: { usedPercent: 87.6 },
  overageStatus: 'OVERAGE_STATUS_ACTIVE',
}, WINDOW_LABELS)
check('Nexus 5 小时滚动窗 + 月窗（0–100 口径四舍五入）', windowsOf(nexus), [['five_hour', 88], ['monthly', 42]])
check('Nexus 套餐名', nexus.plan, 'Fireworks Nexus')
check('Nexus 官方解析无重置时间不编造', nexus.windows.map((w) => w.resetsAt), [null, null])
check('Nexus 用尽截断 100', windowsOf(parseFireworksNexusUsage({
  monthly: { usedPercent: 130 }, rollingWindow: { usedPercent: 100 },
}, WINDOW_LABELS)), [['five_hour', 100], ['monthly', 100]])
check('Nexus 单窗可读只显示该窗', windowsOf(parseFireworksNexusUsage({
  monthly: { usedPercent: 10 }, rollingWindow: null,
}, WINDOW_LABELS)), [['monthly', 10]])
check('Nexus 双窗读不到返回 null 不显示假 0%', parseFireworksNexusUsage({
  monthly: { usedPercent: null }, rollingWindow: {},
}, WINDOW_LABELS), null)
check('Nexus 垃圾响应 null', parseFireworksNexusUsage({ hello: 1 }, WINDOW_LABELS), null)
check('Nexus 负数百分比不产生窗口', parseFireworksNexusUsage({
  monthly: { usedPercent: -5 },
}, WINDOW_LABELS), null)
let nexusPropertyOk = true
for (let p = -20; p <= 160; p += 3.7) {
  const parsed = parseFireworksNexusUsage({ monthly: { usedPercent: p } }, WINDOW_LABELS)
  if (p < 0) { if (parsed !== null) nexusPropertyOk = false }
  else if (!parsed || parsed.windows[0].usedPercent < 0 || parsed.windows[0].usedPercent > 100) nexusPropertyOk = false
}
check('属性：Nexus 百分比恒在 [0,100]、负数无窗口', nexusPropertyOk, true)

// ---------- Mistral Vibe（官方 Beta Billing 文档 + 官方 Vibe CLI 源码字段） ----------
const mistral = parseMistralUsage({
  vibe_budget: {
    currency: 'EUR', initial_budget: 255, payg_enabled: false, reset_at: '2027-01-01T00:00:00Z',
    usage_percentage: 42.5,
    windows: [
      { name: 'month', counts_for: 'customer', usage_percentage: 42.5, resets_at: '2027-01-01T00:00:00Z', amount: 255, used: 108.38 },
      { name: 'week', counts_for: 'user', usage_percentage: 63.2, resets_at: '2026-12-28T09:00:00Z', amount: 80, used: 50.56 },
      { name: '5h', counts_for: 'user', usage_percentage: 12.4, resets_at: null, amount: 30, used: 3.72 },
      { name: 'seat_month', counts_for: 'seat', usage_percentage: 99, resets_at: '2027-01-01T00:00:00Z', amount: 255, used: 252 },
    ],
  },
  api_budget: {
    currency: 'EUR', initial_budget: 25.5, payg_enabled: false, reset_at: '2027-01-01T00:00:00Z',
    usage_percentage: 14.14, windows: [],
  },
}, { plan_name: 'INDIVIDUAL', vibe_payg_enabled: false }, WINDOW_LABELS)
check('Mistral Vibe 5h/周/月三窗（seat_month 跳过）', windowsOf(mistral), [['five_hour', 12], ['seven_day', 63], ['monthly', 43]])
check('Mistral 套餐名按 plan_name 映射不编造档位', mistral.plan, 'Mistral Individual')
check('Mistral 5h 窗未开始重置不编造', mistral.windows[0].resetsAt, null)
check('Mistral API 池剩余进 balance 明细', [mistral.balance, mistral.balanceCurrency], [21.89, 'EUR'])
const mistralCountsFor = parseMistralUsage({
  vibe_budget: {
    initial_budget: 300, usage_percentage: 50, reset_at: '2027-01-01T00:00:00Z',
    windows: [
      { name: 'week', counts_for: 'customer', usage_percentage: 90, resets_at: '2026-12-28T09:00:00Z' },
      { name: 'week', counts_for: 'user', usage_percentage: 30, resets_at: '2026-12-28T09:00:00Z' },
    ],
  },
}, null, WINDOW_LABELS)
check('Mistral 同名多窗取用户自己 counts_for', windowsOf(mistralCountsFor), [['seven_day', 30]])
check('Mistral 无 subscription 套餐名兜底', mistralCountsFor.plan, 'Mistral Vibe')
check('Mistral windows 空走顶层月窗', windowsOf(parseMistralUsage({
  vibe_budget: { initial_budget: 300, usage_percentage: 25, reset_at: '2027-01-01T00:00:00Z', windows: [] },
}, { plan_name: 'TEAM' }, WINDOW_LABELS)), [['monthly', 25]])
const mistralApiOnly = parseMistralUsage({
  vibe_budget: { included: false, initial_budget: 0, usage_percentage: 0, reset_at: '2027-01-01T00:00:00Z', windows: [] },
  api_budget: { currency: 'USD', initial_budget: 50, usage_percentage: 40, reset_at: '2027-01-01T00:00:00Z', windows: [] },
}, { plan_name: 'INDIVIDUAL' }, WINDOW_LABELS)
check('Mistral 无 Vibe 额度时 API 池月窗主显', windowsOf(mistralApiOnly), [['monthly', 40]])
check('Mistral API 月窗主显不重复 balance', mistralApiOnly.balance, null)
const mistralFree = parseMistralUsage({
  vibe_budget: { included: false, initial_budget: 0, usage_percentage: 0, reset_at: '2027-01-01T00:00:00Z', windows: [] },
  api_budget: { initial_budget: 0, usage_percentage: 0, reset_at: '2027-01-01T00:00:00Z', windows: [] },
}, { plan_name: 'FREE' }, WINDOW_LABELS)
check('Mistral 双池无额度走 noPlan 不显示假 0%', [mistralFree.windows.length, mistralFree.noPlan, mistralFree.plan], [0, true, 'Mistral Free'])
check('Mistral 垃圾响应 null', parseMistralUsage({ hello: 1 }, null, WINDOW_LABELS), null)
check('Mistral 百分比超 100 截断', windowsOf(parseMistralUsage({
  vibe_budget: { initial_budget: 100, usage_percentage: 130, reset_at: null, windows: [] },
}, null, WINDOW_LABELS)), [['monthly', 100]])
let mistralPropertyOk = true
let mistralPrev = -1
for (let p = 0; p <= 160; p += 3.7) {
  const parsed = parseMistralUsage({ vibe_budget: { initial_budget: 100, usage_percentage: p, reset_at: null, windows: [] } }, null, WINDOW_LABELS)
  const pct = parsed && parsed.windows[0] && parsed.windows[0].usedPercent
  if (pct == null || pct < 0 || pct > 100 || pct < mistralPrev) mistralPropertyOk = false
  mistralPrev = pct
}
check('属性：Mistral 百分比恒在 [0,100] 且单调', mistralPropertyOk, true)

// ---------- Atlas Cloud 余额（官方 Billing Public API 示例字段） ----------
const atlas = parseAtlasCloudBalance({
  object: 'balance', scope: 'account',
  account: { id: 'acc_1', name: 'demo', type: 'personal' },
  available: { value: '125.500000', currency: 'usd' },
  cash: { value: '100.000000', currency: 'usd' },
  bonus: { value: '20.500000', currency: 'usd' },
  subscription_bonus: { value: '5.000000', currency: 'usd' },
  frozen: { value: '0.000000', currency: 'usd' },
  credit_grant: { status: 'none', granted: '0.000000', used: '0.000000', remaining_overdraft: '0.000000', overdrawn: false },
  request_id: 'req_1',
})
check('Atlas 官方示例 total=available', [atlas.currency, atlas.total], ['USD', 125.5])
check('Atlas granted=bonus+subscription_bonus', atlas.granted, 25.5)
check('Atlas toppedUp=cash', atlas.toppedUp, 100)
check('Atlas available 容忍 number', parseAtlasCloudBalance({ available: { value: 42.25, currency: 'usd' } }).total, 42.25)
check('Atlas 明细桶缺失按 0', (() => { const p = parseAtlasCloudBalance({ available: { value: '10.000000', currency: 'usd' } }); return [p.granted, p.toppedUp] })(), [0, 0])
check('Atlas available 缺失返回 null 保留旧快照', parseAtlasCloudBalance({ cash: { value: '1.000000', currency: 'usd' } }), null)
check('Atlas available 负数返回 null', parseAtlasCloudBalance({ available: { value: '-1.000000', currency: 'usd' } }), null)
check('Atlas available 异币种不冒充 USD 返回 null', parseAtlasCloudBalance({ available: { value: '10.000000', currency: 'cny' } }), null)
check('Atlas available 币种缺失返回 null', parseAtlasCloudBalance({ available: { value: '10.000000' } }), null)
check('Atlas 垃圾响应 null', parseAtlasCloudBalance({ hello: 1 }), null)
check('Atlas 明细桶异币种不计入 granted', parseAtlasCloudBalance({
  available: { value: '10.000000', currency: 'usd' },
  bonus: { value: '7.000000', currency: 'eur' },
  subscription_bonus: { value: '3.000000', currency: 'usd' },
}).granted, 3)
let atlasPropertyOk = true
let atlasPrevGranted = -1
for (let bonus = 0; bonus <= 100; bonus += 3.7) {
  const parsed = parseAtlasCloudBalance({
    available: { value: String(bonus + 50), currency: 'usd' },
    cash: { value: '50.000000', currency: 'usd' },
    bonus: { value: String(bonus), currency: 'usd' },
    subscription_bonus: { value: '2.500000', currency: 'usd' },
  })
  if (!parsed || parsed.total < 0 || parsed.granted < 0 || parsed.toppedUp < 0) atlasPropertyOk = false
  else if (parsed.granted < atlasPrevGranted) atlasPropertyOk = false
  else atlasPrevGranted = parsed.granted
}
check('属性：Atlas 金额恒 ≥0 且 granted 随 bonus 单调不减', atlasPropertyOk, true)

// ---------- Morph Ultra 日额度（官方 account/usage 字段） ----------
const morph = parseMorphUsage({
  account: 'personal', currency: 'USD',
  start: '2026-12-26T00:00:00Z', end: '2026-12-27T00:00:00Z',
  total: { spend: 21, requests: 10, inputTokens: 1000, cachedInputTokens: 200, outputTokens: 300 },
  days: [], models: [],
  ultraDailyAllowance: { date: '2026-12-26', limit: 70, spent: 21, resetsAt: '2026-12-27T00:00:00Z' },
}, WINDOW_LABELS)
check('Morph 日窗口百分比 spent/limit', windowsOf(morph), [['daily', 30]])
check('Morph 套餐名', morph.plan, 'Morph Ultra')
check('Morph 剩余金额 limit-spent', [morph.balance, morph.balanceCurrency], [49, 'USD'])
check('Morph resetsAt 用官方值', morph.windows[0].resetsAt, Date.parse('2026-12-27T00:00:00Z'))
const morphOver = parseMorphUsage({ currency: 'USD', ultraDailyAllowance: { limit: 70, spent: 91, resetsAt: '2026-12-27T00:00:00Z' } }, WINDOW_LABELS)
check('Morph spent>limit 百分比钳 100 不溢出', windowsOf(morphOver), [['daily', 100]])
check('Morph spent>limit 剩余下限 0', morphOver.balance, 0)
const morphNoPlan = parseMorphUsage({ currency: 'USD', ultraDailyAllowance: null }, WINDOW_LABELS)
check('Morph allowance=null 走 noPlan 不显示假 0%', [morphNoPlan.windows.length, morphNoPlan.noPlan], [0, true])
check('Morph limit=0 返回 null 保留旧快照', parseMorphUsage({ currency: 'USD', ultraDailyAllowance: { limit: 0, spent: 0 } }, WINDOW_LABELS), null)
check('Morph limit 缺失返回 null', parseMorphUsage({ currency: 'USD', ultraDailyAllowance: { spent: 1 } }, WINDOW_LABELS), null)
check('Morph limit 非数字返回 null', parseMorphUsage({ currency: 'USD', ultraDailyAllowance: { limit: 'abc', spent: 1 } }, WINDOW_LABELS), null)
check('Morph spent 缺失返回 null', parseMorphUsage({ currency: 'USD', ultraDailyAllowance: { limit: 70 } }, WINDOW_LABELS), null)
check('Morph spent 负数返回 null', parseMorphUsage({ currency: 'USD', ultraDailyAllowance: { limit: 70, spent: -1 } }, WINDOW_LABELS), null)
check('Morph spent 非数字返回 null', parseMorphUsage({ currency: 'USD', ultraDailyAllowance: { limit: 70, spent: 'x' } }, WINDOW_LABELS), null)
check('Morph 异币种不冒充 USD 返回 null', parseMorphUsage({ currency: 'CNY', ultraDailyAllowance: { limit: 70, spent: 7 } }, WINDOW_LABELS), null)
check('Morph currency 缺失返回 null', parseMorphUsage({ ultraDailyAllowance: { limit: 70, spent: 7 } }, WINDOW_LABELS), null)
check('Morph allowance 字段缺失返回 null', parseMorphUsage({ currency: 'USD' }, WINDOW_LABELS), null)
check('Morph 垃圾响应 null', parseMorphUsage({ hello: 1 }, WINDOW_LABELS), null)
check('Morph resetsAt 缺失不编倒计时', parseMorphUsage({ currency: 'USD', ultraDailyAllowance: { limit: 70, spent: 7 } }, WINDOW_LABELS).windows[0].resetsAt, null)
let morphPropertyOk = true
let morphPrev = -1
for (let spent = 0; spent <= 200; spent += 3.7) {
  const parsed = parseMorphUsage({ currency: 'USD', ultraDailyAllowance: { limit: 70, spent: spent, resetsAt: '2026-12-27T00:00:00Z' } }, WINDOW_LABELS)
  const pct = parsed && parsed.windows[0] && parsed.windows[0].usedPercent
  if (pct == null || pct < 0 || pct > 100 || pct < morphPrev || parsed.balance < 0) morphPropertyOk = false
  else morphPrev = pct
}
check('属性：Morph 百分比恒在 [0,100] 且 spent 单调时不减、剩余恒 ≥0', morphPropertyOk, true)

// ---------- 登记一致性（constants 静态核对） ----------
for (const id of ['zenmux', 'nanogpt', 'synthetic', 'ollama-cloud', 'new-api', 'sub2api', 'packycode', 'qwen-token-plan-team', 'fireworks-nexus', 'nexus', 'mistral', 'morph', 'morphllm']) {
  check('订阅集合含 ' + id, constantsSrc.includes("'" + id + "'"), true)
}
for (const id of ['qianfan', 'xfyun-coding', 'sensenova-token-plan', 'jdcloud-token-plan', 'huaweicloud-maas', 'ctyun', 'youdao-zhiyun-token-plan', 'codebuddy', 'qoder-cn', 'cubence', 'rightcode', 'cursor', 'antigravity', 'devin', 'augment', 'jetbrains-ai', 'perplexity', 'kilo', 'venice', 'radius', 'meta', 'scnet', 'scnet-token-plan', 'longcat', 'modelscope', 'kwaikat', 'streamlake', 'opendesign', 'open-design', 'byteplus', 'byteplus-modelark']) {
  check('B 档身份登记含 ' + id, constantsSrc.includes("'" + id + "': { account:"), true)
}
for (const id of ['atlascloud', 'atlas-cloud']) {
  check('Atlas 身份登记含 ' + id + '（余额模式，不进订阅集合）',
    constantsSrc.includes("'" + id + "': { account: 'atlascloud', subscription: null, billing: null }"), true)
}
for (const ref of ['ZENMUX_MANAGEMENT_API_KEY', 'NANOGPT_API_KEY', 'SYNTHETIC_API_KEY', 'OLLAMA_API_KEY', 'CUSTOM_GATEWAY_BASE_URL', 'CUSTOM_GATEWAY_API_KEY', 'AI_GATEWAY_API_KEY', 'NEXUS_DSH_FIREWORKS_API_KEY', 'MISTRAL_API_KEY', 'ATLASCLOUD_API_KEY', 'MORPH_API_KEY']) {
  check('凭据目录含 ' + ref, constantsSrc.includes(ref), true)
}

// ---------- 属性检查：百分比恒在 [0,100] 且随已用单调不减 ----------
let propertyOk = true
for (let used = 0; used <= 200; used += 7) {
  const pct = usedRatioPercent(used, 100)
  if (pct == null || pct < 0 || pct > 100) propertyOk = false
  if (used > 0 && pct < usedRatioPercent(used - 7, 100)) propertyOk = false
}
for (let f = 0; f <= 2.01; f += 0.07) {
  const pct = fractionToUsedPercent(f)
  if (pct == null || pct < 0 || pct > 100) propertyOk = false
}
check('属性：百分比恒在 [0,100] 且单调', propertyOk, true)
check('属性：总量为 0 不产生百分比', usedRatioPercent(5, 0), null)
check('属性：负数不产生百分比', fractionToUsedPercent(-0.5), null)

console.log('\n' + pass + ' passed, ' + fail + ' failed')
process.exit(fail === 0 ? 0 : 1)
