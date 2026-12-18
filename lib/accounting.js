// Bottom Info Bar — 记账引擎（host 主线程与账本 worker 共用的唯一计价来源）
//
// 为什么单独成模块（issue #260）：账本（node:sqlite）跑在 worker 线程里，主线程不再执行
// 任何同步 sqlite 调用；worker 内的旧数据迁移与未计价回填必须和主线程用同一套价目表、
// 峰谷日历、币种与账户映射，否则两边算出的金额会漂移。这里保持纯函数 + 一张可增量更新的
// PRICING 表：host 用 createAccounting() 得到自己的实例，worker 也各建一份，远程价目由
// host 通过 setRemotePricingEntries 同步给 worker。
import { PROVIDER_DEFAULT_CURRENCY, PROVIDER_IDENTITY, DISPLAY_CURRENCY_META, DISPLAY_CURRENCIES } from './constants.js'

const BEIJING_OFFSET_MS = 8 * 3600 * 1000

// ---------- 服务商账户映射（v1.6 分账核心）：DSH provider id → 账户键；未知返回 null ----------
// 账号映射只查 PROVIDER_IDENTITY（定义见 constants.js）：新增服务商加表行即可。
// 例外：dsh-model-sync 为多协议目录的新模型建的派生 provider 行（routeKey 形如
// `opencode-go-responses` / `opencode-go-openai`，后缀是协议 slug）不在静态表里。
// 只剥这四个协议 slug 且基底必须精确命中表行时才沿用基底身份，避免任意未知
// 服务商被误认；基底表行不存在则仍返回 null（保持未知语义）。
const DERIVED_PROTOCOL_SUFFIXES = ['-openai', '-anthropic', '-responses', '-google']
// 积分制第三方服务商：模型 id 可能与官方同名，但不适用于官方按 token 的人民币价目。
// WorkBuddy 按积分结算（workbuddy = 国内区，workbuddy-global = 国际区），它的
// deepseek-v4-pro 不能被裸键 'deepseek-v4-pro' 的官方价误算；没有服务商自报金额时记为未计价。
// 注意：其它第三方转发（如 zhipu 的 glm-*）仍依赖裸模型键，不能一刀切禁掉回落。
const NO_BARE_PRICING_PROVIDERS = new Set(['workbuddy', 'workbuddy-global'])
export function providerIdentityFor(pid) {
  if (!pid || typeof pid !== 'string') return null
  if (Object.hasOwn(PROVIDER_IDENTITY, pid)) return PROVIDER_IDENTITY[pid]
  for (const suffix of DERIVED_PROTOCOL_SUFFIXES) {
    if (pid.endsWith(suffix)) {
      const base = pid.slice(0, -suffix.length)
      if (Object.hasOwn(PROVIDER_IDENTITY, base)) return PROVIDER_IDENTITY[base]
    }
  }
  return null
}
export function accountForProvider(pid) {
  if (!pid) return null
  const meta = providerIdentityFor(pid)
  return meta ? meta.account : null
}

// DeepSeek 计费域作用域映射（issue #317 第二阶段）：同一模型名按账户结算币种走不同价目表
// （美元表与人民币表是两张独立价目，不是简单汇率换算——见 deepseek-usd: 条目注释）。
// 'deepseek' 与 'deepseek-official' 在 PROVIDER_IDENTITY 里同属 account 'deepseek'；
// 'deepseek-account'（DSH 桌面内置账号）刻意不在 PROVIDER_IDENTITY 里（见 host.js 的
// PLATFORM_BALANCE_PROVIDERS），此处单列。币种映射按 ISO 4217 通用（pricing-watch）：
// CNY（人民币）走裸键，其余币种走 deepseek-<小写币种>: 作用域；billingCurrency 非法或
// 缺失时原样返回，调用方不传币种即沿用既有行为（人民币价）。
export function pricingProviderFor(provider, billingCurrency) {
  if (typeof provider !== 'string' || provider.length === 0) return provider
  if (typeof billingCurrency !== 'string' || !/^[A-Z]{3}$/.test(billingCurrency) || billingCurrency === 'CNY') return provider
  if (accountForProvider(provider) === 'deepseek' || provider === 'deepseek-account') return 'deepseek-' + billingCurrency.toLowerCase()
  return provider
}

// ---------- 价目目录验证状态（pricing-watch）：内置表核对日 / stale 判定 / 假期覆盖 ----------
// 内置 DeepSeek 条目最后核对日：2026-11-27 与官方中英文价目页逐值核对一致。
// 远程目录无 meta 时 stale 判断回退到这一天（报告 §7.5）。
export const BUILTIN_PRICING_CHECKED_AT = '2026-11-27'
// 目录超过 7 天未验证即标 stale（报告 §7.5）
export const PRICING_STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000
export function isPricingStale(checkedAtMs, nowMs) {
  if (!Number.isFinite(checkedAtMs) || checkedAtMs <= 0) return true
  return nowMs - checkedAtMs > PRICING_STALE_AFTER_MS
}
// CHINESE_PUBLIC_HOLIDAYS 覆盖到的年份；补一年假期时与表同步改。
// pricing-watch 每轮从本表读最大年份写进目录 meta.holidaysThrough。
export const HOLIDAYS_THROUGH_YEAR = 2027

// 桶/索引的键都来自落盘记录（账户、币种、会话 ID）。JSON.parse 产生的 __proto__ 自有属性无害，
// 但 obj[key]= 赋值会触发原型污染——统一过一道键名护栏。
export function safeMapKey(value) {
  const str = String(value)
  return str === '__proto__' || str === 'constructor' || str === 'prototype' ? '_' + str : str
}

// ---------- 北京时间峰谷判定（纯函数，host 与 worker 共用）----------
// DeepSeek 自 2026-08-23 00:00（北京时间）起，周六、周日全天按空闲价计费。
// 以生效时刻为界，保留此前周末请求原有的峰谷结算规则，供未冻结的旧记录回算使用。
const WEEKEND_OFFPEAK_EFFECTIVE_AT = Date.UTC(2026, 7, 22, 16, 0, 0);
// Official holiday leave ranges (including adjacent leave days, not make-up workdays).
// https://www.gov.cn/zhengce/content/202511/content_7047090.htm
// 2027: 国务院办公厅关于2027年部分节假日安排的通知（国办发明电〔2026〕10号，2026-11-05）。
// Update this calendar after each year's State Council notice; unknown years
// retain the weekday/weekend rule rather than guessing lunar holiday dates.
const CHINESE_PUBLIC_HOLIDAYS = {
  2026: [['01-01', '01-03'], ['02-15', '02-23'], ['04-04', '04-06'],
    ['05-01', '05-05'], ['06-19', '06-21'], ['09-25', '09-27'], ['10-01', '10-07']],
  2027: [['01-01', '01-03'], ['02-05', '02-13'], ['04-03', '04-05'],
    ['05-01', '05-05'], ['06-09', '06-09'], ['09-15', '09-15'], ['10-01', '10-07']],
};
function isChinesePublicHoliday(nowMs) {
  const d = new Date(nowMs + BEIJING_OFFSET_MS);
  const ranges = CHINESE_PUBLIC_HOLIDAYS[d.getUTCFullYear()] || [];
  const key = String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  return ranges.some(function (range) { return key >= range[0] && key <= range[1]; });
}
function beijingMinutes(nowMs) {
  const d = new Date(nowMs + BEIJING_OFFSET_MS);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}
export function currentPeriod(nowMs) {
  const d = new Date(nowMs + BEIJING_OFFSET_MS);
  const weekend = d.getUTCDay() === 0 || d.getUTCDay() === 6;
  if (nowMs >= WEEKEND_OFFPEAK_EFFECTIVE_AT && (weekend || isChinesePublicHoliday(nowMs))) return 'offpeak';
  const m = beijingMinutes(nowMs);
  return (m >= 9 * 60 && m < 12 * 60) || (m >= 14 * 60 && m < 18 * 60) ? 'peak' : 'offpeak';
}


// ---------- 内置价目表：唯一来源；远程目录只做增量合并 ----------
// 只有官方已生效的价目才进 PRICING；预测性路由不得改变计费。
export const BUILTIN_PRICING = {
  // Ark official pricing, verified 2026-10-29: https://www.volcengine.com/docs/ark/model-pricing
  // Request completion time determines the Beijing workday period; storage charges excluded.
  'volcengine-ark:deepseek-v4-1-flash-economy-261017': {
    currency: 'CNY', mode: 'peak-valley',
    peak: { inputCacheHit: 0.032, inputCacheMiss: 1.6, output: 6.4 },
    offpeak: { inputCacheHit: 0.016, inputCacheMiss: 0.8, output: 3.2 },
  },
  'volcengine-ark:deepseek-v4-1-flash-261017': {
    currency: 'CNY', mode: 'peak-valley',
    peak: { inputCacheHit: 0.04, inputCacheMiss: 2, output: 8 },
    offpeak: { inputCacheHit: 0.02, inputCacheMiss: 1, output: 4 },
  },
  // DeepSeek 官方模型 & 价格页：deepseek-flash = DeepSeek-V4.1-Flash。
  // CNY/百万 tokens；工作日北京时间 09:00–12:00、14:00–18:00 为高峰，其余为空闲。
  'deepseek-flash': {
    currency: 'CNY', mode: 'peak-valley',
    peak:   { inputCacheHit: 0.04, inputCacheMiss: 2.0, output: 8.0 },
    offpeak:{ inputCacheHit: 0.02, inputCacheMiss: 1.0, output: 4.0 },
  },
  'deepseek-v4-flash': {
    currency: 'CNY', mode: 'peak-valley',
    peak:   { inputCacheHit: 0.04, inputCacheMiss: 2.0, output: 8.0 },
    offpeak:{ inputCacheHit: 0.02, inputCacheMiss: 1.0, output: 4.0 },
  },
  // 官方说明：此旧模型名仍暂时接受，但已下线，请求由 V4.1 Flash 提供服务并按 Flash 价格计费。
  'deepseek-v4-flash-vision-exp': {
    currency: 'CNY', mode: 'peak-valley',
    peak:   { inputCacheHit: 0.04, inputCacheMiss: 2.0, output: 8.0 },
    offpeak:{ inputCacheHit: 0.02, inputCacheMiss: 1.0, output: 4.0 },
  },
  'deepseek-v4-pro': {
    currency: 'CNY', mode: 'peak-valley',
    peak:   { inputCacheHit: 0.30, inputCacheMiss: 9.0, output: 27.0 },
    offpeak:{ inputCacheHit: 0.15, inputCacheMiss: 4.5, output: 13.5 },
  },
  // ---------- DeepSeek 美元计费域（issue #317 第二阶段；官方英文价目页，2026-11-26 核对） ----------
  // 来源：https://api-docs.deepseek.com/quick_start/pricing（USD/百万 tokens）。
  // 美元表与人民币表是两张独立价目、不是简单汇率换算：Flash 两档与美元×6.67 分毫不差，
  // v4-pro 人民币价比美元×6.67 高约 2%（如未命中 $1.32→¥9.0，汇率换算应为 ¥8.80），
  // 所以美元账户必须按美元表计价、不能拿人民币价折算。峰谷窗口与人民币表完全一致
  // （UTC 周一至周五 01:00–04:00、06:00–10:00 ＝ 北京时间 09:00–12:00、14:00–18:00，
  // 空闲价为高峰价一半，周末与中国法定节假日全天空闲）。
  // 作用域键遵循 Kimi 先例（moonshotai-cn:kimi-*）：账户结算币种为 USD 时，
  // host 按余额快照把 deepseek 系 provider 映射到 deepseek-usd 作用域（见 pricingProviderFor）。
  'deepseek-usd:deepseek-flash': {
    currency: 'USD', mode: 'peak-valley',
    peak:   { inputCacheHit: 0.006, inputCacheMiss: 0.30, output: 1.20 },
    offpeak:{ inputCacheHit: 0.003, inputCacheMiss: 0.15, output: 0.60 },
  },
  'deepseek-usd:deepseek-v4-pro': {
    currency: 'USD', mode: 'peak-valley',
    peak:   { inputCacheHit: 0.044, inputCacheMiss: 1.32, output: 3.96 },
    offpeak:{ inputCacheHit: 0.022, inputCacheMiss: 0.66, output: 1.98 },
  },
  // deepseek-chat：2026-11-26 核对时已不在官方中英文价目页上（仅剩 flash 与 v4-pro），
  // 但 DSH 侧仍可能以该模型名发起调用；本条目为兼容保留（最后已知官方价，flat），
  // 退役日 2026-07-24（Change Log 2026-04-24 条目）。新记录按承接模型 Flash 计价
  // （pricing-watch 决议 §10-4；官方：请求由 Flash 按 Flash 价提供服务），
  // 退役日之前的旧记录保留本价回填——分界见 pricingEntryFor 的 asOfMs 参数。
  'deepseek-chat': { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.5, inputCacheMiss: 2.0, output: 8.0 }, retired: true, retiredAt: '2026-07-24', successor: 'deepseek-flash' },
  'gpt-4o':        { currency: 'USD', mode: 'flat', price: { inputCacheHit: 1.25, inputCacheMiss: 2.5, output: 10.0 } },
  'gpt-4o-mini':   { currency: 'USD', mode: 'flat', price: { inputCacheHit: 0.15, inputCacheMiss: 0.15, output: 0.6 } },
  // ---------- 智谱 BigModel 官方按量价（CNY/百万 tokens；来源 open.bigmodel.cn/pricing，
  // 采集记录与全档分段备注见 docs/research/bigmodel-pricing-202608.md）----------
  // 分段模型主条目取基础档（输入≤32K 等），长上下文档暂不计入——影响与限制见体系审计报告。
  'glm-5.3':       { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 2,    inputCacheMiss: 8,   output: 28 } },
  // flash 存在"5折限时两周"双价：内置表取刊例价 0.8/0.23/2.8（保守）；
  // 远程目录按用户当前实扣配促销价（活动窗口约至 2026-09 初，详见 catalog/pricing.json notes）
  'glm-5.3-flash': { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.23, inputCacheMiss: 0.8, output: 2.8 } },
  'glm-5.2':       { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 2,    inputCacheMiss: 8,   output: 28 } },
  'glm-5.1':       { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 1.3,  inputCacheMiss: 6,   output: 24 } },
  'glm-5-turbo':   { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 1.2,  inputCacheMiss: 5,   output: 22 } },
  'glm-5v-turbo':  { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 1.2,  inputCacheMiss: 5,   output: 22 } },
  'glm-4.7':       { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.4,  inputCacheMiss: 2,   output: 8 } },
  'glm-4.5-air':   { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.16, inputCacheMiss: 0.8, output: 2 } },
  // ---------- 小米 MiMo 按量官方价（mimo.mi.com/docs/zh-CN/price/pay-as-you-go，2026-08-06 调价后 CNY；
  // 本机 pi-ai 目录里的 cost 字段是 USD 数字——严禁混用，详见体系审计报告）----------
  'mimo-v2-flash':  { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.02,  inputCacheMiss: 1,   output: 2 } },
  'mimo-v2-omni':   { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.02,  inputCacheMiss: 1,   output: 2 } },
  'mimo-v2-pro':    { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.025, inputCacheMiss: 3,   output: 6 } },
  'mimo-v2.5':      { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.02,  inputCacheMiss: 1,   output: 2 } },
  'mimo-v2.5-pro':  { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.025, inputCacheMiss: 3,   output: 6 } },
  // mimo-v2.5-pro-ultraspeed：官方仅美元口径、人民币数未独立确认 → 按"不臆测"暂不收录
  // ---------- 阶跃 StepFun 在售文本模型（platform.stepfun.com 定价详情；step-1/2/3 系已于 2026-07 下线）----------
  'step-3.7-flash': { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.27,  inputCacheMiss: 1.35, output: 8.1 } },
  'step-3.5-flash': { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.14,  inputCacheMiss: 0.7,  output: 2.1 } },
  // ---------- Kimi 国内站（provider=moonshotai-cn → api.moonshot.cn 计费 ¥）----------
  // 同型号在 api.moonshot.ai 国际站按 $ 另计：官方 USD 数字待采集后以 'moonshotai:kimi-*'
  // 作用域键收录；裸 kimi-* 键刻意留空，防止币种串档。
  'moonshotai-cn:kimi-k3':                 { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 2,    inputCacheMiss: 20,   output: 100 } },
  'moonshotai-cn:kimi-k2.5':               { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.7,  inputCacheMiss: 4,    output: 21 } },
  'moonshotai-cn:kimi-k2.6':               { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 1.1,  inputCacheMiss: 6.5,  output: 27 } },
  'moonshotai-cn:kimi-k2.7-code':          { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 1.3,  inputCacheMiss: 6.5,  output: 27 } },
  'moonshotai-cn:kimi-k2.7-code-highspeed':{ currency: 'CNY', mode: 'flat', price: { inputCacheHit: 2.6,  inputCacheMiss: 13,   output: 54 } },
  'moonshotai-cn:kimi-k2-0711-preview':    { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.15, inputCacheMiss: 0.6,  output: 2.5 } },
  'moonshotai-cn:kimi-k2-0905-preview':    { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.15, inputCacheMiss: 0.6,  output: 2.5 } },
  'moonshotai-cn:kimi-k2-thinking':        { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.15, inputCacheMiss: 0.6,  output: 2.5 } },
  'moonshotai-cn:kimi-k2-thinking-turbo':  { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.15, inputCacheMiss: 1.15, output: 8 } },
  'moonshotai-cn:kimi-k2-turbo-preview':   { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 0.6,  inputCacheMiss: 2.4,  output: 10 } },
};

// 每个调用方各持一份可变的价目副本：host 主线程用一份算金额，worker 用另一份做迁移/回填；
// 远程目录合并后由 host 把增量同步给 worker（见 ledger-client.setPricing）。
// ---------- 显示货币换算（issue #317，纯函数，只供显示层调用） ----------
// 账本永远不调这里：换算只发生在金额落屏那一刻，换算值绝不写回账本与导出。
// 枢纽 USD：先把原生币种折成美元，再折成目标币种。target='auto' 或目标与原生
// 相同 → 不换算（converted=false）。未知币种 / 非有限数 → 原样返回、不换算。
// 顶层导出（native.js 直接 import）；createAccounting 的返回值里同样挂一份。
export function convertMoney(value, fromCurrency, toCurrency) {
  const n = Number(value)
  if (!Number.isFinite(n)) return { value: value, currency: fromCurrency, converted: false }
  const from = DISPLAY_CURRENCY_META[fromCurrency]
  const to = DISPLAY_CURRENCY_META[toCurrency]
  if (!from || !to || toCurrency === 'auto' || fromCurrency === toCurrency) {
    return { value: n, currency: fromCurrency, converted: false }
  }
  const usd = fromCurrency === 'USD' ? n : n / from.perUsd
  const out = toCurrency === 'USD' ? usd : usd * to.perUsd
  return { value: Number.isFinite(out) ? out : n, currency: toCurrency, converted: Number.isFinite(out) }
}

// 显示货币归一（宽松版：客户端与 native 共用）：合法值原样返回，其余一律回 'auto'，
// 绝不抛错。host 的严格版（非法即拒收）在 host.js 里另写，与 quotaDisplayMode 同规。
export function normalizeDisplayCurrency(value) {
  return DISPLAY_CURRENCIES.indexOf(value) !== -1 ? value : 'auto'
}

// 退役条目的退役时刻（毫秒，UTC 零点）：retiredAt 必须是合法 YYYY-MM-DD，否则视为未退役。
function retiredAtMs(entry) {
  if (!entry || entry.retired !== true || typeof entry.retiredAt !== 'string') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(entry.retiredAt)
  if (!m) return null
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isFinite(ms) ? ms : null
}

export function createAccounting() {
  const PRICING = Object.assign(Object.create(null), BUILTIN_PRICING)

  // ---------- 价目查询 ----------
  // billingCurrency（可选）：调用方已知的账户结算币种。传了才改变作用域（DeepSeek 美元域），
  // 不传即沿用既有行为；record.currency（落盘时冻结的币种）同样经此参数传入，forecast 重算
  // 才不会把美元账户的历史记录按人民币价重算。
  function modelCurrency(provider, model, billingCurrency) {
    // 服务商作用域键优先：同名模型跨计费域时（Kimi 国内外、DeepSeek 双币种），币种必须跟作用域走
    if (typeof provider !== 'string' || provider.trim().length === 0
        || typeof model !== 'string' || model.trim().length === 0) return null;
    const entry = pricingEntryFor(provider, model, billingCurrency);
    if (entry && entry.currency) return entry.currency;
    if (Object.hasOwn(PROVIDER_DEFAULT_CURRENCY, provider)) return PROVIDER_DEFAULT_CURRENCY[provider];
    if (model && /^(gpt|o1|o3|claude|gemini|grok)/.test(model)) return 'USD';
    return 'CNY';
  }

  function pricingEntryFor(provider, model, billingCurrency, asOfMs) {
    const scopedKey = pricingProviderFor(provider, billingCurrency) + ':' + model;
    let entry = Object.hasOwn(PRICING, scopedKey) ? PRICING[scopedKey] : null;
    // 积分制服务商只能使用带 provider 作用域的价目（或 usage 自报金额），不得回落到裸模型键。
    const bareBase = DERIVED_PROTOCOL_SUFFIXES.reduce((pid, suffix) => pid.endsWith(suffix) ? pid.slice(0, -suffix.length) : pid, provider);
    const mayUseBarePrice = !NO_BARE_PRICING_PROVIDERS.has(provider) && !NO_BARE_PRICING_PROVIDERS.has(bareBase);
    if (!entry && mayUseBarePrice) {
      entry = Object.hasOwn(PRICING, model) ? PRICING[model] : null;
    }
    if (!entry || typeof entry !== 'object') return null;
    // 退役承接（pricing-watch §7.3-9 / §10-4）：asOfMs 在退役日之后的新记录按承接模型计价，
    // 退役日之前的旧记录保留本条目原价回填；不传 asOfMs 时按现在计（当前模型展示与新记录）。
    // 承接方本身也已退役时不跟进，避免链式解析。
    const retiredMs = retiredAtMs(entry);
    const asOf = Number.isFinite(asOfMs) ? asOfMs : Date.now();
    if (retiredMs !== null && asOf >= retiredMs && typeof entry.successor === 'string' && entry.successor.length > 0) {
      const succScopedKey = pricingProviderFor(provider, billingCurrency) + ':' + entry.successor;
      let succ = Object.hasOwn(PRICING, succScopedKey) ? PRICING[succScopedKey] : null;
      if (!succ && mayUseBarePrice) succ = Object.hasOwn(PRICING, entry.successor) ? PRICING[entry.successor] : null;
      if (succ && typeof succ === 'object' && retiredAtMs(succ) === null) return succ;
    }
    return entry;
  }

  // ---------- 花费计算 ----------
  function costOf(record, forceOffpeak, billingCurrency) {
    // v2 ledger records carry the charge as observed.  Use it for normal
    // reporting; only the "all-offpeak" forecast intentionally recalculates.
    if (!forceOffpeak && Number.isFinite(record.cost) && record.cost >= 0) return record.cost;
    // 未传 billingCurrency 时用记录冻结的币种定作用域（forecast 重算）；新记录落盘时
    // host 传余额快照的账户币种；两者都没有 → 既有默认（DeepSeek 人民币价）。
    // record.ts 决定退役承接分界：退役日之后的记录按承接模型计价，之前的保留原价。
    const entry = pricingEntryFor(record.provider, record.model, billingCurrency || record.currency, record.ts);
    if (!entry) return null;
    let p;
    if (entry.mode === 'peak-valley') {
      p = forceOffpeak ? entry.offpeak : entry[currentPeriod(record.ts)];
    } else {
      p = entry.price;
    }
    const missInput = record.input + record.cacheWrite;
    const cost = (missInput * p.inputCacheMiss + record.cacheRead * p.inputCacheHit + record.output * p.output) / 1e6;
    // 结果非有限（任一字段 NaN/Infinity/缺失）→ null；调用方统一 `c != null` 判空即排除，NaN 不会累加进任何汇总
    return Number.isFinite(cost) ? cost : null;
  }

  // 远程目录增量合并：返回本次新增/更新的键数。只改本实例的 PRICING 副本。
  function setRemotePricingEntries(entries) {
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return 0;
    let n = 0;
    for (const key of Object.keys(entries)) {
      PRICING[key] = entries[key];
      n++;
    }
    return n;
  }

  return {
    PRICING: PRICING,
    pricingProviderFor: pricingProviderFor,
    pricingEntryFor: pricingEntryFor,
    modelCurrency: modelCurrency,
    costOf: costOf,
    setRemotePricingEntries: setRemotePricingEntries,
    convertMoney: convertMoney,
    normalizeDisplayCurrency: normalizeDisplayCurrency,
  };
}
