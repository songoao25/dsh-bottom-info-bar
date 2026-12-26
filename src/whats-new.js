// Bottom Info Bar — 更新亮点（what's new）数据与判定（host 侧纯逻辑，可单测）
//
// 2026-12-23 松松拍板方向一「一句话」：新服务商适配 / 大版本更新生效后，信息栏尾部
// 多一句纯文字亮点（无底无框无卡），× 关掉永不再弹；设置页版本区留一份可查记录。
// 六轮审计定死的语义，逐条对应下面的判定，改任何一条先改 tests/test-whats-new.cjs：
//   · 只收新服务商适配与大版本，小修无条目、静默；条目随包发布，不联网拉取。
//   · 全新安装不弹；只升不降（回滚/降级不弹且清队列）；状态损坏按全新安装静默。
//   · 优先级：更新失败 > 重启生效 > 亮点提醒，永不同时出现；待重启/失败时顺延，
//     不提前计时，生效后第一次启动才出现。
//   · 7 天未关自动收起，计时从第一次显示起；跨多版本合并成一句。
//   · 记录黑点与提醒独立：展开看过记录黑点消失，关提醒不等于看过记录。
import { compareSemver, parseSemver } from './version.js'

// 保留最近 20 个有亮点的版本；更早的靠设置页页脚的 GitHub 完整日志兜底。
export const WHATS_NEW_MAX_VERSIONS = 20
export const WHATS_NEW_TTL_MS = 7 * 24 * 3600 * 1000

// 条目文案一句人话，中英两语，其余语言回退 en → zh（见 whatsNewTitle）。
// 新增服务商适配 / 大版本时在这里加一条，minVersion 写该功能首次发布的版本。
export const WHATS_NEW_ENTRIES = [
  {
    id: 'morph-ultra',
    minVersion: '1.45.0',
    kind: 'provider',
    date: '2026-12-26',
    title: { zh: '新增 Morph Ultra 用量', en: 'Morph Ultra usage added' },
  },
  {
    id: 'atlas-cloud',
    minVersion: '1.44.0',
    kind: 'provider',
    date: '2026-12-25',
    title: { zh: '新增 Atlas Cloud 余额', en: 'Atlas Cloud balance added' },
  },
  {
    id: 'mistral-vibe',
    minVersion: '1.41.0',
    kind: 'provider',
    date: '2026-12-24',
    title: { zh: '新增 Mistral Vibe 用量', en: 'Mistral Vibe usage added' },
  },
  {
    id: 'whats-new-notice',
    minVersion: '1.40.0',
    kind: 'major',
    date: '2026-12-23',
    title: { zh: '新增更新亮点提醒', en: 'Update highlights added' },
  },
  {
    id: 'fireworks-nexus',
    minVersion: '1.39.0',
    kind: 'provider',
    date: '2026-12-23',
    title: { zh: '新增 Fireworks Nexus 用量', en: 'Fireworks Nexus usage added' },
  },
  {
    id: 'vercel-token-pass',
    minVersion: '1.38.0',
    kind: 'provider',
    date: '2026-12-22',
    title: { zh: '新增 Vercel Token Pass 用量', en: 'Vercel Token Pass usage added' },
  },
]

export function whatsNewTitle(entry, language) {
  const title = entry && entry.title ? entry.title : {}
  if (language && typeof title[language] === 'string' && title[language]) return title[language]
  // zh-hant 没有单独文案时用简体，比英文更接近用户语言。
  if (language === 'zh-hant' && title.zh) return title.zh
  return title.en || title.zh || ''
}

// 条目按版本从新到旧、截断到最近 WHATS_NEW_MAX_VERSIONS 个有亮点的版本。
// 同版本多条全部保留（截断按版本数，不按条目数）。
export function recentWhatsNewEntries(entries) {
  const list = (Array.isArray(entries) ? entries : WHATS_NEW_ENTRIES)
    .filter((entry) => entry && typeof entry.id === 'string' && parseSemver(entry.minVersion))
    .slice()
    .sort((a, b) => compareSemver(b.minVersion, a.minVersion))
  const versions = []
  for (const entry of list) {
    if (!versions.includes(entry.minVersion)) versions.push(entry.minVersion)
  }
  const keep = new Set(versions.slice(0, WHATS_NEW_MAX_VERSIONS))
  return list.filter((entry) => keep.has(entry.minVersion))
}

// 状态文件形状校验：任何字段对不上都视为损坏，返回 null（调用方按全新安装静默）。
export function normalizeWhatsNewState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  if (!parseSemver(raw.lastRunVersion)) return null
  const idList = (value) => Array.isArray(value) && value.every((id) => typeof id === 'string' && id.length > 0)
  if (!idList(raw.pendingIds) || !idList(raw.dismissedIds)) return null
  if (!raw.firstShownAt || typeof raw.firstShownAt !== 'object' || Array.isArray(raw.firstShownAt)) return null
  for (const value of Object.values(raw.firstShownAt)) {
    if (!Number.isFinite(value) || value < 0) return null
  }
  if (raw.recordSeenUpTo !== null && !parseSemver(raw.recordSeenUpTo)) return null
  return {
    lastRunVersion: raw.lastRunVersion,
    pendingIds: [...new Set(raw.pendingIds)],
    dismissedIds: [...new Set(raw.dismissedIds)],
    firstShownAt: { ...raw.firstShownAt },
    recordSeenUpTo: raw.recordSeenUpTo,
  }
}

function freshState(runningVersion) {
  return {
    lastRunVersion: runningVersion,
    pendingIds: [],
    dismissedIds: [],
    firstShownAt: {},
    recordSeenUpTo: runningVersion,
  }
}

// 核心判定。输入当前运行版本与更新状态，输出要持久化的新状态（changed=false 时
// 调用方不要写盘）与本次该显示的提醒。纯函数：不读文件、不读时钟（now 由调用方给）。
export function evaluateWhatsNew(options) {
  const opts = options || {}
  const runningVersion = opts.runningVersion
  const entries = recentWhatsNewEntries(opts.entries)
  const now = Number.isFinite(opts.now) ? opts.now : Date.now()
  const recordEntries = entries.filter((entry) => compareSemver(entry.minVersion, runningVersion) <= 0)
  if (!parseSemver(runningVersion)) {
    return { state: null, changed: false, notice: null, recordEntries: [], unseenRecord: false }
  }
  const prior = normalizeWhatsNewState(opts.state)
  if (!prior) {
    // 全新安装（或状态损坏）：只记下当前版本，什么都不弹，记录也不亮黑点。
    return { state: freshState(runningVersion), changed: true, notice: null, recordEntries, unseenRecord: false }
  }
  const state = {
    lastRunVersion: prior.lastRunVersion,
    pendingIds: [...prior.pendingIds],
    dismissedIds: [...prior.dismissedIds],
    firstShownAt: { ...prior.firstShownAt },
    recordSeenUpTo: prior.recordSeenUpTo,
  }
  const delta = compareSemver(runningVersion, prior.lastRunVersion)
  if (delta < 0) {
    // 回滚/降级：不弹，清队列，基线跟到当前版本；之后再升级按新区间重新判定
    // （已关闭的条目仍在 dismissedIds 里，不会复活）。
    state.pendingIds = []
    state.firstShownAt = {}
    state.lastRunVersion = runningVersion
    if (state.recordSeenUpTo && compareSemver(state.recordSeenUpTo, runningVersion) > 0) {
      state.recordSeenUpTo = runningVersion
    }
  } else if (delta > 0) {
    for (const entry of entries) {
      if (compareSemver(entry.minVersion, prior.lastRunVersion) > 0
        && compareSemver(entry.minVersion, runningVersion) <= 0
        && !state.dismissedIds.includes(entry.id)
        && !state.pendingIds.includes(entry.id)) {
        state.pendingIds.push(entry.id)
      }
    }
    state.lastRunVersion = runningVersion
  }
  // 过期收起：第一次显示满 7 天仍未关的条目移出队列（记录黑点不受影响）。
  state.pendingIds = state.pendingIds.filter((id) => {
    const shownAt = state.firstShownAt[id]
    return !(Number.isFinite(shownAt) && now - shownAt >= WHATS_NEW_TTL_MS)
  })
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  state.pendingIds = state.pendingIds.filter((id) => byId.has(id) && !state.dismissedIds.includes(id))
  // 优先级：更新失败 > 重启生效 > 亮点。被压住时不显示、也不开始 7 天计时，
  // 顺延到真正生效后的第一次启动。
  const suppressed = opts.pendingRestart === true || opts.updateFailed === true
  let notice = null
  if (!suppressed && state.pendingIds.length > 0) {
    const noticeEntries = state.pendingIds.map((id) => byId.get(id))
      .sort((a, b) => compareSemver(b.minVersion, a.minVersion))
    for (const entry of noticeEntries) {
      if (!Number.isFinite(state.firstShownAt[entry.id])) state.firstShownAt[entry.id] = now
    }
    notice = { ids: noticeEntries.map((entry) => entry.id), entries: noticeEntries }
  }
  const unseenRecord = recordEntries.some((entry) => !state.recordSeenUpTo
    || compareSemver(entry.minVersion, state.recordSeenUpTo) > 0)
  const changed = JSON.stringify(state) !== JSON.stringify(prior)
  return { state, changed, notice, recordEntries, unseenRecord }
}

// × 关闭：条目进 dismissedIds 并移出队列，永不再弹（记录黑点独立，不受影响）。
export function dismissWhatsNew(state, ids) {
  const prior = normalizeWhatsNewState(state)
  if (!prior) return { state: null, changed: false }
  const wanted = new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string'))
  const next = {
    ...prior,
    pendingIds: prior.pendingIds.filter((id) => !wanted.has(id)),
    dismissedIds: [...new Set([...prior.dismissedIds, ...wanted])],
    firstShownAt: { ...prior.firstShownAt },
  }
  for (const id of wanted) delete next.firstShownAt[id]
  return { state: next, changed: JSON.stringify(next) !== JSON.stringify(prior) }
}

// 展开看过更新记录：黑点消失。只推进 recordSeenUpTo，不碰提醒队列。
export function markWhatsNewRecordSeen(state, runningVersion) {
  const prior = normalizeWhatsNewState(state)
  if (!prior || !parseSemver(runningVersion)) return { state: null, changed: false }
  if (prior.recordSeenUpTo && compareSemver(prior.recordSeenUpTo, runningVersion) >= 0) {
    return { state: prior, changed: false }
  }
  return { state: { ...prior, recordSeenUpTo: runningVersion }, changed: true }
}

// 手动更新模式：装之前看「更新到 X 会新增」——区间 (running, latest] 内的条目。
export function pendingWhatsNewEntries(runningVersion, latestVersion, entries) {
  if (!parseSemver(runningVersion) || !parseSemver(latestVersion)) return []
  if (compareSemver(latestVersion, runningVersion) <= 0) return []
  return recentWhatsNewEntries(entries).filter((entry) =>
    compareSemver(entry.minVersion, runningVersion) > 0
    && compareSemver(entry.minVersion, latestVersion) <= 0)
}
