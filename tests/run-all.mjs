// Bottom Info Bar — 全量测试入口
// 用法：node tests/run-all.mjs（或仓库根 npm test）
// 覆盖：
//  - 静态 host 冒烟测试（webServer 路由 / RPC 分发 / 记账 / 同源防护）：tests/smoke-static-host.mjs
//  - 业务逻辑回归（峰谷边界 / 显示名识别 / 密度审计 / 花费聚合），指向正式源码：
//    src/host.js + src/client-bundle.js
// 注意：先执行 build（smoke 测试 import 的是 lib/ 产物，必须先重建避免测到陈旧代码）
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const HOST = join(root, 'src', 'host.js')

// 0) 重建 lib/（smoke 依赖构建产物；lib/ 已入库，CI 另有一致性检查）
const build = spawnSync(process.execPath, ['scripts/build.mjs'], { cwd: root, encoding: 'utf8' })
if (build.status !== 0) {
  console.error('build 失败：' + (build.stderr || build.stdout))
  process.exit(1)
}
console.log('build OK → lib/')

const cases = [
  ['test-derived-provider-identity（model-sync 派生分组身份继承）', ['tests/test-derived-provider-identity.mjs'], join(root), process.execPath],
  ['test-npm-verification（offline registry readback and failure reporting）', ['tests/test-npm-verification.mjs'], root, process.execPath],
  ['test-multilingual', ['tests/test-multilingual.mjs'], root, process.execPath],
  ['test-language-runtime', ['tests/test-language-runtime.mjs'], root, process.execPath],
  ['test-release-version（package/manifest/changelog 一致性）', ['tests/test-release-version.mjs'], join(root), process.execPath],
  ['test-release-chain（发布链条契约：标签格式/路径/闸门/钉子必须两边一致）', ['tests/test-release-chain.mjs'], join(root), process.execPath],
  ['test-source-guards（源码守卫：裸服务访问 / 记忆文件唯一性 / 发布元数据不可手工改）', ['tests/test-source-guards.mjs'], join(root), process.execPath],
  ['test-startup-policy（issue #260：启动不预热 / 自更新延后 / 诊断采样器契约）', ['tests/test-startup-policy.mjs'], join(root), process.execPath],
  ['smoke-static-host', ['tests/smoke-static-host.mjs'], join(root), process.execPath],
  ['test-alpha4-client-contract（alpha.4 client manifest/slots/React）', ['tests/test-alpha4-client-contract.mjs'], join(root), process.execPath],
  ['test-static-client（src/client-bundle.js）', ['tests/test-static-client.cjs'], join(root), process.execPath],
  ['test-client-fault-tolerance（client-bundle.js 失败处理原子性）', ['tests/test-client-fault-tolerance.cjs'], join(root), process.execPath],
  ['test-realtime-session-model（会话级实时模型同步）', ['tests/test-realtime-session-model.js'], join(root), process.execPath],
  ['test-display-name（host.js）', ['tests/test-display-name.cjs'], join(root), process.execPath],
  ['test-density-toggle（host.js + client-bundle.js）', ['tests/test-density-toggle.cjs'], join(root), process.execPath],
  ['test-display-model（渲染级：模式只决定原生行，字段显隐只由字段开关决定）', ['tests/test-display-model.cjs'], join(root), process.execPath],
  ['test-info-bar-rhythm（两行节奏：确定高度收合 / 无 fr 轨道 / 无行间空隙）', ['tests/test-info-bar-rhythm.cjs'], join(root), process.execPath],
  ['test-mobile-adaptation（手机宽度折行 / 触控目标 / 触屏点按明细 / 桌面零变化）', ['tests/test-mobile-adaptation.cjs'], join(root), process.execPath],
  ['test-go-a11y-responsive（DSH Go 分段 radiogroup 键盘 / goNarrow 响应式 / forced-colors / 命中区 / 显示货币兜底样式）', ['tests/test-go-a11y-responsive.cjs'], join(root), process.execPath],
  ['test-native-integration（DSH Go 原生：插件二级页卡片 / 真实数据 / 本对话）', ['tests/test-native-integration.cjs'], join(root), process.execPath],
  ['test-spend-accounting（host.js）', ['tests/test-spend-accounting.cjs'], join(root), process.execPath],
  ['test-weekend-pricing（host.js 周末峰谷规则）', ['tests/test-weekend-pricing.mjs'], join(root), process.execPath],
  ['test-dual-mode（host.js 双模式逻辑 + client 订阅渲染）', ['tests/test-dual-mode.cjs'], join(root), process.execPath],
  ['test-dsh-opencode-go（Issue #371 dsh-opencode-go 订阅识别 + opencodeGoUsage 优先）', ['tests/test-dsh-opencode-go.mjs'], join(root), process.execPath],
  ['test-zai-quota（Issue #85 智谱 CREDIT_LIMIT 积分制 + 窗口时长闸门/百分比推算/降级）', ['tests/test-zai-quota.cjs'], join(root), process.execPath],
  ['test-codex-appauth（Issue #274 DSH Go appAuth 通道：窗口映射/未登录引导/桌面回归/异常降级）', ['tests/test-codex-appauth.mjs'], join(root), process.execPath],
  ['test-codex-wham（Codex 后端 /wham/usage 窗口映射与接入）', ['tests/test-codex-wham.mjs'], join(root), process.execPath],
  ['test-commandcode-quota（Issue #99 Command Code credits/窗口/未知套餐降级）', ['tests/test-commandcode-quota.cjs'], join(root), process.execPath],
  ['test-minimax-token-plan（MiniMax Token Plan 多桶最紧聚合 + Subscription Key 错误码降级）', ['tests/test-minimax-token-plan.cjs'], join(root), process.execPath],
  ['test-alibaba-token-plan（阿里 Token Plan：ACS3 签名向量/多层信封解析/CLI 令牌回退/错误分类）', ['tests/test-alibaba-token-plan.cjs'], join(root), process.execPath],
  ['test-kimi-coding-plan（Kimi For Coding：窗口解析/双站回退/多种凭据形态/失败降级）', ['tests/test-kimi-coding-plan.cjs'], join(root), process.execPath],
  ['test-openkodo-quota（OpenKodo：官方用量接口三窗口/百分比优先/无套餐降级/属性检查）', ['tests/test-openkodo-quota.cjs'], join(root), process.execPath],
  ['test-volcengine-clinepass-quota（火山方舟双套餐 AK/SK 签名向量/AFP·QuotaUsage 解析 + ClinePass 三窗口）', ['tests/test-volcengine-clinepass-quota.cjs'], join(root), process.execPath],
  ['test-volcengine-plugin-provider（官方 dsh-volcengine-plugin 的 provider=volcengine 订阅识别与 auto 额度源）', ['tests/test-volcengine-plugin-provider.mjs'], join(root), process.execPath],
  ['test-arkcli-provider（ArkCLI 的 arkcli-agent-plan / coding-plan provider 识别与额度源）', ['tests/test-arkcli-provider.mjs'], join(root), process.execPath],
  ['test-tencent-token-plan（腾讯云 Token Plan 个人版 TC3 签名向量/双池加权合并/PackageStatus 降级）', ['tests/test-tencent-token-plan.cjs'], join(root), process.execPath],
  ['test-stepfun-step-plan（阶跃 Step Plan 官方用量接口 Credit 桶加权合并/旧窗口/无套餐降级/属性检查）', ['tests/test-stepfun-step-plan.cjs'], join(root), process.execPath],
  ['test-provider-full-sweep（2026-12-19 全量清仓 ZenMux/NanoGPT/Synthetic/Ollama Cloud/通用网关/MiniMax 新形态/Kimi 月窗/B 档登记）', ['tests/test-provider-full-sweep.cjs'], join(root), process.execPath],
  ['test-vercel-token-pass（Vercel Token Pass 官方 credits 接口 5h/月窗口/Plus 剩余金额/无套餐预付余额/属性检查）', ['tests/test-vercel-token-pass.cjs'], join(root), process.execPath],
  ['test-quota-display-mode（订阅窗口百分比方向：默认 remaining / 切换 used / 落盘与回滚）', ['tests/test-quota-display-mode.cjs'], join(root), process.execPath],
  ['test-display-currency（Issue #317 显示货币：auto + 7 币种换算 / 设置落盘 / 13 语文案 / 构建注入）', ['tests/test-display-currency.cjs'], join(root), process.execPath],
  ['test-minimax-e2e（独立装置：真实 apply + 桩 ctx + 拦截 fetch 的双站点路由/错误码/快照降级）', ['tests/test-minimax-e2e.mjs'], join(root), process.execPath],
  ['test-openai-costs（OpenAI 本月花费：官方 Costs API + Admin Key / 续翻 / 错误矩阵 / 不再估算余额）', ['tests/test-openai-costs.mjs'], join(root), process.execPath],
  ['test-provider-account-data（新接余额/账单/Copilot 窗口：请求形态、单位、无 Key、失败不编数）', ['tests/test-provider-account-data.mjs'], join(root), process.execPath],
  ['test-credential-config（设置页额度凭据目录：目录契约/值校验/ROUTES 读写/Kimi OAuth 复用/客户端渲染）', ['tests/test-credential-config.cjs'], join(root), process.execPath],
  ['test-credential-card-render（凭据折叠卡真实 React 渲染：#310 场景四轮渲染/bound 排前/ErrorBoundary 收敛/老宿主 fallback）', ['tests/test-credential-card-render.mjs'], join(root), process.execPath],
  ['test-usage-sanitize（host.js 记账数值清洗）', ['tests/test-usage-sanitize.cjs'], join(root), process.execPath],
  ['test-usage-ledger（耐久账本与历史价格）', ['tests/test-usage-ledger.mjs'], join(root), process.execPath],
  ['test-session-lineage（Issue #44 父子会话精确归属）', ['tests/test-session-lineage.mjs'], join(root), process.execPath],
  ['test-optional-service-safety（Issue #67 缺少可选服务时不得 500）', ['tests/test-optional-service-safety.mjs'], join(root), process.execPath],
  ['test-usage-compaction（v1.9 压缩等价/会话锁/回填/扫描量/崩溃安全）', ['tests/test-usage-compaction.mjs'], join(root), process.execPath],
  ['test-ledger-memory（30 万条未计价/独立会话 + 受限内存启动/并发/重启）', ['tests/test-ledger-memory.mjs'], join(root), process.execPath],
  ['test-ledger-store（迁移/冻结日/并发回填/复杂度/新版兼容/导出背压）', ['tests/test-ledger-store.mjs'], join(root), process.execPath],
  ['test-ledger-wide-record（大记录回填/旧导出有界拒绝）', ['tests/test-ledger-wide-record.mjs'], join(root), process.execPath],
  ['test-ledger-client（issue #260：账本 worker 客户端/分页/降级/懒启动）', ['tests/test-ledger-client.mjs'], join(root), process.execPath],
  ['test-ledger-download（真实HTTP认证/完整下载/大账兼容拒绝）', ['tests/test-ledger-download.mjs'], join(root), process.execPath],
  ['test-field-settings（v1.9 PR2 设置落盘/白名单/密度持久/双重置/configVersion）', ['tests/test-field-settings.mjs'], join(root), process.execPath],
  ['test-connection-compat（Issue #313 DSH 0.2.3 移除 requestRejection 后 RPC 不得 500）', ['tests/test-connection-compat.mjs'], join(root), process.execPath],
  ['test-timer-service-compat（Issue #427 timer/std:timer 双名兼容，定时刷新只排一份）', ['tests/test-timer-service-compat.mjs'], join(root), process.execPath],
  ['test-field-config-client（v1.9 PR2 客户端过滤/零回归着色/注册表一致性）', ['tests/test-field-config-client.cjs'], join(root), process.execPath],
  ['test-field-sections（设置页小节：完整划分 / 文案成对 / 与 group 及显隐零耦合）', ['tests/test-field-sections.cjs'], join(root), process.execPath],
  ['test-desktop-today-spend（issue #341：桌面主行今天花费 / 开关 / 两密度 / 设置页）', ['tests/test-desktop-today-spend.cjs'], join(root), process.execPath],
  ['test-usage-stream-ledger（每次回答只记一笔）', ['tests/test-usage-stream-ledger.mjs'], join(root), process.execPath],
  ['test-host-regressions（host.js 审计必修项回归）', ['tests/test-host-regressions.mjs'], join(root), process.execPath],
  ['test-subscription-providers-consistency（共享常量单一生源一致性）', ['tests/test-subscription-providers-consistency.cjs'], join(root), process.execPath],
  ['test-v17-adapters（v1.7 解析器：JWT/小米/Together/Fireworks/SigV4/Cloudflare/normalize）', ['tests/test-v17-adapters.cjs'], join(root), process.execPath],
  ['test-deepseek-account（issue #173：内置账号余额 / 两条轴分离 / 四种降级 / 金额字符串形态）', ['tests/test-deepseek-account.mjs'], join(root), process.execPath],
  ['test-balance-breakdown（余额悬停明细：充值/赠金拆分、赠金为 0 零回归、DSH 文案对齐）', ['tests/test-balance-breakdown.mjs'], join(root), process.execPath],
  ['test-update-check（启动版本检查与红色提醒）', ['tests/test-update-check.cjs'], join(root), process.execPath],
  ['test-whats-new（更新亮点一句话：全新安装不弹/升级弹一次/关闭不重弹/7天收起/优先级互斥/属性检查）', ['tests/test-whats-new.cjs'], join(root), process.execPath],
  ['test-update-command（点击更新标签复制命令 + 命令随安装形态区分）', ['tests/test-update-command.mjs'], join(root), process.execPath],
  ['test-self-update（自更新引擎：版本比较/完整性校验/原子替换/回滚/开关/审计日志 + host/client 接线）', ['tests/test-self-update.mjs'], join(root), process.execPath],
  ['test-pricing-catalog（远程价目目录体系 + 官方价目校验）', ['tests/test-pricing-catalog.mjs'], join(root), process.execPath],
  ['test-deepseek-usd-pricing（Issue #317 第二阶段：DeepSeek 美元价目 / 账户币种定价 / 2027 假期日历）', ['tests/test-deepseek-usd-pricing.mjs'], join(root), process.execPath],
  ['test-pricing-watch（pricing-watch 抓取器：离线解析 + 10 条校验契约 + 目录生成）', ['tests/test-pricing-watch.mjs'], join(root), process.execPath],
  ['check-host（host.js）', ['tests/check-host.cjs', HOST], join(root), process.execPath],
  ['test-localization（zh/en rendering and host checker regressions）', ['tests/test-localization.mjs'], join(root), process.execPath],
  ['test-locale-copy（locale meta.title / 字典对称 / 错误码文案 / cordis ctx / patch 行 id）', ['tests/test-locale-copy.mjs'], join(root), process.execPath],
  ['test-runtime-uninstall（插件管理页运行时装卸：卸载清空 / 停用重启不动 / 不留残留）', ['tests/test-runtime-uninstall.mjs'], join(root), process.execPath],
  ['test-billing-audit（计费审计：官方价目/峰谷/缓存口径/去重/未计价/多 Agent）', ['tests/test-billing-audit.mjs'], join(root), process.execPath],
  ['test-workbuddy-pricing（WorkBuddy 积分制服务商不得套用 DeepSeek 裸模型官方价）', ['tests/test-workbuddy-pricing.mjs'], join(root), process.execPath],
]

let failed = 0
// 自更新在整个测试套件里一律关闭：它会真的下载 tarball 并替换包内文件，绝不能让测试触发。
// （自更新引擎本身由 tests/test-self-update.mjs 用桩依赖直接单测，不经 host。）
const testEnv = Object.assign({}, process.env, { DSH_BOTTOM_INFO_BAR_SELF_UPDATE: 'off' })
for (const [name, args, cwd, cmd = process.execPath] of cases) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: testEnv })
  const ok = r.status === 0
  // 失败时 stdout 与 stderr 都要展示：子进程可能所有 check 都 PASS 但进程级崩溃
  // （未捕获异常/worker 崩溃只写 stderr）——过去 stdout 非空会把 stderr 吞掉，CI 上只剩盲区。
  const output = ok
    ? (r.stdout || r.stderr || '').split('\n').filter(Boolean)
    : ((r.stdout || '') + '\n' + (r.stderr || '')).split('\n').filter(Boolean)
  const summary = ok ? output.slice(-3).join(' | ') : output.slice(-60).join(' | ')
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  →  ${summary || r.stderr}`)
  if (!ok) failed += 1
}
console.log(failed === 0 ? '\n全量测试全部通过' : `\n${failed} 项测试失败`)
process.exit(failed === 0 ? 0 : 1)
