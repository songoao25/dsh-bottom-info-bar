// WorkBuddy 积分制服务商不得套用 DeepSeek 官方裸模型价目。
// 现象：WorkBuddy 的模型名与官方同名时，会被当作官方按 token 人民币计价，
// 从而混进 DeepSeek 账号的「今日已用」；其余未登记的模型则未计价。
// 规则：workbuddy / workbuddy-global 只能走带 provider 作用域的价目（或服务商自报金额），
// 不得回落到裸模型键；官方与其它依赖裸键的第三方不受影响。
import { createAccounting } from '../src/accounting.js'

let failures = 0
function check(name, cond, detail) {
  if (cond) console.log('PASS  ' + name)
  else { failures += 1; console.log('FAIL  ' + name + (detail === undefined ? '' : ' — ' + detail)) }
}

const a = createAccounting()
const r = (extra) => Object.assign({
  provider: 'workbuddy', model: 'deepseek-v4-pro',
  ts: Date.parse('2026-12-18T12:25:00+08:00'),
  input: 1e6, cacheRead: 0, cacheWrite: 0, output: 0,
}, extra || {})

check('WorkBuddy 国内区 deepseek-v4-pro 不再套用裸键官方价',
  a.pricingEntryFor('workbuddy', 'deepseek-v4-pro', 'CNY') === null,
  JSON.stringify(a.pricingEntryFor('workbuddy', 'deepseek-v4-pro', 'CNY')))
check('WorkBuddy 国际区 deepseek-v4-pro 同样不算',
  a.pricingEntryFor('workbuddy-global', 'deepseek-v4-pro', 'CNY') === null)
check('WorkBuddy 协议派生 id 同样不套裸键', a.pricingEntryFor('workbuddy-openai', 'deepseek-v4-pro', 'CNY') === null && a.pricingEntryFor('workbuddy-global-responses', 'deepseek-v4-pro', 'CNY') === null)
check('未上报金额时 costOf 返回 null（记为未计价，不是 0）', a.costOf(r()) === null)
check('DeepSeek 官方价位仍正常：deepseek-account 的 deepseek-v4-pro 按 Pro 空闲价',
  a.costOf({ provider: 'deepseek-account', model: 'deepseek-v4-pro', ts: r().ts, input: 1e6, cacheRead: 0, cacheWrite: 0, output: 0 }) === 4.5,
  String(a.costOf({ provider: 'deepseek-account', model: 'deepseek-v4-pro', ts: r().ts, input: 1e6, cacheRead: 0, cacheWrite: 0, output: 0 })))
check('DeepSeek 官方价位仍正常：deepseek-flash 空闲价',
  a.costOf({ provider: 'deepseek-account', model: 'deepseek-flash', ts: r().ts, input: 1e6, cacheRead: 0, cacheWrite: 0, output: 0 }) === 1)
check('第三方转发裸键回落未被误伤：zhipu/glm-4.5-air 仍按裸键计价',
  a.costOf({ provider: 'zhipu', model: 'glm-4.5-air', ts: r().ts, input: 1e6, cacheRead: 0, cacheWrite: 0, output: 0 }) === 0.8)
check('远程目录若显式给出 WorkBuddy 作用域价目，仍可使用（不是硬禁）', (() => {
  a.setRemotePricingEntries({ 'workbuddy:deepseek-v4-pro': { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 1, inputCacheMiss: 2, output: 3 } } })
  return a.costOf(r({ input: 1e6 })) === 2
})())

// 复核补充：退役承接（entry.successor）原先还有一处无条件裸键回落，也要挡住。
check('WorkBuddy 作用域旧条目退役承接时，不得回落到官方裸模型键', (() => {
  const b = createAccounting()
  const oldEntry = { currency: 'CNY', mode: 'flat', retired: true, retiredAt: '2026-01-01', successor: 'deepseek-v4-pro',
    price: { inputCacheHit: 100, inputCacheMiss: 200, output: 300 } }
  b.setRemotePricingEntries({ 'workbuddy:old-model': oldEntry })
  // 不能拿到 DeepSeek 官方 deepseek-v4-pro 的 4.5 元空闲价；仍用 WorkBuddy 作用域旧条目自身价目。
  return b.costOf(r({ model: 'old-model', provider: 'workbuddy', input: 1e6 })) !== 4.5
    && b.pricingEntryFor('workbuddy', 'old-model') === oldEntry
})())
check('WorkBuddy 作用域旧条目退役后，承接方也有作用域价时正常使用', (() => {
  const b = createAccounting()
  const newEntry = { currency: 'CNY', mode: 'flat', price: { inputCacheHit: 1, inputCacheMiss: 2, output: 3 } }
  b.setRemotePricingEntries({
    'workbuddy:old-model': { currency: 'CNY', mode: 'flat', retired: true, retiredAt: '2026-01-01', successor: 'new-model',
      price: { inputCacheHit: 100, inputCacheMiss: 200, output: 300 } },
    'workbuddy:new-model': newEntry,
  })
  return b.pricingEntryFor('workbuddy', 'old-model') === newEntry
})())

console.log(failures === 0 ? '\n结果：全部 PASS' : '\n结果：' + failures + ' 项 FAIL')
process.exit(failures === 0 ? 0 : 1)
