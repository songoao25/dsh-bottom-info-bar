// 本机登录态与用户粘贴的会话：只读，不写回、不续期、不把凭据写进日志或错误信息。
// 解析函数保持纯函数，供测试直接调用。网络请求留在 host.js。
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

export function readJsonFile(filePath) {
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch (err) {
    return null
  }
}

export function readTextFile(filePath) {
  try { return readFileSync(filePath, 'utf8') } catch (err) { return null }
}

function sqliteText(value) {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object' && typeof value.length === 'number') {
    try { return Buffer.from(value).toString('utf8') } catch (err) { return null }
  }
  return null
}

// 只读打开 VS Code 系 state.vscdb，取 ItemTable 的一个键。打不开或没有这一行就返回 null。
export function readSqliteItem(dbPath, key) {
  if (!dbPath || !key || !existsSync(dbPath)) return null
  try {
    const sqlite = requireNodeSqlite()
    if (sqlite) {
      const db = new sqlite.DatabaseSync(dbPath, { readOnly: true })
      try {
        const row = db.prepare('SELECT value FROM ItemTable WHERE key = ? LIMIT 1').get(key)
        const text = row ? sqliteText(row.value) : null
        return text && text.length > 0 ? text.replace(/^"|"$/g, '') : null
      } finally {
        db.close()
      }
    }
  } catch (err) { /* 再试系统 sqlite3 */ }
  try {
    const out = execFileSync('sqlite3', ['-readonly', dbPath, "SELECT value FROM ItemTable WHERE key = '" + key.replace(/'/g, "''") + "' LIMIT 1;"], { encoding: 'utf8', timeout: 4000 })
    const text = String(out || '').trim().replace(/^"|"$/g, '')
    return text.length > 0 ? text : null
  } catch (err) {
    return null
  }
}

function requireNodeSqlite() {
  try {
    return process.getBuiltinModule ? process.getBuiltinModule('node:sqlite') : null
  } catch (err) {
    return null
  }
}

export function decodeJwtPayload(token) {
  if (typeof token !== 'string' || token.length === 0) return null
  const parts = token.split('.')
  if (parts.length < 2) return null
  let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
  while (b64.length % 4 !== 0) b64 += '='
  try {
    const payload = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'))
    return payload && typeof payload === 'object' ? payload : null
  } catch (err) {
    return null
  }
}

export function jwtExpired(token, nowMs, skewMs) {
  const payload = decodeJwtPayload(token)
  if (!payload || typeof payload.exp !== 'number') return false
  const skew = typeof skewMs === 'number' ? skewMs : 60000
  return payload.exp * 1000 <= (nowMs || Date.now()) + skew
}

export function cookieHeader(raw, cookieName) {
  if (typeof raw !== 'string') return null
  let text = raw.trim().replace(/^Cookie:\s*/i, '')
  if (text.length === 0) return null
  if (text.indexOf('=') < 0 && cookieName) return cookieName + '=' + text
  return text
}

export function cursorConfigHomes() {
  const homes = []
  const xdg = process.env.XDG_CONFIG_HOME
  if (typeof xdg === 'string' && xdg.startsWith('/')) homes.push(xdg)
  if (process.platform === 'darwin') homes.push(join(homedir(), 'Library', 'Application Support'))
  if (process.platform === 'win32' && process.env.APPDATA) homes.push(process.env.APPDATA)
  homes.push(join(homedir(), '.config'))
  return homes
}

export function readCursorAccessToken() {
  const override = process.env.DSH_BOTTOM_INFO_BAR_CURSOR_STATE
  const dbs = []
  if (typeof override === 'string' && override.length > 0) dbs.push(override)
  else {
    for (const home of cursorConfigHomes()) {
      dbs.push(join(home, 'Cursor', 'User', 'globalStorage', 'state.vscdb'))
    }
  }
  for (const db of dbs) {
    const token = readSqliteItem(db, 'cursorAuth/accessToken')
    if (token && token.indexOf('cursor-safe-storage:') !== 0 && token.split('.').length >= 2 && !jwtExpired(token)) return token
  }
  const authOverride = process.env.DSH_BOTTOM_INFO_BAR_CURSOR_AUTH
  const authFiles = []
  if (typeof authOverride === 'string' && authOverride.length > 0) authFiles.push(authOverride)
  else {
    for (const home of cursorConfigHomes()) authFiles.push(join(home, 'cursor', 'auth.json'))
  }
  for (const file of authFiles) {
    const auth = readJsonFile(file)
    const token = auth && typeof auth.accessToken === 'string' ? auth.accessToken : null
    if (token && token.split('.').length >= 2 && !jwtExpired(token)) return token
  }
  return null
}

// 仪表盘认 WorkosCursorSessionToken=<user id>%3A%3A<jwt>。已是 Cookie 头或已带 :: 的值原样使用。
export function cursorSessionCookie(raw) {
  if (typeof raw !== 'string' || raw.trim().length === 0) return null
  const text = raw.trim().replace(/^Cookie:\s*/i, '')
  if (text.indexOf('WorkosCursorSessionToken=') >= 0 || text.indexOf('=') >= 0) return text
  const token = text.indexOf('%3A%3A') >= 0 || text.indexOf('::') >= 0 ? text.replaceAll('::', '%3A%3A') : null
  if (token) return 'WorkosCursorSessionToken=' + token
  const payload = decodeJwtPayload(text)
  const sub = payload && typeof payload.sub === 'string' ? payload.sub : ''
  const userId = sub.split('|').pop()
  if (!userId) return null
  return 'WorkosCursorSessionToken=' + userId + '%3A%3A' + text
}

export function parseCursorUsageSummary(body) {
  if (!body || typeof body !== 'object') return null
  const plan = body.individualUsage && body.individualUsage.plan
  if (!plan || typeof plan !== 'object') return null
  let usedPercent = null
  if (typeof plan.totalPercentUsed === 'number' && Number.isFinite(plan.totalPercentUsed)) {
    usedPercent = Math.round(Math.max(0, Math.min(100, plan.totalPercentUsed)))
  } else if (typeof plan.used === 'number' && typeof plan.limit === 'number' && plan.limit > 0) {
    usedPercent = Math.round(Math.max(0, Math.min(100, (plan.used / plan.limit) * 100)))
  }
  if (usedPercent == null) return null
  const reset = typeof body.billingCycleEnd === 'string' ? Date.parse(body.billingCycleEnd) : NaN
  const membership = typeof body.membershipType === 'string' && body.membershipType ? body.membershipType : 'Cursor'
  return {
    plan: membership,
    windows: [{ key: 'monthly', label: '月', usedPercent: usedPercent, resetsAt: Number.isFinite(reset) ? reset : null }],
  }
}

function plaintextSecret(value) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (text.length === 0 || text.charAt(0) === '{' || text.indexOf('$wbEncrypted') === 0) return null
  return text
}

export function workbuddyAuthFiles(region) {
  const override = region === 'global'
    ? process.env.DSH_BOTTOM_INFO_BAR_WORKBUDDY_GLOBAL_AUTH
    : process.env.DSH_BOTTOM_INFO_BAR_WORKBUDDY_AUTH
  if (typeof override === 'string' && override.length > 0) return [override]
  const name = region === 'global' ? 'workbuddy-desktop-ai.info' : 'workbuddy-desktop.info'
  const home = homedir()
  const files = [
    join(home, region === 'global' ? '.workbuddy-ai' : '.workbuddy', 'auth', name),
  ]
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    files.push(join(process.env.LOCALAPPDATA, 'CodeBuddyExtension', 'Data', 'Public', 'auth', name))
  } else if (process.platform === 'darwin') {
    files.push(join(home, 'Library', 'Application Support', 'CodeBuddyExtension', 'Data', 'Public', 'auth', name))
  } else {
    files.push(join(home, '.config', 'CodeBuddyExtension', 'Data', 'Public', 'auth', name))
    files.push(join(home, '.local', 'share', 'CodeBuddyExtension', 'Data', 'Public', 'auth', name))
  }
  return files
}

export function readWorkbuddyLogin(region) {
  for (const file of workbuddyAuthFiles(region)) {
    const auth = readJsonFile(file)
    if (!auth) continue
    const nested = auth.auth && typeof auth.auth === 'object' ? auth.auth : null
    const token = plaintextSecret(auth.accessToken) || (nested ? plaintextSecret(nested.accessToken) : null)
    if (!token) continue
    const account = auth.account && typeof auth.account === 'object' ? auth.account : {}
    const uid = typeof account.uid === 'string' ? account.uid : (typeof auth.uid === 'string' ? auth.uid : '')
    const enterpriseId = typeof account.enterpriseId === 'string' ? account.enterpriseId : ''
    return { token: token, uid: uid, enterpriseId: enterpriseId }
  }
  return null
}

export function codebuddyAuthFiles() {
  const override = process.env.DSH_BOTTOM_INFO_BAR_CODEBUDDY_AUTH
  if (typeof override === 'string' && override.length > 0) return [override]
  const names = ['Tencent-Cloud.coding-copilot.info', 'workbuddy-desktop.info']
  const dirs = []
  const home = homedir()
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) dirs.push(join(process.env.LOCALAPPDATA, 'CodeBuddyExtension', 'Data', 'Public', 'auth'))
  else if (process.platform === 'darwin') dirs.push(join(home, 'Library', 'Application Support', 'CodeBuddyExtension', 'Data', 'Public', 'auth'))
  else {
    dirs.push(join(home, '.local', 'share', 'CodeBuddyExtension', 'Data', 'Public', 'auth'))
    dirs.push(join(home, '.config', 'CodeBuddyExtension', 'Data', 'Public', 'auth'))
  }
  dirs.push(join(home, '.workbuddy', 'auth'))
  const files = []
  for (const dir of dirs) for (const name of names) files.push(join(dir, name))
  return files
}

export function readCodebuddyLogin() {
  for (const file of codebuddyAuthFiles()) {
    const auth = readJsonFile(file)
    if (!auth) continue
    const nested = auth.auth && typeof auth.auth === 'object' ? auth.auth : null
    const token = plaintextSecret(auth.accessToken) || plaintextSecret(auth.access_token) || (nested ? plaintextSecret(nested.accessToken) : null)
    if (!token) continue
    const account = auth.account && typeof auth.account === 'object' ? auth.account : {}
    return {
      token: token,
      uid: typeof account.uid === 'string' ? account.uid : '',
      enterpriseId: typeof account.enterpriseId === 'string' ? account.enterpriseId : '',
    }
  }
  return null
}

function amount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || !/^-?\d+(\.\d+)?$/.test(value.trim())) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function parseWorkbuddySummary(body) {
  if (!body || typeof body !== 'object') return null
  if (body.code != null && body.code !== 0 && body.code !== '0') return null
  const data = body.data && typeof body.data === 'object' ? body.data : body
  const packs = Array.isArray(data.Packages) ? data.Packages : (Array.isArray(data.packages) ? data.packages : null)
  if (!packs) return null
  let total = 0
  let remain = 0
  let saw = false
  for (const pack of packs) {
    if (!pack || typeof pack !== 'object') continue
    const unit = pack.CapacityUnit || pack.capacityUnit
    if (unit != null && unit !== 'credits') continue
    const packTotal = amount(pack.CycleTotalCapacity != null ? pack.CycleTotalCapacity : pack.cycleTotalCapacity)
    const packRemain = amount(pack.CycleRemainCapacity != null ? pack.CycleRemainCapacity : pack.cycleRemainCapacity)
    if (packTotal == null || packRemain == null) continue
    total += packTotal
    remain += packRemain
    saw = true
  }
  if (!saw || total <= 0) return null
  const usedPercent = Math.round(Math.max(0, Math.min(100, ((total - remain) / total) * 100)))
  const plan = typeof data.SubscriptionPackageName === 'string' && data.SubscriptionPackageName
    ? data.SubscriptionPackageName
    : (typeof data.subscriptionPackageName === 'string' && data.subscriptionPackageName ? data.subscriptionPackageName : 'WorkBuddy')
  return { plan: plan, windows: [{ key: 'monthly', label: '月', usedPercent: usedPercent, resetsAt: null }] }
}

export function readTraeCliToken() {
  const override = process.env.DSH_BOTTOM_INFO_BAR_TRAE_AUTH
  const files = typeof override === 'string' && override.length > 0
    ? [override]
    : [join(homedir(), '.trae-cn', 'cli', 'auth.json'), join(homedir(), '.trae', 'cli', 'auth.json')]
  for (const file of files) {
    const auth = readJsonFile(file)
    const trae = auth && auth.trae && typeof auth.trae === 'object' ? auth.trae : null
    const token = trae && typeof trae.access_token === 'string' ? trae.access_token.trim() : ''
    if (token && !jwtExpired(token)) return token
  }
  return null
}

export function parseTraeEntitlement(body) {
  if (!body || typeof body !== 'object') return null
  if (body.code === 1001 || body.code === 401) return null
  const data = body.data && typeof body.data === 'object' ? body.data : body
  if (data.is_credits_billing === false) return null
  const summary = data.usage_summary && typeof data.usage_summary === 'object' ? data.usage_summary : null
  const total = summary ? amount(summary.total_amount) : null
  const used = summary ? amount(summary.consumed_amount) : null
  if (total == null || used == null || total <= 0) return null
  const usedPercent = Math.round(Math.max(0, Math.min(100, (used / total) * 100)))
  return { plan: 'Trae', windows: [{ key: 'monthly', label: '月', usedPercent: usedPercent, resetsAt: null }] }
}

export function parseTraeIdeUsage(body) {
  if (!body || typeof body !== 'object') return null
  const data = body.data && typeof body.data === 'object' ? body.data : body
  const packs = Array.isArray(data.user_entitlement_pack_list) ? data.user_entitlement_pack_list : null
  if (!packs) return null
  let total = 0
  let used = 0
  let saw = false
  for (const pack of packs) {
    const base = pack && pack.entitlement_base_info
    const quota = base && base.quota
    const usage = pack && pack.usage
    const limit = quota ? amount(quota.credits_limit) : null
    const consumed = usage ? amount(usage.credits_amount) : null
    if (limit == null || consumed == null) continue
    total += limit
    used += consumed
    saw = true
  }
  if (!saw || total <= 0) return null
  return { plan: 'Trae', windows: [{ key: 'monthly', label: '月', usedPercent: Math.round(Math.max(0, Math.min(100, (used / total) * 100))), resetsAt: null }] }
}

export function parseLongcatSummary(body) {
  if (!body || typeof body !== 'object') return null
  if (body.code != null && body.code !== 0 && body.code !== '0' && body.code !== 200) return null
  const data = body.data && typeof body.data === 'object' ? body.data : body
  const lot = data.currentLot && typeof data.currentLot === 'object' ? data.currentLot : null
  if (!lot) return null
  const total = amount(lot.totalToken)
  const consumed = amount(lot.consumedToken)
  if (total == null || consumed == null || total <= 0) return null
  let reset = null
  if (typeof lot.expireTime === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(lot.expireTime)) {
    const ms = Date.parse(lot.expireTime.replace(' ', 'T') + '+08:00')
    if (Number.isFinite(ms)) reset = ms
  }
  return { plan: 'LongCat', windows: [{ key: 'monthly', label: '月', usedPercent: Math.round(Math.max(0, Math.min(100, (consumed / total) * 100))), resetsAt: reset }] }
}

export function parseScnetPlans(body) {
  if (!body || typeof body !== 'object') return null
  if (body.code != null && String(body.code) !== '0') return null
  const plans = Array.isArray(body.data) ? body.data : null
  if (!plans) return null
  let used = 0
  let total = 0
  let reset = null
  let saw = false
  for (const plan of plans) {
    if (!plan || typeof plan !== 'object') continue
    if (plan.status != null && plan.status !== 'enable') continue
    const planUsed = amount(plan.usedAmount)
    const planTotal = amount(plan.totalAmount)
    if (planUsed == null || planTotal == null || planTotal <= 0) continue
    used += planUsed
    total += planTotal
    saw = true
    if (typeof plan.maxExpireTime === 'string') {
      const ms = Date.parse(plan.maxExpireTime)
      if (Number.isFinite(ms) && (reset == null || ms < reset)) reset = ms
    }
  }
  if (!saw || total <= 0) return null
  return { plan: 'SCNet Token Plan', windows: [{ key: 'monthly', label: '月', usedPercent: Math.round(Math.max(0, Math.min(100, (used / total) * 100))), resetsAt: reset }] }
}

// 硅基流动控制台余额：financialInfo.balance 是 10^-12 元的整数字符串。
export function parseSiliconflowWallet(body, currency) {
  if (!body || typeof body !== 'object') return null
  const data = body.data && typeof body.data === 'object' ? body.data : body
  const info = data.financialInfo && typeof data.financialInfo === 'object' ? data.financialInfo : null
  const raw = info && typeof info.balance === 'string' ? info.balance.trim() : null
  if (!raw || !/^-?\d+$/.test(raw)) return null
  const total = Number(raw) / 1e12
  if (!Number.isFinite(total)) return null
  return { currency: currency, total: Math.round(total * 100) / 100 }
}

export function jetbrainsQuotaFiles() {
  const override = process.env.DSH_BOTTOM_INFO_BAR_JETBRAINS_QUOTA
  if (typeof override === 'string' && override.length > 0) return [override]
  const roots = []
  if (process.platform === 'darwin') {
    roots.push(join(homedir(), 'Library', 'Application Support', 'JetBrains'))
    roots.push(join(homedir(), 'Library', 'Application Support', 'Google'))
  } else if (process.platform === 'win32' && process.env.APPDATA) {
    roots.push(join(process.env.APPDATA, 'JetBrains'))
  } else {
    roots.push(join(homedir(), '.config', 'JetBrains'))
    roots.push(join(homedir(), '.config', 'Google'))
  }
  const files = []
  for (const root of roots) {
    let names = []
    try { names = readdirSync(root) } catch (err) { continue }
    for (const name of names) {
      const file = join(root, name, 'options', 'AIAssistantQuotaManager2.xml')
      if (existsSync(file)) files.push(file)
    }
  }
  files.sort(function (a, b) {
    try { return statSync(b).mtimeMs - statSync(a).mtimeMs } catch (err) { return 0 }
  })
  return files
}

function decodeXmlJson(text) {
  return text.replace(/&quot;/g, '"').replace(/&#10;/g, '\n').replace(/&amp;/g, '&')
}

export function parseJetbrainsQuotaXml(xml) {
  if (typeof xml !== 'string' || xml.length === 0) return null
  const quotaMatch = xml.match(/quotaInfo"\s+value="([^"]*)"/) || xml.match(/name="quotaInfo"[^>]*value="([^"]*)"/)
  if (!quotaMatch) return null
  let quota = null
  try { quota = JSON.parse(decodeXmlJson(quotaMatch[1])) } catch (err) { return null }
  if (!quota || typeof quota !== 'object') return null
  const tariff = quota.tariffQuota && typeof quota.tariffQuota === 'object' ? quota.tariffQuota : null
  const current = tariff ? amount(tariff.current) : amount(quota.current)
  const maximum = tariff ? amount(tariff.maximum) : amount(quota.maximum)
  if (current == null || maximum == null || maximum <= 0) return null
  let reset = null
  const refillMatch = xml.match(/nextRefill"\s+value="([^"]*)"/) || xml.match(/name="nextRefill"[^>]*value="([^"]*)"/)
  if (refillMatch) {
    try {
      const refill = JSON.parse(decodeXmlJson(refillMatch[1]))
      if (refill && typeof refill.next === 'string') {
        const ms = Date.parse(refill.next)
        if (Number.isFinite(ms)) reset = ms
      }
    } catch (err) { /* 重置时间读不到就不显示倒计时 */ }
  }
  return { plan: 'JetBrains AI', windows: [{ key: 'monthly', label: '月', usedPercent: Math.round(Math.max(0, Math.min(100, (current / maximum) * 100))), resetsAt: reset }] }
}

export function readJetbrainsQuota() {
  for (const file of jetbrainsQuotaFiles()) {
    const parsed = parseJetbrainsQuotaXml(readTextFile(file) || '')
    if (parsed) return parsed
  }
  return null
}

export function parseZedCredentials(raw) {
  if (typeof raw !== 'string' || raw.trim().length === 0) return null
  const text = raw.trim()
  if (text.charAt(0) === '{') {
    try {
      const parsed = JSON.parse(text)
      const userId = parsed && (parsed.userId != null ? String(parsed.userId) : '')
      let access = parsed && parsed.accessToken
      if (access && typeof access === 'object') access = JSON.stringify(access)
      if (userId && typeof access === 'string' && access.length > 0) return { userId: userId, accessToken: access }
    } catch (err) { return null }
    return null
  }
  const space = text.indexOf(' ')
  if (space <= 0) return null
  return { userId: text.slice(0, space), accessToken: text.slice(space + 1) }
}

export function parseZedUser(body) {
  if (!body || typeof body !== 'object' || !body.plan || typeof body.plan !== 'object') return null
  const plan = body.plan
  const predictions = plan.usage && plan.usage.edit_predictions
  if (!predictions || typeof predictions !== 'object') return null
  const used = amount(predictions.used)
  const rawLimit = predictions.limit
  const unlimited = rawLimit === 'unlimited'
  const limit = unlimited ? null : amount(typeof rawLimit === 'object' && rawLimit ? rawLimit.limited : rawLimit)
  if (used == null) return null
  if (!unlimited && (limit == null || limit <= 0)) return null
  const reset = plan.subscription_period && typeof plan.subscription_period.ended_at === 'string'
    ? Date.parse(plan.subscription_period.ended_at) : NaN
  const label = typeof plan.plan_v3 === 'string' && plan.plan_v3 ? plan.plan_v3 : 'Zed'
  if (unlimited) return { plan: label, windows: [], balance: null }
  return { plan: label, windows: [{ key: 'monthly', label: '月', usedPercent: Math.round(Math.max(0, Math.min(100, (used / limit) * 100))), resetsAt: Number.isFinite(reset) ? reset : null }] }
}

export function windsurfStateFiles() {
  const override = process.env.DSH_BOTTOM_INFO_BAR_WINDSURF_STATE
  if (typeof override === 'string' && override.length > 0) return [override]
  const home = homedir()
  if (process.platform === 'darwin') return [join(home, 'Library', 'Application Support', 'Windsurf', 'User', 'globalStorage', 'state.vscdb')]
  if (process.platform === 'win32' && process.env.APPDATA) return [join(process.env.APPDATA, 'Windsurf', 'User', 'globalStorage', 'state.vscdb')]
  return [join(home, '.config', 'Windsurf', 'User', 'globalStorage', 'state.vscdb')]
}

export function parseWindsurfPlan(body) {
  if (!body || typeof body !== 'object') return null
  const status = body.planStatus || body.plan_status
  if (!status || typeof status !== 'object') return null
  const dailyLeft = amount(status.dailyQuotaRemainingPercent != null ? status.dailyQuotaRemainingPercent : status.daily_quota_remaining_percent)
  const weeklyLeft = amount(status.weeklyQuotaRemainingPercent != null ? status.weeklyQuotaRemainingPercent : status.weekly_quota_remaining_percent)
  const windows = []
  if (dailyLeft != null) windows.push({ key: 'daily', label: '日', usedPercent: Math.round(Math.max(0, Math.min(100, 100 - dailyLeft))), resetsAt: unixReset(status.dailyQuotaResetAtUnix != null ? status.dailyQuotaResetAtUnix : status.daily_quota_reset_at_unix) })
  if (weeklyLeft != null) windows.push({ key: 'seven_day', label: '周', usedPercent: Math.round(Math.max(0, Math.min(100, 100 - weeklyLeft))), resetsAt: unixReset(status.weeklyQuotaResetAtUnix != null ? status.weeklyQuotaResetAtUnix : status.weekly_quota_reset_at_unix) })
  if (windows.length === 0) {
    const usage = status.usage && typeof status.usage === 'object' ? status.usage : null
    const messages = usage ? amount(usage.messages) : null
    const usedMessages = usage ? amount(usage.usedMessages != null ? usage.usedMessages : usage.used_messages) : null
    if (messages != null && usedMessages != null && messages > 0) {
      windows.push({ key: 'daily', label: '日', usedPercent: Math.round(Math.max(0, Math.min(100, (usedMessages / messages) * 100))), resetsAt: null })
    }
  }
  if (windows.length === 0) return null
  const info = status.planInfo || status.plan_info
  const plan = info && typeof info.planName === 'string' ? info.planName : (info && typeof info.plan_name === 'string' ? info.plan_name : 'Windsurf')
  return { plan: plan, windows: windows }
}

function unixReset(value) {
  const n = amount(value)
  if (n == null || n <= 0) return null
  return n < 1e12 ? n * 1000 : n
}

export function readWindsurfCachedPlan() {
  for (const file of windsurfStateFiles()) {
    const raw = readSqliteItem(file, 'windsurf.settings.cachedPlanInfo')
    if (!raw) continue
    try {
      const parsed = parseWindsurfPlan(JSON.parse(raw))
      if (parsed) return parsed
    } catch (err) { /* 下一处 */ }
  }
  return null
}

export function parseWindsurfSession(raw) {
  if (typeof raw !== 'string' || raw.trim().charAt(0) !== '{') return null
  try {
    const parsed = JSON.parse(raw)
    const session = parsed && typeof parsed.devin_session_token === 'string' ? parsed.devin_session_token : ''
    const auth1 = parsed && typeof parsed.devin_auth1_token === 'string' ? parsed.devin_auth1_token : ''
    const account = parsed && parsed.devin_account_id != null ? String(parsed.devin_account_id) : ''
    const org = parsed && parsed.devin_primary_org_id != null ? String(parsed.devin_primary_org_id) : ''
    if (!session || !auth1 || !account || !org) return null
    return { session: session, auth1: auth1, account: account, org: org }
  } catch (err) {
    return null
  }
}

export function readAugmentSession() {
  const override = process.env.DSH_BOTTOM_INFO_BAR_AUGMENT_SESSION
  const file = typeof override === 'string' && override.length > 0 ? override : join(homedir(), '.augment', 'session.json')
  const auth = readJsonFile(file)
  if (!auth) return null
  const token = typeof auth.accessToken === 'string' ? auth.accessToken : (typeof auth.token === 'string' ? auth.token : '')
  return token || null
}

export function parseAugmentCredits(body) {
  if (!body || typeof body !== 'object') return null
  const used = amount(body.usageUnitsConsumedThisBillingCycle)
  const available = amount(body.usageUnitsAvailable)
  const remaining = amount(body.usageUnitsRemaining)
  let total = available != null && available > 0 ? available : null
  if (total == null && used != null && remaining != null) total = used + remaining
  if (used == null || total == null || total <= 0) return null
  return { plan: 'Augment', windows: [{ key: 'monthly', label: '月', usedPercent: Math.round(Math.max(0, Math.min(100, (used / total) * 100))), resetsAt: null }] }
}

export function parsePerplexityCredits(body) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.credit_grants)) return null
  let recurring = 0
  for (const grant of body.credit_grants) {
    if (grant && grant.type === 'recurring') {
      const cents = amount(grant.amount_cents)
      if (cents != null) recurring += cents
    }
  }
  const used = amount(body.total_usage_cents)
  const balance = amount(body.balance_cents)
  const reset = amount(body.renewal_date_ts)
  if (recurring > 0 && used != null) {
    return {
      plan: 'Perplexity',
      windows: [{ key: 'monthly', label: '月', usedPercent: Math.round(Math.max(0, Math.min(100, (Math.min(used, recurring) / recurring) * 100))), resetsAt: reset != null ? reset * 1000 : null }],
      balance: null,
    }
  }
  if (balance == null) return null
  return { plan: 'Perplexity', windows: [], balance: Math.round(balance) / 100, balanceCurrency: 'USD' }
}

export function parseAgyUsage(body) {
  if (!body || typeof body !== 'object') return null
  const data = body.command && body.command.data ? body.command.data : body
  const groups = data && Array.isArray(data.groups) ? data.groups : null
  if (!groups) return null
  const windows = []
  for (const group of groups) {
    const buckets = group && Array.isArray(group.buckets) ? group.buckets : []
    for (const bucket of buckets) {
      if (!bucket || bucket.disabled === true) continue
      const fraction = amount(bucket.remaining_fraction != null ? bucket.remaining_fraction : bucket.remainingFraction)
      if (fraction == null) continue
      const windowName = bucket.window
      const key = windowName === '5h' ? 'five_hour' : (windowName === 'weekly' ? 'seven_day' : null)
      if (!key) continue
      const resetRaw = bucket.reset_time || bucket.resetTime
      const reset = typeof resetRaw === 'string' && resetRaw.indexOf('1970-') !== 0 ? Date.parse(resetRaw) : NaN
      windows.push({ key: key, label: key === 'five_hour' ? '5 小时' : '周', usedPercent: Math.round(Math.max(0, Math.min(100, (1 - fraction) * 100))), resetsAt: Number.isFinite(reset) ? reset : null })
    }
  }
  if (windows.length === 0) return null
  return { plan: 'Antigravity', windows: windows }
}

export function groqOrganizationId(jwt) {
  const payload = decodeJwtPayload(jwt)
  if (!payload) return null
  const groq = payload['https://groq.com/organization']
  if (groq && typeof groq.id === 'string' && groq.id) return groq.id
  const stytch = payload['https://stytch.com/organization']
  if (stytch && typeof stytch.slug === 'string' && stytch.slug) return stytch.slug
  return null
}

export function sumGroqMonthCost(body, nowMs) {
  if (!body || !Array.isArray(body.data)) return null
  const now = new Date(nowMs || Date.now())
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) / 1000
  let spend = 0
  let saw = false
  for (const row of body.data) {
    if (!row || typeof row !== 'object') continue
    const cost = amount(row.cost)
    const ts = amount(row.timestamp)
    if (cost == null || ts == null) continue
    if (ts < start) continue
    spend += cost
    saw = true
  }
  if (!saw && body.data.length === 0) return 0
  if (!saw) return null
  return Math.round(spend * 100) / 100
}

// TypeSafe 控制台 GET /api/billing/overview：billing.balance 是美元余额。
export function parseTypesafeBilling(body) {
  if (!body || typeof body !== 'object' || !body.billing || typeof body.billing !== 'object') return null
  const balance = amount(body.billing.balance)
  if (balance == null) return null
  return { currency: 'USD', total: Math.round(balance * 100) / 100 }
}

// Lovable 官方余额是 remaining credits 的小数字符串，不是美元。
export function parseLovableCredits(body) {
  if (!body || typeof body !== 'object') return null
  const raw = typeof body.available_credits === 'string' ? body.available_credits.trim() : ''
  if (!/^(0|[1-9]\d*)(\.\d{1,9})?$/.test(raw)) return null
  const total = Number(raw)
  if (!Number.isFinite(total)) return null
  return { total: Math.round(total * 100) / 100, unit: 'credits' }
}

export function lovableWorkspaceId(body) {
  const rows = body && Array.isArray(body.data) ? body.data : (body && Array.isArray(body.workspaces) ? body.workspaces : null)
  if (!rows || rows.length !== 1) return null
  const id = rows[0] && typeof rows[0].id === 'string' ? rows[0].id.trim() : ''
  return id.length > 0 ? id : null
}

function usedPercentOf(used, total) {
  if (used == null || total == null || total <= 0 || used < 0) return null
  return Math.round(Math.max(0, Math.min(100, (used / total) * 100)))
}

function qianfanExpiryMs(raw) {
  if (typeof raw !== 'string' || raw.trim().length === 0) return null
  const text = raw.trim()
  const parsed = Date.parse(text.indexOf('T') >= 0 || /[zZ]|[+-]\d\d:\d\d$/.test(text) ? text : text.replace(' ', 'T') + '+08:00')
  return Number.isFinite(parsed) ? parsed : null
}

// 千帆控制台 GET /api/qianfan/charge/tokenPlanPersonal/resource。
// 积分套餐读 usedCredits/totalCredits，Token 套餐读 usedTokens/totalTokens。
// 响应里的 apiKey 不进入返回值。
export function parseQianfanPlan(body, nowMs) {
  if (!body || typeof body !== 'object' || body.success !== true || !body.result || !Array.isArray(body.result.items)) return null
  const now = nowMs || Date.now()
  for (const item of body.result.items) {
    if (!item || typeof item !== 'object') continue
    if (item.resourceStatus === 'Released') continue
    const expiry = qianfanExpiryMs(item.expiresAt)
    if (expiry != null && expiry <= now) continue
    const credit = item.billingMode === 'credit'
    const token = item.billingMode === 'token'
    if (!credit && !token) continue
    const used = amount(credit ? item.usedCredits : item.usedTokens)
    const total = amount(credit ? item.totalCredits : item.totalTokens)
    const usedPercent = usedPercentOf(used, total)
    if (usedPercent == null) continue
    const plan = typeof item.planType === 'string' && item.planType ? item.planType : 'Qianfan'
    return { plan: plan, windows: [{ key: 'monthly', label: '月', usedPercent: usedPercent, resetsAt: expiry }] }
  }
  return null
}

function sensenovaNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || !/^-?\d+(\.\d+)?$/.test(value.trim())) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function sensenovaWindow(raw, key, label) {
  if (!raw || typeof raw !== 'object') return null
  const limit = sensenovaNumber(raw.limit)
  let used = sensenovaNumber(raw.used)
  const remaining = sensenovaNumber(raw.remaining)
  if (used == null && limit != null && remaining != null) used = limit - remaining
  const usedPercent = usedPercentOf(used, limit)
  if (usedPercent == null) return null
  const reset = sensenovaNumber(raw.reset_at)
  const resetsAt = reset == null ? null : (reset < 1e12 ? reset * 1000 : reset)
  return { key: key, label: label, usedPercent: usedPercent, resetsAt: resetsAt }
}

// 商汤控制台 GET /lite/console/v1/tokenplan/pool-usage。只读 default 池的 5 小时和 7 天窗口。
export function parseSensenovaPools(body) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.pools)) return null
  const pool = body.pools.find(function (row) { return row && row.pool_type === 'default' }) || null
  if (!pool) return null
  const windows = []
  const five = sensenovaWindow(pool.window_5h, 'five_hour', '5 小时')
  const week = sensenovaWindow(pool.window_7d, 'seven_day', '周')
  if (five) windows.push(five)
  if (week) windows.push(week)
  if (windows.length === 0) return null
  const plan = body.plan && typeof body.plan.name === 'string' && body.plan.name ? body.plan.name : 'SenseNova'
  return { plan: plan, windows: windows }
}

// Gemini CLI 的 retrieveUserQuota：remainingFraction 是剩余比例。额度回满时 remainingAmount 会省略。
export function parseGeminiQuota(body) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.buckets)) return null
  let worst = null
  for (const bucket of body.buckets) {
    if (!bucket || typeof bucket !== 'object') continue
    const model = typeof bucket.modelId === 'string' ? bucket.modelId : ''
    if (!model || model.endsWith('_vertex')) continue
    const fraction = typeof bucket.remainingFraction === 'number' ? bucket.remainingFraction : null
    if (fraction == null || !Number.isFinite(fraction) || fraction < 0 || fraction > 1) continue
    const usedPercent = Math.round((1 - fraction) * 100)
    const reset = typeof bucket.resetTime === 'string' ? Date.parse(bucket.resetTime) : NaN
    if (!worst || usedPercent > worst.usedPercent) {
      worst = { model: model, usedPercent: usedPercent, resetsAt: Number.isFinite(reset) ? reset : null }
    }
  }
  if (!worst) return null
  return { plan: 'Gemini', windows: [{ key: 'daily', label: worst.model, usedPercent: worst.usedPercent, resetsAt: worst.resetsAt }] }
}

export function geminiProjectId(body) {
  if (!body || typeof body !== 'object') return null
  const project = body.cloudaicompanionProject
  if (typeof project === 'string' && project.trim()) return project.trim()
  if (project && typeof project === 'object') {
    const id = typeof project.id === 'string' ? project.id : (typeof project.name === 'string' ? project.name : '')
    return id.trim() || null
  }
  return null
}

export function readGeminiOauthCreds() {
  const override = process.env.DSH_BOTTOM_INFO_BAR_GEMINI_AUTH
  const file = typeof override === 'string' && override.length > 0 ? override : join(homedir(), '.gemini', 'oauth_creds.json')
  const creds = readJsonFile(file)
  if (!creds) return null
  const access = typeof creds.access_token === 'string' ? creds.access_token : ''
  const refresh = typeof creds.refresh_token === 'string' ? creds.refresh_token : ''
  if (!access && !refresh) return null
  const expiry = typeof creds.expiry_date === 'number' ? creds.expiry_date : null
  return { accessToken: access, refreshToken: refresh, expiryMs: expiry }
}

function geminiPackageRoot(start) {
  let current = start
  try { current = realpathSync(start) } catch (err) { /* 路径还不存在时按原路径向上找 */ }
  try {
    if (statSync(current).isFile()) current = join(current, '..')
  } catch (err) { return null }
  for (let i = 0; i < 8; i++) {
    const pkg = readJsonFile(join(current, 'package.json'))
    if (pkg && pkg.name === '@google/gemini-cli') return current
    const parent = join(current, '..')
    if (parent === current) break
    current = parent
  }
  return null
}

function geminiCliRoots() {
  const roots = []
  const override = process.env.DSH_BOTTOM_INFO_BAR_GEMINI_CLI
  if (typeof override === 'string' && override.length > 0) roots.push(override)
  try {
    const bin = execFileSync('sh', ['-c', 'command -v gemini'], { encoding: 'utf8', timeout: 2000 }).trim()
    const pkg = bin ? geminiPackageRoot(bin) : null
    if (pkg) roots.push(pkg)
  } catch (err) { /* 本机没有 gemini 命令 */ }
  try {
    const npmRoot = execFileSync('npm', ['root', '-g'], { encoding: 'utf8', timeout: 4000 }).trim()
    if (npmRoot) roots.push(join(npmRoot, '@google', 'gemini-cli'))
  } catch (err) { /* 没有全局 npm 根目录 */ }
  roots.push(join(homedir(), '.npm-global', 'lib', 'node_modules', '@google', 'gemini-cli'))
  return roots
}

function collectGeminiJs(root, out, depth) {
  if (!root || depth > 6 || out.length >= 48 || !existsSync(root)) return
  let stat
  try { stat = statSync(root) } catch (err) { return }
  if (stat.isFile()) {
    if (/\.(js|mjs|cjs)$/.test(root)) out.push(root)
    return
  }
  if (!stat.isDirectory()) return
  let names
  try { names = readdirSync(root) } catch (err) { return }
  for (const name of names) {
    if (name === 'node_modules' || name === '.git') continue
    collectGeminiJs(join(root, name), out, depth + 1)
    if (out.length >= 48) return
  }
}

// 续期用的桌面客户端凭据只从本机已安装的 Gemini CLI 读取，不写进插件源码。
export function readGeminiOauthClient() {
  const override = process.env.DSH_BOTTOM_INFO_BAR_GEMINI_OAUTH_CLIENT
  if (typeof override === 'string' && override.length > 0) {
    const parsed = readJsonFile(override)
    const clientId = parsed && typeof parsed.clientId === 'string' ? parsed.clientId : ''
    const clientSecret = parsed && typeof parsed.clientSecret === 'string' ? parsed.clientSecret : ''
    return clientId && clientSecret ? { clientId: clientId, clientSecret: clientSecret } : null
  }
  const files = []
  for (const root of geminiCliRoots()) collectGeminiJs(root, files, 0)
  for (const file of files) {
    let text
    try {
      if (statSync(file).size > 8000000) continue
      text = readFileSync(file, 'utf8')
    } catch (err) { continue }
    const id = text.match(/\b\d{6,}-[a-z0-9]+\.apps\.googleusercontent\.com\b/)
    const secret = text.match(/\bGOCSPX-[A-Za-z0-9_-]{10,}\b/)
    if (id && secret) return { clientId: id[0], clientSecret: secret[0] }
  }
  return null
}

// RightCode GET /account/summary 的 balance 是美元账户余额。
export function parseRightcodeSummary(body) {
  if (!body || typeof body !== 'object') return null
  const total = amount(body.balance)
  if (total == null || total < 0) return null
  return { currency: 'USD', total: Math.round(total * 100) / 100 }
}

// AICodeMirror GET /api/wallet：balance 是订阅余额，bonusBalance 是按量余额，单位是厘。
export function parseAicodemirrorWallet(body) {
  const row = body && typeof body === 'object' && body.data && typeof body.data === 'object' ? body.data : body
  if (!row || typeof row !== 'object') return null
  const subscription = amount(row.balance)
  const bonus = amount(row.bonusBalance)
  if (subscription == null || bonus == null || subscription < 0 || bonus < 0) return null
  if (!Number.isInteger(subscription) || !Number.isInteger(bonus)) return null
  return { currency: 'CNY', total: Math.round((subscription + bonus) / 10) / 100 }
}

function finiteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || !/^-?\d+(\.\d+)?$/.test(value.trim())) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function beijingResetMs(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(String(text || '').trim())
  if (!m) return null
  const ms = Date.parse(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + m[6] + '+08:00')
  return Number.isFinite(ms) ? ms : null
}

// Comate GET /api/user/agent/balance：四桶积分。没有总量时不编 0。
export function parseComateBalance(body) {
  if (!body || typeof body !== 'object') return null
  const status = String(body.status || '').toUpperCase()
  if (status === 'UNAUTHORIZED' || status === 'FORBIDDEN') return null
  const data = body.data && typeof body.data === 'object' ? body.data : null
  if (!data) return null
  const keys = ['seatPoints', 'addonPoints', 'giftPoints', 'standalonePackPoints']
  let used = 0
  let total = 0
  let saw = false
  for (const key of keys) {
    const raw = data[key]
    if (!raw || typeof raw !== 'object') continue
    const bucketTotal = finiteNumber(raw.totalPoints != null ? raw.totalPoints : raw.total)
    const bucketUsed = finiteNumber(raw.usedPoints != null ? raw.usedPoints : raw.used)
    if (bucketTotal == null || bucketUsed == null || bucketTotal < 0 || bucketUsed < 0) continue
    saw = true
    total += bucketTotal
    used += bucketUsed
  }
  const usedPercent = usedPercentOf(used, total)
  if (!saw || usedPercent == null) return null
  return {
    plan: 'Comate',
    windows: [{ key: 'monthly', label: '月', usedPercent: usedPercent, resetsAt: beijingResetMs(data.seatPointsNextUpdate) }],
  }
}

// 硅基流动控制台 GET /biz-server/api/v1/user/info。金额是十进制字符串。
export function parseSiliconflowConsoleBalance(body, currency) {
  if (!body || typeof body !== 'object' || Number(body.code) !== 20000) return null
  const data = body.data && typeof body.data === 'object' ? body.data : null
  if (!data) return null
  const total = finiteNumber(data.totalBalance)
  if (total == null) return null
  return { currency: currency, total: Math.round(total * 100) / 100 }
}

// 火山费用中心 QueryBalanceAcct：AvailableBalance 是可用余额字符串，单位元。
export function parseVolcengineBalance(body) {
  if (!body || typeof body !== 'object' || !body.Result || typeof body.Result !== 'object') return null
  const total = finiteNumber(body.Result.AvailableBalance)
  if (total == null) return null
  return { currency: 'CNY', total: Math.round(total * 100) / 100 }
}

function musePercent(value) {
  const n = finiteNumber(value)
  if (n == null || n < 0) return null
  return Math.round(Math.max(0, Math.min(100, n)))
}

function museResetMs(value) {
  const n = finiteNumber(value)
  if (n == null || n < 0) return null
  return n < 1e12 ? n * 1000 : n
}

function museWindow(raw, key, label, percentKey, resetKey) {
  if (!raw || typeof raw !== 'object') return null
  const usedPercent = musePercent(raw[percentKey])
  if (usedPercent == null) return null
  return { key: key, label: label, usedPercent: usedPercent, resetsAt: museResetMs(raw[resetKey]) }
}

// muse usage --json，schemaVersion 1。allowance 为空时不编额度。
export function parseMuseCliUsage(body) {
  if (!body || typeof body !== 'object' || Number(body.schemaVersion) !== 1) return null
  const allowance = body.allowance
  if (!allowance || typeof allowance !== 'object') return null
  const windows = []
  const session = museWindow(allowance.window, 'five_hour', '5小时', 'usedPercent', 'resetsAtMs')
  const weekly = museWindow(allowance.weekly, 'seven_day', '周', 'usedPercent', 'resetsAtMs')
  if (session) windows.push(session)
  if (weekly) windows.push(weekly)
  if (windows.length === 0) return null
  const plan = typeof allowance.tier === 'string' && allowance.tier ? allowance.tier : 'Muse Code'
  return { plan: plan, windows: windows }
}

// POST /muse-code/key 的 subs_usage。缺字段时返回 null，不把缺失当成 0%。
export function parseMuseKeyUsage(body) {
  if (!body || typeof body !== 'object') return null
  if (body.is_subs_active === false || body.require_payment === true) return null
  const usage = body.subs_usage
  if (!usage || typeof usage !== 'object') return null
  const windows = []
  const session = museWindow(usage.window, 'five_hour', '5小时', 'used_percent', 'resets_at')
  const weekly = museWindow(usage.weekly, 'seven_day', '周', 'used_percent', 'resets_at')
  if (session) windows.push(session)
  if (weekly) windows.push(weekly)
  if (windows.length === 0) return null
  const plan = typeof body.subs_tier_name === 'string' && body.subs_tier_name ? body.subs_tier_name : 'Muse Code'
  return { plan: plan, windows: windows }
}

export function museAuthFile() {
  const override = process.env.DSH_BOTTOM_INFO_BAR_MUSE_AUTH
  if (typeof override === 'string' && override.length > 0) return override
  const xdg = process.env.XDG_CONFIG_HOME
  if (typeof xdg === 'string' && xdg.startsWith('/')) return join(xdg, 'muse', 'auth.json')
  return join(homedir(), '.config', 'muse', 'auth.json')
}

export function readMuseAccessToken() {
  const parsed = readJsonFile(museAuthFile())
  const meta = parsed && parsed.providers && parsed.providers.meta && typeof parsed.providers.meta === 'object' ? parsed.providers.meta : null
  if (!meta) return null
  const token = typeof meta.access_token === 'string' ? meta.access_token.trim() : ''
  if (!token) return null
  const expires = finiteNumber(meta.expires_at)
  if (expires != null) {
    const ms = expires < 1e12 ? expires * 1000 : expires
    if (ms <= Date.now()) return null
  }
  return token
}

export function readMuseUsageJson() {
  const override = process.env.DSH_BOTTOM_INFO_BAR_MUSE_USAGE
  if (typeof override === 'string' && override.length > 0) {
    try { return JSON.parse(readFileSync(override, 'utf8')) } catch (err) { return null }
  }
  try {
    const help = execFileSync('muse', ['--help'], { encoding: 'utf8', timeout: 8000, env: museCliEnv() })
    if (String(help).indexOf('usage') < 0) return null
    const out = execFileSync('muse', ['usage', '--json'], { encoding: 'utf8', timeout: 15000, env: museCliEnv() })
    const start = out.indexOf('{')
    if (start < 0) return null
    return JSON.parse(out.slice(start))
  } catch (err) {
    return null
  }
}

function museCliEnv() {
  return Object.assign({}, process.env, { MUSE_NO_AUTO_UPDATE: '1', MUSE_LOGIN: '0', MUSE_LAUNCHER_INSTALL: '0' })
}

// Replit Admin API GET /v1/usage：当前账期的 gross ledger cost，不是剩余 credits。
export function parseReplitUsage(body) {
  if (!body || typeof body !== 'object') return null
  const spend = finiteNumber(body.totalCostUsd)
  if (spend == null || spend < 0) return null
  return { spend: Math.round(spend * 100) / 100, currency: 'USD' }
}

function signedAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || !/^-?\d+(\.\d+)?$/.test(value.trim())) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

// 华为云 BSS ShowCustomerAccountBalances。只取现金账户（type 1）减欠费，
// 这是预付费「可用额度 = 现金余额 - 欠费」。不把信用、奖励金、保证金加进去。
// 没有现金账户时返回 null，不把缺失写成 0。
export function parseHuaweiCloudBalance(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  if (typeof body.error_code === 'string' && body.error_code.length > 0) return null
  if (body.measure_id != null && Number(body.measure_id) !== 1) return null
  if (!Array.isArray(body.account_balances)) return null
  let cash = null
  for (const row of body.account_balances) {
    if (!row || typeof row !== 'object' || Number(row.account_type) !== 1) continue
    if (row.measure_id != null && Number(row.measure_id) !== 1) return null
    const amount = signedAmount(row.amount)
    if (amount == null) return null
    cash = amount
    break
  }
  const debt = signedAmount(body.debt_amount)
  if (cash == null || debt == null) return null
  return { currency: 'CNY', total: Math.round((cash - debt) * 100) / 100 }
}

// UCloud GetBalance。优先 AccountInfo.AmountAvailable；官方示例是扁平结构且可能没有该字段，
// 这时才用 Amount。AmountCredit 在官方示例里不是数字，不能拿来当余额。
export function parseUcloudBalance(body) {
  if (!body || typeof body !== 'object' || Number(body.RetCode) !== 0) return null
  const info = body.AccountInfo && typeof body.AccountInfo === 'object' ? body.AccountInfo : body
  const available = signedAmount(info.AmountAvailable)
  const amount = available != null ? available : signedAmount(info.Amount)
  if (amount == null) return null
  return { currency: 'CNY', total: Math.round(amount * 100) / 100 }
}

// 302 控制台 GET /user/info。余额在 data.balance。缺字段或无法解析时返回 null。
export function parseAi302UserBalance(body) {
  if (!body || typeof body !== 'object') return null
  const code = body.code
  if (code === -1 || code === 2004) return null
  if (typeof code === 'number' && code !== 0 && code !== 200) return null
  const data = body.data && typeof body.data === 'object' ? body.data : null
  if (!data) return null
  const total = signedAmount(data.balance)
  if (total == null) return null
  return { currency: 'USD', total: Math.round(total * 100) / 100 }
}

export function parseAi302Refresh(body) {
  if (!body || typeof body !== 'object' || Number(body.code) !== 0) return null
  const data = body.data && typeof body.data === 'object' ? body.data : null
  if (!data) return null
  const access = typeof data.access_token === 'string' ? data.access_token.trim() : ''
  const refresh = typeof data.refresh_token === 'string' ? data.refresh_token.trim() : ''
  if (!access || !refresh) return null
  return { access: access, refresh: refresh }
}

// StreamLake 控制台 DescribeWalletBalance。页面读 responseData.available。
export function parseStreamlakeWallet(body, currency) {
  if (!body || typeof body !== 'object') return null
  const root = body.responseData && typeof body.responseData === 'object' ? body
    : (body.data && typeof body.data === 'object' ? body.data : null)
  if (!root || !root.responseData || typeof root.responseData !== 'object') return null
  const total = signedAmount(root.responseData.available)
  if (total == null) return null
  return { currency: currency, total: Math.round(total * 100) / 100 }
}

function youdaoAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || value.trim().length === 0) return null
  const n = Number(value.trim())
  return Number.isFinite(n) ? n : null
}

function youdaoSuccess(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const code = body.code
  if (code == null || code === '') return true
  const text = String(code)
  return text === '0' || text === '20000'
}

// 有道 Token Plan：/subscription/current 的 remainAmount 是本期套餐剩余额度，
// /account/overview 的 walletBalance 是加油包余额。两者都是控制台显示的人民币额度。
// 缺字段不写成 0。没有生效套餐时，只在加油包余额是有限数字时采用它。
export function parseYoudaoRemaining(subscriptionBody, overviewBody) {
  if (!youdaoSuccess(subscriptionBody) || !youdaoSuccess(overviewBody)) return null
  const overview = overviewBody.data && typeof overviewBody.data === 'object' ? overviewBody.data : null
  if (!overview) return null
  const sub = subscriptionBody.data && typeof subscriptionBody.data === 'object' && !Array.isArray(subscriptionBody.data)
    ? subscriptionBody.data
    : null
  const planId = sub && typeof sub.planId === 'string' ? sub.planId.trim() : ''
  let planRemain = null
  if (planId) {
    planRemain = youdaoAmount(sub.remainAmount)
    if (planRemain == null || planRemain < 0) return null
  }
  let wallet = null
  if (Object.prototype.hasOwnProperty.call(overview, 'walletBalance')) {
    wallet = youdaoAmount(overview.walletBalance)
    if (wallet == null || wallet < 0) return null
  }
  if (planRemain == null && wallet == null) return null
  const total = (planRemain == null ? 0 : planRemain) + (wallet == null ? 0 : wallet)
  return { currency: 'CNY', total: Math.round(total * 100) / 100 }
}

// 天翼云编程 Token Plan：GET /modelService/programming/plan/order/list。
// 控制台用 selfDevUsage.usagePercentage 表示已用比例；没有该字段时，用 remaining 和 quota 计算。
// 缺额度不写成 0%。
export function parseCtyunPlanUsage(body) {
  if (!body || typeof body !== 'object' || Number(body.code) !== 200) return null
  const data = body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : null
  if (!data) return null
  const usage = data.selfDevUsage && typeof data.selfDevUsage === 'object' ? data.selfDevUsage : null
  if (!usage) return null
  const quotaType = data.quotaType
  if (quotaType !== 'TOKENS' && quotaType !== 'POINTS') return null
  let usedPercent = null
  const pct = signedAmount(usage.usagePercentage)
  if (pct != null && pct >= 0 && pct <= 100) usedPercent = Math.round(pct)
  else {
    const remaining = signedAmount(usage.remaining)
    const quota = signedAmount(usage.quota)
    if (remaining == null || quota == null || quota <= 0 || remaining < 0) return null
    usedPercent = Math.round(Math.max(0, Math.min(100, ((quota - remaining) / quota) * 100)))
  }
  const plan = typeof data.planName === 'string' && data.planName.trim() ? data.planName.trim() : 'CTYun Token Plan'
  return { plan: plan, windows: [{ key: 'monthly', label: '月', usedPercent: usedPercent, resetsAt: null }] }
}

// 蚂蚁百灵控制台 GET /api/recharge/balance。优先用 availableBalance（可用余额），
// 没有该字段时才用 balance（现金余额）。success 为 false 或两个字段都缺时返回 null，不写成 0。
export function parseAntLingBalance(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  if (body.success === false) return null
  const data = body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : null
  if (!data) return null
  const available = Object.prototype.hasOwnProperty.call(data, 'availableBalance') ? signedAmount(data.availableBalance) : null
  const cash = Object.prototype.hasOwnProperty.call(data, 'balance') ? signedAmount(data.balance) : null
  const total = available != null ? available : cash
  if (total == null) return null
  return { currency: 'CNY', total: total }
}

// Cerebras 控制台 Next.js flight 响应。成功结果在 `1:` 这一行。解析失败返回 null。
export function parseCerebrasFlight(text) {
  if (typeof text !== 'string' || text.length === 0) return null
  const lines = text.split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.indexOf('1:') !== 0) continue
    try { return JSON.parse(trimmed.slice(2)) } catch (err) { return null }
  }
  return null
}

// ListMyOrganizations。只接受恰好一个 PERSONAL 组织，多个或没有都不猜。
export function parseCerebrasPersonalOrg(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  if (Array.isArray(body.errors) && body.errors.length > 0) return null
  const list = body.data && Array.isArray(body.data.ListMyOrganizations) ? body.data.ListMyOrganizations : null
  if (!list) return null
  const personal = []
  for (const org of list) {
    if (!org || typeof org !== 'object') continue
    if (org.organizationType !== 'PERSONAL') continue
    if (typeof org.id !== 'string' || org.id.length === 0) continue
    personal.push(org.id)
  }
  if (personal.length !== 1) return null
  return personal[0]
}

export function cerebrasLoginRequired(body) {
  if (!body || !Array.isArray(body.errors)) return false
  return body.errors.some(function (err) {
    return err && typeof err.message === 'string' && err.message.indexOf('logged in') >= 0
  })
}

// getBillingSnapshot 的 customerId。没有这个字段时返回 null，不编造。
export function parseCerebrasCustomerId(flight) {
  if (!flight || typeof flight !== 'object' || Array.isArray(flight)) return null
  if (flight.ok === false) return null
  return typeof flight.customerId === 'string' && flight.customerId.length > 0 ? flight.customerId : null
}

// getCreditBalanceSummary。控制台把 data.available 按美分显示，这里换成美元。
// 缺 available 时返回 null，不写成 0。字段存在且为 0 时才显示 0。
export function parseCerebrasCreditBalance(flight) {
  if (!flight || typeof flight !== 'object' || Array.isArray(flight)) return null
  if (flight.ok !== true || !flight.data || typeof flight.data !== 'object' || Array.isArray(flight.data)) return null
  if (!Object.prototype.hasOwnProperty.call(flight.data, 'available')) return null
  const cents = signedAmount(flight.data.available)
  if (cents == null) return null
  return { currency: 'USD', total: cents / 100 }
}

// Azure Cost Management 查询按列名读。官方门户用 Service tier = Azure OpenAI 隔离这项花费。
// MeterSubCategory 有时写成 Azure OpenAI GPT5，所以两列都认带 Azure OpenAI 的值。
// 只把模型名（如 gpt-5）当成 Azure OpenAI 会把别的 Foundry 模型算进来，那种行不计入。
// 有花费行但对不上 Azure OpenAI 标签时返回 unmatched，调用方不得显示 0。
// 没有行时返回 empty，也不得显示 0。缺 Currency 或金额不是数字时返回 null。
function azureOpenAiLabel(value) {
  if (typeof value !== 'string') return false
  const text = value.toLowerCase().replace(/\s+/g, ' ').trim()
  return text === 'azure openai' || text === 'azure open ai' || text.indexOf('azure openai') >= 0 || text.indexOf('azure open ai') >= 0
}

export function parseAzureOpenAiSpend(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const props = body.properties && typeof body.properties === 'object' ? body.properties : body
  const columns = props.columns
  const rows = props.rows
  if (!Array.isArray(columns) || !Array.isArray(rows)) return null
  const index = {}
  for (let i = 0; i < columns.length; i++) {
    const col = columns[i]
    if (col && typeof col.name === 'string' && col.name) index[col.name] = i
  }
  const costName = Object.prototype.hasOwnProperty.call(index, 'PreTaxCost') ? 'PreTaxCost'
    : (Object.prototype.hasOwnProperty.call(index, 'Cost') ? 'Cost' : null)
  if (!costName) return null
  const hasTier = Object.prototype.hasOwnProperty.call(index, 'ServiceTier')
  const hasSub = Object.prototype.hasOwnProperty.call(index, 'MeterSubCategory')
  if (!hasTier && !hasSub) return null
  if (!Object.prototype.hasOwnProperty.call(index, 'Currency')) return null
  if (rows.length === 0) return { empty: true }
  let matched = 0
  let sum = 0
  let currency = null
  for (const row of rows) {
    if (!Array.isArray(row)) return null
    const cost = signedAmount(row[index[costName]])
    if (cost == null) return null
    const ccy = row[index.Currency]
    if (typeof ccy !== 'string' || !/^[A-Za-z]{3}$/.test(ccy)) return null
    const tierHit = hasTier && azureOpenAiLabel(row[index.ServiceTier] == null ? '' : String(row[index.ServiceTier]))
    const subHit = hasSub && azureOpenAiLabel(row[index.MeterSubCategory] == null ? '' : String(row[index.MeterSubCategory]))
    if (!tierHit && !subHit) continue
    const upper = ccy.toUpperCase()
    if (currency && currency !== upper) return null
    currency = upper
    sum += cost
    matched++
  }
  if (matched === 0) return { unmatched: true }
  return { spend: Math.round(sum * 100) / 100, currency: currency }
}

export function cerebrasActionId(source, name) {
  if (typeof source !== 'string' || typeof name !== 'string' || name.length === 0) return null
  const needle = 'findSourceMapURL,"' + name + '"'
  const at = source.indexOf(needle)
  if (at < 0) return null
  const head = source.slice(Math.max(0, at - 180), at)
  const match = /createServerReference\)\("([0-9a-f]{40,})"[^"]*$/.exec(head)
  return match ? match[1] : null
}

export function cookieValue(cookie, name) {
  if (typeof cookie !== 'string' || typeof name !== 'string' || name.length === 0) return null
  const parts = cookie.split(';')
  for (const part of parts) {
    const text = part.trim()
    const eq = text.indexOf('=')
    if (eq <= 0) continue
    if (text.slice(0, eq) === name) {
      const value = text.slice(eq + 1).trim()
      return value.length > 0 ? value : null
    }
  }
  return null
}

export function readAgyUsageJson() {
  const override = process.env.DSH_BOTTOM_INFO_BAR_AGY_USAGE
  if (typeof override === 'string' && override.length > 0) {
    try { return JSON.parse(readFileSync(override, 'utf8')) } catch (err) { return null }
  }
  try {
    const out = execFileSync('agy', ['usage', '--json'], { encoding: 'utf8', timeout: 20000 })
    const start = out.indexOf('{')
    if (start < 0) return null
    return JSON.parse(out.slice(start))
  } catch (err) {
    return null
  }
}
