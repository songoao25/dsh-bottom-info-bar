// Bottom Info Bar（底部信息栏插件）— host half（静态 bundle 形态）
// 业务：余额真实 API / 峰谷定价 / llm/stream 记账 / 会话聚合 / 显示名识别 / 订阅额度显示
// RPC：webServer HTTP 路由（GET/POST /_dsh/dsh-bottom-info-bar/<method>，JSON 进出，宿主认证边界）
// 依赖：inject ['credentials']；timer 服务按宿主版本可选注入（见 schedulePeriodicRefresh）
// 记账持久化：追加账本 + 可恢复快照落盘 ~/.dsh/dsh-bottom-info-bar/（可用环境变量
// DSH_BOTTOM_INFO_BAR_DATA_DIR 覆盖目录），重启/中断后真实累计花费不丢失。
// 订阅额度：本插件只读令牌（~/.codex/auth.json / opencode auth.json）查询额度、仅作显示；
// 令牌的绑定/续期/写回由独立插件 dsh-chatgpt-sub 维护，本插件不写回、不续期、不注入凭据。
import { appendFileSync, chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, readSync, realpathSync, renameSync, rmSync, statSync, writeSync } from 'node:fs'
import { createHash, createHmac, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'

// v1.9.0 PR2：字段注册表/预设色名单一来源（ESM 直接 import，构建时把 constants.js 一并复制进 lib/）
import { CREDENTIAL_CATALOG, FIELD_REGISTRY, PRESET_COLOR_NAMES, PROVIDER_IDENTITY, DISPLAY_CURRENCIES } from './constants.js'
import {
  cookieHeader, cursorSessionCookie, groqOrganizationId, parseAgyUsage, parseAugmentCredits, parseCursorUsageSummary,
  parseJetbrainsQuotaXml, parseLongcatSummary, parseLovableCredits, parsePerplexityCredits, parseScnetPlans, parseSiliconflowWallet,
  parseTraeEntitlement, parseTraeIdeUsage, parseTypesafeBilling, parseWindsurfPlan, parseWindsurfSession, parseWorkbuddySummary, parseZedCredentials,
  parseZedUser, readAgyUsageJson, readAugmentSession, readCodebuddyLogin, readCursorAccessToken, readJetbrainsQuota,
  readTraeCliToken, readWindsurfCachedPlan, readWorkbuddyLogin, sumGroqMonthCost, lovableWorkspaceId,
  parseQianfanPlan, parseSensenovaPools, parseGeminiQuota, geminiProjectId, readGeminiOauthCreds,
  parseRightcodeSummary, parseAicodemirrorWallet, readGeminiOauthClient,
  parseComateBalance, parseSiliconflowConsoleBalance, parseVolcengineBalance,
  parseMuseCliUsage, parseMuseKeyUsage, readMuseUsageJson, readMuseAccessToken, parseReplitUsage,
  parseHuaweiCloudBalance, parseUcloudBalance, parseAi302UserBalance, parseAi302Refresh,
  parseStreamlakeWallet, cookieValue, parseYoudaoRemaining, parseCtyunPlanUsage, parseAntLingBalance,
  parseCerebrasFlight, parseCerebrasPersonalOrg, cerebrasLoginRequired, parseCerebrasCustomerId,
  parseCerebrasCreditBalance, cerebrasActionId, parseAzureOpenAiSpend,
} from './session-accounts.js'
// 版本身份与语义化比较的唯一来源（包名/registry 地址/包版本/semver 比较，见 src/version.js）
import { PACKAGE_DIR, PACKAGE_FILE, PACKAGE_NAME, UPDATE_REGISTRY_URL, compareSemver, packageVersion } from './version.js'
// 自更新引擎（宿主没有「更新」动作，插件自己更新自己；见 docs/DECISIONS-AUTO-UPDATE.md）
import { classifyRestart, createSelfUpdater, selfUpdateDelayMs } from './self-update.js'
import { SELF_UPDATE_DEFAULT_RETRY_MS, autoUpdateThroughDshHost, resolveDshUpdateRoute, selfUpdateIntervalMs } from './self-update.js'
// 更新亮点通知（2026-12-23 方向一「一句话」）：数据与判定全在 whats-new.js 纯逻辑里，
// host 只负责状态落盘与把结论塞进更新状态 payload，客户端不做版本比较。
import { dismissWhatsNew, evaluateWhatsNew, markWhatsNewRecordSeen, pendingWhatsNewEntries } from './whats-new.js'
// 启动诊断采样器（默认关闭，见文件头；run-all 会在测试里打开桩定时器验证）
import { createStartupTrace } from './startup-trace.js'
import * as hostLocale from './host-locale.js'
import { accountForProvider, BUILTIN_PRICING_CHECKED_AT, createAccounting, currentPeriod, HOLIDAYS_THROUGH_YEAR, isPricingStale, providerIdentityFor, safeMapKey } from './accounting.js'
import { createLedgerClient } from './ledger-client.js'
import { registerNative } from './native.js'
const t = hostLocale.createHostTranslator()

const DATA_DIR = process.env.DSH_BOTTOM_INFO_BAR_DATA_DIR || join(dshHomeDir(), 'dsh-bottom-info-bar')
const DATA_FILE = join(DATA_DIR, 'usage-records.json')
const DATA_BACKUP_FILE = DATA_FILE + '.bak'
const DATA_TEMP_FILE = DATA_FILE + '.tmp'
const DATA_TEMP_PREFIX = DATA_TEMP_FILE + '.'
// Legacy snapshots, journal and frozen summaries are retained as migration/recovery sources.
// After successful migration, usage-ledger.sqlite is authoritative.
const USAGE_JOURNAL_FILE = join(DATA_DIR, 'usage-records.journal.jsonl')
// Legacy frozen-day summaries are authoritative when importing archived history.
const USAGE_SUMMARIES_FILE = join(DATA_DIR, 'usage-summaries.json')
const USAGE_SUMMARIES_BACKUP_FILE = USAGE_SUMMARIES_FILE + '.bak'
const USAGE_SUMMARIES_TEMP_PREFIX = USAGE_SUMMARIES_FILE + '.tmp.'
const USAGE_ARCHIVE_DIR = join(DATA_DIR, 'usage-archive')
// Clear is a multi-file operation (snapshot + journal + summaries + cold archive).
// The marker prevents a crash halfway through the operation from resurrecting
// old spend records on the next host start.
const LEDGER_CLEAR_MARKER_FILE = join(DATA_DIR, 'usage-records.clear-marker')
// v1.9.0 PR2：设置文件（字段显隐/颜色/信息密度），与记账数据同目录但互不干扰
const SETTINGS_FILE = join(DATA_DIR, 'settings.json')
// 更新亮点状态（lastRunVersion/待提醒/已关闭/首次显示/记录已看）：损坏按全新安装静默。
const WHATS_NEW_STATE_FILE = join(DATA_DIR, 'whats-new-state.json')
const SETTINGS_FORMAT_VERSION = 1
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/
const CUSTOM_TEXT_MAX_LEN = 64
const DEFAULT_TIME_ZONES = { main: 'Asia/Shanghai', world: 'UTC' }
const MS_PER_DAY = 86400 * 1000
const BEIJING_OFFSET_MS = 8 * 3600 * 1000
// recordAccount 为 null 的“无主记录”在桶/会话索引里的键（accountForProvider 永不返回空串，无碰撞）
const NULL_ACCOUNT_KEY = ''
// PACKAGE_FILE/DIR：自更新的目标边界（写文件一律经 resolveSafePath 限定在它之内），定义见 version.js
const UPDATE_CHECK_TIMEOUT_MS = 5000
// 所有对外 HTTP 请求的统一超时。集中一处，避免每个调用点各自记一个数。
const HTTP_TIMEOUT_MS = 15000

// 超时信号的唯一入口（2026-09-25 审计 P0-2）。
// `AbortSignal.timeout` 在部分内嵌运行时里并不存在；裸用会在**多个** fetch 上同时抛，
// 用户看到的现象是「余额、订阅、账单一起报错」，而根因只是一个缺失的 API。
// 守卫只能写一次 —— 写 14 次就一定会漏掉第 15 次。缺失时返回 undefined（fetch 会忽略该字段），
// 即「没有超时」而不是「直接崩」，这是降级而不是放弃。
function timeoutSignal(ms) {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(ms)
    : undefined
}

// stableVersion / compareVersions 的旧名已并入 version.js（parseSemver / compareSemver），
// tests/test-update-check.cjs 改为直接从 version.js 取行为，见该文件头部说明。

// 自更新只在「本包确实被当作 profile 插件装载」时启用：
//   · 真实安装 → <DSH_HOME>/profiles/<profile>/node_modules/<包名>（实体目录）；
//   · link: 安装 → 该路径是软链，解析后落在用户自己的代码仓库里 —— 自更新会改写用户的工作副本，
//     必须跳过（那类安装的更新方式是 git pull / 一键脚本，见 linkUpdateCommandFor）。
// 这条判定同时挡住开发与测试环境（直接在仓库里跑），是比环境变量更根本的一道安全阀。
function isLoadedAsProfilePlugin() {
  try {
    const real = realpathSync(PACKAGE_DIR)
    const profilesRoot = realpathSync(join(dshHomeDir(), 'profiles')) + sep
    // Windows 与 macOS 默认文件系统不区分大小写：盘符或目录大小写不一致
    // （如 C:\ 与 c:\）时逐字比较会误判为「非 profile 安装」，自更新被静默关闭。
    // 平台分支只在这一处做一次，调用方只读布尔结果。
    if (process.platform === 'win32' || process.platform === 'darwin') {
      return real.toLowerCase().startsWith(profilesRoot.toLowerCase())
    }
    return real.startsWith(profilesRoot)
  } catch { return false }
}

// compareVersions 的旧名已并入 version.js 的 compareSemver，下两处调用已同步改名。

// 运行中的 profile 名。DSH CLI 强制要求 --profile <name>，拿不到时（灰度桌面端是
// Electron 启动，参数里没有 --profile）先看本机实际有几个 profile：恰好只有一个时用它
// （桌面端只有 desktop，网页端只有 web）；多个或读不到时退回 web（安装脚本默认值）。
// 平台分支只在这一处做一次：目录探测失败绝不抛错，只影响更新命令里 profile 名的准确度。
function runningProfileName() {
  const argv = Array.isArray(process.argv) ? process.argv : []
  const index = argv.indexOf('--profile')
  const value = index >= 0 && typeof argv[index + 1] === 'string' ? argv[index + 1].trim() : ''
  if (value.length > 0) return value
  try {
    const entries = readdirSync(join(dshHomeDir(), 'profiles'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.length > 0 && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
    if (entries.length === 1) return entries[0]
  } catch { /* 读不到目录就按旧逻辑退回 web */ }
  return 'web'
}

function dshHomeDir() {
  const configured = typeof process.env.DSH_HOME === 'string' ? process.env.DSH_HOME.trim() : ''
  return configured.length > 0 ? configured : join(homedir(), '.dsh')
}
// ---------- 路径唯一入口（P0-3，用户拍板：网页端与桌面端分开） ----------
// 本插件自己的数据（账本/设置/价目缓存/更新状态）跟随「所在端的家目录」：
// DSH_HOME 有值 → 数据落该端名下，网页端与桌面端各归各，互不读写；
// 无值 → 沿用历史默认（与原来逐字相同，老用户路径一字不差，不搬家）。
// 环境变量 DSH_BOTTOM_INFO_BAR_DATA_DIR 永远优先（测试与特殊部署用）。
// 登录态文件（~/.codex/auth.json 等）是「人」的身份不是「端」的数据，只读不写，原地不动——
// 换端不断登，账本分开算，两件事不要混在一起。

// 「更新命令」取决于本插件是怎么装上的，两者不能混用：
//   - npm 安装       → dsh plugin add …@latest；
//   - link:（本地代码 / 一键脚本安装）→ git 快进到远端默认分支。这类安装若改用 npm 命令，会把符号
//     链接换成 registry 版本，用户本地那份代码从此不再生效（本仓库 install.sh 即此类）。
// 读不到 profile 配置时按 npm 处理：那是最常见、也是唯一能从 npm 自动更新的形态。
//
// link: 形态的两条硬约束（2026-09-22 用户实测「点了标签复制命令、也执行了，但没有更新」后修正）：
//   ① 不能依赖「当前分支有可用的上游」：`git pull --ff-only` 在分支没有推到远端时直接失败
//      （Your configuration specifies to merge with the ref … but no such ref was fetched），
//      而开发分支本来就不该被推到远端——用户遇到的正是这条；
//   ② 要装的是「已发布版本」＝远端默认分支：当前不在默认分支时先 checkout 过去再快进，否则即使
//      fetch 成功，装的仍是分支上的旧代码。
// 全部探测只用只读文件读取完成（host 绝不执行任何命令，见 test-update-check 的守卫）；读不出
// 默认分支时退回保守命令。真正改动用户副本的只有用户自己粘贴的那条命令，且始终是 --ff-only。
const GIT_LAYOUT_WALK_UP_LIMIT = 40

function readTextFileOrNull(file) {
  try { return readFileSync(file, 'utf8') } catch { return null }
}

// 从 link 目标向上找 git 工作副本，返回 { root, gitDir, commonDir }；不是 git 副本时返回 null。
function findGitLayout(target) {
  let dir = target
  for (let step = 0; step < GIT_LAYOUT_WALK_UP_LIMIT; step++) {
    const marker = join(dir, '.git')
    if (existsSync(marker)) {
      let isDirectory = false
      try { isDirectory = statSync(marker).isDirectory() } catch { return null }
      let gitDir = marker
      if (!isDirectory) {
        // 链接工作树 / 子模块：.git 是一个指向真实 gitdir 的文件
        const text = readTextFileOrNull(marker)
        const match = text ? text.match(/^gitdir:\s*(.+?)\s*$/m) : null
        if (!match) return null
        gitDir = isAbsolute(match[1]) ? match[1] : resolve(dir, match[1])
      }
      // 链接工作树：config 与远端 refs 都在 commondir 里（HEAD 仍在 gitDir）
      let commonDir = gitDir
      const common = readTextFileOrNull(join(gitDir, 'commondir'))
      if (common && common.trim().length > 0) {
        commonDir = isAbsolute(common.trim()) ? common.trim() : resolve(gitDir, common.trim())
      }
      return { root: dir, gitDir: gitDir, commonDir: commonDir }
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

function currentBranchOf(layout) {
  const text = readTextFileOrNull(join(layout.gitDir, 'HEAD'))
  const match = text ? text.match(/^ref:\s*refs\/heads\/(.+?)\s*$/m) : null
  return match ? match[1] : null // detached HEAD → null
}

function remotesOf(layout) {
  const text = readTextFileOrNull(join(layout.commonDir, 'config'))
  if (!text) return []
  const names = []
  for (const match of text.matchAll(/^\[remote\s+"([^"]+)"\]/gm)) names.push(match[1])
  return names
}

// 远端默认分支：优先 refs/remotes/<r>/HEAD（clone 时写好），其次 main / master（松散 ref 或 packed-refs）。
function defaultBranchOf(layout, remote) {
  const head = readTextFileOrNull(join(layout.commonDir, 'refs', 'remotes', remote, 'HEAD'))
  const symbolic = head ? head.match(/^ref:\s*refs\/remotes\/[^/]+\/(.+?)\s*$/m) : null
  if (symbolic) return symbolic[1]
  const packed = readTextFileOrNull(join(layout.commonDir, 'packed-refs')) || ''
  const escapedRemote = remote.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const candidate of ['main', 'master']) {
    if (existsSync(join(layout.commonDir, 'refs', 'remotes', remote, candidate))) return candidate
    if (new RegExp(' refs/remotes/' + escapedRemote + '/' + candidate + '$', 'm').test(packed)) return candidate
  }
  return null
}

// link: 安装的 git 同步命令：目标就是仓库根（包在仓库根，见 README「安装」），
// 但仍以探测到的仓库根为准——历史安装可能指向仓库内的子目录；路径可能含空格，必须做 shell 转义。
function linkGitSyncCommandFor(target) {
  const fallback = 'git -C ' + shellQuote(target) + ' pull --ff-only'
  const layout = findGitLayout(target)
  if (!layout) return fallback
  const quotedRoot = shellQuote(layout.root)
  const remotes = remotesOf(layout)
  const remote = remotes.indexOf('origin') >= 0 ? 'origin' : remotes[0]
  if (!remote) return 'git -C ' + quotedRoot + ' pull --ff-only'
  const branch = defaultBranchOf(layout, remote)
  if (!branch) return 'git -C ' + quotedRoot + ' pull --ff-only'
  const steps = ['git -C ' + quotedRoot + ' fetch ' + remote]
  if (currentBranchOf(layout) !== branch) steps.push('git -C ' + quotedRoot + ' checkout ' + shellQuote(branch))
  steps.push('git -C ' + quotedRoot + ' merge --ff-only ' + remote + '/' + shellQuote(branch))
  return steps.join(' && ')
}

// link: 的完整更新命令 = git 同步 + 重建 lib。
// package.json 的 main 指向 lib/index.js；lib/ 已入库（保证直接装 GitHub 地址就能用），
// 但本地副本可能改过 src 没重建，重建一次才保证「拉到的代码」与「加载的产物」一致
// （install.sh 里同样是先 build 再 add）。
function linkUpdateCommandFor(target) {
  const gitCommand = linkGitSyncCommandFor(target)
  const buildScript = join(target, 'scripts', 'build.mjs')
  if (!existsSync(buildScript)) return gitCommand
  return gitCommand + ' && node ' + shellQuote(buildScript)
}

// 命令行里的路径必须转义：克隆目录可能带空格（/Users/John Doe/dev/…）。
// POSIX 用单引号（内部单引号按 '\'' 拼接）；Windows 用双引号（PowerShell / cmd 都认）。
function shellQuote(value) {
  const text = String(value)
  if (/^[A-Za-z0-9@%_+=:,./-]+$/.test(text)) return text
  if (process.platform === 'win32') return '"' + text.replace(/"/g, '""') + '"'
  return "'" + text.replace(/'/g, "'\\''") + "'"
}

// 非注册表来源的安装（DSH 插件页填 GitHub 地址 / tarball 地址）：更新 = 用同一条 add 命令重装。
// 不能给 npm 那条命令：注册表安装路径把「已安装」当拒绝理由，用户照抄只会得到一句「该插件已安装」。
const REINSTALL_PREFIXES = ['github:', 'gitlab:', 'bitbucket:', 'gist:', 'git+', 'git@', 'http://', 'https://']

function isReinstallSpec(spec) {
  const lower = spec.toLowerCase()
  return REINSTALL_PREFIXES.some((prefix) => lower.startsWith(prefix))
}

function updateCommandForInstall() {
  const profile = runningProfileName()
  const npmCommand = 'dsh plugin --profile ' + profile + ' add dsh-bottom-info-bar@latest'
  try {
    const profileFile = join(dshHomeDir(), 'profiles', profile, 'package.json')
    const pkg = JSON.parse(readFileSync(profileFile, 'utf8'))
    const spec = pkg && pkg.dependencies && pkg.dependencies['dsh-bottom-info-bar']
    if (typeof spec === 'string') {
      const trimmed = spec.trim()
      if (trimmed.startsWith('link:')) {
        const target = trimmed.slice('link:'.length).trim()
        if (target.length > 0) return { installMode: 'link', updateCommand: linkUpdateCommandFor(target) }
      }
      if (isReinstallSpec(trimmed)) {
        return { installMode: 'git', updateCommand: 'dsh plugin --profile ' + profile + ' add ' + shellQuote(trimmed) }
      }
    }
  } catch (err) { /* 读不到就按 npm 处理 */ }
  return { installMode: 'npm', updateCommand: npmCommand }
}

// npm 上的最新版本：进程内缓存 + TTL 定期重查。
// 两个「版本」的时间尺度必须分开，否则就会出现「本地更新完了，提醒还挂着」：
//   · latest（npm 发布版）——变化慢，按 TTL 重查（默认 15 分钟），新版本不必等宿主重启才出现；
//   · current（本机已安装版）——每次 RPC 都从磁盘重读，更新完本地副本后提醒会自己消失。
// 2026-09-24 用户报的正是这里：旧实现只在进程启动时查一次 npm，客户端也只读一次结果，
// 于是更新完本地副本后，提醒要等刷新页面（甚至重启宿主）才消失。
const UPDATE_LATEST_TTL_MS = 15 * 60 * 1000
const UPDATE_LATEST_RETRY_MS = 60 * 1000

// TTL 可被测试覆盖（生产不设置）：0 表示每次都重查。
function updateLatestTtlMs() {
  const raw = Number(process.env.DSH_BOTTOM_INFO_BAR_UPDATE_TTL_MS)
  return Number.isFinite(raw) && raw >= 0 ? raw : UPDATE_LATEST_TTL_MS
}

const updateLatestCache = { value: null, expiresAt: 0, pending: null }

// 查一次 npm。任何失败都返回 null —— 提醒宁可不显示，也不误报。
function fetchLatestVersion() {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), UPDATE_CHECK_TIMEOUT_MS)
  return fetch(UPDATE_REGISTRY_URL, {
    headers: { accept: 'application/json' },
    signal: controller.signal,
  }).then((response) => (response.ok ? response.json() : null))
    .then((body) => (body && typeof body.version === 'string' ? body.version : null))
    .catch(() => null)
    .finally(() => clearTimeout(timer))
}

// 读最新版本：命中缓存直接返回；过期则重查（并发调用共用同一次请求）。
// 查失败时保留上一次的已知值（网络抖动不该让提醒闪烁），并把下次重试提前到 1 分钟。
function latestVersion() {
  const now = Date.now()
  if (now < updateLatestCache.expiresAt) return Promise.resolve(updateLatestCache.value)
  if (updateLatestCache.pending) return updateLatestCache.pending
  const pending = fetchLatestVersion().then((value) => {
    if (value !== null) updateLatestCache.value = value
    updateLatestCache.expiresAt = Date.now() + (value !== null ? updateLatestTtlMs() : UPDATE_LATEST_RETRY_MS)
    return updateLatestCache.value
  }).finally(() => { updateLatestCache.pending = null })
  updateLatestCache.pending = pending
  return pending
}

// ---------- 双模式（余额制 / 订阅制）配置 ----------
// 订阅制 provider 集合：这些 provider 走"额度窗口"显示而非余额（共享常量注入，见 src/constants.js）
const SUBSCRIPTION_PROVIDERS = /*__SUBSCRIPTION_PROVIDERS__*/[];
// 云账单 provider 集合：这些 provider 走"账单型"显示（本月真实花费 / 预算%），与余额型/额度型互斥（FR-14 共享常量注入）
const BILLING_PROVIDERS = /*__BILLING_PROVIDERS__*/[];
// 窗口标签：模块顶层用硬编码中文兜底（避免加载时触发 translate）；
// apply 内部会重新计算以响应当前语言偏好（见 windowLabels 定义）。
const WINDOW_LABELS = { five_hour: '5 小时', daily: '日', seven_day: '周', monthly: '月' }
// 订阅窗口预警阈值由客户端本判定（剩余 ≤20% → 警示红 + 无框“低”字，见 client 的 LOW_QUOTA_PERCENT）；
// host 仅下发额度/重置数据，不重复判定，故移除原 WINDOW_ALERT_PERCENT=90 的死常量。
const CODEX_PLAN_NAMES = { plus: 'ChatGPT Plus', pro: 'ChatGPT Pro', team: 'ChatGPT Team', enterprise: 'ChatGPT Enterprise' }
const SUBSCRIPTION_REFRESH_MS = 60000 // 订阅额度快照刷新周期（与余额一致）
const SUBSCRIPTION_RETRY_BACKOFF_MS = 60000 // 订阅刷新失败后的退避期：减少重复请求，也避免“刷新失败”提示闪烁
// 订阅源 auth 文件路径（可用环境变量覆盖——测试隔离用，避免测试误读真实登录态）；
// 本插件只读令牌查询额度，令牌的绑定/续期由独立插件 dsh-chatgpt-sub 维护
const CODEX_AUTH_FILE = process.env.DSH_BOTTOM_INFO_BAR_CODEX_AUTH || join(homedir(), '.codex', 'auth.json')
// 平台共享目录：POSIX 沿用 ~/.local/share；Windows 走 %LOCALAPPDATA%。
// 平台分支只在这里做一次，调用方只读结果。
function platformShareDir() {
  if (process.platform === 'win32' && typeof process.env.LOCALAPPDATA === 'string' && process.env.LOCALAPPDATA.length > 0) return process.env.LOCALAPPDATA
  return join(homedir(), '.local', 'share')
}
// opencode 登录文件候选位置（按序试读，先命中即用）：显式环境变量 → 平台共享目录 → 历史 POSIX 路径。
// Windows 下真实位置未经实测，用「新老都试」代替「猜一个」：原来认得出来的现在还认得出来，
// 原来认不出来的现在多一次机会。非 Windows 平台候选归一，与原来逐字相同。
function opencodeAuthFiles() {
  if (typeof process.env.DSH_BOTTOM_INFO_BAR_OPENCODE_AUTH === 'string' && process.env.DSH_BOTTOM_INFO_BAR_OPENCODE_AUTH.length > 0) {
    return [process.env.DSH_BOTTOM_INFO_BAR_OPENCODE_AUTH]
  }
  const files = [join(platformShareDir(), 'opencode', 'auth.json')]
  const legacy = join(homedir(), '.local', 'share', 'opencode', 'auth.json')
  if (files[0] !== legacy) files.push(legacy)
  return files
}
const COMMAND_CODE_AUTH_FILE = process.env.DSH_BOTTOM_INFO_BAR_COMMAND_CODE_AUTH || join(homedir(), '.commandcode', 'auth.json')
const COMMAND_CODE_API_BASE = 'https://api.commandcode.ai'
const COMMAND_CODE_PLAN_TOTAL_CREDITS = {
  'individual-go': 10,
  'individual-goat': 70,
  'individual-pro': 30,
  'individual-pro-v1': 80,
  'individual-provider': 15,
  'individual-max': 150,
  'individual-ultra': 300,
  'teams-pro': 40,
}
const COMMAND_CODE_PLAN_NAMES = {
  'individual-go': 'Go',
  'individual-goat': 'GOAT',
  'individual-pro': 'Pro',
  'individual-pro-v1': 'Pro',
  'individual-provider': 'Provider',
  'individual-max': 'Max',
  'individual-ultra': 'Ultra',
  'teams-pro': 'Teams Pro',
}

// ---------- 服务商账户映射（v1.6 分账核心）：DSH provider id → 账户键；未知返回 null ----------
// 三条映射只查 PROVIDER_IDENTITY（定义见 constants.js）。实现已下沉到 src/accounting.js：
// 账本 worker 做旧数据迁移/未计价回填时也用同一份映射（issue #260），避免两边账户归属漂移。

// ---------- 余额来源映射（与 accountForProvider 是两条独立的轴，严禁合并） ----------
// accountForProvider 回答的是「这笔花费记在哪个账户名下」，而花费索引是**增量落盘**的：
// 给一张老记录已经用过的 provider 新增账户键，历史记录不会跟着搬家（它们留在「无主」桶里），
// 同时账户过滤被打开 —— 用户看到的是「本会话花费突然归零」。
// 余额来源只回答「从哪里读余额」，与花费归属互不读写，因此单独一张表。
// 目前只有一项：DSH 桌面端内置的 DeepSeek 账号（无 API Key，余额走宿主账号服务）。
const PLATFORM_BALANCE_PROVIDERS = ['deepseek-account']
function balanceAccountForProvider(pid) {
  if (pid && PLATFORM_BALANCE_PROVIDERS.indexOf(pid) >= 0) return pid
  return accountForProvider(pid)
}
// 服务商在账单（usage）里直接报告真实金额时，按服务商固定币种回填。
// 仅列明确用美元计价的聚合商（如 OpenRouter）；未登记的走价目表币种回退。
// 动机：聚合商路由模型数量庞大、价目无法静态维护——官方报出的钱 > 本地任何换算。
const PROVIDER_REPORTED_CURRENCY = { openrouter: 'USD' }

// 订阅 provider → 订阅源标识（codex / opencode-go / zai / xiaomi-{cn,sgp,ams} / minimax）；非订阅 provider → null
// v1.7：小米 Token Plan 按地区分源（各地区独立 baseUrl 与凭据，避免跨地区串数据）
// v1.16.0：MiniMax 双站点各自独立成源（对齐 xiaomi 地区隔离先例，快照/退避/并发去重互不串）
function subscriptionSourceFor(providerId) {
  const meta = providerIdentityFor(providerId)
  return meta ? meta.subscription : null
}

// 云账单 provider → 账单源标识（together / fireworks / amazon-bedrock / cloudflare）；非账单型 → null（FR-14）
function billingSourceFor(providerId) {
  const meta = providerIdentityFor(providerId)
  return meta ? meta.billing : null
}

// ---------- M5：DSH 目录名 → 展示名（模型名/服务商名与模型切换器完全一致） ----------
// 模型切换器显示 DSH LLM 目录的 model.name（DSH 0.1.5-rc.2 中如 id=deepseek-flash 的 name="DeepSeek-V41-Flash"）。
// 以下两个纯函数只做"缓存优先 → 回退"解析；缓存由 apply 内异步填充（llm.listModels / llm.listProviders）。
// modelDisplay：优先缓存里的 DSH 目录 name；缓存缺失/未知模型回退原始 model id（不做自建美化）
function modelDisplayFromCache(model, provider, cache, translate) {
  if (translate === undefined) translate = t
  if (model && provider && cache) {
    const provMap = Object.hasOwn(cache, provider) ? cache[provider] : null
    if (provMap && Object.hasOwn(provMap, model) && typeof provMap[model] === 'string' && provMap[model].length > 0) return provMap[model]
  }
  return model || translate('ui.unknownModel')
}
// providerDisplay：优先 DSH 目录 name（llm.listProviders()）；缺失回退静态映射；再回退大写首字母
function providerDisplayFromCache(providerId, cache, staticMap, translate) {
  if (translate === undefined) translate = t
  if (!providerId) return translate('host.unknownProvider')
  if (cache && Object.hasOwn(cache, providerId) && typeof cache[providerId] === 'string' && cache[providerId].length > 0) return cache[providerId]
  if (staticMap && Object.hasOwn(staticMap, providerId) && staticMap[providerId]) return translate.json ? translate.json('displayName', staticMap[providerId]) : staticMap[providerId]
  return providerId.charAt(0).toUpperCase() + providerId.slice(1)
}

// 余额制/订阅制/账单制判定：只根据当前会话的 provider 自动识别。
// v1.7：FR-14 三态互斥——订阅 provider → subscription（额度窗），云账单 provider → billing（本月花费），其余 → balance。
// 这里不保留手动覆盖参数，避免用户选择的模型与账单通道脱节。
function detectBillingMode(providerId) {
  if (billingSourceFor(providerId)) {
    return { mode: 'billing', provider: providerId || '', reason: 'provider:' + (providerId || 'unknown') }
  }
  const sub = subscriptionSourceFor(providerId) !== null
  return { mode: sub ? 'subscription' : 'balance', provider: providerId || '', reason: 'provider:' + (providerId || 'unknown') }
}

// 本地令牌中的 plan_type → 显示名（未收录的 plan 类型按大写首字母兜底）
function planDisplayName(planType) {
  if (typeof planType === 'string' && planType.length > 0) {
    const known = Object.hasOwn(CODEX_PLAN_NAMES, planType) ? CODEX_PLAN_NAMES[planType] : null
    if (known) return known
    return 'ChatGPT ' + planType.charAt(0).toUpperCase() + planType.slice(1)
  }
  return 'ChatGPT Plus/Pro'
}

// OpenCode Go 窗口键（rolling=5小时滚动窗口 / weekly / monthly）
function openCodeGoWindowKey(apiKey) {
  if (apiKey === 'rolling') return 'five_hour'
  if (apiKey === 'weekly') return 'seven_day'
  if (apiKey === 'monthly') return 'monthly'
  return null
}

// 归一化重置时刻：数值（秒或毫秒）→ 毫秒；纯数字字符串同样按数值处理；ISO 字符串 → 毫秒；无法解析 → null
// 纯数字字符串必须走数值分支：Date.parse('1789284984350') 是 NaN，会让倒计时变 null，
// 而客户端简洁模式以 resetsAt 为选窗前提（无重置时刻 → 整组窗口消失），故不能只认 number。
function normalizeResetAt(value) {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed.length > 0 && /^\d+$/.test(trimmed)) {
      const numeric = Number(trimmed)
      if (isFinite(numeric) && numeric >= 0) return numeric < 1e12 ? numeric * 1000 : numeric
      return null
    }
    const t = Date.parse(value)
    return isNaN(t) || t < 0 ? null : t
  }
  if (typeof value === 'number' && isFinite(value) && value >= 0) return value < 1e12 ? value * 1000 : value
  return null
}

// OpenCode Go usage 的窗口状态：'ok' = 正常；'rate-limited' = 该窗口额度已耗尽（不是错误）。
// 2026-10-25 修复：此前把所有非 'ok' 状态一律跳过，于是周额度归零时窗口反而从信息栏消失——
// 最需要提示用户的状态被当成异常丢了。已知接口只返回 ok / rate-limited（第三方实现 OmniRoute
// 的 UsageStatus 同此）；把耗尽状态归一为「已用 100%」，接口给的 percent 不再可信（实测可能
// 是 5 之类的低值）。未知/错误状态仍跳过，避免把坏数据当成额度显示。
function openCodeGoWindowStatus(value) {
  if (typeof value !== 'string') return 'ok'
  const normalized = value.trim().toLowerCase().replace(/[^a-z]/g, '')
  if (normalized === '' || normalized === 'ok') return 'ok'
  if (normalized === 'ratelimited') return 'exhausted'
  return 'error'
}

// 解析 OpenCode Go usage 响应：usage.rolling / weekly / monthly → 统一窗口数组
// 结构异常返回 null；耗尽窗口保留为 100% 已用（0% 剩余），不因额度归零而消失。
function parseOpenCodeGoUsage(body, windowLabels) {
  if (!body || typeof body !== 'object') return null
  const usage = body.usage
  if (!usage || typeof usage !== 'object') return null
  const windows = []
  for (const apiKey of ['rolling', 'weekly', 'monthly']) {
    const win = usage[apiKey]
    if (!win || typeof win !== 'object') continue
    const status = openCodeGoWindowStatus(win.status)
    if (status === 'error') continue
    const percent = status === 'exhausted' ? 100 : parsePercent(win.percent)
    if (percent == null) continue
    const key = openCodeGoWindowKey(apiKey)
    windows.push({
      key: key,
      label: (windowLabels || WINDOW_LABELS)[key],
      usedPercent: Math.round(percent),
      resetsAt: normalizeResetAt(win.resetsAt),
    })
  }
  return { plan: 'OpenCode Go', windows: windows }
}

// Command Code 的额度接口返回顶层 windowLimits（fiveHour / weekly）与套餐周期 credits，兼容旧嵌套路径。
// 套餐总额只使用官方 CLI 当前目录中的已知 planId；未知套餐不猜测月度百分比。
function commandCodePayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || body.success === false) return null
  if (body.data && typeof body.data === 'object' && !Array.isArray(body.data)) return body.data
  return body
}

function commandCodePlanInfo(planId) {
  if (typeof planId !== 'string' || planId.trim().length === 0) return null
  const normalized = planId.trim().toLowerCase().replace(/_/g, '-')
  const keys = Object.keys(COMMAND_CODE_PLAN_TOTAL_CREDITS).sort(function (a, b) { return b.length - a.length })
  for (const key of keys) {
    if (normalized !== key && !normalized.startsWith(key + '-')) continue
    return { id: key, name: COMMAND_CODE_PLAN_NAMES[key], totalCredits: COMMAND_CODE_PLAN_TOTAL_CREDITS[key] }
  }
  return null
}

function commandCodeWindow(value, key, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const cap = parseFiniteNonNegativeAmount(value.cap)
  const used = parseFiniteNonNegativeAmount(value.used)
  if (cap == null || cap <= 0 || used == null) return null
  return {
    key: key,
    label: label,
    usedPercent: Math.round(Math.max(0, Math.min(100, (used / cap) * 100))),
    resetsAt: normalizeResetAt(value.resetAt),
  }
}

// 解析 Command Code /alpha/billing/credits + /alpha/billing/subscriptions 响应。
// credits 接口失败时由调用方返回错误；subscriptions 只是套餐/月度窗口增强信息，失败不丢弃已取得的滚动窗口。
function parseCommandCodeUsage(creditsBody, subscriptionBody, windowLabels) {
  const creditsPayload = commandCodePayload(creditsBody)
  const credits = creditsPayload && creditsPayload.credits
  if (!credits || typeof credits !== 'object' || Array.isArray(credits)) return null
  const wl = windowLabels || WINDOW_LABELS
  const windows = []
  const windowLimits = creditsPayload.windowLimits || credits.windowLimits
  const fiveHour = commandCodeWindow(windowLimits && windowLimits.fiveHour, 'five_hour', wl.five_hour)
  const weekly = commandCodeWindow(windowLimits && windowLimits.weekly, 'seven_day', wl.seven_day)
  if (fiveHour) windows.push(fiveHour)
  if (weekly) windows.push(weekly)

  const subscriptionPayload = commandCodePayload(subscriptionBody)
  const subscriptionPlanId = subscriptionPayload && typeof subscriptionPayload.planId === 'string' ? subscriptionPayload.planId : null
  const creditPlanId = typeof credits.planId === 'string' ? credits.planId : null
  const planId = subscriptionPlanId || creditPlanId
  const planInfo = commandCodePlanInfo(planId)
  const status = subscriptionPayload && typeof subscriptionPayload.status === 'string' ? subscriptionPayload.status.toLowerCase() : ''
  const monthlyCredits = parseFiniteNonNegativeAmount(credits.monthlyCredits)
  const monthlyReset = subscriptionPayload ? normalizeResetAt(subscriptionPayload.currentPeriodEnd) : null
  if (monthlyCredits != null && planInfo && status === 'active' && planInfo.totalCredits > 0) {
    windows.push({
      key: 'monthly',
      label: wl.monthly,
      usedPercent: Math.round(Math.max(0, Math.min(100, ((planInfo.totalCredits - monthlyCredits) / planInfo.totalCredits) * 100))),
      resetsAt: monthlyReset,
    })
  }

  const purchasedCredits = parseFiniteNonNegativeAmount(credits.purchasedCredits)
  const freeCredits = parseFiniteNonNegativeAmount(credits.freeCredits)
  const balance = monthlyCredits != null && purchasedCredits != null && freeCredits != null
    ? monthlyCredits + purchasedCredits + freeCredits : null
  if (windows.length === 0 && balance == null) return null
  return {
    plan: planInfo && status === 'active' ? 'Command Code ' + planInfo.name : null,
    windows: windows,
    balance: balance,
    balanceUnit: balance == null ? null : 'credits',
  }
}

// ---------- OpenKodo 订阅额度解析（官方用量接口） ----------
// 数据源：GET https://api.openkodo.dev/api/plugin/usage（Bearer 推理 Key ok_live_…）。
// 字段口径以官方插件 OpenKodo/OpenKodo-magpie-plugin 的 usage 实现为准：
//   plan / email；plan_used_pct / window_5h_used_pct / window_7d_used_pct（已用百分比，优先）；
//   credits_included_micros / credits_remaining_micros / credits_per_5h_micros /
//   credits_per_week_micros 与 cost_5h_micros / cost_7d_micros（百分比缺失时推算）；
//   resets_5h_at / resets_7d_at（固定块重置时刻，旧服务端只有 oldest_5h / oldest_7d 块起点）；
//   period_end（月度套餐周期结束）。
// 官方口径：套餐不是美元余额、每个模型月限额不同，三窗口只显示已用百分比，
// 绝不把 credits 换算成金额或余额。无套餐时各 cap 为 0 且无百分比 → 零窗口，由调用方降级提示。
const OPENKODO_USAGE_URL = 'https://api.openkodo.dev/api/plugin/usage'
const OPENKODO_FIVE_HOURS_MS = 5 * 60 * 60 * 1000
const OPENKODO_SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000

// 窗口已用百分比：官方百分比字段优先；缺失/非法时用 micros 推算；两者都无 → null（窗口不存在）。
// 结果恒在 [0,100] 整数：超额截断到 100、剩余大于总额（退款/赠送）截断到 0，不谎报负数。
function openKodoUsedPercent(pctField, usedMicros, capMicros) {
  const pct = parsePercent(pctField)
  if (pct != null) return Math.round(pct)
  const cap = parseFiniteNonNegativeAmount(capMicros)
  if (cap == null || cap <= 0) return null
  const used = parseFiniteNonNegativeAmount(usedMicros)
  if (used == null) return null
  return Math.round(Math.max(0, Math.min(100, (used / cap) * 100)))
}

// 固定块重置时刻：resets_*_at 优先；旧服务端只有块起点 oldest_* 时加一个窗口时长。
function openKodoResetAt(resetsAt, blockStart, spanMs) {
  const reset = normalizeResetAt(resetsAt)
  if (reset != null) return reset
  const start = normalizeResetAt(blockStart)
  return start != null ? start + spanMs : null
}

function parseOpenKodoUsage(body, windowLabels) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const wl = windowLabels || WINDOW_LABELS
  const windows = []
  const fiveHour = openKodoUsedPercent(body.window_5h_used_pct, body.cost_5h_micros, body.credits_per_5h_micros)
  if (fiveHour != null) {
    windows.push({ key: 'five_hour', label: wl.five_hour, usedPercent: fiveHour, resetsAt: openKodoResetAt(body.resets_5h_at, body.oldest_5h, OPENKODO_FIVE_HOURS_MS) })
  }
  const sevenDay = openKodoUsedPercent(body.window_7d_used_pct, body.cost_7d_micros, body.credits_per_week_micros)
  if (sevenDay != null) {
    windows.push({ key: 'seven_day', label: wl.seven_day, usedPercent: sevenDay, resetsAt: openKodoResetAt(body.resets_7d_at, body.oldest_7d, OPENKODO_SEVEN_DAYS_MS) })
  }
  const included = parseFiniteNonNegativeAmount(body.credits_included_micros)
  const remaining = parseFiniteNonNegativeAmount(body.credits_remaining_micros)
  const monthlyUsedMicros = included != null && remaining != null ? Math.max(0, included - remaining) : null
  const monthly = openKodoUsedPercent(body.plan_used_pct, monthlyUsedMicros, body.credits_included_micros)
  if (monthly != null) {
    windows.push({ key: 'monthly', label: wl.monthly, usedPercent: monthly, resetsAt: normalizeResetAt(body.period_end) })
  }
  const rawPlan = typeof body.plan === 'string' ? body.plan.trim() : ''
  // 完全不认识的响应（无套餐名、无窗口）→ null，调用方保留上一份好快照；
  // 认识但零窗口 = 无套餐账户，带 plan 返回由调用方给明确降级提示，不伪造 0%。
  if (windows.length === 0 && rawPlan.length === 0) return null
  const plan = rawPlan.length > 0 && rawPlan.toLowerCase() !== 'no plan' ? 'OpenKodo ' + rawPlan : 'OpenKodo'
  return { plan: plan, windows: windows }
}

// ---------- 火山方舟 Coding Plan / Agent Plan 订阅额度解析（控制面 OpenAPI） ----------
// 数据源：POST https://open.volcengineapi.com/?Action=…&Region=cn-beijing&Version=2024-01-01
// 用量不在数据面：套餐推理 Key 调不动，必须火山引擎 AK/SK 做 HMAC-SHA256 V4 签名
// （官方签名文档口径：X-Date 为 yyyyMMdd'T'HHmmss'Z'、credential scope 结尾 request、
// kDate=HMAC(SK, 短日期) 不加前缀）。Action 与字段契约来自官方 ark-cli 二进制提取与
// 多份社区实现一致口径（cc-switch / dsh-volcark-quota / dsh-ark-plans，真机验证过）：
//   Agent Plan  GetAFPUsage        → Result.AFPFiveHour/AFPWeekly/AFPMonthly
//                                    （Quota/Used 绝对 AFP 值、Percent、ResetTime/ResetTimestamp；
//                                      AFPDaily 控制台不展示、Quota 常高于周上限，跳过）
//   Coding Plan GetCodingPlanUsage → Result.QuotaUsage[]（Level=session/weekly/monthly，
//                                    只给 Percent 已用百分比 0-100、ResetTimestamp 秒级）
// Percent 是 0-100 已用百分比（0.5 表示 0.5%，绝不放大成 50%）。业务错误以
// ResponseMetadata.Error.{Code,Message} 返回（HTTP 200 与 4xx 都可能）。
const VOLCENGINE_OPENAPI_HOST = 'open.volcengineapi.com'
const VOLCENGINE_OPENAPI_VERSION = '2024-01-01'
const VOLCENGINE_REGION = 'cn-beijing'
const VOLCENGINE_SERVICE = 'ark'
const VOLCENGINE_CONTENT_TYPE = 'application/json; charset=utf-8'
// 固定顺序（火山官方 demo 口径，不按字母序）：canonical headers 与 SignedHeaders 同序。
const VOLCENGINE_SIGNED_HEADERS = 'host;x-date;x-content-sha256;content-type'

function volcengineSha256Hex(data) {
  return createHash('sha256').update(data).digest('hex')
}

function volcengineHmac(key, data) {
  return createHmac('sha256', key).update(data).digest()
}

// 纯函数签名（now 作参数便于确定性单测与已知向量核对）：返回请求 URL 与全部请求头。
// 空 body、query 按 key 字母序；同一份 canonical query 同时用于签名与实际 URL，逐字一致。
function volcengineSignedRequest(accessKey, secretKey, action, now) {
  const pad = function (n) { return String(n).padStart(2, '0') }
  const xDate = now.getUTCFullYear() + pad(now.getUTCMonth() + 1) + pad(now.getUTCDate())
    + 'T' + pad(now.getUTCHours()) + pad(now.getUTCMinutes()) + pad(now.getUTCSeconds()) + 'Z'
  const shortDate = xDate.slice(0, 8)
  const query = 'Action=' + encodeURIComponent(action)
    + '&Region=' + encodeURIComponent(VOLCENGINE_REGION)
    + '&Version=' + encodeURIComponent(VOLCENGINE_OPENAPI_VERSION)
  const bodyHash = volcengineSha256Hex('')
  const canonicalHeaders = 'host:' + VOLCENGINE_OPENAPI_HOST + '\n'
    + 'x-date:' + xDate + '\n'
    + 'x-content-sha256:' + bodyHash + '\n'
    + 'content-type:' + VOLCENGINE_CONTENT_TYPE + '\n'
  const canonicalRequest = ['POST', '/', query, canonicalHeaders, VOLCENGINE_SIGNED_HEADERS, bodyHash].join('\n')
  const credentialScope = shortDate + '/' + VOLCENGINE_REGION + '/' + VOLCENGINE_SERVICE + '/request'
  const stringToSign = ['HMAC-SHA256', xDate, credentialScope, volcengineSha256Hex(canonicalRequest)].join('\n')
  const kSigning = volcengineHmac(
    volcengineHmac(volcengineHmac(volcengineHmac(secretKey, shortDate), VOLCENGINE_REGION), VOLCENGINE_SERVICE),
    'request')
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex')
  return {
    url: 'https://' + VOLCENGINE_OPENAPI_HOST + '/?' + query,
    headers: {
      'Content-Type': VOLCENGINE_CONTENT_TYPE,
      'X-Date': xDate,
      'X-Content-Sha256': bodyHash,
      Authorization: 'HMAC-SHA256 Credential=' + accessKey + '/' + credentialScope
        + ', SignedHeaders=' + VOLCENGINE_SIGNED_HEADERS + ', Signature=' + signature,
    },
  }
}

// 费用中心 QueryBalanceAcct：官方签名示例是 GET、host billing.volcengineapi.com、
// Region cn-beijing、Service billing、SignedHeaders host;x-date。
function volcengineBillingSignedRequest(accessKey, secretKey, now) {
  const pad = function (n) { return String(n).padStart(2, '0') }
  const xDate = now.getUTCFullYear() + pad(now.getUTCMonth() + 1) + pad(now.getUTCDate())
    + 'T' + pad(now.getUTCHours()) + pad(now.getUTCMinutes()) + pad(now.getUTCSeconds()) + 'Z'
  const shortDate = xDate.slice(0, 8)
  const host = 'billing.volcengineapi.com'
  const query = 'Action=QueryBalanceAcct&Version=2022-01-01'
  const bodyHash = volcengineSha256Hex('')
  const canonicalHeaders = 'host:' + host + '\n' + 'x-date:' + xDate + '\n'
  const signedHeaders = 'host;x-date'
  const canonicalRequest = ['GET', '/', query, canonicalHeaders, signedHeaders, bodyHash].join('\n')
  const credentialScope = shortDate + '/cn-beijing/billing/request'
  const stringToSign = ['HMAC-SHA256', xDate, credentialScope, volcengineSha256Hex(canonicalRequest)].join('\n')
  const kSigning = volcengineHmac(
    volcengineHmac(volcengineHmac(volcengineHmac(secretKey, shortDate), 'cn-beijing'), 'billing'),
    'request')
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex')
  return {
    url: 'https://' + host + '/?' + query,
    headers: {
      'X-Date': xDate,
      Authorization: 'HMAC-SHA256 Credential=' + accessKey + '/' + credentialScope
        + ', SignedHeaders=' + signedHeaders + ', Signature=' + signature,
    },
  }
}

// 华为云 BSS：SDK-HMAC-SHA256。规范 URI 必须以 / 结尾，实际请求路径可以不带末尾斜杠。
function huaweiCloudSignedRequest(accessKey, secretKey, now) {
  const pad = function (n) { return String(n).padStart(2, '0') }
  const xDate = now.getUTCFullYear() + pad(now.getUTCMonth() + 1) + pad(now.getUTCDate())
    + 'T' + pad(now.getUTCHours()) + pad(now.getUTCMinutes()) + pad(now.getUTCSeconds()) + 'Z'
  const host = 'bss.myhuaweicloud.com'
  const path = '/v2/accounts/customer-accounts/balances'
  const bodyHash = createHash('sha256').update('').digest('hex')
  const canonicalHeaders = 'host:' + host + '\n' + 'x-sdk-date:' + xDate + '\n'
  const signedHeaders = 'host;x-sdk-date'
  const canonicalRequest = ['GET', path + '/', '', canonicalHeaders, signedHeaders, bodyHash].join('\n')
  const stringToSign = ['SDK-HMAC-SHA256', xDate, createHash('sha256').update(canonicalRequest).digest('hex')].join('\n')
  const signature = createHmac('sha256', secretKey).update(stringToSign).digest('hex')
  return {
    url: 'https://' + host + path,
    headers: {
      Host: host,
      'X-Sdk-Date': xDate,
      Authorization: 'SDK-HMAC-SHA256 Access=' + accessKey + ', SignedHeaders=' + signedHeaders + ', Signature=' + signature,
    },
  }
}

// UCloud 签名：参数名升序后拼接 key+value，末尾接 PrivateKey，再 SHA1。
function ucloudSignedBalanceUrl(publicKey, privateKey) {
  const params = { Action: 'GetBalance', PublicKey: publicKey }
  const names = Object.keys(params).sort()
  let raw = ''
  for (const name of names) raw += name + params[name]
  const signature = createHash('sha1').update(raw + privateKey).digest('hex')
  return 'https://api.ucloud.cn/?Action=GetBalance&PublicKey=' + encodeURIComponent(publicKey)
    + '&Signature=' + encodeURIComponent(signature)
}

// 提取 OpenAPI 业务错误信封；无错误 → null。
function volcengineResponseError(body) {
  if (!body || typeof body !== 'object') return null
  const meta = body.ResponseMetadata && typeof body.ResponseMetadata === 'object' ? body.ResponseMetadata : null
  const err = (meta && meta.Error) || body.Error
  if (!err || typeof err !== 'object') return null
  const code = typeof err.Code === 'string' ? err.Code : ''
  const message = typeof err.Message === 'string' ? err.Message : ''
  return code.length > 0 || message.length > 0 ? { code: code, message: message } : null
}

// 鉴权类错误（AK/SK 不对、签名失败、无只读权限）：硬停并引导换凭据，不当普通故障重试。
function volcengineIsAuthError(code, status) {
  if (status === 401 || status === 403) return true
  if (typeof code !== 'string' || code.length === 0) return false
  return /auth|signature|accessdenied|denied|unauthorized|forbidden|credential|invalidaccesskey/i.test(code)
}

// 窗口已用百分比：Percent（0-100）优先；缺失时 Used/Quota 推算；都无 → null。
// 结果恒为 [0,100] 整数，超额截断、不谎报负数。
function volcengineUsedPercent(entry) {
  const pct = parsePercent(entry.Percent)
  if (pct != null) return Math.round(pct)
  const quota = parseFiniteNonNegativeAmount(entry.Quota)
  const used = parseFiniteNonNegativeAmount(entry.Used)
  if (quota == null || quota <= 0 || used == null) return null
  return Math.round(Math.max(0, Math.min(100, (used / quota) * 100)))
}

function volcengineResetAt(entry) {
  const fromTime = normalizeResetAt(entry.ResetTime)
  return fromTime != null ? fromTime : normalizeResetAt(entry.ResetTimestamp)
}

// Agent Plan：Result.AFPFiveHour/AFPWeekly/AFPMonthly。Quota<=0 = 该窗口未启用，跳过；
// 三窗口全跳过但 AFP 键存在 = 认识响应但无生效套餐（零窗口），由调用方降级提示。
// 完全不认识（无 Result 对象、无 AFP 键）→ null，调用方保留上一份好快照。
function parseVolcengineAgentUsage(body, windowLabels) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const result = body.Result && typeof body.Result === 'object' ? body.Result : null
  if (!result) return null
  const wl = windowLabels || WINDOW_LABELS
  const fields = [['five_hour', 'AFPFiveHour'], ['seven_day', 'AFPWeekly'], ['monthly', 'AFPMonthly']]
  let recognized = false
  const windows = []
  for (const pair of fields) {
    const entry = result[pair[1]]
    if (!entry || typeof entry !== 'object') continue
    recognized = true
    const quota = parseFiniteNonNegativeAmount(entry.Quota)
    if (quota == null || quota <= 0) continue
    const usedPercent = volcengineUsedPercent(entry)
    if (usedPercent == null) continue
    windows.push({ key: pair[0], label: wl[pair[0]], usedPercent: usedPercent, resetsAt: volcengineResetAt(entry) })
  }
  if (!recognized) return null
  const tier = typeof result.Tier === 'string' && result.Tier.trim().length > 0 ? ' ' + result.Tier.trim() : ''
  return { plan: 'Volcengine Ark Agent Plan' + tier, windows: windows }
}

const VOLCENGINE_CODING_LEVELS = {
  session: 'five_hour', '5h': 'five_hour', fivehour: 'five_hour', five_hour: 'five_hour', rolling_5h: 'five_hour',
  weekly: 'seven_day', week: 'seven_day', '7d': 'seven_day',
  monthly: 'monthly', month: 'monthly',
}

// Coding Plan：Result.QuotaUsage[]（Level/Percent/ResetTimestamp）。未知 Level 跳过、
// 同窗口重复只取第一条；数组存在但零窗口 = 无生效套餐；无数组 → null 不认识。
function parseVolcengineCodingUsage(body, windowLabels) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const result = body.Result && typeof body.Result === 'object' ? body.Result : null
  if (!result || !Array.isArray(result.QuotaUsage)) return null
  const wl = windowLabels || WINDOW_LABELS
  const byKey = {}
  for (const entry of result.QuotaUsage) {
    if (!entry || typeof entry !== 'object') continue
    const level = typeof entry.Level === 'string' ? entry.Level.trim().toLowerCase() : ''
    const key = VOLCENGINE_CODING_LEVELS[level]
    if (!key || byKey[key]) continue
    const usedPercent = volcengineUsedPercent(entry)
    if (usedPercent == null) continue
    byKey[key] = { key: key, label: wl[key], usedPercent: usedPercent, resetsAt: volcengineResetAt(entry) }
  }
  const windows = ['five_hour', 'seven_day', 'monthly'].filter(function (k) { return byKey[k] }).map(function (k) { return byKey[k] })
  return { plan: 'Volcengine Ark Coding Plan', windows: windows }
}

// ---------- ClinePass 订阅额度解析 ----------
// 数据源：GET https://api.cline.bot/api/v1/users/me/plan/usage-limits（Bearer 推理 Key）。
// 官方文档只公布三窗口口径（5 小时滚动/周/月），端点字段来自多份社区实现一致口径
// （dsh-clinebot / opencodex / tokenmaxxr 真实订阅验证）：
//   { success: true, data: { limits: [{ type: 'five_hour'|'weekly'|'monthly',
//                                       percentUsed: 0-100, resetsAt: ISO }] } }
// 无生效套餐时端点 404 或 data 为空。只显示百分比，不换算金额（官方不公布数值上限）。
const CLINEPASS_USAGE_URL = 'https://api.cline.bot/api/v1/users/me/plan/usage-limits'
const CLINEPASS_WINDOW_TYPES = { five_hour: 'five_hour', weekly: 'seven_day', monthly: 'monthly' }

function parseClinePassUsage(body, windowLabels) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  if (body.success === false) return null
  const data = body.data && typeof body.data === 'object' ? body.data : null
  if (!data) return body.data === null ? { plan: 'ClinePass', windows: [] } : null
  if (!Array.isArray(data.limits)) return null
  const wl = windowLabels || WINDOW_LABELS
  const byKey = {}
  for (const entry of data.limits) {
    if (!entry || typeof entry !== 'object') continue
    const key = typeof entry.type === 'string' ? CLINEPASS_WINDOW_TYPES[entry.type.trim().toLowerCase()] : null
    if (!key || byKey[key]) continue
    const pct = parsePercent(entry.percentUsed)
    if (pct == null) continue
    byKey[key] = { key: key, label: wl[key], usedPercent: Math.round(pct), resetsAt: normalizeResetAt(entry.resetsAt) }
  }
  const windows = ['five_hour', 'seven_day', 'monthly'].filter(function (k) { return byKey[k] }).map(function (k) { return byKey[k] })
  return { plan: 'ClinePass', windows: windows }
}

// ---------- 阶跃星辰 Step Plan 订阅额度解析（官方用量接口） ----------
// 数据源：GET https://api.stepfun.com/step_plan/v1/usage（国内站）/
//         GET https://api.stepfun.ai/step_plan/v1/usage（国际站），Bearer 套餐 Key。
// 字段口径以官方文档 platform.stepfun.com/docs/zh/step-plan/usage 为准：
//   plan.{state,family,name,subscription.expires_at_ms}（family=token 为 Token Plan，
//   无生效套餐时 family=none）；quota.{allowed,reason,windows[],credit_buckets[]}，
//   credit_buckets[] 为 {type:subscription|…, total/remaining 整数字符串（Credit），
//   used_percent, resets_at_ms, expires_at_ms}。订阅桶与加油包桶一起花、一起算：
//   按 Credit 总量加权合并成一个月窗口；重置时刻取订阅桶 resets_at_ms，
//   缺失时回退订阅到期。旧 Coding Plan 的 5 小时/周窗口在 quota.windows[] 里
//   （官方文档未给窗口字段形态，按 used_percent/resets_at_ms + type/name 识别，
//   与社区实现 yetone/magpie 同口径）；识别不了的窗口跳过，不猜。
// Credits 只显示百分比，绝不换算金额。无生效套餐（family=none 或
// reason=no_active_subscription）返回 noPlan 标记，由调用方明确提示，不显示假 0%。
const STEPFUN_PLAN_USAGE_URLS = {
  cn: 'https://api.stepfun.com/step_plan/v1/usage',
  intl: 'https://api.stepfun.ai/step_plan/v1/usage',
}
const STEPFUN_PLAN_WINDOW_TYPES = {
  five_hour: 'five_hour', '5_hour': 'five_hour', '5h': 'five_hour',
  weekly: 'seven_day', week: 'seven_day', '7d': 'seven_day',
  monthly: 'monthly', month: 'monthly',
}

function stepFunPlanWindowKey(entry) {
  const raw = typeof entry.name === 'string' && entry.name.trim().length > 0 ? entry.name : entry.type
  if (typeof raw !== 'string') return null
  const key = raw.trim().toLowerCase().replace(/[-\s]+/g, '_')
  return STEPFUN_PLAN_WINDOW_TYPES[key] || null
}

function parseStepFunPlanUsage(body, windowLabels) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const plan = body.plan && typeof body.plan === 'object' ? body.plan : null
  const quota = body.quota && typeof body.quota === 'object' ? body.quota : null
  if (!plan && !quota) return null
  const wl = windowLabels || WINDOW_LABELS
  const byKey = {}
  // 旧 Coding Plan 窗口（5 小时/周）：used_percent 优先，缺失时 total/remaining 推算。
  if (quota && Array.isArray(quota.windows)) {
    for (const entry of quota.windows) {
      if (!entry || typeof entry !== 'object') continue
      const key = stepFunPlanWindowKey(entry)
      if (!key || byKey[key]) continue
      let pct = parsePercent(entry.used_percent)
      if (pct == null) {
        const total = parseFiniteNonNegativeAmount(entry.total)
        const remaining = parseFiniteNonNegativeAmount(entry.remaining)
        if (total == null || total <= 0 || remaining == null) continue
        pct = Math.max(0, Math.min(100, ((total - Math.min(remaining, total)) / total) * 100))
      }
      byKey[key] = { key: key, label: wl[key], usedPercent: Math.round(pct), resetsAt: normalizeResetAt(entry.resets_at_ms) }
    }
  }
  // Credit 桶合并：订阅桶 + 加油包桶按总量加权；只有 used_percent 的桶按 100 计权。
  // 结果恒在 [0,100]：remaining 超过 total（赠送/退款）截断，不谎报负数。
  let bucketTotal = 0
  let bucketLeft = 0
  let bucketRead = false
  let subscriptionReset = null
  let anyReset = null
  if (quota && Array.isArray(quota.credit_buckets)) {
    for (const bucket of quota.credit_buckets) {
      if (!bucket || typeof bucket !== 'object') continue
      let total = parseFiniteNonNegativeAmount(bucket.total)
      let remaining = parseFiniteNonNegativeAmount(bucket.remaining)
      if (total == null || remaining == null) {
        const used = parsePercent(bucket.used_percent)
        if (used == null) continue
        total = 100
        remaining = 100 - used
      }
      bucketRead = true
      bucketTotal += total
      bucketLeft += Math.max(0, Math.min(total, remaining))
      const resetsAt = normalizeResetAt(bucket.resets_at_ms)
      if (resetsAt != null) {
        if (anyReset == null) anyReset = resetsAt
        if (bucket.type === 'subscription' && subscriptionReset == null) subscriptionReset = resetsAt
      }
    }
  }
  const subscription = plan && plan.subscription && typeof plan.subscription === 'object' ? plan.subscription : null
  const expiryAt = subscription ? normalizeResetAt(subscription.expires_at_ms) : null
  if (bucketRead) {
    const usedPercent = bucketTotal > 0
      ? Math.round(Math.max(0, Math.min(100, ((bucketTotal - bucketLeft) / bucketTotal) * 100)))
      : 100
    byKey.monthly = {
      key: 'monthly', label: wl.monthly, usedPercent: usedPercent,
      resetsAt: subscriptionReset != null ? subscriptionReset : (anyReset != null ? anyReset : expiryAt),
    }
  }
  const windows = ['five_hour', 'seven_day', 'monthly'].filter(function (k) { return byKey[k] }).map(function (k) { return byKey[k] })
  const reason = quota && typeof quota.reason === 'string' ? quota.reason : ''
  const noPlan = windows.length === 0
    && ((plan && plan.family === 'none') || reason === 'no_active_subscription' || (quota && quota.allowed === false))
  const rawName = plan && typeof plan.name === 'string' ? plan.name.trim() : ''
  return { plan: rawName.length > 0 ? rawName : 'StepFun Step Plan', windows: windows, expiryAt: expiryAt, noPlan: noPlan }
}

// ---------- 2026-12-19 全量清仓新增订阅源解析 ----------
// ZenMux / NanoGPT / Synthetic / Ollama Cloud / 通用网关（New API·One API·Sub2API）。
// 字段口径全部来自各家官方文档原文（见 docs/PROVIDER-COMPATIBILITY.md 对应小节），
// 不凭社区摘要编字段；识别不了的形态返回 null，调用方保留上一份快照并明确提示。

// 官方明确写「分数（0–1，可超过 1）」的已用比例 → [0,100] 整数百分比。
// 与 parsePercent（0–100 口径）严格分开：把 0.0715 当 0.0715% 或把 71.5 当分数都错。
function fractionToUsedPercent(value) {
  const parsed = typeof value === 'number'
    ? value
    : (typeof value === 'string' && value.trim().length > 0 ? Number(value.trim()) : NaN)
  if (!Number.isFinite(parsed) || parsed < 0) return null
  return Math.round(Math.max(0, Math.min(100, parsed * 100)))
}

// 已用/总量 → [0,100] 整数百分比；总量缺失或为 0 → null（窗口不存在，不伪造 0%）。
function usedRatioPercent(used, total) {
  const u = parseFiniteNonNegativeAmount(used)
  const t = parseFiniteNonNegativeAmount(total)
  if (u == null || t == null || t <= 0) return null
  return Math.round(Math.max(0, Math.min(100, (u / t) * 100)))
}

// ZenMux：GET https://zenmux.ai/api/v1/management/subscription/detail
// （只接受 Management API Key）。data.quota_5_hour / quota_7_day 的
// usage_percentage 是 0–1 分数；quota_monthly 只有上限、无实时已用，不编月窗。
// tier=free 或窗口全零上限 = 无生效订阅，带 noPlan 返回由调用方明确提示。
const ZENMUX_USAGE_URL = 'https://zenmux.ai/api/v1/management/subscription/detail'
function parseZenMuxUsage(body, windowLabels) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const data = body.data && typeof body.data === 'object' ? body.data : null
  if (!data) return null
  const wl = windowLabels || WINDOW_LABELS
  const windows = []
  const fiveHour = data.quota_5_hour && typeof data.quota_5_hour === 'object' ? data.quota_5_hour : null
  const sevenDay = data.quota_7_day && typeof data.quota_7_day === 'object' ? data.quota_7_day : null
  const fivePct = fiveHour ? fractionToUsedPercent(fiveHour.usage_percentage) : null
  if (fivePct != null && parseFiniteNonNegativeAmount(fiveHour.max_flows) > 0) {
    windows.push({ key: 'five_hour', label: wl.five_hour, usedPercent: fivePct, resetsAt: normalizeResetAt(fiveHour.resets_at) })
  }
  const sevenPct = sevenDay ? fractionToUsedPercent(sevenDay.usage_percentage) : null
  if (sevenPct != null && parseFiniteNonNegativeAmount(sevenDay.max_flows) > 0) {
    windows.push({ key: 'seven_day', label: wl.seven_day, usedPercent: sevenPct, resetsAt: normalizeResetAt(sevenDay.resets_at) })
  }
  const plan = data.plan && typeof data.plan === 'object' ? data.plan : null
  const tier = plan && typeof plan.tier === 'string' ? plan.tier.trim() : ''
  if (windows.length === 0 && tier.length === 0) return null
  const expiryAt = plan ? normalizeResetAt(plan.expires_at) : null
  return {
    plan: tier.length > 0 && tier.toLowerCase() !== 'free' ? 'ZenMux ' + tier : 'ZenMux',
    windows: windows,
    expiryAt: expiryAt,
    noPlan: windows.length === 0,
  }
}

// NanoGPT：GET https://nano-gpt.com/api/subscription/v1/usage（推理 Key）。
// weeklyInputTokens 是主窗口（周额度）；dailyInputTokens/dailyImages 是日窗口，
// 信息栏没有日窗口位，不硬塞进 5 小时位。percentUsed 是分数（可 >1），
// resetAt 是 epoch 毫秒。degraded=true 时计数不可用 → null 保留旧快照，
// 官方明说此时应显示 unknown、不许当满额。state=inactive = 无生效订阅。
const NANOGPT_USAGE_URL = 'https://nano-gpt.com/api/subscription/v1/usage'
function parseNanoGptUsage(body, windowLabels) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  if (body.degraded === true) return null
  const wl = windowLabels || WINDOW_LABELS
  const windows = []
  const weekly = body.weeklyInputTokens && typeof body.weeklyInputTokens === 'object' ? body.weeklyInputTokens : null
  const weeklyPct = weekly ? fractionToUsedPercent(weekly.percentUsed) : null
  if (weeklyPct != null) {
    windows.push({ key: 'seven_day', label: wl.seven_day, usedPercent: weeklyPct, resetsAt: normalizeResetAt(weekly.resetAt) })
  }
  const tokens = body.tokens && typeof body.tokens === 'object' ? body.tokens : null
  const tokensPct = tokens ? fractionToUsedPercent(tokens.percentUsed) : null
  if (tokensPct != null) {
    const period = body.period && typeof body.period === 'object' ? body.period : null
    windows.push({
      key: 'monthly', label: wl.monthly, usedPercent: tokensPct,
      resetsAt: normalizeResetAt(tokens.resetAt) || (period ? normalizeResetAt(period.currentPeriodEnd) : null),
    })
  }
  const state = typeof body.state === 'string' ? body.state.trim().toLowerCase() : ''
  const active = body.active === true || state === 'active' || state === 'grace'
  if (windows.length === 0 && !active && state.length === 0 && body.active !== false) return null
  return { plan: 'NanoGPT Pro', windows: windows, noPlan: windows.length === 0 && !active }
}

// Synthetic：GET https://api.synthetic.new/v2/quotas（推理 Key，官方文档示例形态
// subscription.{limit,requests,renewsAt}）。现行套餐是周 credit quota，
// 官方示例仍是请求计数形态——只按已核字段解析，窗口记周位；
// 形态对不上返回 null，不猜新字段名。
const SYNTHETIC_USAGE_URL = 'https://api.synthetic.new/v2/quotas'
function parseSyntheticUsage(body, windowLabels) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const sub = body.subscription && typeof body.subscription === 'object' ? body.subscription : null
  if (!sub) return null
  const pct = usedRatioPercent(sub.requests, sub.limit)
  if (pct == null) return null
  const wl = windowLabels || WINDOW_LABELS
  return {
    plan: 'Synthetic',
    windows: [{ key: 'seven_day', label: wl.seven_day, usedPercent: pct, resetsAt: normalizeResetAt(sub.renewsAt) }],
  }
}

// Ollama Cloud：GET https://ollama.com/api/balance（OLLAMA_API_KEY）。
// 旧套餐 included.session / included.weekly 给 remaining_percent（0–100 剩余）
// 与 resets_at；新套餐 included 给月度 credits 余额/额度与 period。
// session 窗口按 5 小时位显示（信息栏无 session 位，文档注明）。
const OLLAMA_BALANCE_URL = 'https://ollama.com/api/balance'
function parseOllamaCloudUsage(body, windowLabels) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const included = body.included && typeof body.included === 'object' ? body.included : null
  if (!included) return null
  const wl = windowLabels || WINDOW_LABELS
  const windows = []
  const session = included.session && typeof included.session === 'object' ? included.session : null
  const sessionRemaining = session ? parsePercent(session.remaining_percent) : null
  if (sessionRemaining != null) {
    windows.push({ key: 'five_hour', label: wl.five_hour, usedPercent: Math.round(100 - sessionRemaining), resetsAt: normalizeResetAt(session.resets_at) })
  }
  const weekly = included.weekly && typeof included.weekly === 'object' ? included.weekly : null
  const weeklyRemaining = weekly ? parsePercent(weekly.remaining_percent) : null
  if (weeklyRemaining != null) {
    windows.push({ key: 'seven_day', label: wl.seven_day, usedPercent: Math.round(100 - weeklyRemaining), resetsAt: normalizeResetAt(weekly.resets_at) })
  }
  const allowance = parseFiniteNonNegativeAmount(included.allowance_usd)
  const balance = parseFiniteNonNegativeAmount(included.balance_usd)
  if (allowance != null && allowance > 0 && balance != null) {
    const period = included.period && typeof included.period === 'object' ? included.period : null
    windows.push({
      key: 'monthly', label: wl.monthly,
      usedPercent: Math.round(Math.max(0, Math.min(100, ((allowance - Math.min(balance, allowance)) / allowance) * 100))),
      resetsAt: period ? normalizeResetAt(period.until) : null,
    })
  }
  if (windows.length === 0) return null
  return { plan: 'Ollama Cloud', windows: windows }
}

// Vercel AI Gateway：GET https://ai-gateway.vercel.sh/v1/credits（推理 Key）。
// 官方 REST 文档（2026-12-17 更新）同一响应含预付 balance（不含 Token Pass）
// 与 token_pass：无生效 Token Pass 时为 null；有则 remaining（USD decimal
// string，用尽为 "0"，暂时读不到为 null）/ resets_at（月重置）/ window
// （$5 档固定 5 小时窗 limit/used/started_at/resets_at，limit 为月授予额的
// 20%；Plus/legacy/无窗时 window 为 null）。月窗已用百分比只能在 window
// 存在时由 limit×5 反推月授予额，Plus 无窗不编百分比，只显示剩余金额。
// remaining 读不到且无窗可显示 → null 保留旧快照，绝不把预付余额冒充套餐。
const VERCEL_CREDITS_URL = 'https://ai-gateway.vercel.sh/v1/credits'
function parseVercelAiGatewayUsage(body, windowLabels) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const prepaid = parseFiniteNonNegativeAmount(body.balance)
  if (prepaid == null) return null
  const wl = windowLabels || WINDOW_LABELS
  const pass = body.token_pass
  if (pass == null) {
    return { plan: 'Vercel AI Gateway', windows: [], balance: prepaid, balanceCurrency: 'USD' }
  }
  if (typeof pass !== 'object' || Array.isArray(pass)) return null
  const remaining = parseFiniteNonNegativeAmount(pass.remaining)
  const monthlyResetsAt = normalizeResetAt(pass.resets_at)
  const win = pass.window && typeof pass.window === 'object' && !Array.isArray(pass.window) ? pass.window : null
  const windows = []
  if (win) {
    const limit = parseFiniteNonNegativeAmount(win.limit)
    const fivePct = usedRatioPercent(win.used, limit)
    if (fivePct != null) {
      windows.push({ key: 'five_hour', label: wl.five_hour, usedPercent: fivePct, resetsAt: normalizeResetAt(win.resets_at) })
      if (remaining != null) {
        const grant = limit * 5
        windows.push({
          key: 'monthly', label: wl.monthly,
          usedPercent: Math.round(Math.max(0, Math.min(100, ((grant - Math.min(remaining, grant)) / grant) * 100))),
          resetsAt: monthlyResetsAt,
        })
      }
    }
  }
  if (windows.length === 0 && remaining == null) return null
  return {
    plan: 'Vercel Token Pass',
    windows: windows,
    balance: remaining,
    balanceCurrency: 'USD',
    balanceResetsAt: monthlyResetsAt,
    prepaidBalance: prepaid,
  }
}

// Morph Ultra：GET https://api.morphllm.com/api/v1/account/usage（推理 Key）。
// 官方文档（docs.morphllm.com/api-reference/endpoint/account-usage-get，
// 2026-12-02 更新）响应含 currency:"USD" 与 ultraDailyAllowance
// {date,limit,spent,resetsAt}：limit/spent 为 USD（API 标价口径，日限额以
// 接口 limit 为准、不硬编码），resetsAt 为次日 00:00 UTC；Ultra 不覆盖该
// Key 或无日限额时 ultraDailyAllowance 为 null → 无套餐明确提示，不显示
// 假 0%。currency 非 USD、limit<=0/缺失/非数字、spent 缺失/负数/非数字、
// 形态对不上 → null 保留旧快照。spent 超过 limit 时百分比钳到 100、
// 剩余金额下限 0；resetsAt 缺失不编倒计时。
const MORPH_USAGE_URL = 'https://api.morphllm.com/api/v1/account/usage'
function parseMorphUsage(body, windowLabels) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  if (typeof body.currency !== 'string' || body.currency.trim().toUpperCase() !== 'USD') return null
  if (!('ultraDailyAllowance' in body)) return null
  const allowance = body.ultraDailyAllowance
  if (allowance == null) return { plan: 'Morph Ultra', windows: [], noPlan: true }
  if (typeof allowance !== 'object' || Array.isArray(allowance)) return null
  const limit = parseFiniteNonNegativeAmount(allowance.limit)
  const spent = parseFiniteNonNegativeAmount(allowance.spent)
  if (limit == null || limit <= 0 || spent == null) return null
  const wl = windowLabels || WINDOW_LABELS
  const resetsAt = normalizeResetAt(allowance.resetsAt)
  return {
    plan: 'Morph Ultra',
    windows: [{
      key: 'daily', label: wl.daily,
      usedPercent: Math.round(Math.max(0, Math.min(100, (spent / limit) * 100))),
      resetsAt: resetsAt,
    }],
    balance: Math.max(0, limit - spent),
    balanceCurrency: 'USD',
    balanceResetsAt: resetsAt,
  }
}

// Fireworks Nexus 订阅：字段口径来自官方开源 Nexus CLI
// （fw-ai-external/nexus-cli）credit-standing.mjs 的 parsePlanUsageBody——
// GET /v1/accounts/{a}/users/{u}/nexusPlanUsage 返回 monthly.usedPercent 与
// rollingWindow.usedPercent，均为 0–100 已用百分比（>=100 为用尽），官方解析
// 不含重置时间，不编 resetsAt。rollingWindow 是 5 小时滚动窗（官方文案
// 「5-hour plan limit」）。两窗都读不到 → null 保留旧快照，不显示假 0%。
const FIREWORKS_API_BASE = 'https://api.fireworks.ai'
function parseFireworksNexusUsage(body, windowLabels) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const wl = windowLabels || WINDOW_LABELS
  const windows = []
  const rolling = body.rollingWindow && typeof body.rollingWindow === 'object' ? body.rollingWindow : null
  const rollingPct = rolling ? parsePercent(rolling.usedPercent) : null
  if (rollingPct != null) {
    windows.push({ key: 'five_hour', label: wl.five_hour, usedPercent: Math.round(rollingPct), resetsAt: null })
  }
  const monthly = body.monthly && typeof body.monthly === 'object' ? body.monthly : null
  const monthlyPct = monthly ? parsePercent(monthly.usedPercent) : null
  if (monthlyPct != null) {
    windows.push({ key: 'monthly', label: wl.monthly, usedPercent: Math.round(monthlyPct), resetsAt: null })
  }
  if (windows.length === 0) return null
  return { plan: 'Fireworks Nexus', windows: windows }
}

// Mistral Vibe 订阅：字段口径来自官方 Beta Billing 文档
// （docs.mistral.ai/api/endpoint/beta/billing）与官方开源 Vibe CLI
// （mistralai/mistral-vibe）vibe/app_server/_billing.py 逐项核对——
// GET /v1/billing/budget 返回 api_budget / vibe_budget 两池 BudgetDetail
// {currency, initial_budget, payg_enabled, reset_at, usage_percentage(0–100),
// windows[{name: month|seat_month|week|5h|…, counts_for: customer|seat|user,
// usage_percentage(0–100), resets_at|null, amount, used}]}；官方 CLI 另读
// included（套餐是否含 Vibe 额度，缺失时以 initial_budget>0 判定，
// initial_budget 官方宣布 2027-01-15 移除）。GET /v1/billing/subscription
// 返回 plan_name（FREE|INDIVIDUAL|EDU|TEAM，不区分 Pro/Max，不编造档位）。
// 主显 Vibe 窗口（5h/周/月硬限制）；同名多窗按 counts_for 取用户自己
// （user > seat > customer）；未知窗口名跳过不猜。API 池月度 allowance
// 有额度时剩余金额走 balance 明细通道（initial×(1-pct) 推算，源于官方
// 两字段）；无 Vibe 窗口时 API 池月百分比作月窗主显。两池皆无额度 →
// noPlan 明确提示；形态不可识别 → null 保留旧快照，绝不显示假 0%。
const MISTRAL_API_BASE = 'https://api.mistral.ai/v1'
const MISTRAL_PLAN_NAMES = { FREE: 'Mistral Free', INDIVIDUAL: 'Mistral Individual', EDU: 'Mistral EDU', TEAM: 'Mistral Team' }
function parseMistralUsage(budgetBody, subscriptionBody, windowLabels) {
  if (!budgetBody || typeof budgetBody !== 'object' || Array.isArray(budgetBody)) return null
  const vibe = budgetBody.vibe_budget && typeof budgetBody.vibe_budget === 'object' && !Array.isArray(budgetBody.vibe_budget) ? budgetBody.vibe_budget : null
  const api = budgetBody.api_budget && typeof budgetBody.api_budget === 'object' && !Array.isArray(budgetBody.api_budget) ? budgetBody.api_budget : null
  if (!vibe && !api) return null
  const wl = windowLabels || WINDOW_LABELS
  const planName = subscriptionBody && typeof subscriptionBody.plan_name === 'string'
    ? MISTRAL_PLAN_NAMES[subscriptionBody.plan_name.trim().toUpperCase()] || null
    : null
  function budgetHasAllowance(detail) {
    if (!detail) return false
    if (typeof detail.included === 'boolean') return detail.included
    const initial = parseFiniteNonNegativeAmount(detail.initial_budget)
    return initial != null && initial > 0
  }
  const windows = []
  if (vibe && budgetHasAllowance(vibe)) {
    const nameToKey = { '5h': 'five_hour', week: 'seven_day', month: 'monthly' }
    const countsRank = { user: 0, seat: 1, customer: 2 }
    const best = Object.create(null)
    const list = Array.isArray(vibe.windows) ? vibe.windows : []
    for (let i = 0; i < list.length; i++) {
      const item = list[i]
      if (!item || typeof item !== 'object') continue
      const key = nameToKey[typeof item.name === 'string' ? item.name.trim().toLowerCase() : '']
      if (!key) continue
      const pct = parsePercent(item.usage_percentage)
      if (pct == null) continue
      const rank = countsRank[item.counts_for] != null ? countsRank[item.counts_for] : 3
      if (!best[key] || rank < best[key].rank) {
        best[key] = { rank: rank, window: { key: key, label: wl[key], usedPercent: Math.round(pct), resetsAt: normalizeResetAt(item.resets_at) } }
      }
    }
    for (const key of ['five_hour', 'seven_day', 'monthly']) {
      if (best[key]) windows.push(best[key].window)
    }
    if (windows.length === 0) {
      const pct = parsePercent(vibe.usage_percentage)
      if (pct != null) {
        windows.push({ key: 'monthly', label: wl.monthly, usedPercent: Math.round(pct), resetsAt: normalizeResetAt(vibe.reset_at) })
      }
    }
  }
  let balance = null
  let balanceCurrency = null
  let balanceResetsAt = null
  if (api && budgetHasAllowance(api)) {
    const apiPct = parsePercent(api.usage_percentage)
    const initial = parseFiniteNonNegativeAmount(api.initial_budget)
    if (windows.length === 0 && apiPct != null) {
      windows.push({ key: 'monthly', label: wl.monthly, usedPercent: Math.round(apiPct), resetsAt: normalizeResetAt(api.reset_at) })
    } else if (apiPct != null && initial != null && initial > 0) {
      balance = Math.round(initial * (1 - apiPct / 100) * 100) / 100
      balanceCurrency = typeof api.currency === 'string' && /^[A-Za-z]{3}$/.test(api.currency.trim()) ? api.currency.trim().toUpperCase() : 'USD'
      balanceResetsAt = normalizeResetAt(api.reset_at)
    }
  }
  if (windows.length === 0 && balance == null) {
    return { plan: planName || 'Mistral Vibe', windows: [], noPlan: true }
  }
  return {
    plan: planName || 'Mistral Vibe',
    windows: windows,
    balance: balance,
    balanceCurrency: balanceCurrency,
    balanceResetsAt: balanceResetsAt,
  }
}

// 通用网关（New API / One API / Sub2API 家族）：站点地址用户在插件设置页填，
// Key 只发往该站点。三种已核形态，逐个尝试、识别不了不猜：
//  ① Sub2API GET {base}/v1/usage（推理 Key）：rate_limits[] 的 5h/7d 窗口、
//     subscription 的日/周/月用量与上限、quota 额度池、remaining/planName。
//  ② New API GET {base}/api/usage/token（官方文档）：data.total_granted /
//     total_used / total_available / unlimited_quota / expires_at（Key 级额度池）。
//  ③ New API 计费兼容 GET {base}/v1/dashboard/billing/subscription +
//     /usage：hard_limit_usd 总额、total_usage 已用（cents）。
// 单额度池没有周期语义，记月窗口位（与其它套餐池同规），套餐名标明来源。
function parseSub2ApiUsage(body, windowLabels) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const wl = windowLabels || WINDOW_LABELS
  const windows = []
  const seen = Object.create(null)
  function pushWindow(key, pct, resetsAt) {
    if (pct == null || seen[key]) return
    seen[key] = true
    windows.push({ key: key, label: wl[key], usedPercent: pct, resetsAt: resetsAt == null ? null : resetsAt })
  }
  const rateLimits = Array.isArray(body.rate_limits) ? body.rate_limits : []
  for (let i = 0; i < rateLimits.length; i++) {
    const item = rateLimits[i]
    if (!item || typeof item !== 'object') continue
    const win = typeof item.window === 'string' ? item.window.trim().toLowerCase() : ''
    const key = win === '5h' ? 'five_hour' : (win === '7d' ? 'seven_day' : null)
    if (!key) continue
    pushWindow(key, usedRatioPercent(item.used, item.limit), normalizeResetAt(item.reset_at))
  }
  const sub = body.subscription && typeof body.subscription === 'object' ? body.subscription : null
  if (sub) {
    const weeklyStart = normalizeResetAt(sub.weekly_window_start)
    const monthlyStart = normalizeResetAt(sub.monthly_window_start)
    pushWindow('seven_day', usedRatioPercent(sub.weekly_usage_usd, sub.weekly_limit_usd),
      weeklyStart == null ? null : weeklyStart + 7 * 24 * 3600 * 1000)
    pushWindow('monthly', usedRatioPercent(sub.monthly_usage_usd, sub.monthly_limit_usd),
      monthlyStart == null ? null : monthlyStart + 30 * 24 * 3600 * 1000)
  }
  const quota = body.quota && typeof body.quota === 'object' ? body.quota : null
  if (quota) pushWindow('monthly', usedRatioPercent(quota.used, quota.limit), null)
  const planName = typeof body.planName === 'string' && body.planName.trim().length > 0 ? body.planName.trim() : null
  if (windows.length === 0 && !planName && body.isValid !== true && body.isValid !== false) return null
  const order = { five_hour: 0, seven_day: 1, monthly: 2 }
  windows.sort(function (a, b) { return order[a.key] - order[b.key] })
  return {
    plan: planName || 'Sub2API',
    windows: windows,
    noPlan: windows.length === 0,
  }
}

function parseNewApiTokenUsage(body, windowLabels) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const data = body.data && typeof body.data === 'object' ? body.data : null
  if (!data) return null
  const wl = windowLabels || WINDOW_LABELS
  const name = typeof data.name === 'string' && data.name.trim().length > 0 ? data.name.trim() : null
  if (data.unlimited_quota === true) {
    return { plan: name || 'New API', windows: [], noPlan: false, unlimited: true }
  }
  const pct = usedRatioPercent(data.total_used, data.total_granted)
  if (pct == null) return null
  return {
    plan: name || 'New API',
    windows: [{ key: 'monthly', label: wl.monthly, usedPercent: pct, resetsAt: normalizeResetAt(data.expires_at) }],
    expiryAt: normalizeResetAt(data.expires_at),
  }
}

function parseNewApiBillingUsage(subscriptionBody, usageBody, windowLabels) {
  const sub = subscriptionBody && typeof subscriptionBody === 'object' ? subscriptionBody : null
  const usage = usageBody && typeof usageBody === 'object' ? usageBody : null
  if (!sub || !usage) return null
  const total = parseFiniteNonNegativeAmount(sub.hard_limit_usd)
  const usedCents = parseFiniteNonNegativeAmount(usage.total_usage)
  if (total == null || total <= 0 || usedCents == null) return null
  const wl = windowLabels || WINDOW_LABELS
  return {
    plan: 'New API',
    windows: [{
      key: 'monthly', label: wl.monthly,
      usedPercent: Math.round(Math.max(0, Math.min(100, ((usedCents / 100) / total) * 100))),
      resetsAt: null,
    }],
  }
}

// 网关站点地址归一化：只接受 http/https、无内嵌凭据、无 query/hash，
// 剥掉路径尾巴（用户常把 /v1 也粘进来）。非法返回 null，绝不带着 Key 乱发。
function normalizeGatewayBaseUrl(value) {
  if (typeof value !== 'string' || value.trim().length === 0) return null
  let url
  try { url = new URL(value.trim()) } catch (err) { return null }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password) return null
  let path = url.pathname.replace(/\/+$/, '')
  if (path.endsWith('/v1')) path = path.slice(0, -3)
  return url.origin + path
}

// ---------- 腾讯云 Token Plan 个人版订阅额度解析（控制面 API） ----------
// 数据源：POST https://tokenhub.tencentcloudapi.com/（Action=DescribeTokenPlanPersonalPackage，
// Version=2026-03-22，Region=ap-guangzhou，TC3-HMAC-SHA256 签名，service=tokenhub）。
// 套餐推理 Key（sk-tp-…）调不动，必须腾讯云 SecretId/SecretKey 签名——与阿里/火山同例。
// 字段契约来自腾讯云官方管控面 API 文档（2026-11-17 新增接口）与社区已验证实现一致口径：
//   入参 ProductType=personal（通用版）| personal-hunyuan（Hy 版），两池可同时持有；
//   出参 Response.{PackageStatus, TotalCredits, TotalUsed, CycleCredits, PeriodEndDate, …}，
//   已用百分比 = TotalUsed / TotalCredits（TotalCredits 缺失时回退 CycleCredits）。
// PackageStatus：active 生效中 / used_up 额度用尽 / unpurchased 未购买 / isolated 欠费隔离 /
// destroyed、stopped、failed 已终止 / processing 处理中。业务错误以 Response.Error 返回。
const TENCENT_TOKEN_PLAN_HOST = 'tokenhub.tencentcloudapi.com'
const TENCENT_TOKEN_PLAN_SERVICE = 'tokenhub'
const TENCENT_TOKEN_PLAN_ACTION = 'DescribeTokenPlanPersonalPackage'
const TENCENT_TOKEN_PLAN_VERSION = '2026-03-22'
const TENCENT_TOKEN_PLAN_REGION = 'ap-guangzhou'
const TENCENT_TOKEN_PLAN_CONTENT_TYPE = 'application/json; charset=utf-8'
const TENCENT_TOKEN_PLAN_PRODUCT_TYPES = ['personal', 'personal-hunyuan']

// 纯函数签名（now 作参数便于确定性单测与已知向量核对）：返回请求 URL、请求头与 body。
// TC3 口径：canonical headers = content-type;host;x-tc-action（action 小写），
// credential scope = 日期/tokenhub/tc3_request，kDate=HMAC('TC3'+SecretKey, 日期)。
function tencentTokenPlanSignedRequest(secretId, secretKey, productType, now) {
  const timestamp = Math.floor(now.getTime() / 1000)
  const date = now.toISOString().slice(0, 10)
  const payload = JSON.stringify({ ProductType: productType })
  const canonicalHeaders = 'content-type:' + TENCENT_TOKEN_PLAN_CONTENT_TYPE + '\n'
    + 'host:' + TENCENT_TOKEN_PLAN_HOST + '\n'
    + 'x-tc-action:' + TENCENT_TOKEN_PLAN_ACTION.toLowerCase() + '\n'
  const signedHeaders = 'content-type;host;x-tc-action'
  const canonicalRequest = ['POST', '/', '', canonicalHeaders, signedHeaders, volcengineSha256Hex(payload)].join('\n')
  const credentialScope = date + '/' + TENCENT_TOKEN_PLAN_SERVICE + '/tc3_request'
  const stringToSign = ['TC3-HMAC-SHA256', String(timestamp), credentialScope, volcengineSha256Hex(canonicalRequest)].join('\n')
  const kSigning = volcengineHmac(
    volcengineHmac(volcengineHmac('TC3' + secretKey, date), TENCENT_TOKEN_PLAN_SERVICE),
    'tc3_request')
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex')
  return {
    url: 'https://' + TENCENT_TOKEN_PLAN_HOST + '/',
    body: payload,
    headers: {
      'Content-Type': TENCENT_TOKEN_PLAN_CONTENT_TYPE,
      Host: TENCENT_TOKEN_PLAN_HOST,
      'X-TC-Action': TENCENT_TOKEN_PLAN_ACTION,
      'X-TC-Version': TENCENT_TOKEN_PLAN_VERSION,
      'X-TC-Region': TENCENT_TOKEN_PLAN_REGION,
      'X-TC-Timestamp': String(timestamp),
      Authorization: 'TC3-HMAC-SHA256 Credential=' + secretId + '/' + credentialScope
        + ', SignedHeaders=' + signedHeaders + ', Signature=' + signature,
    },
  }
}

// 提取控制面业务错误信封（Response.Error）；无错误 → null。
function tencentTokenPlanResponseError(body) {
  if (!body || typeof body !== 'object') return null
  const response = body.Response && typeof body.Response === 'object' ? body.Response : null
  const err = response && response.Error
  if (!err || typeof err !== 'object') return null
  const code = typeof err.Code === 'string' ? err.Code : ''
  const message = typeof err.Message === 'string' ? err.Message : ''
  return code.length > 0 || message.length > 0 ? { code: code, message: message } : null
}

// 鉴权类错误（SecretId/SecretKey 不对、签名失败、无只读权限）：硬停并引导换凭据。
function tencentTokenPlanIsAuthError(code, status) {
  if (status === 401 || status === 403) return true
  if (typeof code !== 'string' || code.length === 0) return false
  return /authfailure|signature|unauthorized|forbidden|credential|secretid|notauthorized/i.test(code)
}

// 单池解析：返回 { state: 'active'|'used-up'|'no-plan'|'unknown', total, used, resetsAt }。
// 完全不认识（无 Response 对象、无 PackageStatus）→ null，调用方保留上一份好快照。
// active 但额度字段缺失/非法 → state unknown（不伪造 0%）。
function parseTencentTokenPlanPackage(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const response = body.Response && typeof body.Response === 'object' ? body.Response : null
  if (!response || typeof response.PackageStatus !== 'string') return null
  const status = response.PackageStatus.trim().toLowerCase()
  if (status === 'unpurchased' || status === 'isolated' || status === 'destroyed'
    || status === 'stopped' || status === 'failed') {
    return { state: 'no-plan', total: null, used: null, resetsAt: null }
  }
  if (status !== 'active' && status !== 'used_up') {
    return { state: 'unknown', total: null, used: null, resetsAt: null }
  }
  let total = parseFiniteNonNegativeAmount(response.TotalCredits)
  if (total == null || total <= 0) total = parseFiniteNonNegativeAmount(response.CycleCredits)
  const used = parseFiniteNonNegativeAmount(response.TotalUsed)
  if (total == null || total <= 0 || used == null) {
    return { state: 'unknown', total: null, used: null, resetsAt: null }
  }
  return {
    state: status === 'used_up' ? 'used-up' : 'active',
    total: total,
    used: status === 'used_up' ? total : Math.min(used, total),
    resetsAt: normalizeResetAt(response.PeriodEndDate),
  }
}

// 双池合并：通用版与 Hy 版可同时持有，信息栏只有一个一个月窗口——按积分加权合并
// （已用 = 两池已用之和 / 两池总额之和），重置时刻取两池中较早的周期到期日。
// 任一池不认识（null/unknown）且另一池也无数据 → null；一池无套餐不拖累另一池。
function parseTencentTokenPlanUsage(bodies, windowLabels) {
  const wl = windowLabels || WINDOW_LABELS
  const pools = []
  let recognized = false
  for (const body of bodies) {
    const pool = parseTencentTokenPlanPackage(body)
    if (!pool) continue
    recognized = true
    if (pool.state === 'active' || pool.state === 'used-up') pools.push(pool)
  }
  if (!recognized) return null
  if (pools.length === 0) return { plan: 'Tencent Token Plan', windows: [] }
  let total = 0
  let used = 0
  let resetsAt = null
  for (const pool of pools) {
    total += pool.total
    used += pool.used
    if (pool.resetsAt != null && (resetsAt == null || pool.resetsAt < resetsAt)) resetsAt = pool.resetsAt
  }
  const usedPercent = Math.round(Math.max(0, Math.min(100, (used / total) * 100)))
  return {
    plan: 'Tencent Token Plan',
    windows: [{ key: 'monthly', label: wl.monthly, usedPercent: usedPercent, resetsAt: resetsAt }],
  }
}

// ---------- FR-15 / MiniMax Token Plan 解析（半官方 B 级端点） ----------
// 数据源：GET /v1/token_plan/remains（官方 CLI MiniMax-AI/cli 已切换到此端点；旧端点
// /v1/api/openplatform/coding_plan/remains 已被官方弃用）。Global api.minimax.io 与国内
// api.minimaxi.com 双域名提供同一接口，按 providerId 路由（minimax / minimax-cn）。
//
// 响应形态：base_resp.{status_code,status_msg} + model_remains[]，每个条目是一种模型配额桶
// （general / video / …），同时携带两个窗口：
//   5 小时：current_interval_remaining_percent（剩余 0-100）+ end_time（毫秒）
//   周    ：current_weekly_remaining_percent（剩余 0-100）+ weekly_end_time（毫秒）
// current_interval_total_count / current_interval_usage_count 在真实响应里恒为 0（占位字段），
// 不能据此推算百分比，因此只使用 *_remaining_percent。
//
// 多桶聚合：信息栏只关心「用户当前还有多少额度可用」，同一窗口类型取**剩余最低**（最紧的桶）；
// 取首个桶会让未启用的桶把数字顶成 100%，与真实体感相反。resetsAt 取该窗口类型下最早的结束时刻。
// 品牌名不翻译（与服务商展示名一致），套餐名走字面量常量。
const MINIMAX_PLAN_NAME = 'MiniMax Token Plan'

function minimaxBaseUrl(providerId) {
  return providerId === 'minimax-cn' ? 'https://api.minimaxi.com' : 'https://api.minimax.io'
}

// 取条目里的数值字段（容忍数字型字符串；负数/缺失/非法一律 null）。
// 与 parseFiniteNonNegativeAmount 同口径，名字保留（测试按契约引用），实现只调一份。
function minimaxNumericField(value) {
  return parseFiniteNonNegativeAmount(value)
}

// 剩余百分比 → [0,100] 整数；缺失/非法/负数 → null（该条目跳过）
function minimaxRemainingPercent(value) {
  const v = minimaxNumericField(value)
  if (v == null) return null
  return Math.round(Math.max(0, Math.min(100, v)))
}

// 聚合 model_remains[]：同一窗口类型取最小剩余（最紧的桶，并列取先出现者）。
// resetsAt 与显示的聚合值同源：取最紧桶自己的结束时刻（聚合值只有在该桶重置时才改善）；
// 最紧桶缺结束时刻时回退到该窗口类型下所有桶里最早的有效结束时刻，仍无 → null（窗口保留）。
// 2026-12 M Plan 新形态：current_interval_used_percent 是字符串（如 "8%"），
// current_interval_status 1=正常 / 2=用尽 / 3=无限制。剩余百分比字段缺失时
// 用已用百分比反推；status=2 恒为已用 100%，status=3 该窗口不设限直接跳过。
function minimaxRemainingFromEntry(entry, remainingField, usedField, statusField) {
  const status = minimaxNumericField(entry[statusField])
  if (status === 3) return null
  if (status === 2) return 0
  const remaining = minimaxRemainingPercent(entry[remainingField])
  if (remaining != null) return remaining
  const rawUsed = entry[usedField]
  const usedText = typeof rawUsed === 'string' ? rawUsed.trim().replace(/%$/, '') : rawUsed
  const used = minimaxRemainingPercent(usedText)
  return used == null ? null : 100 - used
}

function minimaxAggregateRemainingPercents(modelRemains) {
  if (!Array.isArray(modelRemains)) return null
  let fiveHourRemaining = null
  let weeklyRemaining = null
  let fiveHourTightestEnd = null
  let weeklyTightestEnd = null
  let fiveHourEarliestEnd = null
  let weeklyEarliestEnd = null
  for (let i = 0; i < modelRemains.length; i++) {
    const entry = modelRemains[i]
    if (!entry || typeof entry !== 'object') continue
    const end5 = minimaxNumericField(entry.end_time)
    const endW = minimaxNumericField(entry.weekly_end_time)
    const rem5 = minimaxRemainingFromEntry(entry, 'current_interval_remaining_percent', 'current_interval_used_percent', 'current_interval_status')
    if (rem5 != null && (fiveHourRemaining == null || rem5 < fiveHourRemaining)) {
      fiveHourRemaining = rem5
      fiveHourTightestEnd = end5
    }
    const remW = minimaxRemainingFromEntry(entry, 'current_weekly_remaining_percent', 'current_weekly_used_percent', 'current_weekly_status')
    if (remW != null && (weeklyRemaining == null || remW < weeklyRemaining)) {
      weeklyRemaining = remW
      weeklyTightestEnd = endW
    }
    if (end5 != null && (fiveHourEarliestEnd == null || end5 < fiveHourEarliestEnd)) fiveHourEarliestEnd = end5
    if (endW != null && (weeklyEarliestEnd == null || endW < weeklyEarliestEnd)) weeklyEarliestEnd = endW
  }
  if (fiveHourRemaining == null && weeklyRemaining == null) return null
  return {
    fiveHourRemaining: fiveHourRemaining,
    weeklyRemaining: weeklyRemaining,
    fiveHourEnd: fiveHourTightestEnd != null ? fiveHourTightestEnd : fiveHourEarliestEnd,
    weeklyEnd: weeklyTightestEnd != null ? weeklyTightestEnd : weeklyEarliestEnd,
  }
}

// 解析 MiniMax /v1/token_plan/remains → 统一窗口数组（与智谱/小米同型）。
// base_resp.status_code≠0 / model_remains 空 / 无任何窗口值 → null（调用方按 parse 错误处理并保留旧快照）。
function parseMinimaxTokenPlanRemains(body, windowLabels) {
  if (!body || typeof body !== 'object') return null
  const baseResp = body.base_resp
  if (baseResp && typeof baseResp === 'object') {
    const statusCode = minimaxNumericField(baseResp.status_code)
    if (statusCode != null && statusCode !== 0) return null
  }
  const modelRemains = body.model_remains
  if (!Array.isArray(modelRemains) || modelRemains.length === 0) return null
  const agg = minimaxAggregateRemainingPercents(modelRemains)
  if (!agg) return null
  const wl = windowLabels || WINDOW_LABELS
  const windows = []
  if (agg.fiveHourRemaining != null) {
    windows.push({
      key: 'five_hour',
      label: wl.five_hour,
      usedPercent: 100 - agg.fiveHourRemaining,
      resetsAt: agg.fiveHourEnd,
    })
  }
  if (agg.weeklyRemaining != null) {
    windows.push({
      key: 'seven_day',
      label: wl.seven_day,
      usedPercent: 100 - agg.weeklyRemaining,
      resetsAt: agg.weeklyEnd,
    })
  }
  if (windows.length === 0) return null
  return { plan: MINIMAX_PLAN_NAME, windows: windows }
}

// 快照更新规则（"失败保留旧快照"的纯函数形态）：失败保留旧 data/fetchedAt 只换 error；成功换 data 并更新 fetchedAt
// 快照合并（订阅/账单共用）：失败保留旧 data/fetchedAt、只换 error；成功替换 data 并刷新时间。
// fallbackCode 区分两条通道的兜底错误（旧快照与新错误都没有时的最后一道，平时走不到）。
function mergeSnapshotResult(prev, result, translate, fallbackCode) {
  if (translate === undefined) translate = t
  if (!result || result.error) {
    return {
      data: prev && prev.data ? prev.data : null,
      fetchedAt: prev && prev.fetchedAt ? prev.fetchedAt : null,
      error: result ? result.error : { kind: 'exception', code: fallbackCode, message: translate('error.' + fallbackCode) },
    }
  }
  return { data: result.data || null, fetchedAt: Date.now(), error: null }
}
// 对外名字保留（测试按名抽取快照语义、check-host 按名断言存在）：行为与原来逐字一致。
function mergeSubscriptionResult(prev, result, translate) {
  return mergeSnapshotResult(prev, result, translate, 'subscription.request-failed')
}
// 快照引擎（订阅/账单共用）：并发去重 + seq 防旧覆盖 + 失败退避 + 新鲜度判定。
// 数据投影（out 对象形状）两边完全不同，留在各自 RPC 里手写；这里只收机械部分。
// merge(snap, result, translate) 由调用方注入；fetch 统一按 src.fetch(arg) 调用，
// 不需要路由参数的源忽略 arg（与原来 kickBillingRefresh 不传参等价）。
function createSnapshotEngine(sources, options) {
  const snapshots = Object.create(null)
  const seq = Object.create(null)
  const inFlight = Object.create(null)
  const requested = Object.create(null)
  const lastFailAt = Object.create(null)
  const merge = options.merge
  const normalize = options.normalize || null
  const translate = options.translate
  function kick(key, arg) {
    const src = sources[key]
    if (!src) return Promise.resolve()
    if (inFlight[key]) return inFlight[key]
    const n = (seq[key] || 0) + 1
    seq[key] = n
    inFlight[key] = src.fetch(arg).then(function (result) {
      if (seq[key] === n) {
        if (normalize && result && result.data) result.data = normalize(result.data)
        snapshots[key] = merge(snapshots[key], result, translate)
        lastFailAt[key] = result && result.error ? Date.now() : 0
      }
    }).catch(function (err) {
      if (seq[key] === n) {
        snapshots[key] = merge(snapshots[key], { error: { kind: 'exception', message: String((err && err.message) || err) } }, translate)
        lastFailAt[key] = Date.now()
      }
    }).finally(function () {
      inFlight[key] = null
    })
    return inFlight[key]
  }
  return {
    kick: kick,
    markRequested: function (key) { requested[key] = true },
    get: function (key) { return snapshots[key] || { data: null, fetchedAt: null, error: null } },
    lastFailAt: function (key) { return lastFailAt[key] || 0 },
    isStale: function (key, refreshMs, backoffMs, nowMs) {
      const snap = snapshots[key] || { fetchedAt: null }
      return (!snap.fetchedAt || (nowMs - snap.fetchedAt) > refreshMs) && (nowMs - (lastFailAt[key] || 0)) >= backoffMs
    },
    refreshActive: function (refreshMs, backoffMs, argForKey) {
      const nowMs = Date.now()
      for (const key in sources) {
        if (!requested[key]) continue
        if (nowMs - (lastFailAt[key] || 0) < backoffMs) continue
        kick(key, argForKey ? argForKey(key) : undefined)
      }
    },
  }
}

// 读 auth.json：{ ok:true, auth } 或 { ok:false, reason:'missing'|'corrupt' }（缺失/损坏一律不抛异常）
function readCodexAuthFile(filePath) {
  let raw = null
  try {
    raw = readFileSync(filePath, 'utf8')
  } catch (err) {
    return { ok: false, reason: err && err.code === 'ENOENT' ? 'missing' : 'corrupt' }
  }
  let auth = null
  try {
    auth = JSON.parse(raw)
  } catch (err) {
    return { ok: false, reason: 'corrupt' }
  }
  if (!auth || typeof auth !== 'object' || Array.isArray(auth)) return { ok: false, reason: 'corrupt' }
  return { ok: true, auth: auth }
}

// ================= v1.7 纯函数（FR-8/9/10/11/12/13/14；供单测直接提取） ==========
// ---------- FR-8 / D7：本地 JWT 解码（纯本地，零网络） ----------
// 解码 JWT payload：base64url → base64（补 padding）→ Buffer → JSON；任何一步失败返回 null
function decodeJwtPayload(token) {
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

// ChatGPT claims 命名空间：2026-08 实测 id_token 的订阅字段嵌套在
// "https://api.openai.com/auth" 下（非扁平顶层）；扁平形态做兼容兜底
function chatgptClaimSource(payload) {
  if (!payload || typeof payload !== 'object') return null
  const ns = payload['https://api.openai.com/auth']
  if (ns && typeof ns === 'object' && !Array.isArray(ns)) return ns
  return payload
}

// 解析 Codex/ChatGPT id_token → { planType, expiryMs }；字段全缺失 / 解码失败 → null（静默降级）
function parseCodexJwt(token) {
  const payload = decodeJwtPayload(token)
  if (!payload) return null
  const claims = chatgptClaimSource(payload)
  if (!claims) return null
  const planType = typeof claims.chatgpt_plan_type === 'string' && claims.chatgpt_plan_type.length > 0 ? claims.chatgpt_plan_type : null
  let expiryMs = null
  if (typeof claims.chatgpt_subscription_active_until === 'string' && claims.chatgpt_subscription_active_until.length > 0) {
    const t = Date.parse(claims.chatgpt_subscription_active_until)
    if (!isNaN(t)) expiryMs = t
  }
  if (!planType && !expiryMs) return null
  return { planType: planType, expiryMs: expiryMs }
}

// ---------- Issue #274：DSH Go / 安卓 App 的引擎侧授权服务（appAuth）→ ChatGPT 订阅额度 ----------
// 背景：DSH Go 的 ChatGPT 登录由宿主侧 appAuth 服务完成（App 的 app/assets/engine/auth/index.mjs
// 把 bridge.mjs 挂成名为 appAuth 的 Remote 服务），OAuth grant 存在 $DSH_HOME/.credentials.yaml
// （record key llm-pi-ai/openai-codex，见 bridge.mjs 的 recordKeyFor），不会写 ~/.codex/auth.json。
// 安卓 proot 里没有桌面登录文件 → 旧实现只能报 no-key，客户端显示红色「刷新失败」。
// 该服务 usage(provider) 的返回（bridge.mjs 的 usage/#queryUsage）：
//   { provider, status: 'ok' | 'not_signed_in' | 'unavailable' | 'unsupported',
//     windows: [{ id: 'primary' | 'secondary', usedPercent, resetAt: ISO 字符串 | null, windowSeconds? }],
//     plan?（plan_type）, reason?（invalid_response / expired / auth_required / permission_denied /
//     network / rate_limited） }
// 下面两个函数只做纯映射（不读凭据、不发请求）：状态 → 错误码的翻译在 apply 内的 appAuthCodexError。
const APP_AUTH_CODEX_PROVIDER = 'openai-codex'
// appAuth 成功结果缓存：bridge 对同一 provider 有 10 秒节流（窗口内再问会返回 rate_limited），
// 而客户端打开页面/手动刷新会绕过 60 秒快照周期连续强制刷新；20 秒缓存把落在节流窗口里的
// 第二次调用挡在插件侧，避免「刚刷新成功再点一次就变红」。
const APP_AUTH_USAGE_CACHE_MS = 20000
// 撞上节流时，手上 2 分钟内的成功快照仍然可信，直接沿用，不把一次节流显示成失败。
const APP_AUTH_RATE_LIMIT_FALLBACK_MS = 120000

// appAuth 窗口 → 插件窗口键：优先按接口给的时长（windowSeconds）判真实窗口，没给时长再按
// ChatGPT 的历史语义兜底（primary = 5 小时滚动窗口，secondary = 周窗口）。未知 id 且无时长 → null。
// 不认识的窗口一律跳过，不猜测时长（沿用「未知跳过」的既有哲学）。
function appAuthWindowKey(id, windowSeconds) {
  const seconds = typeof windowSeconds === 'number' && isFinite(windowSeconds) && windowSeconds > 0 ? windowSeconds : null
  if (seconds != null) {
    if (seconds <= 6 * 3600) return 'five_hour'
    if (seconds <= 8 * 86400) return 'seven_day'
    return 'monthly'
  }
  if (id === 'primary' || id === 'five_hour') return 'five_hour'
  if (id === 'secondary' || id === 'seven_day') return 'seven_day'
  if (id === 'monthly') return 'monthly'
  return null
}

// appAuth.usage 返回值 → 归一化结构 { status, reason, plan, planType, windows }。
// usedPercent 沿用插件语义「已用百分比」（客户端默认显示 100 - usedPercent = 剩余），
// 与接口方向一致，不做翻转；resetsAt 统一成毫秒（ISO 字符串 → Date.parse）。
function parseAppAuthCodexUsage(result, windowLabels) {
  const wl = windowLabels || WINDOW_LABELS
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    return { status: 'unavailable', reason: 'invalid_response', plan: null, planType: null, windows: [] }
  }
  const status = typeof result.status === 'string' ? result.status : ''
  const reason = typeof result.reason === 'string' && result.reason.length > 0 ? result.reason : null
  const planType = typeof result.plan === 'string' && result.plan.length > 0 ? result.plan : null
  const plan = planType ? planDisplayName(planType) : null
  const windows = []
  const seen = {}
  const source = Array.isArray(result.windows) ? result.windows : []
  for (let i = 0; i < source.length; i++) {
    const win = source[i]
    if (!win || typeof win !== 'object') continue
    const percent = parsePercent(win.usedPercent)
    if (percent == null) continue
    const key = appAuthWindowKey(win.id, win.windowSeconds)
    if (!key || seen[key]) continue
    seen[key] = true
    windows.push({
      key: key,
      label: wl[key],
      usedPercent: Math.round(percent),
      resetsAt: normalizeResetAt(win.resetAt),
    })
  }
  if (status === 'ok') return { status: 'ok', reason: null, plan: plan, planType: planType, windows: windows }
  if (status === 'not_signed_in') return { status: 'not_signed_in', reason: null, plan: plan, planType: planType, windows: [] }
  if (status === 'unsupported') return { status: 'unsupported', reason: reason, plan: plan, planType: planType, windows: [] }
  return { status: 'unavailable', reason: reason, plan: plan, planType: planType, windows: [] }
}

// /backend-api/wham/usage → 统一的 { provider, plan, planType, expiryAt, windows }。
// 这是 Codex 后端的额度接口：primary_window/secondary_window 带 used_percent、
// reset_at（Unix 秒）和 limit_window_seconds。SIWC 的 token 官方明确不接受，
// 所以只有本机存在 Codex 登录文件时才有数据。
function parseCodexWhamUsage(body, windowLabels) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const wl = windowLabels || WINDOW_LABELS
  const windows = []
  const seen = {}
  const addWindow = function (win, id) {
    if (!win || typeof win !== 'object') return
    const percent = parsePercent(win.used_percent)
    const key = appAuthWindowKey(id, win.limit_window_seconds)
    if (percent == null || !key || seen[key]) return
    seen[key] = true
    windows.push({
      key: key,
      label: wl[key],
      usedPercent: Math.round(percent),
      resetsAt: normalizeResetAt(win.reset_at),
    })
  }
  const rateLimit = body.rate_limit && typeof body.rate_limit === 'object' ? body.rate_limit : {}
  addWindow(rateLimit.primary_window, 'primary')
  addWindow(rateLimit.secondary_window, 'secondary')
  // Business 计划没有 rate_limit，只有管理员设的月度上限。
  const spend = body.spend_control && typeof body.spend_control === 'object' ? body.spend_control.individual_limit : null
  if (windows.length === 0 && spend && typeof spend === 'object') {
    let percent = parsePercent(spend.used_percent)
    if (percent == null) {
      const used = Number(spend.used)
      const limit = Number(spend.limit)
      if (isFinite(used) && isFinite(limit) && limit > 0) percent = (used / limit) * 100
    }
    if (percent != null) {
      windows.push({ key: 'monthly', label: wl.monthly, usedPercent: Math.round(percent), resetsAt: normalizeResetAt(spend.reset_at) })
    }
  }
  if (windows.length === 0) return null
  const planType = typeof body.plan_type === 'string' && body.plan_type.length > 0 ? body.plan_type : null
  return {
    provider: 'codex',
    plan: planType ? planDisplayName(planType) : null,
    planType: planType,
    expiryAt: null,
    windows: windows,
  }
}

// ---------- FR-9 / D8：小米 MiMo 解析（数值一律容错：字符串/数字、百分比 0-1 或 0-100 双形态） ----------
function xiaomiRegionBaseUrl(region) {
  if (region === 'sgp') return 'https://token-plan-sgp.xiaomimimo.com'
  if (region === 'ams') return 'https://token-plan-ams.xiaomimimo.com'
  return 'https://token-plan-cn.xiaomimimo.com'
}

// 百分比 → 0-100 整数（接口可能返回 0.1661=16.61% 或直接 16.61；>1 视为已是百分比）
function xiaomiPercentToUsed(percent) {
  const v = parseFiniteNonNegativeAmount(percent)
  if (v == null) return null
  const scaled = v <= 1 ? v * 100 : v
  return Math.round(Math.min(100, scaled))
}

// 解析 /v1/tokenPlan/usage：data.monthUsage（used/limit/percent）或 items[] 中 month_total_token；
// plan_name → 套餐名；返回统一月度窗口（重置时刻由本地推导：下月 1 日零点）
function parseXiaomiTokenPlanUsage(body, windowLabels) {
  if (!body || typeof body !== 'object') return null
  const data = body.data && typeof body.data === 'object' ? body.data : body
  let used = null
  let limit = null
  let percent = null
  const mu = data.monthUsage
  if (mu && typeof mu === 'object') {
    if (typeof mu.percent === 'number' || typeof mu.percent === 'string') percent = mu.percent
    if (typeof mu.used === 'number' || typeof mu.used === 'string') used = parseFiniteNonNegativeAmount(mu.used)
    if (typeof mu.limit === 'number' || typeof mu.limit === 'string') limit = parseFiniteNonNegativeAmount(mu.limit)
  }
  if (percent == null && Array.isArray(data.items)) {
    for (let i = 0; i < data.items.length; i++) {
      const item = data.items[i]
      if (!item || typeof item !== 'object') continue
      if (item.name !== 'month_total_token') continue
      if (typeof item.percent === 'number' || typeof item.percent === 'string') percent = item.percent
      if (typeof item.used === 'number' || typeof item.used === 'string') used = parseFiniteNonNegativeAmount(item.used)
      if (typeof item.limit === 'number' || typeof item.limit === 'string') limit = parseFiniteNonNegativeAmount(item.limit)
      break
    }
  }
  let usedPercent = xiaomiPercentToUsed(percent)
  if (usedPercent == null && used != null && limit != null && limit > 0) usedPercent = Math.round(Math.min(100, (used / limit) * 100))
  if (usedPercent == null) return null
  let planName = null
  const maybePlan = data.plan_name != null ? data.plan_name : (body.plan_name != null ? body.plan_name : (data.planName != null ? data.planName : null))
  if (typeof maybePlan === 'string' && maybePlan.length > 0) planName = maybePlan
  const wl = windowLabels || WINDOW_LABELS
  return { plan: planName, windows: [{ key: 'monthly', label: wl.monthly, usedPercent: usedPercent, resetsAt: nextMonthStartMs() }] }
}

// 解析 Token Plan /v1/user/balance 的套餐形态：{token_balance, token_limit, plan_name} → 月度额度窗
function parseXiaomiTokenPlanBalance(body, windowLabels) {
  if (!body || typeof body !== 'object') return null
  const data = body.data && typeof body.data === 'object' ? body.data : body
  const tokenBalance = parseFiniteNonNegativeAmount(data.token_balance)
  const tokenLimit = parseFiniteNonNegativeAmount(data.token_limit)
  if (tokenBalance == null || tokenLimit == null || tokenLimit <= 0) return null
  const usedPercent = xiaomiPercentToUsed(Math.max(0, Math.min(1, (tokenLimit - tokenBalance) / tokenLimit)))
  let planName = null
  const maybePlan = data.plan_name != null ? data.plan_name : (body.plan_name != null ? body.plan_name : null)
  if (typeof maybePlan === 'string' && maybePlan.length > 0) planName = maybePlan
  const wl = windowLabels || WINDOW_LABELS
  return { plan: planName, windows: [{ key: 'monthly', label: wl.monthly, usedPercent: usedPercent, resetsAt: nextMonthStartMs() }] }
}

// 解析按量 /v1/platform/balance（官方账单查询 OpenAPI）。旧 /v1/user/balance
// 形态仅保留为兼容兜底，避免升级瞬间丢失最后一份可用快照。
function parseXiaomiPaygBalance(body) {
  if (!body || typeof body !== 'object') return null
  const infos = Array.isArray(body.balance_infos) ? body.balance_infos : null
  if (infos) {
    const info = infos.find(function (item) { return item && typeof item === 'object' })
    if (!info) return null
    const total = parseFiniteNonNegativeAmount(info.total_available)
    if (total == null) return null
    const granted = parseFiniteNonNegativeAmount(info.gift_balance)
    const toppedUp = parseFiniteNonNegativeAmount(info.cash_balance)
    return {
      currency: typeof info.currency === 'string' && info.currency.length > 0 ? info.currency : 'CNY',
      total: total,
      granted: granted == null ? 0 : granted,
      toppedUp: toppedUp == null ? 0 : toppedUp,
      frozen: parseFiniteNonNegativeAmount(info.frozen_balance),
      creditAvailable: parseFiniteNonNegativeAmount(info.credit_available),
      plan: null,
    }
  }
  const data = body.data && typeof body.data === 'object' ? body.data : body
  const total = parseFiniteNonNegativeAmount(data.balance)
  if (total == null) return null
  const granted = parseFiniteNonNegativeAmount(data.granted_balance)
  const toppedUp = parseFiniteNonNegativeAmount(data.charge_balance)
  return {
    currency: 'CNY',
    total: total,
    granted: granted == null ? 0 : granted,
    toppedUp: toppedUp == null ? 0 : toppedUp,
    plan: data.plan != null ? data.plan : null,
  }
}

// Atlas Cloud 账户余额（官方 Billing Public API，2026-12-25 每日扫描）：
// GET https://api.atlascloud.ai/public/v1/balance，Bearer 模型 API Key
// （apikey-…，management key 官方不接受）。官方示例响应：
// { object:'balance', scope:'account', account:{id,name,type},
//   available:{value:'125.500000',currency:'usd'}, cash:{value,currency},
//   bonus:{value,currency}, subscription_bonus:{value,currency},
//   frozen:{value,currency}, credit_grant:{status,granted,used,
//   remaining_overdraft,overdrawn}, request_id }，金额为六位小数字符串。
// total 取 available.value（容忍 number/string）；available 缺失、负数或
// 币种不是 usd 一律返回 null（保留旧快照，不拿异币种冒充 USD）。
// granted = bonus + subscription_bonus（缺失/异币种/坏值按 0），
// toppedUp = cash。注意：显示的是账户余额，Coding Plan 点数是独立额度、
// 不在账户余额内，官方无只读接口读周/月点数，这里不编造。
function parseAtlasCloudBalance(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const available = body.available
  if (!available || typeof available !== 'object') return null
  if (typeof available.currency !== 'string' || available.currency.toLowerCase() !== 'usd') return null
  const total = parseFiniteNonNegativeAmount(available.value)
  if (total == null) return null
  function bucket(name) {
    const entry = body[name]
    if (!entry || typeof entry !== 'object') return 0
    if (typeof entry.currency === 'string' && entry.currency.toLowerCase() !== 'usd') return 0
    const amount = parseFiniteNonNegativeAmount(entry.value)
    return amount == null ? 0 : amount
  }
  return {
    currency: 'USD',
    total: total,
    granted: bucket('bonus') + bucket('subscription_bonus'),
    toppedUp: bucket('cash'),
  }
}

// Balance APIs commonly encode amounts as strings.  Number.parseFloat is too
// permissive here ("12.3garbage" becomes 12.3) and `|| 0` turns a malformed
// response into a convincing but false zero balance.  A malformed required
// amount must make the whole snapshot fail so the caller can keep the last
// known-good value and show a refresh warning.
function parseFiniteNonNegativeAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null
  if (typeof value !== 'string' || value.trim().length === 0) return null
  const parsed = Number(value.trim())
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

// ---------- DSH 桌面端内置账号余额解析（宿主 deepseekAccount 服务） ----------
// 平台把金额作为**字符串**下发（Web 端交给 big.js，其十进制语法允许省略整数/小数部分与十进制
// 指数，例如 '0E-16'、'5.0000000000000000'）。这里沿用 parseFiniteNonNegativeAmount 的严格口径：
// 形态不认识就让整条快照失败，由调用方保留上一次好数据 —— 宁可继续显示旧数，也不显示一个
// 好看但造出来的 0。
function platformWalletSum(wallets, currency) {
  let amount = 0
  let seen = false
  for (const wallet of wallets) {
    if (!wallet || wallet.currency !== currency) continue
    const parsed = parseFiniteNonNegativeAmount(wallet.balance)
    if (parsed == null) return { ok: false, seen: true, amount: 0 }
    amount += parsed
    seen = true
  }
  return { ok: true, seen: seen, amount: amount }
}

// 官方 total_balance = granted + topped_up，所以充值钱包（value）加赠送钱包（bonusWallets）求和：
// 「内置账号」与「API Key」两条路读到的是同一个数，用户换通道不会被两个余额吓到。
// 币种优先 CNY、其次 USD（与 DeepSeek API Key 路同一先例）；两个币种都没有钱包 → null。
function parsePlatformAccountBalance(result) {
  if (!result || result.status !== 'ready') return null
  const toppedUpWallets = Array.isArray(result.value) ? result.value : []
  const grantedWallets = Array.isArray(result.bonusWallets) ? result.bonusWallets : []
  for (const currency of ['CNY', 'USD']) {
    const toppedUp = platformWalletSum(toppedUpWallets, currency)
    const granted = platformWalletSum(grantedWallets, currency)
    if (!toppedUp.ok || !granted.ok) return null
    if (!toppedUp.seen && !granted.seen) continue
    return {
      currency: currency,
      total: toppedUp.amount + granted.amount,
      granted: granted.amount,
      toppedUp: toppedUp.amount,
    }
  }
  return null
}

function parsePercent(value) {
  const parsed = typeof value === 'number'
    ? value
    : (typeof value === 'string' && value.trim().length > 0 ? Number(value.trim()) : NaN)
  return Number.isFinite(parsed) && parsed >= 0 ? Math.min(100, parsed) : null
}

// ---------- FR-3：智谱 Z.ai / GLM 套餐额度解析（parseZaiQuota） ----------
// 智谱 Coding Plan 2026-07-30 起改为积分制（credits）：同一批窗口的条目类型由
// TOKENS_LIMIT 变为 CREDIT_LIMIT，但 unit/number 语义不变（官方文档与 CodexBar、
// tokn、opencodex 三个社区实现一致）：
//   unit=3 表示「小时」，number=5 → 5 小时滚动窗口（配额消耗 5 小时后动态重置）
//   unit=6 表示「周」，  number=1 → 每周窗口（订阅激活起每 7 天重置）
// TIME_LIMIT 是另一类条目（MCP 工具调用月度额度），unit/number 语义与时间无关。
// 两种类型都必须接受——积分制账号只返回 CREDIT_LIMIT，老账号只返回 TOKENS_LIMIT，
// 迁移期还可能两种并存。
const ZAI_LIMIT_TYPES = ['TOKENS_LIMIT', 'CREDIT_LIMIT']
// (unit, number) → 窗口键：只在时长与已知窗口完全吻合时才映射，避免把未知时长
// （如未来新增的日窗口、10 小时窗口）错标成 5 小时窗口
const ZAI_LIMIT_WINDOWS = {
  '3:5': 'five_hour', // 3=小时 × 5 → 5 小时滚动窗口
  '6:1': 'seven_day', // 6=周 × 1 → 每周窗口
}

// 取 limit 里的数值字段（容忍数字型字符串，如 "5"；其余返回 null）。
// 注意与 parseFiniteNonNegativeAmount 的区别：limit 语义允许负数哨兵值，这里只要求有限，
// 不另做 >= 0 截断——两处不可合并，合了会把上游的负数语义吞掉。
function zaiLimitNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value.trim())
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

// 已用百分比：优先由原始计数推算，计数不可用时才回退接口给出的 percentage。
// 依据：上游 percentage 是整数（精度有限，低用量时可能取整到 0 → 底条显示 100%），
// 而 remaining/currentValue 与配额上限（usage，老形态为 total）是自洽的原始计数，
// 推算值更准也更抗 schema 漂移（CodexBar 同此策略）。
// 返回 0–100 的浮点数，无法计算时返回 null（调用方跳过该窗口）。
function zaiUsedPercent(limit) {
  // 配额上限：积分制用 usage，老 TOKENS_LIMIT 形态用 total
  const usage = zaiLimitNumber(limit.usage)
  const total = usage == null ? zaiLimitNumber(limit.total) : usage
  if (total == null || total <= 0) return parsePercent(limit.percentage)
  // 已用量：优先「上限 - 剩余」，回退 currentValue
  const remaining = zaiLimitNumber(limit.remaining)
  const current = zaiLimitNumber(limit.currentValue)
  const used = remaining != null ? total - remaining : current
  if (used == null) return parsePercent(limit.percentage)
  return Math.max(0, Math.min(100, (used / total) * 100))
}

// 解析智谱 quota 响应（GET /api/monitor/usage/quota/limit）→ 统一窗口数组
// data.limits[] 中 TOKENS_LIMIT / CREDIT_LIMIT 的已知窗口 → {key,label,usedPercent,resetsAt}；
// TIME_LIMIT（MCP 月度额度）→ monthly；未知类型/未知时长一律跳过，不报错（沿用「未知跳过」哲学）。
// level/planName → 套餐名（lite/standard/pro/max → 智谱 + 首字母大写）
function parseZaiQuota(body, windowLabels, translate) {
  if (!body || typeof body !== 'object') return null
  const data = body.data
  if (!data || typeof data !== 'object') return null
  // 语言必须由调用方传入（2026-09-25 审计 P0-1）：本函数是模块级，模块级 t 没有 ctx，恒为中文；
  // 只有 apply 内部重建的 t 才认宿主语言。漏传的后果是「英文宿主下智谱套餐名仍显示中文」。
  if (translate === undefined) translate = t
  const wl = windowLabels || WINDOW_LABELS
  const limits = Array.isArray(data.limits) ? data.limits : []
  const windows = []
  const seen = {} // 窗口键去重：迁移期 TOKENS_LIMIT 与 CREDIT_LIMIT 可能并存，同键只取首个
  for (let i = 0; i < limits.length; i++) {
    const limit = limits[i]
    if (!limit || typeof limit !== 'object') continue
    const isMcp = limit.type === 'TIME_LIMIT'
    if (!isMcp && ZAI_LIMIT_TYPES.indexOf(limit.type) < 0) continue
    const number = zaiLimitNumber(limit.number)
    // TIME_LIMIT 的 unit/number 不表达窗口时长（unit=5 是 MCP 月度标记），直接归入月度窗口
    const key = isMcp ? 'monthly' : ZAI_LIMIT_WINDOWS[String(zaiLimitNumber(limit.unit)) + ':' + String(number)]
    if (!key || seen[key]) continue
    const usedPercent = zaiUsedPercent(limit)
    if (usedPercent == null) continue
    seen[key] = true
    windows.push({
      key: key,
      label: wl[key],
      usedPercent: Math.round(usedPercent),
      resetsAt: normalizeResetAt(limit.nextResetTime),
    })
  }
  // 套餐名：level 如 lite/standard/pro/max → 显示 '智谱 ' + 首字母大写
  let planName = null
  if (typeof data.level === 'string' && data.level.length > 0) {
    const levelMap = { lite: 'Lite', standard: 'Standard', pro: 'Pro', max: 'Max' }
    const levelKey = data.level.toLowerCase()
    const mapped = Object.hasOwn(levelMap, levelKey) ? levelMap[levelKey] : null
    planName = mapped ? translate('host.zhipu', { mapped: mapped }) : (translate('host.zhipu.parseZaiQuota', { value: data.level.charAt(0).toUpperCase(), value2: data.level.slice(1) }))
  } else if (typeof body.planName === 'string' && body.planName.length > 0) {
    planName = body.planName
  }
  return { plan: planName, windows: windows }
}

// 月度窗口重置时刻（本地推导）：下月 1 日零点（接口无重置字段，A4 记录为本地推导）
function nextMonthStartMs(nowMs) {
  const d = new Date(typeof nowMs === 'number' ? nowMs : Date.now())
  return new Date(d.getFullYear(), d.getMonth() + 1, 1, 0, 0, 0, 0).getTime()
}

// ---------- FR-10 / D9：Together 账单解析（本月真实已用金额 USD） ----------
// 官方 /billing/usage：data[].usage[].cost 逐项求和；结构异常返回 null
function parseTogetherUsage(body) {
  if (!body || typeof body !== 'object') return null
  const data = Array.isArray(body.data) ? body.data : []
  let spend = null
  for (let i = 0; i < data.length; i++) {
    const win = data[i]
    if (!win || typeof win !== 'object') continue
    const usages = Array.isArray(win.usage) ? win.usage : []
    for (let j = 0; j < usages.length; j++) {
      const u = usages[j]
      const cost = u && typeof u === 'object' ? parseFiniteNonNegativeAmount(u.cost) : null
      if (cost != null) spend = (spend || 0) + cost
    }
  }
  return spend
}

// ---------- FR-11 / D10：Fireworks 解析 ----------
// GET /v1/accounts → account_id（响应形态兼容数组 / {accounts:[]} / {data:[]}）
function parseFireworksAccountId(body) {
  if (!body || typeof body !== 'object') return null
  const candidates = []
  if (Array.isArray(body.accounts)) candidates.push.apply(candidates, body.accounts)
  if (Array.isArray(body.data)) candidates.push.apply(candidates, body.data)
  if (Array.isArray(body)) candidates.push.apply(candidates, body)
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i]
    if (!c || typeof c !== 'object') continue
    const id = typeof c.id === 'string' && c.id.length > 0 ? c.id
      : (typeof c.name === 'string' && c.name.length > 0 ? c.name : null)
    if (id) return id
  }
  if (typeof body.id === 'string' && body.id.length > 0) return body.id
  return null
}

// 解析 billing/summary：lineItems[].totalCost 求和，回退 usageBuckets[].cost 求和
function parseFireworksSummary(body) {
  if (!body || typeof body !== 'object') return null
  let spend = null
  if (Array.isArray(body.lineItems)) {
    for (let i = 0; i < body.lineItems.length; i++) {
      const item = body.lineItems[i]
      const cost = item && typeof item === 'object' ? parseFiniteNonNegativeAmount(item.totalCost) : null
      if (cost != null) spend = (spend || 0) + cost
    }
  }
  if (spend == null && Array.isArray(body.usageBuckets)) {
    for (let i = 0; i < body.usageBuckets.length; i++) {
      const b = body.usageBuckets[i]
      const cost = b && typeof b === 'object' ? parseFiniteNonNegativeAmount(b.cost) : null
      if (cost != null) spend = (spend || 0) + cost
    }
  }
  return spend
}

// 解析 billingUsage（无金额时按 token 用量展示）：数值数组求和，字段名容错
function parseFireworksUsage(body) {
  if (!body || typeof body !== 'object') return null
  function tokenCount(value) {
    if (!value || typeof value !== 'object') return null
    const direct = parseFiniteNonNegativeAmount(value.totalTokens)
    if (direct != null) return direct
    const tokens = parseFiniteNonNegativeAmount(value.tokens)
    if (tokens != null) return tokens
    const input = parseFiniteNonNegativeAmount(value.inputTokens)
    const output = parseFiniteNonNegativeAmount(value.outputTokens)
    if (input == null && output == null) return null
    return (input || 0) + (output || 0)
  }
  let total = 0
  let hasToken = false
  const buckets = Array.isArray(body.usageBuckets) ? body.usageBuckets : (Array.isArray(body.buckets) ? body.buckets : [])
  for (let i = 0; i < buckets.length; i++) {
    const value = tokenCount(buckets[i])
    if (value != null) { total += value; hasToken = true }
  }
  if (!hasToken) {
    const value = tokenCount(body)
    if (value != null) { total = value; hasToken = true }
  }
  return hasToken ? total : null
}

// ---------- FR-12 / D11：AWS Bedrock（SigV4 纯实现，node:crypto） ----------
function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex')
}
function hmacSha256(key, data) {
  return createHmac('sha256', key).update(data).digest()
}
function awsAmzDate(now) {
  return now.toISOString().replace(/[:-]/g, '').replace(/\.\d{3}/, '')
}
function awsShortDate(amzDate) {
  return amzDate.slice(0, 8)
}
// SigV4 请求头计算（纯函数；单测用 AWS 官方 IAM ListUsers 固定向量验证）。
// headers: 现成请求头（小写 key）；body: 请求体字符串；service/region: 签名作用域。
// 返回 { 'X-Amz-Date', Authorization[, 'X-Amz-Security-Token'] }。payload hash 始终参与
// canonical request（协议要求），但不额外注入 x-amz-content-sha256 签名头（与官方测试向量一致，
// 且 AWS 服务器按请求体自算校验）。
function awsSigV4Headers(opts) {
  const method = opts.method || 'POST'
  const host = opts.host
  const path = opts.path || '/'
  const query = opts.query || ''
  const service = opts.service
  const region = opts.region || 'us-east-1'
  const body = opts.body || ''
  const now = opts.now || new Date()
  const amzDate = awsAmzDate(now)
  const dateStamp = awsShortDate(amzDate)
  const payloadHash = sha256Hex(body)
  const headers = {}
  for (const key in opts.headers) headers[key.toLowerCase()] = opts.headers[key]
  headers['host'] = host
  headers['x-amz-date'] = amzDate
  if (opts.sessionToken) headers['x-amz-security-token'] = opts.sessionToken
  const keys = Object.keys(headers).sort()
  const signedHeaders = keys.join(';')
  const canonicalHeaders = keys.map(function (key) { return key + ':' + String(headers[key]).trim().replace(/\s+/g, ' ') + '\n'; }).join('')
  const canonicalQuery = query.split('&').filter(Boolean).sort().map(function (pair) {
    const eq = pair.indexOf('=')
    const k = eq >= 0 ? pair.slice(0, eq) : pair
    const v = eq >= 0 ? pair.slice(eq + 1) : ''
    return awsUriEncode(k) + '=' + awsUriEncode(v)
  }).join('&')
  const canonicalRequest = [method, path, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n')
  const credentialScope = dateStamp + '/' + region + '/' + service + '/aws4_request'
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n')
  const kDate = hmacSha256('AWS4' + opts.secretAccessKey, dateStamp)
  const kRegion = hmacSha256(kDate, region)
  const kService = hmacSha256(kRegion, service)
  const kSigning = hmacSha256(kService, 'aws4_request')
  const signature = hmacSha256(kSigning, stringToSign).toString('hex')
  const out = {
    'X-Amz-Date': amzDate,
    Authorization: 'AWS4-HMAC-SHA256 Credential=' + opts.accessKeyId + '/' + credentialScope + ', SignedHeaders=' + signedHeaders + ', Signature=' + signature,
  }
  if (opts.sessionToken) out['X-Amz-Security-Token'] = opts.sessionToken
  return out
}
// AWS 路径/查询双编码：除 RFC3986 unreserved（A-Za-z0-9-_.~）外全部百分号编码（大写）。
// 不用正则实现，避免测试提取器被字符类内的引号干扰。
function awsUriEncode(value) {
  const str = String(value)
  let out = ''
  for (let i = 0; i < str.length; i++) {
    const c = str[i]
    if (c >= 'A' && c <= 'Z') out += c
    else if (c >= 'a' && c <= 'z') out += c
    else if (c >= '0' && c <= '9') out += c
    else if (c === '-' || c === '_' || c === '.' || c === '~') out += c
    else out += '%' + c.charCodeAt(0).toString(16).toUpperCase()
  }
  return out
}

// 解析 Cost Explorer GetCostAndUsage：ResultsByTime[0].Total.UnblendedCost.Amount（金额可为字符串）
function parseBedrockCost(json) {
  if (!json || typeof json !== 'object') return null
  const results = Array.isArray(json.ResultsByTime) ? json.ResultsByTime : []
  if (results.length === 0) return null
  const total = results[0] && results[0].Total
  const amount = total && total.UnblendedCost ? parseFiniteNonNegativeAmount(total.UnblendedCost.Amount) : null
  if (amount != null) return amount
  const alt = total && total.NetUnblendedCost ? parseFiniteNonNegativeAmount(total.NetUnblendedCost.Amount) : null
  return alt
}

// 解析 Budgets GetBudgets：首笔预算 actualSpend / budgetLimit → 预算使用百分比（0-100 整数）
function parseBedrockBudget(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.Budgets) || json.Budgets.length === 0) return null
  const budget = json.Budgets[0]
  if (!budget || typeof budget !== 'object') return null
  const limit = budget.BudgetLimit ? parseFiniteNonNegativeAmount(budget.BudgetLimit.Amount) : null
  const spend = budget.CalculatedSpend && budget.CalculatedSpend.ActualSpend
    ? parseFiniteNonNegativeAmount(budget.CalculatedSpend.ActualSpend.Amount) : null
  if (limit == null || limit <= 0 || spend == null) return null
  return Math.round(Math.min(100, (spend / limit) * 100))
}

// ---------- FR-13 / D12：Cloudflare Billable Usage 解析（Alpha） ----------
// result[] 逐项：cost → 本月真实花费；usage → 用量；
// 免费额度仅当接口显式给出 limit/allowance 类字段时才推导（拿不到就只显示用量，绝不编造）
function parseCloudflareBilling(body) {
  if (!body || typeof body !== 'object' || body.success !== true || !Array.isArray(body.result)) return null
  let spend = null
  let usage = null
  let usageUnit = null
  let freeRemaining = null
  let resetsAt = null
  let sawAny = false
  for (let i = 0; i < body.result.length; i++) {
    const item = body.result[i]
    if (!item || typeof item !== 'object') continue
    const itemCost = parseFiniteNonNegativeAmount(item.cost)
    const itemUsage = parseFiniteNonNegativeAmount(item.usage)
    if (itemCost != null) { spend = (spend || 0) + itemCost; sawAny = true }
    if (itemUsage != null) { usage = (usage || 0) + itemUsage; sawAny = true }
    if (!usageUnit && typeof item.unit === 'string' && item.unit.length > 0) usageUnit = item.unit
    // 免费额度：仅当同一条目显式给出已用 + 上限时推导（零点重置为 UTC 午夜，本地推导并注明）
    const explicitUsed = item.used != null ? parseFiniteNonNegativeAmount(item.used) : null
    const usedVal = explicitUsed != null ? explicitUsed : itemUsage
    const explicitLimit = item.limit != null ? parseFiniteNonNegativeAmount(item.limit) : null
    const limitVal = explicitLimit != null ? explicitLimit : parseFiniteNonNegativeAmount(item.allowance)
    if (usedVal != null && limitVal != null && limitVal > 0) {
      const remain = Math.max(0, limitVal - usedVal)
      if (freeRemaining == null || remain < freeRemaining) {
        freeRemaining = remain
        resetsAt = nextUtcMidnightMs()
      }
    }
  }
  if (!sawAny) return null
  return { spend: spend, usage: usage, usageUnit: usageUnit, freeRemaining: freeRemaining, resetsAt: resetsAt }
}
// Hugging Face 本月 Inference 账单：usage-v2 返回 nano USD 计费（usedNanoUsd/includedNanoUsd）。
// 只认扁平形态；字段缺任一个即解析失败（不拿毛金额当净账单，不臆测 envelope）。
function parseHuggingFaceBilling(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const used = parseFiniteNonNegativeAmount(body.usedNanoUsd)
  const included = parseFiniteNonNegativeAmount(body.includedNanoUsd)
  if (used == null || included == null) return null
  return Math.round(Math.max(0, used - included) / 1e7) / 100
}
// OpenAI Costs API 一页：{ object:'page', data:[{ start_time, end_time, results:[{ amount:{ value, currency } }] }], has_more, next_page }。
// 只认 usd（组织账单币种）；出现别的币种或坏金额整页判失败，不拿混币种数字相加。
// 某天无花费时 results 为空数组，按 0 计。
function parseOpenAICostsPage(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Array.isArray(body.data)) return null
  let spend = 0
  for (const bucket of body.data) {
    if (!bucket || typeof bucket !== 'object' || !Array.isArray(bucket.results)) return null
    for (const result of bucket.results) {
      const amount = result && result.amount
      if (!amount || typeof amount !== 'object') return null
      if (typeof amount.currency !== 'string' || amount.currency.toLowerCase() !== 'usd') return null
      const value = typeof amount.value === 'number' ? amount.value : (typeof amount.value === 'string' && amount.value.trim() !== '' ? Number(amount.value) : NaN)
      if (!isFinite(value)) return null
      spend += value
    }
  }
  const nextPage = body.has_more === true && typeof body.next_page === 'string' && body.next_page.length > 0 ? body.next_page : null
  return { spend: spend, nextPage: nextPage }
}
// 本月第一天 00:00 UTC（Unix 秒）：OpenAI 账单按 UTC 自然月结算
function utcMonthStartSeconds(nowMs) {
  const d = new Date(typeof nowMs === 'number' ? nowMs : Date.now())
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 0, 0, 0, 0) / 1000)
}
// 每日免费额度零点重置时刻（UTC 午夜；Cloudflare 免费额度按 UTC 日重置）
function nextUtcMidnightMs(nowMs) {
  const d = new Date(typeof nowMs === 'number' ? nowMs : Date.now())
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0)
}

// ---------- FR-14 / D13：统一账户状态收敛 ----------
// 新适配器（账单型）raw 输出 → 客户端统一契约（ProviderAccountStatus 子集）：
// { currency, currentPeriodSpend?, budgetPercent?, usage?, usageUnit?, freeRemaining?, resetsAt?, note }
function normalizeAccountStatus(kind, raw, fallbackCurrency) {
  const rawCurrency = raw && (raw.currency === 'CNY' || raw.currency === 'USD') ? raw.currency : null
  const safeFallback = fallbackCurrency === 'CNY' || fallbackCurrency === 'USD' ? fallbackCurrency : 'USD'
  const base = { currency: rawCurrency || safeFallback }
  if (kind === 'billing') {
    const spend = raw ? parseFiniteNonNegativeAmount(raw.spend) : null
    const budgetPercent = raw ? parsePercent(raw.budgetPercent) : null
    const usage = raw ? parseFiniteNonNegativeAmount(raw.usage) : null
    const freeRemaining = raw ? parseFiniteNonNegativeAmount(raw.freeRemaining) : null
    const resetsAt = raw ? normalizeResetAt(raw.resetsAt) : null
    if (spend != null) base.currentPeriodSpend = spend
    if (budgetPercent != null) base.budgetPercent = budgetPercent
    if (usage != null) base.usage = usage
    if (raw && typeof raw.usageUnit === 'string' && raw.usageUnit.length > 0) base.usageUnit = raw.usageUnit
    if (freeRemaining != null) base.freeRemaining = freeRemaining
    if (resetsAt != null) base.resetsAt = resetsAt
    if (raw && typeof raw.note === 'string' && raw.note.length > 0) base.note = raw.note
    // xAI 预付余额（可为负，负数表示欠费）：只透传有限数，客户端在悬停里显示
    if (raw && typeof raw.prepaidBalance === 'number' && Number.isFinite(raw.prepaidBalance)) base.prepaidBalance = raw.prepaidBalance
    return base
  }
  return null
}

// =====================================================================================// v1.22.0：阿里 Token Plan（百炼 Credits 订阅）与 Kimi For Coding 的额度解析
// =====================================================================================// 阿里 Token Plan 没有 API Key 数据面额度端点：套餐 Key（sk-sp-…）只授权推理，额度只能用
// 「阿里云 AccessKey（RAM 只读）」查。两条链路都只读、都不读网页 Cookie：
//   ① 官方 OpenAPI GetSubscriptionStats（官方文档化，AliyunTokenPlanReadOnlyAccess 即可）
//      返回订阅周期与每类席位的总/剩余 Credits（绝对额度；团队版语义完整，个人版是否返回
//      Items 尚未实测，因此只当首选，拿不到就继续走 ②）。
//   ② 官方 CLI 同款链路（个人版真实口径）：AK/SK 换控制台临时令牌，再调控制台网关取
//      per1MonthPercentage（0–1 的已用比例）与 per1MonthResetTime（重置时刻）。
// 任一成功即显示；都失败时保留上一份快照并给出可操作错误文案，绝不显示伪造的 0%。
// 契约来源（2026-11 核对）：官方文档 get-subscription-stats 与 ACS3 签名文档、官方 CLI
// 仓库 modelstudioai/cli 的 usage/token-plan.ts、社区实现 cc-switch PR #8524 与 CodexBar。
const ALIBABA_TOKEN_PLAN_REGIONS = {
  cn: {
    apiHost: 'modelstudio.cn-beijing.aliyuncs.com',
    consoleHost: 'bailian-cs.console.aliyun.com',
    consoleRegion: 'cn-beijing',
    gatewayAction: 'BroadScopeAspnGateway',
    consoleSite: 'BAILIAN_ALIYUN',
  },
  intl: {
    apiHost: 'modelstudio.ap-southeast-1.aliyuncs.com',
    consoleHost: 'bailian-singapore-cs.alibabacloud.com',
    consoleRegion: 'ap-southeast-1',
    gatewayAction: 'IntlBroadScopeAspnGateway',
    // 阿里云控制台契约里的历史拼写（少一个 i），照抄，不要「修正」
    consoleSite: 'MODELSTUDIO_ALBABACLOUD',
  },
}
const ALIBABA_ACS3_VERSION = '2026-02-10'
const ALIBABA_ACS3_ALGORITHM = 'ACS3-HMAC-SHA256'
const ALIBABA_TOKEN_PLAN_USAGE_API = 'zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage'
// 控制台网关会把业务数据套几层信封；真实响应偶有少一层，按常见顺序依次探测。
const ALIBABA_TOKEN_PLAN_USAGE_PATHS = [
  ['data', 'DataV2', 'data', 'data'],
  ['data', 'DataV2', 'data'],
  ['data', 'DataV2'],
  ['data', 'data'],
  ['data'],
]
// 官方 CLI 用同一正则动态发现窗口字段：per5HourPercentage / per1WeekResetTime / per1MonthPercentage…
// 写成字符串拼接而不是正则字面量：源码静态审计会把字面量里的 "per(" 误当成函数调用（check-host）。
const ALIBABA_PER_WINDOW_PATTERN = new RegExp('^per' + '([0-9]+)(Hour|Day|Week|Month)(Percentage|ResetTime)$')
// Kimi For Coding：官方无文档，但三份独立实现（cc-switch / hermes / quota-bar）都用同一数据面端点。
// CN 站 api.kimi.com，国际站 api.kimi.ai；Bearer API Key。
const KIMI_CODING_BASE_URLS = ['https://api.kimi.com/coding/v1', 'https://api.kimi.ai/coding/v1']
// KIMI_API_KEY 是 DSH 自己 kimi-coding provider 的 API Key 环境变量名；其余按社区/别名兜底。
// 末尾两个名字用于 DSH 把订阅 OAuth 登录态存进凭据服务时按 provider id/别名取 access_token（未验证）。
const KIMI_CODING_CREDENTIAL_NAMES = ['KIMI_API_KEY', 'KIMI_CODING_API_KEY', 'MOONSHOT_API_KEY', 'KIMI_CODE_API_KEY', 'kimi-coding']

// v1.24.0：设置页可写入的额度凭据白名单 —— 由 constants.js 的 CREDENTIAL_CATALOG 派生（单一生源），
// 只认同表里登记过的环境变量名，只写 DSH 凭据存储。新增额度来源时改目录表，不在这里加 if。
// 2026-11-12 收紧：只收 inline:true 的 ref —— 推理 Key 一律由 DSH 设置 → 模型 配置，
// 插件设置页不显示输入框也就不开放写入，杜绝同一凭据的第二个入口。
const CREDENTIAL_CONFIG_REFS = CREDENTIAL_CATALOG.reduce(function (refs, entry) {
  const list = entry && Array.isArray(entry.credentials) ? entry.credentials : []
  for (let i = 0; i < list.length; i++) {
    const item = list[i]
    const ref = item && typeof item.ref === 'string' ? item.ref : ''
    if (ref.length > 0 && item.inline === true && refs.indexOf(ref) < 0) refs.push(ref)
  }
  return refs
}, [])
const CREDENTIAL_VALUE_MAX_LEN = 512
const CREDENTIAL_SESSION_MAX_LEN = 8192
function credentialRefIsSession(ref) {
  for (let i = 0; i < CREDENTIAL_CATALOG.length; i++) {
    const list = CREDENTIAL_CATALOG[i] && Array.isArray(CREDENTIAL_CATALOG[i].credentials) ? CREDENTIAL_CATALOG[i].credentials : []
    for (let j = 0; j < list.length; j++) {
      if (list[j] && list[j].ref === ref && list[j].session === true) return true
    }
  }
  return false
}
// DSH 里 Kimi Code 订阅登录态存在该凭据记录（scope='llm-pi-ai'，id='kimi-coding'；pi-ai 的 grant 形态）
const KIMI_CODING_RECORD_KEY = 'llm-pi-ai/kimi-coding'


function alibabaSha256Hex(value) {
  return createHash('sha256').update(value).digest('hex')
}

// ACS3-HMAC-SHA256 的 CanonicalRequest（阿里云 OpenAPI 第三代签名）：
// METHOD + path + query + CanonicalHeaders + 空行 + SignedHeaders + body 哈希。
// 入参 headers 的键一律小写；排序后逐行 name:value\n 拼接。
function alibabaAcs3CanonicalRequest(request) {
  const headers = request.headers && typeof request.headers === 'object' ? request.headers : {}
  const names = Object.keys(headers).map(function (name) { return name.toLowerCase() }).sort()
  let canonicalHeaders = ''
  for (let i = 0; i < names.length; i++) canonicalHeaders += names[i] + ':' + String(headers[names[i]]).trim() + '\n'
  // 注意 CanonicalHeaders 末尾自带 \n，这里再补一个 \n —— 官方测试向量要求两者之间恰好一个空行。
  return request.method + '\n'
    + (request.path || '/') + '\n'
    + (request.query || '') + '\n'
    + canonicalHeaders + '\n'
    + names.join(';') + '\n'
    + request.bodyHash
}

// 计算签名并返回可直接交给 fetch 的请求头（host 只参与签名，不显式发送）。
// 密钥用法：直接用 AccessKeySecret 作 HMAC key，不做 AWS SigV4 那套派生。
function alibabaAcs3SignedRequest(request) {
  const body = request.body == null ? '' : String(request.body)
  const bodyHash = alibabaSha256Hex(body)
  const signingHeaders = Object.assign({}, request.headers, { 'x-acs-content-sha256': bodyHash })
  const canonicalRequest = alibabaAcs3CanonicalRequest({
    method: request.method,
    path: request.path,
    query: request.query || '',
    headers: signingHeaders,
    bodyHash: bodyHash,
  })
  const stringToSign = ALIBABA_ACS3_ALGORITHM + '\n' + alibabaSha256Hex(canonicalRequest)
  const signature = createHmac('sha256', request.accessKeySecret).update(stringToSign).digest('hex')
  const names = Object.keys(signingHeaders).map(function (name) { return name.toLowerCase() }).sort()
  const sendHeaders = {}
  for (let i = 0; i < names.length; i++) {
    const name = names[i]
    if (name === 'host') continue
    sendHeaders[name] = signingHeaders[name]
  }
  sendHeaders.authorization = ALIBABA_ACS3_ALGORITHM + ' Credential=' + request.accessKeyId
    + ',SignedHeaders=' + names.join(';')
    + ',Signature=' + signature
  return { headers: sendHeaders, signature: signature, canonicalRequest: canonicalRequest, bodyHash: bodyHash }
}

// RFC3986 编码（表单）：encodeURIComponent 留下 !'()*，这里按规范补编码，空格用 %20 不用 +。
// 特判字符用 indexOf 白名单而不是正则字符类：字符类里出现引号会破坏测试的源码静态抽取。
function alibabaFormEncode(value) {
  const special = "!'()*"
  const encoded = encodeURIComponent(String(value))
  let out = ''
  for (let i = 0; i < encoded.length; i++) {
    const ch = encoded.charAt(i)
    if (special.indexOf(ch) >= 0) out += '%' + ch.charCodeAt(0).toString(16).toUpperCase()
    else out += ch
  }
  return out
}

// 控制台网关有时把某一层当字符串返回，需要二次 JSON.parse（CodexBar 的 expandEmbeddedJSON 同款）。
function alibabaExpandEmbeddedJson(value, depth) {
  const level = typeof depth === 'number' ? depth : 0
  if (level > 4) return value
  if (typeof value === 'string') {
    const trimmed = value.trim()
    const first = trimmed.charAt(0)
    if (trimmed.length < 2 || (first !== '{' && first !== '[')) return value
    try { return alibabaExpandEmbeddedJson(JSON.parse(trimmed), level + 1) } catch (err) { return value }
  }
  if (Array.isArray(value)) {
    const list = []
    for (let i = 0; i < value.length; i++) list.push(alibabaExpandEmbeddedJson(value[i], level + 1))
    return list
  }
  if (value && typeof value === 'object') {
    const out = {}
    const keys = Object.keys(value)
    for (let i = 0; i < keys.length; i++) out[keys[i]] = alibabaExpandEmbeddedJson(value[keys[i]], level + 1)
    return out
  }
  return value
}

// 在控制台网关响应里找 usage 业务数据：多层信封 + 可能的二次编码，找到含 per* 字段的那层为止。
function alibabaTokenPlanUsagePayload(body) {
  if (!body || typeof body !== 'object') return null
  for (let p = 0; p < ALIBABA_TOKEN_PLAN_USAGE_PATHS.length; p++) {
    const path = ALIBABA_TOKEN_PLAN_USAGE_PATHS[p]
    let node = body
    let found = true
    for (let i = 0; i < path.length; i++) {
      const next = node && typeof node === 'object' ? node[path[i]] : null
      if (!next || typeof next !== 'object') { found = false; break }
      node = next
    }
    if (!found || !node || typeof node !== 'object') continue
    const keys = Object.keys(node)
    for (let i = 0; i < keys.length; i++) {
      // 用 String#match 而不是 RegExp 的 exec 方法：host 静态守卫按字面子串拦子进程调用，
      // 正则 exec 会误伤它；这里语义完全相同（非全局正则）。
      const match = keys[i].match(ALIBABA_PER_WINDOW_PATTERN)
      if (match && match[3] === 'Percentage') return node
    }
  }
  return null
}

// 网关业务错误：失败标记可能落在 data / data.DataV2 / data.data 任一层（真实响应的信封层数不固定），
// 逐层找 success=false 并取 errorCode / errorMessage（字段名各 API 略有差异）。
// 信封路径写在函数体内：测试按字面抽取函数体，拆成模块常量会变成未定义引用。
function alibabaGatewayError(body) {
  if (!body || typeof body !== 'object') return null
  const paths = [['data'], ['data', 'DataV2'], ['data', 'data'], ['data', 'DataV2', 'data'], ['data', 'DataV2', 'data', 'data']]
  for (let p = 0; p < paths.length; p++) {
    const path = paths[p]
    let node = body
    let found = true
    for (let i = 0; i < path.length; i++) {
      const next = node && typeof node === 'object' ? node[path[i]] : null
      if (!next || typeof next !== 'object') { found = false; break }
      node = next
    }
    if (!found || !node || (node.success !== false && node.Success !== false)) continue
    const source = node.data && typeof node.data === 'object' && (node.data.success === false || node.data.Success === false)
      ? node.data : node
    const code = typeof source.errorCode === 'string' ? source.errorCode
      : (typeof source.code === 'string' ? source.code : (typeof source.errorCode === 'number' ? String(source.errorCode) : ''))
    const message = typeof source.errorMessage === 'string' ? source.errorMessage
      : (typeof source.message === 'string' ? source.message : (typeof source.errorMsg === 'string' ? source.errorMsg : ''))
    return { code: code, message: message }
  }
  return null
}

// per<count><unit> 换算成小时，用于识别三个已知窗口；未知时长不猜（返回 null → 整条跳过）。
function alibabaWindowKeyFromDuration(count, unit) {
  const hours = unit === 'Hour' ? count : (unit === 'Day' ? count * 24 : (unit === 'Week' ? count * 168 : count * 720))
  if (hours === 5) return 'five_hour'
  if (hours === 168) return 'seven_day'
  if (hours === 720) return 'monthly'
  return null
}

// 解析控制台网关 usage：动态发现 per* 窗口字段，Percentage 是 0–1 的已用比例（容错 0–100 形态）。
// 至少一个已知窗口才算成功；字段集变化（官方 CLI 说会变）不崩，只掉未知窗口。
function parseAlibabaTokenPlanUsage(body, windowLabels) {
  // 网关有时把某层当字符串返回（CodexBar 的 expandEmbeddedJSON 同款问题），解析前先展开。
  const payload = alibabaTokenPlanUsagePayload(alibabaExpandEmbeddedJson(body, 0))
  if (!payload) return null
  const wl = windowLabels || WINDOW_LABELS
  const buckets = Object.create(null)
  const fields = Object.keys(payload)
  for (let i = 0; i < fields.length; i++) {
    const match = fields[i].match(ALIBABA_PER_WINDOW_PATTERN)
    if (!match) continue
    const count = Number(match[1])
    if (!isFinite(count) || count <= 0) continue
    const key = alibabaWindowKeyFromDuration(count, match[2])
    if (!key) continue
    const bucket = buckets[key] || (buckets[key] = { key: key })
    if (match[3] === 'Percentage') {
      const percent = parseFiniteNonNegativeAmount(payload[fields[i]])
      if (percent == null) continue
      const scaled = percent <= 1 ? percent * 100 : percent
      bucket.usedPercent = Math.round(Math.max(0, Math.min(100, scaled)))
    } else {
      bucket.resetsAt = normalizeResetAt(payload[fields[i]])
    }
  }
  const order = ['five_hour', 'seven_day', 'monthly']
  const windows = []
  for (let i = 0; i < order.length; i++) {
    const bucket = buckets[order[i]]
    if (!bucket || typeof bucket.usedPercent !== 'number') continue
    windows.push({ key: bucket.key, label: wl[bucket.key], usedPercent: bucket.usedPercent, resetsAt: bucket.resetsAt == null ? null : bucket.resetsAt })
  }
  if (windows.length === 0) return null
  return { plan: null, windows: windows }
}

// 解析官方 OpenAPI GetSubscriptionStats：按席位类型的总/剩余 Credits 求和，换算成月度已用比例。
// Items 缺失/为空（个人版可能就是这种形态）返回 null，交给控制台网关链路兜底。
function parseAlibabaSubscriptionStats(body, windowLabels) {
  if (!body || typeof body !== 'object') return null
  if (body.Success === false) return null
  const data = body.Data && typeof body.Data === 'object' ? body.Data : null
  if (!data) return null
  const items = Array.isArray(data.Items) ? data.Items : []
  let credits = 0
  let remaining = 0
  let seen = false
  let resetsAt = null
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (!item || typeof item !== 'object') continue
    const total = parseFiniteNonNegativeAmount(item.SeatCredits)
    const left = parseFiniteNonNegativeAmount(item.SeatRemainingCredits)
    if (total == null || left == null) continue
    credits += total
    remaining += Math.min(left, total)
    seen = true
    const refresh = normalizeResetAt(item.SeatRefreshTime)
    if (refresh != null && (resetsAt == null || refresh < resetsAt)) resetsAt = refresh
  }
  if (!seen || credits <= 0) return null
  const wl = windowLabels || WINDOW_LABELS
  const window = {
    key: 'monthly',
    label: wl.monthly,
    usedPercent: Math.round(Math.max(0, Math.min(100, ((credits - remaining) / credits) * 100))),
    resetsAt: resetsAt,
  }
  const expiryAt = normalizeResetAt(data.SubscriptionEndTime)
  return { plan: null, windows: [window], expiryAt: expiryAt }
}

// Kimi For Coding 的窗口时长是分钟（300 = 5 小时，10080 = 周）；缺时长的单条 limits 按 5 小时兜底。
// 2026-12 新会员取消周窗口、改月总额度：28 天以上的时长归月窗口。
function kimiWindowKeyFromMinutes(minutes) {
  if (minutes == null) return null
  if (minutes === 300) return 'five_hour'
  if (minutes === 10080) return 'seven_day'
  if (minutes >= 28 * 24 * 60) return 'monthly'
  return null
}

function kimiWindowFromDetail(detail, key, label) {
  if (!detail || typeof detail !== 'object') return null
  const limit = zaiLimitNumber(detail.limit)
  const remaining = zaiLimitNumber(detail.remaining)
  if (limit == null || limit <= 0 || remaining == null) return null
  const used = Math.max(0, limit - Math.min(remaining, limit))
  return {
    key: key,
    label: label,
    usedPercent: Math.round(Math.max(0, Math.min(100, (used / limit) * 100))),
    resetsAt: normalizeResetAt(detail.resetTime),
  }
}

function kimiUsageWindowKey(name) {
  const normalized = String(name).toLowerCase().replace(/[-_]/g, '')
  if (normalized === 'fivehour' || normalized === 'rolling' || normalized === 'hourly') return 'five_hour'
  if (normalized === 'sevenday' || normalized === 'weekly' || normalized === 'week') return 'seven_day'
  if (normalized === 'monthly' || normalized === 'month') return 'monthly'
  return null
}

// 解析 Kimi For Coding 的 /coding/v1/usages：官方无文档，字段形态按社区实现交集兼容：
//   2026-12-23 官方取消老套餐周额度限制，服务端切新结构 usages 对象：
//   limit_5h / limit_month_total（月度共享总额）/ limit_month_code（月编码子池），
//   每条 {used_ratio(0–1), reset_time}。顶层 usage 与 limits[] 退化为兼容残留
//   （固定 limit/remaining=100/100，不再更新），新结构可读时只用新结构，
//   绝不把残留渲染成假周窗口/假 0%。
//   无新结构（国际站未切换等旧形态）：limits[]（{window:{duration(分钟)},
//   detail:{limit,remaining,resetTime}}）→ 5 小时/周；顶层 usage 按重置距今
//   >8 天归月、否则归周；usages 按名字/时长归类。
// 数值多为字符串，统一走 zaiLimitNumber；没有可信窗口时返回 null（保留上一份快照）。
function parseKimiCodingUsages(body, windowLabels) {
  if (!body || typeof body !== 'object') return null
  const wl = windowLabels || WINDOW_LABELS
  const usagesObj = body.usages && typeof body.usages === 'object' && !Array.isArray(body.usages) ? body.usages : null
  if (usagesObj) {
    const ratioWindow = function (entry, key, label) {
      if (!entry || typeof entry !== 'object') return null
      const pct = fractionToUsedPercent(entry.used_ratio)
      if (pct == null) return null
      return { key: key, label: label, usedPercent: pct, resetsAt: normalizeResetAt(entry.reset_time) }
    }
    const fresh = [
      ratioWindow(usagesObj.limit_5h, 'five_hour', wl.five_hour),
      ratioWindow(usagesObj.limit_month_total, 'monthly', wl.monthly),
      ratioWindow(usagesObj.limit_month_code, 'monthly', wl.monthly + ' Code'),
    ].filter(function (w) { return w != null })
    if (fresh.length > 0) return { plan: null, windows: fresh }
  }
  const seen = Object.create(null)
  const windows = []
  function push(window) {
    if (!window || seen[window.key]) return
    seen[window.key] = true
    windows.push(window)
  }
  function pushEntry(item, fallbackKey) {
    if (!item || typeof item !== 'object') return
    const detail = item.detail && typeof item.detail === 'object' ? item.detail : item
    const windowMeta = item.window && typeof item.window === 'object' ? item.window : null
    const minutes = windowMeta ? zaiLimitNumber(windowMeta.duration) : null
    const key = kimiWindowKeyFromMinutes(minutes) || fallbackKey
    if (!key) return
    push(kimiWindowFromDetail(detail, key, wl[key]))
  }
  const limits = Array.isArray(body.limits) ? body.limits : []
  const singleLimit = limits.length === 1
  for (let i = 0; i < limits.length; i++) pushEntry(limits[i], singleLimit ? 'five_hour' : null)
  if (body.usage && typeof body.usage === 'object') {
    // 顶层 usage 老会员是周窗口；新会员改月总额后重置时刻在 8 天开外，按月归类，
    // 避免把月额度标成「周」误导倒计时。
    const usageReset = normalizeResetAt(body.usage.resetTime)
    const usageKey = usageReset != null && usageReset - Date.now() > 8 * 24 * 3600 * 1000 ? 'monthly' : 'seven_day'
    push(kimiWindowFromDetail(body.usage, usageKey, wl[usageKey]))
  }
  if (Array.isArray(body.usages)) {
    for (let i = 0; i < body.usages.length; i++) pushEntry(body.usages[i], null)
  } else if (body.usages && typeof body.usages === 'object') {
    const keys = Object.keys(body.usages)
    for (let i = 0; i < keys.length; i++) {
      const entry = body.usages[keys[i]]
      const key = kimiUsageWindowKey(keys[i])
      if (key) push(kimiWindowFromDetail(entry, key, wl[key]))
      else pushEntry(entry, null)
    }
  }
  if (windows.length === 0) return null
  const order = { five_hour: 0, seven_day: 1, monthly: 2 }
  windows.sort(function (left, right) { return order[left.key] - order[right.key] })
  return { plan: null, windows: windows }
}
// ---------- 订阅令牌与绑定（v1.2.0 起剥离）：绑定/OAuth/续期/写回/凭据注入由独立插件
// dsh-chatgpt-sub 负责；本插件只保留 readCodexAuthFile（只读令牌用于额度请求） ----------

// 记账数值清洗：写入前的最后一道闸——NaN/Infinity/负数/非数字一律归 0（不让坏数值落盘、不污染汇总）
function sanitizeTokens(value) {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

// 单条记账记录有效性（加载过滤）：ts/input/cacheRead/cacheWrite/output 均须为有限非负数；
// 手改/损坏文件里的 Infinity（如 JSON 字面量 1e999）与负值记录直接丢弃，绝不进入内存汇总
function isValidUsageRecord(r) {
  return !!r && typeof r === 'object' && typeof r.model === 'string' && typeof r.provider === 'string'
    && Number.isFinite(r.ts) && r.ts >= 0
    && Number.isFinite(r.input) && r.input >= 0
    && Number.isFinite(r.cacheRead) && r.cacheRead >= 0
    && Number.isFinite(r.cacheWrite) && r.cacheWrite >= 0
    && Number.isFinite(r.output) && r.output >= 0;
}

// 账单数据清理只允许触达插件自己创建的精确文件/目录。临时文件也按固定前缀
// 收集，避免留下半次原子写；settings.json、pricing-cache.json 等非账单数据永不触达。
function ledgerArtifactPaths(includeClearMarker) {
  const paths = [
    DATA_FILE,
    DATA_BACKUP_FILE,
    DATA_TEMP_FILE,
    USAGE_JOURNAL_FILE,
    USAGE_SUMMARIES_FILE,
    USAGE_SUMMARIES_BACKUP_FILE,
    USAGE_ARCHIVE_DIR,
  ]
  try {
    if (existsSync(DATA_DIR)) {
      const dataTempPrefix = basename(DATA_TEMP_PREFIX)
      const summariesTempPrefix = basename(USAGE_SUMMARIES_TEMP_PREFIX)
      const journalCompactPrefix = basename(USAGE_JOURNAL_FILE) + '.compact.'
      const markerTempPrefix = basename(LEDGER_CLEAR_MARKER_FILE) + '.tmp.'
      for (const name of readdirSync(DATA_DIR)) {
        if (name.indexOf(dataTempPrefix) === 0
            || name.indexOf(summariesTempPrefix) === 0
            || name.indexOf(journalCompactPrefix) === 0
            || name.indexOf(markerTempPrefix) === 0) {
          paths.push(join(DATA_DIR, name))
        }
      }
    }
  } catch (err) { /* exact known paths remain clearable */ }
  if (includeClearMarker) paths.push(LEDGER_CLEAR_MARKER_FILE)
  return Array.from(new Set(paths))
}

function clearLedgerArtifacts() {
  const paths = ledgerArtifactPaths(false)
  for (const filePath of paths) {
    rmSync(filePath, { recursive: filePath === USAGE_ARCHIVE_DIR, force: true })
  }
  rmSync(LEDGER_CLEAR_MARKER_FILE, { force: true })
}

// 桶/索引键的原型污染护栏（safeMapKey）已随记账引擎下沉到 src/accounting.js，
// 主线程与账本 worker 共用同一实现。

// 北京日键（YYYY-MM-DD）→ 该日 0 点的毫秒时刻（桶的折叠边界按北京整天对齐）
function beijingDayStartMs(dayKey) {
  return Date.parse(dayKey + 'T00:00:00Z') - BEIJING_OFFSET_MS
}

// 测试/诊断专用遍历计数（不参与任何业务判定）：证明聚合不再随总记录数全量扫明细
function resetUsageInternals() {
  for (const key of Object.keys(__usageInternals.counters)) __usageInternals.counters[key] = 0;
}

export const __usageInternals = {
  counters: {
    detailScanCalls: 0,
    detailRecordsScanned: 0,
    recordUsageCount: 0,
    foldedRecords: 0,
    journalCompactions: 0,
    aggregatesVersion: 0,
  },
  reset: resetUsageInternals,
  normalizeSessionId: normalizeSessionIdValue,
  sessionLineageIds: sessionLineageIds,
  // v1.22.0：阿里 Token Plan / Kimi For Coding 的签名与解析（单测直接 import 真身，不再复制源码）
  alibabaAcs3CanonicalRequest: alibabaAcs3CanonicalRequest,
  alibabaAcs3SignedRequest: alibabaAcs3SignedRequest,
  alibabaFormEncode: alibabaFormEncode,
  alibabaExpandEmbeddedJson: alibabaExpandEmbeddedJson,
  alibabaTokenPlanUsagePayload: alibabaTokenPlanUsagePayload,
  parseAlibabaTokenPlanUsage: parseAlibabaTokenPlanUsage,
  parseAlibabaSubscriptionStats: parseAlibabaSubscriptionStats,
  parseKimiCodingUsages: parseKimiCodingUsages,
}

// ---------- v1.9.0 PR2：settings.json（字段显隐/颜色/信息密度）读写 ----------
// 数据流：启动加载 → 内存缓存 → RPC 变更 → 原子落盘（tmp + fsync + rename，与账本快照同型）。
// 损坏/非法条目绝不拖垮信息栏：整体损坏回退默认并显式 warn；单条非法仅丢弃该条并聚合 warn。
// 字段 id 白名单 = FIELD_REGISTRY；颜色只接受预设色名或严格 #RRGGBB（存为大写）。
const FIELD_ID_SET = new Set(FIELD_REGISTRY.map(function (f) { return f.id }))
const PRESET_COLOR_SET = new Set(PRESET_COLOR_NAMES)

function isPlainSettingsObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// 保留键的纯对象浅拷贝，避免把宿主内部对象直接交给 JSON 序列化之外的路径
function shallowSettingsCopy(map) {
  const out = {}
  for (const key of Object.keys(map)) out[key] = map[key]
  return out
}

function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || tz.length === 0 || tz.length > 64) return false
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true } catch { return false }
}
function normalizeTimeZonesValue(raw) {
  if (!isPlainSettingsObject(raw)) return undefined
  const out = {}
  if ('main' in raw) {
    if (!isValidTimeZone(raw.main)) return undefined
    out.main = raw.main
  }
  if ('world' in raw) {
    if (!isValidTimeZone(raw.world)) return undefined
    out.world = raw.world
  }
  if (Object.keys(out).length === 0) return undefined
  return out
}
function normalizeCustomTextValue(value) {
  if (typeof value !== 'string') return undefined
  if (value.length > CUSTOM_TEXT_MAX_LEN) return undefined
  return value
}
// v1.16.0：订阅窗口百分比方向（'used' 已用 / 'remaining' 剩余）。
// 默认 'remaining' = 历史行为，绝不改变老用户显示语义；'used' 是新增的可选方向。
const QUOTA_DISPLAY_MODES = ['used', 'remaining']
function normalizeQuotaDisplayMode(value) {
  return value === 'used' || value === 'remaining' ? value : null
}
// v1.28.0：显示货币（issue #317）。严格版：合法值原样返回，非法返回 null（调用方决定
// 拒绝还是丢弃），与 normalizeQuotaDisplayMode 同规；客户端的宽松版在 accounting.js。
function normalizeDisplayCurrencyStrict(value) {
  return DISPLAY_CURRENCIES.indexOf(value) !== -1 ? value : null
}
// 默认开关取自注册表的 defaultOff（单一真相源：新增字段只改 constants.js，不必在这里再抄一份名单 ——
// 抄一份名单就意味着一处漏改会让新字段静默变成"默认打开"，谁也发现不了）。
function defaultFieldSettings() {
  const settings = { version: SETTINGS_FORMAT_VERSION, infoDensity: 'full', fields: {}, colors: {}, timeZones: { ...DEFAULT_TIME_ZONES }, customText: '', quotaDisplayMode: 'remaining', displayCurrency: 'auto' }
  for (const field of FIELD_REGISTRY) {
    settings.fields[field.id] = field.defaultOff !== true
    settings.colors[field.id] = null // null=未自定义 → 客户端沿用原语义色（零回归）
  }
  return settings
}

// 非法颜色返回 undefined（调用方决定拒绝还是丢弃）；null=恢复默认；预设名原样；hex 归一化为 #RRGGBB 大写
function normalizeColorValue(value) {
  if (value === null) return null
  if (typeof value === 'string' && value.length > 0) {
    if (PRESET_COLOR_SET.has(value)) return value
    const lower = value.toLowerCase()
    if (HEX_COLOR_PATTERN.test(lower)) return lower.toUpperCase()
  }
  return undefined
}

// 逐条校验并归一化：返回 { settings, dropped }。dropped 非空时由调用方聚合 warn。
function sanitizeSettings(raw) {
  const settings = defaultFieldSettings()
  const dropped = []
  if (!isPlainSettingsObject(raw)) return { settings: settings, dropped: ['整个文件'] }
  if (raw.version !== SETTINGS_FORMAT_VERSION) dropped.push('version')
  // 旧设置没有 infoDensity 时沿用旧版完整模式，避免一次升级突然收起用户正在看的内容。
  if (raw.infoDensity === 'full' || raw.infoDensity === 'compact') settings.infoDensity = raw.infoDensity
  else if (Object.hasOwn(raw, 'infoDensity')) dropped.push('infoDensity')
  else settings.infoDensity = 'full'
  if (isPlainSettingsObject(raw.fields)) {
    for (const key of Object.keys(raw.fields)) {
      const value = raw.fields[key]
      if (!FIELD_ID_SET.has(key) || typeof value !== 'boolean') { dropped.push('fields.' + key); continue }
      settings.fields[key] = value
    }
  } else dropped.push('fields')
  if (isPlainSettingsObject(raw.colors)) {
    for (const key of Object.keys(raw.colors)) {
      const normalized = normalizeColorValue(raw.colors[key])
      if (!FIELD_ID_SET.has(key) || normalized === undefined) { dropped.push('colors.' + key); continue }
      settings.colors[key] = normalized
    }
  } else dropped.push('colors')
  // 旧版本 settings.json 里可能残留日期格式自定义键：直接忽略，
  // 时间显示统一用固定的通用格式 YYYY-MM-DD HH:mm，不再读用户定制。
  if (isPlainSettingsObject(raw.timeZones)) {
    const out = { ...settings.timeZones }
    let ok = true
    if ('main' in raw.timeZones) {
      if (!isValidTimeZone(raw.timeZones.main)) { dropped.push('timeZones.main'); ok = false }
      else out.main = raw.timeZones.main
    }
    if ('world' in raw.timeZones) {
      if (!isValidTimeZone(raw.timeZones.world)) { dropped.push('timeZones.world'); ok = false }
      else out.world = raw.timeZones.world
    }
    if (ok) settings.timeZones = out
    if (!('main' in raw.timeZones) && !('world' in raw.timeZones) && Object.keys(raw.timeZones).length > 0) dropped.push('timeZones')
  } else if ('timeZones' in raw) dropped.push('timeZones')
  if ('customText' in raw) {
    const normalized = normalizeCustomTextValue(raw.customText)
    if (normalized === undefined) dropped.push('customText')
    else settings.customText = normalized
  }
  if ('quotaDisplayMode' in raw) {
    const normalized = normalizeQuotaDisplayMode(raw.quotaDisplayMode)
    if (normalized === null) dropped.push('quotaDisplayMode')
    else settings.quotaDisplayMode = normalized
  }
  if ('displayCurrency' in raw) {
    const normalized = normalizeDisplayCurrencyStrict(raw.displayCurrency)
    if (normalized === null) dropped.push('displayCurrency')
    else settings.displayCurrency = normalized
  }
  return { settings: settings, dropped: dropped }
}

function loadSettingsFromDisk() {
  try {
    if (!existsSync(SETTINGS_FILE)) return defaultFieldSettings()
    const parsed = JSON.parse(readFileSync(SETTINGS_FILE, 'utf8'))
    const result = sanitizeSettings(parsed)
    if (result.dropped.length > 0) {
      console.warn('[dsh-bottom-info-bar] settings.json 含无法识别的条目，已忽略：' + result.dropped.join(', '))
    }
    return result.settings
  } catch (err) {
    console.warn('[dsh-bottom-info-bar] settings.json 读取失败，已重置为默认设置：' + String((err && err.message) || err))
    return defaultFieldSettings()
  }
}

// 写满 + fsync 的底层原语（短写抛调用方给定的消息，其余错误原样抛）。
// 上层分两个耐久档：atomicReplaceFile（tmp + rename，必须不能丢）与直接调用（journal 追加的
// O_APPEND 语义不能经 tmp；自更新状态/日志是 best-effort，走自己的 try/catch，不合进来）。
// 写满一个 fd：短写翻译成 BIB_SHORT_WRITE（其余错误原样抛）。
function writeContentToFd(fd, content, filePath) {
  const bytes = Buffer.from(content)
  let offset = 0
  while (offset < bytes.length) {
    const written = writeSync(fd, bytes, offset, bytes.length - offset)
    if (!written) {
      const err = new Error('short write to ' + filePath)
      err.code = 'BIB_SHORT_WRITE'
      throw err
    }
    offset += written
  }
}
function writeFullySync(filePath, content, flags) {
  let fd = null
  try {
    fd = openSync(filePath, flags, 0o600)
    writeContentToFd(fd, content, filePath)
    fsyncSync(fd)
  } finally {
    if (fd !== null) closeSync(fd)
  }
}
// 原子替换写：tmp 写满 + fsync 后 rename 覆盖（避免半截文件），可选先把旧文件转成备份。
// 内容既可以直接给字符串，也可以给「往 fd 里流式写」的回调（大账本快照用后者，避免整本成串）。
function atomicReplaceWith(filePath, writeContent, options) {
  const opts = options || {}
  if (opts.ensureDir) mkdirSync(opts.ensureDir, { recursive: true, mode: 0o700 })
  const tmp = (opts.tmpPrefix || filePath + '.tmp.') + process.pid + '.' + randomUUID()
  let fd = null
  try {
    fd = openSync(tmp, 'w', 0o600)
    writeContent(fd, tmp)
    fsyncSync(fd)
  } finally {
    if (fd !== null) closeSync(fd)
  }
  // 写失败时半截 tmp 保持原样：加载侧把 usage-records.json.tmp.* 当作「中断快照」候选
  // （写满但没 rename 的那份是完整可用的），删掉反而丢掉这条恢复路径。
  if (opts.backupPath && existsSync(filePath)) {
    try { renameSync(filePath, opts.backupPath) } catch (err) { /* 下面的替换仍是原子操作 */ }
  }
  renameSync(tmp, filePath)
}
function atomicReplaceFile(filePath, content, options) {
  atomicReplaceWith(filePath, function (fd, tmp) { writeContentToFd(fd, content, tmp) }, options)
}
// settings 落盘：目录确保 + 短写时翻译报错（open/rename 失败沿用原文，调用方按 code 归一）。
function writeFileAtomic(filePath, content, translate) {
  if (translate === undefined) translate = t
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 })
  try {
    atomicReplaceFile(filePath, content, {})
  } catch (err) {
    if (err && err.code === 'BIB_SHORT_WRITE') throw new Error(translate('host.settingsFileCouldNotBe'))
    throw err
  }
}

// L1（安全审计低危建议）：启动时尽力而为收敛敏感文件权限——账本目录 0700、流水账 journal 0600。
// 只做 try/catch 包裹的 chmod：权限收敛失败（如非 POSIX 文件系统/只读挂载）绝不影响启动与记账。
function hardenLedgerFilePermissions() {
  try { chmodSync(DATA_DIR, 0o700) } catch (err) { /* 尽力而为，不因权限问题崩溃 */ }
  try {
    if (existsSync(USAGE_JOURNAL_FILE)) chmodSync(USAGE_JOURNAL_FILE, 0o600)
  } catch (err) { /* 尽力而为，不因权限问题崩溃 */ }
}

// DSH 的 sessionController 在宿主侧提供冷安全的会话摘要。这里仍接受
// id/parentId 两种字段名，方便和不同版本的宿主/测试桩对接。
function normalizeSessionIdValue(id) {
  if (!id) return ''
  return String(id).replace(/^session-/, '')
}

function sessionLineageIds(entries, rootSessionId) {
  const root = normalizeSessionIdValue(rootSessionId)
  const owned = new Set(root ? [root] : [])
  if (!root || !Array.isArray(entries)) return owned
  const childrenByParent = new Map()
  for (const entry of entries) {
    if (!entry || entry.origin !== 'subagent') continue
    const id = normalizeSessionIdValue(entry.sessionId != null ? entry.sessionId : entry.id)
    const parent = normalizeSessionIdValue(entry.parentSessionId != null ? entry.parentSessionId : entry.parentId)
    if (!id || !parent) continue
    const children = childrenByParent.get(parent) || []
    children.push(id)
    childrenByParent.set(parent, children)
  }
  const pending = [root]
  while (pending.length > 0) {
    const parent = pending.shift()
    const children = childrenByParent.get(parent) || []
    for (const child of children) {
      if (owned.has(child)) continue
      owned.add(child)
      pending.push(child)
    }
  }
  return owned
}

export const __settingsInternals = {
  // 测试/诊断专用：不参与任何业务判定
  sanitizeSettings: sanitizeSettings,
  normalizeColorValue: normalizeColorValue,
  defaultFieldSettings: defaultFieldSettings,
  normalizeQuotaDisplayMode: normalizeQuotaDisplayMode,
  QUOTA_DISPLAY_MODES: QUOTA_DISPLAY_MODES,
  settingsFile: SETTINGS_FILE,
  isValidTimeZone: isValidTimeZone,
  normalizeTimeZonesValue: normalizeTimeZonesValue,
  normalizeCustomTextValue: normalizeCustomTextValue,
  CUSTOM_TEXT_MAX_LEN: CUSTOM_TEXT_MAX_LEN,
  DEFAULT_TIME_ZONES: DEFAULT_TIME_ZONES,
}

// ---------- 卸载数据边界 ----------
// 账本和设置属于用户，不属于可替换的插件代码。插件更新、停用、移除或宿主重启时都只冲刷
// 尚未落盘的记录；真正清除只能由设置页的 clearUsageRecords 明确发起。这样桌面端在更新
// bundle 时无需以卸载为代价，也不会丢失历史账单。

export default {
  // timer 不写进顶层 inject：DSH 0.4.0-alpha.2 起服务名从 'timer' 改为
  // 'std:timer'，顶层写死任一名字都会让另一代宿主等不到服务、插件不激活
  // （Issue #427）。定时刷新改走可选注入，两个名字谁先就绪用谁。
  inject: ['credentials'],
  apply(ctx) {
    const t = hostLocale.createHostTranslator(ctx);
    // 窗口标签：在 apply 内部按当前语言偏好重新计算（模块顶层 WINDOW_LABELS 仅作安全兜底）。
    const windowLabels = { five_hour: t('host.hour'), daily: t('ui.daily'), seven_day: t('ui.weekly'), monthly: t('ui.monthly') };
    // 版本查询不在这里预热：apply 位于宿主启动关键路径上，任何多余的网络请求都会和宿主自己的
    // boot 抢 IO（issue #260）。latestVersion() 由第一次真正需要它的 RPC（信息栏/设置页）触发，
    // 缓存 TTL 逻辑不变。
    // 启动诊断（默认关闭，DSH_BOTTOM_INFO_BAR_STARTUP_TRACE=1 打开）：定时器 unref，dispose 清理。
    const startupTrace = createStartupTrace({})
    startupTrace.start()

    // ---------- 自更新（2026-09-25 用户拍板：一键自更新 + 全自动，除重启）----------
    // 宿主插件管理只有「安装 / 卸载 / 启用 / 停用」，没有「更新」，对已安装的包再填同一地址会被
    // inspect 以 already-installed 拦下 —— 用户侧原本唯一路径是「卸载 → 重装」。本插件零运行时依赖，
    // 因此「更新」只需替换包内自己的文件。五条硬边界见 src/self-update.js 顶部与决策文档。
    // 启动后延迟触发，避开宿主启动高峰；任何失败只记状态，绝不打断信息栏。
    // 环境变量 DSH_BOTTOM_INFO_BAR_SELF_UPDATE=off 可整体禁用（测试隔离用，见 tests/run-all.mjs）；
    // 另外只有「确实被当作 profile 插件装载」时才启用（见 isLoadedAsProfilePlugin：开发副本与
    // link: 安装天然排除，后者自更新会改写用户的工作副本）。
    const SELF_UPDATE_ENABLED = process.env.DSH_BOTTOM_INFO_BAR_SELF_UPDATE !== 'off' && isLoadedAsProfilePlugin()
    // 首次自动检查/安装的延迟：默认 30 秒 + 0–5 秒抖动（见 src/self-update.js 的 selfUpdateDelayMs）。
    // 原来固定 8 秒，恰好落在宿主自己的启动窗口里；issue #260 之后整体后移，并可用环境变量覆盖。
    const SELF_UPDATE_DELAY_MS = selfUpdateDelayMs(process.env)
    // 此次 DSH 启动期间只要用户进入过插件设置页，自动更新就留到下次重启。
    // 页面里点「检查更新」仍只检查；安装必须由确认动作触发。
    let updatePageVisited = false
    let selfUpdater = null
    let hostUpdateProbe = null
    // 1.47.1 稳定性修正：registry / 固定 commit 的 Git 安装由 DSH 的 pnpm profile 管理，
    // 插件只替换 node_modules 文件会被下一次 pnpm 重算按 lockfile 静默还原（已实测）。
    // 因此「本插件自动更新」在宿主可管时由本插件调度宿主 updateBundle 落盘并同步 profile；
    // 只有宿主不能管理的安装（GitHub 分支 / 旧宿主）才由本插件自更新引擎写文件。
    let hostAutoState = null
    let wakeUpdateScheduler = null
    function appendHostUpdateLog(entry) {
      try {
        mkdirSync(DATA_DIR, { recursive: true })
        appendFileSync(join(DATA_DIR, 'update-log.jsonl'), JSON.stringify(Object.assign({ ts: Date.now(), backend: 'host' }, entry)) + '\n')
      } catch (err) { /* 诊断日志失败不影响更新 */ }
    }
    // 读 profile/package.json 里本包的依赖 spec：用于判断 profile/lock 是否由包管理器掌管。
    function profileDependencySpec() {
      let dir = PACKAGE_DIR
      for (let depth = 0; depth < 6; depth++) {
        const manifest = join(dir, 'package.json')
        if (existsSync(manifest)) {
          try {
            const json = JSON.parse(readFileSync(manifest, 'utf8'))
            for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
              const table = json && json[field]
              if (table && typeof table[PACKAGE_NAME] === 'string' && table[PACKAGE_NAME].trim()) {
                return { spec: table[PACKAGE_NAME].trim(), manifest, field }
              }
            }
          } catch (err) { /* 读不到就继续往上找 */ }
        }
        const parent = dirname(dir)
        if (parent === dir) break
        dir = parent
      }
      return null
    }
    function profileSpecIsPackageManagedRegistry() {
      const dep = profileDependencySpec()
      if (!dep) return false
      const spec = dep.spec
      if (/^(?:github:|git\+|git:|gitlab:|bitbucket:|file:|link:|portal:|workspace:|https?:|npm:)/i.test(spec)) return false
      return true
    }
    function detectHostUpdateRoute() {
      if (hostUpdateProbe) return hostUpdateProbe
      const probe = Promise.resolve().then(function () {
        return resolveDshUpdateRoute(ctx, PACKAGE_NAME)
      }).then(function (route) {
        // 服务尚未就绪时不要永久缓存「旧宿主」结论；下一次状态读取再探。
        const transient = route && route.backend === 'self'
          && (route.reason === 'host-update-api-unavailable' || route.reason === 'host-inventory-failed' || route.reason === 'bundle-not-listed')
        if (transient) hostUpdateProbe = null
        return route || null
      }).catch(function () { hostUpdateProbe = null; return null })
      hostUpdateProbe = probe
      return probe
    }
    function detectHostManagedUpdate() {
      return detectHostUpdateRoute().then(function (route) { return !!(route && route.backend === 'host') })
    }
    // 宿主能管的 registry 安装：由本插件定时器调用官方 listVersions → updateBundle。
    // 安装和 profile/lock 同步全在宿主里完成；插件只写自己的日志/内存状态。
    function runHostAutoUpdateCycle(route, options) {
      const autoInstall = !(options && options.autoInstall === false)
      const checkedAt = Date.now()
      const before = selfUpdater ? selfUpdater.getState() : null
      const running = before ? before.runningVersion : packageVersion()
      if (packageVersion() !== running) {
        hostAutoState = { latest: packageVersion(), available: false, lastCheckAt: checkedAt, lastError: null }
        return Promise.resolve({ handled: true, installed: false, available: false, skipped: 'restart-required' })
      }
      return autoUpdateThroughDshHost(ctx, PACKAGE_NAME, {
        route: route,
        runningVersion: running,
        autoInstall: autoInstall,
        requestId: randomUUID(),
      }).then(function (result) {
        if (!result || result.handled !== true) return result
        if (result.listed && result.listed.status !== 'listed') {
          appendHostUpdateLog({ event: 'host-check-failed', problem: result.listed.problem || 'unknown', reason: result.listed.reason || '' })
          hostAutoState = { latest: null, available: false, lastCheckAt: checkedAt, lastError: 'check-failed' }
          return result
        }
        if (result.installed === true) {
          appendHostUpdateLog({ event: 'host-updated', version: result.latest, application: result.result && result.result.application })
          hostAutoState = { latest: result.latest, available: false, lastCheckAt: checkedAt, lastError: null }
        } else if (result.result && result.result.ok !== true) {
          appendHostUpdateLog({ event: 'host-update-failed', version: result.latest, error: result.result.error || result.result.application || 'failed' })
          hostAutoState = { latest: result.latest || null, available: true, lastCheckAt: checkedAt, lastError: 'unknown' }
        } else if (result.available === true && autoInstall === false) {
          appendHostUpdateLog({ event: 'host-update-available', version: result.latest, mode: 'check-only' })
          hostAutoState = { latest: result.latest, available: true, lastCheckAt: checkedAt, lastError: null }
        } else {
          hostAutoState = { latest: result.latest || running, available: false, lastCheckAt: checkedAt, lastError: null }
        }
        return result
      }).catch(function (error) {
        appendHostUpdateLog({ event: 'host-update-failed', version: null, error: error && error.message ? error.message : String(error) })
        hostAutoState = { latest: null, available: false, lastCheckAt: checkedAt, lastError: 'unknown' }
        return { handled: true, installed: false, available: false, failed: true }
      })
    }
    if (SELF_UPDATE_ENABLED) {
      selfUpdater = createSelfUpdater({
        packageDir: PACKAGE_DIR,
        dataDir: DATA_DIR,
        runningVersion: packageVersion(),
        autoInstallAllowed: function () {
          // 异步写盘前再检查一次：用户已切到官方、或当前安装由 pnpm/host 管理时，绝不抢写。
          const current = selfUpdater ? selfUpdater.getState() : null
          if (current && current.updateSource === 'official') return false
          if (updatePageVisited) return false
          if (profileSpecIsPackageManagedRegistry()) return false
          return true
        },
        log: function (message) { try { console.warn('[dsh-bottom-info-bar] ' + message) } catch (err) { /* 日志失败无害 */ } },
      })
      selfUpdater.loadState()
      // 首次检查避开宿主启动窗口；长期不重启的 DSH 也不能永远只查一次，所以每轮结束后
      // 按间隔重排（0 = 关闭周期检查）。检查失败 15 分钟后重试，不在网络坏时按小时硬等。
      // 定时器随插件生命周期清理：宿主 ctx 提供 effect；桩 ctx / 老宿主没有时退回直接挂定时器
      // （unref 保证不会拖住进程退出）。读 ctx.effect 一律包在 try 里 —— cordis 4 的 Context 是
      // Proxy，某些形态下读未声明的属性会抛 "without inject"，这一点本仓库已踩过三次。
      const SELF_UPDATE_INTERVAL_MS = selfUpdateIntervalMs(process.env)
      const scheduleSelfUpdate = function () {
        let disposed = false
        let timer = null
        const arm = function (delay) {
          if (disposed) return
          timer = setTimeout(tick, delay)
          if (timer && typeof timer.unref === 'function') timer.unref()
        }
        const tick = function () {
          if (disposed) return
          let failedCheck = false
          const before = selfUpdater.getState()
          const requestedSource = before.updateSource === 'official' ? 'official' : 'self'
          // 显式选择「DSH 官方更新」时本插件不再自动检查/写盘；保持定时器存活，
          // 用户切回默认来源时由 setUpdateSource 的 wake 立即唤醒，不再等重启。
          if (requestedSource === 'official') {
            if (SELF_UPDATE_INTERVAL_MS > 0) arm(SELF_UPDATE_INTERVAL_MS)
            return
          }
          const selfCycle = function () {
            return selfUpdater.run().then(function (state) {
              if (state && state.latest === null) failedCheck = true
            })
          }
          detectHostUpdateRoute().then(function (route) {
            if (disposed) return null
            if (route && route.backend === 'host') {
              // registry：由本插件调度 DSH 的安装引擎，profile/lock 由 pnpm 对齐。
              // 固定 commit 的 Git：宿主没有版本列表，本插件不抢写，交给官方/插件索引。
              if (route.strategy !== 'registry') return null
              return runHostAutoUpdateCycle(route, { autoInstall: !updatePageVisited }).then(function (result) {
                if (!result || result.failed === true) failedCheck = true
                else if (result.listed && result.listed.status !== 'listed') failedCheck = true
                else if (result.result && result.result.ok !== true) failedCheck = true
              })
            }
            // registry 依赖即使宿主 API 暂时不可用也不能直接改文件：短重试等宿主恢复。
            if (profileSpecIsPackageManagedRegistry()) { failedCheck = true; return null }
            // GitHub 分支 / 旧宿主 / 无 profile 声明：本插件的自更新引擎兜底。
            return selfCycle()
          }).catch(function () { failedCheck = true }).then(function () {
            if (disposed) return
            if (SELF_UPDATE_INTERVAL_MS <= 0) return
            arm(failedCheck ? Math.min(SELF_UPDATE_DEFAULT_RETRY_MS, SELF_UPDATE_INTERVAL_MS) : SELF_UPDATE_INTERVAL_MS)
          })
        }
        const wake = function (delay) {
          if (disposed) return
          if (timer) clearTimeout(timer)
          timer = null
          arm(delay === undefined ? 1000 : delay)
        }
        wakeUpdateScheduler = wake
        arm(SELF_UPDATE_DELAY_MS)
        return function () {
          disposed = true
          if (timer) clearTimeout(timer)
          if (wakeUpdateScheduler === wake) wakeUpdateScheduler = null
        }
      }
      try {
        if (typeof ctx.effect === 'function') ctx.effect(scheduleSelfUpdate, 'dsh-bottom-info-bar: self update')
        else scheduleSelfUpdate()
      } catch (err) {
        try { scheduleSelfUpdate() } catch (err2) { /* 定时器都挂不上就放弃自动更新，信息栏照常 */ }
      }
    }
    // 自更新被禁用（测试隔离或用户显式关闭）时，RPC 仍要给出结构完整的只读状态，绝不让 UI 崩。
    function selfUpdateState() {
      if (selfUpdater) return selfUpdater.getState()
      const current = packageVersion()
      return {
        autoUpdate: false, updateSource: 'self', pendingVersion: null, updatedAt: null, lastError: null, lastCheckAt: null,
        runningVersion: current, diskVersion: current, updated: false, disabled: true, lastErrorKind: null,
      }
    }
    // ---------- 更新状态的唯一出口（2026-09-26）----------
    // 所有「版本与更新」相关 RPC 都返回这一份 payload，形状完全一致。
    // 为什么必须只有一个出口：客户端以前拿到动作结果后会把它与轮询到的状态「拼」在一起
    // （Object.assign(prev, res)），而动作结果少几个字段 —— 于是点完检查更新，结论行还会说
    // 「已是最新」，要等最多 15 秒的下一次轮询才对上（界面在说谎）。
    // 现在客户端只认这一个形状，动作完成后重新读一次即可，不存在半状态。
    // 更新亮点状态读写：任何失败都静默降级（读不到=全新安装，写不进=下次再判），
    // 绝不让一条提醒拖垮更新状态出口。
    function loadWhatsNewState() {
      try { return JSON.parse(readFileSync(WHATS_NEW_STATE_FILE, 'utf8')) } catch (err) { return null }
    }
    function saveWhatsNewState(next) {
      try { writeFileAtomic(WHATS_NEW_STATE_FILE, JSON.stringify(next) + '\n') } catch (err) { /* 写不进就下次再判 */ }
    }
    function whatsNewPayload(runningVersion, pendingRestart, updateFailed, latest) {
      try {
        const result = evaluateWhatsNew({
          state: loadWhatsNewState(),
          runningVersion: runningVersion,
          pendingRestart: pendingRestart,
          updateFailed: updateFailed,
          now: Date.now(),
        })
        if (result.changed && result.state) saveWhatsNewState(result.state)
        return {
          notice: result.notice,
          recordEntries: result.recordEntries,
          unseenRecord: result.unseenRecord,
          pendingEntries: pendingWhatsNewEntries(runningVersion, latest),
        }
      } catch (err) {
        return { notice: null, recordEntries: [], unseenRecord: false, pendingEntries: [] }
      }
    }
    async function updateStatePayload() {
      const route = await detectHostUpdateRoute()
      const managedByHost = !!(route && route.backend === 'host')
      const hostRegistry = managedByHost && route.strategy === 'registry'
      const hostManagedGit = managedByHost && route.strategy === 'git'
      const current = packageVersion()
      const state = selfUpdateState()
      // 更新来源双通道：self = 本插件自动更新（默认）；official = DSH 官方手动更新页。
      // registry / 固定 commit Git 由 DSH 的 profile/pnpm 管理，本插件不能直接覆盖文件（会被锁文件还原）。
      // 因此 self 来源在宿主可管的 registry 安装上由本插件的调度器调用宿主 updateBundle 落盘。
      const requestedSource = state.updateSource === 'official' ? 'official' : 'self'
      const updateSource = requestedSource === 'official' && managedByHost ? 'official' : 'self'
      const officialActive = updateSource === 'official'
      const hostAuto = hostRegistry && !officialActive
      const hostState = hostAuto ? hostAutoState : null
      const latest = hostState && typeof hostState.latest === 'string' && hostState.latest
        ? hostState.latest
        : await latestVersion()
      const lastCheckAt = hostAuto ? (hostState && hostState.lastCheckAt || null) : state.lastCheckAt
      const lastError = hostAuto ? (hostState && hostState.lastError || null) : state.lastError
      const lastErrorKind = hostAuto ? (hostState && hostState.lastError || null) : state.lastErrorKind
      // 方向由 host 判定（客户端不做版本比较）：'update' 说明磁盘已是新版、'rollback' 说明用户
      // 回滚过、磁盘比运行版本旧，两者都只有重启才生效，但文案要分开。
      const delta = compareSemver(current, state.runningVersion)
      const restartKind = classifyRestart({
        diskVersion: current,
        runningVersion: state.runningVersion,
        holdVersion: state.holdVersion,
      })
      return Object.assign({}, state, {
        latest: latest,
        managedByHost: managedByHost,
        officialAvailable: managedByHost,
        hostAuto: hostAuto,
        hostManagedGit: hostManagedGit,
        updateSource: updateSource,
        updateSourceRequested: requestedSource,
        // 本地备份只属于本插件的自更新引擎；官方/宿主托管的更新由宿主负责失败恢复与回滚。
        rollbackSupported: !officialActive && !hostAuto && !hostManagedGit,
        disabled: state.disabled === true,
        lastCheckAt: lastCheckAt,
        lastError: lastError,
        lastErrorKind: lastErrorKind,
        diskVersion: current,
        available: !!latest && compareSemver(latest, current) > 0,
        pendingRestart: delta !== 0,
        // restartDirection 是为「包已替换、DSH 还没重启」时的旧页面留的兼容字段：旧 client 只认
        // 它，改语义会让旧页面把降级当成「已是最新」（等于不提示重启）。新页面一律读 restartKind。
        restartDirection: delta > 0 ? 'update' : (delta < 0 ? 'rollback' : null),
        restartKind: restartKind,
        // 更新亮点：运行版本才是「已生效」版本（磁盘新版待重启时不提前弹，见 whats-new.js）。
        whatsNew: whatsNewPayload(state.runningVersion, delta !== 0, !!lastError, latest),
      })
    }
    // 会话谱系列表是冷安全读取，但仍可能触发持久化查询；短暂缓存避免信息栏轮询
    // 每次都重新扫描全部会话。缓存失效时再次读取，保证新建子代理最终能被纳入。
    const SESSION_LINEAGE_CACHE_MS = 1000
    let sessionLineageCache = { items: null, expiresAt: 0, pending: null }
    let sessionLineageWarningShown = false

    // 会话谱系控制器是可选服务，这里用 ctx.inject 声明式获取——它是 cordis 面向可选依赖的
    // 正规入口：服务缺席时回调不触发、不抛错，服务稍后就绪时还会自动补触发。
    // 严禁裸写 ctx.sessionController：cordis 4 的 Context 是 Proxy，读取未 provide 的属性会抛
    // "cannot get property ... without inject"，该异常曾让整个 getUsageSummary 恒返 500（Issue #67）。
    // DSH 自身的 dsh-subagent 也明确告诫过同一坑位，要求一律改用 ctx.get 严格全局读取。
    let sessionLineageController = null
    ctx.inject(['sessionController'], function (lineageCtx) {
      const service = lineageCtx.sessionController
      sessionLineageController = service && typeof service.list === 'function' ? service : null
      return function () { sessionLineageController = null }
    })

    function sessionControllerForLineage() {
      if (sessionLineageController) return sessionLineageController
      // 兜底：inject 回调尚未触发时（服务在本插件 apply 之后才就绪）主动探测一次。
      // ctx.get 对未注册服务返回 undefined，不抛错。
      try {
        if (ctx.get && typeof ctx.get === 'function') {
          const service = ctx.get('sessionController')
          if (service && typeof service.list === 'function') return service
        }
      } catch (err) { /* 老版本宿主没有 ctx.get：退回“只算选中会话” */ }
      // 拿不到就安全降级，任何情况下都不再触碰 ctx.<服务名> 属性。
      return null
    }

    // 谱系归并只是本会话花费的增强项：任何失败都只降级为“只算选中会话”，绝不冒泡打挂
    // 整个 getUsageSummary（否则余额照常显示、花费整块不可用）。每次启动只提示一次。
    function warnSessionLineageUnavailable(err) {
      if (sessionLineageWarningShown) return
      sessionLineageWarningShown = true
      console.warn('[dsh-bottom-info-bar] session lineage unavailable; current-session totals use the selected session only: ' + String((err && err.message) || err))
    }

    async function readSessionLineageItems() {
      let controller = null
      try {
        controller = sessionControllerForLineage()
      } catch (err) {
        warnSessionLineageUnavailable(err)
        return null
      }
      if (!controller) return null
      const now = Date.now()
      if (sessionLineageCache.expiresAt > now) return sessionLineageCache.items
      if (sessionLineageCache.pending) return sessionLineageCache.pending
      sessionLineageCache.pending = (async function () {
        try {
          const signal = timeoutSignal(1500)
          const result = signal === undefined ? await controller.list({}) : await controller.list({}, signal)
          const items = Array.isArray(result) ? result : (result && Array.isArray(result.items) ? result.items : null)
          if (!items) throw new Error('sessionController.list returned no items')
          sessionLineageCache = { items: items, expiresAt: Date.now() + SESSION_LINEAGE_CACHE_MS, pending: null }
          return items
        } catch (err) {
          sessionLineageCache = { items: null, expiresAt: Date.now() + SESSION_LINEAGE_CACHE_MS, pending: null }
          warnSessionLineageUnavailable(err)
          return null
        }
      })()
      return sessionLineageCache.pending
    }

    // ---------- 定价表（元/美元 · 百万 tokens） ----------
    // 维护铁律（2026-10-05 计费审计）：
    //   ① 只有官方**已生效**的价目才能进表；预告、传闻、"计划中的迁移"一律不得改变计费；
    //   ② 表里没有的模型一律记为 unpriced（cost=null），UI 显示"费用暂不可计算"，
    //      **绝不套用别的模型价格**；新增模型请附官方来源与获取日期；
    //   ③ 改价必须同时更新 tests/test-billing-audit.mjs 里钉死的价目断言（改了会红）。
    // 来源（2026-10-05 复核）：官方价格页 https://api-docs.deepseek.com/quick_start/pricing；
    //   峰谷公告：空闲价 = 高峰价的一半，高峰为北京时间周一至周五 09:00–12:00 / 14:00–18:00，
    //   2026-08-17 00:00 生效（https://www.cnfin.com/kx/detail/20260813/4454952_1.html）；
    //   周末全天空闲 2026-08-23 起；Flash 降价（命中 0.02 / 输出 4）2026-09-10 12:00 起。
    //
    // 表与计价实现已下沉到 src/accounting.js（issue #260）：账本 worker 做旧数据迁移和
    // 未计价回填时必须与主线程用同一套价目和算法，否则两边金额会漂移。这里只是本实例的副本。
    const accounting = createAccounting();
    const PRICING = accounting.PRICING;
    const pricingEntryFor = accounting.pricingEntryFor;
    const modelCurrency = accounting.modelCurrency;
    const costOf = accounting.costOf;

    // ---------- 远程价目目录（v1.8）：内置表兜底 + 启动/定时增量更新 ----------
    // 设计目标（用户铁律）：接入新模型/新价格不再依赖插件发版。
    // 机制：启动时先用磁盘缓存离线合并，再异步拉取远程 catalog/pricing.json 增量合并；
    //       每合并一次立即重跑 unpriced 回填 → 新覆盖的模型的历史账目自动补算。
    // 安全边界：仅接受"声明式数字"（统一价 + 白名单币种），绝不执行远程代码；
    //          匿名 GET 不携带任何密钥/用户标识；失败静默降级缓存与内置表，不影响信息栏。
    const REMOTE_PRICING_URL = process.env.DSH_BOTTOM_INFO_BAR_PRICING_URL
      || 'https://raw.githubusercontent.com/songoao25/dsh-bottom-info-bar/main/catalog/pricing.json';
    const REMOTE_PRICING_REFRESH_MS = 6 * 60 * 60 * 1000; // 定时刷新：6 小时
    const PRICING_CACHE_FILE = join(DATA_DIR, 'pricing-cache.json');
    let remotePricingEtag = null;
    let remotePricingMeta = null; // 远程目录 meta（checkedAt 等）；无 meta 的旧目录/缓存 → null
    let cachedPricingFetchedAt = null; // 磁盘缓存的 fetchedAt（stale 判断的第二顺位）

    // 目录 meta 块（schemaVersion 2）校验：字段缺失或形态不对 → null（不致命，
    // 只影响设置页 stale 展示；条目本身仍按 sanitize 规则走）。
    function sanitizePricingCatalogMeta(raw) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const meta = raw.meta;
      if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
      const checkedAt = typeof meta.checkedAt === 'string' ? Date.parse(meta.checkedAt) : NaN;
      if (!Number.isFinite(checkedAt)) return null;
      const out = {
        schemaVersion: typeof meta.schemaVersion === 'number' ? meta.schemaVersion : 1,
        checkedAt: checkedAt,
        checkedAtIso: meta.checkedAt,
        source: 'remote',
      };
      if (typeof meta.sourceHash === 'string' && /^[0-9a-f]{64}$/.test(meta.sourceHash)) out.sourceHash = meta.sourceHash;
      if (typeof meta.ruleHash === 'string' && /^[0-9a-f]{64}$/.test(meta.ruleHash)) out.ruleHash = meta.ruleHash;
      if (Number.isInteger(meta.holidaysThrough) && meta.holidaysThrough >= 2000 && meta.holidaysThrough <= 2100) out.holidaysThrough = meta.holidaysThrough;
      return out;
    }

    // 价目目录验证状态（供设置页价目行展示）：stale = 距最后验证 > 7 天。
    // checkedAt 来源优先级：远程 meta.checkedAt → 磁盘缓存 fetchedAt → 内置表核对日。
    // 任何“不知道价格是不是最新”的状态都必须在设置页写出来，而不是藏进日志（报告 §7.5）。
    function pricingCatalogStatus() {
      const now = Date.now();
      let checkedAt = null;
      let source = 'builtin';
      if (remotePricingMeta && Number.isFinite(remotePricingMeta.checkedAt)) {
        checkedAt = remotePricingMeta.checkedAt;
        source = 'remote';
      } else if (cachedPricingFetchedAt) {
        checkedAt = cachedPricingFetchedAt;
        source = 'cache';
      } else {
        checkedAt = Date.parse(BUILTIN_PRICING_CHECKED_AT + 'T00:00:00Z');
      }
      const holidaysThrough = (remotePricingMeta && remotePricingMeta.holidaysThrough) || HOLIDAYS_THROUGH_YEAR;
      const beijingYear = new Date(now + 8 * 3600 * 1000).getUTCFullYear();
      const status = {
        checkedAt: checkedAt,
        checkedAtIso: new Date(checkedAt).toISOString(),
        stale: isPricingStale(checkedAt, now),
        source: source,
        holidaysThrough: holidaysThrough,
        holidaysExpired: beijingYear > holidaysThrough,
      };
      if (status.stale) console.warn('[dsh-bottom-info-bar] 价目表最后验证于 ' + status.checkedAtIso + '，已超过 7 天未验证，仅供参考');
      if (status.holidaysExpired) console.warn('[dsh-bottom-info-bar] 节假日表只到 ' + holidaysThrough + ' 年，该年假期工作日可能按高峰价多算');
      return status;
    }

    // 校验目录条目：只放行可安全参与计算的声明式数据
    function sanitizeRemotePricingEntries(raw) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const entries = Object.create(null);
      // 单档（三价）数值护栏：有限非负、未命中 > 0、命中 ≤ 未命中。flat 与 peak-valley 共用。
      function sanitizePriceLeg(leg) {
        if (!leg || typeof leg !== 'object') return null;
        const hit = parseFiniteNonNegativeAmount(leg.inputCacheHit);
        const miss = parseFiniteNonNegativeAmount(leg.inputCacheMiss);
        const out = parseFiniteNonNegativeAmount(leg.output);
        if (hit == null || miss == null || out == null) return null;
        if (miss <= 0 || hit < 0 || out < 0) return null;
        if (hit > miss) return null; // 缓存命中不可能比未命中更贵：脏数据拒收
        return { inputCacheHit: hit, inputCacheMiss: miss, output: out };
      }
      for (const key of Object.keys(raw)) {
        if (Object.keys(entries).length >= 512) break; // 容量上限，防滥用
        // 字符集 [A-Za-z0-9._:-] 允许 "provider:model" 作用域键，拒绝空段/前后缀冒号
        if (!/^[A-Za-z0-9._-]+(?::[A-Za-z0-9._-]+)?$/.test(key) || key.length > 64) continue;
        const e = raw[key];
        if (!e || typeof e !== 'object') continue;
        // 币种白名单改为任意 ISO 4217 三字母代码（pricing-watch §7.6）：将来 DeepSeek 出
        // 第三种货币不用改代码；仍拒绝非字母、长度 ≠ 3 的值。数字护栏不变。
        if (typeof e.currency !== 'string' || !/^[A-Z]{3}$/.test(e.currency)) continue;
        if (e.mode === 'flat') {
          const price = sanitizePriceLeg(e.price);
          if (!price) continue;
          entries[key] = { currency: e.currency, mode: 'flat', price: price };
        } else if (e.mode === 'peak-valley') {
          // v2（issue #317 第二阶段）：分时价开放远程下发。峰谷窗口规则（何时算高峰）
          // 仍在 accounting.js（currentPeriod）框架级统一，不随条目下发；条目只带两档数字，
          // 每档都过同一组护栏，且空闲档三价均不得高于高峰档（官方口径：空闲价 = 高峰价一半）。
          const peak = sanitizePriceLeg(e.peak);
          const offpeak = sanitizePriceLeg(e.offpeak);
          if (!peak || !offpeak) continue;
          if (offpeak.inputCacheHit > peak.inputCacheHit || offpeak.inputCacheMiss > peak.inputCacheMiss
              || offpeak.output > peak.output) continue;
          entries[key] = { currency: e.currency, mode: 'peak-valley', peak: peak, offpeak: offpeak };
        }
        // 其他 mode 一律拒收
        if (!Object.hasOwn(entries, key)) continue;
        // 退役模型（pricing-watch §7.3-9）：retired/successor 只做透传，计价时由
        // accounting.js 按记录时间解析（退役日之后按承接模型、之前保留原价）。
        // retiredAt 必须是合法 YYYY-MM-DD，successor 必须是合法模型键，否则整条拒收。
        if (e.retired === true) {
          if (typeof e.retiredAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(e.retiredAt)
              || !Number.isFinite(Date.parse(e.retiredAt + 'T00:00:00Z'))) { delete entries[key]; continue; }
          if (e.successor !== undefined
              && (typeof e.successor !== 'string' || !/^[A-Za-z0-9._-]+$/.test(e.successor) || e.successor.length > 64)) { delete entries[key]; continue; }
          entries[key].retired = true;
          entries[key].retiredAt = e.retiredAt;
          if (typeof e.successor === 'string' && e.successor.length > 0) entries[key].successor = e.successor;
        }
      }
      return Object.keys(entries).length > 0 ? entries : null;
    }

    // 合并进运行时价目表并触发回填；返回本次新增/更新的条数。
    // 账本 worker 也持有一份价目副本（迁移/回填在 worker 里算金额）：先把增量同步给它，
    // 再让它按同一套价目回填，否则 worker 算出的金额会和主线程显示不一致（issue #260）。
    let ledgerPricingChain = Promise.resolve();
    function applyRemotePricingEntries(entries) {
      if (!entries) return 0;
      const n = accounting.setRemotePricingEntries(entries);
      if (n > 0 && ledgerClient && !LEDGER_DISABLED) {
        const synced = ledgerPricingChain
          .then(function () { return ledgerClient.setPricing(entries) })
          .catch(function (err) {
            console.warn('[dsh-bottom-info-bar] 远程价目同步到账本失败: ' + String((err && err.message) || err));
            return 0;
          });
        ledgerPricingChain = synced;
        synced.then(function () { return backfillUnpricedRecords() }).catch(function (err) {
          console.warn('[dsh-bottom-info-bar] 账本回填失败: ' + String((err && err.message) || err));
        });
      }
      return n;
    }

    function loadPricingCacheFromDisk() {
      try {
        const parsed = JSON.parse(readFileSync(PRICING_CACHE_FILE, 'utf8'));
        const entries = sanitizeRemotePricingEntries(parsed && parsed.entries);
        if (entries) {
          // 缓存里的 meta（checkedAt 等）与 fetchedAt 一并恢复，供 stale 判断用；
          // 旧缓存无 meta 字段 → remotePricingMeta 保持 null，走内置表核对日回退。
          remotePricingMeta = sanitizePricingCatalogMeta(parsed);
          if (Number.isFinite(parsed && parsed.fetchedAt) && parsed.fetchedAt > 0) cachedPricingFetchedAt = parsed.fetchedAt;
        }
        return entries;
      } catch (err) { /* 无缓存/损坏 → 内置表兜底 */ }
      return null;
    }

    function savePricingCacheToDisk(entries) {
      try {
        mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
        writeFullySync(PRICING_CACHE_FILE, JSON.stringify({ fetchedAt: Date.now(), etag: remotePricingEtag, entries: entries, meta: remotePricingMeta }), 'w');
      } catch (err) { /* 缓存写失败不致命 */ }
    }

    async function refreshRemotePricing(reason) {
      try {
        const headers = {};
        if (remotePricingEtag) headers['If-None-Match'] = remotePricingEtag;
        const res = await fetch(REMOTE_PRICING_URL, { headers, signal: timeoutSignal(10000) });
        if (res.status === 304) return { status: 'fresh' }; // 目录未变
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const body = await res.json();
        const entries = sanitizeRemotePricingEntries(body);
        if (!entries) throw new Error('目录格式不符合规范');
        // meta（checkedAt 等）先更新再落缓存：缓存里的 meta 与条目同源，stale 判断才可信。
        // 无 meta 的旧目录 → null，走缓存 fetchedAt / 内置表核对日回退。
        remotePricingMeta = sanitizePricingCatalogMeta(body);
        remotePricingEtag = res.headers.get('etag');
        savePricingCacheToDisk(entries);
        const merged = applyRemotePricingEntries(entries);
        console.warn('[dsh-bottom-info-bar] 远程价目已合并（' + reason + '）：' + merged + ' 条有效条目');
        return { status: 'merged', count: merged };
      } catch (err) {
        console.warn('[dsh-bottom-info-bar] 远程价目获取失败（' + reason + '），沿用缓存/内置表：' + String((err && err.message) || err));
        return { status: 'error', message: String((err && err.message) || err) };
      }
    }

    const CALIB_SESSIONS = 10;
    const SPEND_DAYS = 7;
    const ALERT_THRESHOLD = 20; // 默认预警阈值（¥/$）

    // ---------- 桌面端内置 DeepSeek 账号（deepseek-account）的余额来源 ----------
    // 这一路没有 API Key、也没有 HTTP：余额由宿主账号服务 deepseekAccount 直接给出 ——
    // 登录凭据由宿主持有，插件永远看不到，也就不存在泄漏的可能。
    // 读取一律走 ctx.get('deepseekAccount')：cordis 4 裸读未在 inject 里声明的服务属性会抛
    // `cannot get property "X" without inject`，而且该服务在部分宿主上本就不存在。
    function accountService() {
      if (typeof ctx.get !== 'function') return null;
      try { return ctx.get('deepseekAccount'); } catch { return null; }
    }

    // AccountClientMetadata：宿主用这三个字段拼 x-client-version / x-client-locale /
    // x-client-timezone-offset。locale 取自翻译器（宿主语言的唯一判定入口）；
    // 时区按平台约定是「东为正的秒数」，正好是 getTimezoneOffset() 的相反数。
    // version 填本插件版本：DSH 自己的版本留在 Electron 主进程里，不作为服务暴露给插件，
    // 插件侧拿不到；填自己的语义化版本号，至少保证请求头里始终是一个真实可读的值。
    function accountClientMetadata() {
      return {
        version: packageVersion(),
        locale: t.locale() === 'en' ? 'en-US' : 'zh-CN',
        timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
      };
    }

    // 返回 { data } 或 { error }（与本文件其它余额分支同型）。四种降级都给明确原因，绝不抛：
    // 服务缺席（老宿主）/ 未登录 / 取数失败 / 金额形态不认识。
    async function fetchDeepSeekAccountBalance() {
      const account = accountService();
      if (!account || typeof account.getBalance !== 'function') {
        return { error: { kind: 'credentials', code: 'balance.account-unavailable', message: t('error.balance.account-unavailable') } };
      }
      try {
        // 未登录、以及 401/凭据过期，宿主都收敛成 null（不是抛错）
        const result = await account.getBalance(accountClientMetadata());
        if (result == null) {
          return { error: { kind: 'no-key', code: 'balance.account-signed-out', message: t('error.balance.account-signed-out') } };
        }
        if (result.status !== 'ready') {
          // status: 'failed' —— 网络或协议失败，宿主已把原因归一到这一种形态
          return { error: { kind: 'http', code: 'balance.account-request-failed', message: t('error.balance.account-request-failed') } };
        }
        const parsed = parsePlatformAccountBalance(result);
        if (!parsed) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        return { data: parsed };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    // balance_infos 列表解析（DeepSeek / Kimi 同构；granted/toppedUp 缺失按 0 计）。
    // 币种优先级必须由调用方声明：Kimi 国际站与中国站用同一 API 形状，却不是同一结算域。
    function parseBalanceInfos(body, currencyOrder) {
      // Kimi 的公开余额 API 已出现过两种 envelope：旧版 balance_infos[] 与新版
      // data.{available_balance,cash_balance,voucher_balance}。只认旧版会在服务端平滑升级后
      // 把真实余额误判成解析失败；同时不把任意数字字段当余额，避免误读额度/账单金额。
      const payload = body && body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : body;
      const list = payload && Array.isArray(payload.balance_infos) ? payload.balance_infos : [];
      let rec = null;
      const preferred = Array.isArray(currencyOrder) && currencyOrder.length > 0 ? currencyOrder : ['CNY', 'USD'];
      for (const currency of preferred) {
        for (let i = 0; i < list.length; i++) {
          if (list[i] && list[i].currency === currency && parseFiniteNonNegativeAmount(list[i].total_balance) != null) { rec = list[i]; break; }
        }
        if (rec) break;
      }
      const total = rec ? parseFiniteNonNegativeAmount(rec.total_balance) : null;
      if (rec && total != null) {
        const granted = parseFiniteNonNegativeAmount(rec.granted_balance);
        const toppedUp = parseFiniteNonNegativeAmount(rec.topped_up_balance);
        return { currency: rec.currency, total: total, granted: granted == null ? 0 : granted, toppedUp: toppedUp == null ? 0 : toppedUp };
      }
      const available = parseFiniteNonNegativeAmount(payload && payload.available_balance);
      const cash = parseFiniteNonNegativeAmount(payload && payload.cash_balance);
      const voucher = parseFiniteNonNegativeAmount(payload && payload.voucher_balance);
      const fallbackTotal = cash != null && voucher != null ? cash + voucher : null;
      const currentTotal = available != null ? available : fallbackTotal;
      if (currentTotal == null) return null;
      return {
        currency: payload.currency === 'USD' || payload.currency === 'CNY' ? payload.currency : preferred[0],
        total: currentTotal,
        granted: voucher == null ? 0 : voucher,
        toppedUp: cash == null ? 0 : cash,
      };
    }

    // ---------- 服务商适配器（余额一律来自服务商真实接口或宿主账号服务，不做估算） ----------
    const PROVIDERS = {
      deepseek: {
        id: 'deepseek', displayName: 'DeepSeek', credential: 'DEEPSEEK_API_KEY',
        balanceAPI: 'https://api.deepseek.com/user/balance',
        parseBalance: parseBalanceInfos,
      },
      // DSH 桌面端内置 DeepSeek 账号：与上面 API Key 路是同一品牌的**两条通道**，账户键刻意分开 ——
      // 两条路的凭据与失效原因完全不同（「没配 API Key」和「账号没登录」是两句不同的话），
      // 混成一个键会让一种失效掩盖另一种。余额来自宿主账号服务，不走凭据、不发 HTTP。
      'deepseek-account': {
        id: 'deepseek-account', displayName: 'DeepSeek', credential: null, currency: 'CNY',
        balanceAPI: null,
        platformBalance: function () { return fetchDeepSeekAccountBalance(); },
      },
      // v1.6 T3：moonshotai（Kimi）余额适配器
      moonshotai: {
        id: 'moonshotai', displayName: 'Moonshot AI', credential: 'MOONSHOT_API_KEY',
        balanceAPI: 'https://api.moonshot.ai/v1/users/me/balance',
        parseBalance: function (body) { return parseBalanceInfos(body, ['USD', 'CNY']); },
      },
      'moonshotai-cn': {
        id: 'moonshotai-cn', displayName: 'Moonshot AI CN', credential: 'MOONSHOT_API_KEY',
        balanceAPI: 'https://api.moonshot.cn/v1/users/me/balance',
        parseBalance: function (body) { return parseBalanceInfos(body, ['CNY', 'USD']); },
      },
      // v1.6 T4：openrouter 余额适配器
      openrouter: {
        id: 'openrouter', displayName: 'OpenRouter', credential: 'OPENROUTER_API_KEY',
        balanceAPI: 'https://openrouter.ai/api/v1/credits',
        parseBalance: function (body) {
          // 官方 GET /api/v1/credits：data.total_credits / data.total_usage，
          // 余额 = 两者之差（旧 data.credits 形态保留兜底）。
          const data = body && body.data;
          if (!data) return null;
          const totalCredits = parseFiniteNonNegativeAmount(data.total_credits);
          const totalUsage = parseFiniteNonNegativeAmount(data.total_usage);
          if (totalCredits != null && totalUsage != null) {
            return { currency: 'USD', total: Math.max(0, totalCredits - totalUsage) };
          }
          const total = parseFiniteNonNegativeAmount(data.credits);
          if (total == null) return null;
          return {
            currency: 'USD',
            total: total,
          };
        },
      },
      // v1.6 T5：stepfun（阶跃星辰）余额适配器
      stepfun: {
        id: 'stepfun', displayName: 'StepFun', credential: 'STEPFUN_API_KEY',
        balanceAPI: 'https://api.stepfun.com/v1/accounts',
        parseBalance: function (body) {
          // 官方文档：balance 为可用余额（CNY），total_cash_balance/total_voucher_balance/type
          // 注意：官方文档无 token_plan 字段，不要解析
          if (!body || typeof body !== 'object') return null;
          const balance = parseFiniteNonNegativeAmount(body.balance);
          if (balance == null) return null;
          const totalCashBalance = parseFiniteNonNegativeAmount(body.total_cash_balance);
          const totalVoucherBalance = parseFiniteNonNegativeAmount(body.total_voucher_balance);
          return {
            currency: body.currency === 'USD' ? 'USD' : 'CNY',
            total: balance,
            granted: 0,
            toppedUp: 0,
            type: body.type || null,
            totalCashBalance: totalCashBalance == null ? null : totalCashBalance,
            totalVoucherBalance: totalVoucherBalance == null ? null : totalVoucherBalance,
          };
        },
      },
      // Xiaomi MiMo 按量余额：官方账单查询 OpenAPI，使用普通 sk- API Key。
      xiaomi: {
        id: 'xiaomi', displayName: t('ui.xiaomiMiMo'), credential: 'XIAOMI_API_KEY', currency: 'CNY',
        balanceAPI: 'https://api.xiaomimimo.com/v1/platform/balance',
        parseBalance: parseXiaomiPaygBalance,
      },
      // 2026-12-24：以下四家都有官方文档的只读余额接口，推理 Key 本身即可读。
      // 自定义 provider 的凭据名由用户在 DSH 里自定，所以除了常见名，还按 provider id 读宿主凭据记录。
      ppio: {
        id: 'ppio', displayName: 'PPIO', credential: 'PPIO_API_KEY',
        platformBalance: function () { return fetchPpioBalance(); },
      },
      venice: {
        id: 'venice', displayName: 'Venice', credential: 'VENICE_API_KEY',
        platformBalance: function () { return fetchVeniceBalance(); },
      },
      cubence: {
        id: 'cubence', displayName: 'Cubence', credential: 'CUBENCE_API_KEY',
        platformBalance: function () { return fetchCubenceBalance(); },
      },
      radius: {
        id: 'radius', displayName: 'Radius', credential: 'RADIUS_API_KEY',
        platformBalance: function () { return fetchRadiusBalance(); },
      },
      yescode: {
        id: 'yescode', displayName: 'YesCode', credential: 'YESCODE_API_KEY',
        platformBalance: function () { return fetchYesCodeBalance(); },
      },
      kilo: {
        id: 'kilo', displayName: 'Kilo Code', credential: 'KILO_API_KEY',
        platformBalance: function () { return fetchKiloBalance(); },
      },
      modelscope: {
        id: 'modelscope', displayName: 'ModelScope', credential: 'MODELSCOPE_API_KEY',
        platformBalance: function () { return fetchModelScopeBalance(); },
      },
      amp: {
        id: 'amp', displayName: 'Amp', credential: 'AMP_API_KEY',
        platformBalance: function () { return fetchAmpBalance(); },
      },
      xfyun: {
        id: 'xfyun', displayName: 'iFLYTEK Astron', credential: 'XFYUN_CLI_TOKEN',
        platformBalance: function () { return fetchXfyunBalance(); },
      },
      'siliconflow-cn': {
        id: 'siliconflow-cn', displayName: 'SiliconFlow', credential: 'SILICONFLOW_CN_SESSION_COOKIE', currency: 'CNY',
        platformBalance: function () { return fetchSiliconflowCnBalance(); },
      },
      typesafe: {
        id: 'typesafe', displayName: 'TypeSafe', credential: 'TYPESAFE_SESSION_COOKIE', currency: 'USD',
        platformBalance: function () { return fetchTypesafeBalance(); },
      },
      lovable: {
        id: 'lovable', displayName: 'Lovable', credential: 'LOVABLE_API_KEY',
        platformBalance: function () { return fetchLovableBalance(); },
      },
      rightcode: {
        id: 'rightcode', displayName: 'RightCode', credential: 'RIGHTCODE_API_KEY', currency: 'USD',
        platformBalance: function () { return fetchRightcodeBalance(); },
      },
      aicodemirror: {
        id: 'aicodemirror', displayName: 'AICodeMirror', credential: 'AICODEMIRROR_SESSION_COOKIE', currency: 'CNY',
        platformBalance: function () { return fetchAicodemirrorBalance(); },
      },
      siliconflow: {
        id: 'siliconflow', displayName: 'SiliconFlow', credential: 'SILICONFLOW_SESSION_COOKIE', currency: 'USD',
        platformBalance: function () { return fetchSiliconflowBalance(); },
      },
      doubao: {
        id: 'doubao', displayName: 'Doubao', credential: 'DOUBAO_ACCESS_KEY', currency: 'CNY',
        platformBalance: function () { return fetchDoubaoBalance(); },
      },
      'huaweicloud-maas': {
        id: 'huaweicloud-maas', displayName: 'Huawei Cloud MaaS', credential: 'HUAWEICLOUD_ACCESS_KEY', currency: 'CNY',
        platformBalance: function () { return fetchHuaweiCloudBalance(); },
      },
      ucloud: {
        id: 'ucloud', displayName: 'UCloud', credential: 'UCLOUD_PUBLIC_KEY', currency: 'CNY',
        platformBalance: function () { return fetchUcloudBalance(); },
      },
      '302ai': {
        id: '302ai', displayName: '302.AI', credential: 'AI302_REFRESH_TOKEN', currency: 'USD',
        platformBalance: function () { return fetchAi302Balance(); },
      },
      streamlake: {
        id: 'streamlake', displayName: 'StreamLake', credential: 'STREAMLAKE_SESSION_COOKIE', currency: 'USD',
        platformBalance: function () { return fetchStreamlakeBalance(); },
      },
      'youdao-zhiyun': {
        id: 'youdao-zhiyun', displayName: 'Youdao Zhiyun', credential: 'YOUDAO_SESSION_COOKIE', currency: 'CNY',
        platformBalance: function () { return fetchYoudaoBalance(); },
      },
      'ant-ling': {
        id: 'ant-ling', displayName: 'Ant Ling', credential: 'ANTLING_SESSION_COOKIE', currency: 'CNY',
        platformBalance: function () { return fetchAntLingBalance(); },
      },
      cerebras: {
        id: 'cerebras', displayName: 'Cerebras', credential: 'CEREBRAS_SESSION_COOKIE', currency: 'USD',
        platformBalance: function () { return fetchCerebrasBalance(); },
      },
      // Atlas Cloud 账户余额（官方 Billing Public API）：模型 API Key 以
      // Bearer 只发往 api.atlascloud.ai、不存储。显示账户余额，Coding Plan
      // 点数是独立额度、不在余额内（官方无只读点数接口，不编造）。
      // atlas-cloud 别名经 PROVIDER_IDENTITY 归到同一账户键 atlascloud。
      atlascloud: {
        id: 'atlascloud', displayName: 'Atlas Cloud', credential: 'ATLASCLOUD_API_KEY', currency: 'USD',
        balanceAPI: 'https://api.atlascloud.ai/public/v1/balance',
        estimate: false,
        parseBalance: parseAtlasCloudBalance,
      },
    };

    // 自定义 provider 的 Key：先试常见凭据名（DSH 凭据存储与同名环境变量），再读宿主为该 provider 存的
    // 凭据记录 llm-pi-ai/<providerId>（api-key 记录的 key 字段）。只读，不写。
    async function resolveProviderApiKey(providerId, names) {
      const named = await resolveProviderKey(names);
      if (named) return named;
      try {
        if (typeof ctx.credentials.readRecord !== 'function') return null;
        const record = await ctx.credentials.readRecord('llm-pi-ai/' + providerId);
        if (!record || typeof record !== 'object') return null;
        if (record.kind === 'api-key' && typeof record.key === 'string' && record.key.length > 0) return record.key;
        return null;
      } catch (err) { return null; }
    }
    function balanceNoKey(credential) {
      return { error: { kind: 'no-key', code: 'balance.not-configured', params: { credential: credential }, message: t('error.balance.not-configured', { credential: credential }) } };
    }
    function balanceHttpError(status) {
      return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: status }), params: { status: status } } };
    }
    function balanceParseError() {
      return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
    }
    // 有符号金额（余额可能为负，如 Cubence 欠费、Radius available 可为负）；非有限数返回 null
    function parseSignedAmount(value) {
      if (typeof value === 'number') return Number.isFinite(value) ? value : null;
      if (typeof value !== 'string' || !/^-?\d+(\.\d+)?$/.test(value.trim())) return null;
      const n = Number(value);
      return Number.isFinite(n) ? n : null;
    }
    function round2(n) { return Math.round(n * 100) / 100; }
    async function getJsonWithKey(url, key, extraHeaders) {
      const res = await fetch(url, {
        headers: Object.assign({ Authorization: 'Bearer ' + key, Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' }, extraHeaders || {}),
        signal: timeoutSignal(HTTP_TIMEOUT_MS),
      });
      if (!res.ok) return balanceHttpError(res.status);
      return { body: await res.json() };
    }
    // PPIO：官方 GET /openapi/v1/billing/balance/detail，availableBalance 单位 1/10000 元
    async function fetchPpioBalance() {
      const key = await resolveProviderApiKey('ppio', ['PPIO_API_KEY']);
      if (!key) return balanceNoKey('PPIO_API_KEY');
      try {
        const r = await getJsonWithKey('https://api.ppio.com/openapi/v1/billing/balance/detail', key);
        if (r.error) return r;
        const raw = parseSignedAmount(r.body && r.body.availableBalance);
        if (raw == null) return balanceParseError();
        return { data: { currency: 'CNY', total: Math.round(raw / 100) / 100 } };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    // Venice：官方 GET /api/v1/api_keys/rate_limits，任何 Key 都能读自己的余额；显示 USD，DIEM 与赠送额度放悬停
    async function fetchVeniceBalance() {
      const key = await resolveProviderApiKey('venice', ['VENICE_API_KEY']);
      if (!key) return balanceNoKey('VENICE_API_KEY');
      try {
        const r = await getJsonWithKey('https://api.venice.ai/api/v1/api_keys/rate_limits', key);
        if (r.error) return r;
        const bal = r.body && r.body.data && r.body.data.balances;
        const usd = parseSignedAmount(bal && bal.USD);
        if (usd == null) return balanceParseError();
        const diem = parseSignedAmount(bal.DIEM);
        const bundled = parseSignedAmount(bal.BUNDLED_CREDITS);
        return { data: { currency: 'USD', total: round2(usd), diem: diem, bundledCredits: bundled } };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    // Cubence：官方文档「Query balance and quota through the API」，normal_balance.amount_dollar 为美元账户余额
    async function fetchCubenceBalance() {
      const key = await resolveProviderApiKey('cubence', ['CUBENCE_API_KEY']);
      if (!key) return balanceNoKey('CUBENCE_API_KEY');
      try {
        const r = await getJsonWithKey('https://cubence.ai/api/v1/user/subscription-info', key);
        if (r.error) return r;
        const usd = parseSignedAmount(r.body && r.body.normal_balance && r.body.normal_balance.amount_dollar);
        if (usd == null) return balanceParseError();
        return { data: { currency: 'USD', total: round2(usd) } };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    // Radius：官方 OpenAPI，Key 绑定一个组织；先列组织取 selected 的 id，再读 balance.available（美元）
    async function fetchRadiusBalance() {
      const key = await resolveProviderApiKey('radius', ['RADIUS_API_KEY']);
      if (!key) return balanceNoKey('RADIUS_API_KEY');
      try {
        const orgs = await getJsonWithKey('https://radius.pi.dev/v1/organizations', key);
        if (orgs.error) return orgs;
        const list = orgs.body && Array.isArray(orgs.body.organizations) ? orgs.body.organizations : null;
        if (!list) return balanceParseError();
        const org = list.filter(function (o) { return o && o.selected === true && typeof o.id === 'string'; })[0]
          || (list.length === 1 && list[0] && typeof list[0].id === 'string' ? list[0] : null);
        if (!org) return balanceParseError();
        const r = await getJsonWithKey('https://radius.pi.dev/v1/organizations/' + encodeURIComponent(org.id) + '/billing/balance', key);
        if (r.error) return r;
        const avail = r.body && r.body.currency === 'USD' && r.body.balance ? parseSignedAmount(r.body.balance.available) : null;
        if (avail == null) return balanceParseError();
        return { data: { currency: 'USD', total: round2(avail) } };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    // YesCode：官方安装脚本用同一把推理 Key 读余额。组织 Key 先走 /team/stats/spending 的 daily_remaining，
    // 其余 Key 走 /user/balance 的 balance。脚本按美元打印这两个数。
    async function fetchYesCodeBalance() {
      const key = await resolveProviderApiKey('yescode', ['YESCODE_API_KEY']);
      if (!key) return balanceNoKey('YESCODE_API_KEY');
      try {
        const team = await fetch('https://co.yes.vg/api/v1/team/stats/spending', {
          headers: { 'X-API-Key': key, Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (team.ok) {
          const body = await team.json();
          const daily = parseSignedAmount(body && body.daily_remaining);
          if (daily == null) return balanceParseError();
          return { data: { currency: 'USD', total: round2(daily) } };
        }
        if (team.status !== 401 && team.status !== 403) return balanceHttpError(team.status);
        const res = await fetch('https://co.yes.vg/api/v1/user/balance', {
          headers: { 'X-API-Key': key, Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (!res.ok) return balanceHttpError(res.status);
        const body = await res.json();
        const bal = parseSignedAmount(body && body.balance);
        if (bal == null) return balanceParseError();
        return { data: { currency: 'USD', total: round2(bal) } };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    // Kilo：官方客户端 GET /api/profile/balance，界面按美元显示。有选中组织时带组织头，读团队余额。
    async function fetchKiloBalance() {
      const key = await resolveProviderApiKey('kilo', ['KILO_API_KEY', 'KILOCODE_API_KEY']);
      if (!key) return balanceNoKey('KILO_API_KEY');
      try {
        let org = null;
        const profile = await getJsonWithKey('https://api.kilo.ai/api/profile', key);
        if (profile.error && profile.error.kind === 'http' && profile.error.params && (profile.error.params.status === 401 || profile.error.params.status === 403)) return profile;
        if (!profile.error && profile.body) {
          const orgs = Array.isArray(profile.body.organizations) ? profile.body.organizations : [];
          const selected = profile.body.selectedOrganizationId;
          if (typeof selected === 'string' && orgs.some(function (o) { return o && o.id === selected; })) org = selected;
          else if (profile.body.hasPersonalAccount === false && orgs[0] && typeof orgs[0].id === 'string') org = orgs[0].id;
        }
        const extra = org ? { 'x-kilocode-organizationid': org } : null;
        const r = await getJsonWithKey('https://api.kilo.ai/api/profile/balance', key, extra);
        if (r.error) return r;
        const bal = parseSignedAmount(r.body && r.body.balance);
        if (bal == null) return balanceParseError();
        return { data: { currency: 'USD', total: round2(bal) } };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    // ModelScope：官方 OpenAPI GET /openapi/v1/magicubes/balance，available_balance 单位是魔粒，不是人民币。
    async function fetchModelScopeBalance() {
      const key = await resolveProviderApiKey('modelscope', ['MODELSCOPE_API_KEY', 'MODELSCOPE_SDK_TOKEN']);
      if (!key) return balanceNoKey('MODELSCOPE_API_KEY');
      try {
        const r = await getJsonWithKey('https://modelscope.cn/openapi/v1/magicubes/balance', key);
        if (r.error) return r;
        if (!r.body || r.body.success !== true) return balanceParseError();
        const avail = parseSignedAmount(r.body.data && r.body.data.available_balance);
        if (avail == null) return balanceParseError();
        return { data: { total: avail, unit: '魔粒' } };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    // Amp：官方 CLI 的 amp usage 调 POST https://ampcode.com/api/internal，method userDisplayBalanceInfo。
    // 返回的是一段展示文本，不是结构化余额。只认带美元金额的行；只有百分比、没有金额时不编数字。
    function parseAmpDisplayText(text) {
      if (typeof text !== 'string' || text.length === 0) return null;
      const credits = text.match(/Individual credits:\s*\$([0-9]+(?:\.[0-9]+)?)\s*remaining/i);
      if (credits) {
        const total = parseSignedAmount(credits[1]);
        if (total != null) return { currency: 'USD', total: round2(total) };
      }
      const workspace = text.match(/Workspace [^:\n]{1,80}:\s*\$([0-9]+(?:\.[0-9]+)?)\s*remaining/i);
      if (workspace) {
        const total = parseSignedAmount(workspace[1]);
        if (total != null) return { currency: 'USD', total: round2(total) };
      }
      const free = text.match(/Amp Free:\s*\$([0-9]+(?:\.[0-9]+)?)\s*\/\s*\$[0-9]+(?:\.[0-9]+)?\s*remaining/i);
      if (free) {
        const total = parseSignedAmount(free[1]);
        if (total != null) return { currency: 'USD', total: round2(total) };
      }
      return null;
    }
    async function fetchAmpBalance() {
      const key = await resolveProviderApiKey('amp', ['AMP_API_KEY']);
      if (!key) return balanceNoKey('AMP_API_KEY');
      try {
        const res = await fetch('https://ampcode.com/api/internal', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + key, Accept: 'application/json', 'Content-Type': 'application/json', 'Cache-Control': 'no-cache, no-store' },
          body: JSON.stringify({ method: 'userDisplayBalanceInfo', params: {} }),
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (!res.ok) return balanceHttpError(res.status);
        const body = await res.json();
        const text = body && typeof body.displayText === 'string' ? body.displayText
          : (body && body.result && typeof body.result.displayText === 'string' ? body.result.displayText : null);
        const parsed = parseAmpDisplayText(text);
        if (!parsed) return balanceParseError();
        return { data: parsed };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    // 讯飞星辰：官方 CLI `xfyun maas account balance` 用 CLI 令牌 GET
    // https://maas.xfyun.cn/api/v1/gpt-finetune/cli/v1/maas/balance。
    // 上游金额单位是分，CLI 除以 100 得到元。推理 Key 读不了这个接口。
    async function fetchXfyunBalance() {
      const key = await resolveProviderKey(['XFYUN_CLI_TOKEN']);
      if (!key) return balanceNoKey('XFYUN_CLI_TOKEN');
      try {
        const res = await fetch('https://maas.xfyun.cn/api/v1/gpt-finetune/cli/v1/maas/balance', {
          headers: { Authorization: 'Bearer ' + key, Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        if (!res.ok) return balanceHttpError(res.status);
        const body = await res.json();
        if (!body || body.code !== 0 || body.failed !== false || body.succeed !== true || !body.data) return balanceParseError();
        const fen = parseSignedAmount(body.data.balance);
        if (fen == null) return balanceParseError();
        return { data: { currency: 'CNY', total: round2(fen / 100) } };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }

    // ---------- 配置（内存态） ----------
    // v1.9.0 PR2：settings.json 启动加载进内存缓存；infoDensity 改为落盘持久（修复重启即丢）
    let fieldSettings = loadSettingsFromDisk();
    let settingsConfigVersion = 0; // configVersion：每次设置变更 +1，客户端据此识别新配置
    function settingsPayload(persistError) {
      return {
        version: fieldSettings.version,
        infoDensity: config.infoDensity,
        fields: shallowSettingsCopy(fieldSettings.fields),
        colors: shallowSettingsCopy(fieldSettings.colors),
        timeZones: { ...fieldSettings.timeZones },
        customText: fieldSettings.customText,
        quotaDisplayMode: fieldSettings.quotaDisplayMode,
        displayCurrency: fieldSettings.displayCurrency,
        // 价目目录验证状态（pricing-watch）：设置页价目行据此显示最后验证时间 / stale 警告。
        pricingCatalog: pricingCatalogStatus(),
        configVersion: settingsConfigVersion,
        persisted: persistError == null,
        // warning 是 { code, message }（或 null）：客户端优先按 code 取文案，跨语言稳定。
        warning: persistError,
      };
    }
    function persistSettings() {
      // 落盘失败不阻断内存态生效（本会话内一致），但显式 warn 并把结果带回客户端
      try {
        writeFileAtomic(SETTINGS_FILE, JSON.stringify(fieldSettings), t);
        return null;
      } catch (err) {
        // 稳定 code + 文案一起回传：客户端按 code 取当前语言的文案（字典缺失才退回这里这句）。
        const failure = { code: 'settings.save-failed', message: t('error.settings.save-failed', { value: String((err && err.message) || err) }) };
        console.warn('[dsh-bottom-info-bar] ' + failure.message);
        return failure;
      }
    }
    let config = {
      infoDensity: fieldSettings.infoDensity, // 'full' 完整 | 'compact' 简洁（v1.9 起落盘持久）
      alertThreshold: ALERT_THRESHOLD,
    };

    // ---------- 余额快照（60s 定时刷新；失败保留上次快照） ----------
    let balances = Object.create(null); // { [providerId]: { data, fetchedAt, error } }
    const BALANCE_CLIENT_ACTIVITY_MS = 90 * 1000; // 客户端每 30s 拉取；停止使用后不再后台轮询该账户
    const balanceRequestedAt = Object.create(null); // { [providerId]: last client request ms }

    // v1.6：记录归属账户（用于花费分账）；null 表示"无主记录"，不参与任何账户汇总
    function recordAccount(r) {
      return accountForProvider(r.provider);
    }

    const balanceSeq = Object.create(null); // 每 provider 刷新序号：仅最新一次请求可写入快照，防慢请求覆盖新数据
    const balanceInFlight = Object.create(null); // 普通周期刷新并发去重；force 刷新可主动 supersede 旧请求

    function markBalanceRequested(pid, nowMs) {
      if (!pid || !Object.hasOwn(PROVIDERS, pid)) return false;
      const now = typeof nowMs === 'number' ? nowMs : Date.now();
      const previous = balanceRequestedAt[pid];
      balanceRequestedAt[pid] = now;
      return typeof previous !== 'number' || now - previous > BALANCE_CLIENT_ACTIVITY_MS;
    }

    function freshBalanceURL(endpoint) {
      try {
        const url = new URL(endpoint);
        // API 余额是易变数据，给可能存在的中间缓存一个明确的请求代次；不携带任何凭据。
        url.searchParams.set('_dsh_refresh', String(Date.now()));
        return url.toString();
      } catch (err) {
        return endpoint;
      }
    }

    // 取余额有且只有两种互斥方式，判定只写在这一处（refreshProviderBalance 只负责分发）：
    //   platform  宿主账号服务：既没有凭据也没有 HTTP（桌面端内置账号）
    //   http      凭据 + HTTP：本文件里最常规的一路
    function balanceSourceKind(prov) {
      if (typeof prov.platformBalance === 'function') return 'platform';
      return 'http';
    }

    function refreshProviderBalance(pid, force) {
      const prov = PROVIDERS[pid];
      if (!prov) return Promise.resolve();
      // 定时器可能与首屏请求重叠：普通刷新复用在途请求，避免无意义的重复 API 调用。
      // force 只用于用户打开/刷新页面或主动切换 provider，必须允许它重新取最新值。
      if (!force && balanceInFlight[pid]) return balanceInFlight[pid];
      const seq = (balanceSeq[pid] || 0) + 1;
      balanceSeq[pid] = seq;
      const source = balanceSourceKind(prov);
      // 返回本次刷新 Promise：强制刷新路径（客户端打开页面）需等待最新结果落快照后再返回
      const task = (async function () {
        if (source === 'platform') {
          // 平台账号路（见 fetchDeepSeekAccountBalance）：失败一律保留旧 data/fetchedAt，只换 error。
          let result = null;
          try {
            result = await prov.platformBalance();
          } catch (err) {
            result = { error: { kind: 'exception', message: String((err && err.message) || err) } };
          }
          if (balanceSeq[pid] !== seq) return
          if (result && result.error) {
            const annotated = annotateSubscriptionNoKey(pid, result);
            balances[pid] = { data: balances[pid] && balances[pid].data, fetchedAt: balances[pid] && balances[pid].fetchedAt, error: annotated.error };
            return;
          }
          balances[pid] = { data: (result && result.data) || null, fetchedAt: Date.now(), error: null };
          return;
        }
        let cred = null;
        try {
          cred = await ctx.credentials.resolve(prov.credential);
        } catch (err) {
          // 与下方 http/parse/exception 分支一致：失败保留旧 data/fetchedAt，仅换 error；seq guard 防慢请求覆盖新快照
          if (balanceSeq[pid] === seq) balances[pid] = { data: balances[pid] && balances[pid].data, fetchedAt: balances[pid] && balances[pid].fetchedAt, error: { kind: 'credentials', code: 'balance.credentials', message: t('error.balance.credentials') } };
          return;
        }
        if (!cred || !cred.value) {
          // no-key 同样保留旧快照：一次瞬断/未配置不把好数据清空（客户端据 error 显示配置引导/警示）
          if (balanceSeq[pid] === seq) balances[pid] = { data: balances[pid] && balances[pid].data, fetchedAt: balances[pid] && balances[pid].fetchedAt, error: { kind: 'no-key', code: 'balance.not-configured', params: { credential: prov.credential }, message: t('error.balance.not-configured', { credential: prov.credential }) } };
          return;
        }
        try {
          // API Key 经 HTTP 头传递，不进子进程命令行（避免 ps 可见 / shell 注入）
          const res = await fetch(freshBalanceURL(prov.balanceAPI), {
            headers: {
              Authorization: 'Bearer ' + cred.value,
              'Cache-Control': 'no-cache, no-store',
              Pragma: 'no-cache',
            },
            signal: timeoutSignal(HTTP_TIMEOUT_MS),
          });
          if (!res.ok) {
            if (balanceSeq[pid] === seq) balances[pid] = { data: balances[pid] && balances[pid].data, fetchedAt: balances[pid] && balances[pid].fetchedAt, error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }) } };
            return;
          }
          const body = await res.json();
          const parsed = prov.parseBalance(body);
          if (!parsed) {
            if (balanceSeq[pid] === seq) balances[pid] = { data: balances[pid] && balances[pid].data, fetchedAt: balances[pid] && balances[pid].fetchedAt, error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
            return;
          }
          if (balanceSeq[pid] === seq) balances[pid] = { data: parsed, fetchedAt: Date.now(), error: null };
        } catch (err) {
          if (balanceSeq[pid] === seq) balances[pid] = { data: balances[pid] && balances[pid].data, fetchedAt: balances[pid] && balances[pid].fetchedAt, error: { kind: 'exception', message: String((err && err.message) || err) } };
        }
      })();
      balanceInFlight[pid] = task;
      task.then(function () {
        if (balanceInFlight[pid] === task) balanceInFlight[pid] = null;
      }, function () {
        if (balanceInFlight[pid] === task) balanceInFlight[pid] = null;
      });
      return task;
    }

    function refreshAllBalances() {
      const now = Date.now();
      for (const pid of Object.keys(balanceRequestedAt)) {
        if (now - balanceRequestedAt[pid] > BALANCE_CLIENT_ACTIVITY_MS) {
          delete balanceRequestedAt[pid];
          continue;
        }
        refreshProviderBalance(pid, false);
      }
    }

    // ---------- 订阅额度快照（复用余额模式：周期刷新 / 失败保留旧快照 / seq 防旧覆盖） ----------
    const subscriptionSourceProvider = Object.create(null); // { [sourceKey]: providerId }——记住请求该源时的 provider（zai 系按 provider 路由 host/凭据），供引擎路由参数用
    // 快照状态（snapshots/seq/inFlight/requested/lastFailAt）收进下面的两个引擎实例，不再各写一套。

    // FR-8 / D7：Codex / ChatGPT 订阅卡（两条通道，按宿主能力选择；Issue #274）
    // ① 宿主有引擎侧 appAuth 服务（DSH Go / 安卓 App）：授权与额度都在宿主手里，优先用它的
    //    usage('openai-codex')。桌面老宿主没有这个服务，回调不触发 → ② 逐字节保持原逻辑。
    // ② 桌面文件通道：只读 ~/.codex/auth.json 的 id_token，本地解码 JWT claims
    //    (chatgpt_plan_type / subscription_active_until) → 套餐名与到期日（无额度窗口）。
    // 为什么 appAuth 优先：安卓 proot 里根本没有 ~/.codex/auth.json（授权写在 DSH credentials），
    // 文件通道在那边只会得到 no-key；反过来，appAuth 报未登录/不可用时仍先试文件通道，
    // 取到数据就用文件的数据——桌面已有的显示不因为多出一个服务而退化。
    // appAuth 是可选服务：用 ctx.inject 声明式获取（服务缺席时回调不触发、不抛错；
    // 严禁裸写 ctx.appAuth —— cordis 4 的 Context 是 Proxy，读未声明属性会抛 without inject），
    // 再用 ctx.get 兜底探测一次（inject 回调可能晚于 apply 才触发）。
    let appAuthService = null
    try {
      if (typeof ctx.inject === 'function') {
        ctx.inject(['appAuth'], function (authCtx) {
          const service = authCtx.appAuth
          appAuthService = service && typeof service.usage === 'function' ? service : null
          return function () { appAuthService = null }
        })
      }
    } catch (err) { /* 老宿主没有动态 inject：只走下面的 ctx.get 兜底 */ }

    function appAuthServiceForQuota() {
      if (appAuthService) return appAuthService
      try {
        if (typeof ctx.get === 'function') {
          const service = ctx.get('appAuth')
          if (service && typeof service.usage === 'function') return service
        }
      } catch (err) { /* 没有该服务 → 桌面文件通道 */ }
      return null
    }

    // appAuth 通道 → { data } | { error } | null（null = 宿主没有该服务，交给文件通道）
    const appAuthUsageCache = { at: 0, data: null }
    async function fetchCodexUsageViaAppAuth() {
      const service = appAuthServiceForQuota()
      if (!service) return null
      const now = Date.now()
      if (appAuthUsageCache.data && now - appAuthUsageCache.at < APP_AUTH_USAGE_CACHE_MS) {
        return { data: appAuthUsageCache.data }
      }
      let raw = null
      try {
        raw = await service.usage(APP_AUTH_CODEX_PROVIDER)
      } catch (err) {
        // 服务存在但调用失败（旧 bridge 没有 usage / 服务内部异常）→ 退回桌面文件通道；
        // 这条降级路径保证「有 appAuth 但不可用」的宿主不把信息栏打挂。
        return null
      }
      const parsed = parseAppAuthCodexUsage(raw, windowLabels)
      if (parsed.status === 'ok' && parsed.windows.length > 0) {
        const data = { provider: 'codex', plan: parsed.plan, planType: parsed.planType, expiryAt: null, windows: parsed.windows }
        appAuthUsageCache.at = now
        appAuthUsageCache.data = data
        return { data: data }
      }
      // 撞上 bridge 的 10 秒节流（短时间内第二次刷新）→ 沿用 2 分钟内的成功快照，
      // 不把一次节流显示成「刷新失败」。
      if (parsed.status === 'unavailable' && parsed.reason === 'rate_limited'
        && appAuthUsageCache.data && now - appAuthUsageCache.at < APP_AUTH_RATE_LIMIT_FALLBACK_MS) {
        return { data: appAuthUsageCache.data }
      }
      return { error: appAuthCodexError(parsed) }
    }

    // appAuth 状态/原因 → 插件错误对象（code 稳定，文案在 error.subscription.app-auth-*）。
    // unsupported 与 unavailable 给出各自的 kind/code，客户端能显示原因而不是笼统的「刷新失败」。
    function appAuthCodexError(parsed) {
      const reason = parsed && parsed.reason
      const params = reason ? { reason: reason } : undefined
      if (parsed && parsed.status === 'not_signed_in') {
        return { kind: 'no-key', code: 'subscription.app-auth-not-signed-in', message: t('error.subscription.app-auth-not-signed-in') }
      }
      if (parsed && parsed.status === 'unsupported') {
        return { kind: 'unsupported', code: 'subscription.app-auth-unsupported', message: t('error.subscription.app-auth-unsupported'), params: params }
      }
      if (reason === 'expired' || reason === 'auth_required') {
        return { kind: 'auth', code: 'subscription.app-auth-expired', message: t('error.subscription.app-auth-expired'), params: params }
      }
      if (reason === 'permission_denied') {
        return { kind: 'auth', code: 'subscription.app-auth-denied', message: t('error.subscription.app-auth-denied'), params: params }
      }
      if (reason === 'network') {
        return { kind: 'timeout', code: 'subscription.app-auth-network', message: t('error.subscription.app-auth-network'), params: params }
      }
      if (reason === 'rate_limited') {
        return { kind: 'http', code: 'subscription.app-auth-rate-limited', message: t('error.subscription.app-auth-rate-limited'), params: params }
      }
      // invalid_response / 未知原因 / ok 但零窗口：明确标成 unavailable，不再伪装成普通请求失败
      return { kind: 'unavailable', code: 'subscription.app-auth-unavailable', message: t('error.subscription.app-auth-unavailable'), params: params }
    }

    // 桌面文件通道（v1.7 原行为，逐字节保持不变）
    // 只读令牌：令牌由独立插件 dsh-chatgpt-sub 维护，本插件不续期、不写回、不注入凭据；
    // 读 tokens.id_token 本地解码 JWT claims（chatgpt_plan_type / subscription_active_until）→ 真实套餐名与到期日。
    // 解码/字段缺失 → 静默降级（不显式报错、不访问远程订阅接口）；
    // 令牌缺失 → no-key（客户端显示"未绑定"引导）。
    function fetchCodexUsageFromFile() {
      const read = readCodexAuthFile(CODEX_AUTH_FILE);
      if (!read.ok) {
        return { error: { kind: 'no-key', code: 'subscription.not-connected', message: t('error.subscription.not-connected') } };
      }
      const tokens = read.auth && read.auth.tokens;
      const idToken = tokens && typeof tokens.id_token === 'string' && tokens.id_token.length > 0 ? tokens.id_token : null;
      if (!idToken) {
        return { error: { kind: 'no-key', code: 'subscription.credentials-missing', message: t('error.subscription.credentials-missing') } };
      }
      let parsed = null;
      try { parsed = parseCodexJwt(idToken); } catch (err) { /* 解码异常 → 静默降级 */ }
      if (!parsed) {
        // 静默降级：纯本地解析失败/字段缺失 → 返回无额度数据（非错误），客户端只显示服务名+模型，不打扰
        return { data: { provider: 'codex', plan: null, planType: null, expiryAt: null, windows: [] } };
      }
      const plan = parsed.planType ? planDisplayName(parsed.planType) : null;
      return { data: { provider: 'codex', plan: plan, planType: parsed.planType, expiryAt: parsed.expiryMs, windows: [] } };
    }

    // SIWC 会话通道：dsh-chatgpt-sub 0.9+ 把官方 Sign in with ChatGPT 会话存在
    // DSH 凭据库（chatgpt-sub/session）。它没有 ~/.codex/auth.json 时，套餐与有效期
    // 从这里读；旧版 Codex 文件仍保留为第三兜底。
    async function fetchCodexUsageFromSession() {
      try {
        if (!ctx.credentials || typeof ctx.credentials.readRecord !== 'function') return null;
        const record = await ctx.credentials.readRecord('chatgpt-sub/session');
        const payload = record && record.kind === 'grant' ? record.payload : null;
        if (!payload || typeof payload !== 'object' || payload.version !== 1) return null;
        const idToken = typeof payload.idToken === 'string' && payload.idToken.length > 0 ? payload.idToken : null;
        let parsed = null;
        if (idToken) {
          try { parsed = parseCodexJwt(idToken); } catch (err) { /* 只用会话里的字段 */ }
        }
        const planType = (parsed && parsed.planType) || (typeof payload.plan === 'string' && payload.plan.length > 0 ? payload.plan : null);
        const expiryAt = (parsed && parsed.expiryMs) || (typeof payload.expiresAt === 'number' ? payload.expiresAt : null);
        return { data: { provider: 'codex', plan: planType ? planDisplayName(planType) : null, planType: planType, expiryAt: expiryAt, windows: [] } };
      } catch (err) {
        return null;
      }
    }

    // Codex 后端额度通道：需要本机 ~/.codex/auth.json（Codex CLI / 旧版插件留下的登录）。
    // SIWC 的 token 被官方明确拒绝在 ChatGPT 用量端点之外，所以这是当前唯一能拿到
    // 5 小时 / 每周 / 月度窗口百分比的路径。文件不存在或过期时返回 null，退回套餐/有效期。
    async function fetchCodexUsageFromWham() {
      const read = readCodexAuthFile(CODEX_AUTH_FILE);
      if (!read.ok) return null;
      const tokens = read.auth && read.auth.tokens;
      const access = tokens && typeof tokens.access_token === 'string' && tokens.access_token.length > 0 ? tokens.access_token : null;
      if (!access) return null;
      // 账号一致性：两边的 id_token 都能读到邮箱且不一致时，不拿另一个账号的额度冒充。
      try {
        if (ctx.credentials && typeof ctx.credentials.readRecord === 'function') {
          const record = await ctx.credentials.readRecord('chatgpt-sub/session');
          const payload = record && record.kind === 'grant' ? record.payload : null;
          const nativeClaims = payload && typeof payload.idToken === 'string' ? decodeJwtPayload(payload.idToken) : null;
          const codexClaims = typeof tokens.id_token === 'string' ? decodeJwtPayload(tokens.id_token) : null;
          if (nativeClaims && codexClaims && typeof nativeClaims.email === 'string' && typeof codexClaims.email === 'string'
            && nativeClaims.email.toLowerCase() !== codexClaims.email.toLowerCase()) {
            return null;
          }
        }
      } catch (err) { /* 读不到会话就按纯 Codex 账号处理 */ }
      const headers = { Authorization: 'Bearer ' + access, Accept: 'application/json' };
      if (typeof tokens.account_id === 'string' && tokens.account_id.length > 0) headers['ChatGPT-Account-Id'] = tokens.account_id;
      try {
        const res = await fetch('https://chatgpt.com/backend-api/wham/usage', { headers: headers, signal: timeoutSignal(HTTP_TIMEOUT_MS) });
        if (!res.ok) return null;
        const body = await res.json();
        const data = parseCodexWhamUsage(body, windowLabels);
        return data ? { data: data } : null;
      } catch (err) {
        return null;
      }
    }

    async function fetchCodexUsage() {
      // ① appAuth 优先：拿到额度窗口就用它（DSH Go 的唯一可用通道）
      const viaAppAuth = await fetchCodexUsageViaAppAuth();
      if (viaAppAuth && viaAppAuth.data) return viaAppAuth;
      // ② Codex 后端额度：桌面端唯一能拿到窗口百分比的通道
      const viaWham = await fetchCodexUsageFromWham();
      if (viaWham && viaWham.data) return viaWham;
      // ③ 新版 dsh-chatgpt-sub 的 SIWC 会话（没有 Codex 文件也能显示套餐与有效期）
      const fromSession = await fetchCodexUsageFromSession();
      if (fromSession && fromSession.data) return fromSession;
      // ③ 旧版桌面文件通道：取到数据就用文件的数据，不被 appAuth 的失败状态遮住
      const fromFile = fetchCodexUsageFromFile();
      if (fromFile && fromFile.data) return fromFile;
      // ③ 两条都失败：appAuth 存在时返回它的明确原因（「去 DSH App 授权」等），
      //    否则保持桌面原有的 no-key 文案，行为与旧版完全一致。
      if (viaAppAuth && viaAppAuth.error) return viaAppAuth;
      return fromFile;
    }

    // OpenCode Go key 解析：DSH credentials（OPENCODE_GO_API_KEY）→ opencode auth.json（opencode-go → opencode）。
    // 只有 dsh-opencode-go 源才追加试它的默认账号引用 OPENCODE_API_KEY：这个名字也可能是
    // 内置 opencode（Zen）的 key，内置源借用会拿错账号的 key 去查 Go 额度。
    async function resolveOpenCodeGoKey(includePluginRef) {
      const refs = includePluginRef ? ['OPENCODE_GO_API_KEY', 'OPENCODE_API_KEY'] : ['OPENCODE_GO_API_KEY'];
      for (const ref of refs) {
        try {
          const cred = await ctx.credentials.resolve(ref);
          if (cred && typeof cred.value === 'string' && cred.value.length > 0) return cred.value;
        } catch (err) { /* 该 ref 不存在 → 试下一个 */ }
      }
      for (const file of opencodeAuthFiles()) {
        try {
          const auth = JSON.parse(readFileSync(file, 'utf8'));
          for (const name of ['opencode-go', 'opencode']) {
            const entry = auth && auth[name];
            if (entry && typeof entry === 'object') {
              if (typeof entry.key === 'string' && entry.key.length > 0) return entry.key;
              if (typeof entry.apiKey === 'string' && entry.apiKey.length > 0) return entry.apiKey;
            }
          }
        } catch (err) { /* 该候选无文件/损坏 → 试下一个 */ }
      }
      return null;
    }

    // viaPluginService 只对 dsh-opencode-go 源为 true（见 constants 身份表分源说明）：
    // 内置 opencode-go / opencode 会话绝不读该插件的账号额度，也不借它的默认凭据引用。
    async function fetchOpenCodeGoUsage(viaPluginService) {
      if (viaPluginService) {
        // dsh-opencode-go 使用自己的账号引用（多账号是 DSH_OPENCODE_GO_ACCOUNT_*），
        // 并负责 baseURL/代理。优先问它注册的用量服务，这样切换账号后额度自动跟着变；
        // 服务不存在、读取失败/超时或没有可解析窗口时，继续走下面的凭据 / auth.json 回退。
        try {
          const service = ctx.get && typeof ctx.get === 'function' ? ctx.get('opencodeGoUsage') : null;
          if (service && typeof service.read === 'function') {
            // read() 没有自己的超时保证：挂死会让快照引擎的 inFlight 永不释放、
            // 之后所有刷新都被去重挡住。与 HTTP 路径同口径封顶（env 仅供测试缩短）。
            const envTimeout = Number(process.env.DSH_BOTTOM_INFO_BAR_OPENCODE_SERVICE_TIMEOUT_MS);
            const timeoutMs = Number.isFinite(envTimeout) && envTimeout > 0 ? envTimeout : HTTP_TIMEOUT_MS;
            let timer = null;
            const usage = await Promise.race([
              Promise.resolve().then(function () { return service.read(); }),
              new Promise(function (resolve, reject) {
                timer = setTimeout(function () { reject(new Error('opencodeGoUsage.read timeout')); }, timeoutMs);
              }),
            ]).finally(function () { if (timer) clearTimeout(timer); });
            // 服务实测返回 { rolling, weekly, monthly }；也兼容 HTTP 同款 { usage: {...} } 包裹。
            const wrapped = usage && typeof usage === 'object' && usage.usage && typeof usage.usage === 'object'
              ? usage : { usage: usage };
            const parsed = usage ? parseOpenCodeGoUsage(wrapped, windowLabels) : null;
            if (parsed && parsed.windows.length > 0) {
              return { data: { provider: 'opencode-go', plan: parsed.plan, windows: parsed.windows } };
            }
          }
        } catch (err) { /* 服务不可用/读取失败/超时/无账号 → 回退到原有凭据 + HTTP */ }
      }
      const key = await resolveOpenCodeGoKey(viaPluginService);
      if (!key) {
        return { error: { kind: 'no-key', code: 'subscription.opencode-not-configured', message: t('error.subscription.opencode-not-configured') } };
      }
      try {
        const res = await fetch('https://opencode.ai/zen/go/v1/usage', {
          headers: { Authorization: 'Bearer ' + key },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }) } };
        const body = await res.json();
        const parsed = parseOpenCodeGoUsage(body, windowLabels);
        if (!parsed) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        // 成功但零窗口 = 上游 schema 漂移或状态全不认识。按失败处理，让 merge 保留上一份
        // 好快照；否则空窗口会以「成功」覆盖旧数据，整组额度静默消失（与智谱 Issue #85 同一先例）。
        if (parsed.windows.length === 0) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        return { data: { provider: 'opencode-go', plan: parsed.plan, windows: parsed.windows } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    // Command Code 凭据：DSH 设置中的标准名 → Provider API 文档兼容名 → 进程环境 → CLI 登录文件。
    // ~/.commandcode/auth.json 只读 apiKey，绝不写回或把密钥放进错误信息。
    async function resolveCommandCodeKey() {
      const configured = await resolveWithFallback(['COMMAND_CODE_API_KEY', 'CMD_API_KEY'])
      if (configured) return configured
      for (const name of ['COMMAND_CODE_API_KEY', 'CMD_API_KEY']) {
        if (typeof process.env[name] === 'string' && process.env[name].length > 0) return process.env[name]
      }
      try {
        const auth = JSON.parse(readFileSync(COMMAND_CODE_AUTH_FILE, 'utf8'))
        if (auth && typeof auth.apiKey === 'string' && auth.apiKey.length > 0) return auth.apiKey
      } catch (err) { /* 未配置或文件损坏 → 返回 no-key */ }
      return null
    }

    async function fetchCommandCodeJson(key, path) {
      try {
        const res = await fetch(COMMAND_CODE_API_BASE + path, {
          headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        })
        if (!res.ok) {
          return { error: {
            kind: res.status === 401 ? 'auth' : 'http',
            code: res.status === 401 ? 'subscription.commandcode-auth-failed' : 'request.http',
            message: res.status === 401
              ? t('error.subscription.commandcode-auth-failed')
              : t('error.request.http', { status: res.status }),
          } }
        }
        let body
        try {
          body = await res.json()
        } catch (err) {
          return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } }
        }
        return { body: body }
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } }
      }
    }

    function commandCodeOrgId(body) {
      const payload = commandCodePayload(body)
      if (!payload) return null
      if (payload.org && typeof payload.org.id === 'string' && payload.org.id.length > 0) return payload.org.id
      if (payload.user && typeof payload.user.orgId === 'string' && payload.user.orgId.length > 0) return payload.user.orgId
      return typeof payload.orgId === 'string' && payload.orgId.length > 0 ? payload.orgId : null
    }

    async function fetchCommandCodeUsage() {
      const key = await resolveCommandCodeKey()
      if (!key) return { error: { kind: 'no-key', code: 'subscription.commandcode-not-configured', message: t('error.subscription.commandcode-not-configured') } }
      try {
        const whoami = await fetchCommandCodeJson(key, '/alpha/whoami?limits=1')
        if (whoami.error) return { error: whoami.error }
        const orgId = commandCodeOrgId(whoami.body)
        const suffix = orgId ? '?orgId=' + encodeURIComponent(orgId) : ''
        const results = await Promise.all([
          fetchCommandCodeJson(key, '/alpha/billing/credits' + suffix),
          fetchCommandCodeJson(key, '/alpha/billing/subscriptions' + suffix),
        ])
        const creditsResult = results[0]
        const subscriptionResult = results[1]
        if (creditsResult.error) return { error: creditsResult.error }
        const parsed = parseCommandCodeUsage(creditsResult.body, subscriptionResult.error ? null : subscriptionResult.body, windowLabels)
        if (!parsed) return { error: { kind: 'parse', code: 'subscription.commandcode-unrecognized', message: t('error.subscription.commandcode-unrecognized') } }
        return { data: Object.assign({ provider: 'command-code' }, parsed) }
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } }
      }
    }

    // OpenKodo 凭据：DSH 凭据 OPENKODO_API_KEY → 同名环境变量。只读复用推理 Key 查官方用量，
    // 不存 Key、不发往官方接口以外的任何地方，错误信息不含密钥。
    async function resolveOpenKodoKey() {
      const configured = await resolveWithFallback(['OPENKODO_API_KEY'])
      if (configured) return configured
      return typeof process.env.OPENKODO_API_KEY === 'string' && process.env.OPENKODO_API_KEY.length > 0
        ? process.env.OPENKODO_API_KEY : null
    }

    async function fetchOpenKodoUsage() {
      const key = await resolveOpenKodoKey()
      if (!key) return { error: { kind: 'no-key', code: 'subscription.openkodo-not-configured', message: t('error.subscription.openkodo-not-configured') } }
      try {
        const res = await fetch(OPENKODO_USAGE_URL, {
          headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        })
        if (res.status === 401 || res.status === 403) {
          return { error: { kind: 'auth', code: 'subscription.openkodo-auth-failed', message: t('error.subscription.openkodo-auth-failed') } }
        }
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }) } }
        let body
        try {
          body = await res.json()
        } catch (err) {
          return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } }
        }
        const parsed = parseOpenKodoUsage(body, windowLabels)
        if (!parsed) return { error: { kind: 'parse', code: 'subscription.openkodo-unrecognized', message: t('error.subscription.openkodo-unrecognized') } }
        // 认识响应但零窗口 = 账户没有生效套餐（钱包充值不经此接口暴露）：明确提示，不显示 0%。
        if (parsed.windows.length === 0) return { error: { kind: 'parse', code: 'subscription.openkodo-no-plan', message: t('error.subscription.openkodo-no-plan') } }
        return { data: { provider: 'openkodo', plan: parsed.plan, windows: parsed.windows } }
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } }
      }
    }

    // 火山方舟凭据：插件设置页「额度凭据」/ DSH 凭据 VOLC_ACCESS_KEY + VOLC_SECRET_KEY，
    // 环境变量同名及社区常用别名兜底。只发往火山官方 OpenAPI，不存储、不进错误信息。
    async function resolveVolcengineKeys() {
      const akNames = ['VOLC_ACCESS_KEY', 'VOLC_ACCESS_KEY_ID', 'VOLC_ARK_ACCESS_KEY_ID', 'DOUBAO_ACCESS_KEY']
      const skNames = ['VOLC_SECRET_KEY', 'VOLC_ACCESS_KEY_SECRET', 'VOLC_ARK_ACCESS_KEY_SECRET', 'DOUBAO_SECRET_KEY']
      let ak = await resolveWithFallback(akNames)
      let sk = await resolveWithFallback(skNames)
      if (!ak) { for (const n of akNames) { ak = processEnvValue(n); if (ak) break } }
      if (!sk) { for (const n of skNames) { sk = processEnvValue(n); if (sk) break } }
      return ak && sk ? { ak: ak, sk: sk } : null
    }

    // 单个套餐查询：plan='agent'|'coding'。返回 data / error 两态，error.kind 区分
    // no-key / auth / no-plan / parse / http / exception，auto 回落只认 no-plan。
    async function fetchVolcenginePlanUsage(plan) {
      const keys = await resolveVolcengineKeys()
      if (!keys) return { error: { kind: 'no-key', code: 'subscription.volcengine-not-configured', message: t('error.subscription.volcengine-not-configured') } }
      const action = plan === 'agent' ? 'GetAFPUsage' : 'GetCodingPlanUsage'
      try {
        const signed = volcengineSignedRequest(keys.ak, keys.sk, action, new Date())
        const res = await fetch(signed.url, {
          method: 'POST',
          headers: signed.headers,
          body: '',
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        })
        let body = null
        try { body = await res.json() } catch (err) { body = null }
        const apiError = volcengineResponseError(body)
        if (apiError && volcengineIsAuthError(apiError.code, res.status)) {
          return { error: { kind: 'auth', code: 'subscription.volcengine-auth-failed', message: t('error.subscription.volcengine-auth-failed') } }
        }
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }) } }
        if (apiError) {
          // 非鉴权业务错误（如未开通套餐）：按无套餐降级，不显示假 0%。
          return { error: { kind: 'no-plan', code: 'subscription.volcengine-no-plan', message: t('error.subscription.volcengine-no-plan') } }
        }
        if (!body) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } }
        const parsed = plan === 'agent'
          ? parseVolcengineAgentUsage(body, windowLabels)
          : parseVolcengineCodingUsage(body, windowLabels)
        if (!parsed) return { error: { kind: 'parse', code: 'subscription.volcengine-unrecognized', message: t('error.subscription.volcengine-unrecognized') } }
        if (parsed.windows.length === 0) {
          return { error: { kind: 'no-plan', code: 'subscription.volcengine-no-plan', message: t('error.subscription.volcengine-no-plan') } }
        }
        return { data: { provider: plan === 'agent' ? 'ark-agent-plan' : 'ark-coding-plan', plan: parsed.plan, windows: parsed.windows } }
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } }
      }
    }

    // 通用 volcengine-ark 不知订的哪套：先 Agent Plan，无套餐再 Coding Plan；
    // 鉴权失败/网络异常不回落（回落只会把真错误盖成另一套的错误）。
    async function fetchVolcengineAutoUsage() {
      const agent = await fetchVolcenginePlanUsage('agent')
      if (agent.data || !agent.error || agent.error.kind !== 'no-plan') return agent
      return fetchVolcenginePlanUsage('coding')
    }

    // ClinePass 凭据：DSH 凭据 CLINE_API_KEY / CLINEBOT_API_KEY → 同名环境变量。
    async function resolveClinePassKey() {
      const configured = await resolveWithFallback(['CLINE_API_KEY', 'CLINEBOT_API_KEY'])
      if (configured) return configured
      return processEnvValue('CLINE_API_KEY') || processEnvValue('CLINEBOT_API_KEY')
    }

    async function fetchClinePassUsage() {
      const key = await resolveClinePassKey()
      if (!key) return { error: { kind: 'no-key', code: 'subscription.clinepass-not-configured', message: t('error.subscription.clinepass-not-configured') } }
      try {
        const res = await fetch(CLINEPASS_USAGE_URL, {
          headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        })
        if (res.status === 401 || res.status === 403) {
          return { error: { kind: 'auth', code: 'subscription.clinepass-auth-failed', message: t('error.subscription.clinepass-auth-failed') } }
        }
        // 无生效套餐时端点 404：明确提示，不显示 0%。
        if (res.status === 404) {
          return { error: { kind: 'no-plan', code: 'subscription.clinepass-no-plan', message: t('error.subscription.clinepass-no-plan') } }
        }
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }) } }
        let body
        try {
          body = await res.json()
        } catch (err) {
          return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } }
        }
        const parsed = parseClinePassUsage(body, windowLabels)
        if (!parsed) return { error: { kind: 'parse', code: 'subscription.clinepass-unrecognized', message: t('error.subscription.clinepass-unrecognized') } }
        if (parsed.windows.length === 0) {
          return { error: { kind: 'no-plan', code: 'subscription.clinepass-no-plan', message: t('error.subscription.clinepass-no-plan') } }
        }
        return { data: { provider: 'clinepass', plan: parsed.plan, windows: parsed.windows } }
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } }
      }
    }

    // Step Plan 凭据：DSH 凭据 STEP_PLAN_API_KEY / STEPFUN_PLAN_API_KEY → 同名环境变量。
    // 只读复用套餐 Key 查官方用量，不存 Key、不发往官方接口以外的任何地方。
    async function resolveStepFunPlanKey() {
      const configured = await resolveWithFallback(['STEP_PLAN_API_KEY', 'STEPFUN_PLAN_API_KEY'])
      if (configured) return configured
      return processEnvValue('STEP_PLAN_API_KEY') || processEnvValue('STEPFUN_PLAN_API_KEY')
    }

    // site='cn'|'intl'：两站账号与套餐互不相通，各查各的官方接口，快照互不串。
    async function fetchStepFunPlanUsage(site) {
      const key = await resolveStepFunPlanKey()
      if (!key) return { error: { kind: 'no-key', code: 'subscription.stepfun-plan-not-configured', message: t('error.subscription.stepfun-plan-not-configured') } }
      try {
        const res = await fetch(STEPFUN_PLAN_USAGE_URLS[site], {
          headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        })
        if (res.status === 401 || res.status === 403) {
          return { error: { kind: 'auth', code: 'subscription.stepfun-plan-auth-failed', message: t('error.subscription.stepfun-plan-auth-failed') } }
        }
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }) } }
        let body
        try {
          body = await res.json()
        } catch (err) {
          return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } }
        }
        const parsed = parseStepFunPlanUsage(body, windowLabels)
        if (!parsed) return { error: { kind: 'parse', code: 'subscription.stepfun-plan-unrecognized', message: t('error.subscription.stepfun-plan-unrecognized') } }
        // 无生效套餐或零窗口：明确提示，不显示 0%。
        if (parsed.noPlan || parsed.windows.length === 0) {
          return { error: { kind: 'no-plan', code: 'subscription.stepfun-plan-no-plan', message: t('error.subscription.stepfun-plan-no-plan') } }
        }
        return { data: { provider: site === 'intl' ? 'stepfun-plan-intl' : 'stepfun-plan', plan: parsed.plan, windows: parsed.windows, expiryAt: parsed.expiryAt } }
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } }
      }
    }

    // ---------- 2026-12-19 全量清仓新增订阅源 fetch ----------
    // 通用带参错误：新源共用四条文案（provider / credential 作参数），
    // 不再每家复制四条 13 语文案。kind 语义与既有源一致。
    function subscriptionProviderError(kind, providerName, credentialName) {
      const codes = {
        'no-key': 'subscription.provider-no-key',
        auth: 'subscription.provider-auth',
        unrecognized: 'subscription.provider-unrecognized',
        'no-plan': 'subscription.provider-no-plan',
      }
      const messageKeys = {
        'no-key': 'error.subscription.provider-no-key',
        auth: 'error.subscription.provider-auth',
        unrecognized: 'error.subscription.provider-unrecognized',
        'no-plan': 'error.subscription.provider-no-plan',
      }
      const code = codes[kind] || codes.unrecognized
      const params = { provider: providerName, credential: credentialName }
      return { error: { kind: kind, code: code, params: params, message: t(messageKeys[kind] || messageKeys.unrecognized, params) } }
    }

    async function resolveProviderKey(names) {
      const configured = await resolveWithFallback(names)
      if (configured) return configured
      for (const name of names) {
        const value = processEnvValue(name)
        if (value) return value
      }
      return null
    }

    // 单接口 Bearer 查询的通用骨架：无 Key / 401·403 / 404 无套餐 / HTTP / 解析
    // 失败 / 零窗口无套餐，全部明确提示并保留旧快照，绝不显示假 0%。
    async function fetchBearerSubscriptionUsage(options) {
      const key = await resolveProviderKey(options.credentialNames)
      if (!key) return subscriptionProviderError('no-key', options.providerName, options.credentialNames[0])
      try {
        const res = await fetch(options.url, {
          headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        })
        if (res.status === 401 || res.status === 403) {
          return subscriptionProviderError('auth', options.providerName, options.credentialNames[0])
        }
        if (res.status === 404 && options.notFoundIsNoPlan) {
          return subscriptionProviderError('no-plan', options.providerName, options.credentialNames[0])
        }
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }) } }
        let body
        try {
          body = await res.json()
        } catch (err) {
          return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } }
        }
        const parsed = options.parse(body, windowLabels)
        if (!parsed) return subscriptionProviderError('unrecognized', options.providerName, options.credentialNames[0])
        // 零窗口但有真实余额（智谱充值余额 / Vercel 无 Token Pass 的预付余额 /
        // Token Pass Plus 只有剩余金额）是有效形态，不是无套餐。
        const hasBalance = typeof parsed.balance === 'number' && isFinite(parsed.balance)
        if (parsed.noPlan || (parsed.windows.length === 0 && !hasBalance)) {
          return subscriptionProviderError('no-plan', options.providerName, options.credentialNames[0])
        }
        return { data: {
          provider: options.providerId, plan: parsed.plan, windows: parsed.windows, expiryAt: parsed.expiryAt || null,
          balance: hasBalance ? parsed.balance : null,
          balanceUnit: parsed.balanceUnit || null,
          balanceCurrency: parsed.balanceCurrency || null,
          balanceResetsAt: parsed.balanceResetsAt || null,
          prepaidBalance: typeof parsed.prepaidBalance === 'number' && isFinite(parsed.prepaidBalance) ? parsed.prepaidBalance : null,
        } }
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } }
      }
    }

    function fetchZenMuxUsage() {
      return fetchBearerSubscriptionUsage({
        providerId: 'zenmux', providerName: 'ZenMux',
        credentialNames: ['ZENMUX_MANAGEMENT_API_KEY'],
        url: ZENMUX_USAGE_URL, parse: parseZenMuxUsage,
      })
    }

    function fetchNanoGptUsage() {
      return fetchBearerSubscriptionUsage({
        providerId: 'nanogpt', providerName: 'NanoGPT',
        credentialNames: ['NANOGPT_API_KEY'],
        url: NANOGPT_USAGE_URL, parse: parseNanoGptUsage, notFoundIsNoPlan: true,
      })
    }

    function fetchSyntheticUsage() {
      return fetchBearerSubscriptionUsage({
        providerId: 'synthetic', providerName: 'Synthetic',
        credentialNames: ['SYNTHETIC_API_KEY'],
        url: SYNTHETIC_USAGE_URL, parse: parseSyntheticUsage,
      })
    }

    function fetchOllamaCloudUsage() {
      return fetchBearerSubscriptionUsage({
        providerId: 'ollama-cloud', providerName: 'Ollama Cloud',
        credentialNames: ['OLLAMA_API_KEY'],
        url: OLLAMA_BALANCE_URL, parse: parseOllamaCloudUsage,
      })
    }

    function fetchMorphUsage() {
      return fetchBearerSubscriptionUsage({
        providerId: 'morph', providerName: 'Morph',
        credentialNames: ['MORPH_API_KEY'],
        url: MORPH_USAGE_URL, parse: parseMorphUsage,
      })
    }

    function fetchVercelAiGatewayUsage() {
      return fetchBearerSubscriptionUsage({
        providerId: 'vercel-ai-gateway', providerName: 'Vercel AI Gateway',
        credentialNames: ['AI_GATEWAY_API_KEY'],
        url: VERCEL_CREDITS_URL, parse: parseVercelAiGatewayUsage,
      })
    }

    // Fireworks Nexus：三段定位（官方 Nexus CLI credit-standing 同路）——
    // GET /verifyApiKey 从响应头取 account id 与开发者邮箱 → ListUsers 按邮箱
    // 过滤定位座位（恰好一个才认）→ GET nexusPlanUsage 读双窗口百分比。
    // Key 只发往 api.fireworks.ai、不存储；邮箱只用于本次查询、不进错误信息。
    // 无 Key / 401·403 / 无座位（服务账号 Key 无邮箱等）/ 404 无套餐 /
    // 形态无法识别，全部明确提示并保留旧快照，绝不显示假 0%。
    async function fetchFireworksNexusUsage() {
      const credentialNames = ['NEXUS_DSH_FIREWORKS_API_KEY', 'FIREWORKS_API_KEY']
      const key = await resolveProviderKey(credentialNames)
      if (!key) return subscriptionProviderError('no-key', 'Fireworks Nexus', 'FIREWORKS_API_KEY')
      const headers = { Authorization: 'Bearer ' + key, Accept: 'application/json' }
      function httpError(status) {
        return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: status }) } }
      }
      try {
        const verifyRes = await fetch(FIREWORKS_API_BASE + '/verifyApiKey', {
          headers: headers, signal: timeoutSignal(HTTP_TIMEOUT_MS),
        })
        if (verifyRes.status === 401 || verifyRes.status === 403) {
          return subscriptionProviderError('auth', 'Fireworks Nexus', 'FIREWORKS_API_KEY')
        }
        if (!verifyRes.ok) return httpError(verifyRes.status)
        const accountId = String(verifyRes.headers.get('x-fireworks-account-id') || '').trim().replace(/^accounts\//, '')
        const email = String(verifyRes.headers.get('x-fireworks-developer-email') || '').trim()
        if (!accountId || !email) {
          return subscriptionProviderError('unrecognized', 'Fireworks Nexus', 'FIREWORKS_API_KEY')
        }
        const usersUrl = FIREWORKS_API_BASE + '/v1/accounts/' + encodeURIComponent(accountId)
          + '/users?filter=' + encodeURIComponent('email="' + email + '"') + '&pageSize=2'
        const usersRes = await fetch(usersUrl, { headers: headers, signal: timeoutSignal(HTTP_TIMEOUT_MS) })
        if (usersRes.status === 401 || usersRes.status === 403) {
          return subscriptionProviderError('auth', 'Fireworks Nexus', 'FIREWORKS_API_KEY')
        }
        if (!usersRes.ok) return httpError(usersRes.status)
        let usersBody
        try {
          usersBody = await usersRes.json()
        } catch (err) {
          return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } }
        }
        const users = usersBody && Array.isArray(usersBody.users) ? usersBody.users : []
        const names = users
          .map(function (user) { return user && typeof user.name === 'string' ? user.name.trim() : '' })
          .filter(function (name) { return /^accounts\/[^/]+\/users\/[^/]+$/.test(name) })
        if (names.length !== 1) {
          return subscriptionProviderError('unrecognized', 'Fireworks Nexus', 'FIREWORKS_API_KEY')
        }
        const usageRes = await fetch(FIREWORKS_API_BASE + '/v1/' + names[0].split('/').map(encodeURIComponent).join('/') + '/nexusPlanUsage', {
          headers: headers, signal: timeoutSignal(HTTP_TIMEOUT_MS),
        })
        if (usageRes.status === 401 || usageRes.status === 403) {
          return subscriptionProviderError('auth', 'Fireworks Nexus', 'FIREWORKS_API_KEY')
        }
        if (usageRes.status === 404) {
          return subscriptionProviderError('no-plan', 'Fireworks Nexus', 'FIREWORKS_API_KEY')
        }
        if (!usageRes.ok) return httpError(usageRes.status)
        let usageBody
        try {
          usageBody = await usageRes.json()
        } catch (err) {
          return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } }
        }
        const parsed = parseFireworksNexusUsage(usageBody, windowLabels)
        if (!parsed) return subscriptionProviderError('unrecognized', 'Fireworks Nexus', 'FIREWORKS_API_KEY')
        return { data: { provider: 'fireworks-nexus', plan: parsed.plan, windows: parsed.windows, expiryAt: null } }
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } }
      }
    }

    // Mistral Vibe：官方 Beta Billing 两请求并行（官方 Vibe CLI 同路）——
    // GET /v1/billing/budget 读 Vibe/API 两池窗口与额度（主数据），
    // GET /v1/billing/subscription 只补套餐名，失败不挡窗口。
    // Key 复用推理 Key MISTRAL_API_KEY，只发往 api.mistral.ai、不存储。
    // 官方文档：无 see_org_inference_usage 权限时返回用户自己座位的预算；
    // 无座位/座位月未生效 → 403，按无套餐明确提示；401 是 Key 失效；
    // 404 是平台不提供 billing（自托管），形态无法识别保留旧快照。
    async function fetchMistralUsage() {
      const key = await resolveProviderKey(['MISTRAL_API_KEY'])
      if (!key) return subscriptionProviderError('no-key', 'Mistral Vibe', 'MISTRAL_API_KEY')
      const headers = { Authorization: 'Bearer ' + key, Accept: 'application/json' }
      function httpError(status) {
        return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: status }) } }
      }
      async function getJson(path) {
        const res = await fetch(MISTRAL_API_BASE + path, { headers: headers, signal: timeoutSignal(HTTP_TIMEOUT_MS) })
        let body = null
        if (res.ok) {
          try { body = await res.json() } catch (err) { body = null }
        }
        return { status: res.status, ok: res.ok, body: body }
      }
      try {
        const results = await Promise.all([getJson('/billing/budget'), getJson('/billing/subscription')])
        const budget = results[0]
        const subscription = results[1]
        if (budget.status === 401) return subscriptionProviderError('auth', 'Mistral Vibe', 'MISTRAL_API_KEY')
        if (budget.status === 403) return subscriptionProviderError('no-plan', 'Mistral Vibe', 'MISTRAL_API_KEY')
        if (budget.status === 404) return subscriptionProviderError('unrecognized', 'Mistral Vibe', 'MISTRAL_API_KEY')
        if (!budget.ok) return httpError(budget.status)
        if (!budget.body) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } }
        const parsed = parseMistralUsage(budget.body, subscription.ok ? subscription.body : null, windowLabels)
        if (!parsed) return subscriptionProviderError('unrecognized', 'Mistral Vibe', 'MISTRAL_API_KEY')
        if (parsed.noPlan || parsed.windows.length === 0) {
          return subscriptionProviderError('no-plan', 'Mistral Vibe', 'MISTRAL_API_KEY')
        }
        return { data: {
          provider: 'mistral', plan: parsed.plan, windows: parsed.windows, expiryAt: null,
          balance: typeof parsed.balance === 'number' && isFinite(parsed.balance) ? parsed.balance : null,
          balanceUnit: null,
          balanceCurrency: parsed.balanceCurrency || null,
          balanceResetsAt: parsed.balanceResetsAt || null,
          prepaidBalance: null,
        } }
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } }
      }
    }

    // 通用网关：站点地址 + Key 在插件设置页「额度凭据」填（或同名环境变量）。
    // 依次探 Sub2API /v1/usage → New API /api/usage/token → New API 计费兼容
    // 两件套；先探到可识别形态即用。401/403 是 Key 问题，不再往下探掩盖真错误。
    async function fetchCustomGatewayUsage() {
      const rawBase = await resolveProviderKey(['CUSTOM_GATEWAY_BASE_URL'])
      const key = await resolveProviderKey(['CUSTOM_GATEWAY_API_KEY'])
      if (!rawBase || !key) {
        return subscriptionProviderError('no-key', 'New API / Sub2API', 'CUSTOM_GATEWAY_BASE_URL / CUSTOM_GATEWAY_API_KEY')
      }
      const base = normalizeGatewayBaseUrl(rawBase)
      if (!base) return subscriptionProviderError('unrecognized', 'New API / Sub2API', 'CUSTOM_GATEWAY_BASE_URL')
      const headers = { Authorization: 'Bearer ' + key, Accept: 'application/json' }
      async function getJson(path) {
        const res = await fetch(base + path, { headers: headers, signal: timeoutSignal(HTTP_TIMEOUT_MS) })
        if (res.status === 401 || res.status === 403) return { auth: true }
        if (!res.ok) return { body: null }
        try { return { body: await res.json() } } catch (err) { return { body: null } }
      }
      try {
        const sub2 = await getJson('/v1/usage')
        if (sub2.auth) return subscriptionProviderError('auth', 'New API / Sub2API', 'CUSTOM_GATEWAY_API_KEY')
        const parsedSub2 = sub2.body ? parseSub2ApiUsage(sub2.body, windowLabels) : null
        if (parsedSub2 && parsedSub2.windows.length > 0) {
          return { data: { provider: 'custom-gateway', plan: parsedSub2.plan, windows: parsedSub2.windows } }
        }
        const token = await getJson('/api/usage/token')
        if (token.auth) return subscriptionProviderError('auth', 'New API / Sub2API', 'CUSTOM_GATEWAY_API_KEY')
        const parsedToken = token.body ? parseNewApiTokenUsage(token.body, windowLabels) : null
        if (parsedToken && parsedToken.windows.length > 0) {
          return { data: { provider: 'custom-gateway', plan: parsedToken.plan, windows: parsedToken.windows, expiryAt: parsedToken.expiryAt || null } }
        }
        if (parsedToken && parsedToken.unlimited) {
          return subscriptionProviderError('no-plan', 'New API / Sub2API', 'CUSTOM_GATEWAY_API_KEY')
        }
        const billingSub = await getJson('/v1/dashboard/billing/subscription')
        if (billingSub.auth) return subscriptionProviderError('auth', 'New API / Sub2API', 'CUSTOM_GATEWAY_API_KEY')
        const billingUsage = billingSub.body ? await getJson('/v1/dashboard/billing/usage') : { body: null }
        const parsedBilling = parseNewApiBillingUsage(billingSub.body, billingUsage.body, windowLabels)
        if (parsedBilling) {
          return { data: { provider: 'custom-gateway', plan: parsedBilling.plan, windows: parsedBilling.windows } }
        }
        if (parsedSub2 && parsedSub2.noPlan) {
          return subscriptionProviderError('no-plan', 'New API / Sub2API', 'CUSTOM_GATEWAY_API_KEY')
        }
        return subscriptionProviderError('unrecognized', 'New API / Sub2API', 'CUSTOM_GATEWAY_API_KEY')
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } }
      }
    }

    // 腾讯云 Token Plan 凭据：插件设置页「额度凭据」/ DSH 凭据
    // TENCENTCLOUD_SECRET_ID + TENCENTCLOUD_SECRET_KEY，环境变量同名兜底。
    // 只发往腾讯云官方控制面接口，不存储、不进错误信息。
    async function resolveTencentTokenPlanKeys() {
      let id = await resolveWithFallback(['TENCENTCLOUD_SECRET_ID'])
      let key = await resolveWithFallback(['TENCENTCLOUD_SECRET_KEY'])
      if (!id) id = processEnvValue('TENCENTCLOUD_SECRET_ID')
      if (!key) key = processEnvValue('TENCENTCLOUD_SECRET_KEY')
      return id && key ? { id: id, key: key } : null
    }

    async function fetchTencentTokenPlanUsage() {
      const keys = await resolveTencentTokenPlanKeys()
      if (!keys) return { error: { kind: 'no-key', code: 'subscription.tencent-not-configured', message: t('error.subscription.tencent-not-configured') } }
      try {
        const results = await Promise.all(TENCENT_TOKEN_PLAN_PRODUCT_TYPES.map(async function (productType) {
          const signed = tencentTokenPlanSignedRequest(keys.id, keys.key, productType, new Date())
          const res = await fetch(signed.url, {
            method: 'POST',
            headers: signed.headers,
            body: signed.body,
            signal: timeoutSignal(HTTP_TIMEOUT_MS),
          })
          let body = null
          try { body = await res.json() } catch (err) { body = null }
          return { status: res.status, ok: res.ok, body: body, error: tencentTokenPlanResponseError(body) }
        }))
        const authFailure = results.find(function (r) { return r.error && tencentTokenPlanIsAuthError(r.error.code, r.status) })
        if (authFailure) {
          return { error: { kind: 'auth', code: 'subscription.tencent-auth-failed', message: t('error.subscription.tencent-auth-failed') } }
        }
        const httpFailure = results.find(function (r) { return !r.ok && !r.error })
        if (httpFailure && results.every(function (r) { return !r.ok })) {
          return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: httpFailure.status }) } }
        }
        const parsed = parseTencentTokenPlanUsage(
          results.filter(function (r) { return !r.error }).map(function (r) { return r.body }),
          windowLabels)
        if (!parsed) return { error: { kind: 'parse', code: 'subscription.tencent-unrecognized', message: t('error.subscription.tencent-unrecognized') } }
        if (parsed.windows.length === 0) {
          return { error: { kind: 'no-plan', code: 'subscription.tencent-no-plan', message: t('error.subscription.tencent-no-plan') } }
        }
        return { data: { provider: 'tencent-token-plan', plan: parsed.plan, windows: parsed.windows } }
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } }
      }
    }

    // ---------- FR-15 / MiniMax Token Plan 订阅额度查询 ----------
    // 端点：GET /v1/token_plan/remains（Bearer Subscription Key + Accept: application/json）。
    // 按 provider 路由 baseUrl：minimax → api.minimax.io；minimax-cn → api.minimaxi.com。
    // 凭据按 provider 优先本站 Key、回退另一站 Key（用户通常只配一套）。
    async function resolveMinimaxKey(providerId) {
      const isCn = providerId === 'minimax-cn'
      const primary = isCn ? 'MINIMAX_CN_API_KEY' : 'MINIMAX_API_KEY'
      const fallback = isCn ? 'MINIMAX_API_KEY' : 'MINIMAX_CN_API_KEY'
      return resolveWithFallback([primary, fallback])
    }

    async function fetchMinimaxTokenPlanUsage(providerId) {
      const resolvedProvider = providerId === 'minimax-cn' ? 'minimax-cn' : 'minimax'
      const key = await resolveMinimaxKey(resolvedProvider)
      if (!key) {
        return { error: { kind: 'no-key', code: 'subscription.minimax-not-configured', message: t('error.subscription.minimax-not-configured') } }
      }
      const base = minimaxBaseUrl(resolvedProvider)
      try {
        const res = await fetch(base + '/v1/token_plan/remains', {
          headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        })
        if (res.status === 401 || res.status === 403) {
          return { error: { kind: 'auth', code: 'subscription.minimax-auth-failed', message: t('error.subscription.minimax-auth-failed') } }
        }
        if (!res.ok) {
          return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }) } }
        }
        let body
        try {
          body = await res.json()
        } catch (err) {
          return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } }
        }
        // base_resp 业务错误：1004 = login fail（按量 Key 错用 Subscription 端点）；
        // 2049 = invalid api key（跨站 Key 或 Key 已失效）。两者都翻译成 auth，用户换 Key/切站点可自愈；
        // 其他非零码归为 parse（接口形态变化），保留上一份好快照。
        const baseResp = body && typeof body === 'object' ? body.base_resp : null
        if (baseResp && typeof baseResp === 'object') {
          const statusCode = minimaxNumericField(baseResp.status_code)
          if (statusCode != null && statusCode !== 0) {
            if (statusCode === 1004 || statusCode === 2049) {
              return { error: { kind: 'auth', code: 'subscription.minimax-auth-failed', message: t('error.subscription.minimax-auth-failed') } }
            }
            return { error: { kind: 'parse', code: 'subscription.minimax-unrecognized', message: t('error.subscription.minimax-unrecognized') } }
          }
        }
        const parsed = parseMinimaxTokenPlanRemains(body, windowLabels)
        if (!parsed) {
          return { error: { kind: 'parse', code: 'subscription.minimax-unrecognized', message: t('error.subscription.minimax-unrecognized') } }
        }
        return { data: { provider: resolvedProvider, plan: parsed.plan, windows: parsed.windows } }
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } }
      }
    }

    // ---------- v1.22.0：阿里 Token Plan 订阅额度（官方 OpenAPI + 官方 CLI 控制台令牌链路） ----------
    // 凭据：阿里云 AccessKey（ALIBABA_CLOUD_ACCESS_KEY_ID / ALIBABA_CLOUD_ACCESS_KEY_SECRET）。
    // 它与推理用的套餐 Key（sk-sp-…）是两套；本插件只读、不读网页 Cookie、不写任何远端状态。
    // 两条链路都试：① 官方 OpenAPI（绝对 Credits）→ ② 官方 CLI 同款控制台网关（月度已用百分比）。
    // 都失败时按类别给可操作文案（未配置 / 凭据或权限 / 未订阅 / 无法识别），绝不谎报 0%。
    function processEnvValue(name) {
      return typeof process.env[name] === 'string' && process.env[name].length > 0 ? process.env[name] : null
    }

    async function resolveAlibabaAccessKeys() {
      const id = (await resolveCredentialValue('ALIBABA_CLOUD_ACCESS_KEY_ID')) || processEnvValue('ALIBABA_CLOUD_ACCESS_KEY_ID')
      const secret = (await resolveCredentialValue('ALIBABA_CLOUD_ACCESS_KEY_SECRET')) || processEnvValue('ALIBABA_CLOUD_ACCESS_KEY_SECRET')
      return id && secret ? { id: id, secret: secret } : null
    }

    function alibabaRegionConfig(region) {
      return region === 'intl' ? ALIBABA_TOKEN_PLAN_REGIONS.intl : ALIBABA_TOKEN_PLAN_REGIONS.cn
    }

    function alibabaResponseErrorCode(body) {
      if (!body || typeof body !== 'object') return ''
      if (typeof body.Code === 'string') return body.Code
      if (typeof body.code === 'string') return body.code
      return ''
    }

    function alibabaCredentialError(code, status) {
      if (status === 401 || status === 403) return true
      if (typeof code !== 'string' || code.length === 0) return false
      return /InvalidAccessKeyId|SignatureDoesNotMatch|InvalidSecurityToken|Forbidden|NoPermission|Unauthorized|AccessDenied/i.test(code)
    }

    async function alibabaSignedOpenApiRequest(keys, options) {
      const signingHeaders = {
        host: options.host,
        'x-acs-action': options.action,
        'x-acs-date': new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        'x-acs-signature-nonce': randomUUID(),
        'x-acs-version': ALIBABA_ACS3_VERSION,
      }
      if (options.contentType) signingHeaders['content-type'] = options.contentType
      const body = options.body == null ? '' : options.body
      const signed = alibabaAcs3SignedRequest({
        accessKeyId: keys.id,
        accessKeySecret: keys.secret,
        method: options.method,
        path: options.path,
        query: options.query || '',
        body: body,
        headers: signingHeaders,
      })
      const url = 'https://' + options.host + options.path + (options.query ? '?' + options.query : '')
      try {
        const res = await fetch(url, {
          method: options.method,
          headers: signed.headers,
          body: options.method === 'GET' ? undefined : body,
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        })
        let parsed = null
        try { parsed = await res.json() } catch (err) { parsed = null }
        return { status: res.status, body: parsed }
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } }
      }
    }

    async function alibabaConsoleApiRequest(token, config, api, data) {
      const payload = {
        Api: api,
        V: '1.0',
        Data: Object.assign({}, data && typeof data === 'object' ? data : {}, {
          cornerstoneParam: {
            protocol: 'V2',
            console: 'ONE_CONSOLE',
            productCode: 'p_efm',
            switchUserType: 3,
            consoleSite: config.consoleSite,
          },
        }),
      }
      const query = 'action=' + alibabaFormEncode(config.gatewayAction) + '&product=sfm_bailian&api=' + alibabaFormEncode(api)
      const form = 'params=' + alibabaFormEncode(JSON.stringify(payload)) + '&region=' + alibabaFormEncode(config.consoleRegion)
      try {
        const res = await fetch('https://' + config.consoleHost + '/cli/api.json?' + query, {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + token,
            Accept: '*/*',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form,
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        })
        let parsed = null
        try { parsed = await res.json() } catch (err) { parsed = null }
        return { status: res.status, body: parsed }
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } }
      }
    }

    async function fetchAlibabaTokenPlanUsage(region) {
      const resolvedRegion = region === 'intl' ? 'intl' : 'cn'
      const providerId = resolvedRegion === 'intl' ? 'qwen-token-plan' : 'qwen-token-plan-cn'
      const keys = await resolveAlibabaAccessKeys()
      if (!keys) {
        return { error: { kind: 'no-key', code: 'subscription.alibaba-not-configured', message: t('error.subscription.alibaba-not-configured') } }
      }
      const config = alibabaRegionConfig(resolvedRegion)
      let authFailed = false
      let notSubscribed = false
      let lastStatus = null
      let lastException = null
      // ① 官方 OpenAPI GetSubscriptionStats：文档化、AliyunTokenPlanReadOnlyAccess 即可。
      const stats = await alibabaSignedOpenApiRequest(keys, {
        method: 'GET',
        host: config.apiHost,
        path: '/tokenplan/subscription/stats',
        action: 'GetSubscriptionStats',
      })
      if (stats.error) {
        lastException = stats.error
      } else {
        const parsed = stats.status === 200 ? parseAlibabaSubscriptionStats(stats.body, windowLabels) : null
        if (parsed) {
          return { data: { provider: providerId, plan: parsed.plan, windows: parsed.windows, expiryAt: parsed.expiryAt } }
        }
        const code = alibabaResponseErrorCode(stats.body)
        if (alibabaCredentialError(code, stats.status)) authFailed = true
        else if (stats.status !== 200) lastStatus = stats.status
      }
      // ② 官方 CLI 同款链路：AK/SK 换控制台临时令牌 → 控制台网关 usage。
      const tokenResult = await alibabaSignedOpenApiRequest(keys, {
        method: 'POST',
        host: config.apiHost,
        path: '/modelstudio/cli/generateAccessToken',
        action: 'GenerateCLIAccessToken',
        contentType: 'application/json',
      })
      if (!tokenResult.error) {
        const tokenBody = alibabaExpandEmbeddedJson(tokenResult.body)
        const token = tokenBody && (
          (typeof tokenBody.cliAccessToken === 'string' && tokenBody.cliAccessToken.length > 0 ? tokenBody.cliAccessToken : null)
          || (tokenBody.data && typeof tokenBody.data.cliAccessToken === 'string' && tokenBody.data.cliAccessToken.length > 0 ? tokenBody.data.cliAccessToken : null)
        )
        if (token) {
          const usage = await alibabaConsoleApiRequest(token, config, ALIBABA_TOKEN_PLAN_USAGE_API, {})
          if (usage.error) {
            lastException = usage.error
          } else {
            const expanded = alibabaExpandEmbeddedJson(usage.body)
            const gatewayError = alibabaGatewayError(expanded)
            if (gatewayError) {
              if (/NotLogined|NotLogin|NotAuthorised|Workspace/i.test(gatewayError.code)) authFailed = true
              else if (/NotSubscribed|NoInstance|NoSubscription|NotPurchased|NoPlan/i.test(gatewayError.code)) notSubscribed = true
              else if (usage.status !== 200) lastStatus = usage.status
            } else {
              const parsedUsage = parseAlibabaTokenPlanUsage(expanded, windowLabels)
              if (parsedUsage) {
                return { data: { provider: providerId, plan: parsedUsage.plan, windows: parsedUsage.windows } }
              }
              if (usage.status !== 200) lastStatus = usage.status
            }
          }
        } else {
          const tokenCode = alibabaResponseErrorCode(tokenBody)
          if (alibabaCredentialError(tokenCode, tokenResult.status)) authFailed = true
          else if (tokenResult.status !== 200) lastStatus = tokenResult.status
        }
      } else {
        lastException = tokenResult.error
      }
      if (authFailed) {
        return { error: { kind: 'auth', code: 'subscription.alibaba-auth-failed', message: t('error.subscription.alibaba-auth-failed') } }
      }
      if (notSubscribed) {
        return { error: { kind: 'no-subscription', code: 'subscription.alibaba-no-subscription', message: t('error.subscription.alibaba-no-subscription') } }
      }
      if (lastStatus != null) {
        return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: lastStatus }) } }
      }
      if (lastException) return { error: lastException }
      return { error: { kind: 'parse', code: 'subscription.alibaba-unrecognized', message: t('error.subscription.alibaba-unrecognized') } }
    }

    // ---------- v1.22.0：Kimi For Coding 订阅额度（GET /coding/v1/usages，Bearer API Key） ----------
    // 官方没有公开文档，但三份独立实现（cc-switch / hermes / quota-bar）都用同一数据面端点；
    // CN 站 api.kimi.com，国际站 api.kimi.ai。先 CN 后国际，任一返回可识别窗口即用。
    // DSH 里 Kimi For Coding 有两种登录：API Key（KIMI_API_KEY）与订阅 OAuth（设置 → 模型 里的设备码登录）。
    // OAuth 登录态由宿主存在凭据记录 llm-pi-ai/kimi-coding（pi-ai grant：{ type:'oauth', access, refresh, expires }），
    // 这里只读 access 用于额度查询，不替宿主续期：过期就交给下一次模型请求去刷新。
    async function readKimiCodingRecordToken() {
      try {
        if (typeof ctx.credentials.readRecord !== 'function') return null;
        const record = await ctx.credentials.readRecord(KIMI_CODING_RECORD_KEY);
        if (!record || typeof record !== 'object') return null;
        const payload = record.payload && typeof record.payload === 'object' ? record.payload : record;
        const access = typeof payload.access === 'string' && payload.access.length > 0 ? payload.access : null;
        if (!access) return null;
        const expires = typeof payload.expires === 'number' ? payload.expires : null;
        if (expires != null && expires <= Date.now()) return null;
        return access;
      } catch (err) { return null; }
    }
    async function resolveKimiCodingKey() {
      for (let i = 0; i < KIMI_CODING_CREDENTIAL_NAMES.length; i++) {
        const name = KIMI_CODING_CREDENTIAL_NAMES[i]
        let credential = null
        try { credential = await ctx.credentials.resolve(name) } catch (err) { credential = null }
        const value = credential && credential.value
        if (typeof value === 'string' && value.length > 0) return value
        if (value && typeof value === 'object') {
          const token = typeof value.accessToken === 'string' ? value.accessToken
            : (typeof value.access_token === 'string' ? value.access_token : null)
          if (token && token.length > 0) return token
        }
      }
      for (let i = 0; i < KIMI_CODING_CREDENTIAL_NAMES.length; i++) {
        const value = processEnvValue(KIMI_CODING_CREDENTIAL_NAMES[i])
        if (value) return value
      }
      // 最后兜底：复用 DSH「设置 → 模型」里的 Kimi Code 订阅登录（用户零配置即可看额度）。
      return await readKimiCodingRecordToken()
    }

    async function fetchKimiCodingUsage() {
      const key = await resolveKimiCodingKey()
      if (!key) {
        return { error: { kind: 'no-key', code: 'subscription.kimi-not-configured', message: t('error.subscription.kimi-not-configured') } }
      }
      let authFailed = false
      let lastStatus = null
      let lastException = null
      for (let i = 0; i < KIMI_CODING_BASE_URLS.length; i++) {
        try {
          const res = await fetch(KIMI_CODING_BASE_URLS[i] + '/usages', {
            headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
            signal: timeoutSignal(HTTP_TIMEOUT_MS),
          })
          if (res.status === 401 || res.status === 403) { authFailed = true; lastStatus = res.status; continue }
          if (!res.ok) { lastStatus = res.status; continue }
          let body = null
          try { body = await res.json() } catch (err) { body = null }
          const parsed = parseKimiCodingUsages(body, windowLabels)
          if (!parsed) { if (res.status !== 200) lastStatus = res.status; continue }
          return { data: { provider: 'kimi-coding', plan: parsed.plan, windows: parsed.windows } }
        } catch (err) {
          lastException = { kind: 'exception', message: String((err && err.message) || err) }
        }
      }
      if (authFailed) {
        return { error: { kind: 'auth', code: 'subscription.kimi-auth-failed', message: t('error.subscription.kimi-auth-failed') } }
      }
      if (lastStatus != null) {
        return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: lastStatus }) } }
      }
      if (lastException) return { error: lastException }
      return { error: { kind: 'parse', code: 'subscription.kimi-unrecognized', message: t('error.subscription.kimi-unrecognized') } }
    }
    // v1.6 T6：智谱（zai）订阅额度查询
    // 凭据：优先 ZAI_CODING_CN_API_KEY，回退 ZAI_API_KEY
    // host：zai-coding-cn → https://open.bigmodel.cn；zai → https://api.z.ai
    // 认证：两者均 Authorization 裸 API Key，绝无 Bearer 前缀（加 Bearer 会 401）
    async function resolveZaiKey(providerId) {
      // 凭据与 host 匹配：zai（国际）→ 优先 ZAI_API_KEY；zai-coding-cn（国内）→ 优先 ZAI_CODING_CN_API_KEY。
      // 用户通常只配一个，回退另一名防止误配。
      const isCn = providerId === 'zai-coding-cn';
      const primary = isCn ? 'ZAI_CODING_CN_API_KEY' : 'ZAI_API_KEY';
      const fallback = isCn ? 'ZAI_API_KEY' : 'ZAI_CODING_CN_API_KEY';
      try {
        const cred = await ctx.credentials.resolve(primary);
        if (cred && typeof cred.value === 'string' && cred.value.length > 0) return cred.value;
      } catch (err) { /* 回退 */ }
      try {
        const cred = await ctx.credentials.resolve(fallback);
        if (cred && typeof cred.value === 'string' && cred.value.length > 0) return cred.value;
      } catch (err) { /* 未配置 */ }
      return null;
    }

    function zaiHostForProvider(providerId) {
      if (providerId === 'zai-coding-cn') return 'https://open.bigmodel.cn';
      return 'https://api.z.ai';
    }

    // 解析智谱 quota 响应见顶层 parseZaiQuota（已兼容 2026-07-30 起的 CREDIT_LIMIT 积分制）

    // 解析智谱充值余额响应（/api/biz/account/query-customer-account-report）
    // 被 CodexBar PR#3109、CodexMeter PR#2 等多个项目验证的非公开控制台 API
    function parseZaiBalance(body) {
      if (!body || typeof body !== 'object') return null;
      if (body.success === false || body.code !== 200) return null;
      const d = body.data;
      if (!d || typeof d !== 'object') return null;
      // availableBalance 优先（可用余额）；字段存在但格式损坏时仍回退到 balance。
      const available = parseFiniteNonNegativeAmount(d.availableBalance);
      const bal = available != null ? available : parseFiniteNonNegativeAmount(d.balance);
      if (bal == null) return null;
      return { balance: bal };
    }

    async function fetchZaiUsage(providerId) {
      // 按 provider 路由 host 与凭据：zai-coding-cn → open.bigmodel.cn（国内密钥）；
      // zai → api.z.ai（国际密钥）。两端均裸 API Key（无 Bearer 前缀）。
      // 自动检测用户类型：先尝试 Coding Plan 额度接口，失败后回退充值余额接口。
      const resolvedProvider = providerId === 'zai-coding-cn' ? 'zai-coding-cn' : 'zai';
      const key = await resolveZaiKey(resolvedProvider);
      if (!key) {
        return { error: { kind: 'no-key', code: 'subscription.zhipu-not-configured', message: t('error.subscription.zhipu-not-configured') } };
      }
      const host = zaiHostForProvider(resolvedProvider);

      // ---- 第一步：尝试 Coding Plan 额度接口 ----
      try {
        const res = await fetch(host + '/api/monitor/usage/quota/limit', {
          headers: { Authorization: key }, // 裸 API Key，无 Bearer 前缀
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        const body = await res.json().catch(() => null);
        // 智谱 API 常在 HTTP 200 内返回业务错误（{code:401, success:false, msg:...}），需先检查
        if (body && body.success === false) {
          const msg = body.msg || body.message || '';
          // "当前用户不存在 coding plan" → 非订阅用户，回退到充值余额接口
          if (/不存在.*coding\s*plan|no.*coding\s*plan/i.test(msg)) {
            return fetchZaiBalanceFallback(host, key, resolvedProvider);
          }
          if (body.code === 401 || /过期|不正确|unauthorized|expired/i.test(msg))
            return { error: { kind: 'auth', code: 'subscription.zhipu-auth-failed', message: t('error.subscription.zhipu-auth-failed') } };
          return { error: { kind: 'http', code: 'request.failed', message: t('error.request.failed', { value: body.code || '', msg: msg }) } };
        }
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }) } };
        const parsed = parseZaiQuota(body, windowLabels, t);
        if (!parsed) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        // 解析成功但零窗口 = 上游 schema 又漂移了（接口对订阅账号必返回 5 小时 + 周窗口，
        // 非订阅账号走上面的 success:false 分支）。此时按失败处理，让 mergeSubscriptionResult
        // 保留上一份好快照——否则空窗口会被当成"成功"覆盖旧数据，界面只剩套餐名、无窗口也无报错，
        // 正是 Issue #85 的原始症状（智谱接口已两次漂移：缺字段、TOKENS_LIMIT→CREDIT_LIMIT）。
        if (parsed.windows.length === 0)
          return { error: { kind: 'parse', code: 'subscription.zhipu-unrecognized', message: t('error.subscription.zhipu-unrecognized') } };
        return { data: { provider: 'zai', plan: parsed.plan, windows: parsed.windows } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    // 智谱充值余额回退：Coding Plan 接口报"不存在 coding plan"时自动查询充值余额
    async function fetchZaiBalanceFallback(host, key, resolvedProvider) {
      try {
        // open.bigmodel.cn 与 www.bigmodel.cn 均可用；国际站 api.z.ai 无此接口
        const balanceHost = host === 'https://api.z.ai' ? 'https://open.bigmodel.cn' : host;
        const res = await fetch(balanceHost + '/api/biz/account/query-customer-account-report', {
          headers: { Authorization: 'Bearer ' + key }, // Bearer 认证（与裸 Key 均可）
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        const body = await res.json().catch(() => null);
        if (body && body.success === false) {
          const msg = body.msg || body.message || '';
          if (body.code === 401 || body.code === 1000 || /过期|不正确|unauthorized|expired/i.test(msg))
            return { error: { kind: 'auth', code: 'subscription.zhipu-auth-failed', message: t('error.subscription.zhipu-auth-failed') } };
          return { error: { kind: 'http', code: 'request.failed', message: t('error.request.failed', { value: body.code || '', msg: msg }) } };
        }
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }) } };
        const parsed = parseZaiBalance(body);
        if (!parsed) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        // 返回充值余额：balance 字段携带金额，windows 为空（无额度窗口）
        return { data: { provider: 'zai', plan: t('ui.prepaidBalance'), windows: [], balance: parsed.balance } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    // v1.7 通用凭据读取：缺失/读取失败一律 null（错误信息不含密钥）
    async function resolveCredentialValue(name) {
      try {
        const cred = await ctx.credentials.resolve(name);
        if (cred && typeof cred.value === 'string' && cred.value.length > 0) return cred.value;
      } catch (err) { /* 未配置/读取失败 → null */ }
      return null;
    }
    // 按优先级逐个试凭据名，首个命中即返回（无副作用的纯查找，顺序即优先级）。
    async function resolveWithFallback(names) {
      for (const name of names) {
        const value = await resolveCredentialValue(name);
        if (value) return value;
      }
      return null;
    }

    // ---------- v1.24.0：设置页「额度凭据」读写（阿里 AccessKey / Kimi Key） ----------
    // 只允许白名单里的引用名；值只写 DSH 凭据存储（ctx.credentials.set → 本机 .credentials.yaml，
    // 由宿主维护、权限 0600），不写插件自己的 settings.json，也不回显任何已保存的值。
    // 目的：用户不看发布说明，也能在插件设置页里把阿里/Kimi 的额度凭据配好。
    function credentialConfigRef(args) {
      const ref = args && typeof args === 'object' && typeof args.ref === 'string' ? args.ref : '';
      return CREDENTIAL_CONFIG_REFS.indexOf(ref) >= 0 ? ref : null;
    }
    function credentialConfigValue(args) {
      const raw = args && typeof args === 'object' && typeof args.value === 'string' ? args.value.trim() : '';
      let session = false;
      if (args && typeof args === 'object' && typeof args.ref === 'string') {
        for (let i = 0; i < CREDENTIAL_CATALOG.length; i++) {
          const list = CREDENTIAL_CATALOG[i] && Array.isArray(CREDENTIAL_CATALOG[i].credentials) ? CREDENTIAL_CATALOG[i].credentials : [];
          for (let j = 0; j < list.length; j++) {
            if (list[j] && list[j].ref === args.ref && list[j].session === true) session = true;
          }
        }
      }
      const maxLen = session ? CREDENTIAL_SESSION_MAX_LEN : CREDENTIAL_VALUE_MAX_LEN;
      if (raw.length === 0 || raw.length > maxLen) return null;
      // 普通凭据是单行 token，拒绝空白。会话值可以是 Cookie 头，允许空格，仍拒绝换行和控制字符。
      if (session ? !/^[\x20-\x7E]+$/.test(raw) : !/^[\x21-\x7E]+$/.test(raw)) return null;
      return raw;
    }
    // 单个 ref 的状态：能用 describe 就用（宿主能给出来源与可写性），否则回退 resolve。
    async function describeCredentialRef(ref) {
      const item = { ref: ref, configured: false, source: null, writable: false };
      try {
        if (typeof ctx.credentials.describe === 'function') {
          const described = await ctx.credentials.describe(ref);
          if (described && typeof described === 'object') {
            item.configured = described.configured === true;
            item.source = typeof described.source === 'string' ? described.source : null;
            item.writable = described.writable !== false;
          }
        } else {
          const resolved = await ctx.credentials.resolve(ref);
          item.configured = !!(resolved && resolved.value);
          item.source = resolved && typeof resolved.source === 'string' ? resolved.source : null;
          item.writable = typeof ctx.credentials.set === 'function';
        }
      } catch (err) { /* 读不到按未配置展示：设置页不能 500 */ }
      return item;
    }
    // 设置页「额度凭据」的状态：items 是扁平视图，groups 是按 CREDENTIAL_CATALOG 分组的可渲染视图，
    // 只有 inline:true 的凭据需要用户在本插件里填（其余走 DSH 设置 → 模型 / 本机登录）。
    // 2026-11-12：每组加 bound（已绑定/在用）判定，groups 按 bound 优先排序 —— 折叠卡摘要与
    // 「已绑定排前面」都吃这份结果；detectRefs 命中、当前会话 provider、Kimi 登录态都算已绑定。
    async function describeCredentialConfig() {
      const statusByRef = Object.create(null);
      const items = [];
      for (let i = 0; i < CREDENTIAL_CONFIG_REFS.length; i++) {
        const item = await describeCredentialRef(CREDENTIAL_CONFIG_REFS[i]);
        statusByRef[item.ref] = item;
        items.push(item);
      }
      // 当前会话正在用的 provider：正在用的服务商要排在最前（用户此刻就在看它）。
      // 读宿主 agentDefaultModel 服务，缺席/抛错一律按「无会话选择」处理，不影响手填凭据。
      let currentProvider = '';
      try {
        const svc = ctx.get('agentDefaultModel');
        const s = svc && typeof svc.currentSelection === 'function' ? svc.currentSelection() : null;
        currentProvider = s && typeof s.provider === 'string' ? s.provider.trim() : '';
      } catch (err) { currentProvider = ''; }
      let kimiLogin = { configured: false };
      try {
        // 用「能读出一个未过期的 access token」为准：记录存在但已过期时，界面上说「已复用」
        // 会立刻被查询结果打脸（resolveKimiCodingKey 不返回过期 token）。
        const accessToken = await readKimiCodingRecordToken();
        kimiLogin = { configured: !!accessToken };
      } catch (err) { /* 登录态读不到就当没有：不影响手填 Key */ }
      const groups = [];
      for (let i = 0; i < CREDENTIAL_CATALOG.length; i++) {
        const entry = CREDENTIAL_CATALOG[i];
        const credentials = Array.isArray(entry.credentials) ? entry.credentials.filter(function (c) { return c && c.inline === true; }) : [];
        if (credentials.length === 0) continue;
        // bound 四判据：① 组内任一凭据已配置；② 目录 detectRefs（推理 Key 等）命中；
        // ③ 当前会话正在用该服务商；④ Kimi 复用 DSH 登录态。
        const inlineConfigured = credentials.some(function (c) {
          const status = statusByRef[c.ref];
          return !!status && status.configured === true;
        });
        const detectRefs = Array.isArray(entry.detectRefs) ? entry.detectRefs : [];
        let detected = false;
        for (let d = 0; d < detectRefs.length && !detected; d++) {
          const ref = detectRefs[d];
          if (typeof ref !== 'string' || ref.length === 0) continue;
          if (!statusByRef[ref]) statusByRef[ref] = await describeCredentialRef(ref);
          detected = statusByRef[ref].configured === true;
        }
        const providers = Array.isArray(entry.providers) ? entry.providers : [];
        const usingNow = currentProvider.length > 0 && providers.indexOf(currentProvider) >= 0;
        const bound = inlineConfigured || detected || usingNow
          || (entry.id === 'kimi-coding' && kimiLogin.configured === true);
        groups.push({
          id: entry.id,
          labelKey: typeof entry.labelKey === 'string' ? entry.labelKey : null,
          label: typeof entry.label === 'string' ? entry.label : null,
          mode: typeof entry.mode === 'string' ? entry.mode : null,
          bound: bound === true,
          credentials: credentials.map(function (c) {
            return Object.assign({
              ref: c.ref,
              labelKey: typeof c.labelKey === 'string' ? c.labelKey : null,
              hintKey: typeof c.hintKey === 'string' ? c.hintKey : null,
            }, statusByRef[c.ref] || { ref: c.ref, configured: false, source: null, writable: false });
          }),
        });
      }
      // 已绑定的排前面（同组内保持目录顺序）：用户先看到自己已经在用的服务商。
      const ordered = groups.filter(function (g) { return g.bound; }).concat(groups.filter(function (g) { return !g.bound; }));
      return {
        items: items,
        groups: ordered,
        bound: ordered.filter(function (g) { return g.bound; }).length,
        total: ordered.length,
        footnoteKey: 'ui.credentialFootnote',
        canWrite: typeof ctx.credentials.set === 'function' && typeof ctx.credentials.unset === 'function',
        kimiLogin: kimiLogin,
      };
    }
    // 保存/清除后立刻重查「受这个凭据影响的订阅源」（失败有上一份快照兜底，不影响保存结果）。
    // 订阅源与 provider 的关系来自 CREDENTIAL_CATALOG + PROVIDER_IDENTITY，不在代码里再写一张表。
    async function refreshSubscriptionAfterCredential(ref) {
      const seen = Object.create(null);
      const jobs = [];
      for (let i = 0; i < CREDENTIAL_CATALOG.length; i++) {
        const entry = CREDENTIAL_CATALOG[i];
        if (!entry || entry.mode !== 'subscription') continue;
        const credentials = Array.isArray(entry.credentials) ? entry.credentials : [];
        const matched = credentials.some(function (c) { return c && c.ref === ref; });
        if (!matched) continue;
        const providers = Array.isArray(entry.providers) ? entry.providers : [];
        for (let p = 0; p < providers.length; p++) {
          const sourceKey = subscriptionSourceFor(providers[p]);
          if (!sourceKey || seen[sourceKey]) continue;
          seen[sourceKey] = true;
          jobs.push({ sourceKey: sourceKey, providerId: providers[p] });
        }
      }
      for (let i = 0; i < jobs.length; i++) {
        try {
          subscriptionEngine.markRequested(jobs[i].sourceKey);
          subscriptionSourceProvider[jobs[i].sourceKey] = jobs[i].providerId;
          await subscriptionEngine.kick(jobs[i].sourceKey, jobs[i].providerId);
        } catch (err) { /* 刷新失败不影响保存结果，下一轮轮询再试 */ }
      }
    }

    // v1.7 FR-9：小米 MiMo Token Plan 订阅源（按地区路由 baseUrl + 凭据，地区互不串数据）
    // 凭据：XIAOMI_TOKEN_PLAN_CN/SGP/AMS_API_KEY 按地区优先，回退 XIAOMI_API_KEY；Bearer。
    // 主端点 GET /v1/tokenPlan/usage（月度 Credits 额度窗）；形态不符/失败回退 GET /v1/user/balance（token_balance/token_limit）。
    function xiaomiRegionKeyName(region) {
      return { cn: 'XIAOMI_TOKEN_PLAN_CN_API_KEY', sgp: 'XIAOMI_TOKEN_PLAN_SGP_API_KEY', ams: 'XIAOMI_TOKEN_PLAN_AMS_API_KEY' }[region];
    }
    async function resolveXiaomiRegionKey(region) {
      const primary = xiaomiRegionKeyName(region);
      return resolveWithFallback(primary ? [primary, 'XIAOMI_API_KEY'] : ['XIAOMI_API_KEY']);
    }

    async function fetchXiaomiTokenPlanUsage(region) {
      const key = await resolveXiaomiRegionKey(region);
      if (!key) {
        const credName = xiaomiRegionKeyName(region) || 'XIAOMI_TOKEN_PLAN_*_API_KEY';
        return { error: { kind: 'no-key', code: 'subscription.xiaomi-not-configured', message: t('error.subscription.xiaomi-not-configured', { credName: credName }) } };
      }
      const base = xiaomiRegionBaseUrl(region);
      const endpoints = [base + '/v1/tokenPlan/usage', base + '/v1/user/balance'];
      let lastStatus = null;
      for (let i = 0; i < endpoints.length; i++) {
        try {
          const res = await fetch(endpoints[i], {
            headers: { Authorization: 'Bearer ' + key },
            signal: timeoutSignal(HTTP_TIMEOUT_MS),
          });
          if (!res.ok) { lastStatus = res.status; continue; }
          const body = await res.json();
          const parsed = i === 0 ? parseXiaomiTokenPlanUsage(body, windowLabels) : parseXiaomiTokenPlanBalance(body, windowLabels);
          if (!parsed) continue; // 响应形态不符 → 尝试下一个端点
          return { data: { provider: 'xiaomi-' + region, plan: parsed.plan, windows: parsed.windows } };
        } catch (err) {
          if (i < endpoints.length - 1) continue;
          return { error: { kind: 'exception', message: String((err && err.message) || err) } };
        }
      }
      return { error: { kind: 'http', code: 'subscription.xiaomi-http', message: t('error.subscription.xiaomi-http', { value: lastStatus || '?' }) } };
    }

    // v1.7 FR-10：Together 本月真实账单（USD）。api.together.xyz 为主，api.together.ai 回退（A8 记录确认同源 API）。
    async function fetchTogetherBilling() {
      const key = await resolveCredentialValue('TOGETHER_API_KEY');
      if (!key) return { error: { kind: 'no-key', code: 'billing.together-not-configured', message: t('error.billing.together-not-configured') } };
      const hosts = ['https://api.together.xyz', 'https://api.together.ai'];
      let lastStatus = null;
      for (let i = 0; i < hosts.length; i++) {
        try {
          const res = await fetch(hosts[i] + '/billing/usage', {
            headers: { Authorization: 'Bearer ' + key },
            signal: timeoutSignal(HTTP_TIMEOUT_MS),
          });
          if (!res.ok) {
            lastStatus = res.status;
            if (i < hosts.length - 1) continue;
            return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }) } };
          }
          const body = await res.json();
          const spend = parseTogetherUsage(body);
          if (spend == null) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
          return { data: { kind: 'billing', spend: Math.round(spend * 100) / 100, currency: 'USD', note: t('host.actualMonthlyBillFromThe') } };
        } catch (err) {
          if (i < hosts.length - 1) continue;
          return { error: { kind: 'exception', message: String((err && err.message) || err) } };
        }
      }
      return { error: { kind: 'http', code: 'subscription.xiaomi-http', message: t('error.subscription.xiaomi-http', { value: lastStatus || '?' }) } };
    }

    // v1.7 FR-11：Fireworks 本周期真实账单。先 GET /v1/accounts 解析 account_id，
    // 主端点 billing/summary（美元）；404 → 回退 billingUsage（token 用量，无金额时降级展示用量）。
    async function fetchFireworksBilling() {
      const key = await resolveCredentialValue('FIREWORKS_API_KEY');
      if (!key) return { error: { kind: 'no-key', code: 'billing.fireworks-not-configured', message: t('error.billing.fireworks-not-configured') } };
      try {
        const accRes = await fetch('https://api.fireworks.ai/v1/accounts', {
          headers: { Authorization: 'Bearer ' + key },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (!accRes.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: accRes.status }) } };
        const accountId = parseFireworksAccountId(await accRes.json());
        if (!accountId) return { error: { kind: 'parse', code: 'billing.fireworks-account', message: t('error.billing.fireworks-account') } };
        const summaryRes = await fetch('https://api.fireworks.ai/v1/accounts/' + encodeURIComponent(accountId) + '/billing/summary?granularity=DAILY', {
          headers: { Authorization: 'Bearer ' + key },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (summaryRes.ok) {
          const spend = parseFireworksSummary(await summaryRes.json());
          if (spend == null) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
          return { data: { kind: 'billing', spend: Math.round(spend * 100) / 100, currency: 'USD', note: t('host.actualBillForThisPeriod') } };
        }
        if (summaryRes.status === 404) {
          const usageRes = await fetch('https://api.fireworks.ai/v1/accounts/' + encodeURIComponent(accountId) + '/billingUsage', {
            headers: { Authorization: 'Bearer ' + key },
            signal: timeoutSignal(HTTP_TIMEOUT_MS),
          });
          if (usageRes.ok) {
            const usage = parseFireworksUsage(await usageRes.json());
            if (usage != null) return { data: { kind: 'billing', usage: usage, usageUnit: 'tokens', currency: 'USD', note: t('host.actualUsageForThisPeriod') } };
            return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
          }
          return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: usageRes.status }) } };
        }
        return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: summaryRes.status }) } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    // v1.7 FR-12：AWS Bedrock 本月真实账单（SigV4 本地签名，密钥不出本机）。
    // Cost Explorer GetCostAndUsage（SERVICE=Amazon Bedrock，MONTHLY）→ 本月花费；
    // 预算% 可选：STS GetCallerIdentity → Budgets GetBudgets，失败静默（null）。
    function awsDateKey(d) {
      return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
    }

    async function resolveAwsCredentials() {
      const accessKeyId = await resolveCredentialValue('AWS_ACCESS_KEY_ID');
      const secretAccessKey = await resolveCredentialValue('AWS_SECRET_ACCESS_KEY');
      if (!accessKeyId || !secretAccessKey) return null;
      const sessionToken = await resolveCredentialValue('AWS_SESSION_TOKEN');
      return { accessKeyId: accessKeyId, secretAccessKey: secretAccessKey, sessionToken: sessionToken || null };
    }

    // AWS 管理面 JSON POST（SigV4）：返回 { ok, status, json }；JSON 解析失败按 null 处理（交由解析层判定）
    async function awsJsonPost(host, service, region, target, payload, aws) {
      const body = JSON.stringify(payload);
      const headers = awsSigV4Headers({
        method: 'POST', host: host, path: '/', query: '', body: body, service: service, region: region,
        accessKeyId: aws.accessKeyId, secretAccessKey: aws.secretAccessKey, sessionToken: aws.sessionToken,
        headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': target },
      });
      const res = await fetch('https://' + host + '/', {
        method: 'POST', headers: headers, body: body, signal: timeoutSignal(HTTP_TIMEOUT_MS),
      });
      let json = null;
      try { json = await res.json(); } catch (err) { /* 交由解析层判定结构异常 */ }
      return { ok: res.ok, status: res.status, json: json };
    }

    async function fetchBedrockBilling() {
      const aws = await resolveAwsCredentials();
      if (!aws) {
        return { error: { kind: 'no-key', code: 'billing.aws-not-configured', message: t('error.billing.aws-not-configured') } };
      }
      try {
        const now = new Date();
        const nextDay = new Date(now.getTime() + 86400 * 1000);
        const ce = await awsJsonPost('ce.us-east-1.amazonaws.com', 'ce', 'us-east-1', 'AWSInsightsIndexService.GetCostAndUsage', {
          TimePeriod: { Start: awsDateKey(now), End: awsDateKey(nextDay) },
          Granularity: 'MONTHLY',
          Filter: { Dimensions: { Key: 'SERVICE', Values: ['Amazon Bedrock'] } },
        }, aws);
        if (!ce.ok) return { error: { kind: 'http', code: 'billing.aws-http', message: t('error.billing.aws-http', { status: ce.status }) } };
        const spend = parseBedrockCost(ce.json);
        if (spend == null) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        let budgetPercent = null;
        try { budgetPercent = await fetchBedrockBudget(aws); } catch (err) { budgetPercent = null; } // 预算失败静默
        return { data: { kind: 'billing', spend: Math.round(spend * 100) / 100, budgetPercent: budgetPercent, currency: 'USD', note: t('host.actualMonthlyBillFromAWS') } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    async function fetchBedrockBudget(aws) {
      const query = 'Action=GetCallerIdentity&Version=2011-06-15';
      const headers = awsSigV4Headers({
        method: 'GET', host: 'sts.amazonaws.com', path: '/', query: query, body: '', service: 'sts', region: 'us-east-1',
        accessKeyId: aws.accessKeyId, secretAccessKey: aws.secretAccessKey, sessionToken: aws.sessionToken,
        headers: {},
      });
      const stsRes = await fetch('https://sts.amazonaws.com/?' + query, { headers: headers, signal: timeoutSignal(HTTP_TIMEOUT_MS) });
      if (!stsRes.ok) return null;
      const stsJson = await stsRes.json().catch(function () { return null; });
      const result = stsJson && stsJson.GetCallerIdentityResponse && stsJson.GetCallerIdentityResponse.GetCallerIdentityResult;
      const accountId = result && typeof result.Account === 'string' ? result.Account : null;
      if (!accountId) return null;
      const budgets = await awsJsonPost('budgets.amazonaws.com', 'budgets', 'us-east-1', 'AWSBudgetServiceGateway.GetBudgets', { AccountId: accountId, MaxResults: 10 }, aws);
      if (!budgets.ok || !budgets.json) return null;
      return parseBedrockBudget(budgets.json);
    }

    // v1.7 FR-13：Cloudflare Billable Usage（Alpha）。复用 CLOUDFLARE_API_KEY（需 Billing 读权限）+ CLOUDFLARE_ACCOUNT_ID。
    // 免费额度仅当接口显式返回 limit/allowance 字段时展示（拿不到只显示真实用量，绝不编造）；失败静默降级。
    async function fetchCloudflareBilling() {
      const key = await resolveCredentialValue('CLOUDFLARE_API_KEY');
      if (!key) return { error: { kind: 'no-key', code: 'billing.cloudflare-not-configured', message: t('error.billing.cloudflare-not-configured') } };
      const accountId = await resolveCredentialValue('CLOUDFLARE_ACCOUNT_ID');
      if (!accountId) return { error: { kind: 'no-key', code: 'billing.cloudflare-account', message: t('error.billing.cloudflare-account') } };
      try {
        const res = await fetch('https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) + '/billing/usage/paygo', {
          headers: { Authorization: 'Bearer ' + key },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (!res.ok) return { error: { kind: 'http', code: 'billing.cloudflare-http', message: t('error.billing.cloudflare-http', { status: res.status }) } };
        const parsed = parseCloudflareBilling(await res.json());
        if (!parsed) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        return { data: Object.assign({ kind: 'billing', currency: 'USD', note: t('host.actualMonthlyUsageFromThe') }, parsed) };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    // Hugging Face 本月 Inference 账单：Bearer HF_TOKEN（细粒度 token 需 Billing 读权限，否则 403）。
    // 凭据顺序 HF_TOKEN > HUGGING_FACE_HUB_TOKEN（与官方文档及社区实现一致）。
    async function fetchHuggingFaceBilling() {
      const key = await resolveWithFallback(['HF_TOKEN', 'HUGGING_FACE_HUB_TOKEN']);
      if (!key) return { error: { kind: 'no-key', code: 'billing.huggingface-not-configured', message: t('error.billing.huggingface-not-configured') } };
      try {
        const res = await fetch('https://huggingface.co/api/settings/billing/usage-v2', {
          headers: { Authorization: 'Bearer ' + key },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }) } };
        const spend = parseHuggingFaceBilling(await res.json());
        if (spend == null) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        return { data: { kind: 'billing', spend: spend, currency: 'USD', note: t('host.actualMonthlyBillFromHF') } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    // OpenAI 本月真实花费：官方 Costs API，只接受 Admin API Key（推理 Key 会 401/403）。
    // 一天一个桶，limit=31 一页就能盖住整月；has_more 时按 next_page 续翻，最多 3 页防失控。
    const OPENAI_COSTS_MAX_PAGES = 3;
    async function fetchOpenAIBilling() {
      const key = await resolveCredentialValue('OPENAI_ADMIN_KEY');
      if (!key) return { error: { kind: 'no-key', code: 'billing.openai-not-configured', message: t('error.billing.openai-not-configured') } };
      try {
        const base = 'https://api.openai.com/v1/organization/costs?start_time=' + utcMonthStartSeconds() + '&bucket_width=1d&limit=31';
        let spend = 0;
        let page = null;
        for (let i = 0; i < OPENAI_COSTS_MAX_PAGES; i++) {
          const res = await fetch(page ? base + '&page=' + encodeURIComponent(page) : base, {
            headers: { Authorization: 'Bearer ' + key },
            signal: timeoutSignal(HTTP_TIMEOUT_MS),
          });
          if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
          const parsed = parseOpenAICostsPage(await res.json());
          if (!parsed) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
          spend += parsed.spend;
          page = parsed.nextPage;
          if (!page) break;
        }
        if (page) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        return { data: { kind: 'billing', spend: Math.round(Math.max(0, spend) * 100) / 100, currency: 'USD', note: t('host.actualMonthlyBillFromOpenAI') } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    // Anthropic 本月花费：官方 Cost Report（legacy，Claude Console 组织可用），只接受 Admin Key。
    // 金额是「美分」的十进制字符串，按 UTC 日分桶，当天的桶要等当天结束才出现；分页 has_more/next_page。
    const ANTHROPIC_COST_MAX_PAGES = 3;
    function parseAnthropicCostPage(body) {
      if (!body || typeof body !== 'object' || !Array.isArray(body.data)) return null;
      let cents = 0;
      for (const bucket of body.data) {
        if (!bucket || !Array.isArray(bucket.results)) return null;
        for (const item of bucket.results) {
          if (!item || item.currency !== 'USD') return null;
          const v = parseSignedAmount(item.amount);
          if (v == null) return null;
          cents += v;
        }
      }
      const nextPage = body.has_more === true && typeof body.next_page === 'string' && body.next_page.length > 0 ? body.next_page : null;
      return { cents: cents, nextPage: nextPage };
    }
    async function fetchAnthropicBilling() {
      const key = await resolveCredentialValue('ANTHROPIC_ADMIN_KEY');
      if (!key) return { error: { kind: 'no-key', code: 'billing.anthropic-not-configured', message: t('error.billing.anthropic-not-configured') } };
      try {
        const start = new Date(utcMonthStartSeconds() * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
        const base = 'https://api.anthropic.com/v1/organizations/cost_report?starting_at=' + encodeURIComponent(start) + '&bucket_width=1d&limit=31';
        let cents = 0;
        let page = null;
        for (let i = 0; i < ANTHROPIC_COST_MAX_PAGES; i++) {
          const res = await fetch(page ? base + '&page=' + encodeURIComponent(page) : base, {
            headers: { 'x-api-key': key, 'anthropic-version': '2026-10-21', Accept: 'application/json' },
            signal: timeoutSignal(HTTP_TIMEOUT_MS),
          });
          if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
          const parsed = parseAnthropicCostPage(await res.json());
          if (!parsed) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
          cents += parsed.cents;
          page = parsed.nextPage;
          if (!page) break;
        }
        if (page) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        return { data: { kind: 'billing', spend: round2(Math.max(0, cents / 100)), currency: 'USD', note: t('host.actualMonthlyBillFromAnthropic') } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    // xAI：Management API。先用 Key 校验接口拿团队 id（SCOPE_TEAM 的 scopeId，回退已弃用的 teamId），
    // 再读预付余额 total.val（美分，购买记为负数，所以取相反数）与本计费周期后付费账单预览 amountAfterVat（美分）。
    function parseXaiPrepaidBalance(body) {
      const v = body && body.total ? parseSignedAmount(body.total.val) : null;
      return v == null ? null : round2(-v / 100);
    }
    function parseXaiInvoicePreview(body) {
      const inv = body && body.coreInvoice;
      const v = inv ? parseSignedAmount(inv.amountAfterVat) : null;
      return v == null ? null : round2(v / 100);
    }
    async function fetchXaiBilling() {
      const key = await resolveCredentialValue('XAI_MANAGEMENT_KEY');
      if (!key) return { error: { kind: 'no-key', code: 'billing.xai-not-configured', message: t('error.billing.xai-not-configured') } };
      try {
        const who = await getJsonWithKey('https://management-api.x.ai/auth/management-keys/validation', key);
        if (who.error) return who;
        const info = who.body || {};
        const team = info.scope === 'SCOPE_TEAM' && typeof info.scopeId === 'string' && info.scopeId ? info.scopeId
          : (typeof info.teamId === 'string' && info.teamId ? info.teamId : null);
        if (!team) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        const base = 'https://management-api.x.ai/v1/billing/teams/' + encodeURIComponent(team);
        const bal = await getJsonWithKey(base + '/prepaid/balance', key);
        if (bal.error) return bal;
        const prepaid = parseXaiPrepaidBalance(bal.body);
        if (prepaid == null) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        const inv = await getJsonWithKey(base + '/postpaid/invoice/preview', key);
        if (inv.error) return inv;
        const spend = parseXaiInvoicePreview(inv.body);
        if (spend == null) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        return { data: { kind: 'billing', spend: Math.max(0, spend), currency: 'USD', note: t('host.xaiInvoiceAndPrepaid'), prepaidBalance: prepaid } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    // Baseten：官方 GET /v1/billing/usage_summary，[start, end) 按 UTC 零点；取 Model APIs 的 total（美元，已扣 credits）
    async function fetchBasetenBilling() {
      const key = await resolveProviderApiKey('baseten', ['BASETEN_API_KEY']);
      if (!key) return { error: { kind: 'no-key', code: 'billing.baseten-not-configured', message: t('error.billing.baseten-not-configured') } };
      try {
        const now = new Date();
        const start = new Date(utcMonthStartSeconds() * 1000).toISOString().slice(0, 10);
        const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString().slice(0, 10);
        const r = await getJsonWithKey('https://api.baseten.co/v1/billing/usage_summary?start_date=' + start + '&end_date=' + end, key);
        if (r.error) return r;
        const total = r.body && r.body.model_apis_usage ? parseSignedAmount(r.body.model_apis_usage.total) : null;
        if (total == null) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        return { data: { kind: 'billing', spend: round2(Math.max(0, total)), currency: 'USD', note: t('host.actualMonthlyBillFromBaseten') } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    // 七牛云 AI：官方 GET /v4/stat/usage/apikey/cost?type=month，正式 sk- Key 只返回该 Key 的本月花费（人民币，标准价）
    async function fetchQiniuBilling() {
      const key = await resolveProviderApiKey('qiniu', ['QINIU_API_KEY']);
      if (!key) return { error: { kind: 'no-key', code: 'billing.qiniu-not-configured', message: t('error.billing.qiniu-not-configured') } };
      try {
        const r = await getJsonWithKey('https://api.qnaigc.com/v4/stat/usage/apikey/cost?type=month', key);
        if (r.error) return r;
        const keys = r.body && r.body.status !== false && r.body.data && Array.isArray(r.body.data.api_keys) ? r.body.data.api_keys : null;
        if (!keys) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        let fee = 0;
        for (const k of keys) {
          const v = k ? parseSignedAmount(k.total_fee) : null;
          if (v == null) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
          fee += v;
        }
        return { data: { kind: 'billing', spend: round2(Math.max(0, fee)), currency: 'CNY', note: t('host.actualMonthlyBillFromQiniu') } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    // GitHub Copilot：剩余高级请求额度来自 VS Code Copilot 客户端使用的接口
    // GET https://api.github.com/copilot_internal/user。该接口没有公开文档，GitHub 可能改或关。
    // 凭据是 DSH 已保存的 COPILOT_GITHUB_TOKEN，请求头与官方客户端一致：Authorization: token <token>。
    async function fetchGitHubCopilotUsage() {
      const key = await resolveProviderKey(['COPILOT_GITHUB_TOKEN']);
      if (!key) return subscriptionProviderError('no-key', 'GitHub Copilot', 'COPILOT_GITHUB_TOKEN');
      try {
        const res = await fetch('https://api.github.com/copilot_internal/user', {
          headers: { Authorization: 'token ' + key, Accept: 'application/json', 'X-GitHub-Api-Version': '2025-04-01' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403) return subscriptionProviderError('auth', 'GitHub Copilot', 'COPILOT_GITHUB_TOKEN');
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        const body = await res.json();
        const snap = body && body.quota_snapshots && body.quota_snapshots.premium_interactions;
        if (!snap || typeof snap !== 'object') return subscriptionProviderError('unrecognized', 'GitHub Copilot', 'COPILOT_GITHUB_TOKEN');
        const plan = typeof body.copilot_plan === 'string' && body.copilot_plan ? body.copilot_plan : 'GitHub Copilot';
        if (snap.unlimited === true) {
          const remaining = parseSignedAmount(snap.remaining);
          if (remaining == null) return subscriptionProviderError('unrecognized', 'GitHub Copilot', 'COPILOT_GITHUB_TOKEN');
          return { data: { provider: 'github-copilot', plan: plan, windows: [], expiryAt: null, balance: remaining, balanceUnit: 'credits', balanceCurrency: null, balanceResetsAt: null, prepaidBalance: null } };
        }
        const pct = parseSignedAmount(snap.percent_remaining);
        if (pct == null || pct < 0 || pct > 100) return subscriptionProviderError('unrecognized', 'GitHub Copilot', 'COPILOT_GITHUB_TOKEN');
        const resetMs = typeof body.quota_reset_date === 'string' ? Date.parse(body.quota_reset_date) : NaN;
        return { data: {
          provider: 'github-copilot', plan: plan, expiryAt: null,
          windows: [{ key: 'monthly', label: '月', usedPercent: Math.round(Math.max(0, Math.min(100, 100 - pct))), resetsAt: Number.isFinite(resetMs) ? resetMs : null }],
          balance: null, balanceUnit: null, balanceCurrency: null, balanceResetsAt: null, prepaidBalance: null,
        } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    // v0：官方 GET https://api.v0.dev/v1/user/billing。定价页写明 credits 按美元计。
    // token 形态读 balance.remaining / balance.total；legacy 形态读 remaining / limit。
    // 结转后 remaining 可以大于 total，这时不编一个月度百分比，改显示剩余 credits。
    function v0ResetMs(value) {
      const ms = normalizeResetAt(value);
      return ms;
    }
    async function fetchV0Usage() {
      const key = await resolveProviderApiKey('v0', ['V0_API_KEY']);
      if (!key) return subscriptionProviderError('no-key', 'v0', 'V0_API_KEY');
      try {
        const res = await fetch('https://api.v0.dev/v1/user/billing', {
          headers: { Authorization: 'Bearer ' + key, Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403) return subscriptionProviderError('auth', 'v0', 'V0_API_KEY');
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        const body = await res.json();
        const data = body && body.data;
        if (!data || typeof data !== 'object') return subscriptionProviderError('unrecognized', 'v0', 'V0_API_KEY');
        const plan = typeof data.plan === 'string' && data.plan ? data.plan : 'v0';
        let remaining = null;
        let total = null;
        let reset = null;
        let prepaid = null;
        if (data.balance && typeof data.balance === 'object') {
          remaining = parseSignedAmount(data.balance.remaining);
          total = parseSignedAmount(data.balance.total);
          reset = data.billingCycle ? v0ResetMs(data.billingCycle.end) : null;
          prepaid = data.onDemand ? parseSignedAmount(data.onDemand.balance) : null;
        } else if (data.remaining != null || data.limit != null) {
          remaining = parseSignedAmount(data.remaining);
          total = parseSignedAmount(data.limit);
          reset = v0ResetMs(data.reset);
        } else {
          return subscriptionProviderError('unrecognized', 'v0', 'V0_API_KEY');
        }
        if (remaining == null) return subscriptionProviderError('unrecognized', 'v0', 'V0_API_KEY');
        const windows = [];
        if (total != null && total > 0 && remaining <= total) {
          windows.push({ key: 'monthly', label: '月', usedPercent: Math.round(Math.max(0, Math.min(100, ((total - remaining) / total) * 100))), resetsAt: reset });
        }
        return { data: {
          provider: 'v0', plan: plan, expiryAt: null, windows: windows,
          balance: windows.length ? null : remaining, balanceUnit: windows.length ? null : 'credits', balanceCurrency: windows.length ? null : 'USD',
          balanceResetsAt: windows.length ? null : reset, prepaidBalance: prepaid,
        } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    // Qoder：官方 CLI 先 POST /api/v1/jobToken/exchange（personal_token），再 GET /api/v2/quota/usage。
    // totalUsagePercentage 是 0–1。国际站与中国站账号不通，各用各的 PAT 和域名。
    function qoderUsedPercent(value) {
      const n = parseSignedAmount(value);
      if (n == null || n < 0) return null;
      // 官方 CLI：0–1 先乘 100，再按百分数显示；超过 100 视为无法识别。
      const pct = n <= 1 ? n * 100 : n;
      if (pct > 100) return null;
      return Math.round(pct);
    }
    async function fetchQoderUsage(region) {
      const cn = region === 'cn';
      const providerName = cn ? 'Qoder CN' : 'Qoder';
      const credential = cn ? 'QODERCN_PERSONAL_ACCESS_TOKEN' : 'QODER_PERSONAL_ACCESS_TOKEN';
      const host = cn ? 'https://openapi.qoder.com.cn' : 'https://openapi.qoder.sh';
      const pat = await resolveProviderKey([credential]);
      if (!pat) return subscriptionProviderError('no-key', providerName, credential);
      try {
        const exchanged = await fetch(host + '/api/v1/jobToken/exchange', {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'Cache-Control': 'no-cache, no-store' },
          body: JSON.stringify({ personal_token: pat }),
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (exchanged.status === 401 || exchanged.status === 403) return subscriptionProviderError('auth', providerName, credential);
        if (!exchanged.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: exchanged.status }), params: { status: exchanged.status } } };
        const tokenBody = await exchanged.json();
        const tokenSrc = tokenBody && tokenBody.data && typeof tokenBody.data === 'object' ? tokenBody.data : tokenBody;
        const job = tokenSrc && (tokenSrc.token || tokenSrc.device_token || tokenSrc.access_token);
        if (typeof job !== 'string' || job.length === 0) return subscriptionProviderError('unrecognized', providerName, credential);
        const res = await fetch(host + '/api/v2/quota/usage', {
          headers: { Authorization: 'Bearer ' + job, Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403) return subscriptionProviderError('auth', providerName, credential);
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        const rawUsage = await res.json();
        const body = rawUsage && rawUsage.data && typeof rawUsage.data === 'object' && rawUsage.totalUsagePercentage == null && rawUsage.total_usage_percentage == null ? rawUsage.data : rawUsage;
        const usageType = body && (body.usageType || body.usage_type);
        if (usageType != null && usageType !== 'credits') return subscriptionProviderError('unrecognized', providerName, credential);
        const pct = qoderUsedPercent(body && (body.totalUsagePercentage != null ? body.totalUsagePercentage : body.total_usage_percentage));
        if (pct == null) return subscriptionProviderError('unrecognized', providerName, credential);
        const expires = normalizeResetAt(body.expiresAt != null ? body.expiresAt : body.expires_at);
        const reset = expires != null && expires < 4102444800000 ? expires : null;
        const plan = typeof (body.userType || body.user_type) === 'string' ? (body.userType || body.user_type) : providerName;
        return { data: {
          provider: cn ? 'qoder-cn' : 'qoder', plan: plan, expiryAt: null,
          windows: [{ key: 'monthly', label: '月', usedPercent: pct, resetsAt: reset }],
          balance: null, balanceUnit: null, balanceCurrency: null, balanceResetsAt: null, prepaidBalance: null,
        } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    function sessionData(provider, parsed) {
      return { data: {
        provider: provider, plan: parsed.plan, expiryAt: null, windows: parsed.windows || [],
        balance: typeof parsed.balance === 'number' ? parsed.balance : null,
        balanceUnit: parsed.balanceUnit || null,
        balanceCurrency: parsed.balanceCurrency || null,
        balanceResetsAt: parsed.balanceResetsAt || null,
        prepaidBalance: null,
      } };
    }
    function headerValue(res, name) {
      try {
        if (res && res.headers && typeof res.headers.get === 'function') return res.headers.get(name);
      } catch (err) { /* 桩响应可能没有 headers */ }
      return null;
    }
    function cookieJwt(res) {
      const raw = headerValue(res, 'set-cookie') || '';
      const match = String(raw).match(/(?:^|,\s*)stytch_session_jwt=([^;]+)/);
      return match ? match[1] : null;
    }
    async function fetchCursorUsage() {
      const pasted = await resolveProviderKey(['CURSOR_SESSION_TOKEN']);
      const local = pasted ? null : readCursorAccessToken();
      const cookie = cursorSessionCookie(pasted || local || '');
      if (!cookie) return subscriptionProviderError('no-key', 'Cursor', 'CURSOR_SESSION_TOKEN');
      try {
        const res = await fetch('https://cursor.com/api/usage-summary', {
          headers: { Cookie: cookie, Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' },
          redirect: 'manual',
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) return subscriptionProviderError('auth', 'Cursor', 'CURSOR_SESSION_TOKEN');
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        const parsed = parseCursorUsageSummary(await res.json());
        if (!parsed) return subscriptionProviderError('unrecognized', 'Cursor', 'CURSOR_SESSION_TOKEN');
        return sessionData('cursor', parsed);
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    async function fetchWorkbuddyUsage(kind) {
      const global = kind === 'global';
      const codebuddy = kind === 'codebuddy';
      const provider = codebuddy ? 'codebuddy' : (global ? 'workbuddy-global' : 'workbuddy');
      const name = codebuddy ? 'CodeBuddy' : (global ? 'WorkBuddy Global' : 'WorkBuddy');
      const credential = codebuddy ? 'CODEBUDDY_ACCESS_TOKEN' : (global ? 'WORKBUDDY_GLOBAL_ACCESS_TOKEN' : 'WORKBUDDY_ACCESS_TOKEN');
      const host = codebuddy ? 'https://www.codebuddy.cn' : (global ? 'https://www.workbuddy.ai' : 'https://www.workbuddy.cn');
      const pasted = await resolveProviderKey([credential]);
      const local = pasted ? null : (codebuddy ? readCodebuddyLogin() : readWorkbuddyLogin(global ? 'global' : 'cn'));
      const secret = pasted || (local && local.token) || '';
      if (!secret) return subscriptionProviderError('no-key', name, credential);
      const cookie = secret.indexOf('=') >= 0;
      try {
        const headers = {
          Accept: 'application/json', 'Content-Type': 'application/json', 'Cache-Control': 'no-cache, no-store',
          'User-Agent': cookie ? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' : 'WorkBuddy/5.13.1',
        };
        if (cookie) headers.Cookie = cookieHeader(secret);
        else headers.Authorization = 'Bearer ' + secret;
        if (!cookie && local && local.uid) headers['X-User-Id'] = local.uid;
        const res = await fetch(host + '/billing/meter/get-user-resource-summary', {
          method: 'POST', headers: headers, body: '{}', redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) return subscriptionProviderError('auth', name, credential);
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        const parsed = parseWorkbuddySummary(await res.json());
        if (!parsed) return subscriptionProviderError('unrecognized', name, credential);
        if (codebuddy) parsed.plan = parsed.plan === 'WorkBuddy' ? 'CodeBuddy' : parsed.plan;
        return sessionData(provider, parsed);
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    async function traeEntitlement(jwt, cookie) {
      const headers = {
        Accept: 'application/json', 'Content-Type': 'application/json', Authorization: 'Cloud-IDE-JWT ' + jwt,
        Origin: 'https://www.trae.cn', Referer: 'https://www.trae.cn/', 'Cache-Control': 'no-cache, no-store',
      };
      if (cookie) headers.Cookie = cookie;
      const res = await fetch('https://api.trae.cn/trae/api/v2/pay/user_current_entitlement_list', {
        method: 'POST', headers: headers, body: JSON.stringify({ require_usage: true, full_data: true }),
        redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
      });
      if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) return { auth: true };
      if (!res.ok) return { http: res.status };
      const body = await res.json();
      if (body && (body.code === 1001 || body.code === 401)) return { auth: true };
      const parsed = parseTraeEntitlement(body) || parseTraeIdeUsage(body);
      return parsed ? { parsed: parsed } : { bad: true };
    }
    async function fetchTraeUsage() {
      const pasted = await resolveProviderKey(['TRAE_SESSION']);
      const local = pasted ? null : readTraeCliToken();
      if (!pasted && !local) return subscriptionProviderError('no-key', 'Trae', 'TRAE_SESSION');
      try {
        let jwt = local || '';
        let cookie = null;
        if (pasted && pasted.indexOf('=') >= 0) {
          cookie = cookieHeader(pasted);
          const exchanged = await fetch('https://api.trae.cn/cloudide/api/v3/common/GetUserToken', {
            method: 'POST',
            headers: { Cookie: cookie, Accept: 'application/json', 'Content-Type': 'application/json', Origin: 'https://www.trae.cn', Referer: 'https://www.trae.cn/' },
            body: '{}', redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
          });
          if (exchanged.status === 401 || exchanged.status === 403 || (exchanged.status >= 300 && exchanged.status < 400)) return subscriptionProviderError('auth', 'Trae', 'TRAE_SESSION');
          if (!exchanged.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: exchanged.status }), params: { status: exchanged.status } } };
          const tokenBody = await exchanged.json();
          jwt = tokenBody && tokenBody.Result && typeof tokenBody.Result.Token === 'string' ? tokenBody.Result.Token : '';
          if (!jwt) return subscriptionProviderError(tokenBody && tokenBody.code === 1001 ? 'auth' : 'unrecognized', 'Trae', 'TRAE_SESSION');
        } else if (pasted) {
          jwt = pasted;
        }
        const result = await traeEntitlement(jwt, cookie);
        if (result.auth) return subscriptionProviderError('auth', 'Trae', 'TRAE_SESSION');
        if (result.http) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: result.http }), params: { status: result.http } } };
        if (!result.parsed) return subscriptionProviderError('unrecognized', 'Trae', 'TRAE_SESSION');
        return sessionData('trae', result.parsed);
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    async function fetchLongcatUsage() {
      const raw = await resolveProviderKey(['LONGCAT_SESSION_COOKIE']);
      const cookie = cookieHeader(raw, 'passport_token_key');
      if (!cookie) return subscriptionProviderError('no-key', 'LongCat', 'LONGCAT_SESSION_COOKIE');
      try {
        const headers = { Cookie: cookie, Accept: 'application/json', Origin: 'https://longcat.chat', Referer: 'https://longcat.chat/', 'Cache-Control': 'no-cache, no-store' };
        const current = await fetch('https://longcat.chat/api/v1/user-current', { headers: headers, redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS) });
        if (current.status === 401 || current.status === 403 || (current.status >= 300 && current.status < 400)) return subscriptionProviderError('auth', 'LongCat', 'LONGCAT_SESSION_COOKIE');
        if (!current.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: current.status }), params: { status: current.status } } };
        const summary = await fetch('https://longcat.chat/api/pay/quota/metering/token-packs/summary', {
          method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: '{}',
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (summary.status === 401 || summary.status === 403) return subscriptionProviderError('auth', 'LongCat', 'LONGCAT_SESSION_COOKIE');
        if (!summary.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: summary.status }), params: { status: summary.status } } };
        const parsed = parseLongcatSummary(await summary.json());
        if (!parsed) return subscriptionProviderError('unrecognized', 'LongCat', 'LONGCAT_SESSION_COOKIE');
        return sessionData('longcat', parsed);
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    async function fetchScnetUsage() {
      const raw = await resolveProviderKey(['SCNET_CONSOLE_COOKIE']);
      const cookie = cookieHeader(raw);
      if (!cookie) return subscriptionProviderError('no-key', 'SCNet Token Plan', 'SCNET_CONSOLE_COOKIE');
      try {
        const res = await fetch('https://www.scnet.cn/acx/charge/account/currentuser/tokenplan/list', {
          headers: { Cookie: cookie, Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' },
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) return subscriptionProviderError('auth', 'SCNet Token Plan', 'SCNET_CONSOLE_COOKIE');
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        const parsed = parseScnetPlans(await res.json());
        if (!parsed) return subscriptionProviderError('unrecognized', 'SCNet Token Plan', 'SCNET_CONSOLE_COOKIE');
        return sessionData('scnet-token-plan', parsed);
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    async function fetchJetbrainsUsage() {
      const parsed = readJetbrainsQuota();
      if (!parsed) return subscriptionProviderError('no-key', 'JetBrains AI', 'JetBrains AI Assistant');
      return sessionData('jetbrains-ai', parsed);
    }
    async function fetchZedUsage() {
      const creds = parseZedCredentials(await resolveProviderKey(['ZED_CREDENTIALS']) || '');
      if (!creds) return subscriptionProviderError('no-key', 'Zed', 'ZED_CREDENTIALS');
      try {
        const res = await fetch('https://cloud.zed.dev/client/users/me', {
          headers: { Authorization: creds.userId + ' ' + creds.accessToken, Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403) return subscriptionProviderError('auth', 'Zed', 'ZED_CREDENTIALS');
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        const parsed = parseZedUser(await res.json());
        if (!parsed) return subscriptionProviderError('unrecognized', 'Zed', 'ZED_CREDENTIALS');
        return sessionData('zed', parsed);
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    async function fetchWindsurfUsage() {
      const session = parseWindsurfSession(await resolveProviderKey(['WINDSURF_SESSION']) || '');
      if (session) {
        try {
          const res = await fetch('https://windsurf.com/_backend/exa.seat_management_pb.SeatManagementService/GetPlanStatus', {
            method: 'POST',
            headers: {
              Accept: 'application/json', 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1',
              Origin: 'https://windsurf.com', Referer: 'https://windsurf.com/profile',
              'x-auth-token': session.session, 'x-devin-session-token': session.session,
              'x-devin-auth1-token': session.auth1, 'x-devin-account-id': session.account, 'x-devin-primary-org-id': session.org,
            },
            body: JSON.stringify({ authToken: session.session, includeTopUpStatus: true }),
            signal: timeoutSignal(HTTP_TIMEOUT_MS),
          });
          if (res.status === 401 || res.status === 403) return subscriptionProviderError('auth', 'Windsurf', 'WINDSURF_SESSION');
          if (res.ok) {
            const parsed = parseWindsurfPlan(await res.json());
            if (parsed) return sessionData('windsurf', parsed);
          }
        } catch (err) {
          return { error: { kind: 'exception', message: String((err && err.message) || err) } };
        }
      }
      const cached = readWindsurfCachedPlan();
      if (cached) return sessionData('windsurf', cached);
      if (!session) return subscriptionProviderError('no-key', 'Windsurf', 'WINDSURF_SESSION');
      return subscriptionProviderError('unrecognized', 'Windsurf', 'WINDSURF_SESSION');
    }
    async function fetchAugmentUsage() {
      const pasted = await resolveProviderKey(['AUGMENT_SESSION_COOKIE']);
      const local = pasted ? null : readAugmentSession();
      const secret = pasted || local || '';
      if (!secret) return subscriptionProviderError('no-key', 'Augment', 'AUGMENT_SESSION_COOKIE');
      try {
        const headers = { Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' };
        if (secret.indexOf('=') >= 0) headers.Cookie = cookieHeader(secret);
        else headers.Authorization = 'Bearer ' + secret;
        const res = await fetch('https://app.augmentcode.com/api/credits', { headers: headers, redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS) });
        if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) return subscriptionProviderError('auth', 'Augment', 'AUGMENT_SESSION_COOKIE');
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        const parsed = parseAugmentCredits(await res.json());
        if (!parsed) return subscriptionProviderError('unrecognized', 'Augment', 'AUGMENT_SESSION_COOKIE');
        return sessionData('augment', parsed);
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    async function fetchAntigravityUsage() {
      const parsed = parseAgyUsage(readAgyUsageJson());
      if (!parsed) return subscriptionProviderError('no-key', 'Antigravity', 'agy usage --json');
      return sessionData('antigravity', parsed);
    }
    function perplexityCookie(raw) {
      if (!raw) return null;
      if (raw.indexOf('=') >= 0) return cookieHeader(raw);
      return '__Secure-next-auth.session-token=' + raw + '; next-auth.session-token=' + raw + '; __Secure-authjs.session-token=' + raw + '; authjs.session-token=' + raw;
    }
    async function fetchPerplexityUsage() {
      const cookie = perplexityCookie(await resolveProviderKey(['PERPLEXITY_SESSION_TOKEN']));
      if (!cookie) return subscriptionProviderError('no-key', 'Perplexity', 'PERPLEXITY_SESSION_TOKEN');
      try {
        const res = await fetch('https://www.perplexity.ai/rest/billing/credits?version=2.18&source=default', {
          headers: { Cookie: cookie, Accept: 'application/json', Origin: 'https://www.perplexity.ai', Referer: 'https://www.perplexity.ai/account/usage', 'Cache-Control': 'no-cache, no-store' },
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) return subscriptionProviderError('auth', 'Perplexity', 'PERPLEXITY_SESSION_TOKEN');
        if (res.status === 404) return subscriptionProviderError('no-plan', 'Perplexity', 'PERPLEXITY_SESSION_TOKEN');
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        const parsed = parsePerplexityCredits(await res.json());
        if (!parsed) return subscriptionProviderError('unrecognized', 'Perplexity', 'PERPLEXITY_SESSION_TOKEN');
        return sessionData('perplexity', parsed);
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    async function fetchSiliconflowCnBalance() {
      const raw = await resolveProviderKey(['SILICONFLOW_CN_SESSION_COOKIE']);
      const cookie = cookieHeader(raw, '__SF_auth.session-token');
      if (!cookie) return balanceNoKey('SILICONFLOW_CN_SESSION_COOKIE');
      try {
        const bill = await fetch('https://cloud.siliconflow.cn/me/expensebill', {
          headers: { Cookie: cookie, Accept: 'text/html,application/json', 'Cache-Control': 'no-cache, no-store' },
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (bill.status === 401 || bill.status === 403 || (bill.status >= 300 && bill.status < 400)) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: bill.status }), params: { status: bill.status } } };
        const subject = headerValue(bill, 'x-subject-id');
        if (!subject) return balanceParseError();
        const res = await fetch('https://cloud.siliconflow.cn/walletd-server/api/v1/subject/profile/peek', {
          headers: { Cookie: cookie, Accept: 'application/json', 'x-subject-id': subject, 'Cache-Control': 'no-cache, no-store' },
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (!res.ok) return balanceHttpError(res.status);
        const parsed = parseSiliconflowWallet(await res.json(), 'CNY');
        if (!parsed) return balanceParseError();
        return { data: parsed };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    async function fetchTypesafeBalance() {
      const raw = await resolveProviderKey(['TYPESAFE_SESSION_COOKIE']);
      const cookie = cookieHeader(raw);
      if (!cookie) return balanceNoKey('TYPESAFE_SESSION_COOKIE');
      try {
        const res = await fetch('https://console.typesafe.ai/api/billing/overview', {
          headers: {
            Cookie: cookie, Accept: 'application/json', Origin: 'https://console.typesafe.ai',
            Referer: 'https://console.typesafe.ai/billing', 'Sec-Fetch-Site': 'same-origin',
            'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'empty',
            'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
            'Cache-Control': 'no-cache, no-store',
          },
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) return balanceHttpError(res.status);
        if (!res.ok) return balanceHttpError(res.status);
        const parsed = parseTypesafeBilling(await res.json());
        if (!parsed) return balanceParseError();
        return { data: parsed };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    async function fetchLovableBalance() {
      const key = await resolveProviderApiKey('lovable', ['LOVABLE_API_KEY']);
      if (!key) return balanceNoKey('LOVABLE_API_KEY');
      const headers = { 'Lovable-API-Key': key, 'Lovable-Version': '2026-09-11', Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' };
      try {
        const listed = await fetch('https://api.lovable.dev/v1/workspaces', { headers: headers, signal: timeoutSignal(HTTP_TIMEOUT_MS) });
        if (!listed.ok) return balanceHttpError(listed.status);
        const workspaceId = lovableWorkspaceId(await listed.json());
        if (!workspaceId) return balanceParseError();
        const res = await fetch('https://api.lovable.dev/v1/workspaces/' + encodeURIComponent(workspaceId) + '/credits/balance', {
          headers: headers, signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (!res.ok) return balanceHttpError(res.status);
        const parsed = parseLovableCredits(await res.json());
        if (!parsed) return balanceParseError();
        return { data: parsed };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    async function fetchQianfanUsage() {
      const cookie = cookieHeader(await resolveProviderKey(['QIANFAN_CONSOLE_COOKIE']));
      if (!cookie) return subscriptionProviderError('no-key', 'Baidu Qianfan', 'QIANFAN_CONSOLE_COOKIE');
      try {
        const res = await fetch('https://console.bce.baidu.com/api/qianfan/charge/tokenPlanPersonal/resource', {
          headers: {
            Cookie: cookie, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest',
            Referer: 'https://console.bce.baidu.com/qianfan/resource/token-plan',
            'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
            'Cache-Control': 'no-cache, no-store',
          },
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) return subscriptionProviderError('auth', 'Baidu Qianfan', 'QIANFAN_CONSOLE_COOKIE');
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        const parsed = parseQianfanPlan(await res.json());
        if (!parsed) return subscriptionProviderError('no-plan', 'Baidu Qianfan', 'QIANFAN_CONSOLE_COOKIE');
        return sessionData('qianfan', parsed);
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    let sensenovaAccess = '';
    let sensenovaAccessUntil = 0;
    let sensenovaRefreshMem = '';
    async function sensenovaAccessToken() {
      const stored = await resolveProviderKey(['SENSENOVA_REFRESH_TOKEN']);
      const refresh = sensenovaRefreshMem || stored;
      if (!refresh) return null;
      if (sensenovaAccess && Date.now() < sensenovaAccessUntil - 60000 && (!stored || stored === sensenovaRefreshMem || !sensenovaRefreshMem)) {
        return sensenovaAccess;
      }
      const body = 'grant_type=refresh_token&client_id=nova&refresh_token=' + encodeURIComponent(refresh);
      const res = await fetch('https://signin.sensecore.cn/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: body, signal: timeoutSignal(HTTP_TIMEOUT_MS),
      });
      if (res.status === 400 || res.status === 401 || res.status === 403) return { auth: true };
      if (!res.ok) return { http: res.status };
      const json = await res.json();
      const access = json && typeof json.access_token === 'string' ? json.access_token : '';
      if (!access) return { parse: true };
      const nextRefresh = json && typeof json.refresh_token === 'string' ? json.refresh_token : '';
      const expires = json && typeof json.expires_in === 'number' && json.expires_in > 0 ? json.expires_in : 10800;
      sensenovaAccess = access;
      sensenovaAccessUntil = Date.now() + expires * 1000;
      if (nextRefresh) {
        sensenovaRefreshMem = nextRefresh;
        if (nextRefresh !== stored && typeof ctx.credentials.set === 'function') {
          try { await ctx.credentials.set('SENSENOVA_REFRESH_TOKEN', nextRefresh); } catch (err) { /* 本进程仍用内存里的新令牌 */ }
        }
      } else {
        sensenovaRefreshMem = refresh;
      }
      return access;
    }
    async function fetchSensenovaUsage() {
      try {
        const token = await sensenovaAccessToken();
        if (!token) return subscriptionProviderError('no-key', 'SenseNova', 'SENSENOVA_REFRESH_TOKEN');
        if (token && token.auth) return subscriptionProviderError('auth', 'SenseNova', 'SENSENOVA_REFRESH_TOKEN');
        if (token && token.http) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: token.http }), params: { status: token.http } } };
        if (token && token.parse) return subscriptionProviderError('unrecognized', 'SenseNova', 'SENSENOVA_REFRESH_TOKEN');
        const res = await fetch('https://platform.sensenova.cn/lite/console/v1/tokenplan/pool-usage', {
          headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', Referer: 'https://platform.sensenova.cn/console', 'Cache-Control': 'no-cache, no-store' },
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403) {
          sensenovaAccess = '';
          return subscriptionProviderError('auth', 'SenseNova', 'SENSENOVA_REFRESH_TOKEN');
        }
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        const parsed = parseSensenovaPools(await res.json());
        if (!parsed) return subscriptionProviderError('unrecognized', 'SenseNova', 'SENSENOVA_REFRESH_TOKEN');
        return sessionData('sensenova', parsed);
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    async function geminiAccessToken() {
      const creds = readGeminiOauthCreds();
      if (!creds) return null;
      const fresh = creds.accessToken && (creds.expiryMs == null || creds.expiryMs > Date.now() + 60000);
      if (fresh) return creds.accessToken;
      if (!creds.refreshToken) return creds.accessToken || null;
      const client = readGeminiOauthClient();
      if (!client) return creds.accessToken ? { auth: true } : null;
      const body = 'client_id=' + encodeURIComponent(client.clientId)
        + '&client_secret=' + encodeURIComponent(client.clientSecret)
        + '&refresh_token=' + encodeURIComponent(creds.refreshToken)
        + '&grant_type=refresh_token';
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: body, signal: timeoutSignal(HTTP_TIMEOUT_MS),
      });
      if (!res.ok) return { auth: true };
      const json = await res.json();
      return json && typeof json.access_token === 'string' && json.access_token ? json.access_token : { auth: true };
    }
    async function fetchGoogleUsage() {
      try {
        const token = await geminiAccessToken();
        if (!token) return subscriptionProviderError('no-key', 'Google', 'gemini');
        if (token && token.auth) return subscriptionProviderError('auth', 'Google', 'gemini');
        const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json' };
        const loaded = await fetch('https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist', {
          method: 'POST', headers: headers, body: '{}', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (loaded.status === 401 || loaded.status === 403) return subscriptionProviderError('auth', 'Google', 'gemini');
        if (!loaded.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: loaded.status }), params: { status: loaded.status } } };
        const project = geminiProjectId(await loaded.json());
        if (!project) return subscriptionProviderError('unrecognized', 'Google', 'gemini');
        const res = await fetch('https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota', {
          method: 'POST', headers: headers, body: JSON.stringify({ project: project }), signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403) return subscriptionProviderError('auth', 'Google', 'gemini');
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        const parsed = parseGeminiQuota(await res.json());
        if (!parsed) return subscriptionProviderError('unrecognized', 'Google', 'gemini');
        return sessionData('google', parsed);
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    async function fetchRightcodeBalance() {
      const key = await resolveProviderApiKey('rightcode', ['RIGHTCODE_API_KEY']);
      if (!key) return balanceNoKey('RIGHTCODE_API_KEY');
      const headers = { Authorization: 'Bearer ' + key, Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' };
      try {
        let res = await fetch('https://www.rightapi.ai/account/summary', { headers: headers, redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS) });
        if (res.status === 404) res = await fetch('https://www.right.codes/account/summary', { headers: headers, redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS) });
        if (!res.ok) return balanceHttpError(res.status);
        const parsed = parseRightcodeSummary(await res.json());
        if (!parsed) return balanceParseError();
        return { data: parsed };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    async function fetchAicodemirrorBalance() {
      const cookie = cookieHeader(await resolveProviderKey(['AICODEMIRROR_SESSION_COOKIE']));
      if (!cookie) return balanceNoKey('AICODEMIRROR_SESSION_COOKIE');
      try {
        const res = await fetch('https://www.aicodemirror.com/api/wallet', {
          headers: {
            Cookie: cookie, Accept: 'application/json',
            'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
            'Cache-Control': 'no-cache, no-store',
          },
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) return balanceHttpError(res.status);
        if (!res.ok) return balanceHttpError(res.status);
        const parsed = parseAicodemirrorWallet(await res.json());
        if (!parsed) return balanceParseError();
        return { data: parsed };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    async function fetchSiliconflowBalance() {
      const raw = await resolveProviderKey(['SILICONFLOW_SESSION_COOKIE']);
      const cookie = cookieHeader(raw, '__SF_auth.session-token');
      if (!cookie) return balanceNoKey('SILICONFLOW_SESSION_COOKIE');
      try {
        const res = await fetch('https://cloud.siliconflow.com/biz-server/api/v1/user/info', {
          headers: { Cookie: cookie, Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' },
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) return balanceHttpError(res.status);
        if (!res.ok) return balanceHttpError(res.status);
        const parsed = parseSiliconflowConsoleBalance(await res.json(), 'USD');
        if (!parsed) return balanceParseError();
        return { data: parsed };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    async function fetchDoubaoBalance() {
      const keys = await resolveVolcengineKeys();
      if (!keys) return balanceNoKey('DOUBAO_ACCESS_KEY');
      try {
        const signed = volcengineBillingSignedRequest(keys.ak, keys.sk, new Date());
        const res = await fetch(signed.url, {
          method: 'GET',
          headers: signed.headers,
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        let body = null;
        try { body = await res.json(); } catch (err) { body = null; }
        const apiError = volcengineResponseError(body);
        if (apiError && volcengineIsAuthError(apiError.code, res.status)) return balanceHttpError(401);
        if (!res.ok) return balanceHttpError(res.status);
        if (apiError || !body) return balanceParseError();
        const parsed = parseVolcengineBalance(body);
        if (!parsed) return balanceParseError();
        return { data: parsed };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    async function resolveNamedPair(akNames, skNames) {
      let ak = await resolveProviderKey(akNames);
      let sk = await resolveProviderKey(skNames);
      return ak && sk ? { ak: ak, sk: sk } : null;
    }
    async function fetchHuaweiCloudBalance() {
      const keys = await resolveNamedPair(['HUAWEICLOUD_ACCESS_KEY'], ['HUAWEICLOUD_SECRET_KEY']);
      if (!keys) return balanceNoKey('HUAWEICLOUD_ACCESS_KEY');
      try {
        const signed = huaweiCloudSignedRequest(keys.ak, keys.sk, new Date());
        const res = await fetch(signed.url, {
          method: 'GET',
          headers: signed.headers,
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        let body = null;
        try { body = await res.json(); } catch (err) { body = null; }
        const code = body && typeof body.error_code === 'string' ? body.error_code : '';
        if (res.status === 401 || res.status === 403 || code === 'APIGW.0301' || code === 'CBC.0151') return balanceHttpError(401);
        if (!res.ok) return balanceHttpError(res.status);
        const parsed = parseHuaweiCloudBalance(body);
        if (!parsed) return balanceParseError();
        return { data: parsed };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    async function fetchUcloudBalance() {
      const keys = await resolveNamedPair(['UCLOUD_PUBLIC_KEY'], ['UCLOUD_PRIVATE_KEY']);
      if (!keys) return balanceNoKey('UCLOUD_PUBLIC_KEY');
      try {
        const res = await fetch(ucloudSignedBalanceUrl(keys.ak, keys.sk), {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        let body = null;
        try { body = await res.json(); } catch (err) { body = null; }
        const ret = body && typeof body.RetCode === 'number' ? body.RetCode : null;
        if (ret === 170 || ret === 171 || ret === 172 || ret === 174 || ret === 299) return balanceHttpError(401);
        if (!res.ok) return balanceHttpError(res.status);
        const parsed = parseUcloudBalance(body);
        if (!parsed) return balanceParseError();
        return { data: parsed };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    let ai302Access = '';
    let ai302RefreshMem = '';
    async function ai302RefreshAccess(host) {
      const stored = await resolveProviderKey(['AI302_REFRESH_TOKEN']);
      const refresh = ai302RefreshMem || stored;
      if (!refresh) return null;
      const res = await fetch(host + '/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ refresh_token: refresh }),
        signal: timeoutSignal(HTTP_TIMEOUT_MS),
      });
      let body = null;
      try { body = await res.json(); } catch (err) { body = null; }
      if (res.status === 401 || res.status === 403) return { auth: true };
      if (!res.ok) return { http: res.status };
      const parsed = parseAi302Refresh(body);
      if (!parsed) return { auth: true };
      ai302Access = parsed.access.indexOf('Bearer ') === 0 ? parsed.access : 'Bearer ' + parsed.access;
      if (parsed.refresh !== stored && typeof ctx.credentials.set === 'function') {
        ai302RefreshMem = parsed.refresh;
        try { await ctx.credentials.set('AI302_REFRESH_TOKEN', parsed.refresh); } catch (err) { /* 本进程仍用内存里的新令牌 */ }
      } else {
        ai302RefreshMem = parsed.refresh;
      }
      return { access: ai302Access };
    }
    async function fetchAi302Balance() {
      const stored = await resolveProviderKey(['AI302_REFRESH_TOKEN']);
      if (!stored && !ai302RefreshMem) return balanceNoKey('AI302_REFRESH_TOKEN');
      const hosts = ['https://api.302.ai', 'https://api.302ai.cn'];
      let lastAuth = false;
      try {
        for (const host of hosts) {
          const token = await ai302RefreshAccess(host);
          if (!token) return balanceNoKey('AI302_REFRESH_TOKEN');
          if (token.auth) { lastAuth = true; continue; }
          if (token.http) return balanceHttpError(token.http);
          const res = await fetch(host + '/user/info', {
            headers: { Authorization: token.access, Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' },
            signal: timeoutSignal(HTTP_TIMEOUT_MS),
          });
          let body = null;
          try { body = await res.json(); } catch (err) { body = null; }
          const code = body && typeof body.code === 'number' ? body.code : null;
          if (res.status === 401 || res.status === 403 || code === -1 || code === 2004) { lastAuth = true; ai302Access = ''; continue; }
          if (!res.ok) return balanceHttpError(res.status);
          const parsed = parseAi302UserBalance(body);
          if (!parsed) return balanceParseError();
          return { data: parsed };
        }
        return lastAuth ? balanceHttpError(401) : balanceParseError();
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    async function fetchStreamlakeBalance() {
      const cookie = cookieHeader(await resolveProviderKey(['STREAMLAKE_SESSION_COOKIE']));
      const csrf = cookie ? cookieValue(cookie, 'sl-csrf') : null;
      if (!cookie || !csrf) return balanceNoKey('STREAMLAKE_SESSION_COOKIE');
      const sites = [
        { host: 'https://console.streamlake.ai', currency: 'USD' },
        { host: 'https://console.streamlake.com', currency: 'CNY' },
      ];
      let sawAuth = false;
      try {
        for (const site of sites) {
          const res = await fetch(site.host + '/api/console/open-api/proxy?action=DescribeWalletBalance', {
            method: 'POST',
            headers: {
              Cookie: cookie,
              'X-CSRF-Token': csrf,
              'Open-Api-Product': 'default',
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'Cache-Control': 'no-cache, no-store',
            },
            body: '{}',
            redirect: 'manual',
            signal: timeoutSignal(HTTP_TIMEOUT_MS),
          });
          if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) { sawAuth = true; continue; }
          if (!res.ok) return balanceHttpError(res.status);
          let body = null;
          try { body = await res.json(); } catch (err) { body = null; }
          const parsed = parseStreamlakeWallet(body, site.currency);
          if (!parsed) return balanceParseError();
          return { data: parsed };
        }
        return sawAuth ? balanceHttpError(401) : balanceParseError();
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    function youdaoAuthHeaders(cookie) {
      const headers = {
        Cookie: cookie,
        Accept: 'application/json',
        Referer: 'https://tokenplan.youdao.com/console',
        'Cache-Control': 'no-cache, no-store',
      };
      const token = cookieValue(cookie, 'thinkflow-session-token');
      const headerKey = cookieValue(cookie, 'thinkflow-session-auth-header-key');
      if (token && headerKey) headers[headerKey] = token;
      return headers;
    }
    async function fetchYoudaoJson(path, cookie) {
      const res = await fetch('https://tokenplan.youdao.com/consoleApi/thinkflow' + path, {
        headers: youdaoAuthHeaders(cookie),
        redirect: 'manual',
        signal: timeoutSignal(HTTP_TIMEOUT_MS),
      });
      let body = null;
      try { body = await res.json(); } catch (err) { body = null; }
      return { res: res, body: body };
    }
    async function fetchYoudaoBalance() {
      const cookie = cookieHeader(await resolveProviderKey(['YOUDAO_SESSION_COOKIE']));
      if (!cookie || !cookieValue(cookie, 'thinkflow-session-token')) return balanceNoKey('YOUDAO_SESSION_COOKIE');
      try {
        const sub = await fetchYoudaoJson('/subscription/current', cookie);
        const overview = await fetchYoudaoJson('/account/overview', cookie);
        if (sub.res.status === 401 || sub.res.status === 403 || overview.res.status === 401 || overview.res.status === 403) return balanceHttpError(401);
        if (sub.res.status >= 300 && sub.res.status < 400) return balanceHttpError(401);
        if (overview.res.status >= 300 && overview.res.status < 400) return balanceHttpError(401);
        if (!sub.res.ok) return balanceHttpError(sub.res.status);
        if (!overview.res.ok) return balanceHttpError(overview.res.status);
        const parsed = parseYoudaoRemaining(sub.body, overview.body);
        if (!parsed) return balanceParseError();
        return { data: parsed };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    async function fetchAntLingBalance() {
      const cookie = cookieHeader(await resolveProviderKey(['ANTLING_SESSION_COOKIE']));
      if (!cookie || cookie.indexOf('=') < 0) return balanceNoKey('ANTLING_SESSION_COOKIE');
      try {
        const res = await fetch('https://chat.ant-ling.com/api/recharge/balance', {
          headers: {
            Cookie: cookie, Accept: 'application/json', Referer: 'https://chat.ant-ling.com/platform/finance/recharge',
            'Cache-Control': 'no-cache, no-store',
          },
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) return balanceHttpError(401);
        if (!res.ok) return balanceHttpError(res.status);
        let body = null;
        try { body = await res.json(); } catch (err) { body = null; }
        if (body && body.errorCode === 'USER_NOT_LOGIN') return balanceHttpError(401);
        const parsed = parseAntLingBalance(body);
        if (!parsed) return balanceParseError();
        return { data: parsed };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    // Cerebras 控制台：会话 Cookie 先 ListMyOrganizations 取唯一的 PERSONAL 组织，
    // 再 getBillingSnapshot 取 customerId，最后 getCreditBalanceSummary。
    // available 是美分。控制台自己在缺字段时显示 0，插件不这样做。
    let cerebrasActions = null;
    function cerebrasCookie(raw) {
      const text = cookieHeader(raw);
      if (!text) return null;
      if (text.indexOf('authjs.session-token') >= 0) return text;
      if (text.indexOf('=') < 0) return 'authjs.session-token=' + text + '; __Secure-authjs.session-token=' + text;
      return null;
    }
    async function cerebrasDiscoverActions(cookie) {
      if (cerebrasActions && cerebrasActions.snapshot && cerebrasActions.summary) return cerebrasActions;
      const page = await fetch('https://cloud.cerebras.ai/platform/org/billing', {
        headers: { Cookie: cookie, Accept: 'text/html', 'Cache-Control': 'no-cache, no-store' },
        redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
      });
      if (page.status === 401 || page.status === 403 || (page.status >= 300 && page.status < 400)) return null;
      if (!page.ok) return null;
      const html = await page.text();
      const chunks = [];
      const foundChunks = html.match(/\/_next\/static\/chunks\/[^"'\\\s]+\.js/g) || [];
      for (const chunkPath of foundChunks) {
        if (chunks.indexOf(chunkPath) < 0) chunks.push(chunkPath);
      }
      const found = { snapshot: null, summary: null };
      for (const chunk of chunks) {
        if (found.snapshot && found.summary) break;
        const res = await fetch('https://cloud.cerebras.ai' + chunk, {
          headers: { Accept: 'application/javascript', 'Cache-Control': 'no-cache, no-store' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (!res.ok) continue;
        const js = await res.text();
        if (!found.snapshot) found.snapshot = cerebrasActionId(js, 'getBillingSnapshot');
        if (!found.summary) found.summary = cerebrasActionId(js, 'getCreditBalanceSummary');
      }
      if (!found.snapshot || !found.summary) return null;
      cerebrasActions = found;
      return found;
    }
    async function cerebrasAction(cookie, actionId, args) {
      const res = await fetch('https://cloud.cerebras.ai/platform/org/billing', {
        method: 'POST',
        headers: {
          Cookie: cookie, Accept: 'text/x-component', 'Next-Action': actionId,
          'Content-Type': 'text/plain;charset=UTF-8', Referer: 'https://cloud.cerebras.ai/platform/org/billing',
          'Cache-Control': 'no-cache, no-store',
        },
        body: JSON.stringify(args),
        redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
      });
      const text = await res.text();
      return { status: res.status, flight: parseCerebrasFlight(text) };
    }
    async function fetchCerebrasBalance() {
      const cookie = cerebrasCookie(await resolveProviderKey(['CEREBRAS_SESSION_COOKIE']));
      if (!cookie) return balanceNoKey('CEREBRAS_SESSION_COOKIE');
      try {
        const orgRes = await fetch('https://cloud.cerebras.ai/api/graphql', {
          method: 'POST',
          headers: {
            Cookie: cookie, Accept: 'application/json', 'Content-Type': 'application/json',
            Origin: 'https://cloud.cerebras.ai', Referer: 'https://cloud.cerebras.ai/platform',
            'Cache-Control': 'no-cache, no-store',
          },
          body: JSON.stringify({
            operationName: 'ListMyOrganizations',
            query: 'query ListMyOrganizations { ListMyOrganizations { id name organizationType state awsCustomerId } }',
            variables: {},
          }),
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (orgRes.status === 401 || orgRes.status === 403 || (orgRes.status >= 300 && orgRes.status < 400)) return balanceHttpError(401);
        if (!orgRes.ok) return balanceHttpError(orgRes.status);
        let orgBody = null;
        try { orgBody = await orgRes.json(); } catch (err) { orgBody = null; }
        if (cerebrasLoginRequired(orgBody)) return balanceHttpError(401);
        const orgId = parseCerebrasPersonalOrg(orgBody);
        if (!orgId) return balanceParseError();
        const actions = await cerebrasDiscoverActions(cookie);
        if (!actions) return balanceParseError();
        const snap = await cerebrasAction(cookie, actions.snapshot, [orgId]);
        if (snap.status === 401 || snap.status === 403) return balanceHttpError(401);
        if (snap.flight && snap.flight.ok === false && snap.flight.error === 'Unauthenticated') return balanceHttpError(401);
        const customerId = parseCerebrasCustomerId(snap.flight);
        if (!customerId) return balanceHttpError(401);
        const summary = await cerebrasAction(cookie, actions.summary, [customerId]);
        if (summary.flight && summary.flight.ok === false && summary.flight.error === 'Unauthenticated') return balanceHttpError(401);
        const parsed = parseCerebrasCreditBalance(summary.flight);
        if (!parsed) return balanceParseError();
        return { data: parsed };
      } catch (err) { return { error: { kind: 'exception', message: String((err && err.message) || err) } }; }
    }
    async function fetchCtyunUsage() {
      const cookie = cookieHeader(await resolveProviderKey(['CTYUN_SESSION_COOKIE']));
      if (!cookie || cookie.indexOf('=') < 0) return subscriptionProviderError('no-key', 'CTYun', 'CTYUN_SESSION_COOKIE');
      try {
        const res = await fetch('https://ctxirang.ctyun.cn/maas/modelService/programming/plan/order/list', {
          headers: {
            Cookie: cookie, Accept: 'application/json', Referer: 'https://ctxirang.ctyun.cn/maas/',
            'Cache-Control': 'no-cache, no-store',
          },
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) return subscriptionProviderError('auth', 'CTYun', 'CTYUN_SESSION_COOKIE');
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        let body = null;
        try { body = await res.json(); } catch (err) { body = null; }
        const code = body && typeof body.code === 'number' ? body.code : null;
        const login = body && body.data && typeof body.data === 'object' ? body.data.loginStatus : null;
        if (code === 401 || login === false) return subscriptionProviderError('auth', 'CTYun', 'CTYUN_SESSION_COOKIE');
        const parsed = parseCtyunPlanUsage(body);
        if (!parsed) return subscriptionProviderError('no-plan', 'CTYun', 'CTYUN_SESSION_COOKIE');
        return sessionData('ctyun', parsed);
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    async function fetchComateUsage() {
      const cookie = cookieHeader(await resolveProviderKey(['COMATE_CONSOLE_COOKIE']));
      if (!cookie || cookie.indexOf('BDUSS=') < 0) return subscriptionProviderError('no-key', 'Baidu Comate', 'COMATE_CONSOLE_COOKIE');
      try {
        const res = await fetch('https://comate.baidu.com/api/user/agent/balance', {
          headers: {
            Cookie: cookie, Accept: 'application/json', Referer: 'https://comate.baidu.com/zh/user',
            'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
            'Cache-Control': 'no-cache, no-store',
          },
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) return subscriptionProviderError('auth', 'Baidu Comate', 'COMATE_CONSOLE_COOKIE');
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        const body = await res.json();
        const status = body && typeof body.status === 'string' ? body.status.toUpperCase() : '';
        if (status === 'UNAUTHORIZED' || status === 'FORBIDDEN') return subscriptionProviderError('auth', 'Baidu Comate', 'COMATE_CONSOLE_COOKIE');
        const parsed = parseComateBalance(body);
        if (!parsed) return subscriptionProviderError('no-plan', 'Baidu Comate', 'COMATE_CONSOLE_COOKIE');
        return sessionData('comate', parsed);
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    async function readMetaRecordToken() {
      try {
        if (typeof ctx.credentials.readRecord !== 'function') return null;
        const record = await ctx.credentials.readRecord('llm-pi-ai/meta');
        if (!record || typeof record !== 'object') return null;
        const payload = record.payload && typeof record.payload === 'object' ? record.payload : record;
        const access = typeof payload.access === 'string' && payload.access.length > 0 ? payload.access
          : (typeof payload.access_token === 'string' && payload.access_token.length > 0 ? payload.access_token : null);
        if (!access) return null;
        const expires = typeof payload.expires === 'number' ? payload.expires : null;
        if (expires != null && expires <= Date.now()) return null;
        return access;
      } catch (err) { return null; }
    }
    async function fetchMetaUsage() {
      const cli = parseMuseCliUsage(readMuseUsageJson());
      if (cli) return sessionData('meta', cli);
      const token = readMuseAccessToken() || await readMetaRecordToken();
      if (!token) return subscriptionProviderError('no-key', 'Meta', 'muse login');
      try {
        const res = await fetch('https://api.meta.ai/muse-code/key', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json',
            'x-api-version': '1.0.0', 'Cache-Control': 'no-cache, no-store',
          },
          body: '{"onboard":false}',
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403) return subscriptionProviderError('auth', 'Meta', 'muse login');
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        const parsed = parseMuseKeyUsage(await res.json());
        if (!parsed) return subscriptionProviderError('unrecognized', 'Meta', 'muse login');
        return sessionData('meta', parsed);
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    async function fetchReplitBilling() {
      const key = await resolveProviderKey(['REPLIT_ADMIN_KEY']);
      if (!key) return { error: { kind: 'no-key', code: 'billing.replit-not-configured', message: t('error.billing.replit-not-configured') } };
      try {
        const res = await fetch('https://api.replit.com/v1/usage', {
          headers: { Authorization: 'Bearer ' + key, Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' },
          redirect: 'manual', signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (res.status === 401 || res.status === 403) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
        const parsed = parseReplitUsage(await res.json());
        if (!parsed) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        return { data: { kind: 'billing', spend: parsed.spend, currency: 'USD', note: t('host.actualMonthlyBillFromReplit') } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    // Azure OpenAI：官方 Cost Management Query。服务主体换管理令牌后，按 ServiceTier / MeterSubCategory
    // 汇总本月 Azure OpenAI 花费。模型 Key 读不了。对不上标签、没有行、缺币种都不显示 0。
    function azureGuid(value) {
      return typeof value === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(value.trim());
    }
    function azureTenant(value) {
      if (typeof value !== 'string') return null;
      const text = value.trim();
      if (azureGuid(text)) return text;
      if (/^[A-Za-z0-9][A-Za-z0-9.-]{0,126}[A-Za-z0-9]$/.test(text) && text.indexOf('..') < 0) return text;
      return null;
    }
    async function fetchAzureOpenAiBilling() {
      const tenant = azureTenant(await resolveProviderKey(['AZURE_TENANT_ID']));
      const clientId = await resolveProviderKey(['AZURE_CLIENT_ID']);
      const clientSecret = await resolveProviderKey(['AZURE_CLIENT_SECRET']);
      const subscription = await resolveProviderKey(['AZURE_SUBSCRIPTION_ID']);
      if (!tenant || !clientId || !clientSecret || !subscription) {
        return { error: { kind: 'no-key', code: 'billing.azure-not-configured', message: t('error.billing.azure-not-configured') } };
      }
      if (!azureGuid(clientId) || !azureGuid(subscription)) {
        return { error: { kind: 'no-key', code: 'billing.azure-not-configured', message: t('error.billing.azure-not-configured') } };
      }
      try {
        const tokenRes = await fetch('https://login.microsoftonline.com/' + encodeURIComponent(tenant) + '/oauth2/v2.0/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: 'grant_type=client_credentials&client_id=' + encodeURIComponent(clientId.trim()) + '&client_secret=' + encodeURIComponent(clientSecret) + '&scope=' + encodeURIComponent('https://management.azure.com/.default'),
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (tokenRes.status === 400 || tokenRes.status === 401 || tokenRes.status === 403) {
          return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: tokenRes.status }), params: { status: tokenRes.status } } };
        }
        if (!tokenRes.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: tokenRes.status }), params: { status: tokenRes.status } } };
        const tokenBody = await tokenRes.json();
        const access = tokenBody && typeof tokenBody.access_token === 'string' ? tokenBody.access_token : '';
        if (!access) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        const query = {
          type: 'ActualCost',
          timeframe: 'MonthToDate',
          dataset: {
            granularity: 'None',
            aggregation: { totalCost: { name: 'PreTaxCost', function: 'Sum' } },
            grouping: [
              { type: 'Dimension', name: 'ServiceTier' },
              { type: 'Dimension', name: 'MeterSubCategory' },
            ],
          },
        };
        let url = 'https://management.azure.com/subscriptions/' + encodeURIComponent(subscription.trim()) + '/providers/Microsoft.CostManagement/query?api-version=2023-11-01';
        const merged = { properties: { columns: null, rows: [] } };
        for (let page = 0; page < 5; page++) {
          const res = await fetch(url, {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(query),
            signal: timeoutSignal(HTTP_TIMEOUT_MS),
          });
          if (res.status === 204) return { error: { kind: 'parse', code: 'billing.azure-no-rows', message: t('error.billing.azure-no-rows') } };
          if (res.status === 401 || res.status === 403) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
          if (!res.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: res.status }), params: { status: res.status } } };
          const body = await res.json();
          const props = body && body.properties ? body.properties : body;
          if (!props || !Array.isArray(props.rows) || !Array.isArray(props.columns)) {
            return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
          }
          if (!merged.properties.columns) merged.properties.columns = props.columns;
          merged.properties.rows = merged.properties.rows.concat(props.rows);
          const next = typeof props.nextLink === 'string' ? props.nextLink : '';
          if (!next) {
            const parsed = parseAzureOpenAiSpend(merged);
            if (!parsed) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
            if (parsed.empty) return { error: { kind: 'parse', code: 'billing.azure-no-rows', message: t('error.billing.azure-no-rows') } };
            if (parsed.unmatched) return { error: { kind: 'parse', code: 'billing.azure-unmatched', message: t('error.billing.azure-unmatched') } };
            return { data: { kind: 'billing', spend: parsed.spend, currency: parsed.currency, note: t('host.actualMonthlyBillFromAzure') } };
          }
          let nextUrl;
          try { nextUrl = new URL(next); } catch (err) {
            return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
          }
          if (nextUrl.protocol !== 'https:' || nextUrl.hostname !== 'management.azure.com') {
            return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
          }
          url = nextUrl.toString();
        }
        return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }
    async function fetchGroqBilling() {
      const raw = await resolveProviderKey(['GROQ_SESSION_TOKEN']);
      if (!raw) return { error: { kind: 'no-key', code: 'billing.groq-not-configured', message: t('error.billing.groq-not-configured') } };
      const session = raw.indexOf('stytch_session=') >= 0 ? (raw.match(/stytch_session=([^;]+)/) || [])[1] : raw.trim();
      if (!session) return { error: { kind: 'no-key', code: 'billing.groq-not-configured', message: t('error.billing.groq-not-configured') } };
      try {
        const publicToken = 'public-token-live-58df57a9-a1f5-4066-bc0c-2ff942db684f';
        const sdk = Buffer.from('{"app":{"identifier":"console.groq.com"},"sdk":{"identifier":"Stytch.js Javascript SDK","version":"5.43.0"}}').toString('base64');
        const auth = await fetch('https://api.stytchb2b.groq.com/sdk/v1/b2b/sessions/authenticate', {
          method: 'POST',
          headers: {
            Authorization: 'Basic ' + Buffer.from(publicToken + ':' + session).toString('base64'),
            'Content-Type': 'application/json', Origin: 'https://console.groq.com',
            'X-SDK-Parent-Host': 'https://console.groq.com', 'X-SDK-Client': sdk,
          },
          body: JSON.stringify({ session_token: session, session_duration_minutes: 30 }),
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (auth.status === 401 || auth.status === 403) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: auth.status }), params: { status: auth.status } } };
        if (!auth.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: auth.status }), params: { status: auth.status } } };
        const authBody = await auth.json();
        const jwt = (authBody && authBody.data && typeof authBody.data.session_jwt === 'string' && authBody.data.session_jwt) || cookieJwt(auth);
        if (!jwt) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        const org = groqOrganizationId(jwt);
        if (!org) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        const now = Date.now();
        const start = Math.floor(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1) / 1000);
        const end = Math.floor(now / 1000);
        const activity = await fetch('https://api.groq.com/platform/v1/organizations/' + encodeURIComponent(org) + '/activity?start_date=' + start + '&end_date=' + end, {
          headers: { Authorization: 'Bearer ' + jwt, Accept: 'application/json', 'Cache-Control': 'no-cache, no-store' },
          signal: timeoutSignal(HTTP_TIMEOUT_MS),
        });
        if (!activity.ok) return { error: { kind: 'http', code: 'request.http', message: t('error.request.http', { status: activity.status }), params: { status: activity.status } } };
        const spend = sumGroqMonthCost(await activity.json(), now);
        if (spend == null) return { error: { kind: 'parse', code: 'request.parse', message: t('error.request.parse') } };
        return { data: { kind: 'billing', spend: spend, currency: 'USD', note: t('host.actualMonthlyBillFromGroq') } };
      } catch (err) {
        return { error: { kind: 'exception', message: String((err && err.message) || err) } };
      }
    }

    // 订阅 no-key 错误统一补「引导参数」（2026-11-12）：client 据此在信息栏显示配置引导。
    // setup:'plugin' = 该服务商在 CREDENTIAL_CATALOG 里有 inline 专属凭据 → 引导到插件设置 → 额度凭据，
    //                    凭据名以字典键列表下发（client 翻译，品牌/术语不硬编码）；
    // setup:'models' = 凭据走 DSH 设置 → 模型（维持现状悬停提示，不改变既有行为）。
    // 单一生源仍是目录表：inline 收录变化只改 constants.js，这里不加 if。
    function annotateSubscriptionNoKey(providerId, result) {
      if (!result || !result.error || result.error.kind !== 'no-key') return result;
      let entry = null;
      for (let i = 0; i < CREDENTIAL_CATALOG.length; i++) {
        const e = CREDENTIAL_CATALOG[i];
        if (e && (e.id === providerId || (Array.isArray(e.providers) && e.providers.indexOf(providerId) >= 0))) { entry = e; break; }
      }
      const inline = entry && Array.isArray(entry.credentials) ? entry.credentials.filter(function (c) { return c && c.inline === true; }) : [];
      const params = Object.assign({}, result.error.params);
      if (inline.length > 0) {
        params.setup = 'plugin';
        params.credentialKeys = inline.reduce(function (keys, c) {
          if (c && typeof c.labelKey === 'string' && keys.indexOf(c.labelKey) < 0) keys.push(c.labelKey);
          return keys;
        }, []);
      } else {
        params.setup = 'models';
      }
      return Object.assign({}, result, { error: Object.assign({}, result.error, { params: params }) });
    }
    // 源 key → 目录 provider id（找 inline 凭据用）：同一目录 providers 列表里第一个匹配即可。
    const SUBSCRIPTION_SOURCE_PROVIDERS = {
      codex: 'codex',
      'opencode-go': 'opencode-go',
      'dsh-opencode-go': 'dsh-opencode-go',
      'command-code': 'command-code',
      zai: 'zai',
      'xiaomi-cn': 'xiaomi-token-plan-cn',
      'xiaomi-sgp': 'xiaomi-token-plan-sgp',
      'xiaomi-ams': 'xiaomi-token-plan-ams',
      minimax: 'minimax',
      'minimax-cn': 'minimax-cn',
      'alibaba-cn': 'qwen-token-plan-cn',
      'alibaba-intl': 'qwen-token-plan',
      'kimi-coding': 'kimi-coding',
      openkodo: 'openkodo',
      'volcengine-ark': 'volcengine-ark',
      'volcengine-agent': 'ark-agent-plan',
      'volcengine-coding': 'ark-coding-plan',
      clinepass: 'clinebot',
      'tencent-token-plan': 'tokenhub-plan',
      'stepfun-plan': 'stepfun-plan',
      'stepfun-plan-intl': 'stepfun-plan-intl',
      zenmux: 'zenmux',
      nanogpt: 'nanogpt',
      synthetic: 'synthetic',
      morph: 'morph',
      'ollama-cloud': 'ollama-cloud',
      'custom-gateway': 'new-api',
      'vercel-ai-gateway': 'vercel-ai-gateway',
      'fireworks-nexus': 'fireworks-nexus',
      mistral: 'mistral',
      'github-copilot': 'github-copilot',
      v0: 'v0',
      qoder: 'qoder',
      'qoder-cn': 'qoder-cn',
      cursor: 'cursor',
      trae: 'trae',
      codebuddy: 'codebuddy',
      workbuddy: 'workbuddy',
      'workbuddy-global': 'workbuddy-global',
      'scnet-token-plan': 'scnet-token-plan',
      longcat: 'longcat',
      'jetbrains-ai': 'jetbrains-ai',
      zed: 'zed',
      windsurf: 'windsurf',
      augment: 'augment',
      antigravity: 'antigravity',
      perplexity: 'perplexity',
      google: 'google',
      qianfan: 'qianfan',
      sensenova: 'sensenova-token-plan',
      ctyun: 'ctyun',
    }
    const SUBSCRIPTION_SOURCES = {
      codex: { fetch: function () { return fetchCodexUsage().then(function (r) { return annotateSubscriptionNoKey('codex', r); }); } },
      'opencode-go': { fetch: function () { return fetchOpenCodeGoUsage(false).then(function (r) { return annotateSubscriptionNoKey('opencode-go', r); }); } },
      // dsh-opencode-go 独立源：优先读该插件 opencodeGoUsage 服务（多账号/代理随它），快照与内置源互不串。
      'dsh-opencode-go': { fetch: function () { return fetchOpenCodeGoUsage(true).then(function (r) { return annotateSubscriptionNoKey('dsh-opencode-go', r); }); } },
      'command-code': { fetch: function () { return fetchCommandCodeUsage().then(function (r) { return annotateSubscriptionNoKey('command-code', r); }); } },
      zai: { fetch: function () { return fetchZaiUsage().then(function (r) { return annotateSubscriptionNoKey('zai', r); }); } },
      // v1.7 FR-9：小米 Token Plan 三集群各为独立源（地区隔离，快照互不串扰）
      'xiaomi-cn': { fetch: function () { return fetchXiaomiTokenPlanUsage('cn').then(function (r) { return annotateSubscriptionNoKey('xiaomi-token-plan-cn', r); }); } },
      'xiaomi-sgp': { fetch: function () { return fetchXiaomiTokenPlanUsage('sgp').then(function (r) { return annotateSubscriptionNoKey('xiaomi-token-plan-sgp', r); }); } },
      'xiaomi-ams': { fetch: function () { return fetchXiaomiTokenPlanUsage('ams').then(function (r) { return annotateSubscriptionNoKey('xiaomi-token-plan-ams', r); }); } },
      // v1.16.0：MiniMax Token Plan 双站点各为独立源（Global / CN 地区隔离，快照互不串扰）
      minimax: { fetch: function () { return fetchMinimaxTokenPlanUsage('minimax').then(function (r) { return annotateSubscriptionNoKey('minimax', r); }); } },
      'minimax-cn': { fetch: function () { return fetchMinimaxTokenPlanUsage('minimax-cn').then(function (r) { return annotateSubscriptionNoKey('minimax-cn', r); }); } },
      // v1.22.0：阿里 Token Plan 中国站/国际站各为独立源（地区隔离，快照互不串扰）
      'alibaba-cn': { fetch: function () { return fetchAlibabaTokenPlanUsage('cn').then(function (r) { return annotateSubscriptionNoKey('qwen-token-plan-cn', r); }); } },
      'alibaba-intl': { fetch: function () { return fetchAlibabaTokenPlanUsage('intl').then(function (r) { return annotateSubscriptionNoKey('qwen-token-plan', r); }); } },
      // v1.22.0：Kimi For Coding（与智谱/小米同型的滚动窗口）
      'kimi-coding': { fetch: function () { return fetchKimiCodingUsage().then(function (r) { return annotateSubscriptionNoKey('kimi-coding', r); }); } },
      openkodo: { fetch: function () { return fetchOpenKodoUsage().then(function (r) { return annotateSubscriptionNoKey('openkodo', r); }); } },
      // 火山方舟双套餐各成独立源 + 通用 auto 源（快照/退避互不串）
      'volcengine-ark': { fetch: function () { return fetchVolcengineAutoUsage().then(function (r) { return annotateSubscriptionNoKey('volcengine-ark', r); }); } },
      'volcengine-agent': { fetch: function () { return fetchVolcenginePlanUsage('agent').then(function (r) { return annotateSubscriptionNoKey('ark-agent-plan', r); }); } },
      'volcengine-coding': { fetch: function () { return fetchVolcenginePlanUsage('coding').then(function (r) { return annotateSubscriptionNoKey('ark-coding-plan', r); }); } },
      clinepass: { fetch: function () { return fetchClinePassUsage().then(function (r) { return annotateSubscriptionNoKey('clinebot', r); }); } },
      'tencent-token-plan': { fetch: function () { return fetchTencentTokenPlanUsage().then(function (r) { return annotateSubscriptionNoKey('tokenhub-plan', r); }); } },
      // 阶跃 Step Plan 双站各为独立源（国内/国际账号隔离，快照互不串）
      'stepfun-plan': { fetch: function () { return fetchStepFunPlanUsage('cn').then(function (r) { return annotateSubscriptionNoKey('stepfun-plan', r); }); } },
      'stepfun-plan-intl': { fetch: function () { return fetchStepFunPlanUsage('intl').then(function (r) { return annotateSubscriptionNoKey('stepfun-plan-intl', r); }); } },
      zenmux: { fetch: function () { return fetchZenMuxUsage().then(function (r) { return annotateSubscriptionNoKey('zenmux', r); }); } },
      nanogpt: { fetch: function () { return fetchNanoGptUsage().then(function (r) { return annotateSubscriptionNoKey('nanogpt', r); }); } },
      synthetic: { fetch: function () { return fetchSyntheticUsage().then(function (r) { return annotateSubscriptionNoKey('synthetic', r); }); } },
      morph: { fetch: function () { return fetchMorphUsage().then(function (r) { return annotateSubscriptionNoKey('morph', r); }); } },
      'ollama-cloud': { fetch: function () { return fetchOllamaCloudUsage().then(function (r) { return annotateSubscriptionNoKey('ollama-cloud', r); }); } },
      'custom-gateway': { fetch: function () { return fetchCustomGatewayUsage().then(function (r) { return annotateSubscriptionNoKey('new-api', r); }); } },
      'vercel-ai-gateway': { fetch: function () { return fetchVercelAiGatewayUsage().then(function (r) { return annotateSubscriptionNoKey('vercel-ai-gateway', r); }); } },
      'fireworks-nexus': { fetch: function () { return fetchFireworksNexusUsage().then(function (r) { return annotateSubscriptionNoKey('fireworks-nexus', r); }); } },
      mistral: { fetch: function () { return fetchMistralUsage().then(function (r) { return annotateSubscriptionNoKey('mistral', r); }); } },
      'github-copilot': { fetch: function () { return fetchGitHubCopilotUsage().then(function (r) { return annotateSubscriptionNoKey('github-copilot', r); }); } },
      v0: { fetch: function () { return fetchV0Usage().then(function (r) { return annotateSubscriptionNoKey('v0', r); }); } },
      qoder: { fetch: function () { return fetchQoderUsage('intl').then(function (r) { return annotateSubscriptionNoKey('qoder', r); }); } },
      'qoder-cn': { fetch: function () { return fetchQoderUsage('cn').then(function (r) { return annotateSubscriptionNoKey('qoder-cn', r); }); } },
      cursor: { fetch: function () { return fetchCursorUsage().then(function (r) { return annotateSubscriptionNoKey('cursor', r); }); } },
      trae: { fetch: function () { return fetchTraeUsage().then(function (r) { return annotateSubscriptionNoKey('trae', r); }); } },
      codebuddy: { fetch: function () { return fetchWorkbuddyUsage('codebuddy').then(function (r) { return annotateSubscriptionNoKey('codebuddy', r); }); } },
      workbuddy: { fetch: function () { return fetchWorkbuddyUsage('cn').then(function (r) { return annotateSubscriptionNoKey('workbuddy', r); }); } },
      'workbuddy-global': { fetch: function () { return fetchWorkbuddyUsage('global').then(function (r) { return annotateSubscriptionNoKey('workbuddy-global', r); }); } },
      'scnet-token-plan': { fetch: function () { return fetchScnetUsage().then(function (r) { return annotateSubscriptionNoKey('scnet-token-plan', r); }); } },
      longcat: { fetch: function () { return fetchLongcatUsage().then(function (r) { return annotateSubscriptionNoKey('longcat', r); }); } },
      'jetbrains-ai': { fetch: function () { return fetchJetbrainsUsage().then(function (r) { return annotateSubscriptionNoKey('jetbrains-ai', r); }); } },
      zed: { fetch: function () { return fetchZedUsage().then(function (r) { return annotateSubscriptionNoKey('zed', r); }); } },
      windsurf: { fetch: function () { return fetchWindsurfUsage().then(function (r) { return annotateSubscriptionNoKey('windsurf', r); }); } },
      augment: { fetch: function () { return fetchAugmentUsage().then(function (r) { return annotateSubscriptionNoKey('augment', r); }); } },
      antigravity: { fetch: function () { return fetchAntigravityUsage().then(function (r) { return annotateSubscriptionNoKey('antigravity', r); }); } },
      perplexity: { fetch: function () { return fetchPerplexityUsage().then(function (r) { return annotateSubscriptionNoKey('perplexity', r); }); } },
      google: { fetch: function () { return fetchGoogleUsage().then(function (r) { return annotateSubscriptionNoKey('google', r); }); } },
      qianfan: { fetch: function () { return fetchQianfanUsage().then(function (r) { return annotateSubscriptionNoKey('qianfan', r); }); } },
      sensenova: { fetch: function () { return fetchSensenovaUsage().then(function (r) { return annotateSubscriptionNoKey('sensenova-token-plan', r); }); } },
      comate: { fetch: function () { return fetchComateUsage().then(function (r) { return annotateSubscriptionNoKey('comate', r); }); } },
      meta: { fetch: function () { return fetchMetaUsage().then(function (r) { return annotateSubscriptionNoKey('meta', r); }); } },
      ctyun: { fetch: function () { return fetchCtyunUsage().then(function (r) { return annotateSubscriptionNoKey('ctyun', r); }); } },
    };


    // ---------- v1.7 FR-10~13：账单快照（云账单型；与订阅/余额快照完全隔离，同一套策略） ----------
    const BILLING_REFRESH_MS = 60000;
    const BILLING_RETRY_BACKOFF_MS = 60000;

    // RPC：当前订阅额度快照 + 模式判定（非订阅模式直接返回，不发任何订阅请求）
    async function getSubscriptionSnapshotRpc(selection, force) {
      const sel = selection || modelSelection();
      const bm = selectionIsResolved(sel)
        ? detectBillingMode(sel.provider)
        : { mode: 'unknown', provider: '', reason: sel.reason || 'selection-unavailable' };
      const out = { mode: bm.mode, provider: sel.provider, reason: bm.reason, source: null, plan: null, planType: null, expiryAt: null, windows: [], balance: null, balanceUnit: null, balanceCurrency: null, balanceResetsAt: null, prepaidBalance: null, fetchedAt: null, error: null };
      if (bm.mode !== 'subscription') return out;
      const sourceKey = subscriptionSourceFor(sel.provider);
      if (!sourceKey) return out;
      out.source = sourceKey;
      subscriptionEngine.markRequested(sourceKey); // 该源进入 60s 周期刷新
      subscriptionSourceProvider[sourceKey] = sel.provider; // 记住 provider（zai 系路由需要）
      const snap = subscriptionEngine.get(sourceKey);
      const nowMs = Date.now();
      // 失败退避：快照过期（>60s 无成功）且距上次失败 ≥ 退避期（60s）才重试——
      // 减少重复订阅请求，也避免“刷新失败”提示随每次轮询反复闪烁（失败期内直接读缓存快照）
      // force（客户端打开/刷新网页后的首启窗口）绕过新鲜度与失败退避，当场重查，
      // 让用户手动刷新页面时立刻拿到最新额度/余额，而不是干等下一轮自动刷新
      if (force || subscriptionEngine.isStale(sourceKey, SUBSCRIPTION_REFRESH_MS, SUBSCRIPTION_RETRY_BACKOFF_MS, nowMs)) {
        const inflight = subscriptionEngine.kick(sourceKey, subscriptionSourceProvider[sourceKey]);
        // 从未成功过（无旧数据）或强制刷新 → 等本次结果返回最新数据（含错误）；
        // 已有旧数据的普通刷新 → 后台刷新，本次直接返回快照（不阻塞轮询）
        if (!snap.data || force) await inflight;
      }
      const cur = subscriptionEngine.get(sourceKey);
      if (cur.data) {
        out.plan = cur.data.plan;
        out.windows = cur.data.windows;
        out.planType = cur.data.planType;
        out.expiryAt = cur.data.expiryAt;
        out.balance = typeof cur.data.balance === 'number' ? cur.data.balance : null;
        out.balanceUnit = cur.data.balanceUnit || null;
        out.balanceCurrency = cur.data.balanceCurrency || null;
        out.balanceResetsAt = cur.data.balanceResetsAt || null;
        out.prepaidBalance = typeof cur.data.prepaidBalance === 'number' ? cur.data.prepaidBalance : null;
      }
      out.fetchedAt = cur.fetchedAt;
      out.error = cur.error;
      return out;
    }

    // ---------- v1.7 FR-14：账单源与 RPC（三态互斥的"账单型"） ----------
    const BILLING_SOURCES = {
      together: { fetch: fetchTogetherBilling },
      fireworks: { fetch: fetchFireworksBilling },
      'amazon-bedrock': { fetch: fetchBedrockBilling },
      cloudflare: { fetch: fetchCloudflareBilling }, // cloudflare-ai-gateway / cloudflare-workers-ai 共用
      huggingface: { fetch: fetchHuggingFaceBilling },
      // Admin Key 是插件设置页专属凭据：缺失时按目录注入 setup:'plugin'，信息栏直接给填写路径。
      openai: { fetch: function () { return fetchOpenAIBilling().then(function (r) { return annotateSubscriptionNoKey('openai', r); }); } },
      anthropic: { fetch: function () { return fetchAnthropicBilling().then(function (r) { return annotateSubscriptionNoKey('anthropic', r); }); } },
      xai: { fetch: function () { return fetchXaiBilling().then(function (r) { return annotateSubscriptionNoKey('xai', r); }); } },
      baseten: { fetch: function () { return fetchBasetenBilling().then(function (r) { return annotateSubscriptionNoKey('baseten', r); }); } },
      qiniu: { fetch: function () { return fetchQiniuBilling().then(function (r) { return annotateSubscriptionNoKey('qiniu', r); }); } },
      groq: { fetch: function () { return fetchGroqBilling().then(function (r) { return annotateSubscriptionNoKey('groq', r); }); } },
      replit: { fetch: function () { return fetchReplitBilling().then(function (r) { return annotateSubscriptionNoKey('replit', r); }); } },
      'azure-openai-responses': { fetch: function () { return fetchAzureOpenAiBilling().then(function (r) { return annotateSubscriptionNoKey('azure-openai-responses', r); }); } },
    };

    // 两套快照引擎实例：订阅制与账单制各一个，状态完全隔离（地区隔离、互不串扰的语义不变），
    // 机械部分（并发去重 / seq 防旧覆盖 / 失败退避 / 新鲜度判定）只在 createSnapshotEngine 里写一遍。
    const subscriptionEngine = createSnapshotEngine(SUBSCRIPTION_SOURCES, { merge: mergeSubscriptionResult, translate: t });
    const billingEngine = createSnapshotEngine(BILLING_SOURCES, {
      merge: function (prev, result) { return mergeSnapshotResult(prev, result, t, 'billing.request-failed'); },
      // FR-14：适配器原始输出统一经 normalizeAccountStatus 收敛到客户端契约
      normalize: function (data) { return normalizeAccountStatus(data.kind, data); },
    });
    // 60s 周期刷新：仅刷新客户端请求过的源（余额制模式下不打扰未公开的订阅接口）；失败退避期内跳过
    function refreshActiveSubscriptions() {
      subscriptionEngine.refreshActive(SUBSCRIPTION_REFRESH_MS, SUBSCRIPTION_RETRY_BACKOFF_MS, function (key) { return subscriptionSourceProvider[key]; });
    }
    function refreshActiveBilling() {
      billingEngine.refreshActive(BILLING_REFRESH_MS, BILLING_RETRY_BACKOFF_MS);
    }

    async function getBillingSnapshotRpc(selection, force) {
      const sel = selection || modelSelection();
      const bm = selectionIsResolved(sel)
        ? detectBillingMode(sel.provider)
        : { mode: 'unknown', provider: '', reason: sel.reason || 'selection-unavailable' };
      const out = { mode: bm.mode, provider: sel.provider, reason: bm.reason, type: null, data: null, fetchedAt: null, error: null, now: Date.now() };
      if (bm.mode !== 'billing') return out;
      const key = billingSourceFor(sel.provider);
      if (!key) return out;
      out.type = key;
      billingEngine.markRequested(key); // 该源进入 60s 周期刷新
      const snap = billingEngine.get(key);
      const nowMs = Date.now();
      // force（客户端打开/刷新网页后的首启窗口）绕过新鲜度与失败退避，当场重查最新账单
      if (force || billingEngine.isStale(key, BILLING_REFRESH_MS, BILLING_RETRY_BACKOFF_MS, nowMs)) {
        const inflight = billingEngine.kick(key);
        if (!snap.data || force) await inflight;
      }
      const cur = billingEngine.get(key);
      out.data = cur.data;
      out.fetchedAt = cur.fetchedAt;
      out.error = cur.error;
      return out;
    }

    // ---------- 北京时间峰谷判定 ----------
    // currentPeriod / 周末与法定节假日日历已下沉到 src/accounting.js（host 与账本 worker 共用）；
    // 这里只保留面向展示的 nextSwitchAt / nextPeriodLabel。
    function nextSwitchAt(nowMs) {
      const d = new Date(nowMs + BEIJING_OFFSET_MS);
      const bounds = [9, 12, 14, 18];
      const period = currentPeriod(nowMs);
      // 周末和节假日没有峰谷切换；覆盖长假与相邻周末，查找下一个实际变价点。
      for (let day = 0; day <= 31; day++) {
        for (let i = 0; i < bounds.length; i++) {
          const at = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + day, bounds[i], 0, 0) - BEIJING_OFFSET_MS).getTime();
          if (at > nowMs && currentPeriod(at) !== period) return at;
        }
      }
      return null;
    }
    function nextPeriodLabel(nowMs) {
      const at = nextSwitchAt(nowMs);
      if (at == null) return null;
      const d = new Date(at + BEIJING_OFFSET_MS);
      const hh = String(d.getUTCHours()).padStart(2, '0');
      const mm = String(d.getUTCMinutes()).padStart(2, '0');
      return { at: at, atLabel: hh + ':' + mm, nextIsPeak: currentPeriod(at) === 'peak' };
    }
    function beijingDayKey(ts) {
      const d = new Date(ts + BEIJING_OFFSET_MS);
      return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
    }

    // ---------- 当前模型识别 ----------
    function modelSelection() {
      let provider = '';
      let model = '';
      let fallback = true;
      let reason = 'selection-unavailable';
      let svc = null;
      try { svc = ctx.get('agentDefaultModel'); } catch (err) { reason = 'selection-service-error'; }
      if (svc && typeof svc.currentSelection === 'function') {
        try {
          const s = svc.currentSelection();
          const nextProvider = s && typeof s.provider === 'string' ? s.provider.trim() : '';
          const nextModel = s && typeof s.model === 'string' ? s.model.trim() : '';
          if (nextProvider.length > 0 && nextModel.length > 0) {
            provider = nextProvider;
            model = nextModel;
            fallback = false;
            reason = 'selected';
          } else {
            reason = 'selection-incomplete';
          }
        } catch (err) {
          reason = 'selection-read-error';
        }
      } else {
        reason = 'selection-service-unavailable';
      }
      return { provider: provider, model: model, fallback: fallback, reason: reason };
    }

    function selectionIsResolved(selection) {
      return !!(selection && selection.fallback !== true
        && typeof selection.provider === 'string' && selection.provider.trim().length > 0
        && typeof selection.model === 'string' && selection.model.trim().length > 0);
    }

    // Web client must supply the model selection owned by its currently active
    // session.  `agentDefaultModel` is process-wide and only a default for new
    // Agents; it must never be used by a display/accounting RPC as a substitute
    // for the active session.  Reject malformed or missing HTTP input as an
    // unresolved selection rather than letting a default reach any model or
    // credential operation.
    function selectionFromArgs(args) {
      const raw = args && typeof args === 'object' ? args.selection : null;
      const provider = raw && typeof raw.provider === 'string' ? raw.provider.trim() : '';
      const model = raw && typeof raw.model === 'string' ? raw.model.trim() : '';
      if (provider.length > 0 && model.length > 0) {
        return { provider: provider, model: model, fallback: false, reason: 'selected' };
      }
      return { provider: '', model: '', fallback: true, reason: raw ? 'selection-incomplete' : 'selection-required' };
    }

    // ---------- 服务商显示名静态映射（M5 起为 providerDisplayFromCache 的回退层） ----------
    const PROVIDER_DISPLAY = {
      deepseek: 'DeepSeek',
      'deepseek-official': 'DeepSeek',
      openrouter: 'OpenRouter',
      openai: 'OpenAI',
      moonshot: 'Moonshot',   // Kimi
      zhipu: 'Zhipu',         // GLM
      glm: 'GLM',
      kimi: 'Kimi',
      qwen: 'Qwen',
      anthropic: 'Anthropic',
      google: 'Google',
      gemini: 'Gemini',
      mistral: 'Mistral',
      xai: 'xAI',
      groq: 'Groq',
      // v1.7：新增服务商显示名（模型目录缺失时的兜底；账单/订阅行另有品牌名映射）
      xiaomi: t('ui.xiaomiMiMo'),
      'xiaomi-token-plan-cn': t('ui.xiaomiMiMo'),
      'xiaomi-token-plan-sgp': t('ui.xiaomiMiMo'),
      'xiaomi-token-plan-ams': t('ui.xiaomiMiMo'),
      command: t('ui.commandCode'),
      'command-code': t('ui.commandCode'),
      together: 'Together',
      fireworks: 'Fireworks',
      'amazon-bedrock': 'AWS Bedrock',
      'cloudflare-ai-gateway': 'Cloudflare',
      'cloudflare-workers-ai': 'Cloudflare',
      // v1.16.0：MiniMax Token Plan（品牌名不翻译，与客户端 ui.minimax 文案一致）
      minimax: 'MiniMax',
      'minimax-cn': 'MiniMax',
      // v1.22.0：阿里 Token Plan（中国站/国际站）与 Kimi For Coding（品牌名同样不翻译）
      'qwen-token-plan': t('ui.qwenTokenPlan'),
      'qwen-token-plan-cn': t('ui.qwenTokenPlan'),
      'qwen-token-plan-individual': t('ui.qwenTokenPlan'),
      'qwen-token-plan-individual-cn': t('ui.qwenTokenPlan'),
      'kimi-coding': t('ui.kimiCoding'),
      openkodo: 'OpenKodo',
      'volcengine': 'Volcengine Ark',
      'volcengine-ark': 'Volcengine Ark',
      'ark-agent-plan': 'Volcengine Ark',
      'ark-coding-plan': 'Volcengine Ark',
      'arkcli-agent-plan': 'Volcengine Ark',
      'arkcli-agent-plan-team': 'Volcengine Ark',
      'arkcli-coding-plan': 'Volcengine Ark',
      'arkcli-coding-plan-team': 'Volcengine Ark',
      clinebot: 'ClinePass',
      clinepass: 'ClinePass',
      'cline-pass': 'ClinePass',
      'tokenhub-plan': 'Tencent Token Plan',
      'tencent-tokenplan': 'Tencent Token Plan',
      'tencent-token-plan': 'Tencent Token Plan',
      'stepfun-plan': 'StepFun Step Plan',
      'step-plan': 'StepFun Step Plan',
      'stepfun-plan-intl': 'StepFun Step Plan',
      'qwen-token-plan-team': t('ui.qwenTokenPlan'),
      'qwen-token-plan-team-cn': t('ui.qwenTokenPlan'),
      zenmux: 'ZenMux',
      nanogpt: 'NanoGPT',
      synthetic: 'Synthetic',
      morph: 'Morph',
      morphllm: 'Morph',
      'ollama-cloud': 'Ollama Cloud',
      ollama: 'Ollama Cloud',
      'new-api': 'New API',
      'one-api': 'One API',
      sub2api: 'Sub2API',
      packycode: 'PackyCode',
      packyapi: 'PackyCode',
      anyrouter: 'AnyRouter',
      agentrouter: 'AgentRouter',
      'vercel-ai-gateway': 'Vercel AI Gateway',
      'fireworks-nexus': 'Fireworks Nexus',
      nexus: 'Fireworks Nexus',
      qianfan: 'Baidu Qianfan',
      'baidu-qianfan': 'Baidu Qianfan',
      'xfyun-coding': 'iFLYTEK Astron',
      'xfyun-token': 'iFLYTEK Astron',
      'sensenova-token-plan': 'SenseNova',
      'jdcloud-token-plan': 'JD Cloud',
      'huaweicloud-maas': 'Huawei Cloud MaaS',
      ctyun: 'CTYun',
      qiniu: 'Qiniu',
      'youdao-zhiyun-token-plan': 'Youdao Zhiyun',
      ucloud: 'UCloud',
      compshare: 'UCloud',
      doubao: 'Doubao',
      trae: 'Trae',
      codebuddy: 'CodeBuddy',
      workbuddy: 'WorkBuddy',
      'workbuddy-global': 'WorkBuddy',
      qoder: 'Qoder',
      'qoder-cn': 'Qoder CN',
      comate: 'Baidu Comate',
      cubence: 'Cubence',
      rightcode: 'RightCode',
      yescode: 'YesCode',
      aicodemirror: 'AICodeMirror',
      cursor: 'Cursor',
      antigravity: 'Antigravity',
      devin: 'Devin',
      windsurf: 'Devin',
      augment: 'Augment',
      'jetbrains-ai': 'JetBrains AI',
      zed: 'Zed',
      replit: 'Replit',
      lovable: 'Lovable',
      v0: 'v0',
      perplexity: 'Perplexity',
      amp: 'Amp',
      kilo: 'Kilo Code',
      venice: 'Venice',
      siliconflow: 'SiliconFlow',
      'siliconflow-cn': 'SiliconFlow',
      ppio: 'PPIO',
      '302ai': '302.AI',
      radius: 'Radius',
      typesafe: 'TypeSafe',
      meta: 'Meta',
      scnet: 'SCNet',
      'scnet-token-plan': 'SCNet Token Plan',
      longcat: 'LongCat',
      modelscope: 'ModelScope',
      kwaikat: 'KwaiKAT',
      streamlake: 'StreamLake',
      'github-copilot': 'GitHub Copilot',
      'azure-openai-responses': 'Azure OpenAI',
      'google-vertex': 'Google Vertex AI',
      baseten: 'Baseten',
      cerebras: 'Cerebras',
      nvidia: 'NVIDIA NIM',
      'ant-ling': 'Ant Ling',
      atlascloud: 'Atlas Cloud',
      'atlas-cloud': 'Atlas Cloud',
      opendesign: 'OpenDesign',
      'open-design': 'OpenDesign',
      byteplus: 'BytePlus ModelArk',
      'byteplus-modelark': 'BytePlus ModelArk',
    };

    // ---------- DSH 模型/服务商目录名与能力缓存（M5：与模型切换器完全一致） ----------
    // llm.listModels(provider) → DSH LLM 目录 { id, name, inputModalities? }；
    // llm.resolveModelInfo(provider, model) → 当前模型的完整目录信息。
    // DSH 的模型目录会随适配器/客户端更新而变化，不能把“启动时尝试过一次”当成永久状态：
    // 成功后定期刷新，失败/目录外模型短暂退避后重试，并在 adapters/settings 事件中失效。
    // 能力只接受 DSH 明确给出的 inputModalities；null 表示未知，客户端会保持占位而不是误标。
    const MODEL_CATALOG_REFRESH_MS = 5 * 60 * 1000;
    const MODEL_DIRECTORY_RETRY_MS = 30 * 1000;
    let modelNameCache = Object.create(null);    // { provider: { modelId: name } }
    let providerNameCache = Object.create(null); // { provider: name }
    let modelCatalogRefreshed = Object.create(null); // { provider: true } 最近一次目录请求已完成
    let modelCatalogRetryAt = Object.create(null); // { provider: ms } 失败后的下一次重试时刻
    let modelCatalogMissingRetryAt = Object.create(null); // { provider: ms } 目录外模型的下一次探测时刻
    let modelCatalogIds = Object.create(null); // { provider: { modelId: true } } 最近一次完整目录的 id 集合
    let modelCatalogPending = Object.create(null); // { provider: Promise } 同一 provider 的目录请求并发去重
    let modelImageInputCache = Object.create(null); // { provider: { modelId: boolean } }；仅明确声明 image 才写入
    let modelCapabilityRefreshed = Object.create(null); // { provider + '\u0000' + model: true } 能力已明确或目录已明确
    let modelCapabilityRetryAt = Object.create(null); // { provider + '\u0000' + model: ms } 能力缺失/失败后的重试时刻
    let modelCapabilityPending = Object.create(null); // { provider + '\u0000' + model: Promise } 能力请求并发去重
    let modelCatalogGeneration = 0; // 适配器更新后丢弃旧请求结果，防止旧目录回写

    function llmService() {
      try {
        return ctx.get && typeof ctx.get === 'function' ? ctx.get('llm') : null;
      } catch (err) {
        return null;
      }
    }

    function modelImageInputCapability(info) {
      if (!info || !Array.isArray(info.inputModalities)) return null;
      return info.inputModalities.indexOf('image') !== -1;
    }

    function modelCatalogNeedsRefresh(provider, model, nowMs, force) {
      if (!provider) return false;
      if (force || !modelCatalogRefreshed[provider]) return true;
      const ids = modelCatalogIds[provider];
      if (ids && model && !Object.hasOwn(ids, model)) {
        return nowMs >= (modelCatalogMissingRetryAt[provider] || 0);
      }
      return nowMs >= (modelCatalogRetryAt[provider] || 0);
    }

    async function refreshModelCatalog(provider, force, model) {
      const llm = llmService();
      if (!llm || typeof llm.listModels !== 'function' || !provider) return;
      const now = Date.now();
      if (!force && !modelCatalogNeedsRefresh(provider, model || '', now, false)) return;
      if (modelCatalogPending[provider]) return modelCatalogPending[provider];
      const generation = modelCatalogGeneration;
      const task = (async function () {
        let catalogSucceeded = false;
        try {
          const models = await llm.listModels(provider);
          const map = Object.create(null);
          const imageInputMap = Object.create(null);
          const ids = Object.create(null);
          if (Array.isArray(models)) {
            for (let i = 0; i < models.length; i++) {
              const m = models[i];
              if (m && typeof m.id === 'string' && m.id.length > 0) {
                ids[m.id] = true;
                if (typeof m.name === 'string' && m.name.length > 0) map[m.id] = m.name;
                const capability = modelImageInputCapability(m);
                if (capability !== null) imageInputMap[m.id] = capability;
              }
            }
          }
          catalogSucceeded = true;
          if (generation === modelCatalogGeneration) {
            modelNameCache[provider] = map;
            modelImageInputCache[provider] = imageInputMap;
            modelCatalogIds[provider] = ids;
            modelCatalogRefreshed[provider] = true;
            modelCatalogRetryAt[provider] = Date.now() + MODEL_CATALOG_REFRESH_MS;
            modelCatalogMissingRetryAt[provider] = Date.now() + MODEL_DIRECTORY_RETRY_MS;
          }
        } catch (err) {
          // 目录查询失败保留旧缓存，但不要永久锁死；下一次按退避时间再试。
          if (generation === modelCatalogGeneration) {
            modelCatalogRefreshed[provider] = true;
            modelCatalogRetryAt[provider] = Date.now() + MODEL_DIRECTORY_RETRY_MS;
            modelCatalogMissingRetryAt[provider] = Date.now() + MODEL_DIRECTORY_RETRY_MS;
          }
        }
        try {
          const provs = typeof llm.listProviders === 'function' ? await llm.listProviders() : null;
          if (generation === modelCatalogGeneration && Array.isArray(provs)) {
            for (let i = 0; i < provs.length; i++) {
              const p = provs[i];
              if (p && typeof p.id === 'string' && p.id.length > 0 && typeof p.name === 'string' && p.name.length > 0) providerNameCache[p.id] = p.name;
            }
          }
        } catch (err) { /* 服务商目录失败不影响模型目录与信息栏其余内容 */ }
        // 仅用于让调试器/静态审计能明确看到“空数组也是成功响应”，不改变回退策略。
        return catalogSucceeded;
      })();
      modelCatalogPending[provider] = task;
      task.then(function () {
        if (modelCatalogPending[provider] === task) modelCatalogPending[provider] = null;
      }, function () {
        if (modelCatalogPending[provider] === task) modelCatalogPending[provider] = null;
      });
      return task;
    }

    // listModels 只提供目录概要时，按当前选中模型读取完整能力；失败或未知时不显示标识，
    // 避免通过模型名称猜测造成错误标注。未拿到能力时保留“未知”并退避重试，适配新模型无需发版。
    async function refreshModelCapability(provider, model, force) {
      const cacheKey = provider + '\u0000' + model;
      if (!provider || !model) return;
      if (!force && modelCapabilityRefreshed[cacheKey]) return;
      if (!force && Date.now() < (modelCapabilityRetryAt[cacheKey] || 0)) return;
      const llm = llmService();
      if (!llm || typeof llm.resolveModelInfo !== 'function') return;
      if (modelCapabilityPending[cacheKey]) return modelCapabilityPending[cacheKey];
      const generation = modelCatalogGeneration;
      const task = (async function () {
        let info = null;
        try {
          info = await llm.resolveModelInfo(provider, model);
        } catch (err) {
          if (generation === modelCatalogGeneration) modelCapabilityRetryAt[cacheKey] = Date.now() + MODEL_DIRECTORY_RETRY_MS;
          return;
        }
        if (generation !== modelCatalogGeneration) return;
        if (info && typeof info.name === 'string' && info.name.length > 0) {
          const providerNames = Object.hasOwn(modelNameCache, provider) ? modelNameCache[provider] : Object.create(null);
          providerNames[model] = info.name;
          modelNameCache[provider] = providerNames;
        }
        const capability = modelImageInputCapability(info);
        const providerMap = Object.hasOwn(modelImageInputCache, provider) ? modelImageInputCache[provider] : Object.create(null);
        if (capability !== null) {
          providerMap[model] = capability;
          modelImageInputCache[provider] = providerMap;
          modelCapabilityRefreshed[cacheKey] = true;
          modelCapabilityRetryAt[cacheKey] = 0;
        } else if (Object.hasOwn(providerMap, model)) {
          // listModels 已经明确给出能力，resolveModelInfo 的概要响应不能把它覆盖成 false。
          modelCapabilityRefreshed[cacheKey] = true;
          modelCapabilityRetryAt[cacheKey] = 0;
        } else {
          // 新模型可能刚出现，或新版 DSH 尚未提供完整字段；定时重试而不是永久缓存 unknown。
          modelCapabilityRetryAt[cacheKey] = Date.now() + MODEL_DIRECTORY_RETRY_MS;
        }
      })();
      modelCapabilityPending[cacheKey] = task;
      task.then(function () {
        if (modelCapabilityPending[cacheKey] === task) modelCapabilityPending[cacheKey] = null;
      }, function () {
        if (modelCapabilityPending[cacheKey] === task) modelCapabilityPending[cacheKey] = null;
      });
      return task;
    }

    // 刷新当前激活 provider 的目录名缓存（启动 / 适配器或设置变化 / 切模型后按需调用）
    function refreshActiveModelCatalog(force) {
      const sel = modelSelection();
      return Promise.resolve(refreshModelCatalog(sel.provider, force === true, sel.model)).then(function () {
        return refreshModelCapability(sel.provider, sel.model, force === true);
      });
    }

    // ---------- 定价计算 ----------
    // 价目键解析（"服务商:模型"作用域键优先，回退裸模型键）实现在 src/accounting.js。
    // 审计修正（2026-10-05）：曾按官方预告把 deepseek-v4-pro 在 2026-09-14 12:00 之后
    // 重定向到 deepseek-flash 价目；DeepSeek 随后改口，重定向已删除。铁律保持不变：
    // 只有官方已生效的价目才进 PRICING，预测性路由不得改变计费。
    function computePricing(nowMs, selection) {
      const sel = selection || modelSelection();
      const entry = pricingEntryFor(sel.provider, sel.model);
      const period = entry && entry.mode === 'peak-valley' ? currentPeriod(nowMs) : 'flat';
      let prices = null;
      if (entry) {
        prices = entry.mode === 'peak-valley' ? entry[period] : entry.price;
      }
      const switchInfo = entry && entry.mode === 'peak-valley' ? nextPeriodLabel(nowMs) : null;
      return {
        model: sel.model,
        provider: sel.provider,
        providerDisplay: providerDisplayFromCache(sel.provider, providerNameCache, PROVIDER_DISPLAY, t),
        modelDisplay: modelDisplayFromCache(sel.model, sel.provider, modelNameCache, t),
        acceptsImageInput: modelImageInputCache[sel.provider] && Object.hasOwn(modelImageInputCache[sel.provider], sel.model)
          ? modelImageInputCache[sel.provider][sel.model] : null,
        fallback: sel.fallback || !entry,
        mode: entry ? entry.mode : 'unknown',
        period: period,
        prices: prices,
        nextSwitch: switchInfo,
        refreshedAt: nowMs,
      };
    }

    // ---------- 当前激活服务商余额（含预警） ----------
    // 模型目录 provider id → 余额账户 key（余额来源表，不是花费归属表 —— 见 balanceAccountForProvider）：
    // 已知映射返回对应账户；未知返回 null，不借用其他服务商的账户。
    // 目的：余额/币种跟随"活跃模型的服务商"，避免 OpenAI 模型激活时仍显示 DeepSeek ¥ 余额与 ¥0 花费。
    // 订阅制与账单制各自有专属通道，余额快照对它们一律不参与。
    function balanceProviderKey(pid) {
      if (!pid) return null;
      if (billingSourceFor(pid)) return null;
      if (subscriptionSourceFor(pid)) return null;
      // Recognize Ark without changing the historical ledger account bucket.
      if (pid === 'volcengine-ark') return '';
      // Compshare Agent Plan 和 KwaiKAT Coding Plan 的剩余额度不是现金余额。
      // 花费仍记在原来的账户键上，余额读取单独拆开，避免把现金余额显示成套餐余量。
      if (pid === 'compshare') return 'compshare';
      if (pid === 'kwaikat') return 'kwaikat';
      return balanceAccountForProvider(pid);
    }

    function activeBalanceSummary(nowMs, selection) {
      // 只跟随已确认的活跃模型服务商。展示 RPC 传入 selection 时，缺失选择
      // 必须保持 pending，绝不借用默认 provider/模型或另一个请求里的 provider。
      const selected = selection || modelSelection();
      const activeProvider = selectionIsResolved(selected) ? selected.provider : '';
      if (!activeProvider) {
        return { provider: null, displayName: t('ui.modelSelectionPending'), selectionPending: true, unmapped: false, data: null, fetchedAt: null, error: null, alert: null, now: nowMs };
      }
      const pid = balanceProviderKey(activeProvider);
      // 没有身份映射才是真的未知服务商。已知的 DSH 预置服务商即使没有公开账户
      // 接口，也仍应保留模型识别与本地 token 账本，不能误报为“不支持”。
      if (pid === null) {
        return { provider: activeProvider, displayName: t('ui.notSupported'), selectionPending: false, unmapped: true, data: null, fetchedAt: null, error: null, alert: null, now: nowMs };
      }
      const prov = Object.hasOwn(PROVIDERS, pid) ? PROVIDERS[pid] : null;
      if (!prov) {
        return {
          provider: activeProvider,
          displayName: providerDisplayFromCache(activeProvider, providerNameCache, PROVIDER_DISPLAY, t),
          selectionPending: false,
          unmapped: false,
          accountDataUnavailable: true,
          data: null,
          fetchedAt: null,
          error: null,
          alert: null,
          now: nowMs,
        };
      }
      const snap = balances[pid] || { data: null, fetchedAt: null, error: null };
      let alert = null;
      if (snap.data && snap.data.total != null && !snap.data.unit) {
        const threshold = config.alertThreshold;
        const total = snap.data.total;
        alert = {
          active: total < threshold,
          threshold: threshold,
          currency: snap.data.currency || 'CNY',
          total: total,
        };
      }
      return {
        provider: prov.id,
        displayName: prov.displayName,
        currency: snap.data ? snap.data.currency : (prov.currency || (prov.id === 'deepseek' ? 'CNY' : 'USD')),
        data: snap.data,
        fetchedAt: snap.fetchedAt,
        error: snap.error,
        alert: alert,
        now: nowMs,
      };
    }

    // ---------- 账本（issue #260：跑在 worker 线程里，主线程不再同步碰 sqlite） ----------
    // 历史记录与会话索引仍只落盘；但 sqlite 连接归 worker 线程所有（src/ledger-worker.js），
    // 宿主主线程只收发消息。这样即使 sqlite 调用慢住/卡住，宿主也照常 accept 新连接，插件
    // 退化成「账本不可用」，而不是把整个 DSH 拖死。旧的同步迁移/回填也一并交给 worker。
    const LEDGER_DISABLED = process.env.DSH_BOTTOM_INFO_BAR_LEDGER === 'off';
    const ledgerClient = LEDGER_DISABLED ? null : createLedgerClient({
      dir: DATA_DIR,
      log: function (message) { try { console.warn(message) } catch (err) { /* 日志失败无害 */ } },
    });
    let ledger = null; // 打开成功后指向同一个 client；调用方据此判断「账本可用」
    let ledgerError = null;
    let ledgerStartPromise = null;
    let backfillInFlight = null;
    let backfillAgain = false;
    let activeUsageStreams = 0;
    let disposed = false;
    const perfCounters = __usageInternals.counters;
    hardenLedgerFilePermissions();

    function ledgerUnavailableError() {
      const err = new Error(ledgerError ? ledgerError.message : 'Ledger is unavailable');
      err.status = 503;
      return err;
    }

    // 打开账本（异步、可重入）：在 promise 完成前，宿主主线程上不会发生任何 sqlite 工作。
    function startLedger() {
      if (LEDGER_DISABLED) {
        if (!ledgerError) ledgerError = { kind: 'journal-failed', message: 'Usage ledger is disabled by DSH_BOTTOM_INFO_BAR_LEDGER=off', at: Date.now() };
        return Promise.reject(ledgerUnavailableError());
      }
      if (ledger) return Promise.resolve(ledger);
      if (ledgerStartPromise) return ledgerStartPromise;
      ledgerStartPromise = (async function () {
        try {
          await ledgerClient.start();
          if (existsSync(LEDGER_CLEAR_MARKER_FILE)) {
            await ledgerClient.clear();
            clearLedgerArtifacts();
          }
          if (ledgerClient.warning) {
            ledgerError = { kind: 'snapshot-stale', message: ledgerClient.warning, at: Date.now() };
            console.warn('[dsh-bottom-info-bar] ' + ledgerClient.warning);
          }
          ledger = ledgerClient;
          return ledger;
        } catch (err) {
          ledgerError = { kind: 'journal-failed', message: String((err && err.message) || err), at: Date.now() };
          console.warn('[dsh-bottom-info-bar] Ledger unavailable: ' + ledgerError.message);
          throw ledgerUnavailableError();
        }
      })();
      return ledgerStartPromise;
    }

    // 汇总类 RPC 可以为账本启动等一小会儿；超时就按「初始化中」降级，绝不阻塞宿主。
    const LEDGER_SUMMARY_WAIT_MS = 1500;
    function waitForLedger(ms) {
      if (ledger) return Promise.resolve(true);
      return new Promise(function (resolve) {
        let settled = false;
        function finish(value) {
          if (settled) return;
          settled = true;
          resolve(value);
        }
        const timer = setTimeout(function () { finish(false) }, ms);
        if (timer && typeof timer.unref === 'function') timer.unref();
        startLedger().then(function () { clearTimeout(timer); finish(true) }, function () { clearTimeout(timer); finish(false) });
      });
    }

    async function requireLedger() {
      if (disposed) throw ledgerUnavailableError();
      return startLedger();
    }
    function accountBucketKey(account) { return safeMapKey(account == null ? NULL_ACCOUNT_KEY : account); }

    // 明细扫描改为按页异步读取（worker 分页返回），不再一次把整天记录拉进主线程。
    async function scanDetailRange(fromTs, toTs, visit) {
      const store = await requireLedger();
      perfCounters.detailScanCalls += 1;
      let cursor = null;
      for (;;) {
        const page = await store.scanPage(fromTs, toTs, cursor, 512);
        for (const item of page.records) {
          perfCounters.detailRecordsScanned += 1;
          visit(item.record);
        }
        if (page.done) return;
        cursor = page.cursor;
        if (!cursor) return;
      }
    }

    // 账本 worker 持有自己的价目副本：回填前先等主线程合并过的远程价目同步过去。
    function backfillUnpricedRecords() {
      if (!ledgerClient || LEDGER_DISABLED || disposed) return Promise.resolve(0);
      if (backfillInFlight) { backfillAgain = true; return backfillInFlight; }
      backfillInFlight = ledgerPricingChain.then(function () {
        return ledgerClient.backfill('builtin-backfill-' + packageVersion());
      }).then(function (changed) {
        if (!ledgerClient.warning) ledgerError = null;
        return changed;
      }).catch(function (err) {
        // 打开失败已经由 startLedger 记成 journal-failed；回填本身的失败才算 snapshot-stale。
        if (ledger) {
          ledgerError = { kind: 'snapshot-stale', message: String((err && err.message) || err), at: Date.now() };
          console.warn('[dsh-bottom-info-bar] Ledger pricing update failed: ' + ledgerError.message);
        }
        return 0;
      }).finally(function () {
        backfillInFlight = null;
        if (backfillAgain && !disposed) {
          backfillAgain = false;
          void backfillUnpricedRecords();
        }
      });
      return backfillInFlight;
    }
    async function appendUsageJournal(record) {
      try {
        const store = await requireLedger();
        await store.append(record);
        return null;
      } catch (err) {
        return { kind: 'journal-failed', message: String((err && err.message) || err), at: Date.now() };
      }
    }
    function hasUsageTokens(usage) {
      if (!usage || typeof usage !== 'object') return false;
      return ['uncachedInputTokens', 'inputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'outputTokens'].some(function (key) {
        return usage[key] != null;
      });
    }

    const unpricedWarnedModels = new Set(); // 每个模型只提醒一次，避免高频 warn 刷日志

    async function recordUsage(options, usage, status) {
      const u = usage || {};
      // 数值清洗：uncachedInputTokens 的 != null 对 NaN 恒真、|| 0 挡不住 Infinity/负值——
      // 统一 sanitizeTokens（NaN/Infinity/负数/非数字 → 0），坏数值不进内存汇总也不落盘
      const rec = {
        id: randomUUID(),
        ts: Date.now(),
        model: options.model || '',
        provider: options.provider || '',
        sessionId: options.sessionId || '',
        purpose: options.purpose || '',
        input: sanitizeTokens(u.uncachedInputTokens != null ? u.uncachedInputTokens : u.inputTokens),
        cacheRead: sanitizeTokens(u.cacheReadTokens),
        cacheWrite: sanitizeTokens(u.cacheWriteTokens),
        output: sanitizeTokens(u.outputTokens),
        status: status === 'interrupted' ? 'interrupted' : 'completed',
      };
      // 单调时间戳由账本 worker 在写入时保证（同毫秒并发也不会串会话），主线程不再查 lastTs。
      // Freeze the actual price at usage time.  Historical totals must not
      // change merely because the plugin's reference price table is updated.
      // 第二阶段（issue #317）：DeepSeek 账户结算币种跟余额快照走——美元账户的调用
      // 按官方美元价目计价（deepseek-usd: 作用域），人民币账户沿用人民币价目；
      // 快照未就绪（启动初期）或该 provider 无余额概念时回退既有行为（模型价目币种），绝不猜测。
      // 余额键走 balanceProviderKey（deepseek-official 与 deepseek 共用 deepseek 余额），
      // 不直接拿 provider 当键。
      const balanceKey = balanceProviderKey(rec.provider);
      const balanceSnap = balanceKey ? balances[balanceKey] : null;
      const accountCurrency = balanceSnap && balanceSnap.data
        && (balanceSnap.data.currency === 'USD' || balanceSnap.data.currency === 'CNY')
        ? balanceSnap.data.currency : null;
      const billed = costOf(rec, false, accountCurrency);
      // ① 聚合商在 usage 中直接给出的真实金额（如 OpenRouter 的 usage.cost）——
      //    官方报出的钱优先级最高，聚合商场景从此免维护静态价目表；
      // ② 价目表换算（当前各家官方单价）；③ 都没有 → unpriced 待启动回填。
      const reportedCost = parseFiniteNonNegativeAmount(u.cost);
      if (billed == null && reportedCost != null) {
        rec.cost = reportedCost;
        rec.currency = Object.hasOwn(PROVIDER_REPORTED_CURRENCY, rec.provider)
          ? PROVIDER_REPORTED_CURRENCY[rec.provider]
          : modelCurrency(rec.provider, rec.model, accountCurrency);
        rec.pricingStatus = 'priced';
        rec.pricingVersion = 'provider-reported-' + packageVersion();
      } else if (billed != null) {
        rec.currency = modelCurrency(rec.provider, rec.model, accountCurrency);
        rec.cost = billed;
        rec.pricingStatus = 'priced';
        rec.pricingVersion = 'builtin-' + packageVersion();
      } else {
        rec.pricingStatus = 'unpriced';
        rec.pricingVersion = null;
        // 诊断：理论上本插件任一实例的 PRICING 均应同步；若此处为 false 说明存在多副本或键名不匹配。
        // 每个模型仅首次出现时提醒一次，防止未收录模型（如订阅目录下的混合路由）高频刷日志
        const modelKey = createHash('sha256').update(rec.model).digest('hex');
        if (!unpricedWarnedModels.has(modelKey) && unpricedWarnedModels.size < 128) {
          unpricedWarnedModels.add(modelKey);
          console.warn('[dsh-bottom-info-bar] 记账未计价（每模型仅提示一次）：model="' + rec.model.slice(0, 200) + '" 价目表含该模型=' + Boolean(
            Object.hasOwn(PRICING, rec.model) || Object.hasOwn(PRICING, rec.provider + ':' + rec.model)
          ));
        }
      }
      const writeError = await appendUsageJournal(rec);
      if (writeError) {
        ledgerError = writeError;
        console.warn('[dsh-bottom-info-bar] 记账日志追加失败', writeError.message);
        return false;
      }
      perfCounters.recordUsageCount += 1;
      if (ledger && !ledger.warning) ledgerError = null;
      return true;
    }

    ctx.on('llm/stream', async function* (options, next) {
      try {
        activeUsageStreams += 1;
        let stream;
        try {
          stream = await next();
        } catch (err) {
          console.warn('[dsh-bottom-info-bar] llm/stream 获取失败，本次不记账', String((err && err.message) || err));
          throw err; // 保持错误向上传播：不把上游失败消化成空流（仅跳过记账逻辑）
        }
        let latestUsage = null;
        let sawFinish = false;
        let committed = false;
        async function commitUsage(status) {
          if (committed || !hasUsageTokens(latestUsage)) return;
          committed = true;
          try { await recordUsage(options, latestUsage, status); } catch (err) {
            ledgerError = { kind: 'journal-failed', message: String((err && err.message) || err), at: Date.now() };
            console.warn('[dsh-bottom-info-bar] 本次账单未保存', ledgerError.message);
          }
        }
        try {
          for await (const chunk of stream) {
            if (chunk && chunk.type === 'usage' && chunk.usage) {
              // DSH usage chunks are treated as snapshots.  Keep the last one
              // and commit it once when this model response finishes.
              latestUsage = Object.assign({}, chunk.usage);
            }
            if (chunk && chunk.type === 'finish') sawFinish = true;
            yield chunk;
          }
        } catch (err) {
          await commitUsage('interrupted');
          throw err;
        } finally {
          await commitUsage(sawFinish ? 'completed' : 'interrupted');
        }
      } finally {
        activeUsageStreams = Math.max(0, activeUsageStreams - 1);
      }
    });

    // M5：适配器/目录变更（模型增删、provider 改名）→ 丢弃旧能力并重建缓存，信息栏与切换器保持一致。
    // generation guard 会让事件前已经发出的异步请求失效，避免旧目录在新版 DSH 到达后回写。
    function invalidateModelCatalog() {
      modelCatalogGeneration += 1;
      modelCatalogRefreshed = Object.create(null);
      modelCatalogRetryAt = Object.create(null);
      modelCatalogMissingRetryAt = Object.create(null);
      modelCatalogIds = Object.create(null);
      modelCatalogPending = Object.create(null);
      modelImageInputCache = Object.create(null);
      modelCapabilityRefreshed = Object.create(null);
      modelCapabilityRetryAt = Object.create(null);
      modelCapabilityPending = Object.create(null);
    }
    ctx.on('llm/adapters-updated', function () {
      invalidateModelCatalog();
      refreshActiveModelCatalog(true);
    });
    // 新版 DSH 会在设置/客户端文档变化后重建模型目录；监听该事件覆盖“新模型已发布但适配器未重载”的路径。
    ctx.on('settings/document-updated', function () {
      invalidateModelCatalog();
      refreshActiveModelCatalog(true);
    });

    // ---------- 花费计算 ----------
    // 实现见 src/accounting.js 的 costOf：主线程与账本 worker 共用同一套计价算法。
    // ---------- 会话聚合与中位数 ----------
    function median(arr) {
      if (!arr || arr.length === 0) return 0;
      const s = arr.slice().sort(function (a, b) { return a - b; });
      const mid = Math.floor(s.length / 2);
      return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
    }

    // v1.6：sessionTotals 增加账户维度参数——本对话统计只聚合当前账户记录
    // v1.9：改由会话索引直接输出（记账时增量维护，折叠不回删索引），O(会话数) 且与全扫逐字段等价；
    // 账户过滤保持旧口径：activeAccount 为 null/undefined 时不过滤（全部会话）
    async function sessionTotals(activeAccount) {
      const store = await requireLedger();
      return store.recentSessions(activeAccount, CALIB_SESSIONS);
    }

    function calibrationFrom(sessions, n) {
      if (!sessions || sessions.length === 0) return null;
      const recent = sessions.slice(-n);
      const count = recent.length;
      return {
        count: count,
        label: t('host.basedOnYourLastSessions', { count: count }),
        medianInput: median(recent.map(function (s) { return s.input; })),
        medianCacheRead: median(recent.map(function (s) { return s.cacheRead; })),
        medianCacheWrite: median(recent.map(function (s) { return s.cacheWrite; })),
        medianOutput: median(recent.map(function (s) { return s.output; })),
      };
    }

    // Issue #44：本会话只聚合当前会话及 DSH 明确标记为 origin=subagent 的后代。
    // 旧实现用“当前会话最早时间 + 同账户后续所有记录”推测子代理，会把并行的其他会话
    // 一并算进来；没有 sessionController 的老宿主则安全退回“只算选中会话”，绝不猜测。
    async function currentSessionSummary(activeAccount, sessionId) {
      const store = await requireLedger();
      if (await store.count() === 0) return null;
      if (!sessionId) return null; // 无可用会话 ID：不猜测归属，客户端显示 ¥0.000，而非回退最近会话
      const norm = normalizeSessionIdValue(sessionId);
      if (!norm) return null;
      // 双保险：谱系增强属于可选能力，任何意外都不得让整个花费查询失败（Issue #67）。
      let lineageItems = null;
      try {
        lineageItems = await readSessionLineageItems();
      } catch (err) {
        warnSessionLineageUnavailable(err);
      }
      const ownedSessionIds = lineageItems ? sessionLineageIds(lineageItems, norm) : new Set([norm]);
      const acc = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, costs: {}, unpricedRecords: 0, unpricedTokens: 0 };
      let matched = false;
      // Issue #245：账本只记"插件看到过的"调用，装插件之前那段永远没有记录。
      // 这里把该会话（含谱系后代）最早一条记录的 ts 一并带回客户端，让 tooltip 能如实
      // 说出"统计自 几点几分"，而不是让「本会话」被读成整场会话。取 MIN 而非首条：
      // 子代理会话可能先于主会话落账，边界取最早的那个才诚实。
      let sinceTs = null;
      const ownedEntries = await store.ownedSessions(activeAccount, ownedSessionIds);
      for (const entry of ownedEntries) {
        matched = true;
        if (entry.minTs != null && (sinceTs == null || entry.minTs < sinceTs)) sinceTs = entry.minTs;
        acc.input += entry.input;
        acc.cacheRead += entry.cacheRead;
        acc.cacheWrite += entry.cacheWrite;
        acc.output += entry.output;
        acc.unpricedRecords += entry.unpricedRecords || 0;
        acc.unpricedTokens += entry.unpricedTokens || 0;
        for (const currency of Object.keys(entry.costs || {})) {
          acc.costs[currency] = (acc.costs[currency] || 0) + (Number(entry.costs[currency]) || 0);
        }
      }
      if (!matched) return null; // 明确传入但未命中（新会话尚无记账）→ 客户端显示 ¥0.000
      const denom = acc.input + acc.cacheRead + acc.cacheWrite;
      return {
        input: acc.input,
        cacheRead: acc.cacheRead,
        cacheWrite: acc.cacheWrite,
        output: acc.output,
        tokens: acc.input + acc.cacheRead + acc.cacheWrite + acc.output,
        costs: acc.costs || {},
        // 未计价记录数与 token 数：客户端据此显示"费用暂不可计算"，绝不把 0 当成真实花费
        unpricedRecords: acc.unpricedRecords,
        unpricedTokens: acc.unpricedTokens,
        // 按 token 计的缓存读取占比（一位小数）。注意口径：本字段覆盖当前会话**及其子代理**
        // （谱系合计），而底栏顶部那行"缓存命中"来自 DSH 原生 tokenUsage 投影（仅主 Agent）。
        hitRate: denom > 0 ? Math.round((acc.cacheRead / denom) * 1000) / 10 : null,
        // 该会话最早的记账时刻（Issue #245）：客户端据此在 tooltip 写明统计起点。
        // 没有它时客户端不编造"统计自何时"，只保留原有的含子代理说明。
        sinceTs: sinceTs,
      };
    }

    function activeCurrency(selection) {
      // 币种跟随活跃模型服务商（与余额账户同源）：deepseek → CNY、openrouter → USD；
      // 余额快照未就绪时回退已确认模型的定价币种；未确认时返回 null，避免显示错币种
      const sel = selection || modelSelection();
      if (!selectionIsResolved(sel)) return null;
      const key = balanceProviderKey(sel.provider);
      if (key !== null) {
        const snap = balances[key];
        if (snap && snap.data && snap.data.unit) return modelCurrency(sel.provider, sel.model);
        if (snap && snap.data && snap.data.currency) return snap.data.currency;
        if (Object.hasOwn(PROVIDERS, key)) return modelCurrency(sel.provider, sel.model);
      }
      // 没有余额接口的服务商（订阅/账单/无公开账户数据）：账户已登记、且服务商自报金额或当前模型
      // 有价目时才汇总；未计价模型只记 token，汇总留空，不显示假 0
      if (accountForProvider(sel.provider) === null) return null;
      if (Object.hasOwn(PROVIDER_REPORTED_CURRENCY, sel.provider)) return PROVIDER_REPORTED_CURRENCY[sel.provider];
      if (sel.model && pricingEntryFor(sel.provider, sel.model)) return modelCurrency(sel.provider, sel.model);
      return null;
    }

    function recordCurrency(record) {
      return record && typeof record.currency === 'string' && record.currency.length > 0
        ? record.currency
        : modelCurrency(record && record.provider, record && record.model);
    }

    async function spendSummary(nowMs, selection) {
      const sel = selection || modelSelection();
      if (!selectionIsResolved(sel)) return null;
      // v1.6：计算当前活跃账户
      const activeAccount = accountForProvider(sel.provider);
      const balanceKey = balanceProviderKey(sel.provider);
      if (balanceKey === null) return null;
      const snap = balances[balanceKey] || { data: null };
      // 魔粒这类非货币额度不能拿来和人民币/美元花费比，剩余天数估算直接跳过
      if (snap.data && snap.data.unit) return null;
      const balance = snap.data ? snap.data.total : null;
      const cur = activeCurrency(sel);
      if (!cur) return null;
      const cutoff = nowMs - SPEND_DAYS * MS_PER_DAY;
      const cutoffDay = beijingDayKey(cutoff);
      const accountKey = accountBucketKey(activeAccount);
      const currencyKey = safeMapKey(cur);
      let total = 0;
      let offpeakTotal = 0;
      let daysActive = 0;
      // 完整天读桶；截止日（含 cutoff 之前的部分天）在明细上逐条过滤，保持与旧全扫等价
      const store = await requireLedger();
      const fullDays = await store.daySum(activeAccount, cur, beijingDayKey(beijingDayStartMs(cutoffDay) + MS_PER_DAY));
      total = fullDays.cost;
      offpeakTotal = fullDays.offpeak;
      daysActive = fullDays.active;
      let boundaryDayActive = false;
      await scanDetailRange(beijingDayStartMs(cutoffDay), beijingDayStartMs(cutoffDay) + MS_PER_DAY, function (r) {
        if (r.ts < cutoff) return;
        // v1.6：账户 + 币种双条件过滤
        if (activeAccount !== null && recordAccount(r) !== activeAccount) return;
        if (recordCurrency(r) !== cur) return; // 只聚合活动币种，避免跨币种相加
        const c = costOf(r, false);
        if (c == null) return;
        boundaryDayActive = true;
        total += c;
        const oc = costOf(r, true);
        if (oc != null) offpeakTotal += oc;
      });
      if (boundaryDayActive) daysActive += 1;
      if (total <= 0 || balance == null) return null;
      daysActive = Math.max(1, daysActive);
      const dailySpend = total / daysActive;
      const offpeakDailySpend = offpeakTotal / daysActive;
      return {
        days: SPEND_DAYS,
        daysActive: daysActive,
        totalSpend: Math.round(total * 100) / 100,
        dailySpend: Math.round(dailySpend * 100) / 100,
        balance: balance,
        daysLeft: dailySpend > 0 ? Math.round(balance / dailySpend * 10) / 10 : null,
        offpeakDailySpend: Math.round(offpeakDailySpend * 100) / 100,
        offpeakDaysLeft: offpeakDailySpend > 0 ? Math.round(balance / offpeakDailySpend * 10) / 10 : null,
        note: t('host.estimatedFromSpendingOverThe', { SPEND_DAYS: SPEND_DAYS }),
      };
    }

    // ---------- 今日花费（北京时间当日累计，v1.6 账户 + 币种双条件过滤） ----------
    // v1.9：直接读当日桶 O(1)（桶在记账时即含全部记录，含 unpriced 的 token，cost 只算 priced）
    async function todaySpend(nowMs, selection) {
      const sel = selection || modelSelection();
      if (!selectionIsResolved(sel)) return null;
      const activeAccount = accountForProvider(sel.provider);
      const key = beijingDayKey(nowMs);
      const cur = activeCurrency(sel);
      if (!cur) return null;
      const bucket = await (await requireLedger()).daySum(activeAccount, cur, key, beijingDayKey(beijingDayStartMs(key) + MS_PER_DAY));
      return Math.round(bucket.cost * 1000) / 1000;
    }

    // ---------- 本月/近30天花费（v1.6 账户 + 币种双条件过滤） ----------
    async function monthSpend(nowMs, selection) {
      const sel = selection || modelSelection();
      if (!selectionIsResolved(sel)) return null;
      const activeAccount = accountForProvider(sel.provider);
      const d = new Date(nowMs + BEIJING_OFFSET_MS);
      const key = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
      const cur = activeCurrency(sel);
      if (!cur) return null;
      const accountKey = accountBucketKey(activeAccount);
      const currencyKey = safeMapKey(cur);
      let total = 0;
      total = (await (await requireLedger()).daySum(activeAccount, cur, key + '-01', key + '-99')).cost;
      return Math.round(total * 1000) / 1000;
    }
    async function last30dSpend(nowMs, selection) {
      const sel = selection || modelSelection();
      if (!selectionIsResolved(sel)) return null;
      const activeAccount = accountForProvider(sel.provider);
      const cutoff = nowMs - 30 * MS_PER_DAY;
      const cutoffDay = beijingDayKey(cutoff);
      const cur = activeCurrency(sel);
      if (!cur) return null;
      const accountKey = accountBucketKey(activeAccount);
      const currencyKey = safeMapKey(cur);
      let total = 0;
      total = (await (await requireLedger()).daySum(activeAccount, cur, beijingDayKey(beijingDayStartMs(cutoffDay) + MS_PER_DAY))).cost;
      // 截止日是半天：桶是整日聚合，不能整读，在明细上逐条过滤保持等价
      await scanDetailRange(beijingDayStartMs(cutoffDay), beijingDayStartMs(cutoffDay) + MS_PER_DAY, function (r) {
        if (r.ts < cutoff) return;
        if (activeAccount !== null && recordAccount(r) !== activeAccount) return;
        if (recordCurrency(r) !== cur) return;
        const c = costOf(r, false);
        if (c != null) total += c;
      });
      return Math.round(total * 1000) / 1000;
    }

    // ---------- 全部花费（v1.6 账户 + 币种双条件过滤） ----------
    // v1.9：全部历史读全量日桶（含已折叠天），不再回扫明细
    async function totalSpend(selection) {
      const sel = selection || modelSelection();
      if (!selectionIsResolved(sel)) return null;
      const activeAccount = accountForProvider(sel.provider);
      const cur = activeCurrency(sel);
      if (!cur) return null;
      const accountKey = accountBucketKey(activeAccount);
      const currencyKey = safeMapKey(cur);
      let total = 0;
      total = (await (await requireLedger()).daySum(activeAccount, cur)).cost;
      return Math.round(total * 1000) / 1000;
    }

    // ---------- 用量汇总 ----------
    // v1.9：全部字段由日桶/会话索引组装（O(桶数+会话数)+边界天扫描）；本会话改为
    // 会话索引 + DSH 谱系读取，各滚动窗仍只扫描截止日，不再随总记录数增长。
    // 账本不可用/仍在启动时的降级载荷：花费字段留空，客户端按 persistence 决定提示文案。
    function usageSummaryUnavailable(nowMs) {
      return {
        sessions: null, calibration: null, currentSession: null, spend: null, todaySpend: null,
        monthSpend: null, last30dSpend: null, totalSpend: null, spendCurrency: null,
        persistence: ledgerError
          ? { state: ledgerError.kind, code: ledgerError.code || null, message: ledgerError.message, at: ledgerError.at || null }
          : { state: 'ok', code: null, message: null, at: null },
        now: nowMs,
      };
    }

    async function getUsageSummary(nowMs, sessionId, selection) {
      const sel = selection || modelSelection();
      if (!selectionIsResolved(sel)) return null;
      // v1.6：计算当前活跃账户，用于会话聚合过滤
      const activeAccount = accountForProvider(sel.provider);
      // 账本跑在 worker 线程里：短暂等待启动，超时按「初始化中」降级 —— 绝不在主线程上等 sqlite。
      if (!ledger) await waitForLedger(LEDGER_SUMMARY_WAIT_MS);
      if (!ledger) return usageSummaryUnavailable(nowMs);
      try {
        const sessions = await sessionTotals(activeAccount);
        const results = await Promise.all([
          ledger.sessionsCount(activeAccount),
          currentSessionSummary(activeAccount, sessionId),
          spendSummary(nowMs, selection),
          todaySpend(nowMs, selection),
          monthSpend(nowMs, selection),
          last30dSpend(nowMs, selection),
          totalSpend(selection),
        ]);
        return {
          sessions: results[0],
          calibration: calibrationFrom(sessions, CALIB_SESSIONS),
          currentSession: results[1],
          spend: results[2],
          todaySpend: results[3],
          monthSpend: results[4],
          last30dSpend: results[5],
          totalSpend: results[6],
          spendCurrency: activeCurrency(sel),
          persistence: ledgerError ? { state: ledgerError.kind, code: ledgerError.code || null, message: ledgerError.message, at: ledgerError.at } : { state: 'ok', code: null, message: null, at: null },
          now: nowMs,
        };
      } catch (err) {
        // 单次读取失败不应让整个信息栏 500：记录原因并按降级载荷返回，下一次轮询再试。
        ledgerError = { kind: 'journal-failed', message: String((err && err.message) || err), at: Date.now() };
        console.warn('[dsh-bottom-info-bar] 用量汇总读取失败: ' + ledgerError.message);
        return usageSummaryUnavailable(nowMs);
      }
    }

    let activeExports = 0;
    async function streamUsageExport(req, res, format) {
      const store = await requireLedger();
      if (store.warning) { const err = new Error(store.warning); err.status = 409; throw err; }
      if (activeExports >= 2) { const err = new Error('A billing download is already in progress. Try again when it finishes.'); err.status = 409; throw err; }
      activeExports++;
      const csv = format === 'csv';
      let aborted = false;
      const close = function () { aborted = true; };
      if (typeof res.on === 'function') res.on('close', close);
      async function send(text) {
        if (aborted || res.destroyed) throw new Error('Export download was interrupted');
        if (!res.write(text)) {
          await new Promise(function (resolveWrite, rejectWrite) {
            function cleanup() { res.removeListener('drain', drained); res.removeListener('close', closed); res.removeListener('error', failed); }
            function drained() { cleanup(); resolveWrite(); }
            function closed() { cleanup(); rejectWrite(new Error('Export download was interrupted')); }
            function failed(err) { cleanup(); rejectWrite(err); }
            res.once('drain', drained); res.once('close', closed); res.once('error', failed);
          });
        }
      }
      function cell(value) {
        if (value == null) return '';
        let text = String(value);
        if (typeof value === 'string' && /^[\s]*[=+@-]/.test(text)) text = "'" + text;
        return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
      }
      // issue #354：cost 是浮点乘除的结果，直接 String() 会写出 0.006554559999999999
      // 这类尾数，WPS/Excel 把超长小数当文本、求和漏计。CSV 里按普通小数写：
      // 最多 12 位小数（内置价目 3 位小数/百万 token，精确值至多 9 位小数，留余量
      // 给远程目录与聚合商报的金额），且总有效数字不超过表格的 15 位上限，去尾零；
      // 极小额也写 0.000000003 而非科学计数。JSON 导出保持账本原值不动。
      function csvCost(value) {
        if (typeof value !== 'number' || !Number.isFinite(value)) return value;
        const integerDigits = Math.abs(value) >= 1 ? String(Math.floor(Math.abs(value))).length : 1;
        const decimals = Math.max(0, Math.min(12, 15 - integerDigits));
        let text = value.toFixed(decimals);
        if (text.indexOf('.') !== -1) text = text.replace(/0+$/, '').replace(/\.$/, '');
        return text === '-0' ? '0' : text;
      }
      let exportId = null;
      try {
        const started = await store.exportStart();
        exportId = started.id;
        const recordCount = started.recordCount;
        res.writeHead(200, { 'Content-Type': csv ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="dsh-bottom-info-bar-billing.' + (csv ? 'csv' : 'json') + '"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        if (csv) await send('timestamp,provider,model,sessionId,purpose,inputTokens,cacheReadTokens,cacheWriteTokens,outputTokens,currency,cost,pricingStatus,pricingVersion,status\r\n');
        else await send('{"version":1,"exportedAt":' + Date.now() + ',"recordCount":' + recordCount + ',"includesArchived":true,"archiveReadError":null,"records":[');
        let count = 0;
        let done = false;
        while (!done) {
          if (aborted || res.destroyed) throw new Error('Export download was interrupted');
          // 分页从 worker 取（每页最多 64 条）：主线程不持有整份快照，也不做同步 sqlite 读。
          const page = await store.exportNext(exportId, 64);
          done = page.done;
          for (const payload of page.rows) {
            const record = JSON.parse(payload);
            if (csv) await send([new Date(record.ts).toISOString(), record.provider, record.model, record.sessionId, record.purpose, record.input, record.cacheRead, record.cacheWrite, record.output, record.currency, csvCost(record.cost), record.pricingStatus, record.pricingVersion, record.status].map(cell).join(',') + '\r\n');
            else await send((count ? ',' : '') + payload);
            count++;
          }
          if (!done) await new Promise(function (resolveTurn) { setImmediate(resolveTurn); });
        }
        res.end(csv ? '' : ']}\n');
      } finally {
        if (typeof res.removeListener === 'function') res.removeListener('close', close);
        activeExports--;
        if (exportId != null) { try { await store.exportEnd(exportId) } catch (err) { /* 下载中断也要释放快照 */ } }
      }
    }

    // ---------- RPC 路由（webServer HTTP，替代动态沙箱 harness.handle） ----------
    const ROUTE_PREFIX = '/_dsh/dsh-bottom-info-bar';
    const ROUTES = {
      getUpdateInfo: async function () {
        // 客户端每 60 秒读一次这个接口，所以本地副本更新完后提醒会自己消失，不必刷新页面或重启宿主。
        // 摘要取自同一个 payload，避免出现第二份版本比较逻辑。
        // 命令按安装形态区分，避免把 link: 安装的用户引导到 npm 命令而丢掉本地代码。
        const payload = await updateStatePayload()
        return Object.assign({}, updateCommandForInstall(), {
          current: payload.diskVersion,
          latest: payload.latest,
          available: payload.available,
          // 自更新（2026-09-25）：disk 已被替换成新版、而内存里仍跑旧代码时，UI 要提示重启。
          // running 与 current(disk) 必须分开，否则「已更新待重启」的提示会自己消失。
          running: payload.runningVersion,
          diskVersion: payload.diskVersion,
          pendingRestart: payload.pendingRestart,
          autoUpdate: payload.autoUpdate,
          holdVersion: payload.holdVersion || null,
          updateStatus: payload,
        })
      },
      // 设置页「版本与更新」区读的完整状态
      getUpdateState: async function () {
        return updateStatePayload()
      },
      // 检查更新（只读）：只问 npm「有没有更高的版本」，然后回报。
      // 绝不下载、绝不替换包文件 —— 这是「检查更新」按钮唯一该做的事。
      // 走引擎而不是读 host 的 TTL 缓存：用户点了按钮就必须真去问一次（缓存命中时那次
      // 查询可能要等 15 分钟才过期，等于按钮什么都没干）。
      checkUpdate: async function () {
        const before = await updateStatePayload()
        if (before.updateSource === 'self' && selfUpdater) {
          if (before.hostAuto === true) {
            const route = await detectHostUpdateRoute()
            if (route && route.backend === 'host' && route.strategy === 'registry') {
              await runHostAutoUpdateCycle(route, { autoInstall: false })
            }
          } else if (before.hostManagedGit !== true) {
            const state = await selfUpdater.run({ mode: 'check', manual: true })
            // 顺手把这次问到的版本灌进缓存，让信息栏与后续状态读取立刻与检查结果一致。
            if (state && typeof state.latest === 'string') {
              updateLatestCache.value = state.latest
              updateLatestCache.expiresAt = Date.now() + updateLatestTtlMs()
            }
          }
        }
        return updateStatePayload()
      },
      enterUpdatePage: async function () {
        updatePageVisited = true
        return { deferredUntilRestart: true }
      },
      // 安装（唯一的写动作）：由用户在手动方式下点「更新到 X」、或点「允许更新到 X」触发。
      // 全自动模式不需要它 —— 那条路由启动流程自己走 install。
      // force=true 表示「我明确要装这个版本」，用于解除回滚后的暂缓（holdVersion）。
      installUpdate: async function (args) {
        const before = await updateStatePayload()
        if (before.updateSource === 'self' && selfUpdater) {
          if (before.hostAuto === true) {
            // registry 安装的手动安装也只走宿主 updateBundle，保证 profile/lock 同步。
            const route = await detectHostUpdateRoute()
            if (route && route.backend === 'host' && route.strategy === 'registry') {
              await runHostAutoUpdateCycle(route, { autoInstall: true })
            }
          } else if (before.hostManagedGit !== true) {
            const force = !!(args && typeof args === 'object' && args.force === true)
            const state = await selfUpdater.run({ mode: 'install', manual: true, force: force })
            if (state && typeof state.latest === 'string') {
              updateLatestCache.value = state.latest
              updateLatestCache.expiresAt = Date.now() + updateLatestTtlMs()
            }
          }
        }
        return updateStatePayload()
      },
      // 旧客户端页面（升级后还没重启、WebView 里仍是上一版界面）调用的老名字。
      // 也只执行检查，绝不让旧页的「检查更新」在无确认时替换文件。
      runUpdateCheck: async function (args) {
        return ROUTES.checkUpdate(args)
      },
      // 更新方式（全自动 / 手动）。手动方式下自动流程只查不装，必须由用户点「更新到 X」。
      setUpdateAuto: async function (args) {
        if (selfUpdater) {
          const enabled = !(args && args.enabled === false)
          selfUpdater.setAutoUpdate(enabled)
        }
        return updateStatePayload()
      },
      // 更新来源（双通道）：self = 本插件全自动更新（默认）；official = DSH 官方更新。
      // 官方更新只在宿主确实能管当前安装时接受；GitHub 分支 / 旧宿主选择 official 会保持 self。
      setUpdateSource: async function (args) {
        if (selfUpdater) {
          const requested = args && args.source === 'official' ? 'official' : 'self'
          const allowed = requested === 'official' ? await detectHostManagedUpdate() : true
          const stored = selfUpdater.setUpdateSource(allowed ? requested : 'self')
          if (stored && stored.updateSource === 'self') {
            // 用户显式切回本插件自动：解除本次启动的「访问过设置页就暂停自动安装」，并立刻唤醒调度器。
            updatePageVisited = false
            if (wakeUpdateScheduler) wakeUpdateScheduler(1200)
          }
        }
        return updateStatePayload()
      },
      // 回滚到最近一次更新的备份（新版启动异常时的人工兜底）。
      // 结果里额外带回 rollback 结论：失败（没有备份 / 没有可回滚版本）必须让界面说出来，
      // 不能点一下什么都没发生。
      rollbackUpdate: async function () {
        // 只有本插件自己的引擎产生的备份才能回滚；用户切到官方通道后由宿主负责恢复。
        const before = await updateStatePayload()
        const hostOwned = before.updateSource === 'official' || before.hostAuto === true || before.hostManagedGit === true
        const result = hostOwned
          ? { restored: false, reason: before.updateSource === 'official' ? 'official-managed' : 'host-managed' }
          : (selfUpdater ? selfUpdater.rollback() : { restored: false, reason: 'disabled' })
        return Object.assign({}, await updateStatePayload(), { rollback: result })
      },
      // 更新亮点 × 关闭：条目永不再弹；返回完整 payload 让界面立刻对齐。
      dismissWhatsNew: async function (args) {
        try {
          const ids = args && Array.isArray(args.ids) ? args.ids : []
          const result = dismissWhatsNew(loadWhatsNewState(), ids)
          if (result.changed && result.state) saveWhatsNewState(result.state)
        } catch (err) { /* 关闭失败静默，下次判定仍会收起 */ }
        return updateStatePayload()
      },
      // 展开看过更新记录：黑点消失，不碰提醒队列。
      markWhatsNewRecordSeen: async function () {
        try {
          const result = markWhatsNewRecordSeen(loadWhatsNewState(), selfUpdateState().runningVersion)
          if (result.changed && result.state) saveWhatsNewState(result.state)
        } catch (err) { /* 同上，静默 */ }
        return updateStatePayload()
      },
      // v1.24.0：额度凭据（阿里 AccessKey / Kimi Key）——插件设置页直接保存/清除。
      // 只读状态永远可用；写入只走白名单引用名，错误用稳定 code 回给客户端翻译。
      getCredentialConfig: async function () {
        return describeCredentialConfig();
      },
      setCredential: async function (args) {
        const ref = credentialConfigRef(args);
        if (!ref) return { ok: false, code: 'invalid-ref' };
        if (typeof ctx.credentials.set !== 'function') return { ok: false, code: 'write-unsupported' };
        const value = credentialConfigValue(args);
        if (!value) return { ok: false, code: 'invalid-value' };
        try {
          await ctx.credentials.set(ref, value);
        } catch (err) {
          // 宿主原始报错可能带路径/细节：只回稳定 code，不把原文透给界面。
          return { ok: false, code: 'write-failed' };
        }
        await refreshSubscriptionAfterCredential(ref);
        return Object.assign({ ok: true }, await describeCredentialConfig());
      },
      clearCredential: async function (args) {
        const ref = credentialConfigRef(args);
        if (!ref) return { ok: false, code: 'invalid-ref' };
        if (typeof ctx.credentials.unset !== 'function') return { ok: false, code: 'write-unsupported' };
        try {
          await ctx.credentials.unset(ref);
        } catch (err) {
          return { ok: false, code: 'write-failed' };
        }
        await refreshSubscriptionAfterCredential(ref);
        return Object.assign({ ok: true }, await describeCredentialConfig());
      },
      getBalanceSnapshot: async function (args) {
        const sel = selectionFromArgs(args);
        // force：客户端刚打开/刷新网页时的强制刷新——当场重查服务商，不等 60s 周期缓存
        const force = !!(args && typeof args === 'object' && args.force === true);
        if (selectionIsResolved(sel)) {
          const key = balanceProviderKey(sel.provider);
          if (key) {
            const firstRequest = markBalanceRequested(key);
            // 首次看到某个账户时也要完成一次初始读取；之后仅由 force 或 60s
            // 后台周期刷新。这样冷启动不轮询无关账户，同时首个非 force RPC
            // 不会拿到一个看似“还没请求过”的空快照。
            if (force || firstRequest) await refreshProviderBalance(key, true);
          }
        }
        return activeBalanceSummary(Date.now(), sel);
      },
      getPricing: async function (args) {
        // M5：目录成功后定期刷新；新出现的目录外模型也会按退避重试，
        // 保证模型名/能力与模型切换器一致，未来新模型无需修改插件代码。
        const sel = selectionFromArgs(args);
        const force = !!(args && typeof args === 'object' && args.force === true);
        const llm = llmService();
        if (llm && modelCatalogNeedsRefresh(sel.provider, sel.model, Date.now(), force)) await refreshModelCatalog(sel.provider, force, sel.model);
        if (llm) await refreshModelCapability(sel.provider, sel.model, force);
        return computePricing(Date.now(), sel);
      },
      getUsageSummary: async function (args) {
        const sessionId = args && typeof args === 'object' ? String(args.sessionId || '') : '';
        return getUsageSummary(Date.now(), sessionId, selectionFromArgs(args));
      },
      exportUsageRecords: async function (args) {
        const store = await requireLedger();
        const recordCount = await store.count();
        const base = { version: 1, exportedAt: Date.now(), recordCount: recordCount, includesArchived: true, archiveReadError: store.warning };
        if (args && args.metadata === true) return Object.assign(base, { downloadUrl: ROUTE_PREFIX + '/downloadUsageRecords' });
        if (recordCount > 256) {
          const err = new Error('This ledger is too large for the old export interface. Reload the plugin settings and use the download button.');
          err.status = 413;
          throw err;
        }
        const page = await store.exportPage(0);
        return Object.assign(base, { records: page.records });
      },
      clearUsageRecords: async function () {
        if (activeUsageStreams > 0) {
          const err = new Error(t('host.usageLedgerBusy'));
          err.status = 409;
          throw err;
        }
        const store = await requireLedger();
        writeFileAtomic(LEDGER_CLEAR_MARKER_FILE, JSON.stringify({ requestedAt: Date.now() }), t);
        const count = await store.clear();
        try {
          clearLedgerArtifacts();
          ledgerError = null;
          return { cleared: true, recordCount: count, warning: null };
        } catch (err) {
          ledgerError = { kind: 'clear-failed', code: 'ledger.clear-failed', message: t('error.ledger.clear-failed', { value: String(err.message || err) }), at: Date.now() };
          return { cleared: false, recordCount: count, warning: ledgerError.message };
        }
      },
      getConfig: function () {
        return { infoDensity: config.infoDensity, alertThreshold: config.alertThreshold };
      },
      getBillingMode: function (args) {
        // 纯本地计算：优先使用客户端已订阅的当前会话模型，避免把另一个会话的
        // process-wide default 错显示到这里。
        const sel = selectionFromArgs(args);
        if (!selectionIsResolved(sel)) return { mode: 'unknown', provider: '', model: '', reason: sel.reason || 'selection-unavailable' };
        return Object.assign(detectBillingMode(sel.provider), { model: sel.model });
      },
      getSubscriptionSnapshot: function (args) {
        const force = !!(args && typeof args === 'object' && args.force === true);
        return getSubscriptionSnapshotRpc(selectionFromArgs(args), force);
      },
      // v1.7 FR-14：账单型快照（云账单 provider）
      getBillingStatus: function (args) {
        const force = !!(args && typeof args === 'object' && args.force === true);
        return getBillingSnapshotRpc(selectionFromArgs(args), force);
      },
      setInfoDensity: function (args) {
        const d = args && typeof args === 'object' ? args.density : null;
        // v1.9.0 PR2：密度从内存态改为落盘持久（重启不再丢）；校验字面保持严格两态
        if (d === 'full' || d === 'compact') {
          if (fieldSettings.infoDensity !== d) {
            fieldSettings.infoDensity = d;
            settingsConfigVersion += 1;
            persistSettings();
          }
          if (config.infoDensity !== d) config.infoDensity = d;
        }
        return { infoDensity: config.infoDensity };
      },
      // ---------- v1.9.0 PR2：字段显隐/颜色配置（白名单校验 + 增量 patch + 原子落盘） ----------
      getFieldConfig: function () {
        return settingsPayload(null);
      },
      setFieldConfig: function (args) {
        const patch = isPlainSettingsObject(args) ? args : null;
        if (!patch || (!Object.hasOwn(patch, 'fields') && !Object.hasOwn(patch, 'colors') && !Object.hasOwn(patch, 'infoDensity') && !Object.hasOwn(patch, 'timeZones') && !Object.hasOwn(patch, 'customText') && !Object.hasOwn(patch, 'customTextValue') && !Object.hasOwn(patch, 'quotaDisplayMode') && !Object.hasOwn(patch, 'displayCurrency'))) {
          throw invalidArgument(t('host.patchMustIncludeFieldsOr'));
        }
        // 先整包校验再应用：非法 patch 一个字段都不落，避免半新半旧
        let normalizedFields = null;
        let normalizedColors = null;
        let normalizedTimeZones = null;
        let normalizedCustomText = null;
        let hasCustomTextPatch = false;
        let normalizedQuotaDisplayMode = null;
        let hasQuotaDisplayModePatch = false;
        let normalizedDisplayCurrency = null;
        let hasDisplayCurrencyPatch = false;
        let normalizedInfoDensity = null;
        let hasInfoDensityPatch = false;
        if (Object.hasOwn(patch, 'infoDensity')) {
          if (patch.infoDensity !== 'full' && patch.infoDensity !== 'compact') throw invalidArgument(t('host.infoDensityMustBeFullOrCompact'));
          normalizedInfoDensity = patch.infoDensity;
          hasInfoDensityPatch = true;
        }
        if (Object.hasOwn(patch, 'fields')) {
          const patchFields = patch.fields;
          if (!isPlainSettingsObject(patchFields)) throw invalidArgument(t('host.fieldsMustBeAnObject'));
          normalizedFields = {};
          for (const key of Object.keys(patchFields)) {
            if (!FIELD_ID_SET.has(key)) throw invalidArgument(t('host.unknownFieldId', { key: key }));
            // D6 用户拍板：锚点字段与其他字段同等可隐藏——白名单只校验 id 合法性，不再对锚点特殊拒绝
            if (typeof patchFields[key] !== 'boolean') throw invalidArgument(t('host.fieldVisibilityMustBeA', { key: key }));
            normalizedFields[key] = patchFields[key];
          }
        }
        if (Object.hasOwn(patch, 'colors')) {
          const patchColors = patch.colors;
          if (!isPlainSettingsObject(patchColors)) throw invalidArgument(t('host.colorsMustBeAnObject'));
          normalizedColors = {};
          for (const key of Object.keys(patchColors)) {
            if (!FIELD_ID_SET.has(key)) throw invalidArgument(t('host.unknownFieldId', { key: key }));
            const value = normalizeColorValue(patchColors[key]);
            if (value === undefined) throw invalidArgument(t('host.colorMustBeAPreset', { key: key }));
            normalizedColors[key] = value;
          }
        }
        // 日期格式自定义已下线：旧客户端若仍随 patch 发来，直接忽略（不抛错，保证旧 bundle 平滑过渡）。
        if (Object.hasOwn(patch, 'timeZones')) {
          const tz = patch.timeZones;
          if (!isPlainSettingsObject(tz)) throw invalidArgument(t('host.timeZonesMustBeAnObject'));
          normalizedTimeZones = {};
          if (Object.hasOwn(tz, 'main')) {
            if (!isValidTimeZone(tz.main)) throw invalidArgument(t('host.timeZoneMustBeAValid', { key: 'main' }));
            normalizedTimeZones.main = tz.main
          }
          if (Object.hasOwn(tz, 'world')) {
            if (!isValidTimeZone(tz.world)) throw invalidArgument(t('host.timeZoneMustBeAValid', { key: 'world' }));
            normalizedTimeZones.world = tz.world
          }
          if (Object.keys(normalizedTimeZones).length === 0) throw invalidArgument(t('host.timeZonesMustBeAnObject'));
        }
        const customTextKey = Object.hasOwn(patch, 'customText') ? 'customText' : (Object.hasOwn(patch, 'customTextValue') ? 'customTextValue' : null)
        if (customTextKey) {
          hasCustomTextPatch = true
          const raw = patch[customTextKey]
          const normalized = normalizeCustomTextValue(raw)
          if (normalized === undefined) {
            if (typeof raw !== 'string') throw invalidArgument(t('host.customTextMustBeAString'));
            else throw invalidArgument(t('host.customTextTooLong'));
          }
          normalizedCustomText = normalized
        }
        if (Object.hasOwn(patch, 'quotaDisplayMode')) {
          hasQuotaDisplayModePatch = true
          const normalized = normalizeQuotaDisplayMode(patch.quotaDisplayMode)
          if (normalized === null) throw invalidArgument(t('host.quotaDisplayModeInvalid'))
          normalizedQuotaDisplayMode = normalized
        }
        if (Object.hasOwn(patch, 'displayCurrency')) {
          hasDisplayCurrencyPatch = true
          const normalized = normalizeDisplayCurrencyStrict(patch.displayCurrency)
          if (normalized === null) throw invalidArgument(t('host.displayCurrencyInvalid'))
          normalizedDisplayCurrency = normalized
        }
        let changed = false;
        let persistError = null;
        for (const key of Object.keys(normalizedFields || {})) {
          if (fieldSettings.fields[key] !== normalizedFields[key]) {
            fieldSettings.fields[key] = normalizedFields[key];
            changed = true;
          }
        }
        for (const key of Object.keys(normalizedColors || {})) {
          if (fieldSettings.colors[key] !== normalizedColors[key]) {
            fieldSettings.colors[key] = normalizedColors[key];
            changed = true;
          }
        }
        for (const key of Object.keys(normalizedTimeZones || {})) {
          if (fieldSettings.timeZones[key] !== normalizedTimeZones[key]) {
            fieldSettings.timeZones[key] = normalizedTimeZones[key];
            changed = true;
          }
        }
        if (hasCustomTextPatch) {
          if (fieldSettings.customText !== normalizedCustomText) {
            fieldSettings.customText = normalizedCustomText
            changed = true;
          }
        }
        if (hasQuotaDisplayModePatch) {
          if (fieldSettings.quotaDisplayMode !== normalizedQuotaDisplayMode) {
            fieldSettings.quotaDisplayMode = normalizedQuotaDisplayMode
            changed = true;
          }
        }
        if (hasDisplayCurrencyPatch) {
          if (fieldSettings.displayCurrency !== normalizedDisplayCurrency) {
            fieldSettings.displayCurrency = normalizedDisplayCurrency
            changed = true;
          }
        }
        if (hasInfoDensityPatch) {
          if (fieldSettings.infoDensity !== normalizedInfoDensity) {
            fieldSettings.infoDensity = normalizedInfoDensity
            config.infoDensity = normalizedInfoDensity
            changed = true;
          }
        }
        if (changed) {
          settingsConfigVersion += 1;
          persistError = persistSettings();
        }
        return settingsPayload(persistError);
      },
      resetFieldConfig: function () {
        // 只重置标签显隐 + 显示模式 + 时区/自定义文本/订阅窗口百分比方向；颜色保持不动（两个重置按钮彼此独立）
        const defaults = defaultFieldSettings()
        fieldSettings.fields = shallowSettingsCopy(defaults.fields);
        fieldSettings.timeZones = { ...defaults.timeZones }
        fieldSettings.customText = defaults.customText
        fieldSettings.quotaDisplayMode = defaults.quotaDisplayMode
        fieldSettings.displayCurrency = defaults.displayCurrency
        fieldSettings.infoDensity = defaults.infoDensity
        config.infoDensity = defaults.infoDensity
        // 自定义文本重置后为空，开关已为 false，无需额外修正
        settingsConfigVersion += 1;
        const persistError = persistSettings();
        return settingsPayload(persistError);
      },
      resetFieldColors: function () {
        // 只重置颜色为默认（null）；标签显隐保持不动
        fieldSettings.colors = shallowSettingsCopy(defaultFieldSettings().colors);
        settingsConfigVersion += 1;
        const persistError = persistSettings();
        return settingsPayload(persistError);
      },
    };
    // 会写入或触发网络请求的方法必须使用 POST；浏览器和桌面端的认证/防重绑定由宿主
    // connection 服务统一完成，插件不能根据 Origin/Host 自行判断。
    // 更新四件套都走 POST：installUpdate / runUpdateCheck 会替换包内文件，setUpdateAuto 与
    // rollbackUpdate 会改状态，checkUpdate 会写「上次检查时间」并触发一次网络查询。
    const MUTATING = { getBalanceSnapshot: true, setInfoDensity: true, getSubscriptionSnapshot: true, getBillingStatus: true, setFieldConfig: true, resetFieldConfig: true, resetFieldColors: true, clearUsageRecords: true, checkUpdate: true, enterUpdatePage: true, installUpdate: true, runUpdateCheck: true, setUpdateAuto: true, setUpdateSource: true, rollbackUpdate: true, setCredential: true, clearCredential: true };
    function invalidArgument(message) {
      const err = new Error(message);
      err.status = 400;
      return err;
    }

    function readBody(req, maxBytes) {
      return new Promise(function (resolve, reject) {
        const chunks = [];
        let size = 0;
        req.on('data', function (chunk) {
          size += chunk.length;
          if (size > maxBytes) {
            const err = new Error('body too large');
            err.status = 413;
            reject(err);
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        req.on('end', function () { resolve(Buffer.concat(chunks).toString('utf8')); });
        req.on('error', reject);
      });
    }

    function respond(res, status, payload) {
      const body = JSON.stringify(payload, t.json);
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store',
      });
      res.end(body);
    }

    // Desktop validates dsh-app://app before forwarding, then deliberately removes renderer
    // Origin/Host headers and adds its private Host cookie. requestRejection() is the shared
    // boundary for both Web and Desktop; reproducing the browser-header check here rejects
    // legitimate desktop requests.
    // DSH 0.2.3 起 Connection 重构移除了 requestRejection：路由改由注册时的 auth 声明
    // 负责准入（默认 required，未认证请求在框架层被拦），插件这段手工检查在新宿主上
    // 已冗余。无守卫直调不存在的方法会抛 TypeError、被下方 catch 统一转成 500，
    // 全部 RPC（含设置页 getFieldConfig）随之失效（Issue #313）。因此：宿主仍提供
    // requestRejection 时照旧调用；不存在时跳过手工检查，准入交给框架默认策略。
    ctx.inject(['connection', 'webServer'], function (webCtx) {
      webCtx.effect(function () {
        const dispose = webCtx.webServer.register({
          kind: 'prefix',
          path: ROUTE_PREFIX,
          handler: async function (req, res) {
            let method = '';
            try {
              const rejection = typeof webCtx.connection.requestRejection === 'function'
                ? webCtx.connection.requestRejection(req)
                : undefined;
              if (rejection !== undefined) {
                respond(res, rejection, { error: rejection === 401 ? 'authentication required' : 'request rejected' });
                return;
              }
              const url = new URL(req.url || '/', 'http://localhost');
              const path = url.pathname;
              if (!path.startsWith(ROUTE_PREFIX + '/')) {
                respond(res, 404, { error: 'not found' });
                return;
              }
              method = decodeURIComponent(path.slice(ROUTE_PREFIX.length + 1));
              if (method === 'downloadUsageRecords') {
                if (req.method !== 'GET') { respond(res, 405, { error: 'downloads require GET' }); return; }
                await streamUsageExport(req, res, url.searchParams.get('format'));
                return;
              }
              const fn = Object.hasOwn(ROUTES, method) ? ROUTES[method] : null;
              if (typeof fn !== 'function') {
                respond(res, 404, { error: 'unknown method: ' + method });
                return;
              }
              if (Object.hasOwn(MUTATING, method) && req.method !== 'POST') {
                respond(res, 405, { error: 'mutating methods require POST' });
                return;
              }
              let args = {};
              if (req.method === 'POST' || req.method === 'PUT') {
                const raw = await readBody(req, 64 * 1024);
                if (raw.length > 0) {
                  try { args = JSON.parse(raw); } catch (e) { respond(res, 400, { error: 'invalid JSON body' }); return; }
                }
              }
              const result = await fn(args);
              respond(res, 200, result);
            } catch (err) {
              const status = (err && err.status) || 500;
              // 500 属未预期错误，必须留痕：否则线上只剩 "internal error"，无从排查
              // （Issue #67 正是因此难以定位）。只记录方法名、错误信息与堆栈——本接口会接触
              // 凭据，严禁把请求体或凭据内容写进日志。
              if (status === 500) {
                console.warn('[dsh-bottom-info-bar] RPC ' + (method || 'unknown') + ' failed: ' + String((err && err.stack) || err));
              }
              if (res.headersSent) { res.destroy(err); return; }
              respond(res, status, { error: status === 500 ? 'internal error' : String((err && err.message) || err) });
            }
          },
        });
        return function () { dispose(); };
      }, 'dsh-bottom-info-bar: Web routes');
    });

    // ---------- 启动即刷 + 定时刷新 ----------
    // 价目目录：① 离线兜底（磁盘缓存先同步合并）→ ② 回填 → ③ 异步拉远程增量（成功后再回填一次）
    const cachedPricing = loadPricingCacheFromDisk();
    if (cachedPricing) applyRemotePricingEntries(cachedPricing);
    backfillUnpricedRecords(); // 内置表已覆盖的部分先补算
    refreshRemotePricing('启动'); // 网络刷新异步进行；成功后内部会再次触发回填

    // ---------- DSH Go 原生：插件二级页里的信息栏卡片 ----------
    // App 原生对话没有输入框下方的内联位；卡片挂在插件自己的二级页里（Plugins 按钮）。
    // App 只给 sessionId；host 从会话记录解析该对话真实的 provider/model，再复用下面的
    // 余额/订阅/账单/账本内部函数，不复制一套计算。
    async function refreshBalanceForNative(selection) {
      const sel = selection || modelSelection();
      if (selectionIsResolved(sel)) {
        const key = balanceProviderKey(sel.provider);
        if (key) {
          try { await refreshProviderBalance(key, true); } catch (err) { /* 仍返回缓存快照 */ }
        }
      }
      return activeBalanceSummary(Date.now(), sel);
    }
    registerNative(ctx, {
      getUsageSummary,
      currentSessionSummary,
      activeBalanceSummary,
      refreshBalanceForNative,
      getSubscriptionSnapshotRpc,
      getBillingSnapshotRpc,
      detectBillingMode,
      modelSelection,
      selectionIsResolved,
      fieldSettings,
    });

    refreshAllBalances();
    refreshActiveSubscriptions(); // 惰性：无客户端请求过订阅源则不发起网络请求
    refreshActiveBilling(); // v1.7：账单型同样惰性
    refreshActiveModelCatalog(); // M5：启动即拉一次 DSH 目录名（llm 缺失时静默回退，绝不崩溃）

    // ---------- 定时刷新（timer 服务双名兼容，Issue #427）----------
    // DSH 0.4.0-alpha.2 起 timer 服务改名为 'std:timer'，旧宿主只有 'timer'。
    // 顶层 inject 写死任一名字，另一代宿主就永远等不到服务、插件不激活。
    // 这里用可选注入同时等两个名字：谁先就绪谁排程，periodicScheduled 保证
    // 两代服务同时存在时也只排一份；都不存在时插件照常激活，只是没有定时刷新
    // （启动即刷与按需刷新不受影响），不再整插件装不上。
    let periodicScheduled = false;
    const periodicDisposers = [];
    function schedulePeriodic(intervalFn) {
      if (periodicScheduled || typeof intervalFn !== 'function') return false;
      periodicScheduled = true;
      const jobs = [
        [function () { refreshRemotePricing('定时'); }, REMOTE_PRICING_REFRESH_MS],
        [refreshAllBalances, 60000],
        [refreshActiveSubscriptions, 60000],
        [refreshActiveBilling, 60000],
      ];
      for (const [fn, ms] of jobs) {
        try {
          const dispose = intervalFn(fn, ms);
          if (typeof dispose === 'function') periodicDisposers.push(dispose);
        } catch (err) { /* 单个定时器排不上不影响其余刷新与插件激活 */ }
      }
      return true;
    }
    let timerCallbackSeen = false;
    function onTimerReady(timerCtx) {
      timerCallbackSeen = true;
      try { schedulePeriodic(timerCtx && timerCtx.interval); } catch (err) { /* 同上 */ }
    }
    if (ctx && typeof ctx.inject === 'function') {
      for (const serviceName of ['std:timer', 'timer']) {
        try { ctx.inject([serviceName], onTimerReady); } catch (err) { /* 该名字在此宿主不可注入时等另一个 */ }
      }
      // 回调已触发但没带 interval 的宿主/测试替身：退回主 ctx 的 interval。
      // 回调还没触发时不碰 ctx.interval——未声明注入时读它可能抛 without inject。
      if (!periodicScheduled && timerCallbackSeen) {
        try { schedulePeriodic(ctx.interval); } catch (err) { /* 无定时刷新，插件照常运行 */ }
      }
    } else {
      try { schedulePeriodic(ctx && ctx.interval); } catch (err) { /* 同上 */ }
    }

    // Every bill is already durable. Disposal closes storage; only an explicit settings action clears data.
    // 清理函数是异步的：账本在 worker 线程里，先冲刷并关闭 worker 再放行宿主卸载/退出。
    return async function () {
      if (disposed) return;
      disposed = true;
      try { startupTrace.dispose() } catch (err) { /* 诊断定时器清理失败不影响卸载 */ }
      for (const dispose of periodicDisposers.splice(0)) {
        try { dispose(); } catch (err) { /* 定时器已随宿主回收时重复清理无害 */ }
      }
      if (ledgerClient) { try { await ledgerClient.close() } catch (err) { /* 关闭失败不影响卸载 */ } }
      ledger = null;
    };
  },
};
