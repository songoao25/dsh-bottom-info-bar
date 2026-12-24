window.__ModuleLoader__.load({ id: "dsh-bottom-info-bar", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
// Bottom Info Bar（底部信息栏插件）— client half（静态 bundle 形态）
// - host.call(method, args) → fetch POST /_dsh/dsh-bottom-info-bar/<method>（JSON）
// - ctx.interval / ctx.timeout → window.setInterval / window.setTimeout
// - styles.insert(css) → document 注入 <style>（installStyles）
// - React 由 bundle 的 require('react') 提供（seed 模块）
// 样式策略：① 整个数据令牌加粗（.bi-num 700）② 服务商名加粗 ③ 高峰价与低余额用警示红、空闲价用绿色
// 显示行为：① 本会话花费始终显示——新会话/对话刚开始（尚无记账）时显示"本会话 ¥0.000"，
//   hover 仍可查看持久化的 今天/近一月/全部；
//   ② 完整模式下原生统计行无 steps 门槛，对话刚开始即显示"0 轮 · 0 步"。
// 失败策略（AUDIT-CODE-REVIEW 缺陷 #1）：逐接口容错——
//   ① rpc 带 20s 超时且可被外部 AbortSignal 中止（组件卸载即取消），杜绝永久"加载中…"；
//   ② load 用 Promise.allSettled 逐端点处理：成功端点写新值，失败端点保留旧值并记入 errors 表；
//   ③ 渲染永不整栏降级：旧数据照常显示，仅失败项打降级标记（分块/全局提示）。
'use strict';

const React = require('react');
// 宿主 seed 模块缺席时整包不得在加载期抛错：灰度桌面端可能不提供该模块，
// 缺了它设置页退回自绘控件、信息栏不受影响（见 bibSetNative 的存在性判定）。
// 取不到时给空对象（而非 null），下面的成员读取与 bibSetNative 无需再加空守卫。
let BIB_SET_PRIMITIVES = null;
try {
  const candidate = require('@deepseek-ai/dsh-client-ui-primitives');
  if (candidate && (typeof candidate === 'object' || typeof candidate === 'function')) BIB_SET_PRIMITIVES = candidate;
} catch (err) { BIB_SET_PRIMITIVES = null; }
if (BIB_SET_PRIMITIVES === null) BIB_SET_PRIMITIVES = {};
// 上下文明细面板要挂到 body（底栏处在多层 flex/滚动容器里，就地渲染会被裁切；原生 ContextMeter 同样用 portal）。
// react-dom 是 web 客户端公开的 seed 模块；缺失/形态不符时降级为就地渲染，不影响信息栏本身。
let ReactDOM = null;
try {
  const candidate = require('react-dom');
  if (candidate && typeof candidate.createPortal === 'function') ReactDOM = candidate;
} catch (err) { ReactDOM = null; }
// 定时器统一入口（两端适配，2026-09-26 审计）：浏览器 / Electron 渲染进程 / Node 都有全局
// setTimeout；只在三者全缺的极简宿主里退化为「不定超时」（rpc 按无超时继续、轮询按不轮询继续），
// 绝不在业务路径上裸读 window 定时器。调用方一律走这两个函数，不再各自写 typeof window
// 判定（守卫写在调用点就等于没写，见 host 侧 timeoutSignal 的同型教训）。
function scheduleTimeout(fn, ms) {
  try {
    if (typeof setTimeout === 'function') return setTimeout(fn, ms);
  } catch (err) { /* 全局定时器不可用时继续试 window */ }
  if (typeof window !== 'undefined' && window && typeof window.setTimeout === 'function') {
    try { return window.setTimeout(fn, ms); } catch (err) { return null; }
  }
  return null;
}
function cancelTimeout(id) {
  if (id === null || id === undefined) return;
  try {
    if (typeof clearTimeout === 'function') { clearTimeout(id); return; }
  } catch (err) { /* 继续试 window */ }
  if (typeof window !== 'undefined' && window && typeof window.clearTimeout === 'function') {
    try { window.clearTimeout(id); } catch (err) { /* 定时器都清不掉就放弃，超时回调自生自灭 */ }
  }
}
function scheduleInterval(fn, ms) {
  try {
    if (typeof setInterval === 'function') return setInterval(fn, ms);
  } catch (err) { /* 全局定时器不可用时继续试 window */ }
  if (typeof window !== 'undefined' && window && typeof window.setInterval === 'function') {
    try { return window.setInterval(fn, ms); } catch (err) { return null; }
  }
  return null;
}
function cancelInterval(id) {
  if (id === null || id === undefined) return;
  try {
    if (typeof clearInterval === 'function') { clearInterval(id); return; }
  } catch (err) { /* 继续试 window */ }
  if (typeof window !== 'undefined' && window && typeof window.clearInterval === 'function') {
    try { window.clearInterval(id); } catch (err) { /* 定时器都清不掉就放弃 */ }
  }
}
// 原生上下文圆环的悬浮说明用 primitives 的 Tooltip（组件，非浏览器原生 title）；能用就复用，外观与原生一致，
// 该成员缺失时退回 title——两者不同时使用，避免叠出两个提示框。
// 必须定义在这里（FIELD_REGISTRY 锚点之前）：D1 结构测试会切片求值锚点之后到 module.exports 之间的源码，
// 那段切片里引用不到 BIB_SET_PRIMITIVES，多一条依赖就会让求值抛错。
const CONTEXT_TOOLTIP = typeof BIB_SET_PRIMITIVES.Tooltip === 'function' ? BIB_SET_PRIMITIVES.Tooltip : null;
// 设置页卡片头部的折叠箭头同样取自 primitives，但它的导出名跟着宿主版本变过：
//   DSH ≤0.1.6：IconChevronDownOutline14（尺寸写进名字）
//   DSH ≥0.1.7：IconChevronDownOutlineRegular / IconChevronDownOutlineMedium（改成描边档位）
// 两边各只有自己那一套名字，所以运行时择优；都取不到时退回 CSS 画的箭头。
// 绝不能把 undefined 直接交给 React.createElement：那会让整个插件页配置区块抛
// React #130 而整块白屏——2026-09-22 升级到 0.1.7-alpha.1 后正是这么踩的（信息栏
// 本体照常显示，只有插件页的「信息栏设置」整块空白且控制台报 slot entry crashed）。
// 同样必须定义在 FIELD_REGISTRY 锚点之前：锚点之后的切片求值看不到 BIB_SET_PRIMITIVES。
const BIB_SET_CHEVRON_ICON = BIB_SET_PRIMITIVES.IconChevronDownOutlineRegular
  || BIB_SET_PRIMITIVES.IconChevronDownOutlineMedium
  || BIB_SET_PRIMITIVES.IconChevronDownOutline14
  || null;
// 设置面板一律优先渲染宿主原生组件（primitives），而不是自己画一套长得像的：
// 按钮/开关/标签/状态点/输入框/下拉菜单的形状、配色、动效都由宿主维护，宿主换皮时插件自动跟随。
// 每个成员都做存在性判断，取不到时退回插件内的等价实现——绝不能把 undefined 交给
// React.createElement（会产生 React #130 并让整个配置区块白屏，见上面折叠箭头的教训）。
function bibSetNative(name) {
  const member = BIB_SET_PRIMITIVES[name];
  return typeof member === 'function' || (member && typeof member === 'object') ? member : null;
}
const BIB_SET_NATIVE_BUTTON = bibSetNative('Button');
const BIB_SET_NATIVE_SWITCH = bibSetNative('Switch');
const BIB_SET_NATIVE_MENU = bibSetNative('Menu');
// 决策 2/4：分组折叠用原生 DisclosureRow，重置二次确认用原生 RiskConfirmation。
// 与上面同一条铁律：取不到时退回插件内等价实现，绝不把 undefined 交给 React.createElement。
const BIB_SET_NATIVE_RISK_CONFIRM = bibSetNative('RiskConfirmation');
// 2026-10-13：文本输入与「几个互斥模式选一个」的分段控件同样优先用宿主原生组件。
// 仍然是同一个铁律：逐成员做存在性判断，取不到时退回插件内等价实现（老宿主行为不变）。
const BIB_SET_NATIVE_INPUT = bibSetNative('Input');
const BIB_SET_NATIVE_SEGMENTED = bibSetNative('SegmentedControl');
const LOCALE_NAMESPACE = 'dsh-bottom-info-bar';
const LOCALES = {"zh":{"meta.title":"底部信息栏","meta.description":"在输入框下方显示当前模型、余额和花费。","ui.requestTimedOut":"请求超时","ui.requestCanceled":"请求已取消","ui.couldNotParseResponse":"响应解析失败","ui.rpcFailed":"RPC 失败","ui.refreshFailed":"刷新失败","color.red":"红","color.green":"绿","color.blue":"蓝","color.purple":"紫","color.orange":"橙","color.neutral":"中性","ui.pleaseTryAgainLater":"请稍后再试","ui.restoreDefaultColor":"恢复默认颜色","ui.infoBarSettings":"信息栏","ui.settingsAreTemporarilyUnavailable":"暂时无法读取设置","ui.loadingInfoBarSettings":"正在加载设置…","ui.couldNotLoadInfoBar":"无法读取信息栏设置：","ui.changesAppliedButCouldNot":"已应用，但无法保存到本地：","ui.unknownReason":"未知原因","ui.couldNotSave":"{errorPrefix}保存失败：{value}","ui.color":"“{value}”颜色：","ui.hasAnInvalidColorEnter":"“{value}”的颜色格式不正确，请输入 #RRGGBB（例如 #0044CC）。","ui.defaultColorsRestored":"已恢复默认颜色","ui.defaultLabelsRestored":"已恢复默认显示设置","ui.couldNotReset":"重置失败：{value}","ui.show":"显示{label}","ui.clickToHide":"点击隐藏","ui.clickToShow":"点击显示","ui.presetColor":"{label}的预设颜色","ui.customColor":"{label}的自定义颜色","ui.customColorOpenColorPicker":"自定义颜色（打开系统取色器）","ui.customColorItem":"自定义…","ui.colorSwatchLabel":"{label}的颜色","ui.hexColor":"{label}的十六进制颜色","ui.expand":"展开","ui.collapse":"收起","ui.saving":"正在保存…","ui.processing":"正在处理…","ui.visibleFields":"要显示的信息","ui.visibleFieldsDesc":"信息栏里每一项内容的显示开关与配色都在这里，按组折叠管理。","ui.preview":"预览","ui.densityTitle":"显示密度","ui.densityDesc":"列数与面板信息量同步","ui.densityHint":"标准显示账户、本会话与上下文；极简只保留账户与上下文。","ui.appearance":"外观","ui.advancedDesc":"自定义文字、语言、时区与原生按钮","ui.infoDetails":"信息明细","ui.account":"账户","ui.refresh":"刷新","ui.advanced":"高级","ui.colors":"颜色","ui.presetMinimal":"极简","ui.presetStandard":"标准","ui.presetFull":"全量","ui.percent":"占比","number.compactK":"千","number.compactM":"百万","number.compactB":"十亿","number.compactWan":"万","number.compactYi":"亿","ui.timeDateTitle":"时间与日期","ui.timeDateDesc":"主时间和世界时间的时区。","ui.customTextSectionDesc":"在信息栏中显示一行自定义文字。","ui.resetConfirmTitle":"重置信息栏设置","ui.resetConfirmDescFields":"将所有显示项恢复为默认；自定义颜色不受影响，改动会直接生效。","ui.resetConfirmDescColors":"将清除全部自定义颜色并恢复默认配色，字段显示开关不受影响。该操作会直接应用到信息栏。","ui.resetConfirmAcknowledge":"我了解这次重置不可撤销","ui.resetConfirmCancel":"取消","ui.resetConfirmConfirm":"确认重置","ui.resetLabels":"恢复显示","ui.resetColors":"恢复颜色","ui.resetRowTitle":"恢复默认","ui.resetRowDesc":"将显示项或颜色恢复为默认。","ui.customTextCount":"已输入 {value}/64 个字符","ui.couldNotDisplayInfoBar":"无法显示信息栏设置：{value}","ui.dataAndBilling":"账单数据","ui.dataAndBillingDesc":"导出或清除本插件保存的用量与花费记录。","ui.exportBillingRecords":"导出账单","ui.exportBillingRecordsDesc":"将记录导出为 CSV 或 JSON 文件。","ui.exportBillingCsv":"导出 CSV","ui.exportBillingJson":"导出 JSON","ui.clearBillingRecords":"清除账单","ui.clearBillingRecordsDesc":"清除后无法恢复。","ui.clearBillingRecordsConfirm":"确定清除本插件保存的全部账单记录吗？建议先导出。清除后无法恢复，但不会影响设置或登录信息。","ui.exportedBillingRecords":"已导出 {count} 条账单记录（{format}）","ui.exportDownloadStarted":"正在下载 {count} 条账单记录（{format}）。","ui.noBillingRecordsToExport":"目前没有可导出的账单记录。","ui.exportFailed":"导出失败：{value}","ui.exportIncomplete":"历史账单读取不完整：{value}。本次未导出，请稍后再试。","ui.clearFailed":"清除失败：{value}","ui.clearFailedWithoutDetails":"账单记录未能全部清除","ui.clearedBillingRecords":"已清除 {count} 条账单记录","ui.clearCanceled":"已取消","ui.exportNotSupported":"当前环境不支持下载文件。","ui.weekly":"周","ui.monthly":"月","ui.window":"窗口","ui.quotaDisplayUsed":"已用","ui.quotaDisplayRemaining":"剩余","ui.quotaDisplayModeTitle":"订阅窗口百分比方向","ui.displayCurrencyTitle":"显示货币","ui.displayCurrencyDesc":"自动：按账单币种显示。选定一种货币后，按内置近似汇率换算显示（非实时汇率），换算过的金额前面带 ~。","ui.displayCurrencyAuto":"自动（按账单币种）","ui.pricingCatalogTitle":"价目表","ui.pricingCatalogVerified":"最后验证于 {time}","ui.pricingCatalogBuiltin":"内置价目核对于 {date}","ui.pricingCatalogStale":"价目表最后验证于 {time}，已超过 7 天未验证，仅供参考","ui.pricingCatalogHolidaysExpired":"节假日表只到 {year} 年，该年假期工作日可能按高峰价多算","ui.quotaDisplayModeDesc":"订阅额度窗口按「剩余」或「已用」显示；低额度告警始终按剩余不足 20% 判定。","ui.windowUsedRemaining":"{label}窗口：已用 {usedPercent}%（剩余 {value}%）","ui.windowUsedRemainingResets":"{label}窗口 已用 {usedPercent}%（剩余 {value}%） · 重置 {value4}","ui.minimax":"MiniMax","ui.supportsImageInput":"支持图像输入。","ui.vision":"视觉","ui.unknown":"未知","ui.unknownModel":"未知模型","ui.modelSelectionPending":"正在读取当前模型","ui.modelCapabilityPending":"正在确认是否支持图像输入","ui.pluginVersion":"\n插件版本：{current}","ui.provider":"服务商：{provLabel} {modelLabel}\n","ui.pricingPeakOffPeakBeijing":"定价：峰谷价（北京时间周一至周五高峰 9-12、14-18 点；周末及中国节假日全天空闲）","ui.pricingFixed":"定价：固定价","ui.pricingNotListedUsingDefaults":"定价：暂未收录，不计算花费","ui.zhipu":"智谱","ui.xiaomiMiMo":"小米 MiMo","ui.commandCode":"Command Code","ui.qwenTokenPlan":"Qwen Token Plan","ui.kimiCoding":"Kimi Coding","ui.subscription":"订阅","ui.noSubscriptionFound":"该账号没有可读取的 {serviceName} 订阅额度。请确认订阅已购买并生效。","ui.cloudBilling":"云账单","ui.plan":"\n套餐：{plan}","ui.expiresLocalTime":"\n到期：{value}（本地时区）","ui.subscriptionServiceModel":"订阅服务：{serviceName}\n模型：{rawModelLabel}{planLine}{expiryLine}{versionLine}","ui.balanceLookupIsNotYet":"暂时无法读取该服务商的余额。","ui.notSupported":"未适配","ui.accountDataUnavailable":"无公开账户数据","ui.accountDataUnavailableDetail":"该服务商已支持模型识别与本地用量记账，但没有可由插件安全读取的公开余额或配额接口。","ui.notConfigured":"未配置 ","ui.notConfiguredConfigureItIn":"未配置 {credName}。请在\"设置 → 模型\"中填写。","ui.notConfiguredSettingsModels":"未配置 {credName}。请在设置 → 模型中填写。","ui.accountSignedOut":"账号未登录","ui.accountSignedOutHow":"在 DSH 的「设置 → 账户」里登录 DeepSeek 账号，这里就会显示余额。","ui.balance":"余额：{symbol}{value}","ui.balanceDetailToppedUp":"充值余额：{symbol}{value}","ui.balanceDetailGranted":"赠金余额：{symbol}{value}","ui.balance.pushBalanceGroups":"余额","ui.low":"低","ui.balanceIsTemporarilyUnavailableShowing":"余额暂不可用；正在显示上次数据并自动重试。","ui.couldNotLoadBalanceCheck":"余额获取失败。请检查网络和 API Key。","ui.balanceUnavailable":"余额获取失败","ui.beijingTime":"北京时间 ","ui.peakPrice":"高峰价","ui.offPeakPrice":"空闲价","ui.input":"：输入 ¥","ui.mCachedInput":"/M · 缓存 ¥","ui.mOutput":"/M · 输出 ¥","ui.beijingTimeSwitchesTo":"北京时间 {atLabel} 切换为","ui.until":"距","ui.offPeak":"空闲","ui.peak":"高峰","ui.today":"今天 {symbol}{value}","ui.lastDays":"近 30 天 {symbol}{value}","ui.allTime":"全部 {symbol}{value}","ui.sessionIncludingSubagents":"本会话 {costTxt}（含子代理）{value}","ui.session":"本会话","ui.thisChat":"本对话","ui.sessionCostSince":"统计自 {time} 起；插件启用前的用量未计入。","ui.spendIsTemporarilyUnavailableChat":"花费暂不可用；不会影响对话。","ui.spendUnavailable":"花费获取失败","ui.noSignInCredentialsFound":"未找到 {serviceName} 登录凭证。请重新授权。","ui.credentialsHaveExpiredPleaseReauthorize":"{serviceName} 登录凭证已失效。请重新授权。","ui.deniedAccessReauthorizeOrTry":"{serviceName} 拒绝访问。请重新授权或稍后再试。","ui.rateLimitReachedPleaseTry":"{serviceName} 请求过于频繁。请稍后再试。","ui.timedOutCheckYourConnection":"{serviceName} 响应超时。请检查网络后再试。","ui.returnedAnUnrecognizedResponsePlease":"{serviceName} 返回的数据暂时无法识别。请稍后再试。","ui.isTemporarilyUnavailableCheckYour":"{serviceName} 暂不可用。请检查网络后再试。","ui.subscriptionExpiresLocalTime":"订阅到期：{value}（本地时区）","ui.expires":"到期","ui.subscriptionSource":"订阅源：{value}（","ui.prepaidBalance":"可用余额","ui.billingPrepaidBalance":"预付余额：{value}","ui.availableBalanceLabel":"可用余额","ui.remainingCredits":"剩余额度","ui.availableBalance":"可用余额：{balTxt}","ui.availableCredits":"剩余 credits：{value}","ui.tokenPassRemaining":"Token Pass 剩余：{value}","ui.subscriptionSource.titleLines":"订阅源：{value}","ui.windowRemainingUsed":"{label}窗口：剩余 {value}%（已用 {usedPercent}%）","ui.resetsResetsIn":" · 重置 {value} · 距重置 {value2}","ui.windowRemainingUsedResets":"{label}窗口 剩余 {value}%（已用 {usedPercent}%） · 重置 {value4}","ui.resetsIn":"距重置","ui.configureItInSettingsModels":"。请在\"设置 → 模型\"中填写。","ui.deniedAccessTheTokenMay":"{serviceName} 拒绝访问：Token 可能缺少账单读取权限。","ui.billingIsTemporarilyUnavailableCheck":"{serviceName} 账单暂不可用。请检查网络与权限后再试。","ui.billingSource":"账单源：{value}","ui.thisMonthSSpend":"本月花费：{symbol}{value}","ui.budgetUsed":"预算使用：{value}%","ui.dailyFreeQuotaRemaining":"每日免费额度剩余：{value}","ui.thisMonth":"本月","ui.thisMonthSUsage":"本月用量","ui.budget":"预算","ui.free":"免费","ui.resetsIn.pushBillingGroups":"{value} · 距重置 {value2}","ui.billingServiceModel":"账单服务：{serviceName}\n模型：{modelLabel}{versionLine}","ui.pricing":"定价","ui.spend":"花费","ui.mode":"模式","ui.subscriptionQuota":"订阅额度","ui.billing":"账单","ui.temporarilyUnavailableKeepingTheLast":"暂不可用；正在保留上次数据并自动重试。","ui.spendJournalSavedButThe":"账单流水已保存，但可直接查看的账单文件暂未更新：","ui.thisSpendRecordWasNot":"本次账单未保存，不会计入金额：","ui.ledgerUpdatePending":"账单待整理","ui.spendNotSaved":"账单未保存","ui.versionAndUpdateTitle":"版本与更新","ui.versionAndUpdateDesc":"更新只替换插件自己的程序文件，账单记录和设置不受影响。","ui.versionUnavailable":"当前运行的 DSH 还没载入这一版插件的更新功能，所以这里暂时只显示这一行。重启 DSH 后，下面就会出现当前版本、更新方式与「检查更新」。","ui.versionRunning":"运行中版本 {version}","ui.versionLatest":"最新版本 {version}","ui.versionLastCheck":"上次检查：{time}","ui.versionUnknown":"未知","ui.timeJustNow":"刚刚","ui.timeMinutesAgo":"{n} 分钟前","ui.timeHoursAgo":"{n} 小时前","ui.timeDaysAgo":"{n} 天前","ui.autoUpdateTitle":"更新方式","ui.updateModeAutoDesc":"启动 DSH 时自动检查并安装。使用中手动检查到新版后，确认才会更新。","ui.updateModeManualDesc":"启动时不自动安装。使用中手动检查到新版后，确认才会更新。","ui.updateModeAuto":"自动更新","ui.updateModeManual":"手动更新","ui.updateConfirm":"发现新版本 {version}。现在更新插件吗？更新后需重启 DSH 才会生效。","ui.updateConfirmTitle":"安装新版本？","ui.updateConfirmAcknowledge":"我已了解上面的说明","ui.updateConfirmCancel":"取消","ui.updateConfirmConfirm":"确定","ui.updateCheckNow":"检查更新","ui.updateChecking":"检查中…","ui.updateInstallNow":"更新到 {version}","ui.updateInstalling":"正在更新到 {version}…","ui.updateAvailableNow":"发现新版本 {version}，现在可以更新。","ui.updateRollbackFailed":"回滚没成功，本机没有可用的备份。你可以到插件页卸载后重装。","ui.updateHostOutdated":"这次动作没有执行：当前运行的 DSH 还带着旧版本的更新逻辑，重启 DSH 之后按钮就好用了。","ui.updateUpToDate":"已是最新版本。","ui.updateDisabled":"当前环境不支持自动更新","ui.updateDisabledWhy":"自动更新只在插件装进 DSH 插件目录后可用。这一份是从源码或链接装进来的，升级请用原来的命令。","ui.updatePendingRestart":"已更新到 {version}，重启 DSH 后生效。","ui.updateFailed":"上次更新没成功","ui.updateFallbackWhy":"万一新版有问题，可以退回上一版。","ui.updateHoldWhy":"这个版本被你暂缓过，不会自己装回来。","ui.updateErrorIncompleteDownload":"更新包没下完整（网络中途断了），这次已放弃，你现在用的版本没受影响。","ui.updateErrorIntegrityMismatch":"更新包没通过安全校验，这次已放弃，你现在用的版本没受影响。","ui.updateErrorDownloadFailed":"连不上更新服务器，稍后再试。","ui.updateErrorTooLarge":"更新包大得反常，出于安全已放弃。","ui.updateErrorPayloadMismatch":"更新包的内容和版本号对不上，已放弃。","ui.updateErrorPayloadUnsafe":"更新包里出现了不该有的文件路径，已放弃。","ui.updateErrorCheckFailed":"检查更新没成功，可能是网络问题。","ui.updateErrorUnknown":"更新没成功，详细原因记在更新日志里。","ui.updateRollback":"回滚到上一版","ui.updateRolledBack":"已回滚到上一版 {version}。","ui.updateDowngradePending":"磁盘上的版本 {version} 比正在运行的 {running} 旧，重启 DSH 后会回到 {version}。","ui.updateHeld":"新版 {version} 已被你暂缓，不会自动装回来。","ui.updateAllowHeld":"允许更新到 {version}","ui.updateRestartBadge":"重启生效","ui.updateFailedBadge":"更新失败","ui.whatsNewMany":"新增 {count} 项功能","ui.whatsNewDismiss":"关闭提醒","ui.whatsNewRecord":"更新记录","ui.whatsNewPending":"更新到 {version} 会新增","ui.whatsNewFullLog":"GitHub 完整日志","ui.credentialsTitle":"额度凭据","ui.credentialCardCrashed":"额度凭据区显示失败。其他设置不受影响；刷新页面或重启 DSH 后可恢复。","ui.credentialGuide":"只有查额度需要额外凭据的服务商才在这里；模型 Key 请在 DSH 设置 → 模型 绑定。","ui.credentialSummaryBound":"已绑定 {count} 个服务商（{names}）","ui.credentialSummaryNone":"未检测到已绑定的额度凭据","ui.credentialOthers":"其他服务商（{count}）","ui.credentialBoundGroup":"已绑定（{count}）","ui.credentialNoneBound":"没有检测到已绑定的服务商；展开「其他服务商」可以补填。","ui.quotaCredentialSetupTitle":"在插件设置 → 额度凭据 中填写 {serviceName} 的 {credential}，保存后额度会自动刷新","ui.quotaCredentialSetupText":"该服务商需要专属额度凭据：{credential}。打开插件设置 → 额度凭据，按提示填写后即可显示额度","ui.credentialsDesc":"需要单独只读凭据的服务商在这里填写；值存进 DSH 凭据（本机 .credentials.yaml，权限 0600），不写插件设置。","ui.credentialAlibabaIdLabel":"阿里云 AccessKey ID","ui.credentialAlibabaIdHint":"阿里云账号或 RAM 用户的 AccessKey ID，用来查询 Token Plan 额度。","ui.credentialAlibabaSecretLabel":"阿里云 AccessKey Secret","ui.credentialAlibabaHint":"RAM 用户需同时授予 AliyunTokenPlanReadOnlyAccess 与 AliyunBSSReadOnlyAccess，并在百炼控制台「账号管理」给该用户分配订阅套餐权限；个人版月度百分比还需 modelstudio:GenerateCLIAccessToken。推理套餐 Key（sk-sp-…）查不到额度。","ui.credentialKimiKeyLabel":"Kimi API Key","ui.credentialKimiHint":"KIMI_API_KEY，仅用于查询 Kimi For Coding 额度；Kimi 模型登录仍在 DSH 设置 → 模型。","ui.credentialKimiLoginReused":"已复用 DSH 登录态（无需填 Key）","ui.credentialGenericLabel":"{provider} · {ref}","ui.credentialGenericHint":"填这个服务商的 Key；不填时沿用 DSH 设置里的同名 Key。","ui.credentialConfigured":"已配置（{source}）","ui.credentialNotConfigured":"未配置","ui.credentialSourceFile":"本机凭据文件","ui.credentialSourceEnv":"环境变量","ui.credentialSourceOther":"其他来源","ui.credentialSourceProjectEnv":"项目 .env 文件","ui.credentialSourceUserEnv":"用户 .env 文件","ui.credentialPlaceholder":"粘贴后点保存","ui.credentialSave":"保存","ui.credentialClear":"清除","ui.credentialSaved":"已保存，信息栏会立刻刷新。","ui.credentialCleared":"已清除","ui.credentialInvalidValue":"格式不对：请不要包含空格或换行。","ui.credentialWriteFailed":"保存失败，请稍后重试。","ui.credentialWriteUnsupported":"当前宿主不支持在这里写入凭据，请改用环境变量配置。","ui.credentialStorageHint":"凭据只写入 DSH 凭据存储（本机 .credentials.yaml，权限 0600），不写插件配置文件，也不回显已保存的值。","ui.credentialFootnote":"余额与云账单类服务商的 Key 在 DSH 设置 → 模型 里配置，本插件直接复用；Codex 等读本机登录的服务商也不用在这里填。","ui.tools":"工具调用","ui.avgTTFT":"首 token 平均","ui.cacheHit":"缓存命中","ui.cacheHitScope":"按 token 计：命中 {hit} / 未命中 {miss}（{percent}% 命中）。\n口径：当前会话主 Agent 的模型调用，不含子代理。","ui.tokenScope":"输入 / 输出是本会话主 Agent 的模型调用累计，不含子代理；右侧『本会话』花费含子代理。","ui.spendPartlyUnpriced":"其中部分调用尚未收录价格（绝不套用其他模型价格估算），实际花费高于此处显示值。","ui.input.BottomInfoBar":"输入","ui.output":"输出","ui.savingView":"正在保存切换…","ui.clickToSwitchFullCompact":"单击切换 完整/简洁","ui.pressEnterOrSpaceFor":"按 Enter 或空格切换为简洁模式。","ui.pressEnterOrSpaceFor.BottomInfoBar":"按 Enter 或空格切换为完整模式。","host.hour":"5 小时","host.unknownProvider":"未知服务商","error.subscription.request-failed":"订阅额度请求未知异常","host.settingsFileCouldNotBe":"设置文件写入未完成","error.settings.save-failed":"settings.json 落盘失败：{value}","error.balance.credentials":"凭据读取失败","error.balance.not-configured":"未配置 {credential}","error.balance.account-signed-out":"内置账号未登录","error.balance.account-unavailable":"当前宿主没有内置账号服务","error.balance.account-request-failed":"内置账号余额获取失败","error.request.http":"请求失败（HTTP {status}）","error.request.parse":"响应格式异常","error.subscription.not-connected":"未找到 ChatGPT 订阅登录凭证（~/.codex/auth.json），请安装 dsh-chatgpt-sub 插件绑定","error.subscription.credentials-missing":"ChatGPT 订阅登录凭证缺少 id_token，请安装 dsh-chatgpt-sub 插件重新绑定","error.subscription.app-auth-denied":"ChatGPT 拒绝了额度查询授权，请到 DSH App 的账号页重新授权","error.subscription.app-auth-expired":"ChatGPT 授权已失效，请到 DSH App 的账号页重新授权","error.subscription.app-auth-network":"连不上 ChatGPT 额度服务，请检查网络后重试","error.subscription.app-auth-not-signed-in":"尚未在 DSH App 里授权 ChatGPT。请到 App 的账号页完成授权后刷新","error.subscription.app-auth-rate-limited":"ChatGPT 额度查询太频繁，请稍后再试","error.subscription.app-auth-unavailable":"ChatGPT 额度服务没有返回可用数据，请稍后再试","error.subscription.app-auth-unsupported":"当前 DSH 版本不支持查询 ChatGPT 额度，请更新 DSH App","error.subscription.opencode-not-configured":"未配置 OpenCode Go（OPENCODE_GO_API_KEY 或 opencode auth.json）","error.subscription.commandcode-not-configured":"未配置 Command Code（COMMAND_CODE_API_KEY、CMD_API_KEY 或 ~/.commandcode/auth.json）","error.subscription.commandcode-auth-failed":"Command Code 登录凭证已失效。请重新登录或更新 API Key","error.subscription.commandcode-unrecognized":"Command Code 返回了无法识别的额度格式（接口可能已变更），已保留上次数据","error.subscription.openkodo-not-configured":"未配置 OpenKodo。请在 DSH 设置 → 模型 里配置 OPENKODO_API_KEY","error.subscription.openkodo-auth-failed":"OpenKodo API Key 已失效。请更新 API Key","error.subscription.openkodo-unrecognized":"OpenKodo 返回了无法识别的额度格式（接口可能已变更），已保留上次数据","error.subscription.openkodo-no-plan":"OpenKodo 账户没有生效的套餐，暂无额度窗口可显示","error.subscription.volcengine-not-configured":"未配置火山方舟 AK/SK。请在插件设置 → 额度凭据 里填写 VOLC_ACCESS_KEY / VOLC_SECRET_KEY","error.subscription.volcengine-auth-failed":"火山方舟 AK/SK 已失效或无只读权限。请检查 AccessKey 并授予 ArkReadOnlyAccess","error.subscription.volcengine-unrecognized":"火山方舟返回了无法识别的额度格式（接口可能已变更），已保留上次数据","error.subscription.volcengine-no-plan":"火山方舟账户没有生效的 Agent Plan / Coding Plan，暂无额度窗口可显示","ui.credentialVolcengineIdLabel":"火山引擎 AccessKey ID","ui.credentialVolcengineIdHint":"火山引擎账号或 IAM 子用户的 AccessKey ID，用来查询方舟套餐额度。","ui.credentialVolcengineSecretLabel":"火山引擎 AccessKey Secret","ui.credentialVolcengineHint":"子用户需授予 ArkReadOnlyAccess 只读权限。套餐推理 Key 查不到额度，必须用 AK/SK 签名查控制面接口。","error.subscription.clinepass-not-configured":"未配置 ClinePass。请在 DSH 设置 → 模型 里配置 CLINE_API_KEY","error.subscription.clinepass-auth-failed":"ClinePass API Key 已失效。请更新 API Key","error.subscription.clinepass-unrecognized":"ClinePass 返回了无法识别的额度格式（接口可能已变更），已保留上次数据","error.subscription.clinepass-no-plan":"ClinePass 账户没有生效的套餐，暂无额度窗口可显示","error.subscription.stepfun-plan-not-configured":"未配置 StepFun Step Plan。请在 DSH 设置 → 模型 里配置 STEP_PLAN_API_KEY","error.subscription.stepfun-plan-auth-failed":"StepFun Step Plan API Key 已失效。请更新 API Key","error.subscription.stepfun-plan-unrecognized":"StepFun Step Plan 返回了无法识别的额度格式（接口可能已变更），已保留上次数据","error.subscription.stepfun-plan-no-plan":"StepFun 账户没有生效的 Step Plan 套餐，暂无额度窗口可显示","error.subscription.provider-no-key":"未配置 {provider}。请配置 {credential}","error.subscription.provider-auth":"{provider} 凭据已失效或无权限。请检查 {credential}","error.subscription.provider-unrecognized":"{provider} 返回了无法识别的额度格式（接口可能已变更），已保留上次数据","error.subscription.provider-no-plan":"{provider} 账户没有生效的套餐，暂无额度窗口可显示","ui.credentialZenmuxLabel":"ZenMux 管理 API Key","ui.credentialZenmuxHint":"在 ZenMux 控制台创建的 Management API Key，用来查询订阅额度。普通推理 Key 查不了，必须用 Management Key。","ui.credentialGatewayUrlLabel":"网关站点地址","ui.credentialGatewayUrlHint":"New API / One API / Sub2API 站点地址，如 https://www.packyapi.com（不要带 /v1）。","ui.credentialGatewayKeyLabel":"网关 API Key","ui.credentialGatewayHint":"该站点的 API Key，只发往上面填的站点地址查询额度，不存储、不发往别处。","error.subscription.tencent-not-configured":"未配置腾讯云 SecretId/SecretKey。请在插件设置 → 额度凭据 里填写 TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY","error.subscription.tencent-auth-failed":"腾讯云 SecretId/SecretKey 已失效或无只读权限。请检查密钥并授予 TokenHub 只读权限","error.subscription.tencent-unrecognized":"腾讯云 Token Plan 返回了无法识别的额度格式（接口可能已变更），已保留上次数据","error.subscription.tencent-no-plan":"腾讯云账户没有生效的 Token Plan 个人版套餐，暂无额度窗口可显示","ui.credentialTencentIdLabel":"腾讯云 SecretId","ui.credentialTencentIdHint":"腾讯云账号或子用户的 SecretId，用来查询 Token Plan 个人版套餐额度。","ui.credentialTencentSecretLabel":"腾讯云 SecretKey","ui.credentialTencentHint":"子用户需授予 TokenHub 只读权限。套餐推理 Key 查不到额度，必须用 SecretId/SecretKey 签名查控制面接口。","host.zhipu":"智谱 {mapped}","host.zhipu.parseZaiQuota":"智谱 {value}{value2}","error.subscription.zhipu-not-configured":"未配置智谱 API Key（ZAI_API_KEY 或 ZAI_CODING_CN_API_KEY）","error.subscription.zhipu-auth-failed":"智谱 API 认证失败（密钥过期或不正确）","error.subscription.zhipu-unrecognized":"智谱返回了无法识别的额度格式（接口可能已变更），已保留上次数据","error.request.failed":"请求失败（{value} {msg}）","error.subscription.xiaomi-not-configured":"未配置小米 MiMo Token Plan 凭据（{credName} 或 XIAOMI_API_KEY）","error.subscription.xiaomi-http":"请求失败（HTTP {value}）","error.subscription.minimax-not-configured":"未配置 MiniMax 凭据（MINIMAX_API_KEY 或 MINIMAX_CN_API_KEY）。查询 Token Plan 必须使用 Subscription Key，按量 API Key 会被服务端拒绝","error.subscription.minimax-auth-failed":"MiniMax 拒绝了当前 API Key：查询 Token Plan 必须使用 Subscription Key（在 Token Plan 订阅页生成），按量 API Key 会被服务端拒绝（status_code=1004 / HTTP 401）","error.subscription.minimax-unrecognized":"MiniMax 返回了无法识别的额度格式（接口可能已变更），已保留上次数据","error.subscription.alibaba-not-configured":"未配置阿里云 AccessKey（ALIBABA_CLOUD_ACCESS_KEY_ID / ALIBABA_CLOUD_ACCESS_KEY_SECRET），无法查询 Token Plan 额度","error.subscription.alibaba-auth-failed":"阿里云拒绝了当前 AccessKey：请确认它属于该 Token Plan 账号，已同时授予 AliyunTokenPlanReadOnlyAccess 与 AliyunBSSReadOnlyAccess，并在百炼控制台「账号管理」分配了订阅套餐权限；个人版月度百分比还需 modelstudio:GenerateCLIAccessToken","error.subscription.alibaba-no-subscription":"当前阿里云账号下没有可读取的 Token Plan 订阅（个人版额度需在该 AccessKey 所属账号下购买并生效）","error.subscription.alibaba-unrecognized":"阿里云 Token Plan 返回了无法识别的数据，已保留上一次成功的额度","error.subscription.kimi-not-configured":"未配置 Kimi Coding Plan 凭据（KIMI_CODING_API_KEY 或 MOONSHOT_API_KEY）","error.subscription.kimi-auth-failed":"Kimi 拒绝了当前 API Key：请确认它是 Kimi For Coding 订阅的专属 Key","error.subscription.kimi-unrecognized":"Kimi 返回了无法识别的额度数据，已保留上一次成功的额度","error.billing.together-not-configured":"未配置 TOGETHER_API_KEY","host.actualMonthlyBillFromThe":"本月真实账单（Together 官方 Usage API）","error.billing.fireworks-not-configured":"未配置 FIREWORKS_API_KEY","error.billing.fireworks-account":"账户解析失败（未取得 account_id）","host.actualBillForThisPeriod":"本周期真实账单（Fireworks Billing Summary）","host.actualUsageForThisPeriod":"本周期真实用量（billingUsage 回退端点，无金额）","error.billing.aws-not-configured":"未配置 AWS 凭据（AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY）","error.billing.aws-http":"请求失败（HTTP {status}），可能缺少 ce:GetCostAndUsage 权限","host.actualMonthlyBillFromAWS":"AWS Cost Explorer 本月真实账单（账单延迟约 24 小时）","error.billing.cloudflare-not-configured":"未配置 CLOUDFLARE_API_KEY（需账号级 Token 并授予 Billing 读权限）","error.billing.cloudflare-account":"未配置 CLOUDFLARE_ACCOUNT_ID","error.billing.cloudflare-http":"请求失败（HTTP {status}），Token 需 Billing 读权限","host.actualMonthlyUsageFromThe":"Cloudflare Billable Usage API（Alpha），本月真实用量","error.billing.huggingface-not-configured":"未配置 HF_TOKEN（细粒度 token 需授予 Billing 读权限）","host.actualMonthlyBillFromHF":"本月真实账单（Hugging Face Billing API）","error.billing.openai-not-configured":"未配置 OPENAI_ADMIN_KEY（OpenAI 本月花费只能用 Admin API Key 查询）","host.actualMonthlyBillFromOpenAI":"本月真实花费（OpenAI Costs API）","ui.credentialOpenaiAdminLabel":"OpenAI Admin API Key","ui.credentialOpenaiAdminHint":"在 OpenAI 平台「组织设置 → Admin keys」创建的 Admin Key（sk-admin-…），用来查询本月花费。普通 API Key 查不了。","error.billing.anthropic-not-configured":"未配置 ANTHROPIC_ADMIN_KEY（Anthropic 本月花费只能用 Admin API Key 查询）","error.billing.xai-not-configured":"未配置 XAI_MANAGEMENT_KEY（xAI 余额与账单只能用 Management Key 查询）","error.billing.baseten-not-configured":"未配置 BASETEN_API_KEY","error.billing.qiniu-not-configured":"未配置 QINIU_API_KEY","host.actualMonthlyBillFromAnthropic":"本月花费（Anthropic Cost Report；按 UTC 日统计，当天的要等当天结束才计入）","host.xaiInvoiceAndPrepaid":"本计费周期应付金额（xAI 账单预览）","host.actualMonthlyBillFromBaseten":"本月 Model APIs 花费（Baseten 账单汇总）","host.actualMonthlyBillFromQiniu":"本月花费（七牛云，当前 Key，标准价，未扣资源包）","ui.credentialAnthropicAdminLabel":"Anthropic Admin API Key","ui.credentialAnthropicAdminHint":"在 Claude Console「组织设置」创建的 Admin Key（sk-ant-admin01-…），用来查询本月花费。普通 API Key 和 workspace Key 查不了；个人账号要先建组织。","ui.credentialXaiManagementLabel":"xAI Management Key","ui.credentialXaiManagementHint":"在 Grok Console「Settings → Management Keys」创建的 Management Key，用来查询预付余额与本周期账单。普通推理 Key 查不了。","ui.credentialQoderPatLabel":"Qoder 个人访问令牌","ui.credentialQoderPatHint":"在 Qoder 账号设置里创建的 Personal Access Token。国际站和中国站的令牌不能混用。普通推理 Key 查不了套餐用量。","ui.credentialQoderCnPatLabel":"Qoder CN 个人访问令牌","ui.credentialQoderCnPatHint":"在 Qoder 中国站账号设置里创建的 Personal Access Token。只用于 openapi.qoder.com.cn，不能和国际站令牌混用。","ui.credentialXfyunCliLabel":"讯飞 CLI 令牌","ui.credentialXfyunCliHint":"讯飞星辰官方 CLI 登录用的令牌，用来查询账户余额。MaaS 推理 Key 查不了余额。","ui.billingCredentialSetupTitle":"在插件设置 → 额度凭据 中填写 {serviceName} 的 {credential}，保存后本月花费会自动刷新","ui.billingCredentialSetupText":"{serviceName} 需要专属凭据：{credential}。打开插件设置 → 额度凭据填写后即可显示本月花费","error.billing.request-failed":"账单请求未知异常","host.spendSummaryFileMissingArchived":"账单汇总文件缺失：折叠期间的历史金额暂未计入显示（明细仍在冷归档 usage-archive/，可人工恢复）","host.spendLedgerCouldNotBe":"账单文件写入未完成","host.usageLedgerBusy":"当前仍有回答正在进行，完成后再清除账单记录","error.ledger.clear-failed":"账单记录清理未完成：{value}","error.ledger.snapshot-stale":"折叠汇总落盘失败：{value}","host.basedOnYourLastSessions":"基于你最近 {count} 次会话","host.estimatedFromSpendingOverThe":"基于过去 {SPEND_DAYS} 天消耗速度的估算","host.patchMustIncludeFieldsOr":"patch 需包含 fields、colors、timeZones 或 customText 之一","host.timeZonesMustBeAnObject":"timeZones 必须是对象","host.timeZoneMustBeAValid":"时区必须是有效的 IANA 时区：{key}","host.customTextMustBeAString":"自定义文本必须是字符串","host.customTextTooLong":"自定义文本不能超过 64 个字符","host.quotaDisplayModeInvalid":"订阅窗口百分比方向必须是 used 或 remaining","host.displayCurrencyInvalid":"显示货币必须是 auto、USD、CNY、EUR、GBP、JPY、HKD 或 KRW","host.infoDensityMustBeFullOrCompact":"信息显示方式必须是完整或简洁","host.fieldsMustBeAnObject":"fields 必须是对象","host.unknownFieldId":"未知字段 id: {key}","host.fieldVisibilityMustBeA":"字段开关必须是布尔值: {key}","host.colorsMustBeAnObject":"colors 必须是对象","host.colorMustBeAPreset":"颜色只接受预设色名或 #RRGGBB: {key}","field.anchorGroup.label":"服务商与模型","field.anchorGroup.note":"显示当前会话使用的服务商和模型。","field.subServiceGroup.label":"订阅服务与模型","field.subServiceGroup.note":"显示订阅服务和当前模型或套餐。","field.billingServiceGroup.label":"账单服务与模型","field.billingServiceGroup.note":"显示账单服务和当前模型。","field.customText.label":"自定义文字","field.customText.note":"显示一段自定义文字，可用作备注或签名。","field.mainTime.label":"主时间","field.mainTime.note":"显示主时区的时间；时区在「时间与日期」中调整。","field.worldTime.label":"世界时间","field.worldTime.note":"显示另一时区的时间。","field.sessionCost.label":"本次会话花费","field.sessionCost.note":"显示本次会话的实际花费，包含子代理。","field.todaySpend.label":"今天花费","field.todaySpend.note":"显示今天的累计花费：当前服务商账户、北京时间今天；插件开始记账前的用量不含在内。","field.last30dSpend.label":"近 30 天花费","field.last30dSpend.note":"显示最近 30 天的累计花费。宽屏时信息栏自动多出这一列，手机宽度下不占位。","field.balance.note":"显示账户余额；余额过低时标红提醒。","field.period.label":"当前时段","field.period.note":"峰谷定价的服务商显示当前是高峰还是空闲时段。","field.countdown.label":"下次价格切换","field.countdown.note":"显示距离下次高峰 / 空闲价格切换的时间。","field.expiry.label":"订阅到期日","field.expiry.note":"服务商返回到期时间时显示。","field.subWindow5h.label":"5 小时额度","field.subWindow5h.note":"显示滚动 5 小时额度的剩余比例。","field.subWindowWeek.label":"每周额度","field.subWindowWeek.note":"显示每周额度的剩余比例。","field.subWindowMonth.label":"每月额度","field.subWindowMonth.note":"显示每月额度的剩余比例。","field.resetCountdown.label":"距额度重置","field.resetCountdown.note":"显示当前额度重置的剩余时间。","field.subBalance.label":"可用余额或剩余额度","field.subBalance.note":"按量账户显示可用余额；没有额度窗口的 credits 订阅显示剩余额度。","field.billingSpend.label":"本月用量","field.billingSpend.note":"显示本计费周期的实际用量或花费。","field.budget.label":"预算使用情况","field.budget.note":"服务商支持时显示已使用的预算比例。","field.freeQuota.label":"免费额度","field.freeQuota.note":"服务商提供免费额度时显示剩余额度和重置时间。","field.nativeActivity.label":"会话统计","field.nativeActivity.note":"显示 Harness 原生的会话统计按钮（轮次、步数、输出速度）。点击按钮可查看明细；只在完整模式显示。","field.nativeUsage.label":"用量统计","field.nativeUsage.note":"显示 Harness 原生的用量按钮（Token 总量、缓存命中）。点击按钮可查看明细；只在完整模式显示。","field.turnsSteps.label":"轮次与步数","field.turnsSteps.note":"显示本会话对话的轮次和步数。","field.llmTime.label":"模型耗时","field.llmTime.note":"显示模型推理累计耗时。","field.toolTime.label":"工具耗时","field.toolTime.note":"显示工具调用累计耗时。","field.avgTTFT.label":"首 Token 平均耗时","field.avgTTFT.note":"显示本会话模型步骤的平均首 Token 时间。","field.outputSpeed.label":"输出速率","field.outputSpeed.note":"显示本会话已上报用量的模型步骤的平均输出速率（tok/s）。","field.cacheHit.note":"显示提示词缓存命中率。","field.tokensIO.label":"输入/输出 Token","field.tokensIO.note":"显示本会话累计的输入 / 输出 Token 量。","field.contextUsage.label":"上下文用量","field.contextUsage.note":"显示上下文占用比例；圆环越满表示剩余可写空间越少。","ui.contextAria":"上下文已用 {percent}","ui.contextUsed":"上下文已用","ui.contextSystem":"系统提示词","ui.contextTools":"工具定义","ui.contextMessages":"对话消息","ui.contextFigures":"~{used} / {window}","number.thousand":"{value}K","number.million":"{value}M","group.native":"原生信息","group.plugin":"插件信息","group.notice":"提醒信息","group.native.desc":"DSH 原生底栏自带的字段，列在原生统计行；这一行只在完整模式显示。","group.native.desc.pills":"Harness 原生的两个按钮，可以分别显示或隐藏；点击按钮查看明细。它们只在完整模式显示。","group.plugin.desc":"本插件新增的字段（含接管过来的上下文圆环），归在主行里；简洁与完整都显示。","section.identity.label":"服务商与模型","section.identity.desc":"任何计费方式都显示的一行：当前用的是哪家的服务、哪个模型。","section.balance.label":"余额制：充值后按用量扣钱","section.balance.desc":"这类服务商只有下面几项有数据：余额、本次会话花费、当前时段与下次价格切换。","section.subscription.label":"订阅制：按月付费，额度内不限量","section.subscription.desc":"ChatGPT 这类订阅只有下面几项有数据：额度窗口、额度重置、到期日与可用余额。","section.billing.label":"账单制：先用后付，按月出账","section.billing.desc":"这类服务商只有下面几项有数据：本月用量、预算使用情况、免费额度。","section.common.label":"通用显示项","section.common.desc":"和计费方式无关，用什么服务商都能开：自定义文字、时间、上下文用量。","ui.listSeparator":"、","ui.sentenceEnd":"。","ui.fieldErrorPrefix":"「{label}」：","ui.turnCount":"{count} 轮","ui.turnCountPlural":"{count} 轮","ui.stepCount":"{count} 步","ui.stepCountPlural":"{count} 步","ui.mainTimeZone":"主时间时区","ui.worldTimeZone":"世界时间时区","ui.customTextTitle":"自定义文本","ui.customTextPlaceholder":"输入文字（最多 64 个字符）","ui.searchPlaceholder":"按名称或说明搜索…","ui.searchFieldsLabel":"搜索显示内容","ui.searchResultCount":"找到 {count} 项","ui.enabledFieldsCount":"已启用 {count} 项","ui.noSearchResults":"没有找到匹配的设置项","ui.mainTime":"主时间","ui.worldTime":"世界时间","ui.customText":"自定义文本","language.title":"语言","language.description":"跟随 DSH，或在此浏览器中单独选择本插件的语言。","language.auto":"跟随 DSH","language.saveFailed":"语言选择未能保存，请允许本地存储后重试。"},"zh-hant":{"color.blue":"藍","color.green":"綠","color.neutral":"中性","color.orange":"橙","color.purple":"紫","color.red":"紅","error.balance.account-request-failed":"內置帳號餘額獲取失敗","error.balance.account-signed-out":"內置帳號未登入","error.balance.account-unavailable":"當前宿主沒有內置帳號服務","error.balance.credentials":"憑證讀取失敗","error.balance.not-configured":"未配置 {credential}","error.billing.aws-http":"請求失敗（HTTP {status}），可能缺少 ce:GetCostAndUsage 權限","error.billing.aws-not-configured":"未配置 AWS 憑證（AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY）","error.billing.cloudflare-account":"未配置 CLOUDFLARE_ACCOUNT_ID","error.billing.cloudflare-http":"請求失敗（HTTP {status}），Token 需 Billing 讀權限","error.billing.cloudflare-not-configured":"未配置 CLOUDFLARE_API_KEY（需帳號級 Token 並授予 Billing 讀權限）","error.billing.fireworks-account":"帳戶解析失敗（未取得 account_id）","error.billing.fireworks-not-configured":"未配置 FIREWORKS_API_KEY","error.billing.huggingface-not-configured":"未配置 HF_TOKEN（細粒度 token 需授予 Billing 讀權限）","error.billing.request-failed":"帳單請求未知異常","error.billing.together-not-configured":"未配置 TOGETHER_API_KEY","error.ledger.clear-failed":"帳單記錄清理未完成：{value}","error.ledger.snapshot-stale":"折疊匯總寫入磁碟失敗：{value}","error.request.failed":"請求失敗（{value} {msg}）","error.request.http":"請求失敗（HTTP {status}）","error.request.parse":"回應格式異常","error.settings.save-failed":"settings.json 寫入磁碟失敗：{value}","error.subscription.alibaba-auth-failed":"阿里雲拒絕了當前 AccessKey：請確認它屬於該 Token Plan 帳號，已同時授予 AliyunTokenPlanReadOnlyAccess 與 AliyunBSSReadOnlyAccess，並在百煉控制台「帳號管理」分配了訂閱套餐權限；個人版月度百分比還需 modelstudio:GenerateCLIAccessToken","error.subscription.alibaba-no-subscription":"當前阿里雲帳號下沒有可讀取的 Token Plan 訂閱（個人版額度需在該 AccessKey 所屬帳號下購買並生效）","error.subscription.alibaba-not-configured":"未設定阿里雲 AccessKey（ALIBABA_CLOUD_ACCESS_KEY_ID / ALIBABA_CLOUD_ACCESS_KEY_SECRET），無法查詢 Token Plan 額度","error.subscription.alibaba-unrecognized":"阿里雲 Token Plan 回傳了無法辨識的資料，已保留上一次成功的額度","error.subscription.commandcode-auth-failed":"Command Code 登入憑證已失效。請重新登入或更新 API Key","error.subscription.commandcode-not-configured":"尚未設定 Command Code。請設定 COMMAND_CODE_API_KEY、CMD_API_KEY，或使用 Command Code CLI 登入。","error.subscription.commandcode-unrecognized":"Command Code 回傳了無法識別的額度格式（介面可能已變更），已保留上次資料","error.subscription.openkodo-not-configured":"尚未設定 OpenKodo。請在 DSH 設定 → 模型 裡設定 OPENKODO_API_KEY","error.subscription.openkodo-auth-failed":"OpenKodo API Key 已失效。請更新 API Key","error.subscription.openkodo-unrecognized":"OpenKodo 回傳了無法識別的額度格式（介面可能已變更），已保留上次資料","error.subscription.openkodo-no-plan":"OpenKodo 帳戶沒有生效的方案，暫無額度視窗可顯示","error.subscription.volcengine-not-configured":"尚未設定火山方舟 AK/SK。請在插件設定 → 額度憑據 裡填寫 VOLC_ACCESS_KEY / VOLC_SECRET_KEY","error.subscription.volcengine-auth-failed":"火山方舟 AK/SK 已失效或無唯讀權限。請檢查 AccessKey 並授予 ArkReadOnlyAccess","error.subscription.volcengine-unrecognized":"火山方舟回傳了無法識別的額度格式（介面可能已變更），已保留上次資料","error.subscription.volcengine-no-plan":"火山方舟帳戶沒有生效的 Agent Plan / Coding Plan，暫無額度視窗可顯示","ui.credentialVolcengineIdLabel":"火山引擎 AccessKey ID","ui.credentialVolcengineIdHint":"火山引擎帳號或 IAM 子使用者的 AccessKey ID，用來查詢方舟方案額度。","ui.credentialVolcengineSecretLabel":"火山引擎 AccessKey Secret","ui.credentialVolcengineHint":"子使用者需授予 ArkReadOnlyAccess 唯讀權限。方案推理 Key 查不到額度，必須用 AK/SK 簽名查控制面介面。","error.subscription.clinepass-not-configured":"尚未設定 ClinePass。請在 DSH 設定 → 模型 裡設定 CLINE_API_KEY","error.subscription.clinepass-auth-failed":"ClinePass API Key 已失效。請更新 API Key","error.subscription.clinepass-unrecognized":"ClinePass 回傳了無法識別的額度格式（介面可能已變更），已保留上次資料","error.subscription.clinepass-no-plan":"ClinePass 帳戶沒有生效的方案，暫無額度視窗可顯示","error.subscription.stepfun-plan-not-configured":"尚未設定 StepFun Step Plan。請在 DSH 設定 → 模型 裡設定 STEP_PLAN_API_KEY","error.subscription.stepfun-plan-auth-failed":"StepFun Step Plan API Key 已失效。請更新 API Key","error.subscription.stepfun-plan-unrecognized":"StepFun Step Plan 回傳了無法識別的額度格式（介面可能已變更），已保留上次資料","error.subscription.stepfun-plan-no-plan":"StepFun 帳戶沒有生效的 Step Plan 方案，暫無額度視窗可顯示","error.subscription.provider-no-key":"未設定 {provider}。請設定 {credential}","error.subscription.provider-auth":"{provider} 憑證已失效或無權限。請檢查 {credential}","error.subscription.provider-unrecognized":"{provider} 回傳了無法識別的額度格式（介面可能已變更），已保留上次資料","error.subscription.provider-no-plan":"{provider} 帳戶沒有生效的方案，暫無額度視窗可顯示","ui.credentialZenmuxLabel":"ZenMux 管理 API Key","ui.credentialZenmuxHint":"在 ZenMux 主控台建立的 Management API Key，用來查詢訂閱額度。一般推論 Key 查不了，必須用 Management Key。","ui.credentialGatewayUrlLabel":"網關站點地址","ui.credentialGatewayUrlHint":"New API / One API / Sub2API 站點地址，如 https://www.packyapi.com（不要帶 /v1）。","ui.credentialGatewayKeyLabel":"網關 API Key","ui.credentialGatewayHint":"該站點的 API Key，只發往上面填的站點地址查詢額度，不儲存、不發往別處。","error.subscription.tencent-not-configured":"尚未設定騰訊雲 SecretId/SecretKey。請在外掛設定 → 額度憑據 裡填寫 TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY","error.subscription.tencent-auth-failed":"騰訊雲 SecretId/SecretKey 已失效或無唯讀權限。請檢查金鑰並授予 TokenHub 唯讀權限","error.subscription.tencent-unrecognized":"騰訊雲 Token Plan 回傳了無法識別的額度格式（介面可能已變更），已保留上次資料","error.subscription.tencent-no-plan":"騰訊雲帳戶沒有生效的 Token Plan 個人版方案，暫無額度視窗可顯示","ui.credentialTencentIdLabel":"騰訊雲 SecretId","ui.credentialTencentIdHint":"騰訊雲帳號或子使用者的 SecretId，用來查詢 Token Plan 個人版方案額度。","ui.credentialTencentSecretLabel":"騰訊雲 SecretKey","ui.credentialTencentHint":"子使用者需授予 TokenHub 唯讀權限。方案推理 Key 查不到額度，必須用 SecretId/SecretKey 簽名查控制面介面。","error.subscription.credentials-missing":"ChatGPT 訂閱登入憑證缺少 id_token，請安裝 dsh-chatgpt-sub 外掛重新綁定","error.subscription.kimi-auth-failed":"Kimi 拒絕了當前 API Key：請確認它是 Kimi For Coding 訂閱的專屬 Key","error.subscription.kimi-not-configured":"未設定 Kimi Coding Plan 憑證（KIMI_CODING_API_KEY 或 MOONSHOT_API_KEY）","error.subscription.kimi-unrecognized":"Kimi 回傳了無法辨識的額度資料，已保留上一次成功的額度","error.subscription.app-auth-denied":"ChatGPT 拒絕了額度查詢授權，請到 DSH App 的帳號頁重新授權","error.subscription.app-auth-expired":"ChatGPT 授權已失效，請到 DSH App 的帳號頁重新授權","error.subscription.app-auth-network":"連不上 ChatGPT 額度服務，請檢查網路後重試","error.subscription.app-auth-not-signed-in":"尚未在 DSH App 裡授權 ChatGPT。請到 App 的帳號頁完成授權後重新整理","error.subscription.app-auth-rate-limited":"ChatGPT 額度查詢太頻繁，請稍後再試","error.subscription.app-auth-unavailable":"ChatGPT 額度服務沒有回傳可用資料，請稍後再試","error.subscription.app-auth-unsupported":"目前 DSH 版本不支援查詢 ChatGPT 額度，請更新 DSH App","error.subscription.minimax-auth-failed":"MiniMax 拒絕了當前 API Key：查詢 Token Plan 必須使用 Subscription Key（在 Token Plan 訂閱頁生成），按用量 API Key 會被服務端拒絕（status_code=1004 / HTTP 401）","error.subscription.minimax-not-configured":"未配置 MiniMax 憑證（MINIMAX_API_KEY 或 MINIMAX_CN_API_KEY）。查詢 Token Plan 必須使用 Subscription Key，按用量 API Key 會被服務端拒絕","error.subscription.minimax-unrecognized":"MiniMax 回傳了無法識別的額度格式（介面可能已變更），已保留上次資料","error.subscription.not-connected":"未找到 ChatGPT 訂閱登入憑證（~/.codex/auth.json），請安裝 dsh-chatgpt-sub 外掛綁定","error.subscription.opencode-not-configured":"未配置 OpenCode Go（OPENCODE_GO_API_KEY 或 opencode auth.json）","error.subscription.request-failed":"訂閱額度請求未知異常","error.subscription.xiaomi-http":"請求失敗（HTTP {value}）","error.subscription.xiaomi-not-configured":"未配置小米 MiMo Token Plan 憑證（{credName} 或 XIAOMI_API_KEY）","error.subscription.zhipu-auth-failed":"智譜 API 認證失敗（金鑰過期或不正確）","error.subscription.zhipu-not-configured":"未配置智譜 API Key（ZAI_API_KEY 或 ZAI_CODING_CN_API_KEY）","error.subscription.zhipu-unrecognized":"智譜回傳了無法識別的額度格式（介面可能已變更），已保留上次資料","field.anchorGroup.label":"服務供應商與模型","field.anchorGroup.note":"顯示當前會話使用的服務供應商和模型。","field.avgTTFT.label":"首 Token 平均耗時","field.avgTTFT.note":"顯示本會話模型步驟的平均首 Token 時間。","field.balance.note":"顯示帳戶餘額；餘額過低時標紅提醒。","field.billingServiceGroup.label":"帳單服務與模型","field.billingServiceGroup.note":"顯示帳單服務和當前模型。","field.billingSpend.label":"本月用量","field.billingSpend.note":"顯示本計費週期的實際用量或花費。","field.budget.label":"預算使用情況","field.budget.note":"服務供應商支援時顯示已使用的預算比例。","field.cacheHit.note":"顯示提示詞快取命中率。","field.contextUsage.label":"上下文用量","field.contextUsage.note":"顯示上下文佔用比例；圓環越滿表示剩餘可寫空間越少。","field.countdown.label":"下次價格切換","field.countdown.note":"顯示距離下次高峰 / 空閒價格切換的時間。","field.customText.label":"自訂文字","field.customText.note":"顯示一段自訂文字，可用作備注或簽名。","field.expiry.label":"訂閱到期日","field.expiry.note":"服務供應商回傳到期時間時顯示。","field.freeQuota.label":"免費額度","field.freeQuota.note":"服務供應商提供免費額度時顯示剩餘額度和重置時間。","field.llmTime.label":"模型耗時","field.llmTime.note":"顯示模型推理累計耗時。","field.mainTime.label":"主時間","field.mainTime.note":"顯示主時區的時間；時區在「時間與日期」中調整。","field.nativeActivity.label":"會話統計","field.nativeActivity.note":"顯示 Harness 原生的會話統計按鈕（輪次、步數、輸出速度）。點擊按鈕可查看明細；只在完整模式顯示。","field.nativeUsage.label":"用量統計","field.nativeUsage.note":"顯示 Harness 原生的用量按鈕（Token 總量、快取命中）。點擊按鈕可查看明細；只在完整模式顯示。","field.outputSpeed.label":"輸出速率","field.outputSpeed.note":"顯示本會話已上報用量的模型步驟的平均輸出速率（tok/s）。","field.period.label":"當前時段","field.period.note":"峰谷定價的服務供應商顯示當前是高峰還是空閒時段。","field.resetCountdown.label":"距額度重置","field.resetCountdown.note":"顯示當前額度重置的剩餘時間。","field.sessionCost.label":"本次會話花費","field.sessionCost.note":"顯示本次會話的實際花費，包含子代理。","field.todaySpend.label":"今天花費","field.todaySpend.note":"顯示今天的累計花費：目前服務商帳戶、北京時間今天；外掛開始記帳前的用量不含在內。","field.last30dSpend.label":"近 30 天花費","field.last30dSpend.note":"顯示最近 30 天的累計花費。寬螢幕時資訊列自動多出這一欄，手機寬度下不佔位。","field.subBalance.label":"可用餘額或剩餘額度","field.subBalance.note":"按用量帳戶顯示可用餘額；沒有額度窗口的 credits 訂閱顯示剩餘額度。","field.subServiceGroup.label":"訂閱服務與模型","field.subServiceGroup.note":"顯示訂閱服務和當前模型或方案。","field.subWindow5h.label":"5 小時額度","field.subWindow5h.note":"顯示滾動 5 小時額度的剩餘比例。","field.subWindowMonth.label":"每月額度","field.subWindowMonth.note":"顯示每月額度的剩餘比例。","field.subWindowWeek.label":"每周額度","field.subWindowWeek.note":"顯示每周額度的剩餘比例。","field.tokensIO.label":"輸入/輸出 Token","field.tokensIO.note":"顯示本會話累計的輸入 / 輸出 Token 量。","field.toolTime.label":"工具耗時","field.toolTime.note":"顯示工具調用累計耗時。","field.turnsSteps.label":"輪次與步數","field.turnsSteps.note":"顯示本會話對話的輪次和步數。","field.worldTime.label":"世界時間","field.worldTime.note":"顯示另一時區的時間。","group.native":"原生資訊","group.native.desc":"DSH 原生底欄自帶的欄位，列在原生統計行；這一行只在完整模式顯示。","group.native.desc.pills":"Harness 原生的兩個按鈕，可以分別顯示或隱藏；點擊按鈕查看明細。它們只在完整模式顯示。","group.plugin":"外掛資訊","group.notice":"提醒資訊","group.plugin.desc":"本外掛新增的欄位（含接管過來的上下文圓環），歸在主行裡；簡潔與完整都顯示。","host.actualBillForThisPeriod":"本週期真實帳單（Fireworks Billing Summary）","host.actualMonthlyBillFromAWS":"AWS Cost Explorer 本月真實帳單（帳單延遲約 24 小時）","host.actualMonthlyBillFromHF":"本月真實帳單（Hugging Face Billing API）","error.billing.openai-not-configured":"未設定 OPENAI_ADMIN_KEY（OpenAI 本月花費只能用 Admin API Key 查詢）","host.actualMonthlyBillFromOpenAI":"本月真實花費（OpenAI Costs API）","ui.credentialOpenaiAdminLabel":"OpenAI Admin API Key","ui.credentialOpenaiAdminHint":"在 OpenAI 平台「組織設定 → Admin keys」建立的 Admin Key（sk-admin-…），用來查詢本月花費。一般 API Key 查不了。","error.billing.anthropic-not-configured":"未設定 ANTHROPIC_ADMIN_KEY（Anthropic 本月花費只能用 Admin API Key 查詢）","error.billing.xai-not-configured":"未設定 XAI_MANAGEMENT_KEY（xAI 餘額與帳單只能用 Management Key 查詢）","error.billing.baseten-not-configured":"未設定 BASETEN_API_KEY","error.billing.qiniu-not-configured":"未設定 QINIU_API_KEY","host.actualMonthlyBillFromAnthropic":"本月花費（Anthropic Cost Report；按 UTC 日統計，當天的要等當天結束才計入）","host.xaiInvoiceAndPrepaid":"本計費週期應付金額（xAI 帳單預覽）","host.actualMonthlyBillFromBaseten":"本月 Model APIs 花費（Baseten 帳單彙總）","host.actualMonthlyBillFromQiniu":"本月花費（七牛雲，目前 Key，標準價，未扣資源包）","ui.credentialAnthropicAdminLabel":"Anthropic Admin API Key","ui.credentialAnthropicAdminHint":"在 Claude Console「組織設定」建立的 Admin Key（sk-ant-admin01-…），用來查詢本月花費。一般 API Key 和 workspace Key 查不了；個人帳號要先建立組織。","ui.credentialXaiManagementLabel":"xAI Management Key","ui.credentialXaiManagementHint":"在 Grok Console「Settings → Management Keys」建立的 Management Key，用來查詢預付餘額與本週期帳單。一般推理 Key 查不了。","ui.credentialQoderPatLabel":"Qoder 個人存取權杖","ui.credentialQoderPatHint":"在 Qoder 帳號設定裡建立的 Personal Access Token。國際站和中國站的權杖不能混用。一般推理 Key 查不了套餐用量。","ui.credentialQoderCnPatLabel":"Qoder CN 個人存取權杖","ui.credentialQoderCnPatHint":"在 Qoder 中國站帳號設定裡建立的 Personal Access Token。只用於 openapi.qoder.com.cn，不能和國際站權杖混用。","ui.credentialXfyunCliLabel":"訊飛 CLI 權杖","ui.credentialXfyunCliHint":"訊飛星辰官方 CLI 登入用的權杖，用來查詢帳戶餘額。MaaS 推理 Key 查不了餘額。","ui.billingCredentialSetupTitle":"在外掛設定 → 額度憑證 中填寫 {serviceName} 的 {credential}，儲存後本月花費會自動重新整理","ui.billingCredentialSetupText":"{serviceName} 需要專屬憑證：{credential}。開啟外掛設定 → 額度憑證填寫後即可顯示本月花費","host.actualMonthlyBillFromThe":"本月真實帳單（Together 官方 Usage API）","host.actualMonthlyUsageFromThe":"Cloudflare Billable Usage API（Alpha），本月真實用量","host.actualUsageForThisPeriod":"本週期真實用量（billingUsage 回退端點，無金額）","host.basedOnYourLastSessions":"基於你最近 {count} 次會話","host.colorMustBeAPreset":"顏色只接受預設色名或 #RRGGBB: {key}","host.colorsMustBeAnObject":"colors 必須是物件","host.customTextMustBeAString":"自訂文本必須是字串","host.customTextTooLong":"自訂文本不能超過 64 個字符","host.estimatedFromSpendingOverThe":"基於過去 {SPEND_DAYS} 天消耗速度的估算","host.fieldsMustBeAnObject":"fields 必須是物件","host.fieldVisibilityMustBeA":"欄位開關必須是布林值: {key}","host.hour":"5 小時","host.infoDensityMustBeFullOrCompact":"資訊顯示方式必須是完整或簡潔","host.patchMustIncludeFieldsOr":"patch 需包含 fields、colors、timeZones 或 customText 之一","host.quotaDisplayModeInvalid":"訂閱窗口百分比方向必須是 used 或 remaining","host.displayCurrencyInvalid":"顯示貨幣必須是 auto、USD、CNY、EUR、GBP、JPY、HKD 或 KRW","host.settingsFileCouldNotBe":"設定檔案寫入未完成","host.spendLedgerCouldNotBe":"帳單檔案寫入未完成","host.spendSummaryFileMissingArchived":"帳單匯總檔案缺失：折疊期間的歷史金額暫未計入顯示（明細仍在冷歸檔 usage-archive/，可人工恢復）","host.timeZoneMustBeAValid":"時區必須是有效的 IANA 時區：{key}","host.timeZonesMustBeAnObject":"timeZones 必須是物件","host.unknownFieldId":"未知欄位 id: {key}","host.unknownProvider":"未知服務供應商","host.usageLedgerBusy":"當前仍有回答正在進行，完成後再清除帳單記錄","host.zhipu":"智譜 {mapped}","host.zhipu.parseZaiQuota":"智譜 {value}{value2}","language.auto":"跟隨 DSH","language.description":"跟隨 DSH，或在此瀏覽器中單獨選擇本外掛的語言。","language.saveFailed":"語言選擇未能儲存，請允許本機儲存後重試。","language.title":"語言","meta.description":"在輸入框下方顯示當前模型、餘額和花費。","meta.title":"底部資訊欄","number.million":"{value}M","number.thousand":"{value}K","section.balance.desc":"這類服務供應商只有下面幾項有資料：餘額、本次會話花費、當前時段與下次價格切換。","section.balance.label":"餘額制：充值後按用量扣錢","section.billing.desc":"這類服務供應商只有下面幾項有資料：本月用量、預算使用情況、免費額度。","section.billing.label":"帳單制：先用後付，按月出賬","section.common.desc":"和計費方式無關，用什麼服務供應商都能開：自訂文字、時間、上下文用量。","section.common.label":"通用顯示項","section.identity.desc":"任何計費方式都顯示的一行：當前用的是哪家的服務、哪個模型。","section.identity.label":"服務供應商與模型","section.subscription.desc":"ChatGPT 這類訂閱只有下面幾項有資料：額度窗口、額度重置、到期日與可用餘額。","section.subscription.label":"訂閱制：按月付費，包含額度","ui.accountDataUnavailable":"無公開帳戶資料","ui.accountDataUnavailableDetail":"該服務供應商已支援模型識別與本機用量記賬，但沒有可由外掛安全讀取的公開餘額或配額介面。","ui.accountSignedOut":"帳號未登入","ui.accountSignedOutHow":"在 DSH 的「設定 → 帳戶」裡登入 DeepSeek 帳號，這裡就會顯示餘額。","ui.allTime":"全部 {symbol}{value}","ui.autoUpdateTitle":"更新方式","ui.availableBalance":"可用餘額：{balTxt}","ui.availableBalanceLabel":"可用餘額","ui.availableCredits":"剩餘 credits：{value}","ui.tokenPassRemaining":"Token Pass 剩餘：{value}","ui.avgTTFT":"首 token 平均","ui.balance":"餘額：{symbol}{value}","ui.balance.pushBalanceGroups":"餘額","ui.balanceDetailGranted":"贈金餘額：{symbol}{value}","ui.balanceDetailToppedUp":"充值餘額：{symbol}{value}","ui.balanceIsTemporarilyUnavailableShowing":"餘額暫不可用；正在顯示上次資料並自動重試。","ui.balanceLookupIsNotYet":"暫時無法讀取該服務供應商的餘額。","ui.balanceUnavailable":"餘額獲取失敗","ui.beijingTime":"北京時間 ","ui.beijingTimeSwitchesTo":"北京時間 {atLabel} 切換為","ui.billing":"帳單","ui.billingIsTemporarilyUnavailableCheck":"{serviceName} 帳單暫不可用。請檢查網路與權限後再試。","ui.billingServiceModel":"帳單服務：{serviceName}\n模型：{modelLabel}{versionLine}","ui.billingSource":"帳單源：{value}","ui.budget":"預算","ui.budgetUsed":"預算使用：{value}%","ui.cacheHit":"快取命中","ui.cacheHitScope":"按 token 計：命中 {hit} / 未命中 {miss}（{percent}% 命中）。\n口徑：當前會話主 Agent 的模型調用，不含子代理。","ui.changesAppliedButCouldNot":"已應用，但無法儲存到本機：","ui.clearBillingRecords":"清除帳單","ui.clearBillingRecordsConfirm":"確定清除本外掛儲存的全部帳單記錄嗎？建議先匯出。清除後無法恢復，但不會影響設定或登入資訊。","ui.clearBillingRecordsDesc":"清除後無法恢復。","ui.clearCanceled":"已取消","ui.clearedBillingRecords":"已清除 {count} 條帳單記錄","ui.clearFailed":"清除失敗：{value}","ui.clearFailedWithoutDetails":"帳單記錄未能全部清除","ui.clickToHide":"點選隱藏","ui.clickToShow":"點選顯示","ui.clickToSwitchFullCompact":"單擊切換 完整/簡潔","ui.cloudBilling":"雲帳單","ui.collapse":"收起","ui.color":"“{value}”顏色：","ui.colorSwatchLabel":"{label}的顏色","ui.commandCode":"Command Code","ui.configureItInSettingsModels":"。請在\"設定 → 模型\"中填寫。","ui.contextAria":"上下文已用 {percent}","ui.contextFigures":"~{used} / {window}","ui.contextMessages":"對話消息","ui.contextSystem":"系統提示詞","ui.contextTools":"工具定義","ui.contextUsed":"上下文已用","ui.couldNotDisplayInfoBar":"無法顯示資訊欄設定：{value}","ui.couldNotLoadBalanceCheck":"餘額獲取失敗。請檢查網路和 API Key。","ui.couldNotLoadInfoBar":"無法讀取資訊欄設定：","ui.couldNotParseResponse":"回應解析失敗","ui.couldNotReset":"重置失敗：{value}","ui.couldNotSave":"{errorPrefix}儲存失敗：{value}","ui.credentialAlibabaHint":"RAM 使用者需同時授予 AliyunTokenPlanReadOnlyAccess 與 AliyunBSSReadOnlyAccess，並在百煉控制台「帳號管理」給該使用者分配訂閱套餐權限；個人版月度百分比還需 modelstudio:GenerateCLIAccessToken。推理套餐 Key（sk-sp-…）查不到額度。","ui.credentialAlibabaIdHint":"阿里雲帳號或 RAM 使用者的 AccessKey ID，用來查詢 Token Plan 額度。","ui.credentialAlibabaIdLabel":"阿里雲 AccessKey ID","ui.credentialAlibabaSecretLabel":"阿里雲 AccessKey Secret","ui.credentialClear":"清除","ui.credentialCleared":"已清除","ui.credentialConfigured":"已配置（{source}）","ui.credentialFootnote":"餘額與雲端帳單類服務商的 Key 在 DSH 設定 → 模型 裡設定，此外掛直接沿用；Codex 等讀本機登入的服務商也不用在這裡填。","ui.credentialGenericHint":"填這個服務商的 Key；不填時沿用 DSH 設定裡同名的 Key。","ui.credentialGenericLabel":"{provider} · {ref}","ui.credentialInvalidValue":"格式不對：請不要包含空格或換行。","ui.credentialKimiHint":"KIMI_API_KEY，僅用於查詢 Kimi For Coding 額度；Kimi 模型登入仍在 DSH 設定 → 模型。","ui.credentialKimiKeyLabel":"Kimi API Key","ui.credentialKimiLoginReused":"已沿用 DSH 登入狀態（無需填 Key）","ui.credentialNotConfigured":"未配置","ui.credentialPlaceholder":"貼上後點儲存","ui.credentialSave":"儲存","ui.credentialSaved":"已儲存，資訊欄會立刻重新整理。","ui.credentialSourceEnv":"環境變數","ui.credentialSourceFile":"本機憑證檔案","ui.credentialSourceOther":"其他來源","ui.credentialSourceProjectEnv":"專案 .env 檔案","ui.credentialSourceUserEnv":"使用者 .env 檔案","ui.credentialStorageHint":"憑證只寫入 DSH 憑證儲存（本機 .credentials.yaml，權限 0600），不寫外掛設定檔，也不回顯已儲存的值。","ui.credentialWriteFailed":"儲存失敗，請稍後再試。","ui.credentialWriteUnsupported":"目前宿主不支援在這裡寫入憑證，請改用環境變數設定。","ui.credentialsDesc":"需要單獨唯讀憑證的服務商在這裡填寫；值存進 DSH 憑證（本機 .credentials.yaml，權限 0600），不寫外掛設定。","ui.credentialsHaveExpiredPleaseReauthorize":"{serviceName} 登入憑證已失效。請重新授權。","ui.credentialsTitle":"額度憑證","ui.credentialCardCrashed":"額度憑證區顯示失敗。其他設定不受影響；重新整理頁面或重啟 DSH 後可恢復。","ui.credentialGuide":"只有查額度需要額外憑證的服務商才在這裡；模型 Key 請在 DSH 設定 → 模型 綁定。","ui.credentialSummaryBound":"已綁定 {count} 個服務商（{names}）","ui.credentialSummaryNone":"未偵測到已綁定的額度憑證","ui.credentialOthers":"其他服務商（{count}）","ui.credentialBoundGroup":"已綁定（{count}）","ui.credentialNoneBound":"沒有偵測到已綁定的服務商；展開「其他服務商」可以補填。","ui.quotaCredentialSetupTitle":"在外掛設定 → 額度憑證 中填寫 {serviceName} 的 {credential}，儲存後額度會自動重新整理","ui.quotaCredentialSetupText":"該服務商需要專屬額度憑證：{credential}。開啟外掛設定 → 額度憑證，按提示填寫後即可顯示額度","ui.customColor":"{label}的自訂顏色","ui.customColorItem":"自訂…","ui.customColorOpenColorPicker":"自訂顏色（打開系統取色器）","ui.customText":"自訂文本","ui.customTextCount":"已輸入 {value}/64 個字符","ui.customTextPlaceholder":"輸入文字（最多 64 個字符）","ui.customTextSectionDesc":"在資訊欄中顯示一行自訂文字。","ui.customTextTitle":"自訂文本","ui.dailyFreeQuotaRemaining":"每日免費額度剩餘：{value}","ui.dataAndBilling":"帳單資料","ui.dataAndBillingDesc":"匯出或清除本外掛儲存的用量與花費記錄。","ui.defaultColorsRestored":"已恢復預設顏色","ui.defaultLabelsRestored":"已恢復預設顯示設定","ui.deniedAccessReauthorizeOrTry":"{serviceName} 拒絕訪問。請重新授權或稍後再試。","ui.deniedAccessTheTokenMay":"{serviceName} 拒絕訪問：Token 可能缺少帳單讀取權限。","ui.enabledFieldsCount":"已啓用 {count} 項","ui.expand":"展開","ui.expires":"到期","ui.expiresLocalTime":"\n到期：{value}（本機時區）","ui.exportBillingCsv":"匯出 CSV","ui.exportBillingJson":"匯出 JSON","ui.exportBillingRecords":"匯出帳單","ui.exportBillingRecordsDesc":"將記錄匯出為 CSV 或 JSON 檔案。","ui.exportedBillingRecords":"已匯出 {count} 條帳單記錄（{format}）","ui.exportDownloadStarted":"正在下載 {count} 筆帳單記錄（{format}）。","ui.exportFailed":"匯出失敗：{value}","ui.exportIncomplete":"歷史帳單讀取不完整：{value}。本次未匯出，請稍後再試。","ui.exportNotSupported":"當前環境不支援下載檔案。","ui.fieldErrorPrefix":"「{label}」：","ui.free":"免費","ui.hasAnInvalidColorEnter":"“{value}”的顏色格式不正確，請輸入 #RRGGBB（例如 #0044CC）。","ui.hexColor":"{label}的十六進制顏色","ui.infoBarSettings":"資訊欄","ui.input":"：輸入 ¥","ui.input.BottomInfoBar":"輸入","ui.isTemporarilyUnavailableCheckYour":"{serviceName} 暫不可用。請檢查網路後再試。","ui.kimiCoding":"Kimi Coding","ui.lastDays":"最近 30 天 {symbol}{value}","ui.ledgerUpdatePending":"帳單待整理","ui.listSeparator":"、","ui.loadingInfoBarSettings":"正在載入設定…","ui.low":"低","ui.mainTime":"主時間","ui.mainTimeZone":"主時間時區","ui.mCachedInput":"/M · 快取 ¥","ui.minimax":"MiniMax","ui.mode":"模式","ui.modelCapabilityPending":"正在確認是否支援圖像輸入","ui.modelSelectionPending":"正在讀取當前模型","ui.monthly":"月","ui.mOutput":"/M · 輸出 ¥","ui.noBillingRecordsToExport":"目前沒有可匯出的帳單記錄。","ui.noSearchResults":"沒有找到匹配的設定項","ui.noSignInCredentialsFound":"未找到 {serviceName} 登入憑證。請重新授權。","ui.noSubscriptionFound":"該帳號沒有可讀取的 {serviceName} 訂閱額度。請確認訂閱已購買並生效。","ui.notConfigured":"未配置 ","ui.notConfiguredConfigureItIn":"未配置 {credName}。請在\"設定 → 模型\"中填寫。","ui.notConfiguredSettingsModels":"未配置 {credName}。請在設定 → 模型中填寫。","ui.notSupported":"未適配","ui.offPeak":"空閒","ui.offPeakPrice":"空閒價","ui.output":"輸出","ui.peak":"高峰","ui.peakPrice":"尖峰價","ui.plan":"\n方案：{plan}","ui.pleaseTryAgainLater":"請稍後再試","ui.pluginVersion":"\n外掛版本：{current}","ui.prepaidBalance":"可用餘額","ui.billingPrepaidBalance":"預付餘額：{value}","ui.presetColor":"{label}的預設顏色","ui.pressEnterOrSpaceFor":"按 Enter 或空格切換為簡潔模式。","ui.pressEnterOrSpaceFor.BottomInfoBar":"按 Enter 或空格切換為完整模式。","ui.pricing":"定價","ui.pricingFixed":"定價：固定價","ui.pricingNotListedUsingDefaults":"定價：暫未收錄，不計算花費","ui.pricingPeakOffPeakBeijing":"定價：尖峰／離峰（北京時間；平日尖峰 09:00–12:00 與 14:00–18:00；週末及中國法定假日為離峰）","ui.processing":"正在處理…","ui.provider":"服務供應商：{provLabel} {modelLabel}\n","ui.quotaDisplayModeDesc":"訂閱額度窗口按「剩餘」或「已用」顯示；低額度告警始終按剩餘不足 20% 判定。","ui.quotaDisplayModeTitle":"訂閱窗口百分比方向","ui.displayCurrencyTitle":"顯示貨幣","ui.displayCurrencyDesc":"自動：按帳單幣種顯示。選定一種貨幣後，按內置近似匯率換算顯示（非即時匯率），換算過的金額前面帶 ~。","ui.displayCurrencyAuto":"自動（按帳單幣種）","ui.pricingCatalogTitle":"價目表","ui.pricingCatalogVerified":"最後驗證於 {time}","ui.pricingCatalogBuiltin":"內置價目核對於 {date}","ui.pricingCatalogStale":"價目表最後驗證於 {time}，已超過 7 天未驗證，僅供參考","ui.pricingCatalogHolidaysExpired":"節假日表只到 {year} 年，該年假期工作日可能按高峰價多算","ui.quotaDisplayRemaining":"剩餘","ui.quotaDisplayUsed":"已用","ui.qwenTokenPlan":"Qwen Token Plan","ui.rateLimitReachedPleaseTry":"{serviceName} 請求過於頻繁。請稍後再試。","ui.refreshFailed":"重新整理失敗","ui.remainingCredits":"剩餘額度","ui.requestCanceled":"請求已取消","ui.requestTimedOut":"請求逾時","ui.resetColors":"恢復顏色","ui.resetConfirmAcknowledge":"我瞭解這次重置不可撤銷","ui.resetConfirmCancel":"取消","ui.resetConfirmConfirm":"確認重置","ui.resetConfirmDescColors":"將清除全部自訂顏色並恢復預設配色，欄位顯示開關不受影響。該操作會直接應用到資訊欄。","ui.resetConfirmDescFields":"將所有顯示項恢復為預設；自訂顏色不受影響，改動會直接生效。","ui.resetConfirmTitle":"重置資訊欄設定","ui.resetLabels":"恢復顯示","ui.resetRowDesc":"將顯示項或顏色恢復為預設。","ui.resetRowTitle":"恢復預設","ui.resetsIn":"距重置","ui.resetsIn.pushBillingGroups":"{value} · 距重置 {value2}","ui.resetsResetsIn":" · 重置 {value} · 距重置 {value2}","ui.restoreDefaultColor":"恢復預設顏色","ui.returnedAnUnrecognizedResponsePlease":"{serviceName} 回傳的資料暫時無法識別。請稍後再試。","ui.rpcFailed":"RPC 失敗","ui.saving":"正在儲存…","ui.savingView":"正在儲存切換…","ui.searchFieldsLabel":"搜尋顯示內容","ui.searchPlaceholder":"按名稱或說明搜尋…","ui.searchResultCount":"找到 {count} 項","ui.sentenceEnd":"。","ui.session":"本會話","ui.thisChat":"本對話","ui.sessionIncludingSubagents":"本會話 {costTxt}（含子代理）{value}","ui.sessionCostSince":"統計自 {time} 起；此外掛啟用前的用量未計入。","ui.settingsAreTemporarilyUnavailable":"暫時無法讀取設定","ui.show":"顯示{label}","ui.spend":"花費","ui.spendIsTemporarilyUnavailableChat":"花費暫不可用；不會影響對話。","ui.spendJournalSavedButThe":"帳單流水已儲存，但可直接查看的帳單檔案暫未更新：","ui.spendNotSaved":"帳單未儲存","ui.spendPartlyUnpriced":"其中部分調用尚未收錄價格（絕不套用其他模型價格估算），實際花費高於此處顯示值。","ui.spendUnavailable":"花費獲取失敗","ui.stepCount":"{count} 步","ui.stepCountPlural":"{count} 步","ui.subscription":"訂閱","ui.subscriptionExpiresLocalTime":"訂閱到期：{value}（本機時區）","ui.subscriptionQuota":"訂閱額度","ui.subscriptionServiceModel":"訂閱服務：{serviceName}\n模型：{rawModelLabel}{planLine}{expiryLine}{versionLine}","ui.subscriptionSource":"訂閱源：{value}（","ui.subscriptionSource.titleLines":"訂閱源：{value}","ui.supportsImageInput":"支援圖像輸入。","ui.temporarilyUnavailableKeepingTheLast":"暫不可用；正在保留上次資料並自動重試。","ui.thisMonth":"本月","ui.thisMonthSSpend":"本月花費：{symbol}{value}","ui.thisMonthSUsage":"本月用量","ui.thisSpendRecordWasNot":"本次帳單未儲存，不會計入金額：","ui.timeDateDesc":"主時間和世界時間的時區。","ui.timeDateTitle":"時間與日期","ui.timeDaysAgo":"{n} 天前","ui.timedOutCheckYourConnection":"{serviceName} 回應逾時。請檢查網路後再試。","ui.timeHoursAgo":"{n} 小時前","ui.timeJustNow":"剛剛","ui.timeMinutesAgo":"{n} 分鐘前","ui.today":"今天 {symbol}{value}","ui.tokenScope":"輸入 / 輸出是本會話主 Agent 的模型調用累計，不含子代理；右側『本會話』花費含子代理。","ui.tools":"工具調用","ui.turnCount":"{count} 輪","ui.turnCountPlural":"{count} 輪","ui.unknown":"未知","ui.unknownModel":"未知模型","ui.unknownReason":"未知原因","ui.until":"距","ui.updateAllowHeld":"允許更新到 {version}","ui.updateAvailableNow":"發現新版本 {version}，現在可以更新。","ui.updateChecking":"檢查中…","ui.updateCheckNow":"檢查更新","ui.updateConfirm":"發現新版本 {version}。現在更新外掛嗎？更新後需重啓 DSH 才會生效。","ui.updateConfirmTitle":"安裝新版本？","ui.updateConfirmAcknowledge":"我已了解上面的說明","ui.updateConfirmCancel":"取消","ui.updateConfirmConfirm":"確定","ui.updateDisabled":"當前環境不支援自動更新","ui.updateDisabledWhy":"自動更新只在外掛裝進 DSH 外掛目錄後可用。這一份是從源碼或連結裝進來的，升級請用原來的命令。","ui.updateErrorCheckFailed":"檢查更新沒成功，可能是網路問題。","ui.updateErrorDownloadFailed":"連不上更新服務器，稍後再試。","ui.updateErrorIncompleteDownload":"更新包沒下完整（網路中途斷了），這次已放棄，你現在用的版本沒受影響。","ui.updateErrorIntegrityMismatch":"更新包沒通過安全校驗，這次已放棄，你現在用的版本沒受影響。","ui.updateErrorPayloadMismatch":"更新包的內容和版本號對不上，已放棄。","ui.updateErrorPayloadUnsafe":"更新包裡出現了不該有的檔案路徑，已放棄。","ui.updateErrorTooLarge":"更新包大得反常，出於安全已放棄。","ui.updateErrorUnknown":"更新沒成功，詳細原因記在更新日誌裡。","ui.updateFailed":"上次更新沒成功","ui.updateFailedBadge":"更新失敗","ui.whatsNewMany":"新增 {count} 項功能","ui.whatsNewDismiss":"關閉提醒","ui.whatsNewRecord":"更新記錄","ui.whatsNewPending":"更新到 {version} 會新增","ui.whatsNewFullLog":"GitHub 完整日誌","ui.updateFallbackWhy":"萬一新版有問題，可以退回上一版。","ui.updateHeld":"新版 {version} 已被你暫緩，不會自動裝回來。","ui.updateHoldWhy":"這個版本被你暫緩過，不會自己裝回來。","ui.updateHostOutdated":"這次動作沒有執行：當前運行的 DSH 還帶著舊版本的更新邏輯，重啓 DSH 之後按鈕就好用了。","ui.updateInstalling":"正在更新到 {version}…","ui.updateInstallNow":"更新到 {version}","ui.updateModeAuto":"自動更新","ui.updateModeAutoDesc":"啓動 DSH 時自動檢查並安裝。使用中手動檢查到新版後，確認才會更新。","ui.updateModeManual":"手動更新","ui.updateModeManualDesc":"啓動時不自動安裝。使用中手動檢查到新版後，確認才會更新。","ui.updatePendingRestart":"已更新到 {version}，重啓 DSH 後生效。","ui.updateRestartBadge":"重啓生效","ui.updateRollback":"回滾到上一版","ui.updateRollbackFailed":"回滾沒成功，本機沒有可用的備份。你可以到外掛頁解除安裝後重裝。","ui.updateRolledBack":"已回滾到上一版 {version}。","ui.updateDowngradePending":"磁碟上的版本 {version} 比正在執行的 {running} 舊，重啟 DSH 後會回到 {version}。","ui.updateUpToDate":"已是最新版本。","ui.versionAndUpdateDesc":"更新只替換外掛自己的程序檔案，帳單記錄和設定不受影響。","ui.versionAndUpdateTitle":"版本與更新","ui.versionLastCheck":"上次檢查：{time}","ui.versionLatest":"最新版本 {version}","ui.versionRunning":"運行中版本 {version}","ui.versionUnavailable":"當前運行的 DSH 還沒載入這一版外掛的更新功能，所以這裡暫時只顯示這一行。重啓 DSH 後，下面就會出現當前版本、更新方式與「檢查更新」。","ui.versionUnknown":"未知","ui.visibleFields":"要顯示的資訊","ui.visibleFieldsDesc":"資訊欄裡每一項內容的顯示開關與配色都在這裡，按組摺疊管理。","ui.preview":"預覽","ui.densityTitle":"顯示密度","ui.densityDesc":"欄數與面板資訊量同步","ui.densityHint":"標準顯示帳戶、本會話與上下文；極簡只保留帳戶與上下文。","ui.appearance":"外觀","ui.advancedDesc":"自訂文字、語言、時區與原生按鈕","ui.infoDetails":"資訊明細","ui.account":"帳戶","ui.refresh":"重新整理","ui.advanced":"進階","ui.colors":"顏色","ui.presetMinimal":"極簡","ui.presetStandard":"標準","ui.presetFull":"全量","ui.percent":"佔比","number.compactK":"K","number.compactM":"M","number.compactB":"B","number.compactWan":"萬","number.compactYi":"億","ui.vision":"視覺","ui.weekly":"周","ui.window":"窗口","ui.windowRemainingUsed":"{label}窗口：剩餘 {value}%（已用 {usedPercent}%）","ui.windowRemainingUsedResets":"{label}窗口 剩餘 {value}%（已用 {usedPercent}%） · 重置 {value4}","ui.windowUsedRemaining":"{label}窗口：已用 {usedPercent}%（剩餘 {value}%）","ui.windowUsedRemainingResets":"{label}窗口 已用 {usedPercent}%（剩餘 {value}%） · 重置 {value4}","ui.worldTime":"世界時間","ui.worldTimeZone":"世界時間時區","ui.xiaomiMiMo":"小米 MiMo","ui.zhipu":"智譜"},"en":{"meta.title":"Bottom Info Bar","meta.description":"Shows the current model, balance and spend under the composer.","ui.requestTimedOut":"Request timed out","ui.requestCanceled":"Request canceled","ui.couldNotParseResponse":"Could not parse response","ui.rpcFailed":"RPC failed","ui.refreshFailed":"Refresh failed","color.red":"Red","color.green":"Green","color.blue":"Blue","color.purple":"Purple","color.orange":"Orange","color.neutral":"Neutral","ui.pleaseTryAgainLater":"Please try again later","ui.restoreDefaultColor":"Restore default color","ui.infoBarSettings":"Info Bar","ui.settingsAreTemporarilyUnavailable":"Settings are temporarily unavailable","ui.loadingInfoBarSettings":"Loading settings…","ui.couldNotLoadInfoBar":"Could not load Info Bar settings: ","ui.changesAppliedButCouldNot":"Applied, but could not save locally: ","ui.unknownReason":"Unknown reason","ui.couldNotSave":"{errorPrefix}Could not save: {value}","ui.color":"\"{value}\" color: ","ui.hasAnInvalidColorEnter":"\"{value}\" has an invalid color. Enter #RRGGBB (for example, #0044CC).","ui.defaultColorsRestored":"Default colors restored","ui.defaultLabelsRestored":"Default display restored","ui.couldNotReset":"Could not reset: {value}","ui.show":"Show {label}","ui.clickToHide":"Click to hide","ui.clickToShow":"Click to show","ui.presetColor":"{label} preset color","ui.customColor":"{label} custom color","ui.customColorOpenColorPicker":"Custom color (open color picker)","ui.customColorItem":"Custom…","ui.colorSwatchLabel":"{label} color","ui.hexColor":"{label} hex color","ui.expand":"Expand","ui.collapse":"Collapse","ui.saving":"Saving…","ui.processing":"Working…","ui.visibleFields":"Information to show","ui.visibleFieldsDesc":"Every item's visibility switch and color lives here, grouped and collapsible.","ui.preview":"Preview","ui.densityTitle":"Density","ui.densityDesc":"Columns and panel detail follow this","ui.densityHint":"Standard shows account, session and context; minimal keeps account and context.","ui.appearance":"Appearance","ui.advancedDesc":"Custom text, language, time zones and native buttons","ui.infoDetails":"Details","ui.account":"Account","ui.refresh":"Refresh","ui.advanced":"Advanced","ui.colors":"Colors","ui.presetMinimal":"Minimal","ui.presetStandard":"Standard","ui.presetFull":"Full","ui.percent":"Share","number.compactK":"K","number.compactM":"M","number.compactB":"B","number.compactWan":"K","number.compactYi":"M","ui.timeDateTitle":"Time and date","ui.timeDateDesc":"Time zones for main and world time.","ui.customTextSectionDesc":"Shows one line of custom text in the info bar.","ui.resetConfirmTitle":"Reset Info Bar settings","ui.resetConfirmDescFields":"Restore all display choices to their defaults. Custom colors are not affected and the change applies right away.","ui.resetConfirmDescColors":"All custom colors will be cleared and defaults restored. Field switches are not affected. This applies to the Info Bar right away.","ui.resetConfirmAcknowledge":"I understand this reset cannot be undone","ui.resetConfirmCancel":"Cancel","ui.resetConfirmConfirm":"Reset","ui.resetLabels":"Restore display","ui.resetColors":"Restore colors","ui.resetRowTitle":"Reset to defaults","ui.resetRowDesc":"Restore displayed items or colors to their defaults.","ui.customTextCount":"{value}/64 characters","ui.couldNotDisplayInfoBar":"Could not display Info Bar settings: {value}","ui.dataAndBilling":"Billing data","ui.dataAndBillingDesc":"Export or clear the usage and spend records saved by this plugin.","ui.exportBillingRecords":"Export billing","ui.exportBillingRecordsDesc":"Export the records as a CSV or JSON file.","ui.exportBillingCsv":"Export CSV","ui.exportBillingJson":"Export JSON","ui.clearBillingRecords":"Clear billing","ui.clearBillingRecordsDesc":"This cannot be undone.","ui.clearBillingRecordsConfirm":"Clear all billing records saved by this plugin? Export first. This cannot be undone, but settings and sign-in information will stay unchanged.","ui.exportedBillingRecords":"Exported {count} billing records ({format})","ui.exportDownloadStarted":"Downloading {count} billing records ({format}).","ui.noBillingRecordsToExport":"There are no billing records to export.","ui.exportFailed":"Export failed: {value}","ui.exportIncomplete":"Some historical billing records could not be read: {value}. Nothing was exported; try again later.","ui.clearFailed":"Could not clear billing records: {value}","ui.clearFailedWithoutDetails":"Billing records could not be fully cleared","ui.clearedBillingRecords":"Cleared {count} billing records","ui.clearCanceled":"Canceled","ui.exportNotSupported":"File downloads are not supported in this environment.","ui.weekly":"Weekly","ui.monthly":"Monthly","ui.window":"Window","ui.quotaDisplayUsed":"Used","ui.quotaDisplayRemaining":"Remaining","ui.quotaDisplayModeTitle":"Subscription window percentage","ui.displayCurrencyTitle":"Display currency","ui.displayCurrencyDesc":"Automatic: show each amount in its billing currency. When you pick a currency, amounts are converted at a built-in approximate rate (not live); converted amounts are marked with ~.","ui.displayCurrencyAuto":"Automatic (billing currency)","ui.pricingCatalogTitle":"Pricing catalog","ui.pricingCatalogVerified":"Last verified {time}","ui.pricingCatalogBuiltin":"Built-in prices verified on {date}","ui.pricingCatalogStale":"Pricing catalog was last verified {time}, over 7 days ago. Use as reference only","ui.pricingCatalogHolidaysExpired":"Holiday table only covers through {year}; weekday holidays that year may be billed at peak rates","ui.quotaDisplayModeDesc":"Show subscription quota windows as remaining or used. The low-quota warning always triggers when less than 20% remains.","ui.windowUsedRemaining":"{label} window: used {usedPercent}% (remaining {value}%)","ui.windowUsedRemainingResets":"{label} window: used {usedPercent}% (remaining {value}%) · Resets {value4}","ui.minimax":"MiniMax","ui.supportsImageInput":"Supports image input.","ui.vision":"Vision","ui.unknown":"Unknown","ui.unknownModel":"Unknown model","ui.modelSelectionPending":"Reading current model","ui.modelCapabilityPending":"Checking image-input support","ui.pluginVersion":"\nPlugin version: {current}","ui.provider":"Provider: {provLabel} {modelLabel}\n","ui.pricingPeakOffPeakBeijing":"Pricing: peak/off-peak (Beijing time; weekday peaks 09:00-12:00 and 14:00-18:00; weekends and Chinese public holidays off-peak)","ui.pricingFixed":"Pricing: fixed","ui.pricingNotListedUsingDefaults":"Pricing: not listed; spend is not calculated","ui.zhipu":"Zhipu","ui.xiaomiMiMo":"Xiaomi MiMo","ui.commandCode":"Command Code","ui.qwenTokenPlan":"Qwen Token Plan","ui.kimiCoding":"Kimi Coding","ui.subscription":"Subscription","ui.noSubscriptionFound":"No readable {serviceName} subscription was found. Check that the subscription is active.","ui.cloudBilling":"Cloud billing","ui.plan":"\nPlan: {plan}","ui.expiresLocalTime":"\nExpires: {value} (local time)","ui.subscriptionServiceModel":"Subscription service: {serviceName}\nModel: {rawModelLabel}{planLine}{expiryLine}{versionLine}","ui.balanceLookupIsNotYet":"This provider's balance is not available yet.","ui.notSupported":"Not supported","ui.accountDataUnavailable":"No public account data","ui.accountDataUnavailableDetail":"This provider is supported for model recognition and local usage accounting, but has no public balance or quota endpoint that the plugin can safely read.","ui.notConfigured":"Not configured: ","ui.notConfiguredConfigureItIn":"Not configured: {credName}. Configure it in Settings → Models.","ui.notConfiguredSettingsModels":"{credName} is not configured. Add it in Settings → Models.","ui.accountSignedOut":"Account signed out","ui.accountSignedOutHow":"Sign in to your DeepSeek account in DSH settings, Account, and the balance will appear here.","ui.balance":"Balance: {symbol}{value}","ui.balanceDetailToppedUp":"Topped-up balance: {symbol}{value}","ui.balanceDetailGranted":"Granted balance: {symbol}{value}","ui.balance.pushBalanceGroups":"Balance","ui.low":"Low","ui.balanceIsTemporarilyUnavailableShowing":"Balance is temporarily unavailable. Showing the last data and retrying automatically.","ui.couldNotLoadBalanceCheck":"Could not load balance. Check your connection and API key.","ui.balanceUnavailable":"Balance unavailable","ui.beijingTime":"Beijing time: ","ui.peakPrice":"Peak price","ui.offPeakPrice":"Off-peak price","ui.input":": input ¥","ui.mCachedInput":"/M · cached input ¥","ui.mOutput":"/M · output ¥","ui.beijingTimeSwitchesTo":"Beijing time: {atLabel} switches to ","ui.until":"Until ","ui.offPeak":"off-peak","ui.peak":"peak","ui.today":"Today {symbol}{value}","ui.lastDays":"Last 30 days {symbol}{value}","ui.allTime":"All time {symbol}{value}","ui.sessionIncludingSubagents":"Session {costTxt} (including subagents){value}","ui.session":"Session","ui.thisChat":"This chat","ui.sessionCostSince":"Counted from {time}; usage before the plugin was enabled is not included.","ui.spendIsTemporarilyUnavailableChat":"Spend is temporarily unavailable. Chat is unaffected.","ui.spendUnavailable":"Spend unavailable","ui.noSignInCredentialsFound":"No sign-in credentials found for {serviceName}. Please reauthorize.","ui.credentialsHaveExpiredPleaseReauthorize":"{serviceName} credentials have expired. Please reauthorize.","ui.deniedAccessReauthorizeOrTry":"{serviceName} denied access. Reauthorize or try again later.","ui.rateLimitReachedPleaseTry":"{serviceName} rate limit reached. Please try again later.","ui.timedOutCheckYourConnection":"{serviceName} timed out. Check your connection and try again.","ui.returnedAnUnrecognizedResponsePlease":"{serviceName} returned an unrecognized response. Please try again later.","ui.isTemporarilyUnavailableCheckYour":"{serviceName} is temporarily unavailable. Check your connection and try again.","ui.subscriptionExpiresLocalTime":"Subscription expires: {value} (local time)","ui.expires":"Expires","ui.subscriptionSource":"Subscription source: {value} (","ui.prepaidBalance":"Available balance","ui.billingPrepaidBalance":"Prepaid balance: {value}","ui.availableBalanceLabel":"Available balance","ui.remainingCredits":"Credits remaining","ui.availableBalance":"Available balance: {balTxt}","ui.availableCredits":"Credits remaining: {value}","ui.tokenPassRemaining":"Token Pass remaining: {value}","ui.subscriptionSource.titleLines":"Subscription source: {value}","ui.windowRemainingUsed":"{label} window: remaining {value}% (used {usedPercent}%)","ui.resetsResetsIn":" · Resets {value} · Resets in {value2}","ui.windowRemainingUsedResets":"{label} window: remaining {value}% (used {usedPercent}%) · Resets {value4}","ui.resetsIn":"Resets in","ui.configureItInSettingsModels":". Configure it in Settings → Models.","ui.deniedAccessTheTokenMay":"{serviceName} denied access: the token may lack billing read permissions.","ui.billingIsTemporarilyUnavailableCheck":"{serviceName} billing is temporarily unavailable. Check your connection and permissions, then try again.","ui.billingSource":"Billing source: {value}","ui.thisMonthSSpend":"This month’s spend: {symbol}{value}","ui.budgetUsed":"Budget used: {value}%","ui.dailyFreeQuotaRemaining":"Daily free quota remaining: {value}","ui.thisMonth":"This month","ui.thisMonthSUsage":"This month’s usage","ui.budget":"Budget","ui.free":"Free","ui.resetsIn.pushBillingGroups":"{value} · Resets in {value2}","ui.billingServiceModel":"Billing service: {serviceName}\nModel: {modelLabel}{versionLine}","ui.pricing":"Pricing","ui.spend":"Spend","ui.mode":"Mode","ui.subscriptionQuota":"Subscription quota","ui.billing":"Billing","ui.temporarilyUnavailableKeepingTheLast":": temporarily unavailable. Keeping the last data and retrying automatically.","ui.spendJournalSavedButThe":"Spend journal saved, but the readable ledger has not been updated: ","ui.thisSpendRecordWasNot":"This spend record was not saved and will not be added to totals: ","ui.ledgerUpdatePending":"Ledger update pending","ui.spendNotSaved":"Spend not saved","ui.versionAndUpdateTitle":"Version and updates","ui.versionAndUpdateDesc":"Updates replace only the plugin's own files; billing records and settings are untouched.","ui.versionUnavailable":"The DSH currently running has not loaded this version of the plugin yet, so only this line can be shown here. Restart DSH and the running version, the update mode and the check button will appear.","ui.versionRunning":"Running version {version}","ui.versionLatest":"Latest version {version}","ui.versionLastCheck":"Last checked {time}","ui.versionUnknown":"Unknown","ui.timeJustNow":"just now","ui.timeMinutesAgo":"{n} min ago","ui.timeHoursAgo":"{n} h ago","ui.timeDaysAgo":"{n} d ago","ui.autoUpdateTitle":"Update method","ui.updateModeAutoDesc":"Checks and installs when DSH starts. During use, a manual check asks before installing.","ui.updateModeManualDesc":"Does not install at startup. During use, a manual check asks before installing.","ui.updateModeAuto":"Automatic updates","ui.updateModeManual":"Manual updates","ui.updateConfirm":"Version {version} is available. Update the plugin now? Restart DSH to apply it.","ui.updateConfirmTitle":"Install the new version?","ui.updateConfirmAcknowledge":"I understand the note above","ui.updateConfirmCancel":"Cancel","ui.updateConfirmConfirm":"Confirm","ui.updateCheckNow":"Check now","ui.updateChecking":"Checking…","ui.updateInstallNow":"Update to {version}","ui.updateInstalling":"Updating to {version}…","ui.updateAvailableNow":"Version {version} is ready; you can update now.","ui.updateRollbackFailed":"The rollback did not succeed because no usable backup exists. Uninstall and reinstall from the plugins page instead.","ui.updateHostOutdated":"This action did not run: the DSH now running still carries the old update logic. Restart DSH and the button will work.","ui.updateUpToDate":"Up to date.","ui.updateDisabled":"Automatic updates are unavailable here","ui.updateDisabledWhy":"Automatic updates need the plugin installed into the DSH plugin directory. This copy came from a source checkout or a link, so use the original update command.","ui.updatePendingRestart":"Updated to {version}. Restart DSH to activate.","ui.updateFailed":"The last update did not succeed","ui.updateFallbackWhy":"If the new version misbehaves, you can go back to the previous one.","ui.updateHoldWhy":"You held this version back, so it will not be installed automatically.","ui.updateErrorIncompleteDownload":"The download was incomplete (the connection dropped). This update was abandoned and the version you have is untouched.","ui.updateErrorIntegrityMismatch":"The update package failed its safety check, so it was abandoned. The version you have is untouched.","ui.updateErrorDownloadFailed":"Could not reach the update server. Try again later.","ui.updateErrorTooLarge":"The update package was unusually large, so it was abandoned.","ui.updateErrorPayloadMismatch":"The update package did not match its version number, so it was abandoned.","ui.updateErrorPayloadUnsafe":"The update package contained an unexpected file path, so it was abandoned.","ui.updateErrorCheckFailed":"The version check did not succeed, possibly a network problem.","ui.updateErrorUnknown":"The update did not succeed. Details are in the update log.","ui.updateRollback":"Roll back to previous version","ui.updateRolledBack":"Rolled back to the previous version {version}.","ui.updateDowngradePending":"The installed version {version} is older than the running version {running}. Restart DSH to go back to {version}.","ui.updateHeld":"Version {version} is held back and will not be installed automatically.","ui.updateAllowHeld":"Allow updating to {version}","ui.updateRestartBadge":"Restart to apply","ui.updateFailedBadge":"Update failed","ui.whatsNewMany":"{count} new features","ui.whatsNewDismiss":"Dismiss","ui.whatsNewRecord":"Update history","ui.whatsNewPending":"What's new in {version}","ui.whatsNewFullLog":"Full changelog on GitHub","ui.credentialsTitle":"Quota credentials","ui.credentialCardCrashed":"The quota credentials section failed to render. Other settings are unaffected; refresh the page or restart DSH to recover.","ui.credentialGuide":"Only providers that need extra quota credentials appear here; bind model keys in DSH Settings → Models.","ui.credentialSummaryBound":"{count} providers bound ({names})","ui.credentialSummaryNone":"No bound quota credentials detected","ui.credentialOthers":"Other providers ({count})","ui.credentialBoundGroup":"Bound ({count})","ui.credentialNoneBound":"No bound providers detected; open \"Other providers\" to add credentials.","ui.quotaCredentialSetupTitle":"Fill in {serviceName}'s {credential} under Plugin settings → Quota credentials; quotas refresh automatically after saving","ui.quotaCredentialSetupText":"This provider needs a dedicated quota credential: {credential}. Open Plugin settings → Quota credentials and fill it in to show quota.","ui.credentialsDesc":"Providers that need their own read-only credentials are filled in here; values go to DSH credentials (local .credentials.yaml, mode 0600), not to plugin settings.","ui.credentialAlibabaIdLabel":"Alibaba Cloud AccessKey ID","ui.credentialAlibabaIdHint":"AccessKey ID of an Alibaba Cloud account or RAM user, used to query Token Plan quota.","ui.credentialAlibabaSecretLabel":"Alibaba Cloud AccessKey Secret","ui.credentialAlibabaHint":"The RAM user needs both AliyunTokenPlanReadOnlyAccess and AliyunBSSReadOnlyAccess, plus Subscription Package permission assigned in the Bailian console's Account Management; personal-plan monthly percentages also need modelstudio:GenerateCLIAccessToken. Inference plan keys (sk-sp-…) cannot read quota.","ui.credentialKimiKeyLabel":"Kimi API Key","ui.credentialKimiHint":"KIMI_API_KEY, only for querying Kimi For Coding quota; signing in for Kimi models still happens in DSH Settings → Models.","ui.credentialKimiLoginReused":"Using the DSH sign-in (no key needed)","ui.credentialGenericLabel":"{provider} · {ref}","ui.credentialGenericHint":"Provider key. Leave empty to keep using the same-named key from DSH Settings.","ui.credentialConfigured":"Configured ({source})","ui.credentialNotConfigured":"Not configured","ui.credentialSourceFile":"local credentials file","ui.credentialSourceEnv":"environment variable","ui.credentialSourceOther":"other source","ui.credentialSourceProjectEnv":"project .env file","ui.credentialSourceUserEnv":"user .env file","ui.credentialPlaceholder":"Paste, then save","ui.credentialSave":"Save","ui.credentialClear":"Clear","ui.credentialSaved":"Saved. The info bar refreshes immediately.","ui.credentialCleared":"Cleared","ui.credentialInvalidValue":"Invalid format: no spaces or line breaks.","ui.credentialWriteFailed":"Could not save. Try again later.","ui.credentialWriteUnsupported":"This host cannot store credentials here; configure the same-named environment variables instead.","ui.credentialStorageHint":"Credentials go only into DSH's credential store (local .credentials.yaml, mode 0600). Plugin settings are not touched and stored values are never shown again.","ui.credentialFootnote":"Balance and cloud-billing providers reuse the keys configured in DSH Settings → Models; providers that read a local sign-in (Codex, etc.) need nothing here.","ui.tools":"Tools","ui.avgTTFT":"Avg. TTFT","ui.cacheHit":"Cache hit","ui.cacheHitScope":"By token: {hit} hit / {miss} miss ({percent}% hit).\nScope: this session's main Agent only, subagents excluded.","ui.tokenScope":"Input/output accumulate this session's main Agent only (subagents excluded); Session cost includes subagents.","ui.spendPartlyUnpriced":"Some calls have no listed price (no other model's price is substituted); the real cost is higher than shown.","ui.input.BottomInfoBar":"Input","ui.output":"Output","ui.savingView":"Saving view…","ui.clickToSwitchFullCompact":"Click to switch full/compact view","ui.pressEnterOrSpaceFor":"Press Enter or Space for compact view.","ui.pressEnterOrSpaceFor.BottomInfoBar":"Press Enter or Space for full view.","host.hour":"5-hour","host.unknownProvider":"Unknown provider","error.subscription.request-failed":"Unexpected subscription quota request failure","host.settingsFileCouldNotBe":"Settings file could not be saved","error.settings.save-failed":"Could not save settings.json: {value}","error.balance.credentials":"Could not read credentials","error.balance.not-configured":"Not configured: {credential}","error.balance.account-signed-out":"The built-in account is signed out","error.balance.account-unavailable":"This host has no built-in account service","error.balance.account-request-failed":"Could not fetch the built-in account balance","error.request.http":"Request failed: HTTP {status}.","error.request.parse":"Unexpected response format","error.subscription.not-connected":"ChatGPT subscription is not connected: credentials not found in ~/.codex/auth.json. Install dsh-chatgpt-sub and sign in.","error.subscription.credentials-missing":"ChatGPT subscription credentials are missing id_token. Install dsh-chatgpt-sub and reauthorize.","error.subscription.app-auth-denied":"ChatGPT denied access to the quota lookup. Authorize it again on the account page of the DSH App.","error.subscription.app-auth-expired":"The ChatGPT authorization has expired. Authorize it again on the account page of the DSH App.","error.subscription.app-auth-network":"Cannot reach the ChatGPT quota service. Check the network and try again.","error.subscription.app-auth-not-signed-in":"ChatGPT is not signed in yet. Authorize it on the account page of the DSH App, then refresh.","error.subscription.app-auth-rate-limited":"The ChatGPT quota lookup is being rate limited. Try again shortly.","error.subscription.app-auth-unavailable":"The ChatGPT quota service returned no usable data. Try again shortly.","error.subscription.app-auth-unsupported":"This DSH version cannot look up ChatGPT quota. Update the DSH App.","error.subscription.opencode-not-configured":"OpenCode Go is not configured. Set OPENCODE_GO_API_KEY or use opencode auth.json.","error.subscription.commandcode-not-configured":"Command Code is not configured. Set COMMAND_CODE_API_KEY, CMD_API_KEY, or sign in with the Command Code CLI.","error.subscription.commandcode-auth-failed":"Command Code credentials were rejected. Sign in again or update the API key.","error.subscription.commandcode-unrecognized":"Command Code returned an unrecognized quota format; the previous snapshot was kept.","error.subscription.openkodo-not-configured":"OpenKodo is not configured. Set OPENKODO_API_KEY in DSH Settings → Models.","error.subscription.openkodo-auth-failed":"The OpenKodo API key is no longer valid. Please update it.","error.subscription.openkodo-unrecognized":"OpenKodo returned an unrecognized quota format (the API may have changed). Keeping the last data.","error.subscription.openkodo-no-plan":"This OpenKodo account has no active plan, so there are no quota windows to show.","error.subscription.volcengine-not-configured":"Volcengine Ark AK/SK not configured. Add VOLC_ACCESS_KEY / VOLC_SECRET_KEY under Quota credentials in the plugin settings.","error.subscription.volcengine-auth-failed":"Volcengine Ark AK/SK is invalid or lacks read-only access. Check the AccessKey and grant ArkReadOnlyAccess.","error.subscription.volcengine-unrecognized":"Volcengine Ark returned an unrecognized quota format (the API may have changed). Keeping the last data.","error.subscription.volcengine-no-plan":"This Volcengine Ark account has no active Agent Plan / Coding Plan, so there are no quota windows to show.","ui.credentialVolcengineIdLabel":"Volcengine AccessKey ID","ui.credentialVolcengineIdHint":"AccessKey ID of a Volcengine account or IAM sub-user, used to query Ark plan quota.","ui.credentialVolcengineSecretLabel":"Volcengine AccessKey Secret","ui.credentialVolcengineHint":"The sub-user needs the ArkReadOnlyAccess policy. Plan inference keys cannot read quota; the control-plane API needs AK/SK signing.","error.subscription.clinepass-not-configured":"ClinePass not configured. Set CLINE_API_KEY in DSH Settings → Models.","error.subscription.clinepass-auth-failed":"ClinePass API key is invalid. Please update it.","error.subscription.clinepass-unrecognized":"ClinePass returned an unrecognized quota format (the API may have changed). Keeping the last data.","error.subscription.clinepass-no-plan":"This ClinePass account has no active plan, so there are no quota windows to show.","error.subscription.stepfun-plan-not-configured":"StepFun Step Plan not configured. Set STEP_PLAN_API_KEY in DSH Settings → Models.","error.subscription.stepfun-plan-auth-failed":"StepFun Step Plan API key is invalid. Please update it.","error.subscription.stepfun-plan-unrecognized":"StepFun Step Plan returned an unrecognized quota format (the API may have changed). Keeping the last data.","error.subscription.stepfun-plan-no-plan":"This StepFun account has no active Step Plan, so there are no quota windows to show.","error.subscription.provider-no-key":"{provider} is not configured. Please set {credential}.","error.subscription.provider-auth":"The {provider} credential is invalid or lacks permission. Please check {credential}.","error.subscription.provider-unrecognized":"{provider} returned an unrecognized quota format (the API may have changed). Keeping the last data.","error.subscription.provider-no-plan":"This {provider} account has no active plan, so there are no quota windows to show.","ui.credentialZenmuxLabel":"ZenMux Management API Key","ui.credentialZenmuxHint":"A Management API Key created in the ZenMux Console, used to read subscription quota. Standard inference keys cannot read it.","ui.credentialGatewayUrlLabel":"Gateway site URL","ui.credentialGatewayUrlHint":"Your New API / One API / Sub2API site URL, e.g. https://www.packyapi.com (without /v1).","ui.credentialGatewayKeyLabel":"Gateway API Key","ui.credentialGatewayHint":"The API key for that site. It is only sent to the site URL above to read quota, never stored or sent elsewhere.","error.subscription.tencent-not-configured":"Tencent Cloud SecretId/SecretKey not configured. Set TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY under Quota credentials in the plugin settings.","error.subscription.tencent-auth-failed":"Tencent Cloud SecretId/SecretKey is invalid or lacks read-only access. Check the key and grant TokenHub read-only permission.","error.subscription.tencent-unrecognized":"Tencent Token Plan returned an unrecognized quota format (the API may have changed); keeping the last data.","error.subscription.tencent-no-plan":"This Tencent Cloud account has no active Token Plan personal package, so there are no quota windows to show.","ui.credentialTencentIdLabel":"Tencent Cloud SecretId","ui.credentialTencentIdHint":"SecretId of your Tencent Cloud account or sub-user, used to query Token Plan personal package quota.","ui.credentialTencentSecretLabel":"Tencent Cloud SecretKey","ui.credentialTencentHint":"Sub-users need TokenHub read-only permission. The plan inference key cannot read quota; the control-plane API needs SecretId/SecretKey signing.","host.zhipu":"Zhipu {mapped}","host.zhipu.parseZaiQuota":"Zhipu {value}{value2}","error.subscription.zhipu-not-configured":"Zhipu API key is not configured. Set ZAI_API_KEY or ZAI_CODING_CN_API_KEY.","error.subscription.zhipu-auth-failed":"Zhipu API authentication failed: the key is expired or invalid.","error.subscription.zhipu-unrecognized":"Zhipu returned an unrecognized quota format (the API may have changed); the last known data is kept.","error.request.failed":"Request failed: {value} {msg}.","error.subscription.xiaomi-not-configured":"Xiaomi MiMo Token Plan credentials are not configured: {credName} or XIAOMI_API_KEY.","error.subscription.xiaomi-http":"Request failed: HTTP {value}.","error.subscription.minimax-not-configured":"MiniMax is not configured. Set MINIMAX_API_KEY or MINIMAX_CN_API_KEY. Token Plan queries require a Subscription Key; pay-as-you-go API keys are rejected by the server.","error.subscription.minimax-auth-failed":"MiniMax rejected the API key: Token Plan queries require a Subscription Key (generated on the Token Plan subscription page). Pay-as-you-go keys are rejected (status_code=1004 / HTTP 401).","error.subscription.minimax-unrecognized":"MiniMax returned an unrecognized quota format (the API may have changed); the last known data is kept.","error.subscription.alibaba-not-configured":"Alibaba Cloud AccessKey is not configured. Set ALIBABA_CLOUD_ACCESS_KEY_ID and ALIBABA_CLOUD_ACCESS_KEY_SECRET to query Token Plan quota.","error.subscription.alibaba-auth-failed":"Alibaba Cloud rejected the current AccessKey. Make sure it belongs to the Token Plan account, has both AliyunTokenPlanReadOnlyAccess and AliyunBSSReadOnlyAccess, and is assigned Subscription Package permission in the Bailian console's Account Management; personal-plan monthly percentages also need modelstudio:GenerateCLIAccessToken.","error.subscription.alibaba-no-subscription":"No readable Token Plan subscription was found under this Alibaba Cloud account. The individual plan quota must be purchased and active under the account this AccessKey belongs to.","error.subscription.alibaba-unrecognized":"Alibaba Cloud returned unrecognized Token Plan data; the last successful quota snapshot was kept.","error.subscription.kimi-not-configured":"Kimi Coding Plan credentials are not configured. Set KIMI_CODING_API_KEY or MOONSHOT_API_KEY.","error.subscription.kimi-auth-failed":"Kimi rejected the current API key. Make sure it is the dedicated key for the Kimi For Coding subscription.","error.subscription.kimi-unrecognized":"Kimi returned unrecognized quota data; the last successful quota snapshot was kept.","error.billing.together-not-configured":"Not configured: TOGETHER_API_KEY","host.actualMonthlyBillFromThe":"Actual monthly bill from the Together Usage API","error.billing.fireworks-not-configured":"Not configured: FIREWORKS_API_KEY","error.billing.fireworks-account":"Could not read account (account_id missing)","host.actualBillForThisPeriod":"Actual bill for this period (Fireworks Billing Summary)","host.actualUsageForThisPeriod":"Actual usage for this period (billingUsage fallback; no spend amount)","error.billing.aws-not-configured":"Not configured: AWS credentials (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY)","error.billing.aws-http":"Request failed: HTTP {status}. The token may lack ce:GetCostAndUsage permission","host.actualMonthlyBillFromAWS":"Actual monthly bill from AWS Cost Explorer (about 24 hours behind)","error.billing.cloudflare-not-configured":"Not configured: CLOUDFLARE_API_KEY (requires an account-level token with Billing read permission)","error.billing.cloudflare-account":"Not configured: CLOUDFLARE_ACCOUNT_ID","error.billing.cloudflare-http":"Request failed: HTTP {status}. The token requires Billing read permission","host.actualMonthlyUsageFromThe":"Actual monthly usage from the Cloudflare Billable Usage API (Alpha)","error.billing.huggingface-not-configured":"Not configured: HF_TOKEN (fine-grained tokens require Billing read permission)","host.actualMonthlyBillFromHF":"Actual monthly bill from the Hugging Face Billing API","error.billing.openai-not-configured":"Not configured: OPENAI_ADMIN_KEY (OpenAI's monthly spend can only be read with an Admin API key)","host.actualMonthlyBillFromOpenAI":"Actual spend this month from the OpenAI Costs API","ui.credentialOpenaiAdminLabel":"OpenAI Admin API key","ui.credentialOpenaiAdminHint":"An Admin key (sk-admin-…) created under Organization settings → Admin keys on the OpenAI platform. It's used to read this month's spend; a normal API key can't.","error.billing.anthropic-not-configured":"Not configured: ANTHROPIC_ADMIN_KEY (Anthropic's monthly spend can only be read with an Admin API key)","error.billing.xai-not-configured":"Not configured: XAI_MANAGEMENT_KEY (xAI balance and bills can only be read with a Management key)","error.billing.baseten-not-configured":"Not configured: BASETEN_API_KEY","error.billing.qiniu-not-configured":"Not configured: QINIU_API_KEY","host.actualMonthlyBillFromAnthropic":"Spend this month from the Anthropic Cost Report. It counts UTC days, and today is added once the day ends","host.xaiInvoiceAndPrepaid":"Amount due for the current billing period, from the xAI invoice preview","host.actualMonthlyBillFromBaseten":"Model APIs spend this month, from the Baseten usage summary","host.actualMonthlyBillFromQiniu":"Spend this month on Qiniu for this key, at list price before resource packs","ui.credentialAnthropicAdminLabel":"Anthropic Admin API key","ui.credentialAnthropicAdminHint":"An Admin key (sk-ant-admin01-…) created under Organization settings in the Claude Console. It reads this month's spend; normal and workspace keys can't. A personal account has to set up an organization first.","ui.credentialXaiManagementLabel":"xAI Management key","ui.credentialXaiManagementHint":"A Management key created under Settings → Management Keys in the Grok Console. It reads the prepaid balance and this period's bill; a normal inference key can't.","ui.credentialQoderPatLabel":"Qoder personal access token","ui.credentialQoderPatHint":"A Personal Access Token from Qoder account settings. International and China tokens are not interchangeable. A normal inference key cannot read plan usage.","ui.credentialQoderCnPatLabel":"Qoder CN personal access token","ui.credentialQoderCnPatHint":"A Personal Access Token from Qoder China account settings. It is only sent to openapi.qoder.com.cn and cannot be mixed with an international token.","ui.credentialXfyunCliLabel":"iFlytek CLI token","ui.credentialXfyunCliHint":"The token used by the official iFlytek Astron CLI login. It reads the account balance. A MaaS inference key cannot.","ui.billingCredentialSetupTitle":"Fill in {serviceName}'s {credential} under Plugin settings → Quota credentials; this month's spend refreshes automatically after saving","ui.billingCredentialSetupText":"{serviceName} needs a dedicated credential: {credential}. Add it under Plugin settings → Quota credentials to show this month's spend.","error.billing.request-failed":"Unexpected billing request failure","host.spendSummaryFileMissingArchived":"Spend summary file missing: archived amounts are not included in displayed totals. Details remain in usage-archive/ for manual recovery.","host.spendLedgerCouldNotBe":"Spend ledger could not be saved","host.usageLedgerBusy":"A response is still in progress. Clear billing records after it finishes.","error.ledger.clear-failed":"Billing records could not be fully cleared: {value}","error.ledger.snapshot-stale":"Could not save archived spend summaries: {value}","host.basedOnYourLastSessions":"Based on your last {count} sessions","host.estimatedFromSpendingOverThe":"Estimated from spending over the last {SPEND_DAYS} days","host.patchMustIncludeFieldsOr":"patch must include fields, colors, timeZones or customText","host.timeZonesMustBeAnObject":"timeZones must be an object","host.timeZoneMustBeAValid":"Time zone must be a valid IANA zone: {key}","host.customTextMustBeAString":"Custom text must be a string","host.customTextTooLong":"Custom text must not exceed 64 characters","host.quotaDisplayModeInvalid":"Subscription window percentage mode must be \"used\" or \"remaining\"","host.displayCurrencyInvalid":"Display currency must be auto, USD, CNY, EUR, GBP, JPY, HKD or KRW","host.infoDensityMustBeFullOrCompact":"Information display must be full or compact","host.fieldsMustBeAnObject":"fields must be an object","host.unknownFieldId":"Unknown field id: {key}","host.fieldVisibilityMustBeA":"Field visibility must be a boolean: {key}","host.colorsMustBeAnObject":"colors must be an object","host.colorMustBeAPreset":"Color must be a preset name or #RRGGBB: {key}","field.anchorGroup.label":"Provider and model","field.anchorGroup.note":"Shows the provider and model used in this conversation.","field.subServiceGroup.label":"Subscription service and model","field.subServiceGroup.note":"Shows the subscription service and current model or plan.","field.billingServiceGroup.label":"Billing service and model","field.billingServiceGroup.note":"Shows the billing service and current model.","field.customText.label":"Custom text","field.customText.note":"Shows custom text for a note or signature.","field.mainTime.label":"Main time","field.mainTime.note":"Shows the main time zone; adjust zone in Time and date.","field.worldTime.label":"World time","field.worldTime.note":"Shows another time zone.","field.sessionCost.label":"Session spend","field.sessionCost.note":"Shows actual spend for this session, including subagents.","field.todaySpend.label":"Today's spend","field.todaySpend.note":"Shows today's total spend for the current provider account, Beijing time. Usage from before the plugin started recording is not included.","field.last30dSpend.label":"Last 30 days","field.last30dSpend.note":"Shows spend over the last 30 days. Added as an extra column on wide screens; hidden at phone widths.","field.balance.note":"Shows the account balance; a low balance is highlighted in red.","field.period.label":"Current period","field.period.note":"For peak-valley pricing providers, shows whether the current period is peak or off-peak.","field.countdown.label":"Next price change","field.countdown.note":"Shows the time until the next peak / off-peak price change.","field.expiry.label":"Subscription expiry","field.expiry.note":"Shown when the provider returns an expiry date.","field.subWindow5h.label":"5-hour quota","field.subWindow5h.note":"Shows the remaining rolling 5-hour quota.","field.subWindowWeek.label":"Weekly quota","field.subWindowWeek.note":"Shows the remaining weekly quota.","field.subWindowMonth.label":"Monthly quota","field.subWindowMonth.note":"Shows the remaining monthly quota.","field.resetCountdown.label":"Quota reset","field.resetCountdown.note":"Shows the time remaining until the current quota resets.","field.subBalance.label":"Available balance or credits","field.subBalance.note":"Shows available balance for pay-as-you-go accounts, or remaining credits when a subscription has no visible quota window.","field.billingSpend.label":"Monthly usage","field.billingSpend.note":"Shows actual usage or spend for the current billing period.","field.budget.label":"Budget status","field.budget.note":"Shown when the provider reports a budget percentage.","field.freeQuota.label":"Free quota","field.freeQuota.note":"Shown when the provider offers a free allowance, with the remaining amount and reset time.","field.nativeActivity.label":"Session stats","field.nativeActivity.note":"Shows Harness’s native session-stats button (turns, steps, output speed). Click it for details; shown only in Full mode.","field.nativeUsage.label":"Usage","field.nativeUsage.note":"Shows Harness’s native usage button (token total, cache hit). Click it for details; shown only in Full mode.","field.turnsSteps.label":"Turns and steps","field.turnsSteps.note":"Shows turns and steps in this session.","field.llmTime.label":"Model time","field.llmTime.note":"Shows total model inference time.","field.toolTime.label":"Tool time","field.toolTime.note":"Shows total tool execution time.","field.avgTTFT.label":"Average time to first token","field.avgTTFT.note":"Shows the average time to first token across model steps in this session.","field.outputSpeed.label":"Output speed","field.outputSpeed.note":"Shows average output speed for usage-reporting model steps in this session (tok/s).","field.cacheHit.note":"Shows the prompt cache hit rate.","field.tokensIO.label":"Input / output tokens","field.tokensIO.note":"Shows this session’s total input / output tokens.","field.contextUsage.label":"Context usage","field.contextUsage.note":"Shows context usage; a fuller ring means less writable space remains.","ui.contextAria":"{percent} of context used","ui.contextUsed":"Context used","ui.contextSystem":"System prompt","ui.contextTools":"Tool definitions","ui.contextMessages":"Conversation messages","ui.contextFigures":"~{used} / {window}","number.thousand":"{value}K","number.million":"{value}M","group.native":"Native information","group.plugin":"Plugin information","group.notice":"Notices","group.native.desc":"Fields the DSH bar already had. They live in the native stats row, which only Full mode shows.","group.native.desc.pills":"Harness’s two native buttons. Show or hide each one; click a button for details. They appear only in Full mode.","group.plugin.desc":"Fields this plugin adds, the adopted context ring included. They live in the main row, shown in both modes.","section.identity.label":"Provider and model","section.identity.desc":"Shown whatever you pay with: which service and model this conversation runs on.","section.subscription.label":"Subscription: monthly plan, quota included","section.subscription.desc":"A plan like ChatGPT only fills the items below: quota windows, quota reset, expiry date and available balance.","section.balance.label":"Prepaid balance: top up, then usage is deducted","section.balance.desc":"These providers only fill the items below: balance, session spend, current period and next price change.","section.billing.label":"Billed usage: use first, invoiced monthly","section.billing.desc":"These providers only fill the items below: this month's usage, budget and free allowance.","section.common.label":"General items","section.common.desc":"Nothing to do with billing, useful on any provider: custom text, clocks, context usage.","ui.listSeparator":", ","ui.sentenceEnd":".","ui.fieldErrorPrefix":"\"{label}\": ","ui.turnCount":"{count} turn","ui.turnCountPlural":"{count} turns","ui.stepCount":"{count} step","ui.stepCountPlural":"{count} steps","ui.mainTimeZone":"Main time zone","ui.worldTimeZone":"World time zone","ui.customTextTitle":"Custom text","ui.customTextPlaceholder":"Enter text (up to 64 characters)","ui.searchPlaceholder":"Search by name or description…","ui.searchFieldsLabel":"Search visible content","ui.searchResultCount":"{count} found","ui.enabledFieldsCount":"{count} enabled","ui.noSearchResults":"No matching settings found","ui.mainTime":"Main time","ui.worldTime":"World time","ui.customText":"Custom text","language.title":"Language","language.description":"Follow DSH or choose a language for this plugin in this browser.","language.auto":"Follow DSH","language.saveFailed":"Could not save the language preference. Allow local storage and try again."},"ja":{"meta.title":"下部情報バー","meta.description":"入力欄の下に現在のモデル、残高、利用料金を表示します。","ui.requestTimedOut":"リクエストがタイムアウトしました","ui.requestCanceled":"リクエストがキャンセルされました","ui.couldNotParseResponse":"応答を解析できませんでした","ui.rpcFailed":"RPC に失敗しました","ui.refreshFailed":"更新に失敗しました","color.red":"赤","color.green":"緑","color.blue":"青","color.purple":"紫","color.orange":"オレンジ","color.neutral":"ニュートラル","ui.pleaseTryAgainLater":"しばらくしてから再試行してください","ui.restoreDefaultColor":"既定の色に戻す","ui.infoBarSettings":"情報バー","ui.settingsAreTemporarilyUnavailable":"設定を一時的に利用できません","ui.loadingInfoBarSettings":"設定を読み込み中…","ui.couldNotLoadInfoBar":"情報バーの設定を読み込めませんでした：","ui.changesAppliedButCouldNot":"適用しましたが、ローカルに保存できませんでした：","ui.unknownReason":"原因不明","ui.couldNotSave":"{errorPrefix}保存できませんでした：{value}","ui.color":"「{value}」の色：","ui.hasAnInvalidColorEnter":"「{value}」の色が無効です。#RRGGBB 形式で入力してください（例：#0044CC）。","ui.defaultColorsRestored":"既定の色に戻しました","ui.defaultLabelsRestored":"既定の表示に戻しました","ui.couldNotReset":"リセットできませんでした：{value}","ui.show":"{label}を表示","ui.clickToHide":"クリックして非表示","ui.clickToShow":"クリックして表示","ui.presetColor":"{label}のプリセット色","ui.customColor":"{label}のカスタム色","ui.customColorOpenColorPicker":"カスタム色（カラーピッカーを開く）","ui.customColorItem":"カスタム…","ui.colorSwatchLabel":"{label}の色","ui.hexColor":"{label}の16進数カラーコード","ui.expand":"展開","ui.collapse":"折りたたむ","ui.saving":"保存中…","ui.processing":"処理中…","ui.visibleFields":"表示する情報","ui.visibleFieldsDesc":"情報バーの各項目の表示切り替えと配色はここにあります。グループごとに折りたたんで管理します。","ui.preview":"プレビュー","ui.densityTitle":"表示密度","ui.densityDesc":"列数とパネル情報量が連動","ui.densityHint":"標準はアカウント・セッション・コンテキスト、最小はアカウントとコンテキストのみ。","ui.appearance":"外観","ui.advancedDesc":"カスタムテキスト、言語、タイムゾーン、ネイティブボタン","ui.infoDetails":"詳細","ui.account":"アカウント","ui.refresh":"更新","ui.advanced":"詳細","ui.colors":"色","ui.presetMinimal":"最小","ui.presetStandard":"標準","ui.presetFull":"すべて","ui.percent":"割合","number.compactK":"K","number.compactM":"M","number.compactB":"B","number.compactWan":"万","number.compactYi":"億","ui.timeDateTitle":"時刻と日付","ui.timeDateDesc":"メイン時刻と世界時刻のタイムゾーン。","ui.customTextSectionDesc":"情報バーにカスタムテキストを1行表示します。","ui.resetConfirmTitle":"情報バーの設定をリセット","ui.resetConfirmDescFields":"すべての表示設定を既定値に戻します。カスタム色は変更されず、すぐに適用されます。","ui.resetConfirmDescColors":"すべてのカスタム色を消去し、既定の色に戻します。項目の表示スイッチは変更されません。情報バーにすぐに適用されます。","ui.resetConfirmAcknowledge":"このリセットは取り消せないことを理解しています","ui.resetConfirmCancel":"キャンセル","ui.resetConfirmConfirm":"リセット","ui.resetLabels":"表示を元に戻す","ui.resetColors":"色を元に戻す","ui.resetRowTitle":"既定値に戻す","ui.resetRowDesc":"表示項目または色を既定値に戻します。","ui.customTextCount":"{value}/64 文字","ui.couldNotDisplayInfoBar":"情報バーの設定を表示できませんでした：{value}","ui.dataAndBilling":"請求データ","ui.dataAndBillingDesc":"このプラグインが保存した使用量と利用料金の記録を書き出すか、消去します。","ui.exportBillingRecords":"請求記録を書き出す","ui.exportBillingRecordsDesc":"記録を CSV または JSON ファイルとして書き出します。","ui.exportBillingCsv":"CSV を書き出す","ui.exportBillingJson":"JSON を書き出す","ui.clearBillingRecords":"請求記録を消去","ui.clearBillingRecordsDesc":"この操作は取り消せません。","ui.clearBillingRecordsConfirm":"このプラグインが保存した請求記録をすべて消去しますか？先に書き出してください。この操作は取り消せませんが、設定とログイン情報は変更されません。","ui.exportedBillingRecords":"請求記録 {count} 件を書き出しました（{format}）","ui.exportDownloadStarted":"{count} 件の請求記録をダウンロードしています（{format}）。","ui.noBillingRecordsToExport":"書き出せる請求記録はありません。","ui.exportFailed":"書き出しに失敗しました：{value}","ui.exportIncomplete":"一部の過去の請求記録を読み込めませんでした：{value}。何も書き出していません。しばらくしてから再試行してください。","ui.clearFailed":"請求記録を消去できませんでした：{value}","ui.clearFailedWithoutDetails":"請求記録をすべて消去できませんでした","ui.clearedBillingRecords":"請求記録 {count} 件を消去しました","ui.clearCanceled":"キャンセルしました","ui.exportNotSupported":"この環境ではファイルのダウンロードを利用できません。","ui.weekly":"週間","ui.monthly":"月間","ui.window":"期間","ui.quotaDisplayUsed":"使用済み","ui.quotaDisplayRemaining":"残り","ui.quotaDisplayModeTitle":"サブスクリプション期間の割合","ui.displayCurrencyTitle":"表示通貨","ui.displayCurrencyDesc":"自動：請求通貨で表示します。通貨を選ぶと、内蔵のおおよそのレートで換算して表示します（リアルタイムではありません）。換算された金額の前には ~ が付きます。","ui.displayCurrencyAuto":"自動（請求通貨）","ui.pricingCatalogTitle":"価格表","ui.pricingCatalogVerified":"最終確認 {time}","ui.pricingCatalogBuiltin":"内蔵の価格は {date} に確認済み","ui.pricingCatalogStale":"価格表の最終確認は {time} で、7 日以上未確認です。参考程度にお使いください","ui.pricingCatalogHolidaysExpired":"祝日表は {year} 年までです。その年の祝日の平日はピーク料金で計算される場合があります","ui.quotaDisplayModeDesc":"サブスクリプション枠を残りまたは使用済みで表示します。残りが 20% 未満になると、表示方式にかかわらず警告します。","ui.windowUsedRemaining":"{label}枠：使用済み {usedPercent}%（残り {value}%）","ui.windowUsedRemainingResets":"{label}枠：使用済み {usedPercent}%（残り {value}%） · リセット {value4}","ui.minimax":"MiniMax","ui.supportsImageInput":"画像入力に対応しています。","ui.vision":"画像認識","ui.unknown":"不明","ui.unknownModel":"不明なモデル","ui.modelSelectionPending":"現在のモデルを読み取り中","ui.modelCapabilityPending":"画像入力への対応を確認中","ui.pluginVersion":"\nプラグインのバージョン：{current}","ui.provider":"プロバイダー：{provLabel} {modelLabel}\n","ui.pricingPeakOffPeakBeijing":"料金：ピーク／オフピーク（北京時間。平日のピークは 09:00–12:00 と 14:00–18:00。週末と中国の祝日はオフピーク）","ui.pricingFixed":"料金：固定","ui.pricingNotListedUsingDefaults":"料金：未登録のため利用料金を計算しません","ui.zhipu":"Zhipu","ui.xiaomiMiMo":"Xiaomi MiMo","ui.commandCode":"Command Code","ui.qwenTokenPlan":"Qwen Token Plan","ui.kimiCoding":"Kimi Coding","ui.subscription":"サブスクリプション","ui.noSubscriptionFound":"このアカウントには読み取れる {serviceName} のサブスクリプション枠がありません。サブスクリプションが購入済みで有効か確認してください。","ui.cloudBilling":"クラウド請求","ui.plan":"\nプラン：{plan}","ui.expiresLocalTime":"\n有効期限：{value}（現地時刻）","ui.subscriptionServiceModel":"サブスクリプションサービス：{serviceName}\nモデル：{rawModelLabel}{planLine}{expiryLine}{versionLine}","ui.balanceLookupIsNotYet":"このプロバイダーの残高はまだ取得できません。","ui.notSupported":"未対応","ui.accountDataUnavailable":"公開アカウントデータなし","ui.accountDataUnavailableDetail":"このプロバイダーはモデルの識別とローカルでの使用量記録に対応していますが、プラグインが安全に読み取れる公開の残高・利用枠取得先がありません。","ui.notConfigured":"未設定：","ui.notConfiguredConfigureItIn":"{credName} が未設定です。「設定 → モデル」で設定してください。","ui.notConfiguredSettingsModels":"{credName} が未設定です。「設定 → モデル」で追加してください。","ui.accountSignedOut":"アカウントからログアウトしています","ui.accountSignedOutHow":"DSH の「設定 → アカウント」で DeepSeek アカウントにログインすると、ここに残高が表示されます。","ui.balance":"残高：{symbol}{value}","ui.balanceDetailToppedUp":"チャージ残高：{symbol}{value}","ui.balanceDetailGranted":"付与残高：{symbol}{value}","ui.balance.pushBalanceGroups":"残高","ui.low":"少ない","ui.balanceIsTemporarilyUnavailableShowing":"残高を一時的に取得できません。前回のデータを表示し、自動的に再試行します。","ui.couldNotLoadBalanceCheck":"残高を取得できませんでした。接続と API キーを確認してください。","ui.balanceUnavailable":"残高を取得できません","ui.beijingTime":"北京時間：","ui.peakPrice":"ピーク料金","ui.offPeakPrice":"オフピーク料金","ui.input":"：入力 ¥","ui.mCachedInput":"/M · キャッシュ入力 ¥","ui.mOutput":"/M · 出力 ¥","ui.beijingTimeSwitchesTo":"北京時間：{atLabel} に切り替え：","ui.until":"切り替えまで ","ui.offPeak":"オフピーク","ui.peak":"ピーク","ui.today":"今日 {symbol}{value}","ui.lastDays":"過去30日 {symbol}{value}","ui.allTime":"全期間 {symbol}{value}","ui.sessionIncludingSubagents":"このセッション {costTxt}（サブエージェントを含む）{value}","ui.session":"セッション","ui.thisChat":"このチャット","ui.sessionCostSince":"{time} 以降を集計。プラグイン有効化前の使用量は含まれません。","ui.spendIsTemporarilyUnavailableChat":"利用料金を一時的に取得できません。チャットには影響しません。","ui.spendUnavailable":"利用料金を取得できません","ui.noSignInCredentialsFound":"{serviceName} のログイン情報が見つかりません。再認証してください。","ui.credentialsHaveExpiredPleaseReauthorize":"{serviceName} の認証情報の有効期限が切れています。再認証してください。","ui.deniedAccessReauthorizeOrTry":"{serviceName} がアクセスを拒否しました。再認証するか、しばらくしてから再試行してください。","ui.rateLimitReachedPleaseTry":"{serviceName} のリクエスト上限に達しました。しばらくしてから再試行してください。","ui.timedOutCheckYourConnection":"{serviceName} がタイムアウトしました。接続を確認して再試行してください。","ui.returnedAnUnrecognizedResponsePlease":"{serviceName} から認識できない応答が返されました。しばらくしてから再試行してください。","ui.isTemporarilyUnavailableCheckYour":"{serviceName} を一時的に利用できません。接続を確認して再試行してください。","ui.subscriptionExpiresLocalTime":"サブスクリプションの有効期限：{value}（現地時刻）","ui.expires":"有効期限","ui.subscriptionSource":"サブスクリプション取得元：{value}（","ui.prepaidBalance":"利用可能残高","ui.billingPrepaidBalance":"プリペイド残高：{value}","ui.availableBalanceLabel":"利用可能残高","ui.remainingCredits":"残りクレジット","ui.availableBalance":"利用可能残高：{balTxt}","ui.availableCredits":"残りクレジット：{value}","ui.tokenPassRemaining":"Token Pass 残り：{value}","ui.subscriptionSource.titleLines":"サブスクリプション取得元：{value}","ui.windowRemainingUsed":"{label}枠：残り {value}%（使用済み {usedPercent}%）","ui.resetsResetsIn":" · リセット {value} · リセットまで {value2}","ui.windowRemainingUsedResets":"{label}枠：残り {value}%（使用済み {usedPercent}%） · リセット {value4}","ui.resetsIn":"リセットまで","ui.configureItInSettingsModels":"。「設定 → モデル」で設定してください。","ui.deniedAccessTheTokenMay":"{serviceName} がアクセスを拒否しました。トークンに請求データの読み取り権限がない可能性があります。","ui.billingIsTemporarilyUnavailableCheck":"{serviceName} の請求データを一時的に取得できません。接続と権限を確認して再試行してください。","ui.billingSource":"請求取得元：{value}","ui.thisMonthSSpend":"今月の利用料金：{symbol}{value}","ui.budgetUsed":"予算使用率：{value}%","ui.dailyFreeQuotaRemaining":"1日の無料枠の残り：{value}","ui.thisMonth":"今月","ui.thisMonthSUsage":"今月の使用量","ui.budget":"予算","ui.free":"無料","ui.resetsIn.pushBillingGroups":"{value} · リセットまで {value2}","ui.billingServiceModel":"請求サービス：{serviceName}\nモデル：{modelLabel}{versionLine}","ui.pricing":"料金","ui.spend":"利用料金","ui.mode":"モード","ui.subscriptionQuota":"サブスクリプション枠","ui.billing":"請求","ui.temporarilyUnavailableKeepingTheLast":"：一時的に取得できません。前回のデータを保持し、自動的に再試行します。","ui.spendJournalSavedButThe":"利用料金のログは保存しましたが、閲覧用の台帳は未更新です：","ui.thisSpendRecordWasNot":"この利用料金の記録は保存されておらず、合計に加算されません：","ui.ledgerUpdatePending":"台帳の更新待ち","ui.spendNotSaved":"利用料金が未保存","ui.versionAndUpdateTitle":"バージョンと更新","ui.versionAndUpdateDesc":"更新ではプラグイン自身のファイルだけを置き換えます。請求記録と設定は変更しません。","ui.versionUnavailable":"実行中の DSH はこのバージョンのプラグインをまだ読み込んでいないため、ここにはこの行だけが表示されます。DSH を再起動すると、実行中のバージョン、更新方式、確認ボタンが表示されます。","ui.versionRunning":"実行中のバージョン {version}","ui.versionLatest":"最新バージョン {version}","ui.versionLastCheck":"最終確認 {time}","ui.versionUnknown":"不明","ui.timeJustNow":"たった今","ui.timeMinutesAgo":"{n} 分前","ui.timeHoursAgo":"{n} 時間前","ui.timeDaysAgo":"{n} 日前","ui.autoUpdateTitle":"更新方式","ui.updateModeAutoDesc":"DSH の起動時に確認してインストールします。使用中に手動で確認した場合は、インストール前に確認します。","ui.updateModeManualDesc":"起動時にはインストールしません。使用中に手動で確認した場合は、インストール前に確認します。","ui.updateModeAuto":"自動更新","ui.updateModeManual":"手動更新","ui.updateConfirm":"バージョン {version} が利用可能です。今すぐプラグインを更新しますか？適用するには DSH を再起動してください。","ui.updateConfirmTitle":"新しいバージョンをインストールしますか？","ui.updateConfirmAcknowledge":"上記の内容を理解しました","ui.updateConfirmCancel":"キャンセル","ui.updateConfirmConfirm":"実行する","ui.updateCheckNow":"今すぐ確認","ui.updateChecking":"確認中…","ui.updateInstallNow":"{version} に更新","ui.updateInstalling":"{version} に更新中…","ui.updateAvailableNow":"バージョン {version} の準備ができました。今すぐ更新できます。","ui.updateRollbackFailed":"利用できるバックアップがないため、元のバージョンに戻せませんでした。プラグインページでアンインストールしてから再インストールしてください。","ui.updateHostOutdated":"この操作は実行されませんでした。実行中の DSH に古い更新処理が残っています。DSH を再起動するとボタンが使えるようになります。","ui.updateUpToDate":"最新です。","ui.updateDisabled":"この環境では自動更新を利用できません","ui.updateDisabledWhy":"自動更新には DSH のプラグインディレクトリへのインストールが必要です。このコピーはソースコードまたはリンクから導入されているため、元の更新コマンドを使ってください。","ui.updatePendingRestart":"{version} に更新しました。有効にするには DSH を再起動してください。","ui.updateFailed":"前回の更新に失敗しました","ui.updateFallbackWhy":"新しいバージョンに問題がある場合は、前のバージョンに戻せます。","ui.updateHoldWhy":"このバージョンの更新を保留したため、自動ではインストールされません。","ui.updateErrorIncompleteDownload":"ダウンロードが不完全でした（接続が切れました）。今回の更新は中止し、現在のバージョンは変更していません。","ui.updateErrorIntegrityMismatch":"更新パッケージが安全性チェックに合格しなかったため、更新を中止しました。現在のバージョンは変更していません。","ui.updateErrorDownloadFailed":"更新サーバーに接続できませんでした。しばらくしてから再試行してください。","ui.updateErrorTooLarge":"更新パッケージが異常に大きいため、更新を中止しました。","ui.updateErrorPayloadMismatch":"更新パッケージの内容とバージョン番号が一致しないため、更新を中止しました。","ui.updateErrorPayloadUnsafe":"更新パッケージに想定外のファイルパスが含まれていたため、更新を中止しました。","ui.updateErrorCheckFailed":"バージョンの確認に失敗しました。ネットワークの問題の可能性があります。","ui.updateErrorUnknown":"更新に失敗しました。詳しくは更新ログを確認してください。","ui.updateRollback":"前のバージョンに戻す","ui.updateRolledBack":"前のバージョン {version} に戻しました。","ui.updateDowngradePending":"ディスク上のバージョン {version} は実行中の {running} より古いです。DSH を再起動すると {version} に戻ります。","ui.updateHeld":"バージョン {version} は保留中のため、自動ではインストールされません。","ui.updateAllowHeld":"{version} への更新を許可","ui.updateRestartBadge":"再起動して適用","ui.updateFailedBadge":"更新失敗","ui.whatsNewMany":"新機能 {count} 件","ui.whatsNewDismiss":"閉じる","ui.whatsNewRecord":"更新履歴","ui.whatsNewPending":"{version} の新機能","ui.whatsNewFullLog":"GitHub の全履歴","ui.credentialsTitle":"枠の認証情報","ui.credentialCardCrashed":"枠の認証情報セクションの表示に失敗しました。他の設定は影響を受けません。ページを再読み込みするか DSH を再起動すると復旧します。","ui.credentialGuide":"ここには枠の照会に追加の認証情報が必要なサービスプロバイダーだけが表示されます。モデルの API キーは DSH 設定 → モデル で登録してください。","ui.credentialSummaryBound":"{count} 個のサービスプロバイダーを設定済み（{names}）","ui.credentialSummaryNone":"設定済みの枠の認証情報が見つかりません","ui.credentialOthers":"その他のサービスプロバイダー（{count}）","ui.credentialBoundGroup":"設定済み（{count}）","ui.credentialNoneBound":"設定済みのサービスプロバイダーが検出されませんでした。「その他のサービスプロバイダー」を展開して追加できます。","ui.quotaCredentialSetupTitle":"プラグイン設定 → 枠の認証情報 で {serviceName} の {credential} を入力すると、保存後に自動で更新されます","ui.quotaCredentialSetupText":"このプロバイダーには専用の額度認証情報が必要です：{credential}。プラグイン設定 → 枠の認証情報 から入力すると額度が表示されます","ui.credentialsDesc":"専用の読み取り専用認証情報が必要なサービスプロバイダーはここで入力します。値は DSH の認証情報（ローカルの .credentials.yaml、権限 0600）に保存され、プラグイン設定には書き込まれません。","ui.credentialAlibabaIdLabel":"Alibaba Cloud AccessKey ID","ui.credentialAlibabaIdHint":"Alibaba Cloud アカウントまたは RAM ユーザーの AccessKey ID（Token Plan の枠照会用）。","ui.credentialAlibabaSecretLabel":"Alibaba Cloud AccessKey Secret","ui.credentialAlibabaHint":"RAM ユーザーには AliyunTokenPlanReadOnlyAccess と AliyunBSSReadOnlyAccess の両方を付与し、百炼コンソールの「アカウント管理」でそのユーザーにサブスクリプションパッケージ権限を割り当ててください。個人版の月次パーセンテージには modelstudio:GenerateCLIAccessToken も必要です。推論プランのキー（sk-sp-…）では枠を取得できません。","ui.credentialKimiKeyLabel":"Kimi API Key","ui.credentialKimiHint":"KIMI_API_KEY は Kimi For Coding の枠照会専用です。Kimi モデルのログインは引き続き DSH 設定 → モデルで行います。","ui.credentialKimiLoginReused":"DSH のログイン状態を利用中です（キーは不要）","ui.credentialGenericLabel":"{provider} · {ref}","ui.credentialGenericHint":"このサービスプロバイダーのキーを入力します。空欄の場合は DSH 設定にある同名のキーを使います。","ui.credentialConfigured":"設定済み（{source}）","ui.credentialNotConfigured":"未設定","ui.credentialSourceFile":"ローカルの認証情報ファイル","ui.credentialSourceEnv":"環境変数","ui.credentialSourceOther":"その他のソース","ui.credentialSourceProjectEnv":"プロジェクトの .env ファイル","ui.credentialSourceUserEnv":"ユーザーの .env ファイル","ui.credentialPlaceholder":"貼り付けて保存を押す","ui.credentialSave":"保存","ui.credentialClear":"クリア","ui.credentialSaved":"保存しました。情報バーはすぐに更新されます。","ui.credentialCleared":"クリアしました","ui.credentialInvalidValue":"形式が正しくありません。スペースや改行を含めないでください。","ui.credentialWriteFailed":"保存に失敗しました。しばらくしてから再試行してください。","ui.credentialWriteUnsupported":"このホストではここに認証情報を書き込めません。同じ名前の環境変数で設定してください。","ui.credentialStorageHint":"認証情報は DSH の認証情報ストア（ローカルの .credentials.yaml、パーミッション 0600）にのみ書き込まれます。プラグイン設定ファイルには書き込まず、保存済みの値も表示しません。","ui.credentialFootnote":"残高やクラウド請求のサービスプロバイダーのキーは DSH 設定 → モデル で設定され、このプラグインはそのまま利用します。Codex などローカルのログインを読むプロバイダーもここに入力する必要はありません。","ui.tools":"ツール","ui.avgTTFT":"平均 TTFT","ui.cacheHit":"キャッシュヒット","ui.cacheHitScope":"トークン単位：ヒット {hit} / ミス {miss}（ヒット率 {percent}%）。\n対象：このセッションのメイン Agent のみ。サブエージェントは含みません。","ui.tokenScope":"入力／出力は、このセッションのメイン Agent の分だけを累計します（サブエージェントを除く）。セッションの利用料金にはサブエージェントを含みます。","ui.spendPartlyUnpriced":"一部の呼び出しに登録済みの料金がありません（他のモデルの料金で代用しません）。実際の利用料金は表示額より高くなります。","ui.input.BottomInfoBar":"入力","ui.output":"出力","ui.savingView":"表示を保存中…","ui.clickToSwitchFullCompact":"クリックして完全表示／コンパクト表示を切り替え","ui.pressEnterOrSpaceFor":"Enter または Space を押すとコンパクト表示になります。","ui.pressEnterOrSpaceFor.BottomInfoBar":"Enter または Space を押すと完全表示になります。","host.hour":"5時間","host.unknownProvider":"不明なプロバイダー","error.subscription.request-failed":"サブスクリプション枠のリクエストで予期しないエラーが発生しました","host.settingsFileCouldNotBe":"設定ファイルを保存できませんでした","error.settings.save-failed":"settings.json を保存できませんでした：{value}","error.balance.credentials":"認証情報を読み取れませんでした","error.balance.not-configured":"未設定：{credential}","error.balance.account-signed-out":"内蔵アカウントからログアウトしています","error.balance.account-unavailable":"このホストには内蔵アカウントサービスがありません","error.balance.account-request-failed":"内蔵アカウントの残高を取得できませんでした","error.request.http":"リクエストに失敗しました：HTTP {status}。","error.request.parse":"想定外の応答形式","error.subscription.not-connected":"ChatGPT サブスクリプションが接続されていません。~/.codex/auth.json に認証情報が見つかりません。dsh-chatgpt-sub をインストールしてログインしてください。","error.subscription.credentials-missing":"ChatGPT サブスクリプションの認証情報に id_token がありません。dsh-chatgpt-sub をインストールして再認証してください。","error.subscription.app-auth-denied":"ChatGPT のクォータ照会が拒否されました。DSH App のアカウントページで再認証してください。","error.subscription.app-auth-expired":"ChatGPT の認証の有効期限が切れました。DSH App のアカウントページで再認証してください。","error.subscription.app-auth-network":"ChatGPT のクォータサービスに接続できません。ネットワークを確認して再試行してください。","error.subscription.app-auth-not-signed-in":"ChatGPT にまだサインインしていません。DSH App のアカウントページで認証してから更新してください。","error.subscription.app-auth-rate-limited":"ChatGPT のクォータ照会が頻繁すぎます。しばらくしてから再試行してください。","error.subscription.app-auth-unavailable":"ChatGPT のクォータサービスから有効なデータが返りませんでした。しばらくしてから再試行してください。","error.subscription.app-auth-unsupported":"この DSH バージョンは ChatGPT のクォータ照会に対応していません。DSH App を更新してください。","error.subscription.opencode-not-configured":"OpenCode Go が未設定です。OPENCODE_GO_API_KEY を設定するか、opencode auth.json を使用してください。","error.subscription.commandcode-not-configured":"Command Code が未設定です。COMMAND_CODE_API_KEY、CMD_API_KEY を設定するか、Command Code CLI でログインしてください。","error.subscription.commandcode-auth-failed":"Command Code が認証情報を拒否しました。再度ログインするか、API キーを更新してください。","error.subscription.commandcode-unrecognized":"Command Code から認識できない利用枠の形式が返されました。前回のデータを保持しています。","error.subscription.openkodo-not-configured":"OpenKodo が未設定です。DSH の設定 → モデル で OPENKODO_API_KEY を設定してください","error.subscription.openkodo-auth-failed":"OpenKodo の API キーが無効です。API キーを更新してください","error.subscription.openkodo-unrecognized":"OpenKodo から認識できないクォータ形式が返されました（API が変更された可能性があります）。前回のデータを保持しています","error.subscription.openkodo-no-plan":"この OpenKodo アカウントには有効なプランがないため、表示できるクォータウィンドウがありません","error.subscription.volcengine-not-configured":"Volcengine Ark の AK/SK が未設定です。プラグイン設定 → クォータ認証情報に VOLC_ACCESS_KEY / VOLC_SECRET_KEY を入力してください","error.subscription.volcengine-auth-failed":"Volcengine Ark の AK/SK が無効か、読み取り権限がありません。AccessKey を確認し ArkReadOnlyAccess を付与してください","error.subscription.volcengine-unrecognized":"Volcengine Ark が認識できないクォータ形式を返しました（API が変更された可能性）。前回のデータを保持しています","error.subscription.volcengine-no-plan":"この Volcengine Ark アカウントには有効な Agent Plan / Coding Plan がないため、表示できるクォータウィンドウがありません","ui.credentialVolcengineIdLabel":"Volcengine AccessKey ID","ui.credentialVolcengineIdHint":"Ark プランのクォータ照会に使う Volcengine アカウントまたは IAM サブユーザーの AccessKey ID。","ui.credentialVolcengineSecretLabel":"Volcengine AccessKey Secret","ui.credentialVolcengineHint":"サブユーザーには ArkReadOnlyAccess ポリシーが必要です。プランの推論キーはクォータを読めず、制御面 API には AK/SK 署名が必要です。","error.subscription.clinepass-not-configured":"ClinePass が未設定です。DSH 設定 → モデルで CLINE_API_KEY を設定してください","error.subscription.clinepass-auth-failed":"ClinePass API キーが無効です。更新してください","error.subscription.clinepass-unrecognized":"ClinePass が認識できないクォータ形式を返しました（API が変更された可能性）。前回のデータを保持しています","error.subscription.clinepass-no-plan":"この ClinePass アカウントには有効なプランがないため、表示できるクォータウィンドウがありません","error.subscription.stepfun-plan-not-configured":"StepFun Step Plan が未設定です。DSH 設定 → モデルで STEP_PLAN_API_KEY を設定してください","error.subscription.stepfun-plan-auth-failed":"StepFun Step Plan API キーが無効です。更新してください","error.subscription.stepfun-plan-unrecognized":"StepFun Step Plan が認識できないクォータ形式を返しました（API が変更された可能性）。前回のデータを保持しています","error.subscription.stepfun-plan-no-plan":"この StepFun アカウントには有効な Step Plan がないため、表示できるクォータウィンドウがありません","error.subscription.provider-no-key":"{provider} が未設定です。{credential} を設定してください","error.subscription.provider-auth":"{provider} の認証情報が無効か権限がありません。{credential} を確認してください","error.subscription.provider-unrecognized":"{provider} が認識できないクォータ形式を返しました（API が変更された可能性があります）。前回のデータを保持しています","error.subscription.provider-no-plan":"この {provider} アカウントには有効なプランがないため、表示できるクォータウィンドウがありません","ui.credentialZenmuxLabel":"ZenMux 管理 API キー","ui.credentialZenmuxHint":"ZenMux コンソールで作成した Management API Key。サブスクリプションのクォータ取得に使います。通常の推論キーでは取得できません。","ui.credentialGatewayUrlLabel":"ゲートウェイサイト URL","ui.credentialGatewayUrlHint":"New API / One API / Sub2API サイトの URL。例: https://www.packyapi.com（/v1 は付けない）。","ui.credentialGatewayKeyLabel":"ゲートウェイ API Key","ui.credentialGatewayHint":"そのサイトの API キー。クォータ取得のため上記 URL にのみ送信され、保存も他への送信もされません。","error.subscription.tencent-not-configured":"Tencent Cloud の SecretId/SecretKey が未設定です。プラグイン設定 → クォータ認証情報で TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY を設定してください","error.subscription.tencent-auth-failed":"Tencent Cloud の SecretId/SecretKey が無効か、読み取り権限がありません。キーを確認し、TokenHub の読み取り権限を付与してください","error.subscription.tencent-unrecognized":"Tencent Token Plan が認識できないクォータ形式を返しました（API が変更された可能性があります）。前回のデータを保持しています","error.subscription.tencent-no-plan":"この Tencent Cloud アカウントには有効な Token Plan 個人版パッケージがないため、表示できるクォータウィンドウがありません","ui.credentialTencentIdLabel":"Tencent Cloud SecretId","ui.credentialTencentIdHint":"Token Plan 個人版パッケージのクォータ照会に使う、Tencent Cloud アカウントまたはサブユーザーの SecretId。","ui.credentialTencentSecretLabel":"Tencent Cloud SecretKey","ui.credentialTencentHint":"サブユーザーには TokenHub の読み取り権限が必要です。プランの推論 Key ではクォータを照会できないため、SecretId/SecretKey で署名して制御プレーン API を呼びます。","host.zhipu":"Zhipu {mapped}","host.zhipu.parseZaiQuota":"Zhipu {value}{value2}","error.subscription.zhipu-not-configured":"Zhipu の API キーが未設定です。ZAI_API_KEY または ZAI_CODING_CN_API_KEY を設定してください。","error.subscription.zhipu-auth-failed":"Zhipu API の認証に失敗しました。キーの有効期限が切れているか、無効です。","error.subscription.zhipu-unrecognized":"Zhipu から認識できない利用枠の形式が返されました（API が変更された可能性があります）。最後に取得できたデータを保持しています。","error.request.failed":"リクエストに失敗しました：{value} {msg}。","error.subscription.xiaomi-not-configured":"Xiaomi MiMo Token Plan の認証情報が未設定です：{credName} または XIAOMI_API_KEY。","error.subscription.xiaomi-http":"リクエストに失敗しました：HTTP {value}。","error.subscription.minimax-not-configured":"MiniMax が未設定です。MINIMAX_API_KEY または MINIMAX_CN_API_KEY を設定してください。Token Plan の照会には Subscription Key が必要です。従量課金の API キーはサーバーに拒否されます。","error.subscription.minimax-auth-failed":"MiniMax が API キーを拒否しました。Token Plan の照会には Subscription Key（Token Plan のサブスクリプションページで生成）が必要です。従量課金のキーは拒否されます（status_code=1004 / HTTP 401）。","error.subscription.minimax-unrecognized":"MiniMax から認識できない利用枠の形式が返されました（API が変更された可能性があります）。最後に取得できたデータを保持しています。","error.subscription.alibaba-not-configured":"Alibaba Cloud の AccessKey が未設定です。Token Plan の枠を照会するには ALIBABA_CLOUD_ACCESS_KEY_ID と ALIBABA_CLOUD_ACCESS_KEY_SECRET を設定してください。","error.subscription.alibaba-auth-failed":"Alibaba Cloud が現在の AccessKey を拒否しました。Token Plan のアカウントに属し、AliyunTokenPlanReadOnlyAccess と AliyunBSSReadOnlyAccess の両方が付与され、百炼コンソールの「アカウント管理」でサブスクリプションパッケージ権限が割り当てられているか確認してください。個人版の月次パーセンテージには modelstudio:GenerateCLIAccessToken も必要です。","error.subscription.alibaba-no-subscription":"この Alibaba Cloud アカウントには読み取れる Token Plan サブスクリプションがありません。個人版の枠は、この AccessKey が属するアカウントで購入して有効になっている必要があります。","error.subscription.alibaba-unrecognized":"Alibaba Cloud から認識できない Token Plan データが返されました。最後に取得できた枠を保持しています。","error.subscription.kimi-not-configured":"Kimi Coding Plan の認証情報が未設定です。KIMI_CODING_API_KEY または MOONSHOT_API_KEY を設定してください。","error.subscription.kimi-auth-failed":"Kimi が現在の API キーを拒否しました。Kimi For Coding サブスクリプション専用のキーか確認してください。","error.subscription.kimi-unrecognized":"Kimi から認識できない枠データが返されました。最後に取得できた枠を保持しています。","error.billing.together-not-configured":"未設定：TOGETHER_API_KEY","host.actualMonthlyBillFromThe":"Together Usage API による今月の実際の請求額","error.billing.fireworks-not-configured":"未設定：FIREWORKS_API_KEY","error.billing.fireworks-account":"アカウントを読み取れませんでした（account_id がありません）","host.actualBillForThisPeriod":"今期の実際の請求額（Fireworks Billing Summary）","host.actualUsageForThisPeriod":"今期の実際の使用量（billingUsage による代替取得。利用料金は含みません）","error.billing.aws-not-configured":"未設定：AWS 認証情報（AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY）","error.billing.aws-http":"リクエストに失敗しました：HTTP {status}。トークンに ce:GetCostAndUsage 権限がない可能性があります","host.actualMonthlyBillFromAWS":"AWS Cost Explorer による今月の実際の請求額（約24時間の遅延）","error.billing.cloudflare-not-configured":"未設定：CLOUDFLARE_API_KEY（Billing 読み取り権限を持つアカウントレベルのトークンが必要）","error.billing.cloudflare-account":"未設定：CLOUDFLARE_ACCOUNT_ID","error.billing.cloudflare-http":"リクエストに失敗しました：HTTP {status}。トークンには Billing 読み取り権限が必要です","host.actualMonthlyUsageFromThe":"Cloudflare Billable Usage API（Alpha）による今月の実際の使用量","error.billing.huggingface-not-configured":"未設定：HF_TOKEN（細粒度トークンには Billing 読み取り権限が必要）","host.actualMonthlyBillFromHF":"Hugging Face Billing API による今月の実際の請求額","error.billing.openai-not-configured":"未設定：OPENAI_ADMIN_KEY（OpenAI の今月の利用額は Admin API キーでのみ取得できます）","host.actualMonthlyBillFromOpenAI":"OpenAI Costs API による今月の実際の利用額","ui.credentialOpenaiAdminLabel":"OpenAI Admin API キー","ui.credentialOpenaiAdminHint":"OpenAI プラットフォームの「組織設定 → Admin keys」で作成した Admin キー（sk-admin-…）。今月の利用額の取得に使います。通常の API キーでは取得できません。","error.billing.anthropic-not-configured":"未設定：ANTHROPIC_ADMIN_KEY（Anthropic の今月の利用額は Admin API キーでのみ取得できます）","error.billing.xai-not-configured":"未設定：XAI_MANAGEMENT_KEY（xAI の残高と請求は Management キーでのみ取得できます）","error.billing.baseten-not-configured":"未設定：BASETEN_API_KEY","error.billing.qiniu-not-configured":"未設定：QINIU_API_KEY","host.actualMonthlyBillFromAnthropic":"Anthropic Cost Report による今月の利用額。UTC の日付単位で、当日分は日付が終わってから加算されます","host.xaiInvoiceAndPrepaid":"xAI の請求プレビューによる今期の支払額","host.actualMonthlyBillFromBaseten":"Baseten の利用サマリーによる今月の Model APIs 利用額","host.actualMonthlyBillFromQiniu":"七牛クラウドの今月の利用額（このキー、標準価格、リソースパック適用前）","ui.credentialAnthropicAdminLabel":"Anthropic Admin API キー","ui.credentialAnthropicAdminHint":"Claude Console の「組織設定」で作成した Admin キー（sk-ant-admin01-…）。今月の利用額の取得に使います。通常の API キーや workspace キーでは取得できません。個人アカウントは先に組織を作成してください。","ui.credentialXaiManagementLabel":"xAI Management キー","ui.credentialXaiManagementHint":"Grok Console の「Settings → Management Keys」で作成した Management キー。プリペイド残高と今期の請求の取得に使います。通常の推論キーでは取得できません。","ui.credentialQoderPatLabel":"Qoder 個人アクセストークン","ui.credentialQoderPatHint":"Qoder のアカウント設定で作成した Personal Access Token。国際サイトと中国サイトのトークンは共用できません。通常の推論キーではプラン使用量を読めません。","ui.credentialQoderCnPatLabel":"Qoder CN 個人アクセストークン","ui.credentialQoderCnPatHint":"Qoder 中国サイトのアカウント設定で作成した Personal Access Token。openapi.qoder.com.cn にだけ送り、国際サイトのトークンとは混ぜません。","ui.credentialXfyunCliLabel":"iFlytek CLI トークン","ui.credentialXfyunCliHint":"iFlytek Astron 公式 CLI のログインに使うトークン。口座残高の取得に使います。MaaS の推論キーでは残高を読めません。","ui.billingCredentialSetupTitle":"プラグイン設定 → 枠の認証情報 で {serviceName} の {credential} を入力してください。保存後、今月の利用額が自動で更新されます","ui.billingCredentialSetupText":"{serviceName} には専用の認証情報が必要です：{credential}。プラグイン設定 → 枠の認証情報 で入力すると今月の利用額が表示されます","error.billing.request-failed":"請求データのリクエストで予期しないエラーが発生しました","host.spendSummaryFileMissingArchived":"利用料金の集計ファイルがありません。アーカイブされた金額は表示合計に含まれていません。明細は usage-archive/ に残っており、手動で復元できます。","host.spendLedgerCouldNotBe":"利用料金の台帳を保存できませんでした","host.usageLedgerBusy":"回答がまだ進行中です。終了後に請求記録を消去してください。","error.ledger.clear-failed":"請求記録をすべて消去できませんでした：{value}","error.ledger.snapshot-stale":"アーカイブの利用料金集計を保存できませんでした：{value}","host.basedOnYourLastSessions":"最近 {count} 回のセッションに基づく","host.estimatedFromSpendingOverThe":"過去 {SPEND_DAYS} 日間の利用料金から推定","host.patchMustIncludeFieldsOr":"patch には fields、colors、timeZones、customText のいずれかが必要です","host.timeZonesMustBeAnObject":"timeZones はオブジェクトである必要があります","host.timeZoneMustBeAValid":"有効な IANA タイムゾーンを指定してください：{key}","host.customTextMustBeAString":"カスタムテキストは文字列である必要があります","host.customTextTooLong":"カスタムテキストは64文字以内にしてください","host.quotaDisplayModeInvalid":"サブスクリプション期間の割合の表示方式は「used」または「remaining」である必要があります","host.displayCurrencyInvalid":"表示通貨は auto、USD、CNY、EUR、GBP、JPY、HKD、KRW のいずれかである必要があります","host.infoDensityMustBeFullOrCompact":"情報表示は full または compact である必要があります","host.fieldsMustBeAnObject":"fields はオブジェクトである必要があります","host.unknownFieldId":"不明な項目 ID：{key}","host.fieldVisibilityMustBeA":"項目の表示設定は真偽値である必要があります：{key}","host.colorsMustBeAnObject":"colors はオブジェクトである必要があります","host.colorMustBeAPreset":"色はプリセット名または #RRGGBB で指定してください：{key}","field.anchorGroup.label":"プロバイダーとモデル","field.anchorGroup.note":"この会話で使用しているプロバイダーとモデルを表示します。","field.subServiceGroup.label":"サブスクリプションサービスとモデル","field.subServiceGroup.note":"サブスクリプションサービスと現在のモデルまたはプランを表示します。","field.billingServiceGroup.label":"請求サービスとモデル","field.billingServiceGroup.note":"請求サービスと現在のモデルを表示します。","field.customText.label":"カスタムテキスト","field.customText.note":"メモや署名としてカスタムテキストを表示します。","field.mainTime.label":"メイン時刻","field.mainTime.note":"メインタイムゾーンの時刻を表示します。タイムゾーンは「時刻と日付」で変更できます。","field.worldTime.label":"世界時刻","field.worldTime.note":"別のタイムゾーンの時刻を表示します。","field.sessionCost.label":"セッションの利用料金","field.sessionCost.note":"サブエージェントを含む、このセッションの実際の利用料金を表示します。","field.todaySpend.label":"今日の利用料金","field.todaySpend.note":"今日の累計利用料金を表示します。現在のプロバイダーのアカウント、北京時間の今日分のみで、プラグインが記録を開始する前の利用分は含まれません。","field.last30dSpend.label":"過去 30 日間の利用料金","field.last30dSpend.note":"過去 30 日間の累計利用料金を表示します。広い画面では情報バーに列が増え、スマホ幅では表示されません。","field.balance.note":"アカウント残高を表示します。残高が少なくなると赤で強調します。","field.period.label":"現在の料金時間帯","field.period.note":"ピーク／オフピーク料金のプロバイダーでは、現在どちらの時間帯かを表示します。","field.countdown.label":"次の料金切り替え","field.countdown.note":"次のピーク／オフピーク料金への切り替えまでの時間を表示します。","field.expiry.label":"サブスクリプションの有効期限","field.expiry.note":"プロバイダーから有効期限が返される場合に表示します。","field.subWindow5h.label":"5時間枠","field.subWindow5h.note":"直近5時間の利用枠の残りを表示します。","field.subWindowWeek.label":"週間枠","field.subWindowWeek.note":"週間利用枠の残りを表示します。","field.subWindowMonth.label":"月間枠","field.subWindowMonth.note":"月間利用枠の残りを表示します。","field.resetCountdown.label":"利用枠のリセット","field.resetCountdown.note":"現在の利用枠がリセットされるまでの時間を表示します。","field.subBalance.label":"利用可能残高またはクレジット","field.subBalance.note":"従量課金アカウントでは利用可能残高を表示します。期間枠が表示されないサブスクリプションでは、残りクレジットを表示します。","field.billingSpend.label":"月間使用量","field.billingSpend.note":"現在の請求期間の実際の使用量または利用料金を表示します。","field.budget.label":"予算状況","field.budget.note":"プロバイダーから予算の割合が返される場合に表示します。","field.freeQuota.label":"無料枠","field.freeQuota.note":"無料枠がある場合に、残量とリセット時刻を表示します。","field.nativeActivity.label":"セッション統計","field.nativeActivity.note":"Harness が元から備えるセッション統計ボタン（ターン数、ステップ数、出力速度）を表示します。ボタンをクリックすると詳細を確認できます。完全表示モードでのみ表示されます。","field.nativeUsage.label":"使用量","field.nativeUsage.note":"Harness が元から備える使用量ボタン（トークン合計、キャッシュヒット）を表示します。ボタンをクリックすると詳細を確認できます。完全表示モードでのみ表示されます。","field.turnsSteps.label":"ターン数とステップ数","field.turnsSteps.note":"このセッションのターン数とステップ数を表示します。","field.llmTime.label":"モデル処理時間","field.llmTime.note":"モデル推論の合計時間を表示します。","field.toolTime.label":"ツール処理時間","field.toolTime.note":"ツール実行の合計時間を表示します。","field.avgTTFT.label":"最初のトークンまでの平均時間","field.avgTTFT.note":"このセッションのモデル処理で、最初のトークンまでの平均時間を表示します。","field.outputSpeed.label":"出力速度","field.outputSpeed.note":"このセッションで使用量が報告されたモデル処理の平均出力速度（tok/s）を表示します。","field.cacheHit.note":"プロンプトキャッシュのヒット率を表示します。","field.tokensIO.label":"入力／出力トークン","field.tokensIO.note":"このセッションの入力／出力トークンの合計を表示します。","field.contextUsage.label":"コンテキスト使用量","field.contextUsage.note":"コンテキスト使用量を表示します。リングが埋まるほど、書き込める残りの領域が少なくなります。","ui.contextAria":"コンテキストの {percent} を使用済み","ui.contextUsed":"コンテキスト使用済み","ui.contextSystem":"システムプロンプト","ui.contextTools":"ツール定義","ui.contextMessages":"会話メッセージ","ui.contextFigures":"~{used} / {window}","number.thousand":"{value}K","number.million":"{value}M","group.native":"標準情報","group.plugin":"プラグイン情報","group.notice":"お知らせ","group.native.desc":"DSH のバーに元からある項目です。標準統計行にあり、完全表示モードでのみ表示されます。","group.native.desc.pills":"Harness が元から備える 2 つのボタンです。それぞれ表示・非表示を切り替えられ、ボタンをクリックすると詳細を確認できます。完全表示モードでのみ表示されます。","group.plugin.desc":"このプラグインが追加する項目です。引き継いだコンテキストリングも含みます。メイン行にあり、両方のモードで表示されます。","section.identity.label":"プロバイダーとモデル","section.identity.desc":"支払い方式にかかわらず、この会話で使用するサービスとモデルを表示します。","section.subscription.label":"サブスクリプション：月額プラン、利用枠付き","section.subscription.desc":"ChatGPT などのプランでは、以下の項目だけにデータが入ります：利用期間枠、枠のリセット、有効期限、利用可能残高。","section.balance.label":"プリペイド残高：チャージ後に利用分を差し引く","section.balance.desc":"この種類のプロバイダーでは、以下の項目だけにデータが入ります：残高、セッションの利用料金、現在の時間帯、次の料金切り替え。","section.billing.label":"後払い：利用後に月ごとに請求","section.billing.desc":"この種類のプロバイダーでは、以下の項目だけにデータが入ります：今月の使用量、予算、無料枠。","section.common.label":"共通項目","section.common.desc":"請求方式にかかわらず、どのプロバイダーでも使える項目です：カスタムテキスト、時計、コンテキスト使用量。","ui.listSeparator":"、","ui.sentenceEnd":"。","ui.fieldErrorPrefix":"「{label}」：","ui.turnCount":"{count} ターン","ui.turnCountPlural":"{count} ターン","ui.stepCount":"{count} ステップ","ui.stepCountPlural":"{count} ステップ","ui.mainTimeZone":"メインタイムゾーン","ui.worldTimeZone":"世界時刻のタイムゾーン","ui.customTextTitle":"カスタムテキスト","ui.customTextPlaceholder":"テキストを入力（64文字まで）","ui.searchPlaceholder":"名前または説明で検索…","ui.searchFieldsLabel":"表示内容を検索","ui.searchResultCount":"{count} 件見つかりました","ui.enabledFieldsCount":"{count} 件が有効","ui.noSearchResults":"一致する設定が見つかりません","ui.mainTime":"メイン時刻","ui.worldTime":"世界時刻","ui.customText":"カスタムテキスト","language.title":"言語","language.description":"DSH の言語に合わせるか、このブラウザーでプラグインの言語を個別に選びます。","language.auto":"DSH に合わせる","language.saveFailed":"言語設定を保存できませんでした。ローカルストレージを許可して再試行してください。"},"ko":{"meta.title":"하단 정보 표시줄","meta.description":"입력창 아래에 현재 모델, 잔액, 사용 금액을 표시합니다.","ui.requestTimedOut":"요청 시간이 초과되었습니다","ui.requestCanceled":"요청이 취소되었습니다","ui.couldNotParseResponse":"응답을 해석할 수 없습니다","ui.rpcFailed":"RPC가 실패했습니다","ui.refreshFailed":"새로 고침에 실패했습니다","color.red":"빨강","color.green":"초록","color.blue":"파랑","color.purple":"보라","color.orange":"주황","color.neutral":"중성","ui.pleaseTryAgainLater":"잠시 후 다시 시도하세요","ui.restoreDefaultColor":"기본 색상 복원","ui.infoBarSettings":"정보 표시줄","ui.settingsAreTemporarilyUnavailable":"설정을 일시적으로 사용할 수 없습니다","ui.loadingInfoBarSettings":"설정 불러오는 중…","ui.couldNotLoadInfoBar":"정보 표시줄 설정을 불러올 수 없습니다: ","ui.changesAppliedButCouldNot":"적용했지만 로컬에 저장할 수 없습니다: ","ui.unknownReason":"알 수 없는 이유","ui.couldNotSave":"{errorPrefix}저장할 수 없습니다: {value}","ui.color":"“{value}” 색상: ","ui.hasAnInvalidColorEnter":"“{value}”의 색상이 올바르지 않습니다. #RRGGBB 형식으로 입력하세요(예: #0044CC).","ui.defaultColorsRestored":"기본 색상을 복원했습니다","ui.defaultLabelsRestored":"기본 표시 설정을 복원했습니다","ui.couldNotReset":"초기화할 수 없습니다: {value}","ui.show":"{label} 표시","ui.clickToHide":"클릭하여 숨기기","ui.clickToShow":"클릭하여 표시","ui.presetColor":"{label} 기본 제공 색상","ui.customColor":"{label} 사용자 지정 색상","ui.customColorOpenColorPicker":"사용자 지정 색상(색상 선택기 열기)","ui.customColorItem":"사용자 지정…","ui.colorSwatchLabel":"{label} 색상","ui.hexColor":"{label} 16진수 색상","ui.expand":"펼치기","ui.collapse":"접기","ui.saving":"저장 중…","ui.processing":"처리 중…","ui.visibleFields":"표시할 정보","ui.visibleFieldsDesc":"정보 표시줄의 각 항목 표시 전환과 색상이 모두 여기에 있으며, 그룹별로 접어 관리합니다.","ui.preview":"미리보기","ui.densityTitle":"표시 밀도","ui.densityDesc":"열 수와 패널 정보량이 함께 바뀝니다","ui.densityHint":"표준은 계정·세션·컨텍스트, 최소는 계정과 컨텍스트만 표시합니다.","ui.appearance":"모양","ui.advancedDesc":"사용자 텍스트·언어·시간대·네이티브 버튼","ui.infoDetails":"정보 상세","ui.account":"계정","ui.refresh":"새로 고침","ui.advanced":"고급","ui.colors":"색상","ui.presetMinimal":"최소","ui.presetStandard":"표준","ui.presetFull":"전체","ui.percent":"비율","number.compactK":"K","number.compactM":"M","number.compactB":"B","number.compactWan":"만","number.compactYi":"억","ui.timeDateTitle":"시간과 날짜","ui.timeDateDesc":"기본 시간과 세계 시간의 시간대입니다.","ui.customTextSectionDesc":"정보 표시줄에 사용자 지정 텍스트 한 줄을 표시합니다.","ui.resetConfirmTitle":"정보 표시줄 설정 초기화","ui.resetConfirmDescFields":"모든 표시 설정을 기본값으로 복원합니다. 사용자 지정 색상에는 영향을 주지 않으며 즉시 적용됩니다.","ui.resetConfirmDescColors":"모든 사용자 지정 색상을 지우고 기본 색상으로 복원합니다. 항목 표시 스위치에는 영향을 주지 않습니다. 정보 표시줄에 즉시 적용됩니다.","ui.resetConfirmAcknowledge":"이 초기화는 되돌릴 수 없음을 이해합니다","ui.resetConfirmCancel":"취소","ui.resetConfirmConfirm":"초기화","ui.resetLabels":"표시 설정 복원","ui.resetColors":"색상 복원","ui.resetRowTitle":"기본값으로 복원","ui.resetRowDesc":"표시 항목이나 색상을 기본값으로 복원합니다.","ui.customTextCount":"{value}/64자","ui.couldNotDisplayInfoBar":"정보 표시줄 설정을 표시할 수 없습니다: {value}","ui.dataAndBilling":"청구 데이터","ui.dataAndBillingDesc":"이 플러그인이 저장한 사용량과 사용 금액 기록을 내보내거나 지웁니다.","ui.exportBillingRecords":"청구 기록 내보내기","ui.exportBillingRecordsDesc":"기록을 CSV 또는 JSON 파일로 내보냅니다.","ui.exportBillingCsv":"CSV 내보내기","ui.exportBillingJson":"JSON 내보내기","ui.clearBillingRecords":"청구 기록 지우기","ui.clearBillingRecordsDesc":"이 작업은 되돌릴 수 없습니다.","ui.clearBillingRecordsConfirm":"이 플러그인이 저장한 모든 청구 기록을 지울까요? 먼저 내보내세요. 이 작업은 되돌릴 수 없지만 설정과 로그인 정보는 변경되지 않습니다.","ui.exportedBillingRecords":"청구 기록 {count}개를 내보냈습니다({format})","ui.exportDownloadStarted":"청구 기록 {count}개를 다운로드합니다({format}).","ui.noBillingRecordsToExport":"내보낼 청구 기록이 없습니다.","ui.exportFailed":"내보내기에 실패했습니다: {value}","ui.exportIncomplete":"일부 과거 청구 기록을 읽을 수 없습니다: {value}. 아무것도 내보내지 않았습니다. 잠시 후 다시 시도하세요.","ui.clearFailed":"청구 기록을 지울 수 없습니다: {value}","ui.clearFailedWithoutDetails":"청구 기록을 모두 지우지 못했습니다","ui.clearedBillingRecords":"청구 기록 {count}개를 지웠습니다","ui.clearCanceled":"취소되었습니다","ui.exportNotSupported":"이 환경에서는 파일 다운로드를 지원하지 않습니다.","ui.weekly":"주간","ui.monthly":"월간","ui.window":"기간","ui.quotaDisplayUsed":"사용량","ui.quotaDisplayRemaining":"잔여량","ui.quotaDisplayModeTitle":"구독 기간별 비율","ui.displayCurrencyTitle":"표시 통화","ui.displayCurrencyDesc":"자동: 청구 통화로 표시합니다. 통화를 선택하면 내장된 근사 환율로 환산해 표시합니다(실시간이 아님). 환산된 금액 앞에는 ~가 붙습니다.","ui.displayCurrencyAuto":"자동(청구 통화)","ui.pricingCatalogTitle":"가격표","ui.pricingCatalogVerified":"마지막 확인 {time}","ui.pricingCatalogBuiltin":"내장 가격은 {date}에 확인됨","ui.pricingCatalogStale":"가격표 마지막 확인이 {time}로 7일 이상 경과했습니다. 참고용으로만 사용하세요","ui.pricingCatalogHolidaysExpired":"공휴일 표는 {year}년까지만 적용되며, 해당 연도 공휴일 평일은 피크 요금으로 계산될 수 있습니다","ui.quotaDisplayModeDesc":"구독 한도를 잔여량 또는 사용량으로 표시합니다. 표시 방식과 관계없이 잔여량이 20% 미만이면 경고합니다.","ui.windowUsedRemaining":"{label} 한도: 사용 {usedPercent}%(잔여 {value}%)","ui.windowUsedRemainingResets":"{label} 한도: 사용 {usedPercent}%(잔여 {value}%) · 초기화 {value4}","ui.minimax":"MiniMax","ui.supportsImageInput":"이미지 입력을 지원합니다.","ui.vision":"이미지 인식","ui.unknown":"알 수 없음","ui.unknownModel":"알 수 없는 모델","ui.modelSelectionPending":"현재 모델 읽는 중","ui.modelCapabilityPending":"이미지 입력 지원 확인 중","ui.pluginVersion":"\n플러그인 버전: {current}","ui.provider":"제공업체: {provLabel} {modelLabel}\n","ui.pricingPeakOffPeakBeijing":"요금: 최대/비최대 시간대(베이징 시간; 평일 최대 시간대 09:00–12:00 및 14:00–18:00; 주말과 중국 공휴일은 비최대 시간대)","ui.pricingFixed":"요금: 고정","ui.pricingNotListedUsingDefaults":"요금: 등록되지 않아 사용 금액을 계산하지 않음","ui.zhipu":"Zhipu","ui.xiaomiMiMo":"Xiaomi MiMo","ui.commandCode":"Command Code","ui.qwenTokenPlan":"Qwen Token Plan","ui.kimiCoding":"Kimi Coding","ui.subscription":"구독","ui.noSubscriptionFound":"이 계정에는 읽을 수 있는 {serviceName} 구독 할당량이 없습니다. 구독이 구매되어 적용 중인지 확인하세요.","ui.cloudBilling":"클라우드 청구","ui.plan":"\n요금제: {plan}","ui.expiresLocalTime":"\n만료: {value}(현지 시간)","ui.subscriptionServiceModel":"구독 서비스: {serviceName}\n모델: {rawModelLabel}{planLine}{expiryLine}{versionLine}","ui.balanceLookupIsNotYet":"이 제공업체의 잔액은 아직 조회할 수 없습니다.","ui.notSupported":"지원하지 않음","ui.accountDataUnavailable":"공개 계정 데이터 없음","ui.accountDataUnavailableDetail":"이 제공업체의 모델 인식과 로컬 사용량 기록은 지원하지만, 플러그인이 안전하게 읽을 수 있는 공개 잔액 또는 한도 조회 경로가 없습니다.","ui.notConfigured":"설정되지 않음: ","ui.notConfiguredConfigureItIn":"{credName}이(가) 설정되지 않았습니다. 설정 → 모델에서 설정하세요.","ui.notConfiguredSettingsModels":"{credName}이(가) 설정되지 않았습니다. 설정 → 모델에서 추가하세요.","ui.accountSignedOut":"계정이 로그아웃됨","ui.accountSignedOutHow":"DSH 설정 → 계정에서 DeepSeek 계정에 로그인하면 여기에 잔액이 표시됩니다.","ui.balance":"잔액: {symbol}{value}","ui.balanceDetailToppedUp":"충전 잔액: {symbol}{value}","ui.balanceDetailGranted":"지급 잔액: {symbol}{value}","ui.balance.pushBalanceGroups":"잔액","ui.low":"낮음","ui.balanceIsTemporarilyUnavailableShowing":"잔액을 일시적으로 조회할 수 없습니다. 이전 데이터를 표시하고 자동으로 다시 시도합니다.","ui.couldNotLoadBalanceCheck":"잔액을 불러올 수 없습니다. 연결과 API 키를 확인하세요.","ui.balanceUnavailable":"잔액 조회 불가","ui.beijingTime":"베이징 시간: ","ui.peakPrice":"최대 시간대 요금","ui.offPeakPrice":"비최대 시간대 요금","ui.input":": 입력 ¥","ui.mCachedInput":"/M · 캐시된 입력 ¥","ui.mOutput":"/M · 출력 ¥","ui.beijingTimeSwitchesTo":"베이징 시간: {atLabel}에 다음으로 전환: ","ui.until":"전환까지 ","ui.offPeak":"비최대 시간대","ui.peak":"최대 시간대","ui.today":"오늘 {symbol}{value}","ui.lastDays":"최근 30일 {symbol}{value}","ui.allTime":"전체 기간 {symbol}{value}","ui.sessionIncludingSubagents":"이 세션 {costTxt}(하위 에이전트 포함){value}","ui.session":"세션","ui.thisChat":"이 대화","ui.sessionCostSince":"{time}부터 집계되며, 플러그인 활성화 이전 사용량은 포함되지 않습니다.","ui.spendIsTemporarilyUnavailableChat":"사용 금액을 일시적으로 조회할 수 없습니다. 채팅에는 영향이 없습니다.","ui.spendUnavailable":"사용 금액 조회 불가","ui.noSignInCredentialsFound":"{serviceName}의 로그인 정보를 찾지 못했습니다. 다시 인증하세요.","ui.credentialsHaveExpiredPleaseReauthorize":"{serviceName}의 인증 정보가 만료되었습니다. 다시 인증하세요.","ui.deniedAccessReauthorizeOrTry":"{serviceName}에서 접근을 거부했습니다. 다시 인증하거나 잠시 후 다시 시도하세요.","ui.rateLimitReachedPleaseTry":"{serviceName}의 요청 한도에 도달했습니다. 잠시 후 다시 시도하세요.","ui.timedOutCheckYourConnection":"{serviceName}의 응답 시간이 초과되었습니다. 연결을 확인하고 다시 시도하세요.","ui.returnedAnUnrecognizedResponsePlease":"{serviceName}에서 인식할 수 없는 응답을 반환했습니다. 잠시 후 다시 시도하세요.","ui.isTemporarilyUnavailableCheckYour":"{serviceName}을(를) 일시적으로 사용할 수 없습니다. 연결을 확인하고 다시 시도하세요.","ui.subscriptionExpiresLocalTime":"구독 만료: {value}(현지 시간)","ui.expires":"만료","ui.subscriptionSource":"구독 출처: {value}(","ui.prepaidBalance":"사용 가능 잔액","ui.billingPrepaidBalance":"선불 잔액: {value}","ui.availableBalanceLabel":"사용 가능 잔액","ui.remainingCredits":"잔여 크레딧","ui.availableBalance":"사용 가능 잔액: {balTxt}","ui.availableCredits":"잔여 크레딧: {value}","ui.tokenPassRemaining":"Token Pass 잔여: {value}","ui.subscriptionSource.titleLines":"구독 출처: {value}","ui.windowRemainingUsed":"{label} 한도: 잔여 {value}%(사용 {usedPercent}%)","ui.resetsResetsIn":" · 초기화 {value} · 초기화까지 {value2}","ui.windowRemainingUsedResets":"{label} 한도: 잔여 {value}%(사용 {usedPercent}%) · 초기화 {value4}","ui.resetsIn":"초기화까지","ui.configureItInSettingsModels":". 설정 → 모델에서 설정하세요.","ui.deniedAccessTheTokenMay":"{serviceName}에서 접근을 거부했습니다. 토큰에 청구 데이터 읽기 권한이 없을 수 있습니다.","ui.billingIsTemporarilyUnavailableCheck":"{serviceName}의 청구 데이터를 일시적으로 조회할 수 없습니다. 연결과 권한을 확인하고 다시 시도하세요.","ui.billingSource":"청구 출처: {value}","ui.thisMonthSSpend":"이번 달 사용 금액: {symbol}{value}","ui.budgetUsed":"예산 사용률: {value}%","ui.dailyFreeQuotaRemaining":"일일 무료 한도 잔여량: {value}","ui.thisMonth":"이번 달","ui.thisMonthSUsage":"이번 달 사용량","ui.budget":"예산","ui.free":"무료","ui.resetsIn.pushBillingGroups":"{value} · 초기화까지 {value2}","ui.billingServiceModel":"청구 서비스: {serviceName}\n모델: {modelLabel}{versionLine}","ui.pricing":"요금","ui.spend":"사용 금액","ui.mode":"모드","ui.subscriptionQuota":"구독 한도","ui.billing":"청구","ui.temporarilyUnavailableKeepingTheLast":": 일시적으로 조회할 수 없습니다. 이전 데이터를 유지하고 자동으로 다시 시도합니다.","ui.spendJournalSavedButThe":"사용 금액 로그는 저장했지만 조회용 장부가 아직 갱신되지 않았습니다: ","ui.thisSpendRecordWasNot":"이 사용 금액 기록은 저장되지 않았으며 합계에 추가되지 않습니다: ","ui.ledgerUpdatePending":"장부 갱신 대기 중","ui.spendNotSaved":"사용 금액이 저장되지 않음","ui.versionAndUpdateTitle":"버전과 업데이트","ui.versionAndUpdateDesc":"업데이트는 플러그인 자체 파일만 교체합니다. 청구 기록과 설정은 변경하지 않습니다.","ui.versionUnavailable":"현재 실행 중인 DSH가 이 버전의 플러그인을 아직 불러오지 않아 여기에는 이 줄만 표시됩니다. DSH를 다시 시작하면 실행 중인 버전, 업데이트 방식, 확인 버튼이 표시됩니다.","ui.versionRunning":"실행 중인 버전 {version}","ui.versionLatest":"최신 버전 {version}","ui.versionLastCheck":"마지막 확인 {time}","ui.versionUnknown":"알 수 없음","ui.timeJustNow":"방금","ui.timeMinutesAgo":"{n}분 전","ui.timeHoursAgo":"{n}시간 전","ui.timeDaysAgo":"{n}일 전","ui.autoUpdateTitle":"업데이트 방식","ui.updateModeAutoDesc":"DSH 시작 시 확인하고 설치합니다. 사용 중 수동 확인으로 발견한 업데이트는 설치 전에 확인을 요청합니다.","ui.updateModeManualDesc":"시작 시 설치하지 않습니다. 사용 중 수동 확인으로 발견한 업데이트는 설치 전에 확인을 요청합니다.","ui.updateModeAuto":"자동 업데이트","ui.updateModeManual":"수동 업데이트","ui.updateConfirm":"버전 {version}을(를) 사용할 수 있습니다. 지금 플러그인을 업데이트할까요? 적용하려면 DSH를 다시 시작하세요.","ui.updateConfirmTitle":"새 버전을 설치할까요?","ui.updateConfirmAcknowledge":"위 내용을 확인했습니다","ui.updateConfirmCancel":"취소","ui.updateConfirmConfirm":"확인","ui.updateCheckNow":"지금 확인","ui.updateChecking":"확인 중…","ui.updateInstallNow":"{version}(으)로 업데이트","ui.updateInstalling":"{version}(으)로 업데이트 중…","ui.updateAvailableNow":"버전 {version}이(가) 준비되어 지금 업데이트할 수 있습니다.","ui.updateRollbackFailed":"사용 가능한 백업이 없어 이전 버전으로 복원하지 못했습니다. 플러그인 페이지에서 제거한 다음 다시 설치하세요.","ui.updateHostOutdated":"이 작업을 실행하지 않았습니다. 실행 중인 DSH에 이전 업데이트 처리가 남아 있습니다. DSH를 다시 시작하면 버튼이 작동합니다.","ui.updateUpToDate":"최신 버전입니다.","ui.updateDisabled":"이 환경에서는 자동 업데이트를 사용할 수 없습니다","ui.updateDisabledWhy":"자동 업데이트는 DSH 플러그인 디렉터리에 설치해야 사용할 수 있습니다. 이 복사본은 소스 코드나 링크로 설치되었으므로 원래 업데이트 명령을 사용하세요.","ui.updatePendingRestart":"{version}(으)로 업데이트했습니다. 활성화하려면 DSH를 다시 시작하세요.","ui.updateFailed":"지난 업데이트에 실패했습니다","ui.updateFallbackWhy":"새 버전에 문제가 생기면 이전 버전으로 돌아갈 수 있습니다.","ui.updateHoldWhy":"이 버전의 업데이트를 보류했으므로 자동으로 설치되지 않습니다.","ui.updateErrorIncompleteDownload":"다운로드가 완료되지 않았습니다(연결이 끊김). 이번 업데이트를 중단했으며 현재 버전은 변경하지 않았습니다.","ui.updateErrorIntegrityMismatch":"업데이트 패키지가 안전 검사를 통과하지 못해 중단했습니다. 현재 버전은 변경하지 않았습니다.","ui.updateErrorDownloadFailed":"업데이트 서버에 연결할 수 없습니다. 잠시 후 다시 시도하세요.","ui.updateErrorTooLarge":"업데이트 패키지가 비정상적으로 커서 중단했습니다.","ui.updateErrorPayloadMismatch":"업데이트 패키지와 버전 번호가 일치하지 않아 중단했습니다.","ui.updateErrorPayloadUnsafe":"업데이트 패키지에 예상하지 못한 파일 경로가 포함되어 중단했습니다.","ui.updateErrorCheckFailed":"버전 확인에 실패했습니다. 네트워크 문제일 수 있습니다.","ui.updateErrorUnknown":"업데이트에 실패했습니다. 자세한 내용은 업데이트 로그에 있습니다.","ui.updateRollback":"이전 버전으로 복원","ui.updateRolledBack":"이전 버전 {version}(으)로 복원했습니다.","ui.updateDowngradePending":"디스크의 버전 {version}이(가) 실행 중인 {running}보다 오래되었습니다. DSH를 다시 시작하면 {version}(으)로 돌아갑니다.","ui.updateHeld":"버전 {version}은(는) 보류 중이므로 자동으로 설치되지 않습니다.","ui.updateAllowHeld":"{version}(으)로 업데이트 허용","ui.updateRestartBadge":"다시 시작하여 적용","ui.updateFailedBadge":"업데이트 실패","ui.whatsNewMany":"새 기능 {count}개","ui.whatsNewDismiss":"닫기","ui.whatsNewRecord":"업데이트 기록","ui.whatsNewPending":"{version}의 새 기능","ui.whatsNewFullLog":"GitHub 전체 기록","ui.credentialsTitle":"할당량 인증 정보","ui.credentialCardCrashed":"할당량 인증 정보 섹션을 표시하지 못했습니다. 다른 설정은 영향을 받지 않습니다. 페이지를 새로고침하거나 DSH를 재시작하면 복구됩니다.","ui.credentialGuide":"여기에는 할당량 조회에 추가 인증 정보가 필요한 서비스 제공자만 표시됩니다. 모델 키는 DSH 설정 → 모델에서 바인딩하세요.","ui.credentialSummaryBound":"서비스 제공자 {count}개가 연결됨({names})","ui.credentialSummaryNone":"연결된 할당량 인증 정보가 없습니다","ui.credentialOthers":"기타 서비스 제공자({count})","ui.credentialBoundGroup":"연결됨({count})","ui.credentialNoneBound":"연결된 서비스 제공자가 없습니다. 「기타 서비스 제공자」를 펼쳐서 추가할 수 있습니다.","ui.quotaCredentialSetupTitle":"플러그인 설정 → 할당량 인증 정보에서 {serviceName}의 {credential}을 입력하면 저장 후 자동으로 갱신됩니다","ui.quotaCredentialSetupText":"이 공급자에는 전용 할당량 인증 정보가 필요합니다: {credential}. 플러그인 설정 → 할당량 인증 정보에서 입력하면 할당량이 표시됩니다","ui.credentialsDesc":"전용 읽기 전용 인증 정보가 필요한 서비스 제공자는 여기에 입력합니다. 값은 DSH 인증 정보(로컬 .credentials.yaml, 권한 0600)에 저장되며 플러그인 설정에는 기록되지 않습니다.","ui.credentialAlibabaIdLabel":"Alibaba Cloud AccessKey ID","ui.credentialAlibabaIdHint":"Token Plan 할당량을 조회하는 데 쓰는 Alibaba Cloud 계정 또는 RAM 사용자의 AccessKey ID입니다.","ui.credentialAlibabaSecretLabel":"Alibaba Cloud AccessKey Secret","ui.credentialAlibabaHint":"RAM 사용자에게 AliyunTokenPlanReadOnlyAccess와 AliyunBSSReadOnlyAccess를 모두 부여하고, 바이롄 콘솔의 '계정 관리'에서 해당 사용자에게 구독 패키지 권한을 할당하세요. 개인 요금제의 월간 백분율에는 modelstudio:GenerateCLIAccessToken도 필요합니다. 추론 요금제 키(sk-sp-…)로는 할당량을 조회할 수 없습니다.","ui.credentialKimiKeyLabel":"Kimi API Key","ui.credentialKimiHint":"KIMI_API_KEY는 Kimi For Coding 할당량 조회에만 사용합니다. Kimi 모델 로그인은 여전히 DSH 설정 → 모델에서 합니다.","ui.credentialKimiLoginReused":"DSH 로그인 상태를 재사용 중입니다(키 불필요)","ui.credentialGenericLabel":"{provider} · {ref}","ui.credentialGenericHint":"이 공급자의 키를 입력하세요. 비워 두면 DSH 설정에 있는 같은 이름의 키를 계속 사용합니다.","ui.credentialConfigured":"설정됨({source})","ui.credentialNotConfigured":"설정되지 않음","ui.credentialSourceFile":"로컬 인증 정보 파일","ui.credentialSourceEnv":"환경 변수","ui.credentialSourceOther":"기타 소스","ui.credentialSourceProjectEnv":"프로젝트 .env 파일","ui.credentialSourceUserEnv":"사용자 .env 파일","ui.credentialPlaceholder":"붙여넣은 뒤 저장을 누르세요","ui.credentialSave":"저장","ui.credentialClear":"지우기","ui.credentialSaved":"저장했습니다. 정보 표시줄이 곧 새로 고쳐집니다.","ui.credentialCleared":"지웠습니다","ui.credentialInvalidValue":"형식이 올바르지 않습니다. 공백이나 줄바꿈을 포함하지 마세요.","ui.credentialWriteFailed":"저장하지 못했습니다. 잠시 후 다시 시도하세요.","ui.credentialWriteUnsupported":"이 호스트는 여기에 인증 정보를 쓸 수 없습니다. 같은 이름의 환경 변수로 설정하세요.","ui.credentialStorageHint":"인증 정보는 DSH 인증 정보 저장소(로컬 .credentials.yaml, 권한 0600)에만 기록됩니다. 플러그인 설정 파일에는 쓰지 않고 저장된 값도 다시 표시하지 않습니다.","ui.credentialFootnote":"잔액 및 클라우드 청구 서비스 제공자의 키는 DSH 설정 → 모델에서 설정하며 이 플러그인은 그대로 재사용합니다. Codex처럼 로컬 로그인을 읽는 제공자도 여기에 입력할 필요가 없습니다.","ui.tools":"도구","ui.avgTTFT":"평균 TTFT","ui.cacheHit":"캐시 적중","ui.cacheHitScope":"토큰 기준: 적중 {hit} / 미적중 {miss}(적중률 {percent}%).\n범위: 이 세션의 기본 Agent만 포함하며 하위 에이전트는 제외합니다.","ui.tokenScope":"입력/출력은 이 세션의 기본 Agent만 누적합니다(하위 에이전트 제외). 세션 비용에는 하위 에이전트가 포함됩니다.","ui.spendPartlyUnpriced":"일부 호출에는 등록된 요금이 없습니다(다른 모델 요금으로 대체하지 않음). 실제 비용은 표시된 금액보다 높습니다.","ui.input.BottomInfoBar":"입력","ui.output":"출력","ui.savingView":"표시 설정 저장 중…","ui.clickToSwitchFullCompact":"클릭하여 전체/간략 보기 전환","ui.pressEnterOrSpaceFor":"Enter 또는 Space를 눌러 간략 보기로 전환하세요.","ui.pressEnterOrSpaceFor.BottomInfoBar":"Enter 또는 Space를 눌러 전체 보기로 전환하세요.","host.hour":"5시간","host.unknownProvider":"알 수 없는 제공업체","error.subscription.request-failed":"구독 한도 요청 중 예기치 않은 오류가 발생했습니다","host.settingsFileCouldNotBe":"설정 파일을 저장할 수 없습니다","error.settings.save-failed":"settings.json을 저장할 수 없습니다: {value}","error.balance.credentials":"인증 정보를 읽을 수 없습니다","error.balance.not-configured":"설정되지 않음: {credential}","error.balance.account-signed-out":"내장 계정이 로그아웃되었습니다","error.balance.account-unavailable":"이 호스트에는 내장 계정 서비스가 없습니다","error.balance.account-request-failed":"내장 계정의 잔액을 조회할 수 없습니다","error.request.http":"요청에 실패했습니다: HTTP {status}.","error.request.parse":"예상하지 못한 응답 형식","error.subscription.not-connected":"ChatGPT 구독이 연결되지 않았습니다. ~/.codex/auth.json에서 인증 정보를 찾지 못했습니다. dsh-chatgpt-sub를 설치하고 로그인하세요.","error.subscription.credentials-missing":"ChatGPT 구독 인증 정보에 id_token이 없습니다. dsh-chatgpt-sub를 설치하고 다시 인증하세요.","error.subscription.app-auth-denied":"ChatGPT가 할당량 조회 권한을 거부했습니다. DSH App의 계정 페이지에서 다시 인증하세요.","error.subscription.app-auth-expired":"ChatGPT 인증이 만료되었습니다. DSH App의 계정 페이지에서 다시 인증하세요.","error.subscription.app-auth-network":"ChatGPT 할당량 서비스에 연결할 수 없습니다. 네트워크를 확인한 뒤 다시 시도하세요.","error.subscription.app-auth-not-signed-in":"ChatGPT에 아직 로그인하지 않았습니다. DSH App의 계정 페이지에서 인증한 뒤 새로 고치세요.","error.subscription.app-auth-rate-limited":"ChatGPT 할당량 조회가 너무 잦습니다. 잠시 후 다시 시도하세요.","error.subscription.app-auth-unavailable":"ChatGPT 할당량 서비스가 사용할 수 있는 데이터를 반환하지 않았습니다. 잠시 후 다시 시도하세요.","error.subscription.app-auth-unsupported":"이 DSH 버전은 ChatGPT 할당량 조회를 지원하지 않습니다. DSH App을 업데이트하세요.","error.subscription.opencode-not-configured":"OpenCode Go가 설정되지 않았습니다. OPENCODE_GO_API_KEY를 설정하거나 opencode auth.json을 사용하세요.","error.subscription.commandcode-not-configured":"Command Code가 설정되지 않았습니다. COMMAND_CODE_API_KEY, CMD_API_KEY를 설정하거나 Command Code CLI로 로그인하세요.","error.subscription.commandcode-auth-failed":"Command Code에서 인증 정보를 거부했습니다. 다시 로그인하거나 API 키를 갱신하세요.","error.subscription.commandcode-unrecognized":"Command Code에서 인식할 수 없는 한도 형식을 반환했습니다. 이전 데이터를 유지합니다.","error.subscription.openkodo-not-configured":"OpenKodo가 설정되지 않았습니다. DSH 설정 → 모델에서 OPENKODO_API_KEY를 설정하세요","error.subscription.openkodo-auth-failed":"OpenKodo API 키가 만료되었습니다. API 키를 업데이트하세요","error.subscription.openkodo-unrecognized":"OpenKodo가 인식할 수 없는 할당량 형식을 반환했습니다(API가 변경되었을 수 있음). 이전 데이터를 유지합니다","error.subscription.openkodo-no-plan":"이 OpenKodo 계정에는 활성 요금제가 없어 표시할 할당량 창이 없습니다","error.subscription.volcengine-not-configured":"Volcengine Ark AK/SK가 설정되지 않았습니다. 플러그인 설정 → 할당량 자격 증명에 VOLC_ACCESS_KEY / VOLC_SECRET_KEY를 입력하세요","error.subscription.volcengine-auth-failed":"Volcengine Ark AK/SK가 유효하지 않거나 읽기 권한이 없습니다. AccessKey를 확인하고 ArkReadOnlyAccess를 부여하세요","error.subscription.volcengine-unrecognized":"Volcengine Ark가 인식할 수 없는 할당량 형식을 반환했습니다(API가 변경됐을 수 있음). 이전 데이터를 유지합니다","error.subscription.volcengine-no-plan":"이 Volcengine Ark 계정에는 활성 Agent Plan / Coding Plan이 없어 표시할 할당량 창이 없습니다","ui.credentialVolcengineIdLabel":"Volcengine AccessKey ID","ui.credentialVolcengineIdHint":"Ark 요금제 할당량 조회에 쓰는 Volcengine 계정 또는 IAM 하위 사용자의 AccessKey ID.","ui.credentialVolcengineSecretLabel":"Volcengine AccessKey Secret","ui.credentialVolcengineHint":"하위 사용자에게 ArkReadOnlyAccess 정책이 필요합니다. 요금제 추론 키로는 할당량을 읽을 수 없고 제어면 API에는 AK/SK 서명이 필요합니다.","error.subscription.clinepass-not-configured":"ClinePass가 설정되지 않았습니다. DSH 설정 → 모델에서 CLINE_API_KEY를 설정하세요","error.subscription.clinepass-auth-failed":"ClinePass API 키가 유효하지 않습니다. 업데이트하세요","error.subscription.clinepass-unrecognized":"ClinePass가 인식할 수 없는 할당량 형식을 반환했습니다(API가 변경됐을 수 있음). 이전 데이터를 유지합니다","error.subscription.clinepass-no-plan":"이 ClinePass 계정에는 활성 요금제가 없어 표시할 할당량 창이 없습니다","error.subscription.stepfun-plan-not-configured":"StepFun Step Plan이 설정되지 않았습니다. DSH 설정 → 모델에서 STEP_PLAN_API_KEY를 설정하세요","error.subscription.stepfun-plan-auth-failed":"StepFun Step Plan API 키가 유효하지 않습니다. 업데이트하세요","error.subscription.stepfun-plan-unrecognized":"StepFun Step Plan이 인식할 수 없는 할당량 형식을 반환했습니다(API가 변경됐을 수 있음). 이전 데이터를 유지합니다","error.subscription.stepfun-plan-no-plan":"이 StepFun 계정에는 활성 Step Plan이 없어 표시할 할당량 창이 없습니다","error.subscription.provider-no-key":"{provider}가 설정되지 않았습니다. {credential}를 설정하세요","error.subscription.provider-auth":"{provider} 자격 증명이 만료되었거나 권한이 없습니다. {credential}를 확인하세요","error.subscription.provider-unrecognized":"{provider}가 인식할 수 없는 할당량 형식을 반환했습니다(API가 변경되었을 수 있음). 지난 데이터를 유지합니다","error.subscription.provider-no-plan":"이 {provider} 계정에는 활성 요금제가 없어 표시할 할당량 창이 없습니다","ui.credentialZenmuxLabel":"ZenMux 관리 API Key","ui.credentialZenmuxHint":"ZenMux 콘솔에서 만든 Management API Key로 구독 할당량을 조회합니다. 일반 추론 키로는 조회할 수 없습니다.","ui.credentialGatewayUrlLabel":"게이트웨이 사이트 URL","ui.credentialGatewayUrlHint":"New API / One API / Sub2API 사이트 URL, 예: https://www.packyapi.com (/v1 제외).","ui.credentialGatewayKeyLabel":"게이트웨이 API Key","ui.credentialGatewayHint":"해당 사이트의 API 키입니다. 할당량 조회를 위해 위 URL에만 전송되며 저장되거나 다른 곳으로 전송되지 않습니다.","error.subscription.tencent-not-configured":"Tencent Cloud SecretId/SecretKey가 설정되지 않았습니다. 플러그인 설정 → 할당량 자격 증명에서 TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY를 설정하세요","error.subscription.tencent-auth-failed":"Tencent Cloud SecretId/SecretKey가 유효하지 않거나 읽기 권한이 없습니다. 키를 확인하고 TokenHub 읽기 권한을 부여하세요","error.subscription.tencent-unrecognized":"Tencent Token Plan이 인식할 수 없는 할당량 형식을 반환했습니다(API가 변경되었을 수 있음). 이전 데이터를 유지합니다","error.subscription.tencent-no-plan":"이 Tencent Cloud 계정에는 활성 Token Plan 개인 패키지가 없어 표시할 할당량 창이 없습니다","ui.credentialTencentIdLabel":"Tencent Cloud SecretId","ui.credentialTencentIdHint":"Token Plan 개인 패키지 할당량 조회에 사용하는 Tencent Cloud 계정 또는 하위 사용자의 SecretId입니다.","ui.credentialTencentSecretLabel":"Tencent Cloud SecretKey","ui.credentialTencentHint":"하위 사용자에게는 TokenHub 읽기 권한이 필요합니다. 요금제 추론 Key로는 할당량을 조회할 수 없어 SecretId/SecretKey 서명으로 제어 플레인 API를 호출합니다.","host.zhipu":"Zhipu {mapped}","host.zhipu.parseZaiQuota":"Zhipu {value}{value2}","error.subscription.zhipu-not-configured":"Zhipu API 키가 설정되지 않았습니다. ZAI_API_KEY 또는 ZAI_CODING_CN_API_KEY를 설정하세요.","error.subscription.zhipu-auth-failed":"Zhipu API 인증에 실패했습니다. 키가 만료되었거나 유효하지 않습니다.","error.subscription.zhipu-unrecognized":"Zhipu에서 인식할 수 없는 한도 형식을 반환했습니다(API가 변경되었을 수 있음). 마지막으로 확인된 데이터를 유지합니다.","error.request.failed":"요청에 실패했습니다: {value} {msg}.","error.subscription.xiaomi-not-configured":"Xiaomi MiMo Token Plan 인증 정보가 설정되지 않았습니다: {credName} 또는 XIAOMI_API_KEY.","error.subscription.xiaomi-http":"요청에 실패했습니다: HTTP {value}.","error.subscription.minimax-not-configured":"MiniMax가 설정되지 않았습니다. MINIMAX_API_KEY 또는 MINIMAX_CN_API_KEY를 설정하세요. Token Plan 조회에는 Subscription Key가 필요하며, 종량제 API 키는 서버에서 거부됩니다.","error.subscription.minimax-auth-failed":"MiniMax에서 API 키를 거부했습니다. Token Plan 조회에는 Subscription Key(Token Plan 구독 페이지에서 생성)가 필요합니다. 종량제 키는 거부됩니다(status_code=1004 / HTTP 401).","error.subscription.minimax-unrecognized":"MiniMax에서 인식할 수 없는 한도 형식을 반환했습니다(API가 변경되었을 수 있음). 마지막으로 확인된 데이터를 유지합니다.","error.subscription.alibaba-not-configured":"Alibaba Cloud AccessKey가 설정되지 않았습니다. Token Plan 할당량을 조회하려면 ALIBABA_CLOUD_ACCESS_KEY_ID와 ALIBABA_CLOUD_ACCESS_KEY_SECRET를 설정하세요.","error.subscription.alibaba-auth-failed":"Alibaba Cloud가 현재 AccessKey를 거부했습니다. Token Plan 계정에 속하고 AliyunTokenPlanReadOnlyAccess와 AliyunBSSReadOnlyAccess가 모두 부여되었으며 바이롄 콘솔 '계정 관리'에서 구독 패키지 권한이 할당되었는지 확인하세요. 개인 요금제의 월간 백분율에는 modelstudio:GenerateCLIAccessToken도 필요합니다.","error.subscription.alibaba-no-subscription":"현재 Alibaba Cloud 계정에서 읽을 수 있는 Token Plan 구독이 없습니다. 개인 요금제 할당량은 이 AccessKey가 속한 계정에서 구매되어 적용 중이어야 합니다.","error.subscription.alibaba-unrecognized":"Alibaba Cloud가 인식할 수 없는 Token Plan 데이터를 반환했습니다. 마지막으로 성공한 할당량을 유지합니다.","error.subscription.kimi-not-configured":"Kimi Coding Plan 인증 정보가 설정되지 않았습니다. KIMI_CODING_API_KEY 또는 MOONSHOT_API_KEY를 설정하세요.","error.subscription.kimi-auth-failed":"Kimi가 현재 API 키를 거부했습니다. Kimi For Coding 구독 전용 키인지 확인하세요.","error.subscription.kimi-unrecognized":"Kimi가 인식할 수 없는 할당량 데이터를 반환했습니다. 마지막으로 성공한 할당량을 유지합니다.","error.billing.together-not-configured":"설정되지 않음: TOGETHER_API_KEY","host.actualMonthlyBillFromThe":"Together Usage API의 이번 달 실제 청구액","error.billing.fireworks-not-configured":"설정되지 않음: FIREWORKS_API_KEY","error.billing.fireworks-account":"계정을 읽을 수 없습니다(account_id 없음)","host.actualBillForThisPeriod":"이번 기간의 실제 청구액(Fireworks Billing Summary)","host.actualUsageForThisPeriod":"이번 기간의 실제 사용량(billingUsage 대체 경로, 사용 금액 없음)","error.billing.aws-not-configured":"설정되지 않음: AWS 인증 정보(AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY)","error.billing.aws-http":"요청에 실패했습니다: HTTP {status}. 토큰에 ce:GetCostAndUsage 권한이 없을 수 있습니다","host.actualMonthlyBillFromAWS":"AWS Cost Explorer의 이번 달 실제 청구액(약 24시간 지연)","error.billing.cloudflare-not-configured":"설정되지 않음: CLOUDFLARE_API_KEY(Billing 읽기 권한이 있는 계정 수준 토큰 필요)","error.billing.cloudflare-account":"설정되지 않음: CLOUDFLARE_ACCOUNT_ID","error.billing.cloudflare-http":"요청에 실패했습니다: HTTP {status}. 토큰에 Billing 읽기 권한이 필요합니다","host.actualMonthlyUsageFromThe":"Cloudflare Billable Usage API(Alpha)의 이번 달 실제 사용량","error.billing.huggingface-not-configured":"설정되지 않음: HF_TOKEN(세분화된 토큰에는 Billing 읽기 권한 필요)","host.actualMonthlyBillFromHF":"Hugging Face Billing API의 이번 달 실제 청구액","error.billing.openai-not-configured":"설정되지 않음: OPENAI_ADMIN_KEY(OpenAI 이번 달 사용액은 Admin API 키로만 조회 가능)","host.actualMonthlyBillFromOpenAI":"OpenAI Costs API의 이번 달 실제 사용액","ui.credentialOpenaiAdminLabel":"OpenAI Admin API 키","ui.credentialOpenaiAdminHint":"OpenAI 플랫폼의 '조직 설정 → Admin keys'에서 만든 Admin 키(sk-admin-…). 이번 달 사용액 조회에 쓰입니다. 일반 API 키로는 조회할 수 없습니다.","error.billing.anthropic-not-configured":"설정되지 않음: ANTHROPIC_ADMIN_KEY(Anthropic 이번 달 사용액은 Admin API 키로만 조회 가능)","error.billing.xai-not-configured":"설정되지 않음: XAI_MANAGEMENT_KEY(xAI 잔액과 청구서는 Management 키로만 조회 가능)","error.billing.baseten-not-configured":"설정되지 않음: BASETEN_API_KEY","error.billing.qiniu-not-configured":"설정되지 않음: QINIU_API_KEY","host.actualMonthlyBillFromAnthropic":"Anthropic Cost Report의 이번 달 사용액. UTC 날짜 단위이며 오늘 사용액은 하루가 끝난 뒤 반영됩니다","host.xaiInvoiceAndPrepaid":"xAI 청구 미리보기의 이번 결제 주기 납부액","host.actualMonthlyBillFromBaseten":"Baseten 사용 요약의 이번 달 Model APIs 사용액","host.actualMonthlyBillFromQiniu":"Qiniu 이번 달 사용액(현재 키, 표준 가격, 리소스 팩 차감 전)","ui.credentialAnthropicAdminLabel":"Anthropic Admin API 키","ui.credentialAnthropicAdminHint":"Claude Console의 '조직 설정'에서 만든 Admin 키(sk-ant-admin01-…). 이번 달 사용액 조회에 쓰입니다. 일반 API 키와 workspace 키로는 조회할 수 없습니다. 개인 계정은 먼저 조직을 만들어야 합니다.","ui.credentialXaiManagementLabel":"xAI Management 키","ui.credentialXaiManagementHint":"Grok Console의 'Settings → Management Keys'에서 만든 Management 키. 선불 잔액과 이번 주기 청구서 조회에 쓰입니다. 일반 추론 키로는 조회할 수 없습니다.","ui.credentialQoderPatLabel":"Qoder 개인 액세스 토큰","ui.credentialQoderPatHint":"Qoder 계정 설정에서 만든 Personal Access Token. 국제 사이트와 중국 사이트 토큰은 서로 바꿔 쓸 수 없습니다. 일반 추론 키로는 요금제 사용량을 읽을 수 없습니다.","ui.credentialQoderCnPatLabel":"Qoder CN 개인 액세스 토큰","ui.credentialQoderCnPatHint":"Qoder 중국 사이트 계정 설정에서 만든 Personal Access Token. openapi.qoder.com.cn에만 보내며 국제 사이트 토큰과 섞지 않습니다.","ui.credentialXfyunCliLabel":"iFlytek CLI 토큰","ui.credentialXfyunCliHint":"iFlytek Astron 공식 CLI 로그인에 쓰는 토큰. 계정 잔액 조회에 사용합니다. MaaS 추론 키로는 잔액을 읽을 수 없습니다.","ui.billingCredentialSetupTitle":"플러그인 설정 → 할당량 인증 정보에서 {serviceName}의 {credential}을(를) 입력하세요. 저장하면 이번 달 사용액이 자동으로 새로 고쳐집니다","ui.billingCredentialSetupText":"{serviceName}에는 전용 자격 증명이 필요합니다: {credential}. 플러그인 설정 → 할당량 인증 정보에서 입력하면 이번 달 사용액이 표시됩니다","error.billing.request-failed":"청구 요청 중 예기치 않은 오류가 발생했습니다","host.spendSummaryFileMissingArchived":"사용 금액 요약 파일이 없습니다. 보관된 금액은 표시 합계에 포함되지 않습니다. 상세 기록은 usage-archive/에 남아 있어 수동 복원이 가능합니다.","host.spendLedgerCouldNotBe":"사용 금액 장부를 저장할 수 없습니다","host.usageLedgerBusy":"응답이 아직 진행 중입니다. 완료 후 청구 기록을 지우세요.","error.ledger.clear-failed":"청구 기록을 모두 지울 수 없습니다: {value}","error.ledger.snapshot-stale":"보관된 사용 금액 요약을 저장할 수 없습니다: {value}","host.basedOnYourLastSessions":"최근 {count}개 세션 기준","host.estimatedFromSpendingOverThe":"지난 {SPEND_DAYS}일간 사용 금액으로 추정","host.patchMustIncludeFieldsOr":"patch에는 fields, colors, timeZones 또는 customText가 포함되어야 합니다","host.timeZonesMustBeAnObject":"timeZones는 객체여야 합니다","host.timeZoneMustBeAValid":"시간대는 유효한 IANA 시간대여야 합니다: {key}","host.customTextMustBeAString":"사용자 지정 텍스트는 문자열이어야 합니다","host.customTextTooLong":"사용자 지정 텍스트는 64자를 초과할 수 없습니다","host.quotaDisplayModeInvalid":"구독 기간별 비율 모드는 “used” 또는 “remaining”이어야 합니다","host.displayCurrencyInvalid":"표시 통화는 auto, USD, CNY, EUR, GBP, JPY, HKD, KRW 중 하나여야 합니다","host.infoDensityMustBeFullOrCompact":"정보 표시 방식은 full 또는 compact여야 합니다","host.fieldsMustBeAnObject":"fields는 객체여야 합니다","host.unknownFieldId":"알 수 없는 항목 ID: {key}","host.fieldVisibilityMustBeA":"항목 표시 여부는 불리언 값이어야 합니다: {key}","host.colorsMustBeAnObject":"colors는 객체여야 합니다","host.colorMustBeAPreset":"색상은 기본 제공 색상 이름 또는 #RRGGBB여야 합니다: {key}","field.anchorGroup.label":"제공업체와 모델","field.anchorGroup.note":"이 대화에서 사용하는 제공업체와 모델을 표시합니다.","field.subServiceGroup.label":"구독 서비스와 모델","field.subServiceGroup.note":"구독 서비스와 현재 모델 또는 요금제를 표시합니다.","field.billingServiceGroup.label":"청구 서비스와 모델","field.billingServiceGroup.note":"청구 서비스와 현재 모델을 표시합니다.","field.customText.label":"사용자 지정 텍스트","field.customText.note":"메모나 서명용 사용자 지정 텍스트를 표시합니다.","field.mainTime.label":"기본 시간","field.mainTime.note":"기본 시간대의 시간을 표시합니다. 시간대는 시간과 날짜에서 변경하세요.","field.worldTime.label":"세계 시간","field.worldTime.note":"다른 시간대의 시간을 표시합니다.","field.sessionCost.label":"세션 사용 금액","field.sessionCost.note":"하위 에이전트를 포함한 이 세션의 실제 사용 금액을 표시합니다.","field.todaySpend.label":"오늘 지출","field.todaySpend.note":"오늘 누적 지출을 표시합니다. 현재 서비스 제공업체 계정, 베이징 시간 기준 오늘분만 해당하며, 플러그인이 기록을 시작하기 전의 사용량은 포함되지 않습니다.","field.last30dSpend.label":"최근 30일 지출","field.last30dSpend.note":"최근 30일 누적 지출을 표시합니다. 넓은 화면에서는 정보 표시줄에 열이 추가되고, 휴대폰 폭에서는 표시되지 않습니다.","field.balance.note":"계정 잔액을 표시합니다. 잔액이 낮으면 빨간색으로 강조합니다.","field.period.label":"현재 요금 시간대","field.period.note":"최대/비최대 시간대 요금을 적용하는 제공업체의 현재 시간대를 표시합니다.","field.countdown.label":"다음 요금 변경","field.countdown.note":"다음 최대/비최대 시간대 요금 변경까지 남은 시간을 표시합니다.","field.expiry.label":"구독 만료일","field.expiry.note":"제공업체가 만료일을 반환하면 표시합니다.","field.subWindow5h.label":"5시간 한도","field.subWindow5h.note":"최근 5시간 기준 한도의 잔여량을 표시합니다.","field.subWindowWeek.label":"주간 한도","field.subWindowWeek.note":"주간 한도의 잔여량을 표시합니다.","field.subWindowMonth.label":"월간 한도","field.subWindowMonth.note":"월간 한도의 잔여량을 표시합니다.","field.resetCountdown.label":"한도 초기화","field.resetCountdown.note":"현재 한도가 초기화될 때까지 남은 시간을 표시합니다.","field.subBalance.label":"사용 가능 잔액 또는 크레딧","field.subBalance.note":"종량제 계정의 사용 가능 잔액을 표시합니다. 표시할 기간별 한도가 없는 구독은 잔여 크레딧을 표시합니다.","field.billingSpend.label":"월간 사용량","field.billingSpend.note":"현재 청구 기간의 실제 사용량 또는 사용 금액을 표시합니다.","field.budget.label":"예산 상태","field.budget.note":"제공업체가 예산 비율을 알려 주면 표시합니다.","field.freeQuota.label":"무료 한도","field.freeQuota.note":"무료 한도가 있으면 잔여량과 초기화 시간을 표시합니다.","field.nativeActivity.label":"세션 통계","field.nativeActivity.note":"Harness 기본 세션 통계 버튼(턴, 단계, 출력 속도)을 표시합니다. 버튼을 클릭하면 세부 정보를 볼 수 있으며 전체 모드에서만 표시됩니다.","field.nativeUsage.label":"사용량","field.nativeUsage.note":"Harness 기본 사용량 버튼(토큰 합계, 캐시 적중)을 표시합니다. 버튼을 클릭하면 세부 정보를 볼 수 있으며 전체 모드에서만 표시됩니다.","field.turnsSteps.label":"턴과 단계","field.turnsSteps.note":"이 세션의 턴 수와 단계 수를 표시합니다.","field.llmTime.label":"모델 처리 시간","field.llmTime.note":"모델 추론의 총 시간을 표시합니다.","field.toolTime.label":"도구 처리 시간","field.toolTime.note":"도구 실행의 총 시간을 표시합니다.","field.avgTTFT.label":"첫 토큰까지 평균 시간","field.avgTTFT.note":"이 세션의 모델 단계에서 첫 토큰까지 걸리는 평균 시간을 표시합니다.","field.outputSpeed.label":"출력 속도","field.outputSpeed.note":"이 세션에서 사용량을 보고한 모델 단계의 평균 출력 속도(tok/s)를 표시합니다.","field.cacheHit.note":"프롬프트 캐시 적중률을 표시합니다.","field.tokensIO.label":"입력/출력 토큰","field.tokensIO.note":"이 세션의 총 입력/출력 토큰을 표시합니다.","field.contextUsage.label":"컨텍스트 사용량","field.contextUsage.note":"컨텍스트 사용량을 표시합니다. 원이 가득 찰수록 남은 입력 공간이 적습니다.","ui.contextAria":"컨텍스트 {percent} 사용됨","ui.contextUsed":"사용한 컨텍스트","ui.contextSystem":"시스템 프롬프트","ui.contextTools":"도구 정의","ui.contextMessages":"대화 메시지","ui.contextFigures":"~{used} / {window}","number.thousand":"{value}K","number.million":"{value}M","group.native":"기본 정보","group.plugin":"플러그인 정보","group.notice":"알림","group.native.desc":"DSH 표시줄에 원래 있던 항목입니다. 기본 통계 행에 있으며 전체 모드에서만 표시합니다.","group.native.desc.pills":"Harness 기본 버튼 두 개입니다. 각각 표시하거나 숨길 수 있고, 버튼을 클릭하면 세부 정보를 볼 수 있습니다. 전체 모드에서만 표시됩니다.","group.plugin.desc":"이 플러그인이 추가한 항목입니다. 이어받은 컨텍스트 원도 포함합니다. 기본 행에 있으며 두 모드 모두 표시합니다.","section.identity.label":"제공업체와 모델","section.identity.desc":"결제 방식과 관계없이 이 대화에서 사용하는 서비스와 모델을 표시합니다.","section.subscription.label":"구독: 한도가 포함된 월간 요금제","section.subscription.desc":"ChatGPT 같은 요금제에는 다음 항목만 채워집니다: 기간별 한도, 한도 초기화, 만료일, 사용 가능 잔액.","section.balance.label":"선불 잔액: 충전 후 사용량만큼 차감","section.balance.desc":"이 제공업체 유형에는 다음 항목만 채워집니다: 잔액, 세션 사용 금액, 현재 요금 시간대, 다음 요금 변경.","section.billing.label":"후불 사용량: 사용 후 월별 청구","section.billing.desc":"이 제공업체 유형에는 다음 항목만 채워집니다: 이번 달 사용량, 예산, 무료 한도.","section.common.label":"공통 항목","section.common.desc":"청구 방식과 관계없이 모든 제공업체에서 사용합니다: 사용자 지정 텍스트, 시계, 컨텍스트 사용량.","ui.listSeparator":", ","ui.sentenceEnd":".","ui.fieldErrorPrefix":"“{label}”: ","ui.turnCount":"{count}턴","ui.turnCountPlural":"{count}턴","ui.stepCount":"{count}단계","ui.stepCountPlural":"{count}단계","ui.mainTimeZone":"기본 시간대","ui.worldTimeZone":"세계 시간대","ui.customTextTitle":"사용자 지정 텍스트","ui.customTextPlaceholder":"텍스트 입력(최대 64자)","ui.searchPlaceholder":"이름이나 설명으로 검색…","ui.searchFieldsLabel":"표시 내용 검색","ui.searchResultCount":"{count}개 찾음","ui.enabledFieldsCount":"{count}개 사용 중","ui.noSearchResults":"일치하는 설정이 없습니다","ui.mainTime":"기본 시간","ui.worldTime":"세계 시간","ui.customText":"사용자 지정 텍스트","language.title":"언어","language.description":"DSH 언어를 따르거나 이 브라우저에서 플러그인 언어를 별도로 선택하세요.","language.auto":"DSH 따르기","language.saveFailed":"언어 설정을 저장할 수 없습니다. 로컬 저장소를 허용하고 다시 시도하세요."},"es":{"meta.title":"Barra de información inferior","meta.description":"Muestra el modelo actual, el saldo y el gasto debajo del cuadro de mensaje.","ui.requestTimedOut":"Se agotó el tiempo de la solicitud","ui.requestCanceled":"Solicitud cancelada","ui.couldNotParseResponse":"No se pudo interpretar la respuesta","ui.rpcFailed":"Falló RPC","ui.refreshFailed":"Error al actualizar","color.red":"Rojo","color.green":"Verde","color.blue":"Azul","color.purple":"Morado","color.orange":"Naranja","color.neutral":"Neutro","ui.pleaseTryAgainLater":"Inténtalo de nuevo más tarde","ui.restoreDefaultColor":"Restaurar color predeterminado","ui.infoBarSettings":"Barra de información","ui.settingsAreTemporarilyUnavailable":"Los ajustes no están disponibles temporalmente","ui.loadingInfoBarSettings":"Cargando ajustes…","ui.couldNotLoadInfoBar":"No se pudieron cargar los ajustes de la barra: ","ui.changesAppliedButCouldNot":"Aplicado, pero no se pudo guardar localmente: ","ui.unknownReason":"Motivo desconocido","ui.couldNotSave":"{errorPrefix}No se pudo guardar: {value}","ui.color":"Color de «{value}»: ","ui.hasAnInvalidColorEnter":"«{value}» tiene un color no válido. Introduce #RRGGBB (por ejemplo, #0044CC).","ui.defaultColorsRestored":"Colores predeterminados restaurados","ui.defaultLabelsRestored":"Visualización predeterminada restaurada","ui.couldNotReset":"No se pudo restablecer: {value}","ui.show":"Mostrar {label}","ui.clickToHide":"Haz clic para ocultar","ui.clickToShow":"Haz clic para mostrar","ui.presetColor":"Color predefinido de {label}","ui.customColor":"Color personalizado de {label}","ui.customColorOpenColorPicker":"Color personalizado (abrir selector)","ui.customColorItem":"Personalizado…","ui.colorSwatchLabel":"Color de {label}","ui.hexColor":"Color hexadecimal de {label}","ui.expand":"Expandir","ui.collapse":"Contraer","ui.saving":"Guardando…","ui.processing":"Procesando…","ui.visibleFields":"Información que mostrar","ui.visibleFieldsDesc":"Los interruptores de visibilidad y los colores de cada elemento de la barra están aquí, agrupados y plegables.","ui.preview":"Vista previa","ui.densityTitle":"Densidad","ui.densityDesc":"Columnas y detalle del panel siguen esta opción","ui.densityHint":"Estándar muestra cuenta, sesión y contexto; mínimo solo cuenta y contexto.","ui.appearance":"Apariencia","ui.advancedDesc":"Texto propio, idioma, zonas horarias y botones nativos","ui.infoDetails":"Detalles","ui.account":"Cuenta","ui.refresh":"Actualizar","ui.advanced":"Avanzado","ui.colors":"Colores","ui.presetMinimal":"Mínimo","ui.presetStandard":"Estándar","ui.presetFull":"Completo","ui.percent":"Proporción","number.compactK":"K","number.compactM":"M","number.compactB":"B","number.compactWan":"K","number.compactYi":"M","ui.timeDateTitle":"Hora y fecha","ui.timeDateDesc":"Zonas horarias de la hora principal y mundial.","ui.customTextSectionDesc":"Muestra una línea de texto personalizado en la barra.","ui.resetConfirmTitle":"Restablecer ajustes de la barra","ui.resetConfirmDescFields":"Restaura todas las opciones de visualización a sus valores predeterminados. No afecta a los colores personalizados y se aplica de inmediato.","ui.resetConfirmDescColors":"Se borrarán todos los colores personalizados y se restaurarán los predeterminados. No afecta a los interruptores de los campos. Se aplica de inmediato a la barra.","ui.resetConfirmAcknowledge":"Entiendo que este restablecimiento no se puede deshacer","ui.resetConfirmCancel":"Cancelar","ui.resetConfirmConfirm":"Restablecer","ui.resetLabels":"Restaurar visualización","ui.resetColors":"Restaurar colores","ui.resetRowTitle":"Restaurar valores predeterminados","ui.resetRowDesc":"Restaura los elementos mostrados o los colores a sus valores predeterminados.","ui.customTextCount":"{value}/64 caracteres","ui.couldNotDisplayInfoBar":"No se pudieron mostrar los ajustes de la barra: {value}","ui.dataAndBilling":"Datos de facturación","ui.dataAndBillingDesc":"Exporta o borra los registros de uso y gasto guardados por este plugin.","ui.exportBillingRecords":"Exportar facturación","ui.exportBillingRecordsDesc":"Exporta los registros como archivo CSV o JSON.","ui.exportBillingCsv":"Exportar CSV","ui.exportBillingJson":"Exportar JSON","ui.clearBillingRecords":"Borrar facturación","ui.clearBillingRecordsDesc":"Esta acción no se puede deshacer.","ui.clearBillingRecordsConfirm":"¿Borrar todos los registros de facturación guardados por este plugin? Expórtalos primero. No se puede deshacer, pero los ajustes y la información de inicio de sesión se conservarán.","ui.exportedBillingRecords":"Se exportaron {count} registros de facturación ({format})","ui.exportDownloadStarted":"Descargando {count} registros de facturación ({format}).","ui.noBillingRecordsToExport":"No hay registros de facturación que exportar.","ui.exportFailed":"Error al exportar: {value}","ui.exportIncomplete":"No se pudieron leer algunos registros históricos: {value}. No se exportó nada; inténtalo más tarde.","ui.clearFailed":"No se pudieron borrar los registros: {value}","ui.clearFailedWithoutDetails":"No se pudieron borrar por completo los registros de facturación","ui.clearedBillingRecords":"Se borraron {count} registros de facturación","ui.clearCanceled":"Cancelado","ui.exportNotSupported":"Este entorno no permite descargar archivos.","ui.weekly":"Semanal","ui.monthly":"Mensual","ui.window":"Período","ui.quotaDisplayUsed":"Usado","ui.quotaDisplayRemaining":"Restante","ui.quotaDisplayModeTitle":"Porcentaje del período de suscripción","ui.displayCurrencyTitle":"Moneda de visualización","ui.displayCurrencyDesc":"Automático: muestra cada importe en su moneda de facturación. Si eliges una moneda, los importes se convierten con un tipo de cambio aproximado integrado (no en tiempo real); los importes convertidos llevan ~ delante.","ui.displayCurrencyAuto":"Automática (moneda de facturación)","ui.pricingCatalogTitle":"Catálogo de precios","ui.pricingCatalogVerified":"Última verificación: {time}","ui.pricingCatalogBuiltin":"Precios integrados verificados el {date}","ui.pricingCatalogStale":"El catálogo se verificó por última vez {time}, hace más de 7 días; úselo solo como referencia","ui.pricingCatalogHolidaysExpired":"La tabla de festivos solo cubre hasta {year}; los festivos laborables de ese año podrían facturarse a tarifa punta","ui.quotaDisplayModeDesc":"Muestra las cuotas de suscripción como restantes o usadas. La advertencia de cuota baja siempre aparece cuando queda menos del 20 %.","ui.windowUsedRemaining":"Período {label}: usado {usedPercent}% (restante {value}%)","ui.windowUsedRemainingResets":"Período {label}: usado {usedPercent}% (restante {value}%) · Se restablece {value4}","ui.minimax":"MiniMax","ui.supportsImageInput":"Admite entrada de imágenes.","ui.vision":"Visión","ui.unknown":"Desconocido","ui.unknownModel":"Modelo desconocido","ui.modelSelectionPending":"Leyendo el modelo actual","ui.modelCapabilityPending":"Comprobando la entrada de imágenes","ui.pluginVersion":"\nVersión del plugin: {current}","ui.provider":"Proveedor: {provLabel} {modelLabel}\n","ui.pricingPeakOffPeakBeijing":"Tarifas: horas punta/valle (hora de Pekín; punta laborable 09:00-12:00 y 14:00-18:00; fines de semana y festivos chinos: valle)","ui.pricingFixed":"Tarifas: fijas","ui.pricingNotListedUsingDefaults":"Tarifas: no publicadas; no se calcula el gasto","ui.zhipu":"Zhipu","ui.xiaomiMiMo":"Xiaomi MiMo","ui.commandCode":"Command Code","ui.qwenTokenPlan":"Qwen Token Plan","ui.kimiCoding":"Kimi Coding","ui.subscription":"Suscripción","ui.noSubscriptionFound":"Esta cuenta no tiene una cuota de suscripción de {serviceName} legible. Comprueba que la suscripción esté comprada y activa.","ui.cloudBilling":"Facturación en la nube","ui.plan":"\nPlan: {plan}","ui.expiresLocalTime":"\nCaduca: {value} (hora local)","ui.subscriptionServiceModel":"Servicio de suscripción: {serviceName}\nModelo: {rawModelLabel}{planLine}{expiryLine}{versionLine}","ui.balanceLookupIsNotYet":"El saldo de este proveedor aún no está disponible.","ui.notSupported":"No compatible","ui.accountDataUnavailable":"Sin datos públicos de cuenta","ui.accountDataUnavailableDetail":"Este proveedor admite el reconocimiento de modelos y el registro local de uso, pero no ofrece una interfaz pública de saldo o cuota que el plugin pueda consultar de forma segura.","ui.notConfigured":"Sin configurar: ","ui.notConfiguredConfigureItIn":"Sin configurar: {credName}. Configúralo en Ajustes → Modelos.","ui.notConfiguredSettingsModels":"{credName} no está configurado. Añádelo en Ajustes → Modelos.","ui.accountSignedOut":"Sesión de la cuenta cerrada","ui.accountSignedOutHow":"Inicia sesión en tu cuenta de DeepSeek en Ajustes → Cuenta de DSH y el saldo aparecerá aquí.","ui.balance":"Saldo: {symbol}{value}","ui.balanceDetailToppedUp":"Saldo recargado: {symbol}{value}","ui.balanceDetailGranted":"Saldo concedido: {symbol}{value}","ui.balance.pushBalanceGroups":"Saldo","ui.low":"Bajo","ui.balanceIsTemporarilyUnavailableShowing":"El saldo no está disponible temporalmente. Se muestran los últimos datos y se reintenta automáticamente.","ui.couldNotLoadBalanceCheck":"No se pudo cargar el saldo. Comprueba la conexión y la clave API.","ui.balanceUnavailable":"Saldo no disponible","ui.beijingTime":"Hora de Pekín: ","ui.peakPrice":"Tarifa punta","ui.offPeakPrice":"Tarifa valle","ui.input":": entrada ¥","ui.mCachedInput":"/M · entrada en caché ¥","ui.mOutput":"/M · salida ¥","ui.beijingTimeSwitchesTo":"Hora de Pekín: a las {atLabel} cambia a ","ui.until":"Hasta ","ui.offPeak":"valle","ui.peak":"punta","ui.today":"Hoy {symbol}{value}","ui.lastDays":"Últimos 30 días {symbol}{value}","ui.allTime":"Total histórico {symbol}{value}","ui.sessionIncludingSubagents":"Sesión {costTxt} (incluye subagentes){value}","ui.session":"Sesión","ui.thisChat":"Este chat","ui.sessionCostSince":"Contabilizado desde {time}; el uso anterior a la activación del plugin no se incluye.","ui.spendIsTemporarilyUnavailableChat":"El gasto no está disponible temporalmente. No afecta al chat.","ui.spendUnavailable":"Gasto no disponible","ui.noSignInCredentialsFound":"No se encontraron credenciales de inicio de sesión para {serviceName}. Vuelve a autorizar.","ui.credentialsHaveExpiredPleaseReauthorize":"Las credenciales de {serviceName} han caducado. Vuelve a autorizar.","ui.deniedAccessReauthorizeOrTry":"{serviceName} denegó el acceso. Vuelve a autorizar o inténtalo más tarde.","ui.rateLimitReachedPleaseTry":"Se alcanzó el límite de solicitudes de {serviceName}. Inténtalo más tarde.","ui.timedOutCheckYourConnection":"Se agotó el tiempo de {serviceName}. Comprueba la conexión e inténtalo de nuevo.","ui.returnedAnUnrecognizedResponsePlease":"{serviceName} devolvió una respuesta desconocida. Inténtalo más tarde.","ui.isTemporarilyUnavailableCheckYour":"{serviceName} no está disponible temporalmente. Comprueba la conexión e inténtalo de nuevo.","ui.subscriptionExpiresLocalTime":"La suscripción caduca: {value} (hora local)","ui.expires":"Caduca","ui.subscriptionSource":"Origen de suscripción: {value} (","ui.prepaidBalance":"Saldo disponible","ui.billingPrepaidBalance":"Saldo prepago: {value}","ui.availableBalanceLabel":"Saldo disponible","ui.remainingCredits":"Créditos restantes","ui.availableBalance":"Saldo disponible: {balTxt}","ui.availableCredits":"Créditos restantes: {value}","ui.tokenPassRemaining":"Token Pass restante: {value}","ui.subscriptionSource.titleLines":"Origen de suscripción: {value}","ui.windowRemainingUsed":"Período {label}: restante {value}% (usado {usedPercent}%)","ui.resetsResetsIn":" · Se restablece {value} · Dentro de {value2}","ui.windowRemainingUsedResets":"Período {label}: restante {value}% (usado {usedPercent}%) · Se restablece {value4}","ui.resetsIn":"Se restablece en","ui.configureItInSettingsModels":". Configúralo en Ajustes → Modelos.","ui.deniedAccessTheTokenMay":"{serviceName} denegó el acceso: es posible que el token no tenga permiso para leer la facturación.","ui.billingIsTemporarilyUnavailableCheck":"La facturación de {serviceName} no está disponible temporalmente. Comprueba la conexión y los permisos e inténtalo de nuevo.","ui.billingSource":"Origen de facturación: {value}","ui.thisMonthSSpend":"Gasto de este mes: {symbol}{value}","ui.budgetUsed":"Presupuesto usado: {value}%","ui.dailyFreeQuotaRemaining":"Cuota gratuita diaria restante: {value}","ui.thisMonth":"Este mes","ui.thisMonthSUsage":"Uso de este mes","ui.budget":"Presupuesto","ui.free":"Gratis","ui.resetsIn.pushBillingGroups":"{value} · Se restablece en {value2}","ui.billingServiceModel":"Servicio de facturación: {serviceName}\nModelo: {modelLabel}{versionLine}","ui.pricing":"Tarifas","ui.spend":"Gasto","ui.mode":"Modo","ui.subscriptionQuota":"Cuota de suscripción","ui.billing":"Facturación","ui.temporarilyUnavailableKeepingTheLast":": temporalmente no disponible. Se conservan los últimos datos y se reintenta automáticamente.","ui.spendJournalSavedButThe":"Diario de gastos guardado, pero el registro legible no se ha actualizado: ","ui.thisSpendRecordWasNot":"Este gasto no se guardó y no se añadirá a los totales: ","ui.ledgerUpdatePending":"Actualización del registro pendiente","ui.spendNotSaved":"Gasto no guardado","ui.versionAndUpdateTitle":"Versiones y actualizaciones","ui.versionAndUpdateDesc":"Las actualizaciones solo sustituyen los archivos del plugin; no modifican los registros de facturación ni los ajustes.","ui.versionUnavailable":"El DSH en ejecución aún no ha cargado esta versión del plugin, por lo que solo se muestra esta línea. Reinicia DSH para ver la versión activa, el modo de actualización y el botón de comprobación.","ui.versionRunning":"Versión activa {version}","ui.versionLatest":"Última versión {version}","ui.versionLastCheck":"Última comprobación {time}","ui.versionUnknown":"Desconocida","ui.timeJustNow":"ahora mismo","ui.timeMinutesAgo":"hace {n} min","ui.timeHoursAgo":"hace {n} h","ui.timeDaysAgo":"hace {n} días","ui.autoUpdateTitle":"Método de actualización","ui.updateModeAutoDesc":"Comprueba e instala al iniciar DSH. Durante el uso, la comprobación manual pide confirmación antes de instalar.","ui.updateModeManualDesc":"No instala al iniciar. Durante el uso, la comprobación manual pide confirmación antes de instalar.","ui.updateModeAuto":"Actualizaciones automáticas","ui.updateModeManual":"Actualizaciones manuales","ui.updateConfirm":"La versión {version} está disponible. ¿Actualizar el plugin ahora? Reinicia DSH para aplicarla.","ui.updateConfirmTitle":"¿Instalar la nueva versión?","ui.updateConfirmAcknowledge":"Entiendo la nota anterior","ui.updateConfirmCancel":"Cancelar","ui.updateConfirmConfirm":"Confirmar","ui.updateCheckNow":"Comprobar ahora","ui.updateChecking":"Comprobando…","ui.updateInstallNow":"Actualizar a {version}","ui.updateInstalling":"Actualizando a {version}…","ui.updateAvailableNow":"La versión {version} está lista; puedes actualizar ahora.","ui.updateRollbackFailed":"No se pudo volver a la versión anterior porque no hay una copia de seguridad utilizable. Desinstala y reinstala desde la página de plugins.","ui.updateHostOutdated":"No se ejecutó esta acción: el DSH en ejecución aún usa la lógica de actualización antigua. Reinicia DSH para que funcione el botón.","ui.updateUpToDate":"Está actualizado.","ui.updateDisabled":"Las actualizaciones automáticas no están disponibles aquí","ui.updateDisabledWhy":"Las actualizaciones automáticas requieren instalar el plugin en el directorio de plugins de DSH. Esta copia viene del código fuente o de un enlace; usa el comando de actualización original.","ui.updatePendingRestart":"Actualizado a {version}. Reinicia DSH para activarlo.","ui.updateFailed":"La última actualización falló","ui.updateFallbackWhy":"Si la nueva versión funciona mal, puedes volver a la anterior.","ui.updateHoldWhy":"Has bloqueado esta versión, por lo que no se instalará automáticamente.","ui.updateErrorIncompleteDownload":"La descarga quedó incompleta (se perdió la conexión). Se canceló la actualización y tu versión no se modificó.","ui.updateErrorIntegrityMismatch":"El paquete de actualización no superó la comprobación de seguridad y se descartó. Tu versión no se modificó.","ui.updateErrorDownloadFailed":"No se pudo conectar al servidor de actualizaciones. Inténtalo más tarde.","ui.updateErrorTooLarge":"El paquete de actualización era inusualmente grande y se descartó.","ui.updateErrorPayloadMismatch":"El paquete no coincidía con su número de versión y se descartó.","ui.updateErrorPayloadUnsafe":"El paquete contenía una ruta de archivo inesperada y se descartó.","ui.updateErrorCheckFailed":"Falló la comprobación de versión, posiblemente por un problema de conexión.","ui.updateErrorUnknown":"La actualización falló. Consulta los detalles en el registro de actualización.","ui.updateRollback":"Volver a la versión anterior","ui.updateRolledBack":"Se volvió a la versión anterior {version}.","ui.updateDowngradePending":"La versión en disco {version} es anterior a la versión en ejecución {running}. Reinicia DSH para volver a {version}.","ui.updateHeld":"La versión {version} está bloqueada y no se instalará automáticamente.","ui.updateAllowHeld":"Permitir actualización a {version}","ui.updateRestartBadge":"Reiniciar para aplicar","ui.updateFailedBadge":"Error de actualización","ui.whatsNewMany":"{count} novedades","ui.whatsNewDismiss":"Descartar","ui.whatsNewRecord":"Historial de actualizaciones","ui.whatsNewPending":"Novedades en {version}","ui.whatsNewFullLog":"Registro completo en GitHub","ui.credentialsTitle":"Credenciales de cuota","ui.credentialCardCrashed":"La sección de credenciales de cuota no se pudo mostrar. Los demás ajustes no se ven afectados; actualice la página o reinicie DSH para recuperarla.","ui.credentialGuide":"Aquí solo aparecen los proveedores que necesitan credenciales de cuota adicionales; vincula las claves de modelos en Ajustes de DSH → Modelos.","ui.credentialSummaryBound":"{count} proveedores vinculados ({names})","ui.credentialSummaryNone":"No se detectaron credenciales de cuota vinculadas","ui.credentialOthers":"Otros proveedores ({count})","ui.credentialBoundGroup":"Vinculados ({count})","ui.credentialNoneBound":"No se detectaron proveedores vinculados; abre «Otros proveedores» para añadir credenciales.","ui.quotaCredentialSetupTitle":"Rellena {credential} de {serviceName} en Ajustes del plugin → Credenciales de cuota; la cuota se actualiza automáticamente al guardar","ui.quotaCredentialSetupText":"Este proveedor requiere una credencial de cuota dedicada: {credential}. Abre Ajustes del plugin → Credenciales de cuota y rellénala para mostrar la cuota","ui.credentialsDesc":"Los proveedores que necesitan credenciales de solo lectura propias se rellenan aquí; los valores van a las credenciales de DSH (.credentials.yaml local, modo 0600), no a los ajustes del plugin.","ui.credentialAlibabaIdLabel":"Alibaba Cloud AccessKey ID","ui.credentialAlibabaIdHint":"AccessKey ID de una cuenta de Alibaba Cloud o de un usuario RAM, usado para consultar la cuota de Token Plan.","ui.credentialAlibabaSecretLabel":"Alibaba Cloud AccessKey Secret","ui.credentialAlibabaHint":"El usuario RAM necesita AliyunTokenPlanReadOnlyAccess y AliyunBSSReadOnlyAccess, además del permiso de paquete de suscripción asignado en la Gestión de cuentas de la consola Bailian; los porcentajes mensuales del plan individual también requieren modelstudio:GenerateCLIAccessToken. Las claves de planes de inferencia (sk-sp-…) no pueden leer la cuota.","ui.credentialKimiKeyLabel":"Kimi API Key","ui.credentialKimiHint":"KIMI_API_KEY, solo para consultar la cuota de Kimi For Coding; el inicio de sesión de los modelos Kimi sigue en Ajustes de DSH → Modelos.","ui.credentialKimiLoginReused":"Se usa el inicio de sesión de DSH (no hace falta clave)","ui.credentialGenericLabel":"{provider} · {ref}","ui.credentialGenericHint":"Clave del proveedor. Si se deja vacía, se sigue usando la clave con el mismo nombre de Ajustes de DSH.","ui.credentialConfigured":"Configurado ({source})","ui.credentialNotConfigured":"Sin configurar","ui.credentialSourceFile":"archivo de credenciales local","ui.credentialSourceEnv":"variable de entorno","ui.credentialSourceOther":"otro origen","ui.credentialSourceProjectEnv":"archivo .env del proyecto","ui.credentialSourceUserEnv":"archivo .env del usuario","ui.credentialPlaceholder":"Pega el valor y pulsa guardar","ui.credentialSave":"Guardar","ui.credentialClear":"Borrar","ui.credentialSaved":"Guardado. La barra de información se actualiza al momento.","ui.credentialCleared":"Borrado","ui.credentialInvalidValue":"Formato no válido: sin espacios ni saltos de línea.","ui.credentialWriteFailed":"No se pudo guardar. Inténtalo de nuevo más tarde.","ui.credentialWriteUnsupported":"Este host no puede guardar credenciales aquí; configura las variables de entorno del mismo nombre.","ui.credentialStorageHint":"Las credenciales solo se escriben en el almacén de credenciales de DSH (archivo local .credentials.yaml, permisos 0600). No se toca la configuración del plugin y los valores guardados no se vuelven a mostrar.","ui.credentialFootnote":"Las claves de los proveedores de saldo y facturación en la nube se configuran en Ajustes de DSH → Modelos y este plugin las reutiliza; los proveedores que leen un inicio de sesión local (Codex, etc.) tampoco necesitan nada aquí.","ui.tools":"Herramientas","ui.avgTTFT":"TTFT medio","ui.cacheHit":"Aciertos de caché","ui.cacheHitScope":"Por token: {hit} aciertos / {miss} fallos ({percent}% de aciertos).\nAlcance: solo el agente principal de esta sesión, sin subagentes.","ui.tokenScope":"La entrada/salida acumula solo el agente principal de esta sesión (sin subagentes); el gasto de sesión incluye subagentes.","ui.spendPartlyUnpriced":"Algunas llamadas no tienen tarifa publicada (no se sustituye por la de otro modelo); el coste real es mayor que el mostrado.","ui.input.BottomInfoBar":"Entrada","ui.output":"Salida","ui.savingView":"Guardando vista…","ui.clickToSwitchFullCompact":"Haz clic para alternar entre vista completa y compacta","ui.pressEnterOrSpaceFor":"Pulsa Intro o Espacio para la vista compacta.","ui.pressEnterOrSpaceFor.BottomInfoBar":"Pulsa Intro o Espacio para la vista completa.","host.hour":"5 horas","host.unknownProvider":"Proveedor desconocido","error.subscription.request-failed":"Error inesperado al solicitar la cuota de suscripción","host.settingsFileCouldNotBe":"No se pudo guardar el archivo de ajustes","error.settings.save-failed":"No se pudo guardar settings.json: {value}","error.balance.credentials":"No se pudieron leer las credenciales","error.balance.not-configured":"Sin configurar: {credential}","error.balance.account-signed-out":"Se cerró la sesión de la cuenta integrada","error.balance.account-unavailable":"Este entorno no tiene un servicio de cuenta integrado","error.balance.account-request-failed":"No se pudo obtener el saldo de la cuenta integrada","error.request.http":"Error en la solicitud: HTTP {status}.","error.request.parse":"Formato de respuesta inesperado","error.subscription.not-connected":"Suscripción de ChatGPT no conectada: no se encontraron credenciales en ~/.codex/auth.json. Instala dsh-chatgpt-sub e inicia sesión.","error.subscription.credentials-missing":"Falta id_token en las credenciales de suscripción de ChatGPT. Instala dsh-chatgpt-sub y vuelve a autorizar.","error.subscription.app-auth-denied":"ChatGPT rechazó el acceso a la consulta de cuota. Vuelve a autorizarlo en la página de cuenta de la DSH App.","error.subscription.app-auth-expired":"La autorización de ChatGPT caducó. Vuelve a autorizarla en la página de cuenta de la DSH App.","error.subscription.app-auth-network":"No se puede conectar con el servicio de cuota de ChatGPT. Revisa la red y vuelve a intentarlo.","error.subscription.app-auth-not-signed-in":"ChatGPT aún no tiene sesión iniciada. Autorízalo en la página de cuenta de la DSH App y actualiza.","error.subscription.app-auth-rate-limited":"La consulta de cuota de ChatGPT se está limitando por frecuencia. Vuelve a intentarlo en un momento.","error.subscription.app-auth-unavailable":"El servicio de cuota de ChatGPT no devolvió datos utilizables. Vuelve a intentarlo en un momento.","error.subscription.app-auth-unsupported":"Esta versión de DSH no puede consultar la cuota de ChatGPT. Actualiza la DSH App.","error.subscription.opencode-not-configured":"OpenCode Go no está configurado. Define OPENCODE_GO_API_KEY o usa auth.json de opencode.","error.subscription.commandcode-not-configured":"Command Code no está configurado. Define COMMAND_CODE_API_KEY, CMD_API_KEY o inicia sesión con Command Code CLI.","error.subscription.commandcode-auth-failed":"Command Code rechazó las credenciales. Vuelve a iniciar sesión o actualiza la clave API.","error.subscription.commandcode-unrecognized":"Command Code devolvió un formato de cuota desconocido; se conservó la instantánea anterior.","error.subscription.openkodo-not-configured":"OpenKodo no está configurado. Define OPENKODO_API_KEY en Ajustes de DSH → Modelos.","error.subscription.openkodo-auth-failed":"La clave API de OpenKodo ya no es válida. Actualízala.","error.subscription.openkodo-unrecognized":"OpenKodo devolvió un formato de cuota no reconocido (la API puede haber cambiado). Se conservan los últimos datos.","error.subscription.openkodo-no-plan":"Esta cuenta de OpenKodo no tiene un plan activo, así que no hay ventanas de cuota que mostrar.","error.subscription.volcengine-not-configured":"AK/SK de Volcengine Ark no configurados. Añade VOLC_ACCESS_KEY / VOLC_SECRET_KEY en Credenciales de cuota en los ajustes del plugin.","error.subscription.volcengine-auth-failed":"El AK/SK de Volcengine Ark no es válido o no tiene acceso de solo lectura. Revisa la AccessKey y concede ArkReadOnlyAccess.","error.subscription.volcengine-unrecognized":"Volcengine Ark devolvió un formato de cuota no reconocido (la API puede haber cambiado). Se conservan los últimos datos.","error.subscription.volcengine-no-plan":"Esta cuenta de Volcengine Ark no tiene un Agent Plan / Coding Plan activo, así que no hay ventanas de cuota que mostrar.","ui.credentialVolcengineIdLabel":"AccessKey ID de Volcengine","ui.credentialVolcengineIdHint":"AccessKey ID de una cuenta de Volcengine o subusuario IAM, usado para consultar la cuota del plan Ark.","ui.credentialVolcengineSecretLabel":"AccessKey Secret de Volcengine","ui.credentialVolcengineHint":"El subusuario necesita la política ArkReadOnlyAccess. Las claves de inferencia del plan no pueden leer la cuota; la API de control necesita firma AK/SK.","error.subscription.clinepass-not-configured":"ClinePass no configurado. Define CLINE_API_KEY en Ajustes de DSH → Modelos.","error.subscription.clinepass-auth-failed":"La clave API de ClinePass no es válida. Actualízala.","error.subscription.clinepass-unrecognized":"ClinePass devolvió un formato de cuota no reconocido (la API puede haber cambiado). Se conservan los últimos datos.","error.subscription.clinepass-no-plan":"Esta cuenta de ClinePass no tiene un plan activo, así que no hay ventanas de cuota que mostrar.","error.subscription.stepfun-plan-not-configured":"StepFun Step Plan no configurado. Define STEP_PLAN_API_KEY en Ajustes de DSH → Modelos.","error.subscription.stepfun-plan-auth-failed":"La clave API de StepFun Step Plan no es válida. Actualízala.","error.subscription.stepfun-plan-unrecognized":"StepFun Step Plan devolvió un formato de cuota no reconocido (la API puede haber cambiado). Se conservan los últimos datos.","error.subscription.stepfun-plan-no-plan":"Esta cuenta de StepFun no tiene un Step Plan activo, así que no hay ventanas de cuota que mostrar.","error.subscription.provider-no-key":"{provider} no está configurado. Configura {credential}.","error.subscription.provider-auth":"La credencial de {provider} no es válida o no tiene permiso. Revisa {credential}.","error.subscription.provider-unrecognized":"{provider} devolvió un formato de cuota no reconocido (la API puede haber cambiado). Se conservan los últimos datos.","error.subscription.provider-no-plan":"Esta cuenta de {provider} no tiene un plan activo, así que no hay ventanas de cuota que mostrar.","ui.credentialZenmuxLabel":"Clave API de gestión de ZenMux","ui.credentialZenmuxHint":"Una Management API Key creada en la consola de ZenMux para leer la cuota de suscripción. Las claves de inferencia normales no pueden leerla.","ui.credentialGatewayUrlLabel":"URL del sitio gateway","ui.credentialGatewayUrlHint":"La URL de tu sitio New API / One API / Sub2API, p. ej. https://www.packyapi.com (sin /v1).","ui.credentialGatewayKeyLabel":"API Key del gateway","ui.credentialGatewayHint":"La clave API de ese sitio. Solo se envía a la URL anterior para leer la cuota; no se guarda ni se envía a otro lugar.","error.subscription.tencent-not-configured":"SecretId/SecretKey de Tencent Cloud no configurados. Define TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY en Credenciales de cuota de los ajustes del complemento.","error.subscription.tencent-auth-failed":"El SecretId/SecretKey de Tencent Cloud no es válido o no tiene acceso de solo lectura. Revisa la clave y concede permiso de solo lectura de TokenHub.","error.subscription.tencent-unrecognized":"Tencent Token Plan devolvió un formato de cuota no reconocido (la API puede haber cambiado); se conservan los últimos datos.","error.subscription.tencent-no-plan":"Esta cuenta de Tencent Cloud no tiene un paquete personal de Token Plan activo, así que no hay ventanas de cuota que mostrar.","ui.credentialTencentIdLabel":"SecretId de Tencent Cloud","ui.credentialTencentIdHint":"SecretId de tu cuenta o subusuario de Tencent Cloud, usado para consultar la cuota del paquete personal de Token Plan.","ui.credentialTencentSecretLabel":"SecretKey de Tencent Cloud","ui.credentialTencentHint":"Los subusuarios necesitan permiso de solo lectura de TokenHub. La clave de inferencia del plan no puede leer la cuota; la API del plano de control requiere firma con SecretId/SecretKey.","host.zhipu":"Zhipu {mapped}","host.zhipu.parseZaiQuota":"Zhipu {value}{value2}","error.subscription.zhipu-not-configured":"La clave API de Zhipu no está configurada. Define ZAI_API_KEY o ZAI_CODING_CN_API_KEY.","error.subscription.zhipu-auth-failed":"Falló la autenticación de la API de Zhipu: la clave caducó o no es válida.","error.subscription.zhipu-unrecognized":"Zhipu devolvió un formato de cuota desconocido (la API puede haber cambiado); se conservan los últimos datos conocidos.","error.request.failed":"Error en la solicitud: {value} {msg}.","error.subscription.xiaomi-not-configured":"Las credenciales de Xiaomi MiMo Token Plan no están configuradas: {credName} o XIAOMI_API_KEY.","error.subscription.xiaomi-http":"Error en la solicitud: HTTP {value}.","error.subscription.minimax-not-configured":"MiniMax no está configurado. Define MINIMAX_API_KEY o MINIMAX_CN_API_KEY. Las consultas de Token Plan requieren una Subscription Key; el servidor rechaza las claves API de pago por uso.","error.subscription.minimax-auth-failed":"MiniMax rechazó la clave API: las consultas de Token Plan requieren una Subscription Key (generada en la página de suscripción de Token Plan). Se rechazan las claves de pago por uso (status_code=1004 / HTTP 401).","error.subscription.minimax-unrecognized":"MiniMax devolvió un formato de cuota desconocido (la API puede haber cambiado); se conservan los últimos datos conocidos.","error.subscription.alibaba-not-configured":"La AccessKey de Alibaba Cloud no está configurada. Define ALIBABA_CLOUD_ACCESS_KEY_ID y ALIBABA_CLOUD_ACCESS_KEY_SECRET para consultar la cuota de Token Plan.","error.subscription.alibaba-auth-failed":"Alibaba Cloud rechazó la AccessKey actual. Comprueba que pertenezca a la cuenta de Token Plan, que tenga AliyunTokenPlanReadOnlyAccess y AliyunBSSReadOnlyAccess, y que tenga asignado el permiso de paquete de suscripción en la Gestión de cuentas de la consola Bailian; los porcentajes mensuales del plan individual también requieren modelstudio:GenerateCLIAccessToken.","error.subscription.alibaba-no-subscription":"No hay ninguna suscripción de Token Plan legible en esta cuenta de Alibaba Cloud. La cuota del plan individual debe comprarse y estar activa en la cuenta a la que pertenece esta AccessKey.","error.subscription.alibaba-unrecognized":"Alibaba Cloud devolvió datos de Token Plan no reconocidos; se conservó la última instantánea correcta.","error.subscription.kimi-not-configured":"Las credenciales de Kimi Coding Plan no están configuradas. Define KIMI_CODING_API_KEY o MOONSHOT_API_KEY.","error.subscription.kimi-auth-failed":"Kimi rechazó la clave API actual. Comprueba que sea la clave dedicada de la suscripción Kimi For Coding.","error.subscription.kimi-unrecognized":"Kimi devolvió datos de cuota no reconocidos; se conservó la última instantánea correcta.","error.billing.together-not-configured":"Sin configurar: TOGETHER_API_KEY","host.actualMonthlyBillFromThe":"Factura mensual real de Together Usage API","error.billing.fireworks-not-configured":"Sin configurar: FIREWORKS_API_KEY","error.billing.fireworks-account":"No se pudo leer la cuenta (falta account_id)","host.actualBillForThisPeriod":"Factura real de este período (Fireworks Billing Summary)","host.actualUsageForThisPeriod":"Uso real de este período (alternativa billingUsage; sin importe de gasto)","error.billing.aws-not-configured":"Sin configurar: credenciales AWS (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY)","error.billing.aws-http":"Error en la solicitud: HTTP {status}. Es posible que el token no tenga permiso ce:GetCostAndUsage","host.actualMonthlyBillFromAWS":"Factura mensual real de AWS Cost Explorer (retraso de unas 24 horas)","error.billing.cloudflare-not-configured":"Sin configurar: CLOUDFLARE_API_KEY (requiere un token de cuenta con permiso de lectura de Billing)","error.billing.cloudflare-account":"Sin configurar: CLOUDFLARE_ACCOUNT_ID","error.billing.cloudflare-http":"Error en la solicitud: HTTP {status}. El token requiere permiso de lectura de Billing","host.actualMonthlyUsageFromThe":"Uso mensual real de Cloudflare Billable Usage API (Alpha)","error.billing.huggingface-not-configured":"Sin configurar: HF_TOKEN (los tokens de permisos específicos requieren lectura de Billing)","host.actualMonthlyBillFromHF":"Factura mensual real de Hugging Face Billing API","error.billing.openai-not-configured":"Sin configurar: OPENAI_ADMIN_KEY (el gasto mensual de OpenAI solo se puede leer con una clave de API de administrador)","host.actualMonthlyBillFromOpenAI":"Gasto real de este mes según la API Costs de OpenAI","ui.credentialOpenaiAdminLabel":"Clave de API de administrador de OpenAI","ui.credentialOpenaiAdminHint":"Una clave Admin (sk-admin-…) creada en Configuración de la organización → Admin keys en la plataforma de OpenAI. Sirve para leer el gasto de este mes; una clave de API normal no puede.","error.billing.anthropic-not-configured":"Sin configurar: ANTHROPIC_ADMIN_KEY (el gasto mensual de Anthropic solo se puede leer con una clave de API de administrador)","error.billing.xai-not-configured":"Sin configurar: XAI_MANAGEMENT_KEY (el saldo y las facturas de xAI solo se pueden leer con una clave de gestión)","error.billing.baseten-not-configured":"Sin configurar: BASETEN_API_KEY","error.billing.qiniu-not-configured":"Sin configurar: QINIU_API_KEY","host.actualMonthlyBillFromAnthropic":"Gasto de este mes según el informe de costes de Anthropic. Cuenta por días UTC y el día de hoy se suma cuando termina","host.xaiInvoiceAndPrepaid":"Importe a pagar del periodo de facturación actual, según la vista previa de factura de xAI","host.actualMonthlyBillFromBaseten":"Gasto de Model APIs de este mes, según el resumen de uso de Baseten","host.actualMonthlyBillFromQiniu":"Gasto de este mes en Qiniu con esta clave, a precio de lista y antes de los paquetes de recursos","ui.credentialAnthropicAdminLabel":"Clave de API de administrador de Anthropic","ui.credentialAnthropicAdminHint":"Una clave Admin (sk-ant-admin01-…) creada en la configuración de la organización de Claude Console. Lee el gasto de este mes; las claves normales y de workspace no pueden. Una cuenta personal debe crear antes una organización.","ui.credentialXaiManagementLabel":"Clave de gestión de xAI","ui.credentialXaiManagementHint":"Una clave de gestión creada en Settings → Management Keys de Grok Console. Lee el saldo prepago y la factura de este periodo; una clave de inferencia normal no puede.","ui.credentialQoderPatLabel":"Token de acceso personal de Qoder","ui.credentialQoderPatHint":"Un Personal Access Token creado en la configuración de la cuenta de Qoder. Los tokens internacional y de China no se pueden intercambiar. Una clave de inferencia normal no lee el uso del plan.","ui.credentialQoderCnPatLabel":"Token de acceso personal de Qoder CN","ui.credentialQoderCnPatHint":"Un Personal Access Token de la cuenta de Qoder China. Solo se envía a openapi.qoder.com.cn y no se mezcla con el token internacional.","ui.credentialXfyunCliLabel":"Token de CLI de iFlytek","ui.credentialXfyunCliHint":"El token del inicio de sesión de la CLI oficial de iFlytek Astron. Lee el saldo de la cuenta. Una clave de inferencia de MaaS no puede.","ui.billingCredentialSetupTitle":"Introduce {credential} de {serviceName} en Ajustes del plugin → Credenciales de cuota; el gasto del mes se actualiza solo al guardar","ui.billingCredentialSetupText":"{serviceName} necesita una credencial propia: {credential}. Añádela en Ajustes del plugin → Credenciales de cuota para ver el gasto de este mes.","error.billing.request-failed":"Error inesperado al solicitar la facturación","host.spendSummaryFileMissingArchived":"Falta el archivo de resumen de gastos: los importes archivados no se incluyen en los totales mostrados. Los detalles siguen en usage-archive/ para recuperarlos manualmente.","host.spendLedgerCouldNotBe":"No se pudo guardar el registro de gastos","host.usageLedgerBusy":"Todavía hay una respuesta en curso. Borra los registros cuando termine.","error.ledger.clear-failed":"No se pudieron borrar por completo los registros: {value}","error.ledger.snapshot-stale":"No se pudieron guardar los resúmenes archivados: {value}","host.basedOnYourLastSessions":"Basado en tus últimas {count} sesiones","host.estimatedFromSpendingOverThe":"Estimado a partir del gasto de los últimos {SPEND_DAYS} días","host.patchMustIncludeFieldsOr":"patch debe incluir fields, colors, timeZones o customText","host.timeZonesMustBeAnObject":"timeZones debe ser un objeto","host.timeZoneMustBeAValid":"La zona horaria debe ser una zona IANA válida: {key}","host.customTextMustBeAString":"El texto personalizado debe ser una cadena","host.customTextTooLong":"El texto personalizado no debe superar los 64 caracteres","host.quotaDisplayModeInvalid":"El modo de porcentaje de suscripción debe ser \"used\" o \"remaining\"","host.displayCurrencyInvalid":"La moneda de visualización debe ser auto, USD, CNY, EUR, GBP, JPY, HKD o KRW","host.infoDensityMustBeFullOrCompact":"La visualización debe ser full o compact","host.fieldsMustBeAnObject":"fields debe ser un objeto","host.unknownFieldId":"Identificador de campo desconocido: {key}","host.fieldVisibilityMustBeA":"La visibilidad del campo debe ser un booleano: {key}","host.colorsMustBeAnObject":"colors debe ser un objeto","host.colorMustBeAPreset":"El color debe ser un nombre predefinido o #RRGGBB: {key}","field.anchorGroup.label":"Proveedor y modelo","field.anchorGroup.note":"Muestra el proveedor y el modelo usados en esta conversación.","field.subServiceGroup.label":"Servicio de suscripción y modelo","field.subServiceGroup.note":"Muestra el servicio de suscripción y el modelo o plan actual.","field.billingServiceGroup.label":"Servicio de facturación y modelo","field.billingServiceGroup.note":"Muestra el servicio de facturación y el modelo actual.","field.customText.label":"Texto personalizado","field.customText.note":"Muestra texto personalizado como nota o firma.","field.mainTime.label":"Hora principal","field.mainTime.note":"Muestra la zona horaria principal; ajústala en Hora y fecha.","field.worldTime.label":"Hora mundial","field.worldTime.note":"Muestra otra zona horaria.","field.sessionCost.label":"Gasto de sesión","field.sessionCost.note":"Muestra el gasto real de esta sesión, incluidos los subagentes.","field.todaySpend.label":"Gasto de hoy","field.todaySpend.note":"Muestra el gasto acumulado de hoy para la cuenta actual del proveedor, en hora de Pekín. El uso anterior al inicio del registro del complemento no está incluido.","field.last30dSpend.label":"Últimos 30 días","field.last30dSpend.note":"Muestra el gasto de los últimos 30 días. En pantallas anchas aparece una columna extra; en móvil no ocupa espacio.","field.balance.note":"Muestra el saldo de la cuenta; el saldo bajo se resalta en rojo.","field.period.label":"Período actual","field.period.note":"En proveedores con tarifas punta/valle, muestra si el período actual es punta o valle.","field.countdown.label":"Próximo cambio de tarifa","field.countdown.note":"Muestra el tiempo hasta el próximo cambio entre tarifa punta y valle.","field.expiry.label":"Caducidad de suscripción","field.expiry.note":"Se muestra cuando el proveedor devuelve una fecha de caducidad.","field.subWindow5h.label":"Cuota de 5 horas","field.subWindow5h.note":"Muestra la cuota restante del período móvil de 5 horas.","field.subWindowWeek.label":"Cuota semanal","field.subWindowWeek.note":"Muestra la cuota semanal restante.","field.subWindowMonth.label":"Cuota mensual","field.subWindowMonth.note":"Muestra la cuota mensual restante.","field.resetCountdown.label":"Restablecimiento de cuota","field.resetCountdown.note":"Muestra el tiempo restante hasta el restablecimiento de la cuota actual.","field.subBalance.label":"Saldo o créditos disponibles","field.subBalance.note":"Muestra el saldo disponible de las cuentas de pago por uso o los créditos restantes si la suscripción no muestra un período de cuota.","field.billingSpend.label":"Uso mensual","field.billingSpend.note":"Muestra el uso o gasto real del período de facturación actual.","field.budget.label":"Estado del presupuesto","field.budget.note":"Se muestra cuando el proveedor indica un porcentaje de presupuesto.","field.freeQuota.label":"Cuota gratuita","field.freeQuota.note":"Se muestra cuando el proveedor ofrece una cuota gratuita, con el importe restante y el momento de restablecimiento.","field.nativeActivity.label":"Estadísticas de la sesión","field.nativeActivity.note":"Muestra el botón nativo de Harness con las estadísticas de la sesión (turnos, pasos, velocidad de salida). Púlsalo para ver los detalles; solo aparece en modo completo.","field.nativeUsage.label":"Uso","field.nativeUsage.note":"Muestra el botón nativo de uso de Harness (total de tokens, aciertos de caché). Púlsalo para ver los detalles; solo aparece en modo completo.","field.turnsSteps.label":"Turnos y pasos","field.turnsSteps.note":"Muestra los turnos y pasos de esta sesión.","field.llmTime.label":"Tiempo del modelo","field.llmTime.note":"Muestra el tiempo total de inferencia del modelo.","field.toolTime.label":"Tiempo de herramientas","field.toolTime.note":"Muestra el tiempo total de ejecución de las herramientas.","field.avgTTFT.label":"Tiempo medio hasta el primer token","field.avgTTFT.note":"Muestra el tiempo medio hasta el primer token en los pasos del modelo de esta sesión.","field.outputSpeed.label":"Velocidad de salida","field.outputSpeed.note":"Muestra la velocidad media de salida de los pasos del modelo que informan de uso en esta sesión (tok/s).","field.cacheHit.note":"Muestra la tasa de aciertos de la caché de instrucciones.","field.tokensIO.label":"Tokens de entrada / salida","field.tokensIO.note":"Muestra el total de tokens de entrada y salida de esta sesión.","field.contextUsage.label":"Uso del contexto","field.contextUsage.note":"Muestra el uso del contexto; cuanto más lleno el anillo, menos espacio queda para escribir.","ui.contextAria":"{percent} del contexto usado","ui.contextUsed":"Contexto usado","ui.contextSystem":"Instrucción del sistema","ui.contextTools":"Definiciones de herramientas","ui.contextMessages":"Mensajes de conversación","ui.contextFigures":"~{used} / {window}","number.thousand":"{value}K","number.million":"{value}M","group.native":"Información nativa","group.plugin":"Información del plugin","group.notice":"Avisos","group.native.desc":"Campos que ya tenía la barra de DSH. Se muestran en la fila de estadísticas nativa, visible solo en modo completo.","group.native.desc.pills":"Los dos botones nativos de Harness. Puedes mostrar u ocultar cada uno; pulsa un botón para ver los detalles. Solo aparecen en modo completo.","group.plugin.desc":"Campos que añade este plugin, incluido el anillo de contexto integrado. Se muestran en la fila principal, visible en ambos modos.","section.identity.label":"Proveedor y modelo","section.identity.desc":"Se muestra con cualquier método de pago: el servicio y el modelo que usa esta conversación.","section.subscription.label":"Suscripción: plan mensual con cuota incluida","section.subscription.desc":"Un plan como ChatGPT solo rellena estos elementos: períodos de cuota, restablecimiento, fecha de caducidad y saldo disponible.","section.balance.label":"Saldo prepago: recarga y se descuenta según el uso","section.balance.desc":"Estos proveedores solo rellenan estos elementos: saldo, gasto de sesión, período actual y próximo cambio de tarifa.","section.billing.label":"Uso facturado: usa primero, paga mensualmente","section.billing.desc":"Estos proveedores solo rellenan estos elementos: uso del mes, presupuesto y cuota gratuita.","section.common.label":"Elementos generales","section.common.desc":"Sin relación con la facturación, útiles con cualquier proveedor: texto personalizado, relojes y uso del contexto.","ui.listSeparator":", ","ui.sentenceEnd":".","ui.fieldErrorPrefix":"«{label}»: ","ui.turnCount":"{count} turno","ui.turnCountPlural":"{count} turnos","ui.stepCount":"{count} paso","ui.stepCountPlural":"{count} pasos","ui.mainTimeZone":"Zona horaria principal","ui.worldTimeZone":"Zona horaria mundial","ui.customTextTitle":"Texto personalizado","ui.customTextPlaceholder":"Introduce texto (hasta 64 caracteres)","ui.searchPlaceholder":"Buscar por nombre o descripción…","ui.searchFieldsLabel":"Buscar contenido visible","ui.searchResultCount":"{count} encontrados","ui.enabledFieldsCount":"{count} activados","ui.noSearchResults":"No se encontraron ajustes coincidentes","ui.mainTime":"Hora principal","ui.worldTime":"Hora mundial","ui.customText":"Texto personalizado","language.title":"Idioma","language.description":"Sigue el idioma de DSH o elige uno para este plugin en este navegador.","language.auto":"Seguir DSH","language.saveFailed":"No se pudo guardar el idioma preferido. Permite el almacenamiento local e inténtalo de nuevo."},"pt":{"meta.title":"Barra de informações inferior","meta.description":"Mostra o modelo atual, o saldo e os gastos abaixo do campo de mensagem.","ui.requestTimedOut":"Tempo limite da solicitação atingido","ui.requestCanceled":"Solicitação cancelada","ui.couldNotParseResponse":"Não foi possível interpretar a resposta","ui.rpcFailed":"Falha na RPC","ui.refreshFailed":"Falha na atualização","color.red":"Vermelho","color.green":"Verde","color.blue":"Azul","color.purple":"Roxo","color.orange":"Laranja","color.neutral":"Neutro","ui.pleaseTryAgainLater":"Tente novamente mais tarde","ui.restoreDefaultColor":"Restaurar cor padrão","ui.infoBarSettings":"Barra de informações","ui.settingsAreTemporarilyUnavailable":"As configurações estão temporariamente indisponíveis","ui.loadingInfoBarSettings":"Carregando configurações…","ui.couldNotLoadInfoBar":"Não foi possível carregar as configurações da barra: ","ui.changesAppliedButCouldNot":"Aplicado, mas não foi possível salvar localmente: ","ui.unknownReason":"Motivo desconhecido","ui.couldNotSave":"{errorPrefix}Não foi possível salvar: {value}","ui.color":"Cor de \"{value}\": ","ui.hasAnInvalidColorEnter":"\"{value}\" tem uma cor inválida. Insira #RRGGBB (por exemplo, #0044CC).","ui.defaultColorsRestored":"Cores padrão restauradas","ui.defaultLabelsRestored":"Exibição padrão restaurada","ui.couldNotReset":"Não foi possível redefinir: {value}","ui.show":"Mostrar {label}","ui.clickToHide":"Clique para ocultar","ui.clickToShow":"Clique para mostrar","ui.presetColor":"Cor predefinida de {label}","ui.customColor":"Cor personalizada de {label}","ui.customColorOpenColorPicker":"Cor personalizada (abrir seletor de cores)","ui.customColorItem":"Personalizada…","ui.colorSwatchLabel":"Cor de {label}","ui.hexColor":"Cor hexadecimal de {label}","ui.expand":"Expandir","ui.collapse":"Recolher","ui.saving":"Salvando…","ui.processing":"Processando…","ui.visibleFields":"Informações a exibir","ui.visibleFieldsDesc":"As alternâncias de exibição e as cores de cada item da barra ficam aqui, agrupadas e retráteis.","ui.preview":"Pré-visualização","ui.densityTitle":"Densidade","ui.densityDesc":"Colunas e detalhe do painel seguem esta opção","ui.densityHint":"Padrão mostra conta, sessão e contexto; mínimo só conta e contexto.","ui.appearance":"Aparência","ui.advancedDesc":"Texto próprio, idioma, fusos e botões nativos","ui.infoDetails":"Detalhes","ui.account":"Conta","ui.refresh":"Atualizar","ui.advanced":"Avançado","ui.colors":"Cores","ui.presetMinimal":"Mínimo","ui.presetStandard":"Padrão","ui.presetFull":"Completo","ui.percent":"Proporção","number.compactK":"K","number.compactM":"M","number.compactB":"B","number.compactWan":"K","number.compactYi":"M","ui.timeDateTitle":"Hora e data","ui.timeDateDesc":"Fusos horários da hora principal e mundial.","ui.customTextSectionDesc":"Mostra uma linha de texto personalizado na barra.","ui.resetConfirmTitle":"Redefinir configurações da barra","ui.resetConfirmDescFields":"Restaura todas as opções de exibição para o padrão. As cores personalizadas não são afetadas, e a alteração é aplicada imediatamente.","ui.resetConfirmDescColors":"Todas as cores personalizadas serão apagadas e as cores padrão restauradas. As opções de visibilidade dos campos não serão afetadas. A alteração será aplicada imediatamente à barra.","ui.resetConfirmAcknowledge":"Entendo que esta redefinição não pode ser desfeita","ui.resetConfirmCancel":"Cancelar","ui.resetConfirmConfirm":"Redefinir","ui.resetLabels":"Restaurar exibição","ui.resetColors":"Restaurar cores","ui.resetRowTitle":"Restaurar padrões","ui.resetRowDesc":"Restaura os itens exibidos ou as cores para o padrão.","ui.customTextCount":"{value}/64 caracteres","ui.couldNotDisplayInfoBar":"Não foi possível exibir as configurações da barra: {value}","ui.dataAndBilling":"Dados de faturamento","ui.dataAndBillingDesc":"Exporte ou apague os registros de uso e gastos salvos por este plugin.","ui.exportBillingRecords":"Exportar faturamento","ui.exportBillingRecordsDesc":"Exporte os registros como arquivo CSV ou JSON.","ui.exportBillingCsv":"Exportar CSV","ui.exportBillingJson":"Exportar JSON","ui.clearBillingRecords":"Apagar faturamento","ui.clearBillingRecordsDesc":"Esta ação não pode ser desfeita.","ui.clearBillingRecordsConfirm":"Apagar todos os registros de faturamento salvos por este plugin? Exporte-os primeiro. Esta ação não pode ser desfeita, mas as configurações e os dados de login serão mantidos.","ui.exportedBillingRecords":"Exportados {count} registros de faturamento ({format})","ui.exportDownloadStarted":"Baixando {count} registros de faturamento ({format}).","ui.noBillingRecordsToExport":"Não há registros de faturamento para exportar.","ui.exportFailed":"Falha ao exportar: {value}","ui.exportIncomplete":"Alguns registros históricos não puderam ser lidos: {value}. Nada foi exportado; tente novamente mais tarde.","ui.clearFailed":"Não foi possível apagar os registros de faturamento: {value}","ui.clearFailedWithoutDetails":"Não foi possível apagar todos os registros de faturamento","ui.clearedBillingRecords":"Apagados {count} registros de faturamento","ui.clearCanceled":"Cancelado","ui.exportNotSupported":"Este ambiente não permite baixar arquivos.","ui.weekly":"Semanal","ui.monthly":"Mensal","ui.window":"Período","ui.quotaDisplayUsed":"Usado","ui.quotaDisplayRemaining":"Restante","ui.quotaDisplayModeTitle":"Porcentagem do período da assinatura","ui.displayCurrencyTitle":"Moeda de exibição","ui.displayCurrencyDesc":"Automático: mostra cada valor na sua moeda de faturamento. Ao escolher uma moeda, os valores são convertidos por uma taxa aproximada integrada (não é em tempo real); os valores convertidos trazem ~ na frente.","ui.displayCurrencyAuto":"Automática (moeda de faturamento)","ui.pricingCatalogTitle":"Catálogo de preços","ui.pricingCatalogVerified":"Última verificação: {time}","ui.pricingCatalogBuiltin":"Preços integrados verificados em {date}","ui.pricingCatalogStale":"O catálogo foi verificado pela última vez {time}, há mais de 7 dias; use apenas como referência","ui.pricingCatalogHolidaysExpired":"A tabela de feriados cobre apenas até {year}; feriados em dias úteis desse ano podem ser cobrados à tarifa de pico","ui.quotaDisplayModeDesc":"Mostra as cotas da assinatura como restantes ou usadas. O aviso de cota baixa sempre aparece quando resta menos de 20%.","ui.windowUsedRemaining":"Período {label}: usado {usedPercent}% (restante {value}%)","ui.windowUsedRemainingResets":"Período {label}: usado {usedPercent}% (restante {value}%) · Redefine em {value4}","ui.minimax":"MiniMax","ui.supportsImageInput":"Aceita entrada de imagens.","ui.vision":"Visão","ui.unknown":"Desconhecido","ui.unknownModel":"Modelo desconhecido","ui.modelSelectionPending":"Lendo o modelo atual","ui.modelCapabilityPending":"Verificando suporte a imagens","ui.pluginVersion":"\nVersão do plugin: {current}","ui.provider":"Provedor: {provLabel} {modelLabel}\n","ui.pricingPeakOffPeakBeijing":"Preços: horário de pico/fora de pico (horário de Pequim; pico em dias úteis 09:00-12:00 e 14:00-18:00; fins de semana e feriados chineses fora de pico)","ui.pricingFixed":"Preços: fixos","ui.pricingNotListedUsingDefaults":"Preços: não informados; gastos não calculados","ui.zhipu":"Zhipu","ui.xiaomiMiMo":"Xiaomi MiMo","ui.commandCode":"Command Code","ui.qwenTokenPlan":"Qwen Token Plan","ui.kimiCoding":"Kimi Coding","ui.subscription":"Assinatura","ui.noSubscriptionFound":"Esta conta não tem uma cota de assinatura do {serviceName} legível. Confirme que a assinatura foi comprada e está ativa.","ui.cloudBilling":"Faturamento na nuvem","ui.plan":"\nPlano: {plan}","ui.expiresLocalTime":"\nExpira: {value} (hora local)","ui.subscriptionServiceModel":"Serviço de assinatura: {serviceName}\nModelo: {rawModelLabel}{planLine}{expiryLine}{versionLine}","ui.balanceLookupIsNotYet":"O saldo deste provedor ainda não está disponível.","ui.notSupported":"Não suportado","ui.accountDataUnavailable":"Sem dados públicos da conta","ui.accountDataUnavailableDetail":"Este provedor permite identificar modelos e registrar o uso localmente, mas não oferece uma interface pública de saldo ou cota que o plugin possa consultar com segurança.","ui.notConfigured":"Não configurado: ","ui.notConfiguredConfigureItIn":"Não configurado: {credName}. Configure em Configurações → Modelos.","ui.notConfiguredSettingsModels":"{credName} não está configurado. Adicione em Configurações → Modelos.","ui.accountSignedOut":"Conta desconectada","ui.accountSignedOutHow":"Entre na sua conta DeepSeek em Configurações → Conta do DSH, e o saldo aparecerá aqui.","ui.balance":"Saldo: {symbol}{value}","ui.balanceDetailToppedUp":"Saldo recarregado: {symbol}{value}","ui.balanceDetailGranted":"Saldo concedido: {symbol}{value}","ui.balance.pushBalanceGroups":"Saldo","ui.low":"Baixo","ui.balanceIsTemporarilyUnavailableShowing":"O saldo está temporariamente indisponível. Exibindo os últimos dados e tentando novamente automaticamente.","ui.couldNotLoadBalanceCheck":"Não foi possível carregar o saldo. Verifique a conexão e a chave de API.","ui.balanceUnavailable":"Saldo indisponível","ui.beijingTime":"Hora de Pequim: ","ui.peakPrice":"Preço de pico","ui.offPeakPrice":"Preço fora de pico","ui.input":": entrada ¥","ui.mCachedInput":"/M · entrada em cache ¥","ui.mOutput":"/M · saída ¥","ui.beijingTimeSwitchesTo":"Hora de Pequim: às {atLabel} muda para ","ui.until":"Até ","ui.offPeak":"fora de pico","ui.peak":"pico","ui.today":"Hoje {symbol}{value}","ui.lastDays":"Últimos 30 dias {symbol}{value}","ui.allTime":"Todo o período {symbol}{value}","ui.sessionIncludingSubagents":"Sessão {costTxt} (inclui subagentes){value}","ui.session":"Sessão","ui.thisChat":"Esta conversa","ui.sessionCostSince":"Contabilizado a partir de {time}; o uso anterior à ativação do plugin não é incluído.","ui.spendIsTemporarilyUnavailableChat":"Os gastos estão temporariamente indisponíveis. O chat não é afetado.","ui.spendUnavailable":"Gastos indisponíveis","ui.noSignInCredentialsFound":"Nenhuma credencial de login encontrada para {serviceName}. Autorize novamente.","ui.credentialsHaveExpiredPleaseReauthorize":"As credenciais de {serviceName} expiraram. Autorize novamente.","ui.deniedAccessReauthorizeOrTry":"{serviceName} negou o acesso. Autorize novamente ou tente mais tarde.","ui.rateLimitReachedPleaseTry":"Limite de solicitações de {serviceName} atingido. Tente mais tarde.","ui.timedOutCheckYourConnection":"Tempo limite de {serviceName} atingido. Verifique a conexão e tente novamente.","ui.returnedAnUnrecognizedResponsePlease":"{serviceName} retornou uma resposta não reconhecida. Tente mais tarde.","ui.isTemporarilyUnavailableCheckYour":"{serviceName} está temporariamente indisponível. Verifique a conexão e tente novamente.","ui.subscriptionExpiresLocalTime":"A assinatura expira: {value} (hora local)","ui.expires":"Expira","ui.subscriptionSource":"Origem da assinatura: {value} (","ui.prepaidBalance":"Saldo disponível","ui.billingPrepaidBalance":"Saldo pré-pago: {value}","ui.availableBalanceLabel":"Saldo disponível","ui.remainingCredits":"Créditos restantes","ui.availableBalance":"Saldo disponível: {balTxt}","ui.availableCredits":"Créditos restantes: {value}","ui.tokenPassRemaining":"Token Pass restante: {value}","ui.subscriptionSource.titleLines":"Origem da assinatura: {value}","ui.windowRemainingUsed":"Período {label}: restante {value}% (usado {usedPercent}%)","ui.resetsResetsIn":" · Redefine em {value} · Em {value2}","ui.windowRemainingUsedResets":"Período {label}: restante {value}% (usado {usedPercent}%) · Redefine em {value4}","ui.resetsIn":"Redefine em","ui.configureItInSettingsModels":". Configure em Configurações → Modelos.","ui.deniedAccessTheTokenMay":"{serviceName} negou o acesso: o token pode não ter permissão para ler o faturamento.","ui.billingIsTemporarilyUnavailableCheck":"O faturamento de {serviceName} está temporariamente indisponível. Verifique a conexão e as permissões e tente novamente.","ui.billingSource":"Origem do faturamento: {value}","ui.thisMonthSSpend":"Gastos deste mês: {symbol}{value}","ui.budgetUsed":"Orçamento usado: {value}%","ui.dailyFreeQuotaRemaining":"Cota gratuita diária restante: {value}","ui.thisMonth":"Este mês","ui.thisMonthSUsage":"Uso deste mês","ui.budget":"Orçamento","ui.free":"Grátis","ui.resetsIn.pushBillingGroups":"{value} · Redefine em {value2}","ui.billingServiceModel":"Serviço de faturamento: {serviceName}\nModelo: {modelLabel}{versionLine}","ui.pricing":"Preços","ui.spend":"Gastos","ui.mode":"Modo","ui.subscriptionQuota":"Cota da assinatura","ui.billing":"Faturamento","ui.temporarilyUnavailableKeepingTheLast":": temporariamente indisponível. Mantendo os últimos dados e tentando novamente automaticamente.","ui.spendJournalSavedButThe":"Diário de gastos salvo, mas o registro legível não foi atualizado: ","ui.thisSpendRecordWasNot":"Este gasto não foi salvo e não será somado aos totais: ","ui.ledgerUpdatePending":"Atualização do registro pendente","ui.spendNotSaved":"Gasto não salvo","ui.versionAndUpdateTitle":"Versão e atualizações","ui.versionAndUpdateDesc":"As atualizações substituem apenas os arquivos do plugin; os registros de faturamento e as configurações não são alterados.","ui.versionUnavailable":"O DSH em execução ainda não carregou esta versão do plugin, então apenas esta linha pode ser exibida. Reinicie o DSH para ver a versão ativa, o modo de atualização e o botão de verificação.","ui.versionRunning":"Versão em execução {version}","ui.versionLatest":"Versão mais recente {version}","ui.versionLastCheck":"Última verificação {time}","ui.versionUnknown":"Desconhecida","ui.timeJustNow":"agora mesmo","ui.timeMinutesAgo":"há {n} min","ui.timeHoursAgo":"há {n} h","ui.timeDaysAgo":"há {n} dias","ui.autoUpdateTitle":"Método de atualização","ui.updateModeAutoDesc":"Verifica e instala ao iniciar o DSH. Durante o uso, a verificação manual pede confirmação antes de instalar.","ui.updateModeManualDesc":"Não instala ao iniciar. Durante o uso, a verificação manual pede confirmação antes de instalar.","ui.updateModeAuto":"Atualizações automáticas","ui.updateModeManual":"Atualizações manuais","ui.updateConfirm":"A versão {version} está disponível. Atualizar o plugin agora? Reinicie o DSH para aplicar.","ui.updateConfirmTitle":"Instalar a nova versão?","ui.updateConfirmAcknowledge":"Entendi a nota acima","ui.updateConfirmCancel":"Cancelar","ui.updateConfirmConfirm":"Confirmar","ui.updateCheckNow":"Verificar agora","ui.updateChecking":"Verificando…","ui.updateInstallNow":"Atualizar para {version}","ui.updateInstalling":"Atualizando para {version}…","ui.updateAvailableNow":"A versão {version} está pronta; você pode atualizar agora.","ui.updateRollbackFailed":"Não foi possível voltar à versão anterior porque não há um backup utilizável. Desinstale e reinstale pela página de plugins.","ui.updateHostOutdated":"Esta ação não foi executada: o DSH em execução ainda usa a lógica antiga de atualização. Reinicie o DSH para que o botão funcione.","ui.updateUpToDate":"Está atualizado.","ui.updateDisabled":"Atualizações automáticas indisponíveis aqui","ui.updateDisabledWhy":"As atualizações automáticas exigem que o plugin esteja instalado no diretório de plugins do DSH. Esta cópia veio do código-fonte ou de um link; use o comando original de atualização.","ui.updatePendingRestart":"Atualizado para {version}. Reinicie o DSH para ativar.","ui.updateFailed":"A última atualização falhou","ui.updateFallbackWhy":"Se a nova versão apresentar problemas, você pode voltar à anterior.","ui.updateHoldWhy":"Você bloqueou esta versão, então ela não será instalada automaticamente.","ui.updateErrorIncompleteDownload":"O download ficou incompleto (a conexão caiu). A atualização foi abandonada, e sua versão não foi alterada.","ui.updateErrorIntegrityMismatch":"O pacote de atualização falhou na verificação de segurança e foi descartado. Sua versão não foi alterada.","ui.updateErrorDownloadFailed":"Não foi possível acessar o servidor de atualizações. Tente mais tarde.","ui.updateErrorTooLarge":"O pacote de atualização era muito grande e foi descartado.","ui.updateErrorPayloadMismatch":"O pacote não correspondia ao número da versão e foi descartado.","ui.updateErrorPayloadUnsafe":"O pacote continha um caminho de arquivo inesperado e foi descartado.","ui.updateErrorCheckFailed":"A verificação de versão falhou, possivelmente por um problema de rede.","ui.updateErrorUnknown":"A atualização falhou. Consulte os detalhes no log de atualização.","ui.updateRollback":"Voltar à versão anterior","ui.updateRolledBack":"Restaurada a versão anterior {version}.","ui.updateDowngradePending":"A versão no disco {version} é anterior à versão em execução {running}. Reinicie o DSH para voltar para {version}.","ui.updateHeld":"A versão {version} está bloqueada e não será instalada automaticamente.","ui.updateAllowHeld":"Permitir atualização para {version}","ui.updateRestartBadge":"Reinicie para aplicar","ui.updateFailedBadge":"Falha na atualização","ui.whatsNewMany":"{count} novidades","ui.whatsNewDismiss":"Dispensar","ui.whatsNewRecord":"Histórico de atualizações","ui.whatsNewPending":"Novidades em {version}","ui.whatsNewFullLog":"Registro completo no GitHub","ui.credentialsTitle":"Credenciais de cota","ui.credentialCardCrashed":"A seção de credenciais de cota não pôde ser exibida. As demais configurações não são afetadas; atualize a página ou reinicie o DSH para recuperar.","ui.credentialGuide":"Aqui só aparecem os provedores que precisam de credenciais de cota extras; vincule as chaves de modelos em Configurações do DSH → Modelos.","ui.credentialSummaryBound":"{count} provedores vinculados ({names})","ui.credentialSummaryNone":"Nenhuma credencial de cota vinculada foi detectada","ui.credentialOthers":"Outros provedores ({count})","ui.credentialBoundGroup":"Vinculados ({count})","ui.credentialNoneBound":"Nenhum provedor vinculado foi detectado; abra «Outros provedores» para adicionar credenciais.","ui.quotaCredentialSetupTitle":"Preencha {credential} de {serviceName} em Configurações do plugin → Credenciais de cota; a cota é atualizada automaticamente ao salvar","ui.quotaCredentialSetupText":"Este provedor exige uma credencial de cota dedicada: {credential}. Abra Configurações do plugin → Credenciais de cota e preencha para mostrar a cota","ui.credentialsDesc":"Provedores que precisam de credenciais de somente leitura próprias são preenchidos aqui; os valores vão para as credenciais do DSH (.credentials.yaml local, modo 0600), não para as configurações do plugin.","ui.credentialAlibabaIdLabel":"Alibaba Cloud AccessKey ID","ui.credentialAlibabaIdHint":"AccessKey ID de uma conta do Alibaba Cloud ou de um usuário RAM, usado para consultar a cota do Token Plan.","ui.credentialAlibabaSecretLabel":"Alibaba Cloud AccessKey Secret","ui.credentialAlibabaHint":"O usuário RAM precisa de AliyunTokenPlanReadOnlyAccess e AliyunBSSReadOnlyAccess, além da permissão de pacote de assinatura atribuída no Gerenciamento de contas do console Bailian; percentuais mensais do plano individual também exigem modelstudio:GenerateCLIAccessToken. Chaves de planos de inferência (sk-sp-…) não conseguem ler a quota.","ui.credentialKimiKeyLabel":"Kimi API Key","ui.credentialKimiHint":"KIMI_API_KEY, apenas para consultar a cota do Kimi For Coding; o login dos modelos Kimi continua em Configurações do DSH → Modelos.","ui.credentialKimiLoginReused":"Usando o login do DSH (sem chave necessária)","ui.credentialGenericLabel":"{provider} · {ref}","ui.credentialGenericHint":"Chave do provedor. Se ficar vazia, continua usando a chave de mesmo nome das Configurações do DSH.","ui.credentialConfigured":"Configurado ({source})","ui.credentialNotConfigured":"Não configurado","ui.credentialSourceFile":"arquivo de credenciais local","ui.credentialSourceEnv":"variável de ambiente","ui.credentialSourceOther":"outra origem","ui.credentialSourceProjectEnv":"arquivo .env do projeto","ui.credentialSourceUserEnv":"arquivo .env do usuário","ui.credentialPlaceholder":"Cole e clique em salvar","ui.credentialSave":"Salvar","ui.credentialClear":"Limpar","ui.credentialSaved":"Salvo. A barra de informações é atualizada na hora.","ui.credentialCleared":"Limpo","ui.credentialInvalidValue":"Formato inválido: sem espaços nem quebras de linha.","ui.credentialWriteFailed":"Não foi possível salvar. Tente novamente mais tarde.","ui.credentialWriteUnsupported":"Este host não pode gravar credenciais aqui; configure as variáveis de ambiente com o mesmo nome.","ui.credentialStorageHint":"As credenciais vão apenas para o armazenamento de credenciais do DSH (arquivo local .credentials.yaml, permissões 0600). As configurações do plugin não são alteradas e os valores salvos nunca são exibidos de novo.","ui.credentialFootnote":"As chaves dos provedores de saldo e faturamento na nuvem são configuradas em Configurações do DSH → Modelos e este plugin as reutiliza; provedores que leem um login local (Codex etc.) também não precisam de nada aqui.","ui.tools":"Ferramentas","ui.avgTTFT":"TTFT médio","ui.cacheHit":"Acertos de cache","ui.cacheHitScope":"Por token: {hit} acertos / {miss} falhas ({percent}% de acertos).\nEscopo: apenas o agente principal desta sessão, sem subagentes.","ui.tokenScope":"Entrada/saída acumulam apenas o agente principal desta sessão (sem subagentes); o custo da sessão inclui subagentes.","ui.spendPartlyUnpriced":"Algumas chamadas não têm preço informado (não é usado o preço de outro modelo); o custo real é maior que o exibido.","ui.input.BottomInfoBar":"Entrada","ui.output":"Saída","ui.savingView":"Salvando visualização…","ui.clickToSwitchFullCompact":"Clique para alternar entre visualização completa e compacta","ui.pressEnterOrSpaceFor":"Pressione Enter ou Espaço para a visualização compacta.","ui.pressEnterOrSpaceFor.BottomInfoBar":"Pressione Enter ou Espaço para a visualização completa.","host.hour":"5 horas","host.unknownProvider":"Provedor desconhecido","error.subscription.request-failed":"Falha inesperada ao solicitar a cota da assinatura","host.settingsFileCouldNotBe":"Não foi possível salvar o arquivo de configurações","error.settings.save-failed":"Não foi possível salvar settings.json: {value}","error.balance.credentials":"Não foi possível ler as credenciais","error.balance.not-configured":"Não configurado: {credential}","error.balance.account-signed-out":"A conta integrada está desconectada","error.balance.account-unavailable":"Este ambiente não tem serviço de conta integrado","error.balance.account-request-failed":"Não foi possível obter o saldo da conta integrada","error.request.http":"Falha na solicitação: HTTP {status}.","error.request.parse":"Formato de resposta inesperado","error.subscription.not-connected":"Assinatura do ChatGPT não conectada: credenciais não encontradas em ~/.codex/auth.json. Instale dsh-chatgpt-sub e entre na conta.","error.subscription.credentials-missing":"Falta id_token nas credenciais da assinatura ChatGPT. Instale dsh-chatgpt-sub e autorize novamente.","error.subscription.app-auth-denied":"O ChatGPT recusou o acesso à consulta de cota. Autorize novamente na página de conta do DSH App.","error.subscription.app-auth-expired":"A autorização do ChatGPT expirou. Autorize novamente na página de conta do DSH App.","error.subscription.app-auth-network":"Não foi possível acessar o serviço de cota do ChatGPT. Verifique a rede e tente de novo.","error.subscription.app-auth-not-signed-in":"O ChatGPT ainda não tem sessão iniciada. Autorize na página de conta do DSH App e atualize.","error.subscription.app-auth-rate-limited":"A consulta de cota do ChatGPT está limitada por frequência. Tente de novo em instantes.","error.subscription.app-auth-unavailable":"O serviço de cota do ChatGPT não retornou dados utilizáveis. Tente de novo em instantes.","error.subscription.app-auth-unsupported":"Esta versão do DSH não consulta a cota do ChatGPT. Atualize o DSH App.","error.subscription.opencode-not-configured":"OpenCode Go não está configurado. Defina OPENCODE_GO_API_KEY ou use auth.json do opencode.","error.subscription.commandcode-not-configured":"Command Code não está configurado. Defina COMMAND_CODE_API_KEY, CMD_API_KEY ou entre pelo Command Code CLI.","error.subscription.commandcode-auth-failed":"Command Code rejeitou as credenciais. Entre novamente ou atualize a chave de API.","error.subscription.commandcode-unrecognized":"Command Code retornou um formato de cota não reconhecido; os dados anteriores foram mantidos.","error.subscription.openkodo-not-configured":"O OpenKodo não está configurado. Defina OPENKODO_API_KEY em Configurações do DSH → Modelos.","error.subscription.openkodo-auth-failed":"A chave de API do OpenKodo não é mais válida. Atualize-a.","error.subscription.openkodo-unrecognized":"O OpenKodo retornou um formato de cota não reconhecido (a API pode ter mudado). Mantendo os últimos dados.","error.subscription.openkodo-no-plan":"Esta conta do OpenKodo não tem um plano ativo, então não há janelas de cota para mostrar.","error.subscription.volcengine-not-configured":"AK/SK do Volcengine Ark não configurados. Adicione VOLC_ACCESS_KEY / VOLC_SECRET_KEY em Credenciais de cota nas configurações do plugin.","error.subscription.volcengine-auth-failed":"O AK/SK do Volcengine Ark é inválido ou não tem acesso somente leitura. Verifique a AccessKey e conceda ArkReadOnlyAccess.","error.subscription.volcengine-unrecognized":"O Volcengine Ark retornou um formato de cota não reconhecido (a API pode ter mudado). Mantendo os últimos dados.","error.subscription.volcengine-no-plan":"Esta conta do Volcengine Ark não tem um Agent Plan / Coding Plan ativo, então não há janelas de cota para mostrar.","ui.credentialVolcengineIdLabel":"AccessKey ID do Volcengine","ui.credentialVolcengineIdHint":"AccessKey ID de uma conta Volcengine ou subusuário IAM, usado para consultar a cota do plano Ark.","ui.credentialVolcengineSecretLabel":"AccessKey Secret do Volcengine","ui.credentialVolcengineHint":"O subusuário precisa da política ArkReadOnlyAccess. As chaves de inferência do plano não leem a cota; a API de controle exige assinatura AK/SK.","error.subscription.clinepass-not-configured":"ClinePass não configurado. Defina CLINE_API_KEY em Configurações do DSH → Modelos.","error.subscription.clinepass-auth-failed":"A chave de API do ClinePass é inválida. Atualize-a.","error.subscription.clinepass-unrecognized":"O ClinePass retornou um formato de cota não reconhecido (a API pode ter mudado). Mantendo os últimos dados.","error.subscription.clinepass-no-plan":"Esta conta do ClinePass não tem um plano ativo, então não há janelas de cota para mostrar.","error.subscription.stepfun-plan-not-configured":"StepFun Step Plan não configurado. Defina STEP_PLAN_API_KEY em Configurações do DSH → Modelos.","error.subscription.stepfun-plan-auth-failed":"A chave de API do StepFun Step Plan é inválida. Atualize-a.","error.subscription.stepfun-plan-unrecognized":"O StepFun Step Plan retornou um formato de cota não reconhecido (a API pode ter mudado). Mantendo os últimos dados.","error.subscription.stepfun-plan-no-plan":"Esta conta do StepFun não tem um Step Plan ativo, então não há janelas de cota para mostrar.","error.subscription.provider-no-key":"{provider} não está configurado. Defina {credential}.","error.subscription.provider-auth":"A credencial de {provider} é inválida ou não tem permissão. Verifique {credential}.","error.subscription.provider-unrecognized":"{provider} retornou um formato de cota não reconhecido (a API pode ter mudado). Mantendo os últimos dados.","error.subscription.provider-no-plan":"Esta conta do {provider} não tem um plano ativo, então não há janelas de cota para mostrar.","ui.credentialZenmuxLabel":"Chave API de gestão ZenMux","ui.credentialZenmuxHint":"Uma Management API Key criada no console do ZenMux para ler a cota da assinatura. Chaves de inferência normais não conseguem lê-la.","ui.credentialGatewayUrlLabel":"URL do site gateway","ui.credentialGatewayUrlHint":"A URL do seu site New API / One API / Sub2API, ex.: https://www.packyapi.com (sem /v1).","ui.credentialGatewayKeyLabel":"API Key do gateway","ui.credentialGatewayHint":"A chave de API desse site. Ela só é enviada à URL acima para ler a cota, nunca é armazenada nem enviada a outro lugar.","error.subscription.tencent-not-configured":"SecretId/SecretKey do Tencent Cloud não configurados. Defina TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY em Credenciais de cota nas configurações do plugin.","error.subscription.tencent-auth-failed":"O SecretId/SecretKey do Tencent Cloud é inválido ou não tem acesso somente leitura. Verifique a chave e conceda permissão somente leitura do TokenHub.","error.subscription.tencent-unrecognized":"O Tencent Token Plan retornou um formato de cota não reconhecido (a API pode ter mudado); mantendo os últimos dados.","error.subscription.tencent-no-plan":"Esta conta do Tencent Cloud não tem um pacote pessoal do Token Plan ativo, então não há janelas de cota para mostrar.","ui.credentialTencentIdLabel":"SecretId do Tencent Cloud","ui.credentialTencentIdHint":"SecretId da sua conta ou subusuário do Tencent Cloud, usado para consultar a cota do pacote pessoal do Token Plan.","ui.credentialTencentSecretLabel":"SecretKey do Tencent Cloud","ui.credentialTencentHint":"Subusuários precisam de permissão somente leitura do TokenHub. A chave de inferência do plano não lê a cota; a API do plano de controle exige assinatura com SecretId/SecretKey.","host.zhipu":"Zhipu {mapped}","host.zhipu.parseZaiQuota":"Zhipu {value}{value2}","error.subscription.zhipu-not-configured":"A chave de API Zhipu não está configurada. Defina ZAI_API_KEY ou ZAI_CODING_CN_API_KEY.","error.subscription.zhipu-auth-failed":"Falha na autenticação da API Zhipu: a chave expirou ou é inválida.","error.subscription.zhipu-unrecognized":"Zhipu retornou um formato de cota não reconhecido (a API pode ter mudado); os últimos dados conhecidos são mantidos.","error.request.failed":"Falha na solicitação: {value} {msg}.","error.subscription.xiaomi-not-configured":"As credenciais do Xiaomi MiMo Token Plan não estão configuradas: {credName} ou XIAOMI_API_KEY.","error.subscription.xiaomi-http":"Falha na solicitação: HTTP {value}.","error.subscription.minimax-not-configured":"MiniMax não está configurado. Defina MINIMAX_API_KEY ou MINIMAX_CN_API_KEY. Consultas do Token Plan exigem uma Subscription Key; o servidor rejeita chaves de API de pagamento por uso.","error.subscription.minimax-auth-failed":"MiniMax rejeitou a chave de API: consultas do Token Plan exigem uma Subscription Key (gerada na página de assinatura do Token Plan). Chaves de pagamento por uso são rejeitadas (status_code=1004 / HTTP 401).","error.subscription.minimax-unrecognized":"MiniMax retornou um formato de cota não reconhecido (a API pode ter mudado); os últimos dados conhecidos são mantidos.","error.subscription.alibaba-not-configured":"A AccessKey do Alibaba Cloud não está configurada. Defina ALIBABA_CLOUD_ACCESS_KEY_ID e ALIBABA_CLOUD_ACCESS_KEY_SECRET para consultar a cota do Token Plan.","error.subscription.alibaba-auth-failed":"O Alibaba Cloud rejeitou a AccessKey atual. Confirme que ela pertence à conta do Token Plan, tem AliyunTokenPlanReadOnlyAccess e AliyunBSSReadOnlyAccess, e tem a permissão de pacote de assinatura atribuída no Gerenciamento de contas do console Bailian; percentuais mensais do plano individual também exigem modelstudio:GenerateCLIAccessToken.","error.subscription.alibaba-no-subscription":"Não há nenhuma assinatura de Token Plan legível nesta conta do Alibaba Cloud. A cota do plano individual precisa ser comprada e estar ativa na conta à qual esta AccessKey pertence.","error.subscription.alibaba-unrecognized":"O Alibaba Cloud retornou dados de Token Plan não reconhecidos; o último instantâneo válido foi mantido.","error.subscription.kimi-not-configured":"As credenciais do Kimi Coding Plan não estão configuradas. Defina KIMI_CODING_API_KEY ou MOONSHOT_API_KEY.","error.subscription.kimi-auth-failed":"O Kimi rejeitou a chave de API atual. Confirme que é a chave dedicada da assinatura Kimi For Coding.","error.subscription.kimi-unrecognized":"O Kimi retornou dados de cota não reconhecidos; o último instantâneo válido foi mantido.","error.billing.together-not-configured":"Não configurado: TOGETHER_API_KEY","host.actualMonthlyBillFromThe":"Fatura mensal real da Together Usage API","error.billing.fireworks-not-configured":"Não configurado: FIREWORKS_API_KEY","error.billing.fireworks-account":"Não foi possível ler a conta (account_id ausente)","host.actualBillForThisPeriod":"Fatura real deste período (Fireworks Billing Summary)","host.actualUsageForThisPeriod":"Uso real deste período (alternativa billingUsage; sem valor de gastos)","error.billing.aws-not-configured":"Não configurado: credenciais AWS (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY)","error.billing.aws-http":"Falha na solicitação: HTTP {status}. O token pode não ter permissão ce:GetCostAndUsage","host.actualMonthlyBillFromAWS":"Fatura mensal real do AWS Cost Explorer (atraso de cerca de 24 horas)","error.billing.cloudflare-not-configured":"Não configurado: CLOUDFLARE_API_KEY (exige token de conta com permissão de leitura de Billing)","error.billing.cloudflare-account":"Não configurado: CLOUDFLARE_ACCOUNT_ID","error.billing.cloudflare-http":"Falha na solicitação: HTTP {status}. O token exige permissão de leitura de Billing","host.actualMonthlyUsageFromThe":"Uso mensal real da Cloudflare Billable Usage API (Alpha)","error.billing.huggingface-not-configured":"Não configurado: HF_TOKEN (tokens de permissões específicas exigem leitura de Billing)","host.actualMonthlyBillFromHF":"Fatura mensal real da Hugging Face Billing API","error.billing.openai-not-configured":"Não configurado: OPENAI_ADMIN_KEY (o gasto mensal da OpenAI só pode ser lido com uma chave de API de administrador)","host.actualMonthlyBillFromOpenAI":"Gasto real deste mês pela API Costs da OpenAI","ui.credentialOpenaiAdminLabel":"Chave de API de administrador da OpenAI","ui.credentialOpenaiAdminHint":"Uma chave Admin (sk-admin-…) criada em Configurações da organização → Admin keys na plataforma da OpenAI. Serve para ler o gasto deste mês; uma chave de API comum não consegue.","error.billing.anthropic-not-configured":"Não configurado: ANTHROPIC_ADMIN_KEY (o gasto mensal da Anthropic só pode ser lido com uma chave de API de administrador)","error.billing.xai-not-configured":"Não configurado: XAI_MANAGEMENT_KEY (o saldo e as faturas da xAI só podem ser lidos com uma chave de gerenciamento)","error.billing.baseten-not-configured":"Não configurado: BASETEN_API_KEY","error.billing.qiniu-not-configured":"Não configurado: QINIU_API_KEY","host.actualMonthlyBillFromAnthropic":"Gasto deste mês pelo relatório de custos da Anthropic. Conta por dias UTC, e o dia de hoje entra quando termina","host.xaiInvoiceAndPrepaid":"Valor a pagar do período de faturamento atual, pela prévia de fatura da xAI","host.actualMonthlyBillFromBaseten":"Gasto de Model APIs deste mês, pelo resumo de uso da Baseten","host.actualMonthlyBillFromQiniu":"Gasto deste mês na Qiniu com esta chave, a preço de tabela e antes dos pacotes de recursos","ui.credentialAnthropicAdminLabel":"Chave de API de administrador da Anthropic","ui.credentialAnthropicAdminHint":"Uma chave Admin (sk-ant-admin01-…) criada nas configurações da organização do Claude Console. Lê o gasto deste mês; chaves comuns e de workspace não conseguem. Uma conta pessoal precisa criar uma organização antes.","ui.credentialXaiManagementLabel":"Chave de gerenciamento da xAI","ui.credentialXaiManagementHint":"Uma chave de gerenciamento criada em Settings → Management Keys no Grok Console. Lê o saldo pré-pago e a fatura deste período; uma chave de inferência comum não consegue.","ui.credentialQoderPatLabel":"Token de acesso pessoal do Qoder","ui.credentialQoderPatHint":"Um Personal Access Token criado nas configurações da conta Qoder. Os tokens internacional e da China não são intercambiáveis. Uma chave de inferência comum não lê o uso do plano.","ui.credentialQoderCnPatLabel":"Token de acesso pessoal do Qoder CN","ui.credentialQoderCnPatHint":"Um Personal Access Token da conta Qoder China. Só é enviado a openapi.qoder.com.cn e não se mistura com o token internacional.","ui.credentialXfyunCliLabel":"Token da CLI da iFlytek","ui.credentialXfyunCliHint":"O token do login da CLI oficial da iFlytek Astron. Lê o saldo da conta. Uma chave de inferência do MaaS não consegue.","ui.billingCredentialSetupTitle":"Preencha {credential} de {serviceName} em Configurações do plugin → Credenciais de cota; o gasto do mês é atualizado automaticamente ao salvar","ui.billingCredentialSetupText":"{serviceName} precisa de uma credencial própria: {credential}. Adicione-a em Configurações do plugin → Credenciais de cota para mostrar o gasto deste mês.","error.billing.request-failed":"Falha inesperada ao solicitar o faturamento","host.spendSummaryFileMissingArchived":"Arquivo de resumo de gastos ausente: valores arquivados não são incluídos nos totais exibidos. Os detalhes permanecem em usage-archive/ para recuperação manual.","host.spendLedgerCouldNotBe":"Não foi possível salvar o registro de gastos","host.usageLedgerBusy":"Uma resposta ainda está em andamento. Apague os registros de faturamento após sua conclusão.","error.ledger.clear-failed":"Não foi possível apagar todos os registros de faturamento: {value}","error.ledger.snapshot-stale":"Não foi possível salvar os resumos de gastos arquivados: {value}","host.basedOnYourLastSessions":"Com base nas suas últimas {count} sessões","host.estimatedFromSpendingOverThe":"Estimado com base nos gastos dos últimos {SPEND_DAYS} dias","host.patchMustIncludeFieldsOr":"patch deve incluir fields, colors, timeZones ou customText","host.timeZonesMustBeAnObject":"timeZones deve ser um objeto","host.timeZoneMustBeAValid":"O fuso horário deve ser uma zona IANA válida: {key}","host.customTextMustBeAString":"O texto personalizado deve ser uma string","host.customTextTooLong":"O texto personalizado não deve ultrapassar 64 caracteres","host.quotaDisplayModeInvalid":"O modo de porcentagem da assinatura deve ser \"used\" ou \"remaining\"","host.displayCurrencyInvalid":"A moeda de exibição deve ser auto, USD, CNY, EUR, GBP, JPY, HKD ou KRW","host.infoDensityMustBeFullOrCompact":"A exibição deve ser full ou compact","host.fieldsMustBeAnObject":"fields deve ser um objeto","host.unknownFieldId":"Identificador de campo desconhecido: {key}","host.fieldVisibilityMustBeA":"A visibilidade do campo deve ser um booleano: {key}","host.colorsMustBeAnObject":"colors deve ser um objeto","host.colorMustBeAPreset":"A cor deve ser um nome predefinido ou #RRGGBB: {key}","field.anchorGroup.label":"Provedor e modelo","field.anchorGroup.note":"Mostra o provedor e o modelo usados nesta conversa.","field.subServiceGroup.label":"Serviço de assinatura e modelo","field.subServiceGroup.note":"Mostra o serviço de assinatura e o modelo ou plano atual.","field.billingServiceGroup.label":"Serviço de faturamento e modelo","field.billingServiceGroup.note":"Mostra o serviço de faturamento e o modelo atual.","field.customText.label":"Texto personalizado","field.customText.note":"Mostra texto personalizado como nota ou assinatura.","field.mainTime.label":"Hora principal","field.mainTime.note":"Mostra o fuso horário principal; ajuste em Hora e data.","field.worldTime.label":"Hora mundial","field.worldTime.note":"Mostra outro fuso horário.","field.sessionCost.label":"Gastos da sessão","field.sessionCost.note":"Mostra os gastos reais desta sessão, incluindo subagentes.","field.todaySpend.label":"Gasto de hoje","field.todaySpend.note":"Mostra o gasto acumulado de hoje da conta atual do provedor, no horário de Pequim. O uso anterior ao início do registro do plug-in não está incluído.","field.last30dSpend.label":"Últimos 30 dias","field.last30dSpend.note":"Mostra o gasto dos últimos 30 dias. Em telas largas vira uma coluna extra; no celular não ocupa espaço.","field.balance.note":"Mostra o saldo da conta; saldos baixos são destacados em vermelho.","field.period.label":"Período atual","field.period.note":"Em provedores com preços de pico/fora de pico, mostra em qual período estamos.","field.countdown.label":"Próxima mudança de preço","field.countdown.note":"Mostra o tempo até a próxima mudança entre preço de pico e fora de pico.","field.expiry.label":"Validade da assinatura","field.expiry.note":"Exibido quando o provedor informa uma data de expiração.","field.subWindow5h.label":"Cota de 5 horas","field.subWindow5h.note":"Mostra a cota restante do período móvel de 5 horas.","field.subWindowWeek.label":"Cota semanal","field.subWindowWeek.note":"Mostra a cota semanal restante.","field.subWindowMonth.label":"Cota mensal","field.subWindowMonth.note":"Mostra a cota mensal restante.","field.resetCountdown.label":"Redefinição da cota","field.resetCountdown.note":"Mostra o tempo restante até a redefinição da cota atual.","field.subBalance.label":"Saldo ou créditos disponíveis","field.subBalance.note":"Mostra o saldo disponível de contas de pagamento por uso ou os créditos restantes quando a assinatura não tem um período de cota visível.","field.billingSpend.label":"Uso mensal","field.billingSpend.note":"Mostra o uso ou gasto real do período de faturamento atual.","field.budget.label":"Status do orçamento","field.budget.note":"Exibido quando o provedor informa uma porcentagem do orçamento.","field.freeQuota.label":"Cota gratuita","field.freeQuota.note":"Exibido quando o provedor oferece uma cota gratuita, com a quantidade restante e o horário de redefinição.","field.nativeActivity.label":"Estatísticas da sessão","field.nativeActivity.note":"Mostra o botão nativo de estatísticas da sessão do Harness (turnos, etapas, velocidade de saída). Clique no botão para ver os detalhes; aparece apenas no modo completo.","field.nativeUsage.label":"Uso","field.nativeUsage.note":"Mostra o botão nativo de uso do Harness (total de tokens, acertos do cache). Clique no botão para ver os detalhes; aparece apenas no modo completo.","field.turnsSteps.label":"Turnos e etapas","field.turnsSteps.note":"Mostra os turnos e etapas desta sessão.","field.llmTime.label":"Tempo do modelo","field.llmTime.note":"Mostra o tempo total de inferência do modelo.","field.toolTime.label":"Tempo das ferramentas","field.toolTime.note":"Mostra o tempo total de execução das ferramentas.","field.avgTTFT.label":"Tempo médio até o primeiro token","field.avgTTFT.note":"Mostra o tempo médio até o primeiro token nas etapas do modelo desta sessão.","field.outputSpeed.label":"Velocidade de saída","field.outputSpeed.note":"Mostra a velocidade média de saída nas etapas do modelo que informam uso nesta sessão (tok/s).","field.cacheHit.note":"Mostra a taxa de acertos do cache de prompts.","field.tokensIO.label":"Tokens de entrada / saída","field.tokensIO.note":"Mostra o total de tokens de entrada e saída desta sessão.","field.contextUsage.label":"Uso do contexto","field.contextUsage.note":"Mostra o uso do contexto; quanto mais cheio o anel, menos espaço resta para escrever.","ui.contextAria":"{percent} do contexto usado","ui.contextUsed":"Contexto usado","ui.contextSystem":"Prompt do sistema","ui.contextTools":"Definições de ferramentas","ui.contextMessages":"Mensagens da conversa","ui.contextFigures":"~{used} / {window}","number.thousand":"{value}K","number.million":"{value}M","group.native":"Informações nativas","group.plugin":"Informações do plugin","group.notice":"Avisos","group.native.desc":"Campos que a barra do DSH já tinha. Ficam na linha de estatísticas nativa, visível apenas no modo completo.","group.native.desc.pills":"Os dois botões nativos do Harness. Mostre ou oculte cada um; clique em um botão para ver os detalhes. Eles aparecem apenas no modo completo.","group.plugin.desc":"Campos adicionados por este plugin, incluindo o anel de contexto integrado. Ficam na linha principal, visível nos dois modos.","section.identity.label":"Provedor e modelo","section.identity.desc":"Exibido com qualquer forma de pagamento: o serviço e o modelo usados nesta conversa.","section.subscription.label":"Assinatura: plano mensal com cota incluída","section.subscription.desc":"Um plano como ChatGPT preenche apenas estes itens: períodos de cota, redefinição, data de expiração e saldo disponível.","section.balance.label":"Saldo pré-pago: recarregue e o uso é descontado","section.balance.desc":"Estes provedores preenchem apenas estes itens: saldo, gastos da sessão, período atual e próxima mudança de preço.","section.billing.label":"Uso faturado: use primeiro, pague mensalmente","section.billing.desc":"Estes provedores preenchem apenas estes itens: uso do mês, orçamento e cota gratuita.","section.common.label":"Itens gerais","section.common.desc":"Sem relação com o faturamento, úteis em qualquer provedor: texto personalizado, relógios e uso do contexto.","ui.listSeparator":", ","ui.sentenceEnd":".","ui.fieldErrorPrefix":"\"{label}\": ","ui.turnCount":"{count} turno","ui.turnCountPlural":"{count} turnos","ui.stepCount":"{count} etapa","ui.stepCountPlural":"{count} etapas","ui.mainTimeZone":"Fuso horário principal","ui.worldTimeZone":"Fuso horário mundial","ui.customTextTitle":"Texto personalizado","ui.customTextPlaceholder":"Digite um texto (até 64 caracteres)","ui.searchPlaceholder":"Buscar por nome ou descrição…","ui.searchFieldsLabel":"Buscar conteúdo visível","ui.searchResultCount":"{count} encontrados","ui.enabledFieldsCount":"{count} ativados","ui.noSearchResults":"Nenhuma configuração correspondente encontrada","ui.mainTime":"Hora principal","ui.worldTime":"Hora mundial","ui.customText":"Texto personalizado","language.title":"Idioma","language.description":"Siga o idioma do DSH ou escolha um idioma para este plugin neste navegador.","language.auto":"Seguir DSH","language.saveFailed":"Não foi possível salvar a preferência de idioma. Permita o armazenamento local e tente novamente."},"fr":{"meta.title":"Barre d’informations inférieure","meta.description":"Affiche le modèle actuel, le solde et les dépenses sous la zone de saisie.","ui.requestTimedOut":"Délai de la requête dépassé","ui.requestCanceled":"Requête annulée","ui.couldNotParseResponse":"Impossible d’analyser la réponse","ui.rpcFailed":"Échec RPC","ui.refreshFailed":"Échec de l’actualisation","color.red":"Rouge","color.green":"Vert","color.blue":"Bleu","color.purple":"Violet","color.orange":"Orange","color.neutral":"Neutre","ui.pleaseTryAgainLater":"Veuillez réessayer plus tard","ui.restoreDefaultColor":"Rétablir la couleur par défaut","ui.infoBarSettings":"Barre d’informations","ui.settingsAreTemporarilyUnavailable":"Les paramètres sont temporairement indisponibles","ui.loadingInfoBarSettings":"Chargement des paramètres…","ui.couldNotLoadInfoBar":"Impossible de charger les paramètres de la barre d’informations : ","ui.changesAppliedButCouldNot":"Appliqué, mais impossible d’enregistrer localement : ","ui.unknownReason":"Raison inconnue","ui.couldNotSave":"{errorPrefix}Impossible d’enregistrer : {value}","ui.color":"Couleur de « {value} » : ","ui.hasAnInvalidColorEnter":"La couleur de « {value} » est invalide. Saisissez #RRGGBB (par exemple, #0044CC).","ui.defaultColorsRestored":"Couleurs par défaut rétablies","ui.defaultLabelsRestored":"Affichage par défaut rétabli","ui.couldNotReset":"Impossible de réinitialiser : {value}","ui.show":"Afficher {label}","ui.clickToHide":"Cliquer pour masquer","ui.clickToShow":"Cliquer pour afficher","ui.presetColor":"Couleur prédéfinie de {label}","ui.customColor":"Couleur personnalisée de {label}","ui.customColorOpenColorPicker":"Couleur personnalisée (ouvrir le sélecteur)","ui.customColorItem":"Personnalisée…","ui.colorSwatchLabel":"Couleur de {label}","ui.hexColor":"Couleur hexadécimale de {label}","ui.expand":"Développer","ui.collapse":"Réduire","ui.saving":"Enregistrement…","ui.processing":"Traitement…","ui.visibleFields":"Informations à afficher","ui.visibleFieldsDesc":"Les commutateurs d'affichage et les couleurs de chaque élément de la barre sont ici, regroupés et repliables.","ui.preview":"Aperçu","ui.densityTitle":"Densité","ui.densityDesc":"Colonnes et détail du panneau suivent ce réglage","ui.densityHint":"Standard affiche compte, session et contexte ; minimal garde compte et contexte.","ui.appearance":"Apparence","ui.advancedDesc":"Texte personnalisé, langue, fuseaux et boutons natifs","ui.infoDetails":"Détails","ui.account":"Compte","ui.refresh":"Actualiser","ui.advanced":"Avancé","ui.colors":"Couleurs","ui.presetMinimal":"Minimal","ui.presetStandard":"Standard","ui.presetFull":"Complet","ui.percent":"Part","number.compactK":"k","number.compactM":"M","number.compactB":"Md","number.compactWan":"k","number.compactYi":"M","ui.timeDateTitle":"Heure et date","ui.timeDateDesc":"Fuseaux horaires de l’heure principale et mondiale.","ui.customTextSectionDesc":"Affiche une ligne de texte personnalisé dans la barre d’informations.","ui.resetConfirmTitle":"Réinitialiser les paramètres de la barre d’informations","ui.resetConfirmDescFields":"Rétablit tous les choix d’affichage par défaut. Les couleurs personnalisées sont conservées et le changement est immédiat.","ui.resetConfirmDescColors":"Toutes les couleurs personnalisées seront effacées et les couleurs par défaut rétablies. Les choix des champs sont conservés. L’effet sur la barre d’informations est immédiat.","ui.resetConfirmAcknowledge":"Je comprends que cette réinitialisation est irréversible","ui.resetConfirmCancel":"Annuler","ui.resetConfirmConfirm":"Réinitialiser","ui.resetLabels":"Rétablir l’affichage","ui.resetColors":"Rétablir les couleurs","ui.resetRowTitle":"Rétablir les valeurs par défaut","ui.resetRowDesc":"Rétablir les éléments affichés ou les couleurs par défaut.","ui.customTextCount":"{value}/64 caractères","ui.couldNotDisplayInfoBar":"Impossible d’afficher les paramètres de la barre d’informations : {value}","ui.dataAndBilling":"Données de facturation","ui.dataAndBillingDesc":"Exporter ou effacer les relevés d’utilisation et de dépenses enregistrés par ce plugin.","ui.exportBillingRecords":"Exporter la facturation","ui.exportBillingRecordsDesc":"Exporter les relevés en fichier CSV ou JSON.","ui.exportBillingCsv":"Exporter en CSV","ui.exportBillingJson":"Exporter en JSON","ui.clearBillingRecords":"Effacer la facturation","ui.clearBillingRecordsDesc":"Cette action est irréversible.","ui.clearBillingRecordsConfirm":"Effacer tous les relevés de facturation enregistrés par ce plugin ? Exportez-les d’abord. Cette action est irréversible, mais les paramètres et les informations de connexion seront conservés.","ui.exportedBillingRecords":"{count} relevés de facturation exportés ({format})","ui.exportDownloadStarted":"Téléchargement de {count} relevés ({format}).","ui.noBillingRecordsToExport":"Aucun relevé de facturation à exporter.","ui.exportFailed":"Échec de l’exportation : {value}","ui.exportIncomplete":"Certains anciens relevés de facturation n’ont pas pu être lus : {value}. Rien n’a été exporté ; réessayez plus tard.","ui.clearFailed":"Impossible d’effacer les relevés de facturation : {value}","ui.clearFailedWithoutDetails":"Les relevés de facturation n’ont pas pu être entièrement effacés","ui.clearedBillingRecords":"{count} relevés de facturation effacés","ui.clearCanceled":"Annulé","ui.exportNotSupported":"Le téléchargement de fichiers n’est pas pris en charge dans cet environnement.","ui.weekly":"Hebdomadaire","ui.monthly":"Mensuel","ui.window":"Période","ui.quotaDisplayUsed":"Utilisé","ui.quotaDisplayRemaining":"Restant","ui.quotaDisplayModeTitle":"Pourcentage de quota de l’abonnement","ui.displayCurrencyTitle":"Devise d’affichage","ui.displayCurrencyDesc":"Automatique : chaque montant s’affiche dans sa devise de facturation. Si vous choisissez une devise, les montants sont convertis avec un taux approximatif intégré (pas en temps réel) ; les montants convertis sont précédés de ~.","ui.displayCurrencyAuto":"Automatique (devise de facturation)","ui.pricingCatalogTitle":"Catalogue des prix","ui.pricingCatalogVerified":"Dernière vérification : {time}","ui.pricingCatalogBuiltin":"Prix intégrés vérifiés le {date}","ui.pricingCatalogStale":"Le catalogue a été vérifié pour la dernière fois {time}, il y a plus de 7 jours ; à titre indicatif uniquement","ui.pricingCatalogHolidaysExpired":"Le calendrier des jours fériés ne couvre que jusqu’en {year} ; les jours fériés ouvrés de cette année-là pourraient être facturés au tarif plein","ui.quotaDisplayModeDesc":"Afficher les quotas de l’abonnement restants ou utilisés. L’alerte de quota faible se déclenche toujours lorsqu’il reste moins de 20 %.","ui.windowUsedRemaining":"Période {label} : {usedPercent} % utilisés ({value} % restants)","ui.windowUsedRemainingResets":"Période {label} : {usedPercent} % utilisés ({value} % restants) · Réinitialisation {value4}","ui.minimax":"MiniMax","ui.supportsImageInput":"Prend en charge les images en entrée.","ui.vision":"Vision","ui.unknown":"Inconnu","ui.unknownModel":"Modèle inconnu","ui.modelSelectionPending":"Lecture du modèle actuel","ui.modelCapabilityPending":"Vérification de la prise en charge des images","ui.pluginVersion":"\nVersion du plugin : {current}","ui.provider":"Fournisseur : {provLabel} {modelLabel}\n","ui.pricingPeakOffPeakBeijing":"Tarification : heures pleines/creuses (heure de Pékin ; heures pleines en semaine 09:00-12:00 et 14:00-18:00 ; heures creuses le week-end et les jours fériés chinois)","ui.pricingFixed":"Tarification : fixe","ui.pricingNotListedUsingDefaults":"Tarification : non publiée ; dépenses non calculées","ui.zhipu":"Zhipu","ui.xiaomiMiMo":"Xiaomi MiMo","ui.commandCode":"Command Code","ui.qwenTokenPlan":"Qwen Token Plan","ui.kimiCoding":"Kimi Coding","ui.subscription":"Abonnement","ui.noSubscriptionFound":"Ce compte ne dispose d’aucun quota d’abonnement {serviceName} lisible. Vérifiez que l’abonnement est acheté et actif.","ui.cloudBilling":"Facturation cloud","ui.plan":"\nFormule : {plan}","ui.expiresLocalTime":"\nExpiration : {value} (heure locale)","ui.subscriptionServiceModel":"Service d’abonnement : {serviceName}\nModèle : {rawModelLabel}{planLine}{expiryLine}{versionLine}","ui.balanceLookupIsNotYet":"Le solde de ce fournisseur n’est pas encore disponible.","ui.notSupported":"Non pris en charge","ui.accountDataUnavailable":"Aucune donnée de compte publique","ui.accountDataUnavailableDetail":"Ce fournisseur est pris en charge pour la reconnaissance du modèle et le suivi local de l’utilisation, mais ne propose aucun point d’accès public au solde ou au quota que le plugin puisse lire en toute sécurité.","ui.notConfigured":"Non configuré : ","ui.notConfiguredConfigureItIn":"Non configuré : {credName}. Configurez-le dans Paramètres → Modèles.","ui.notConfiguredSettingsModels":"{credName} n’est pas configuré. Ajoutez-le dans Paramètres → Modèles.","ui.accountSignedOut":"Compte déconnecté","ui.accountSignedOutHow":"Connectez-vous à votre compte DeepSeek dans les paramètres DSH, rubrique Compte, et le solde apparaîtra ici.","ui.balance":"Solde : {symbol}{value}","ui.balanceDetailToppedUp":"Solde rechargé : {symbol}{value}","ui.balanceDetailGranted":"Solde offert : {symbol}{value}","ui.balance.pushBalanceGroups":"Solde","ui.low":"Faible","ui.balanceIsTemporarilyUnavailableShowing":"Le solde est temporairement indisponible. Les dernières données sont affichées ; une nouvelle tentative aura lieu automatiquement.","ui.couldNotLoadBalanceCheck":"Impossible de charger le solde. Vérifiez votre connexion et votre clé API.","ui.balanceUnavailable":"Solde indisponible","ui.beijingTime":"Heure de Pékin : ","ui.peakPrice":"Tarif heures pleines","ui.offPeakPrice":"Tarif heures creuses","ui.input":": entrée ¥","ui.mCachedInput":"/M · entrée en cache ¥","ui.mOutput":"/M · sortie ¥","ui.beijingTimeSwitchesTo":"Heure de Pékin : {atLabel}, passage en ","ui.until":"Jusqu’à ","ui.offPeak":"heures creuses","ui.peak":"heures pleines","ui.today":"Aujourd’hui {symbol}{value}","ui.lastDays":"30 derniers jours {symbol}{value}","ui.allTime":"Total {symbol}{value}","ui.sessionIncludingSubagents":"Session {costTxt} (sous-agents inclus){value}","ui.session":"Session","ui.thisChat":"Cette conversation","ui.sessionCostSince":"Comptabilisé depuis {time} ; l'usage antérieur à l'activation du plugin n'est pas inclus.","ui.spendIsTemporarilyUnavailableChat":"Les dépenses sont temporairement indisponibles. La conversation n’est pas affectée.","ui.spendUnavailable":"Dépenses indisponibles","ui.noSignInCredentialsFound":"Aucun identifiant de connexion trouvé pour {serviceName}. Veuillez autoriser à nouveau.","ui.credentialsHaveExpiredPleaseReauthorize":"Les identifiants {serviceName} ont expiré. Veuillez autoriser à nouveau.","ui.deniedAccessReauthorizeOrTry":"{serviceName} a refusé l’accès. Autorisez à nouveau ou réessayez plus tard.","ui.rateLimitReachedPleaseTry":"Limite de requêtes de {serviceName} atteinte. Réessayez plus tard.","ui.timedOutCheckYourConnection":"Délai de {serviceName} dépassé. Vérifiez la connexion et réessayez.","ui.returnedAnUnrecognizedResponsePlease":"{serviceName} a renvoyé une réponse non reconnue. Réessayez plus tard.","ui.isTemporarilyUnavailableCheckYour":"{serviceName} est temporairement indisponible. Vérifiez la connexion et réessayez.","ui.subscriptionExpiresLocalTime":"Expiration de l’abonnement : {value} (heure locale)","ui.expires":"Expiration","ui.subscriptionSource":"Source de l’abonnement : {value} (","ui.prepaidBalance":"Solde disponible","ui.billingPrepaidBalance":"Solde prépayé : {value}","ui.availableBalanceLabel":"Solde disponible","ui.remainingCredits":"Crédits restants","ui.availableBalance":"Solde disponible : {balTxt}","ui.availableCredits":"Crédits restants : {value}","ui.tokenPassRemaining":"Token Pass restant : {value}","ui.subscriptionSource.titleLines":"Source de l’abonnement : {value}","ui.windowRemainingUsed":"Période {label} : {value} % restants ({usedPercent} % utilisés)","ui.resetsResetsIn":" · Réinitialisation {value} · Dans {value2}","ui.windowRemainingUsedResets":"Période {label} : {value} % restants ({usedPercent} % utilisés) · Réinitialisation {value4}","ui.resetsIn":"Réinitialisation dans","ui.configureItInSettingsModels":". Configurez-le dans Paramètres → Modèles.","ui.deniedAccessTheTokenMay":"{serviceName} a refusé l’accès : le jeton n’a peut-être pas l’autorisation de lire la facturation.","ui.billingIsTemporarilyUnavailableCheck":"La facturation {serviceName} est temporairement indisponible. Vérifiez la connexion et les autorisations, puis réessayez.","ui.billingSource":"Source de facturation : {value}","ui.thisMonthSSpend":"Dépenses du mois : {symbol}{value}","ui.budgetUsed":"Budget utilisé : {value} %","ui.dailyFreeQuotaRemaining":"Quota gratuit quotidien restant : {value}","ui.thisMonth":"Ce mois-ci","ui.thisMonthSUsage":"Utilisation du mois","ui.budget":"Budget","ui.free":"Gratuit","ui.resetsIn.pushBillingGroups":"{value} · Réinitialisation dans {value2}","ui.billingServiceModel":"Service de facturation : {serviceName}\nModèle : {modelLabel}{versionLine}","ui.pricing":"Tarification","ui.spend":"Dépenses","ui.mode":"Mode","ui.subscriptionQuota":"Quota d’abonnement","ui.billing":"Facturation","ui.temporarilyUnavailableKeepingTheLast":": temporairement indisponible. Les dernières données sont conservées ; nouvelle tentative automatique.","ui.spendJournalSavedButThe":"Journal des dépenses enregistré, mais le relevé lisible n’a pas été mis à jour : ","ui.thisSpendRecordWasNot":"Cette dépense n’a pas été enregistrée et ne sera pas ajoutée aux totaux : ","ui.ledgerUpdatePending":"Mise à jour du relevé en attente","ui.spendNotSaved":"Dépense non enregistrée","ui.versionAndUpdateTitle":"Version et mises à jour","ui.versionAndUpdateDesc":"Les mises à jour remplacent uniquement les fichiers du plugin ; les relevés de facturation et les paramètres sont conservés.","ui.versionUnavailable":"Le DSH en cours d’exécution n’a pas encore chargé cette version du plugin ; seule cette ligne peut donc être affichée. Redémarrez DSH pour voir la version active, le mode de mise à jour et le bouton de vérification.","ui.versionRunning":"Version active {version}","ui.versionLatest":"Dernière version {version}","ui.versionLastCheck":"Dernière vérification {time}","ui.versionUnknown":"Inconnue","ui.timeJustNow":"à l’instant","ui.timeMinutesAgo":"il y a {n} min","ui.timeHoursAgo":"il y a {n} h","ui.timeDaysAgo":"il y a {n} j","ui.autoUpdateTitle":"Méthode de mise à jour","ui.updateModeAutoDesc":"Vérifie et installe au démarrage de DSH. En cours d’utilisation, une vérification manuelle demande confirmation avant l’installation.","ui.updateModeManualDesc":"N’installe rien au démarrage. En cours d’utilisation, une vérification manuelle demande confirmation avant l’installation.","ui.updateModeAuto":"Mises à jour automatiques","ui.updateModeManual":"Mises à jour manuelles","ui.updateConfirm":"La version {version} est disponible. Mettre à jour le plugin maintenant ? Redémarrez DSH pour l’appliquer.","ui.updateConfirmTitle":"Installer la nouvelle version ?","ui.updateConfirmAcknowledge":"J'ai compris la note ci-dessus","ui.updateConfirmCancel":"Annuler","ui.updateConfirmConfirm":"Confirmer","ui.updateCheckNow":"Vérifier maintenant","ui.updateChecking":"Vérification…","ui.updateInstallNow":"Mettre à jour vers {version}","ui.updateInstalling":"Mise à jour vers {version}…","ui.updateAvailableNow":"La version {version} est prête ; vous pouvez la mettre à jour maintenant.","ui.updateRollbackFailed":"Le retour à la version précédente a échoué, car aucune sauvegarde utilisable n’existe. Désinstallez puis réinstallez depuis la page des plugins.","ui.updateHostOutdated":"Cette action n’a pas été exécutée : le DSH en cours utilise encore l’ancienne logique de mise à jour. Redémarrez DSH pour que le bouton fonctionne.","ui.updateUpToDate":"À jour.","ui.updateDisabled":"Les mises à jour automatiques sont indisponibles ici","ui.updateDisabledWhy":"Les mises à jour automatiques nécessitent une installation dans le dossier des plugins DSH. Cette copie provient du code source ou d’un lien ; utilisez la commande de mise à jour d’origine.","ui.updatePendingRestart":"Mise à jour vers {version} effectuée. Redémarrez DSH pour l’activer.","ui.updateFailed":"La dernière mise à jour a échoué","ui.updateFallbackWhy":"Si la nouvelle version pose problème, vous pouvez revenir à la précédente.","ui.updateHoldWhy":"Vous avez bloqué cette version ; elle ne sera pas installée automatiquement.","ui.updateErrorIncompleteDownload":"Le téléchargement était incomplet (connexion interrompue). Cette mise à jour a été abandonnée ; votre version reste intacte.","ui.updateErrorIntegrityMismatch":"Le contrôle de sécurité du paquet de mise à jour a échoué ; la mise à jour a été abandonnée. Votre version reste intacte.","ui.updateErrorDownloadFailed":"Impossible de joindre le serveur de mise à jour. Réessayez plus tard.","ui.updateErrorTooLarge":"Le paquet de mise à jour était anormalement volumineux ; la mise à jour a été abandonnée.","ui.updateErrorPayloadMismatch":"Le paquet de mise à jour ne correspondait pas à son numéro de version ; la mise à jour a été abandonnée.","ui.updateErrorPayloadUnsafe":"Le paquet de mise à jour contenait un chemin de fichier inattendu ; la mise à jour a été abandonnée.","ui.updateErrorCheckFailed":"La vérification de version a échoué, peut-être à cause du réseau.","ui.updateErrorUnknown":"La mise à jour a échoué. Les détails figurent dans le journal de mise à jour.","ui.updateRollback":"Revenir à la version précédente","ui.updateRolledBack":"Retour à la version précédente {version} effectué.","ui.updateDowngradePending":"La version sur le disque {version} est plus ancienne que la version en cours {running}. Redémarrez DSH pour revenir à {version}.","ui.updateHeld":"La version {version} est bloquée et ne sera pas installée automatiquement.","ui.updateAllowHeld":"Autoriser la mise à jour vers {version}","ui.updateRestartBadge":"Redémarrer pour appliquer","ui.updateFailedBadge":"Échec de mise à jour","ui.whatsNewMany":"{count} nouveautés","ui.whatsNewDismiss":"Ignorer","ui.whatsNewRecord":"Historique des mises à jour","ui.whatsNewPending":"Nouveautés de {version}","ui.whatsNewFullLog":"Journal complet sur GitHub","ui.credentialsTitle":"Identifiants de quota","ui.credentialCardCrashed":"La section des identifiants de quota n'a pas pu s'afficher. Les autres réglages ne sont pas affectés ; actualisez la page ou redémarrez DSH pour récupérer.","ui.credentialGuide":"Seuls les fournisseurs qui exigent des identifiants de quota supplémentaires apparaissent ici ; associez les clés de modèles dans Réglages DSH → Modèles.","ui.credentialSummaryBound":"{count} fournisseurs liés ({names})","ui.credentialSummaryNone":"Aucun identifiant de quota lié détecté","ui.credentialOthers":"Autres fournisseurs ({count})","ui.credentialBoundGroup":"Liés ({count})","ui.credentialNoneBound":"Aucun fournisseur lié détecté ; ouvrez « Autres fournisseurs » pour ajouter des identifiants.","ui.quotaCredentialSetupTitle":"Renseignez {credential} de {serviceName} dans Réglages du plugin → Identifiants de quota ; le quota s'actualise automatiquement après enregistrement","ui.quotaCredentialSetupText":"Ce fournisseur nécessite un identifiant de quota dédié : {credential}. Ouvrez Réglages du plugin → Identifiants de quota et renseignez-le pour afficher le quota","ui.credentialsDesc":"Les fournisseurs nécessitant leurs propres identifiants en lecture seule se renseignent ici ; les valeurs vont dans les identifiants DSH (.credentials.yaml local, mode 0600), pas dans les réglages du plugin.","ui.credentialAlibabaIdLabel":"Alibaba Cloud AccessKey ID","ui.credentialAlibabaIdHint":"AccessKey ID d’un compte Alibaba Cloud ou d’un utilisateur RAM, utilisé pour interroger la quota Token Plan.","ui.credentialAlibabaSecretLabel":"Alibaba Cloud AccessKey Secret","ui.credentialAlibabaHint":"L'utilisateur RAM doit avoir AliyunTokenPlanReadOnlyAccess et AliyunBSSReadOnlyAccess, ainsi que l'autorisation de forfait d'abonnement attribuée dans la Gestion des comptes de la console Bailian ; les pourcentages mensuels de l'offre individuelle exigent aussi modelstudio:GenerateCLIAccessToken. Les clés des offres d'inférence (sk-sp-…) ne permettent pas de lire la quota.","ui.credentialKimiKeyLabel":"Kimi API Key","ui.credentialKimiHint":"KIMI_API_KEY, uniquement pour interroger la quota Kimi For Coding ; la connexion aux modèles Kimi se fait toujours dans Réglages DSH → Modèles.","ui.credentialKimiLoginReused":"Connexion DSH réutilisée (aucune clé nécessaire)","ui.credentialGenericLabel":"{provider} · {ref}","ui.credentialGenericHint":"Clé du fournisseur. Laisser vide pour continuer d’utiliser la clé de même nom dans les Réglages DSH.","ui.credentialConfigured":"Configuré ({source})","ui.credentialNotConfigured":"Non configuré","ui.credentialSourceFile":"fichier d’identifiants local","ui.credentialSourceEnv":"variable d’environnement","ui.credentialSourceOther":"autre source","ui.credentialSourceProjectEnv":"fichier .env du projet","ui.credentialSourceUserEnv":"fichier .env de l’utilisateur","ui.credentialPlaceholder":"Collez la valeur puis enregistrez","ui.credentialSave":"Enregistrer","ui.credentialClear":"Effacer","ui.credentialSaved":"Enregistré. La barre d’informations se met à jour immédiatement.","ui.credentialCleared":"Effacé","ui.credentialInvalidValue":"Format invalide : pas d’espaces ni de retours à la ligne.","ui.credentialWriteFailed":"L’enregistrement a échoué. Réessayez plus tard.","ui.credentialWriteUnsupported":"Cet hôte ne peut pas stocker d’identifiants ici ; configurez plutôt les variables d’environnement du même nom.","ui.credentialStorageHint":"Les identifiants vont uniquement dans le magasin d’identifiants DSH (fichier local .credentials.yaml, permissions 0600). Les réglages du plugin ne sont pas modifiés et les valeurs enregistrées ne sont jamais réaffichées.","ui.credentialFootnote":"Les clés des fournisseurs de solde et de facturation cloud se règlent dans Réglages DSH → Modèles et ce plugin les réutilise ; les fournisseurs qui lisent une connexion locale (Codex, etc.) n’ont rien à saisir ici non plus.","ui.tools":"Outils","ui.avgTTFT":"TTFT moyen","ui.cacheHit":"Succès du cache","ui.cacheHitScope":"Par jeton : {hit} succès / {miss} échecs ({percent} % de succès).\nPérimètre : agent principal de cette session uniquement, hors sous-agents.","ui.tokenScope":"Les entrées/sorties cumulent uniquement l’agent principal de cette session (hors sous-agents) ; les dépenses de session incluent les sous-agents.","ui.spendPartlyUnpriced":"Certains appels n’ont aucun tarif publié (aucun tarif d’un autre modèle n’est substitué) ; le coût réel dépasse le montant affiché.","ui.input.BottomInfoBar":"Entrée","ui.output":"Sortie","ui.savingView":"Enregistrement de l’affichage…","ui.clickToSwitchFullCompact":"Cliquer pour basculer entre affichage complet et compact","ui.pressEnterOrSpaceFor":"Appuyez sur Entrée ou Espace pour l’affichage compact.","ui.pressEnterOrSpaceFor.BottomInfoBar":"Appuyez sur Entrée ou Espace pour l’affichage complet.","host.hour":"5 heures","host.unknownProvider":"Fournisseur inconnu","error.subscription.request-failed":"Échec inattendu de la requête de quota d’abonnement","host.settingsFileCouldNotBe":"Impossible d’enregistrer le fichier de paramètres","error.settings.save-failed":"Impossible d’enregistrer settings.json : {value}","error.balance.credentials":"Impossible de lire les identifiants","error.balance.not-configured":"Non configuré : {credential}","error.balance.account-signed-out":"Le compte intégré est déconnecté","error.balance.account-unavailable":"Cet hôte n’a aucun service de compte intégré","error.balance.account-request-failed":"Impossible de récupérer le solde du compte intégré","error.request.http":"Échec de la requête : HTTP {status}.","error.request.parse":"Format de réponse inattendu","error.subscription.not-connected":"L’abonnement ChatGPT n’est pas connecté : identifiants introuvables dans ~/.codex/auth.json. Installez dsh-chatgpt-sub et connectez-vous.","error.subscription.credentials-missing":"Les identifiants d’abonnement ChatGPT ne contiennent pas id_token. Installez dsh-chatgpt-sub et autorisez à nouveau.","error.subscription.app-auth-denied":"ChatGPT a refusé l'accès à la consultation du quota. Autorisez-le à nouveau sur la page de compte de l'application DSH.","error.subscription.app-auth-expired":"L'autorisation ChatGPT a expiré. Autorisez-la à nouveau sur la page de compte de l'application DSH.","error.subscription.app-auth-network":"Impossible de joindre le service de quota ChatGPT. Vérifiez le réseau puis réessayez.","error.subscription.app-auth-not-signed-in":"ChatGPT n'est pas encore connecté. Autorisez-le sur la page de compte de l'application DSH, puis actualisez.","error.subscription.app-auth-rate-limited":"La consultation du quota ChatGPT est limitée en fréquence. Réessayez dans un instant.","error.subscription.app-auth-unavailable":"Le service de quota ChatGPT n'a renvoyé aucune donnée exploitable. Réessayez dans un instant.","error.subscription.app-auth-unsupported":"Cette version de DSH ne peut pas consulter le quota ChatGPT. Mettez à jour l'application DSH.","error.subscription.opencode-not-configured":"OpenCode Go n’est pas configuré. Définissez OPENCODE_GO_API_KEY ou utilisez le fichier auth.json d’opencode.","error.subscription.commandcode-not-configured":"Command Code n’est pas configuré. Définissez COMMAND_CODE_API_KEY, CMD_API_KEY, ou connectez-vous via la CLI Command Code.","error.subscription.commandcode-auth-failed":"Les identifiants Command Code ont été refusés. Reconnectez-vous ou mettez à jour la clé API.","error.subscription.commandcode-unrecognized":"Command Code a renvoyé un format de quota non reconnu ; les données précédentes ont été conservées.","error.subscription.openkodo-not-configured":"OpenKodo n'est pas configuré. Définissez OPENKODO_API_KEY dans les réglages DSH → Modèles.","error.subscription.openkodo-auth-failed":"La clé API OpenKodo n'est plus valide. Veuillez la mettre à jour.","error.subscription.openkodo-unrecognized":"OpenKodo a renvoyé un format de quota non reconnu (l'API a peut-être changé). Conservation des dernières données.","error.subscription.openkodo-no-plan":"Ce compte OpenKodo n'a pas d'offre active, il n'y a donc aucune fenêtre de quota à afficher.","error.subscription.volcengine-not-configured":"AK/SK Volcengine Ark non configurés. Ajoutez VOLC_ACCESS_KEY / VOLC_SECRET_KEY dans Identifiants de quota des réglages du plugin.","error.subscription.volcengine-auth-failed":"L'AK/SK Volcengine Ark est invalide ou sans accès en lecture seule. Vérifiez l'AccessKey et accordez ArkReadOnlyAccess.","error.subscription.volcengine-unrecognized":"Volcengine Ark a renvoyé un format de quota non reconnu (l'API a peut-être changé). Conservation des dernières données.","error.subscription.volcengine-no-plan":"Ce compte Volcengine Ark n'a pas d'Agent Plan / Coding Plan actif, il n'y a donc aucune fenêtre de quota à afficher.","ui.credentialVolcengineIdLabel":"AccessKey ID Volcengine","ui.credentialVolcengineIdHint":"AccessKey ID d'un compte Volcengine ou d'un sous-utilisateur IAM, utilisé pour consulter le quota du plan Ark.","ui.credentialVolcengineSecretLabel":"AccessKey Secret Volcengine","ui.credentialVolcengineHint":"Le sous-utilisateur a besoin de la politique ArkReadOnlyAccess. Les clés d'inférence du plan ne lisent pas le quota ; l'API de contrôle exige une signature AK/SK.","error.subscription.clinepass-not-configured":"ClinePass non configuré. Définissez CLINE_API_KEY dans Réglages DSH → Modèles.","error.subscription.clinepass-auth-failed":"La clé API ClinePass est invalide. Mettez-la à jour.","error.subscription.clinepass-unrecognized":"ClinePass a renvoyé un format de quota non reconnu (l'API a peut-être changé). Conservation des dernières données.","error.subscription.clinepass-no-plan":"Ce compte ClinePass n'a pas d'offre active, il n'y a donc aucune fenêtre de quota à afficher.","error.subscription.stepfun-plan-not-configured":"StepFun Step Plan non configuré. Définissez STEP_PLAN_API_KEY dans Réglages DSH → Modèles.","error.subscription.stepfun-plan-auth-failed":"La clé API StepFun Step Plan est invalide. Mettez-la à jour.","error.subscription.stepfun-plan-unrecognized":"StepFun Step Plan a renvoyé un format de quota non reconnu (l'API a peut-être changé). Conservation des dernières données.","error.subscription.stepfun-plan-no-plan":"Ce compte StepFun n'a pas de Step Plan actif, il n'y a donc aucune fenêtre de quota à afficher.","error.subscription.provider-no-key":"{provider} n'est pas configuré. Veuillez définir {credential}.","error.subscription.provider-auth":"L'identifiant {provider} est invalide ou sans permission. Vérifiez {credential}.","error.subscription.provider-unrecognized":"{provider} a renvoyé un format de quota non reconnu (l'API a peut-être changé). Conservation des dernières données.","error.subscription.provider-no-plan":"Ce compte {provider} n'a pas de plan actif, il n'y a donc aucune fenêtre de quota à afficher.","ui.credentialZenmuxLabel":"Clé API de gestion ZenMux","ui.credentialZenmuxHint":"Une Management API Key créée dans la console ZenMux pour lire le quota d'abonnement. Les clés d'inférence standard ne peuvent pas le lire.","ui.credentialGatewayUrlLabel":"URL du site gateway","ui.credentialGatewayUrlHint":"L'URL de votre site New API / One API / Sub2API, ex. https://www.packyapi.com (sans /v1).","ui.credentialGatewayKeyLabel":"API Key du gateway","ui.credentialGatewayHint":"La clé API de ce site. Elle n'est envoyée qu'à l'URL ci-dessus pour lire le quota, jamais stockée ni envoyée ailleurs.","error.subscription.tencent-not-configured":"SecretId/SecretKey Tencent Cloud non configurés. Définissez TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY dans Identifiants de quota des réglages du plugin.","error.subscription.tencent-auth-failed":"Le SecretId/SecretKey Tencent Cloud est invalide ou sans accès en lecture seule. Vérifiez la clé et accordez l'autorisation TokenHub en lecture seule.","error.subscription.tencent-unrecognized":"Tencent Token Plan a renvoyé un format de quota non reconnu (l'API a peut-être changé) ; dernières données conservées.","error.subscription.tencent-no-plan":"Ce compte Tencent Cloud n'a pas de forfait personnel Token Plan actif, il n'y a donc aucune fenêtre de quota à afficher.","ui.credentialTencentIdLabel":"SecretId Tencent Cloud","ui.credentialTencentIdHint":"SecretId de votre compte ou sous-utilisateur Tencent Cloud, utilisé pour interroger le quota du forfait personnel Token Plan.","ui.credentialTencentSecretLabel":"SecretKey Tencent Cloud","ui.credentialTencentHint":"Les sous-utilisateurs ont besoin de l'autorisation TokenHub en lecture seule. La clé d'inférence du forfait ne peut pas lire le quota ; l'API du plan de contrôle exige une signature SecretId/SecretKey.","host.zhipu":"Zhipu {mapped}","host.zhipu.parseZaiQuota":"Zhipu {value}{value2}","error.subscription.zhipu-not-configured":"La clé API Zhipu n’est pas configurée. Définissez ZAI_API_KEY ou ZAI_CODING_CN_API_KEY.","error.subscription.zhipu-auth-failed":"Échec de l’authentification API Zhipu : la clé est expirée ou invalide.","error.subscription.zhipu-unrecognized":"Zhipu a renvoyé un format de quota non reconnu (l’API a peut-être changé) ; les dernières données connues sont conservées.","error.request.failed":"Échec de la requête : {value} {msg}.","error.subscription.xiaomi-not-configured":"Les identifiants Xiaomi MiMo Token Plan ne sont pas configurés : {credName} ou XIAOMI_API_KEY.","error.subscription.xiaomi-http":"Échec de la requête : HTTP {value}.","error.subscription.minimax-not-configured":"MiniMax n’est pas configuré. Définissez MINIMAX_API_KEY ou MINIMAX_CN_API_KEY. Les requêtes Token Plan nécessitent une Subscription Key ; le serveur refuse les clés API facturées à l’usage.","error.subscription.minimax-auth-failed":"MiniMax a refusé la clé API : les requêtes Token Plan nécessitent une Subscription Key (générée sur la page d’abonnement Token Plan). Les clés facturées à l’usage sont refusées (status_code=1004 / HTTP 401).","error.subscription.minimax-unrecognized":"MiniMax a renvoyé un format de quota non reconnu (l’API a peut-être changé) ; les dernières données connues sont conservées.","error.subscription.alibaba-not-configured":"L’AccessKey Alibaba Cloud n’est pas configurée. Définissez ALIBABA_CLOUD_ACCESS_KEY_ID et ALIBABA_CLOUD_ACCESS_KEY_SECRET pour interroger le quota Token Plan.","error.subscription.alibaba-auth-failed":"Alibaba Cloud a refusé l'AccessKey actuelle. Vérifiez qu'elle appartient au compte Token Plan, qu'elle dispose d'AliyunTokenPlanReadOnlyAccess et d'AliyunBSSReadOnlyAccess, et que l'autorisation de forfait d'abonnement lui est attribuée dans la Gestion des comptes de la console Bailian ; les pourcentages mensuels de l'offre individuelle exigent aussi modelstudio:GenerateCLIAccessToken.","error.subscription.alibaba-no-subscription":"Aucun abonnement Token Plan lisible n’a été trouvé dans ce compte Alibaba Cloud. Le quota de l’offre individuelle doit être acheté et actif dans le compte auquel appartient cette AccessKey.","error.subscription.alibaba-unrecognized":"Alibaba Cloud a renvoyé des données Token Plan non reconnues ; le dernier instantané valide a été conservé.","error.subscription.kimi-not-configured":"Les identifiants Kimi Coding Plan ne sont pas configurés. Définissez KIMI_CODING_API_KEY ou MOONSHOT_API_KEY.","error.subscription.kimi-auth-failed":"Kimi a refusé la clé API actuelle. Vérifiez qu’il s’agit de la clé dédiée à l’abonnement Kimi For Coding.","error.subscription.kimi-unrecognized":"Kimi a renvoyé des données de quota non reconnues ; le dernier instantané valide a été conservé.","error.billing.together-not-configured":"Non configuré : TOGETHER_API_KEY","host.actualMonthlyBillFromThe":"Facture mensuelle réelle issue de l’API Together Usage","error.billing.fireworks-not-configured":"Non configuré : FIREWORKS_API_KEY","error.billing.fireworks-account":"Impossible de lire le compte (account_id manquant)","host.actualBillForThisPeriod":"Facture réelle de cette période (Fireworks Billing Summary)","host.actualUsageForThisPeriod":"Utilisation réelle de cette période (repli billingUsage ; sans montant de dépenses)","error.billing.aws-not-configured":"Non configuré : identifiants AWS (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY)","error.billing.aws-http":"Échec de la requête : HTTP {status}. Le jeton n’a peut-être pas l’autorisation ce:GetCostAndUsage","host.actualMonthlyBillFromAWS":"Facture mensuelle réelle issue d’AWS Cost Explorer (environ 24 heures de retard)","error.billing.cloudflare-not-configured":"Non configuré : CLOUDFLARE_API_KEY (nécessite un jeton au niveau du compte avec l’autorisation de lecture Billing)","error.billing.cloudflare-account":"Non configuré : CLOUDFLARE_ACCOUNT_ID","error.billing.cloudflare-http":"Échec de la requête : HTTP {status}. Le jeton nécessite l’autorisation de lecture Billing","host.actualMonthlyUsageFromThe":"Utilisation mensuelle réelle issue de l’API Cloudflare Billable Usage (Alpha)","error.billing.huggingface-not-configured":"Non configuré : HF_TOKEN (les jetons à permissions fines nécessitent l’autorisation de lecture Billing)","host.actualMonthlyBillFromHF":"Facture mensuelle réelle issue de l’API Hugging Face Billing","error.billing.openai-not-configured":"Non configuré : OPENAI_ADMIN_KEY (les dépenses mensuelles d’OpenAI ne se lisent qu’avec une clé d’API administrateur)","host.actualMonthlyBillFromOpenAI":"Dépenses réelles de ce mois via l’API Costs d’OpenAI","ui.credentialOpenaiAdminLabel":"Clé d’API administrateur OpenAI","ui.credentialOpenaiAdminHint":"Une clé Admin (sk-admin-…) créée dans Paramètres de l’organisation → Admin keys sur la plateforme OpenAI. Elle sert à lire les dépenses du mois ; une clé d’API normale ne peut pas.","error.billing.anthropic-not-configured":"Non configuré : ANTHROPIC_ADMIN_KEY (les dépenses mensuelles d’Anthropic ne se lisent qu’avec une clé d’API administrateur)","error.billing.xai-not-configured":"Non configuré : XAI_MANAGEMENT_KEY (le solde et les factures xAI ne se lisent qu’avec une clé de gestion)","error.billing.baseten-not-configured":"Non configuré : BASETEN_API_KEY","error.billing.qiniu-not-configured":"Non configuré : QINIU_API_KEY","host.actualMonthlyBillFromAnthropic":"Dépenses de ce mois d’après le rapport de coûts d’Anthropic. Le calcul se fait par jour UTC, et la journée en cours s’ajoute une fois terminée","host.xaiInvoiceAndPrepaid":"Montant dû pour la période de facturation en cours, d’après l’aperçu de facture xAI","host.actualMonthlyBillFromBaseten":"Dépenses Model APIs de ce mois, d’après le récapitulatif d’utilisation Baseten","host.actualMonthlyBillFromQiniu":"Dépenses de ce mois chez Qiniu pour cette clé, au prix catalogue avant déduction des packs de ressources","ui.credentialAnthropicAdminLabel":"Clé d’API administrateur Anthropic","ui.credentialAnthropicAdminHint":"Une clé Admin (sk-ant-admin01-…) créée dans les paramètres de l’organisation de la Claude Console. Elle lit les dépenses du mois ; les clés normales et de workspace ne le peuvent pas. Un compte personnel doit d’abord créer une organisation.","ui.credentialXaiManagementLabel":"Clé de gestion xAI","ui.credentialXaiManagementHint":"Une clé de gestion créée dans Settings → Management Keys de la Grok Console. Elle lit le solde prépayé et la facture de la période ; une clé d’inférence normale ne le peut pas.","ui.credentialQoderPatLabel":"Jeton d’accès personnel Qoder","ui.credentialQoderPatHint":"Un Personal Access Token créé dans les réglages du compte Qoder. Les jetons international et Chine ne sont pas interchangeables. Une clé d’inférence normale ne lit pas l’usage du forfait.","ui.credentialQoderCnPatLabel":"Jeton d’accès personnel Qoder CN","ui.credentialQoderCnPatHint":"Un Personal Access Token du compte Qoder Chine. Il n’est envoyé qu’à openapi.qoder.com.cn et ne se mélange pas avec le jeton international.","ui.credentialXfyunCliLabel":"Jeton CLI iFlytek","ui.credentialXfyunCliHint":"Le jeton de connexion de la CLI officielle iFlytek Astron. Il lit le solde du compte. Une clé d’inférence MaaS ne le peut pas.","ui.billingCredentialSetupTitle":"Renseignez {credential} de {serviceName} dans Réglages du plugin → Identifiants de quota ; les dépenses du mois se mettent à jour après l’enregistrement","ui.billingCredentialSetupText":"{serviceName} a besoin d’un identifiant dédié : {credential}. Ajoutez-le dans Réglages du plugin → Identifiants de quota pour afficher les dépenses du mois.","error.billing.request-failed":"Échec inattendu de la requête de facturation","host.spendSummaryFileMissingArchived":"Fichier récapitulatif des dépenses manquant : les montants archivés ne sont pas inclus dans les totaux affichés. Les détails restent dans usage-archive/ pour une récupération manuelle.","host.spendLedgerCouldNotBe":"Impossible d’enregistrer le relevé des dépenses","host.usageLedgerBusy":"Une réponse est encore en cours. Effacez les relevés de facturation une fois celle-ci terminée.","error.ledger.clear-failed":"Les relevés de facturation n’ont pas pu être entièrement effacés : {value}","error.ledger.snapshot-stale":"Impossible d’enregistrer les récapitulatifs des dépenses archivées : {value}","host.basedOnYourLastSessions":"D’après vos {count} dernières sessions","host.estimatedFromSpendingOverThe":"Estimation d’après les dépenses des {SPEND_DAYS} derniers jours","host.patchMustIncludeFieldsOr":"patch doit inclure fields, colors, timeZones ou customText","host.timeZonesMustBeAnObject":"timeZones doit être un objet","host.timeZoneMustBeAValid":"Le fuseau horaire doit être une zone IANA valide : {key}","host.customTextMustBeAString":"Le texte personnalisé doit être une chaîne de caractères","host.customTextTooLong":"Le texte personnalisé ne doit pas dépasser 64 caractères","host.quotaDisplayModeInvalid":"Le mode de pourcentage de quota d’abonnement doit être \"used\" ou \"remaining\"","host.displayCurrencyInvalid":"La devise d’affichage doit être auto, USD, CNY, EUR, GBP, JPY, HKD ou KRW","host.infoDensityMustBeFullOrCompact":"L’affichage des informations doit être full ou compact","host.fieldsMustBeAnObject":"fields doit être un objet","host.unknownFieldId":"Identifiant de champ inconnu : {key}","host.fieldVisibilityMustBeA":"La visibilité du champ doit être un booléen : {key}","host.colorsMustBeAnObject":"colors doit être un objet","host.colorMustBeAPreset":"La couleur doit être un nom prédéfini ou #RRGGBB : {key}","field.anchorGroup.label":"Fournisseur et modèle","field.anchorGroup.note":"Affiche le fournisseur et le modèle utilisés dans cette conversation.","field.subServiceGroup.label":"Service d’abonnement et modèle","field.subServiceGroup.note":"Affiche le service d’abonnement et le modèle ou la formule actuels.","field.billingServiceGroup.label":"Service de facturation et modèle","field.billingServiceGroup.note":"Affiche le service de facturation et le modèle actuel.","field.customText.label":"Texte personnalisé","field.customText.note":"Affiche un texte personnalisé comme note ou signature.","field.mainTime.label":"Heure principale","field.mainTime.note":"Affiche le fuseau horaire principal ; modifiez-le dans Heure et date.","field.worldTime.label":"Heure mondiale","field.worldTime.note":"Affiche un autre fuseau horaire.","field.sessionCost.label":"Dépenses de session","field.sessionCost.note":"Affiche les dépenses réelles de cette session, sous-agents inclus.","field.todaySpend.label":"Dépense du jour","field.todaySpend.note":"Affiche la dépense cumulée du jour pour le compte actuel du fournisseur, heure de Pékin. L'usage antérieur au début de l'enregistrement par le plug-in n'est pas inclus.","field.last30dSpend.label":"30 derniers jours","field.last30dSpend.note":"Affiche la dépense des 30 derniers jours. Sur grand écran, une colonne supplémentaire apparaît ; sur mobile, elle reste masquée.","field.balance.note":"Affiche le solde du compte ; un solde faible est surligné en rouge.","field.period.label":"Période actuelle","field.period.note":"Pour les fournisseurs à tarification heures pleines/creuses, indique la période actuelle.","field.countdown.label":"Prochain changement de tarif","field.countdown.note":"Affiche le temps restant avant le prochain changement de tarif heures pleines/creuses.","field.expiry.label":"Expiration de l’abonnement","field.expiry.note":"Affiché lorsque le fournisseur renvoie une date d’expiration.","field.subWindow5h.label":"Quota de 5 heures","field.subWindow5h.note":"Affiche le quota restant sur une période glissante de 5 heures.","field.subWindowWeek.label":"Quota hebdomadaire","field.subWindowWeek.note":"Affiche le quota hebdomadaire restant.","field.subWindowMonth.label":"Quota mensuel","field.subWindowMonth.note":"Affiche le quota mensuel restant.","field.resetCountdown.label":"Réinitialisation du quota","field.resetCountdown.note":"Affiche le temps restant avant la réinitialisation du quota actuel.","field.subBalance.label":"Solde ou crédits disponibles","field.subBalance.note":"Affiche le solde disponible des comptes facturés à l’usage, ou les crédits restants d’un abonnement sans période de quota visible.","field.billingSpend.label":"Utilisation mensuelle","field.billingSpend.note":"Affiche l’utilisation ou les dépenses réelles de la période de facturation actuelle.","field.budget.label":"État du budget","field.budget.note":"Affiché lorsque le fournisseur indique un pourcentage de budget.","field.freeQuota.label":"Quota gratuit","field.freeQuota.note":"Affiché lorsque le fournisseur propose un quota gratuit, avec le montant restant et l’heure de réinitialisation.","field.nativeActivity.label":"Statistiques de session","field.nativeActivity.note":"Affiche le bouton natif des statistiques de session de Harness (tours, étapes, vitesse de sortie). Cliquez dessus pour voir les détails ; il n’apparaît qu’en mode complet.","field.nativeUsage.label":"Utilisation","field.nativeUsage.note":"Affiche le bouton natif d’utilisation de Harness (total de jetons, succès du cache). Cliquez dessus pour voir les détails ; il n’apparaît qu’en mode complet.","field.turnsSteps.label":"Tours et étapes","field.turnsSteps.note":"Affiche les tours et étapes de cette session.","field.llmTime.label":"Temps du modèle","field.llmTime.note":"Affiche le temps total d’inférence du modèle.","field.toolTime.label":"Temps des outils","field.toolTime.note":"Affiche le temps total d’exécution des outils.","field.avgTTFT.label":"Délai moyen avant le premier jeton","field.avgTTFT.note":"Affiche le délai moyen avant le premier jeton sur les étapes du modèle de cette session.","field.outputSpeed.label":"Vitesse de sortie","field.outputSpeed.note":"Affiche la vitesse moyenne de sortie des étapes du modèle qui déclarent leur utilisation dans cette session (jetons/s).","field.cacheHit.note":"Affiche le taux de succès du cache de prompts.","field.tokensIO.label":"Jetons en entrée / sortie","field.tokensIO.note":"Affiche le total des jetons en entrée/sortie de cette session.","field.contextUsage.label":"Utilisation du contexte","field.contextUsage.note":"Affiche l’utilisation du contexte ; plus l’anneau est rempli, moins il reste d’espace pour écrire.","ui.contextAria":"{percent} du contexte utilisé","ui.contextUsed":"Contexte utilisé","ui.contextSystem":"Prompt système","ui.contextTools":"Définitions des outils","ui.contextMessages":"Messages de la conversation","ui.contextFigures":"~{used} / {window}","number.thousand":"{value}k","number.million":"{value}M","group.native":"Informations natives","group.plugin":"Informations du plugin","group.notice":"Avis","group.native.desc":"Champs déjà présents dans la barre DSH. Ils se trouvent dans la ligne native des statistiques, visible uniquement en mode complet.","group.native.desc.pills":"Les deux boutons natifs de Harness. Affichez ou masquez chacun d’eux ; cliquez sur un bouton pour voir les détails. Ils n’apparaissent qu’en mode complet.","group.plugin.desc":"Champs ajoutés par ce plugin, y compris l’anneau de contexte repris. Ils se trouvent dans la ligne principale, visible dans les deux modes.","section.identity.label":"Fournisseur et modèle","section.identity.desc":"Affiché quel que soit le mode de paiement : le service et le modèle utilisés pour cette conversation.","section.subscription.label":"Abonnement : formule mensuelle avec quota","section.subscription.desc":"Une formule comme ChatGPT ne renseigne que les éléments suivants : périodes de quota, réinitialisation, date d’expiration et solde disponible.","section.balance.label":"Solde prépayé : recharge puis déduction à l’usage","section.balance.desc":"Ces fournisseurs ne renseignent que les éléments suivants : solde, dépenses de session, période actuelle et prochain changement de tarif.","section.billing.label":"Utilisation facturée : utilisation puis facture mensuelle","section.billing.desc":"Ces fournisseurs ne renseignent que les éléments suivants : utilisation du mois, budget et quota gratuit.","section.common.label":"Éléments généraux","section.common.desc":"Sans lien avec la facturation, utiles pour tout fournisseur : texte personnalisé, horloges, utilisation du contexte.","ui.listSeparator":", ","ui.sentenceEnd":".","ui.fieldErrorPrefix":"« {label} » : ","ui.turnCount":"{count} tour","ui.turnCountPlural":"{count} tours","ui.stepCount":"{count} étape","ui.stepCountPlural":"{count} étapes","ui.mainTimeZone":"Fuseau horaire principal","ui.worldTimeZone":"Fuseau horaire mondial","ui.customTextTitle":"Texte personnalisé","ui.customTextPlaceholder":"Saisir du texte (64 caractères maximum)","ui.searchPlaceholder":"Rechercher par nom ou description…","ui.searchFieldsLabel":"Rechercher dans les éléments affichables","ui.searchResultCount":"{count} résultats","ui.enabledFieldsCount":"{count} activés","ui.noSearchResults":"Aucun paramètre correspondant trouvé","ui.mainTime":"Heure principale","ui.worldTime":"Heure mondiale","ui.customText":"Texte personnalisé","language.title":"Langue","language.description":"Suivre DSH ou choisir une langue pour ce plugin dans ce navigateur.","language.auto":"Suivre DSH","language.saveFailed":"Impossible d’enregistrer la préférence de langue. Autorisez le stockage local et réessayez."},"de":{"meta.title":"Untere Infoleiste","meta.description":"Zeigt das aktuelle Modell, Guthaben und Ausgaben unter dem Eingabefeld.","ui.requestTimedOut":"Zeitüberschreitung der Anfrage","ui.requestCanceled":"Anfrage abgebrochen","ui.couldNotParseResponse":"Antwort konnte nicht ausgewertet werden","ui.rpcFailed":"RPC fehlgeschlagen","ui.refreshFailed":"Aktualisierung fehlgeschlagen","color.red":"Rot","color.green":"Grün","color.blue":"Blau","color.purple":"Violett","color.orange":"Orange","color.neutral":"Neutral","ui.pleaseTryAgainLater":"Bitte später erneut versuchen","ui.restoreDefaultColor":"Standardfarbe wiederherstellen","ui.infoBarSettings":"Infoleiste","ui.settingsAreTemporarilyUnavailable":"Einstellungen sind vorübergehend nicht verfügbar","ui.loadingInfoBarSettings":"Einstellungen werden geladen…","ui.couldNotLoadInfoBar":"Einstellungen der Infoleiste konnten nicht geladen werden: ","ui.changesAppliedButCouldNot":"Angewendet, aber lokal nicht gespeichert: ","ui.unknownReason":"Unbekannter Grund","ui.couldNotSave":"{errorPrefix}Speichern fehlgeschlagen: {value}","ui.color":"Farbe für „{value}“: ","ui.hasAnInvalidColorEnter":"„{value}“ hat eine ungültige Farbe. #RRGGBB eingeben (zum Beispiel #0044CC).","ui.defaultColorsRestored":"Standardfarben wiederhergestellt","ui.defaultLabelsRestored":"Standardanzeige wiederhergestellt","ui.couldNotReset":"Zurücksetzen fehlgeschlagen: {value}","ui.show":"{label} anzeigen","ui.clickToHide":"Zum Ausblenden klicken","ui.clickToShow":"Zum Anzeigen klicken","ui.presetColor":"Voreingestellte Farbe für {label}","ui.customColor":"Benutzerdefinierte Farbe für {label}","ui.customColorOpenColorPicker":"Benutzerdefinierte Farbe (Farbauswahl öffnen)","ui.customColorItem":"Benutzerdefiniert…","ui.colorSwatchLabel":"Farbe für {label}","ui.hexColor":"Hex-Farbe für {label}","ui.expand":"Aufklappen","ui.collapse":"Einklappen","ui.saving":"Wird gespeichert…","ui.processing":"Wird verarbeitet…","ui.visibleFields":"Anzuzeigende Informationen","ui.visibleFieldsDesc":"Die Anzeige-Schalter und Farben jeder Leistenzeile finden sich hier, gruppiert und einklappbar.","ui.preview":"Vorschau","ui.densityTitle":"Dichte","ui.densityDesc":"Spalten und Panel-Details folgen dieser Wahl","ui.densityHint":"Standard zeigt Konto, Sitzung und Kontext; Minimal nur Konto und Kontext.","ui.appearance":"Aussehen","ui.advancedDesc":"Eigener Text, Sprache, Zeitzonen und native Buttons","ui.infoDetails":"Details","ui.account":"Konto","ui.refresh":"Aktualisieren","ui.advanced":"Erweitert","ui.colors":"Farben","ui.presetMinimal":"Minimal","ui.presetStandard":"Standard","ui.presetFull":"Vollständig","ui.percent":"Anteil","number.compactK":"K","number.compactM":"M","number.compactB":"Mrd","number.compactWan":"K","number.compactYi":"M","ui.timeDateTitle":"Uhrzeit und Datum","ui.timeDateDesc":"Zeitzonen für Haupt- und Weltzeit.","ui.customTextSectionDesc":"Zeigt eine Zeile eigenen Text in der Infoleiste.","ui.resetConfirmTitle":"Einstellungen der Infoleiste zurücksetzen","ui.resetConfirmDescFields":"Setzt alle Anzeigeoptionen auf die Standardwerte zurück. Eigene Farben bleiben erhalten; die Änderung gilt sofort.","ui.resetConfirmDescColors":"Alle eigenen Farben werden gelöscht und die Standardfarben wiederhergestellt. Feldschalter bleiben unverändert. Dies gilt sofort für die Infoleiste.","ui.resetConfirmAcknowledge":"Ich verstehe, dass dieses Zurücksetzen nicht rückgängig gemacht werden kann","ui.resetConfirmCancel":"Abbrechen","ui.resetConfirmConfirm":"Zurücksetzen","ui.resetLabels":"Anzeige wiederherstellen","ui.resetColors":"Farben wiederherstellen","ui.resetRowTitle":"Standardwerte wiederherstellen","ui.resetRowDesc":"Angezeigte Elemente oder Farben auf Standardwerte zurücksetzen.","ui.customTextCount":"{value}/64 Zeichen","ui.couldNotDisplayInfoBar":"Einstellungen der Infoleiste konnten nicht angezeigt werden: {value}","ui.dataAndBilling":"Abrechnungsdaten","ui.dataAndBillingDesc":"Die vom Plugin gespeicherten Nutzungs- und Ausgabenaufzeichnungen exportieren oder löschen.","ui.exportBillingRecords":"Abrechnung exportieren","ui.exportBillingRecordsDesc":"Aufzeichnungen als CSV- oder JSON-Datei exportieren.","ui.exportBillingCsv":"CSV exportieren","ui.exportBillingJson":"JSON exportieren","ui.clearBillingRecords":"Abrechnung löschen","ui.clearBillingRecordsDesc":"Dies kann nicht rückgängig gemacht werden.","ui.clearBillingRecordsConfirm":"Alle vom Plugin gespeicherten Abrechnungsaufzeichnungen löschen? Zuerst exportieren. Dies ist nicht rückgängig zu machen; Einstellungen und Anmeldedaten bleiben erhalten.","ui.exportedBillingRecords":"{count} Abrechnungsaufzeichnungen exportiert ({format})","ui.exportDownloadStarted":"{count} Abrechnungsdatensätze werden heruntergeladen ({format}).","ui.noBillingRecordsToExport":"Es gibt keine Abrechnungsaufzeichnungen zum Exportieren.","ui.exportFailed":"Export fehlgeschlagen: {value}","ui.exportIncomplete":"Einige ältere Abrechnungsaufzeichnungen konnten nicht gelesen werden: {value}. Es wurde nichts exportiert; bitte später erneut versuchen.","ui.clearFailed":"Abrechnungsaufzeichnungen konnten nicht gelöscht werden: {value}","ui.clearFailedWithoutDetails":"Abrechnungsaufzeichnungen konnten nicht vollständig gelöscht werden","ui.clearedBillingRecords":"{count} Abrechnungsaufzeichnungen gelöscht","ui.clearCanceled":"Abgebrochen","ui.exportNotSupported":"Dateidownloads werden in dieser Umgebung nicht unterstützt.","ui.weekly":"Wöchentlich","ui.monthly":"Monatlich","ui.window":"Zeitfenster","ui.quotaDisplayUsed":"Verbraucht","ui.quotaDisplayRemaining":"Verbleibend","ui.quotaDisplayModeTitle":"Prozentanzeige der Abonnement-Zeitfenster","ui.displayCurrencyTitle":"Anzeigewährung","ui.displayCurrencyDesc":"Automatisch: Jeder Betrag wird in seiner Abrechnungswährung angezeigt. Wenn du eine Währung wählst, werden Beträge zu einem eingebauten ungefähren Kurs umgerechnet (nicht live); umgerechnete Beträge sind mit ~ markiert.","ui.displayCurrencyAuto":"Automatisch (Abrechnungswährung)","ui.pricingCatalogTitle":"Preiskatalog","ui.pricingCatalogVerified":"Zuletzt geprüft {time}","ui.pricingCatalogBuiltin":"Integrierte Preise geprüft am {date}","ui.pricingCatalogStale":"Der Preiskatalog wurde zuletzt {time} geprüft, vor über 7 Tagen. Nur als Richtwert verwenden","ui.pricingCatalogHolidaysExpired":"Die Feiertagstabelle reicht nur bis {year}; Feiertage an Werktagen in diesem Jahr werden möglicherweise zum Spitzentarif berechnet","ui.quotaDisplayModeDesc":"Abonnementkontingente als verbleibend oder verbraucht anzeigen. Die Warnung bei niedrigem Kontingent erscheint immer, wenn weniger als 20 % übrig sind.","ui.windowUsedRemaining":"Zeitfenster {label}: {usedPercent} % verbraucht ({value} % verbleibend)","ui.windowUsedRemainingResets":"Zeitfenster {label}: {usedPercent} % verbraucht ({value} % verbleibend) · Zurücksetzung {value4}","ui.minimax":"MiniMax","ui.supportsImageInput":"Unterstützt Bildeingaben.","ui.vision":"Bilderkennung","ui.unknown":"Unbekannt","ui.unknownModel":"Unbekanntes Modell","ui.modelSelectionPending":"Aktuelles Modell wird ermittelt","ui.modelCapabilityPending":"Unterstützung für Bildeingaben wird geprüft","ui.pluginVersion":"\nPlugin-Version: {current}","ui.provider":"Anbieter: {provLabel} {modelLabel}\n","ui.pricingPeakOffPeakBeijing":"Preise: Spitzen-/Nebenzeiten (Pekinger Zeit; werktags Spitzenzeiten 09:00-12:00 und 14:00-18:00; an Wochenenden und chinesischen Feiertagen Nebenzeiten)","ui.pricingFixed":"Preise: fest","ui.pricingNotListedUsingDefaults":"Preise: nicht angegeben; Ausgaben werden nicht berechnet","ui.zhipu":"Zhipu","ui.xiaomiMiMo":"Xiaomi MiMo","ui.commandCode":"Command Code","ui.qwenTokenPlan":"Qwen Token Plan","ui.kimiCoding":"Kimi Coding","ui.subscription":"Abonnement","ui.noSubscriptionFound":"Dieses Konto hat kein lesbares {serviceName}-Abonnementkontingent. Prüfen, ob das Abonnement gekauft und aktiv ist.","ui.cloudBilling":"Cloud-Abrechnung","ui.plan":"\nTarif: {plan}","ui.expiresLocalTime":"\nLäuft ab: {value} (Ortszeit)","ui.subscriptionServiceModel":"Abonnementdienst: {serviceName}\nModell: {rawModelLabel}{planLine}{expiryLine}{versionLine}","ui.balanceLookupIsNotYet":"Das Guthaben dieses Anbieters ist noch nicht verfügbar.","ui.notSupported":"Nicht unterstützt","ui.accountDataUnavailable":"Keine öffentlichen Kontodaten","ui.accountDataUnavailableDetail":"Dieser Anbieter unterstützt Modellerkennung und lokale Nutzungserfassung, bietet jedoch keinen öffentlichen Guthaben- oder Kontingent-Endpunkt, den das Plugin sicher abfragen kann.","ui.notConfigured":"Nicht eingerichtet: ","ui.notConfiguredConfigureItIn":"Nicht eingerichtet: {credName}. Unter Einstellungen → Modelle einrichten.","ui.notConfiguredSettingsModels":"{credName} ist nicht eingerichtet. Unter Einstellungen → Modelle hinzufügen.","ui.accountSignedOut":"Konto abgemeldet","ui.accountSignedOutHow":"In den DSH-Einstellungen unter Konto bei DeepSeek anmelden; das Guthaben erscheint dann hier.","ui.balance":"Guthaben: {symbol}{value}","ui.balanceDetailToppedUp":"Aufgeladenes Guthaben: {symbol}{value}","ui.balanceDetailGranted":"Gewährtes Guthaben: {symbol}{value}","ui.balance.pushBalanceGroups":"Guthaben","ui.low":"Niedrig","ui.balanceIsTemporarilyUnavailableShowing":"Guthaben ist vorübergehend nicht verfügbar. Die letzten Daten werden angezeigt; der Abruf wird automatisch wiederholt.","ui.couldNotLoadBalanceCheck":"Guthaben konnte nicht geladen werden. Verbindung und API-Schlüssel prüfen.","ui.balanceUnavailable":"Guthaben nicht verfügbar","ui.beijingTime":"Pekinger Zeit: ","ui.peakPrice":"Spitzenpreis","ui.offPeakPrice":"Nebenzeitpreis","ui.input":": Eingabe ¥","ui.mCachedInput":"/M · zwischengespeicherte Eingabe ¥","ui.mOutput":"/M · Ausgabe ¥","ui.beijingTimeSwitchesTo":"Pekinger Zeit: {atLabel}, Wechsel zu ","ui.until":"Bis ","ui.offPeak":"Nebenzeiten","ui.peak":"Spitzenzeiten","ui.today":"Heute {symbol}{value}","ui.lastDays":"Letzte 30 Tage {symbol}{value}","ui.allTime":"Gesamt {symbol}{value}","ui.sessionIncludingSubagents":"Sitzung {costTxt} (einschließlich Unteragenten){value}","ui.session":"Sitzung","ui.thisChat":"Dieser Chat","ui.sessionCostSince":"Gezählt ab {time}; Nutzung vor dem Aktivieren des Plugins ist nicht enthalten.","ui.spendIsTemporarilyUnavailableChat":"Ausgaben sind vorübergehend nicht verfügbar. Der Chat bleibt nutzbar.","ui.spendUnavailable":"Ausgaben nicht verfügbar","ui.noSignInCredentialsFound":"Keine Anmeldedaten für {serviceName} gefunden. Bitte erneut autorisieren.","ui.credentialsHaveExpiredPleaseReauthorize":"Die Anmeldedaten für {serviceName} sind abgelaufen. Bitte erneut autorisieren.","ui.deniedAccessReauthorizeOrTry":"{serviceName} hat den Zugriff verweigert. Erneut autorisieren oder später erneut versuchen.","ui.rateLimitReachedPleaseTry":"Anfragelimit von {serviceName} erreicht. Bitte später erneut versuchen.","ui.timedOutCheckYourConnection":"Zeitüberschreitung bei {serviceName}. Verbindung prüfen und erneut versuchen.","ui.returnedAnUnrecognizedResponsePlease":"{serviceName} hat eine unbekannte Antwort geliefert. Bitte später erneut versuchen.","ui.isTemporarilyUnavailableCheckYour":"{serviceName} ist vorübergehend nicht verfügbar. Verbindung prüfen und erneut versuchen.","ui.subscriptionExpiresLocalTime":"Abonnement läuft ab: {value} (Ortszeit)","ui.expires":"Läuft ab","ui.subscriptionSource":"Abonnementquelle: {value} (","ui.prepaidBalance":"Verfügbares Guthaben","ui.billingPrepaidBalance":"Prepaid-Guthaben: {value}","ui.availableBalanceLabel":"Verfügbares Guthaben","ui.remainingCredits":"Verbleibende Credits","ui.availableBalance":"Verfügbares Guthaben: {balTxt}","ui.availableCredits":"Verbleibende Credits: {value}","ui.tokenPassRemaining":"Token Pass verbleibend: {value}","ui.subscriptionSource.titleLines":"Abonnementquelle: {value}","ui.windowRemainingUsed":"Zeitfenster {label}: {value} % verbleibend ({usedPercent} % verbraucht)","ui.resetsResetsIn":" · Zurücksetzung {value} · In {value2}","ui.windowRemainingUsedResets":"Zeitfenster {label}: {value} % verbleibend ({usedPercent} % verbraucht) · Zurücksetzung {value4}","ui.resetsIn":"Zurücksetzung in","ui.configureItInSettingsModels":". Unter Einstellungen → Modelle einrichten.","ui.deniedAccessTheTokenMay":"{serviceName} hat den Zugriff verweigert: Dem Token fehlen möglicherweise Leserechte für die Abrechnung.","ui.billingIsTemporarilyUnavailableCheck":"Die Abrechnung von {serviceName} ist vorübergehend nicht verfügbar. Verbindung und Berechtigungen prüfen und erneut versuchen.","ui.billingSource":"Abrechnungsquelle: {value}","ui.thisMonthSSpend":"Ausgaben diesen Monat: {symbol}{value}","ui.budgetUsed":"Budget verbraucht: {value} %","ui.dailyFreeQuotaRemaining":"Verbleibendes tägliches Freikontingent: {value}","ui.thisMonth":"Diesen Monat","ui.thisMonthSUsage":"Nutzung diesen Monat","ui.budget":"Budget","ui.free":"Kostenlos","ui.resetsIn.pushBillingGroups":"{value} · Zurücksetzung in {value2}","ui.billingServiceModel":"Abrechnungsdienst: {serviceName}\nModell: {modelLabel}{versionLine}","ui.pricing":"Preise","ui.spend":"Ausgaben","ui.mode":"Modus","ui.subscriptionQuota":"Abonnementkontingent","ui.billing":"Abrechnung","ui.temporarilyUnavailableKeepingTheLast":": vorübergehend nicht verfügbar. Die letzten Daten bleiben erhalten; der Abruf wird automatisch wiederholt.","ui.spendJournalSavedButThe":"Ausgabenjournal gespeichert, aber die lesbare Übersicht wurde nicht aktualisiert: ","ui.thisSpendRecordWasNot":"Dieser Ausgabeneintrag wurde nicht gespeichert und wird nicht zu den Summen hinzugefügt: ","ui.ledgerUpdatePending":"Aktualisierung der Übersicht ausstehend","ui.spendNotSaved":"Ausgabe nicht gespeichert","ui.versionAndUpdateTitle":"Version und Updates","ui.versionAndUpdateDesc":"Updates ersetzen nur die eigenen Plugin-Dateien; Abrechnungsaufzeichnungen und Einstellungen bleiben erhalten.","ui.versionUnavailable":"Das laufende DSH hat diese Plugin-Version noch nicht geladen, daher erscheint hier nur diese Zeile. DSH neu starten, um die aktive Version, den Updatemodus und die Prüfschaltfläche zu sehen.","ui.versionRunning":"Aktive Version {version}","ui.versionLatest":"Neueste Version {version}","ui.versionLastCheck":"Zuletzt geprüft {time}","ui.versionUnknown":"Unbekannt","ui.timeJustNow":"gerade eben","ui.timeMinutesAgo":"vor {n} Min.","ui.timeHoursAgo":"vor {n} Std.","ui.timeDaysAgo":"vor {n} Tagen","ui.autoUpdateTitle":"Updatemethode","ui.updateModeAutoDesc":"Prüft und installiert beim Start von DSH. Während der Nutzung fragt eine manuelle Prüfung vor der Installation nach.","ui.updateModeManualDesc":"Installiert nicht beim Start. Während der Nutzung fragt eine manuelle Prüfung vor der Installation nach.","ui.updateModeAuto":"Automatische Updates","ui.updateModeManual":"Manuelle Updates","ui.updateConfirm":"Version {version} ist verfügbar. Plugin jetzt aktualisieren? DSH neu starten, um sie zu aktivieren.","ui.updateConfirmTitle":"Neue Version installieren?","ui.updateConfirmAcknowledge":"Ich habe den Hinweis oben gelesen","ui.updateConfirmCancel":"Abbrechen","ui.updateConfirmConfirm":"Bestätigen","ui.updateCheckNow":"Jetzt prüfen","ui.updateChecking":"Wird geprüft…","ui.updateInstallNow":"Auf {version} aktualisieren","ui.updateInstalling":"Wird auf {version} aktualisiert…","ui.updateAvailableNow":"Version {version} ist bereit; sie kann jetzt installiert werden.","ui.updateRollbackFailed":"Die Wiederherstellung ist fehlgeschlagen, da keine nutzbare Sicherung vorhanden ist. Auf der Plugin-Seite deinstallieren und neu installieren.","ui.updateHostOutdated":"Diese Aktion wurde nicht ausgeführt: Das laufende DSH nutzt noch die alte Updatelogik. DSH neu starten, damit die Schaltfläche funktioniert.","ui.updateUpToDate":"Aktuell.","ui.updateDisabled":"Automatische Updates sind hier nicht verfügbar","ui.updateDisabledWhy":"Automatische Updates benötigen eine Installation im DSH-Pluginverzeichnis. Diese Kopie stammt aus einem Quellcodeverzeichnis oder einer Verknüpfung; den ursprünglichen Updatebefehl verwenden.","ui.updatePendingRestart":"Auf {version} aktualisiert. DSH zur Aktivierung neu starten.","ui.updateFailed":"Das letzte Update ist fehlgeschlagen","ui.updateFallbackWhy":"Falls die neue Version Probleme verursacht, kann die vorherige wiederhergestellt werden.","ui.updateHoldWhy":"Diese Version wurde von dir zurückgehalten und wird nicht automatisch installiert.","ui.updateErrorIncompleteDownload":"Der Download war unvollständig (Verbindung unterbrochen). Das Update wurde abgebrochen; die vorhandene Version bleibt unverändert.","ui.updateErrorIntegrityMismatch":"Das Updatepaket hat die Sicherheitsprüfung nicht bestanden und wurde verworfen. Die vorhandene Version bleibt unverändert.","ui.updateErrorDownloadFailed":"Updateserver nicht erreichbar. Bitte später erneut versuchen.","ui.updateErrorTooLarge":"Das Updatepaket war ungewöhnlich groß und wurde verworfen.","ui.updateErrorPayloadMismatch":"Das Updatepaket passte nicht zur Versionsnummer und wurde verworfen.","ui.updateErrorPayloadUnsafe":"Das Updatepaket enthielt einen unerwarteten Dateipfad und wurde verworfen.","ui.updateErrorCheckFailed":"Die Versionsprüfung ist fehlgeschlagen, möglicherweise wegen eines Netzwerkproblems.","ui.updateErrorUnknown":"Das Update ist fehlgeschlagen. Details stehen im Updateprotokoll.","ui.updateRollback":"Vorherige Version wiederherstellen","ui.updateRolledBack":"Vorherige Version {version} wiederhergestellt.","ui.updateDowngradePending":"Die Version auf der Festplatte {version} ist älter als die laufende Version {running}. Starten Sie DSH neu, um zu {version} zurückzukehren.","ui.updateHeld":"Version {version} wird zurückgehalten und nicht automatisch installiert.","ui.updateAllowHeld":"Update auf {version} erlauben","ui.updateRestartBadge":"Neustart erforderlich","ui.updateFailedBadge":"Update fehlgeschlagen","ui.whatsNewMany":"{count} neue Funktionen","ui.whatsNewDismiss":"Ausblenden","ui.whatsNewRecord":"Update-Verlauf","ui.whatsNewPending":"Neu in {version}","ui.whatsNewFullLog":"Vollständiges Changelog auf GitHub","ui.credentialsTitle":"Kontingent-Anmeldedaten","ui.credentialCardCrashed":"Der Bereich für Kontingent-Anmeldedaten konnte nicht angezeigt werden. Andere Einstellungen sind nicht betroffen; laden Sie die Seite neu oder starten Sie DSH neu.","ui.credentialGuide":"Hier erscheinen nur Anbieter, die zusätzliche Anmeldedaten für Kontingente brauchen; Modellschlüssel in den DSH-Einstellungen → Modelle verknüpfen.","ui.credentialSummaryBound":"{count} Anbieter verbunden ({names})","ui.credentialSummaryNone":"Keine verbundenen Kontingent-Anmeldedaten gefunden","ui.credentialOthers":"Weitere Anbieter ({count})","ui.credentialBoundGroup":"Verbunden ({count})","ui.credentialNoneBound":"Keine verbundenen Anbieter gefunden; „Weitere Anbieter“ zum Ergänzen ausklappen.","ui.quotaCredentialSetupTitle":"Tragen Sie {credential} für {serviceName} unter Plugin-Einstellungen → Kontingent-Anmeldedaten ein; das Kontingent wird nach dem Speichern automatisch aktualisiert","ui.quotaCredentialSetupText":"Dieser Anbieter benötigt eigene Kontingent-Anmeldedaten: {credential}. Öffnen Sie Plugin-Einstellungen → Kontingent-Anmeldedaten und tragen Sie sie ein, um das Kontingent anzuzeigen","ui.credentialsDesc":"Anbieter mit eigenen schreibgeschützten Anmeldedaten werden hier eingetragen; die Werte landen in den DSH-Anmeldedaten (lokale .credentials.yaml, Modus 0600), nicht in den Plugin-Einstellungen.","ui.credentialAlibabaIdLabel":"Alibaba Cloud AccessKey ID","ui.credentialAlibabaIdHint":"AccessKey ID eines Alibaba Cloud-Kontos oder RAM-Benutzers, mit der das Token Plan-Kontingent abgefragt wird.","ui.credentialAlibabaSecretLabel":"Alibaba Cloud AccessKey Secret","ui.credentialAlibabaHint":"Der RAM-Benutzer benötigt AliyunTokenPlanReadOnlyAccess und AliyunBSSReadOnlyAccess sowie die in der Kontoverwaltung der Bailian-Konsole zugewiesene Abonnementpaket-Berechtigung; monatliche Prozentwerte des Einzelplans benötigen zusätzlich modelstudio:GenerateCLIAccessToken. Schlüssel der Inferenzpläne (sk-sp-…) können kein Kontingent lesen.","ui.credentialKimiKeyLabel":"Kimi API Key","ui.credentialKimiHint":"KIMI_API_KEY, nur zur Abfrage des Kimi For Coding-Kontingents; die Anmeldung für Kimi-Modelle erfolgt weiterhin unter DSH-Einstellungen → Modelle.","ui.credentialKimiLoginReused":"DSH-Anmeldung wird verwendet (kein Schlüssel nötig)","ui.credentialGenericLabel":"{provider} · {ref}","ui.credentialGenericHint":"Schlüssel des Anbieters. Leer lassen, um den gleichnamigen Schlüssel aus den DSH-Einstellungen weiter zu verwenden.","ui.credentialConfigured":"Eingerichtet ({source})","ui.credentialNotConfigured":"Nicht eingerichtet","ui.credentialSourceFile":"lokale Anmeldedatendatei","ui.credentialSourceEnv":"Umgebungsvariable","ui.credentialSourceOther":"andere Quelle","ui.credentialSourceProjectEnv":"Projekt-.env-Datei","ui.credentialSourceUserEnv":"Benutzer-.env-Datei","ui.credentialPlaceholder":"Einfügen und dann speichern","ui.credentialSave":"Speichern","ui.credentialClear":"Löschen","ui.credentialSaved":"Gespeichert. Die Infoleiste wird sofort aktualisiert.","ui.credentialCleared":"Gelöscht","ui.credentialInvalidValue":"Ungültiges Format: keine Leerzeichen und keine Zeilenumbrüche.","ui.credentialWriteFailed":"Speichern fehlgeschlagen. Später erneut versuchen.","ui.credentialWriteUnsupported":"Dieser Host kann hier keine Anmeldedaten speichern; stattdessen die gleichnamigen Umgebungsvariablen setzen.","ui.credentialStorageHint":"Anmeldedaten gehen nur in den Anmeldedaten-Speicher von DSH (lokale .credentials.yaml, Rechte 0600). Die Plugin-Einstellungen werden nicht angefasst und gespeicherte Werte nie erneut angezeigt.","ui.credentialFootnote":"Schlüssel von Anbietern für Guthaben und Cloud-Abrechnung werden unter DSH-Einstellungen → Modelle eingerichtet und von diesem Plugin wiederverwendet; Anbieter, die eine lokale Anmeldung lesen (Codex usw.), brauchen hier ebenfalls nichts.","ui.tools":"Werkzeuge","ui.avgTTFT":"Durchschn. TTFT","ui.cacheHit":"Cache-Treffer","ui.cacheHitScope":"Nach Token: {hit} Treffer / {miss} Fehltreffer ({percent} % Treffer).\nUmfang: nur der Hauptagent dieser Sitzung, ohne Unteragenten.","ui.tokenScope":"Eingabe/Ausgabe summiert nur den Hauptagenten dieser Sitzung (ohne Unteragenten); Sitzungskosten enthalten Unteragenten.","ui.spendPartlyUnpriced":"Für einige Aufrufe ist kein Preis angegeben (es wird kein Preis eines anderen Modells eingesetzt); die tatsächlichen Kosten sind höher als angezeigt.","ui.input.BottomInfoBar":"Eingabe","ui.output":"Ausgabe","ui.savingView":"Ansicht wird gespeichert…","ui.clickToSwitchFullCompact":"Klicken, um zwischen vollständiger und kompakter Ansicht zu wechseln","ui.pressEnterOrSpaceFor":"Enter oder Leertaste für die kompakte Ansicht drücken.","ui.pressEnterOrSpaceFor.BottomInfoBar":"Enter oder Leertaste für die vollständige Ansicht drücken.","host.hour":"5 Stunden","host.unknownProvider":"Unbekannter Anbieter","error.subscription.request-failed":"Unerwarteter Fehler bei der Abfrage des Abonnementkontingents","host.settingsFileCouldNotBe":"Einstellungsdatei konnte nicht gespeichert werden","error.settings.save-failed":"settings.json konnte nicht gespeichert werden: {value}","error.balance.credentials":"Anmeldedaten konnten nicht gelesen werden","error.balance.not-configured":"Nicht eingerichtet: {credential}","error.balance.account-signed-out":"Das integrierte Konto ist abgemeldet","error.balance.account-unavailable":"Dieser Host hat keinen integrierten Kontodienst","error.balance.account-request-failed":"Guthaben des integrierten Kontos konnte nicht abgerufen werden","error.request.http":"Anfrage fehlgeschlagen: HTTP {status}.","error.request.parse":"Unerwartetes Antwortformat","error.subscription.not-connected":"ChatGPT-Abonnement nicht verbunden: keine Anmeldedaten in ~/.codex/auth.json gefunden. dsh-chatgpt-sub installieren und anmelden.","error.subscription.credentials-missing":"In den ChatGPT-Abonnement-Anmeldedaten fehlt id_token. dsh-chatgpt-sub installieren und erneut autorisieren.","error.subscription.app-auth-denied":"ChatGPT hat den Zugriff auf die Kontingentabfrage abgelehnt. Autorisiere es erneut auf der Kontoseite der DSH App.","error.subscription.app-auth-expired":"Die ChatGPT-Autorisierung ist abgelaufen. Autorisiere sie erneut auf der Kontoseite der DSH App.","error.subscription.app-auth-network":"Der ChatGPT-Kontingentdienst ist nicht erreichbar. Prüfe das Netzwerk und versuche es erneut.","error.subscription.app-auth-not-signed-in":"ChatGPT ist noch nicht angemeldet. Autorisiere es auf der Kontoseite der DSH App und aktualisiere dann.","error.subscription.app-auth-rate-limited":"Die ChatGPT-Kontingentabfrage wird zu häufig ausgeführt. Versuche es gleich erneut.","error.subscription.app-auth-unavailable":"Der ChatGPT-Kontingentdienst hat keine verwendbaren Daten geliefert. Versuche es gleich erneut.","error.subscription.app-auth-unsupported":"Diese DSH-Version kann das ChatGPT-Kontingent nicht abfragen. Aktualisiere die DSH App.","error.subscription.opencode-not-configured":"OpenCode Go ist nicht eingerichtet. OPENCODE_GO_API_KEY setzen oder opencode auth.json verwenden.","error.subscription.commandcode-not-configured":"Command Code ist nicht eingerichtet. COMMAND_CODE_API_KEY oder CMD_API_KEY setzen oder über die Command Code CLI anmelden.","error.subscription.commandcode-auth-failed":"Command Code-Anmeldedaten wurden abgelehnt. Erneut anmelden oder API-Schlüssel aktualisieren.","error.subscription.commandcode-unrecognized":"Command Code hat ein unbekanntes Kontingentformat geliefert; die vorherigen Daten bleiben erhalten.","error.subscription.openkodo-not-configured":"OpenKodo ist nicht konfiguriert. Setzen Sie OPENKODO_API_KEY in den DSH-Einstellungen → Modelle.","error.subscription.openkodo-auth-failed":"Der OpenKodo-API-Schlüssel ist nicht mehr gültig. Bitte aktualisieren Sie ihn.","error.subscription.openkodo-unrecognized":"OpenKodo hat ein nicht erkanntes Kontingentformat zurückgegeben (die API hat sich möglicherweise geändert). Die letzten Daten bleiben erhalten.","error.subscription.openkodo-no-plan":"Dieses OpenKodo-Konto hat keinen aktiven Tarif, daher gibt es keine Kontingentfenster anzuzeigen.","error.subscription.volcengine-not-configured":"Volcengine-Ark-AK/SK nicht konfiguriert. VOLC_ACCESS_KEY / VOLC_SECRET_KEY unter Kontingent-Zugangsdaten in den Plugin-Einstellungen eintragen.","error.subscription.volcengine-auth-failed":"Volcengine-Ark-AK/SK ungültig oder ohne Lesezugriff. AccessKey prüfen und ArkReadOnlyAccess gewähren.","error.subscription.volcengine-unrecognized":"Volcengine Ark hat ein unbekanntes Kontingentformat zurückgegeben (API ggf. geändert). Letzte Daten bleiben erhalten.","error.subscription.volcengine-no-plan":"Dieses Volcengine-Ark-Konto hat keinen aktiven Agent Plan / Coding Plan, daher gibt es keine Kontingentfenster anzuzeigen.","ui.credentialVolcengineIdLabel":"Volcengine AccessKey ID","ui.credentialVolcengineIdHint":"AccessKey ID eines Volcengine-Kontos oder IAM-Unterbenutzers zur Abfrage des Ark-Tarifkontingents.","ui.credentialVolcengineSecretLabel":"Volcengine AccessKey Secret","ui.credentialVolcengineHint":"Der Unterbenutzer braucht die ArkReadOnlyAccess-Richtlinie. Tarif-Inferenzschlüssel können das Kontingent nicht lesen; die Steuerungs-API braucht AK/SK-Signatur.","error.subscription.clinepass-not-configured":"ClinePass nicht konfiguriert. CLINE_API_KEY in DSH-Einstellungen → Modelle setzen.","error.subscription.clinepass-auth-failed":"ClinePass-API-Schlüssel ungültig. Bitte aktualisieren.","error.subscription.clinepass-unrecognized":"ClinePass hat ein unbekanntes Kontingentformat zurückgegeben (API ggf. geändert). Letzte Daten bleiben erhalten.","error.subscription.clinepass-no-plan":"Dieses ClinePass-Konto hat keinen aktiven Tarif, daher gibt es keine Kontingentfenster anzuzeigen.","error.subscription.stepfun-plan-not-configured":"StepFun Step Plan nicht konfiguriert. STEP_PLAN_API_KEY in DSH-Einstellungen → Modelle setzen.","error.subscription.stepfun-plan-auth-failed":"StepFun-Step-Plan-API-Schlüssel ungültig. Bitte aktualisieren.","error.subscription.stepfun-plan-unrecognized":"StepFun Step Plan hat ein unbekanntes Kontingentformat zurückgegeben (API ggf. geändert). Letzte Daten bleiben erhalten.","error.subscription.stepfun-plan-no-plan":"Dieses StepFun-Konto hat keinen aktiven Step Plan, daher gibt es keine Kontingentfenster anzuzeigen.","error.subscription.provider-no-key":"{provider} ist nicht konfiguriert. Bitte {credential} festlegen.","error.subscription.provider-auth":"Die {provider}-Zugangsdaten sind ungültig oder ohne Berechtigung. Bitte {credential} prüfen.","error.subscription.provider-unrecognized":"{provider} hat ein unbekanntes Kontingentformat zurückgegeben (die API wurde möglicherweise geändert). Letzte Daten werden behalten.","error.subscription.provider-no-plan":"Dieses {provider}-Konto hat keinen aktiven Plan, daher gibt es keine Kontingentfenster anzuzeigen.","ui.credentialZenmuxLabel":"ZenMux Management-API-Schlüssel","ui.credentialZenmuxHint":"Ein in der ZenMux-Konsole erstellter Management API Key zum Lesen des Abo-Kontingents. Normale Inferenz-Schlüssel können es nicht lesen.","ui.credentialGatewayUrlLabel":"Gateway-Site-URL","ui.credentialGatewayUrlHint":"Die URL Ihrer New API / One API / Sub2API-Site, z. B. https://www.packyapi.com (ohne /v1).","ui.credentialGatewayKeyLabel":"Gateway API Key","ui.credentialGatewayHint":"Der API-Schlüssel dieser Site. Er wird nur an die obige URL zum Lesen des Kontingents gesendet, nie gespeichert oder anderswohin gesendet.","error.subscription.tencent-not-configured":"Tencent Cloud SecretId/SecretKey nicht konfiguriert. TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY unter Kontingent-Zugangsdaten in den Plugin-Einstellungen setzen.","error.subscription.tencent-auth-failed":"Tencent Cloud SecretId/SecretKey ist ungültig oder hat keinen Lesezugriff. Schlüssel prüfen und TokenHub-Leseberechtigung erteilen.","error.subscription.tencent-unrecognized":"Tencent Token Plan hat ein unbekanntes Kontingentformat zurückgegeben (API möglicherweise geändert); letzte Daten bleiben erhalten.","error.subscription.tencent-no-plan":"Dieses Tencent-Cloud-Konto hat kein aktives Token-Plan-Personenpaket, daher gibt es keine Kontingentfenster anzuzeigen.","ui.credentialTencentIdLabel":"Tencent Cloud SecretId","ui.credentialTencentIdHint":"SecretId Ihres Tencent-Cloud-Kontos oder Unterbenutzers zur Abfrage des Token-Plan-Personenpaket-Kontingents.","ui.credentialTencentSecretLabel":"Tencent Cloud SecretKey","ui.credentialTencentHint":"Unterbenutzer brauchen TokenHub-Leseberechtigung. Der Inferenzschlüssel des Tarifs kann das Kontingent nicht lesen; die Steuerungs-API braucht SecretId/SecretKey-Signatur.","host.zhipu":"Zhipu {mapped}","host.zhipu.parseZaiQuota":"Zhipu {value}{value2}","error.subscription.zhipu-not-configured":"Zhipu-API-Schlüssel ist nicht eingerichtet. ZAI_API_KEY oder ZAI_CODING_CN_API_KEY setzen.","error.subscription.zhipu-auth-failed":"Zhipu-API-Authentifizierung fehlgeschlagen: Der Schlüssel ist abgelaufen oder ungültig.","error.subscription.zhipu-unrecognized":"Zhipu hat ein unbekanntes Kontingentformat geliefert (die API könnte sich geändert haben); die letzten bekannten Daten bleiben erhalten.","error.request.failed":"Anfrage fehlgeschlagen: {value} {msg}.","error.subscription.xiaomi-not-configured":"Xiaomi MiMo Token Plan-Anmeldedaten sind nicht eingerichtet: {credName} oder XIAOMI_API_KEY.","error.subscription.xiaomi-http":"Anfrage fehlgeschlagen: HTTP {value}.","error.subscription.minimax-not-configured":"MiniMax ist nicht eingerichtet. MINIMAX_API_KEY oder MINIMAX_CN_API_KEY setzen. Token Plan-Abfragen benötigen einen Subscription Key; nutzungsabhängige API-Schlüssel werden vom Server abgelehnt.","error.subscription.minimax-auth-failed":"MiniMax hat den API-Schlüssel abgelehnt: Token Plan-Abfragen benötigen einen Subscription Key (auf der Token Plan-Abonnementseite erzeugt). Nutzungsabhängige Schlüssel werden abgelehnt (status_code=1004 / HTTP 401).","error.subscription.minimax-unrecognized":"MiniMax hat ein unbekanntes Kontingentformat geliefert (die API könnte sich geändert haben); die letzten bekannten Daten bleiben erhalten.","error.subscription.alibaba-not-configured":"Der Alibaba Cloud AccessKey ist nicht eingerichtet. ALIBABA_CLOUD_ACCESS_KEY_ID und ALIBABA_CLOUD_ACCESS_KEY_SECRET setzen, um das Token Plan-Kontingent abzufragen.","error.subscription.alibaba-auth-failed":"Alibaba Cloud hat den aktuellen AccessKey abgelehnt. Prüfen, ob er zum Token Plan-Konto gehört, AliyunTokenPlanReadOnlyAccess und AliyunBSSReadOnlyAccess besitzt und in der Kontoverwaltung der Bailian-Konsole die Abonnementpaket-Berechtigung zugewiesen bekommen hat; monatliche Prozentwerte des Einzelplans benötigen zusätzlich modelstudio:GenerateCLIAccessToken.","error.subscription.alibaba-no-subscription":"In diesem Alibaba Cloud-Konto wurde kein lesbares Token Plan-Abonnement gefunden. Das Kontingent des Einzelplans muss in dem Konto gekauft und aktiv sein, zu dem dieser AccessKey gehört.","error.subscription.alibaba-unrecognized":"Alibaba Cloud hat nicht erkennbare Token Plan-Daten zurückgegeben; der letzte erfolgreiche Stand wurde beibehalten.","error.subscription.kimi-not-configured":"Die Kimi Coding Plan-Zugangsdaten sind nicht eingerichtet. KIMI_CODING_API_KEY oder MOONSHOT_API_KEY setzen.","error.subscription.kimi-auth-failed":"Kimi hat den aktuellen API-Schlüssel abgelehnt. Prüfen, ob es der dedizierte Schlüssel des Kimi For Coding-Abonnements ist.","error.subscription.kimi-unrecognized":"Kimi hat nicht erkennbare Kontingentdaten zurückgegeben; der letzte erfolgreiche Stand wurde beibehalten.","error.billing.together-not-configured":"Nicht eingerichtet: TOGETHER_API_KEY","host.actualMonthlyBillFromThe":"Tatsächliche Monatsabrechnung aus der Together Usage API","error.billing.fireworks-not-configured":"Nicht eingerichtet: FIREWORKS_API_KEY","error.billing.fireworks-account":"Konto konnte nicht gelesen werden (account_id fehlt)","host.actualBillForThisPeriod":"Tatsächliche Abrechnung dieses Zeitraums (Fireworks Billing Summary)","host.actualUsageForThisPeriod":"Tatsächliche Nutzung dieses Zeitraums (billingUsage als Ersatz; ohne Ausgabenbetrag)","error.billing.aws-not-configured":"Nicht eingerichtet: AWS-Anmeldedaten (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY)","error.billing.aws-http":"Anfrage fehlgeschlagen: HTTP {status}. Dem Token fehlt möglicherweise die Berechtigung ce:GetCostAndUsage","host.actualMonthlyBillFromAWS":"Tatsächliche Monatsabrechnung aus AWS Cost Explorer (etwa 24 Stunden verzögert)","error.billing.cloudflare-not-configured":"Nicht eingerichtet: CLOUDFLARE_API_KEY (Kontotoken mit Billing-Leseberechtigung erforderlich)","error.billing.cloudflare-account":"Nicht eingerichtet: CLOUDFLARE_ACCOUNT_ID","error.billing.cloudflare-http":"Anfrage fehlgeschlagen: HTTP {status}. Der Token benötigt Billing-Leseberechtigung","host.actualMonthlyUsageFromThe":"Tatsächliche Monatsnutzung aus der Cloudflare Billable Usage API (Alpha)","error.billing.huggingface-not-configured":"Nicht eingerichtet: HF_TOKEN (feingranulare Tokens benötigen Billing-Leseberechtigung)","host.actualMonthlyBillFromHF":"Tatsächliche Monatsabrechnung aus der Hugging Face Billing API","error.billing.openai-not-configured":"Nicht eingerichtet: OPENAI_ADMIN_KEY (die Monatsausgaben von OpenAI lassen sich nur mit einem Admin-API-Schlüssel abrufen)","host.actualMonthlyBillFromOpenAI":"Tatsächliche Ausgaben dieses Monats aus der OpenAI Costs API","ui.credentialOpenaiAdminLabel":"OpenAI-Admin-API-Schlüssel","ui.credentialOpenaiAdminHint":"Ein Admin-Schlüssel (sk-admin-…), erstellt unter Organisationseinstellungen → Admin keys auf der OpenAI-Plattform. Damit werden die Ausgaben dieses Monats abgerufen; ein normaler API-Schlüssel kann das nicht.","error.billing.anthropic-not-configured":"Nicht eingerichtet: ANTHROPIC_ADMIN_KEY (die Monatsausgaben von Anthropic lassen sich nur mit einem Admin-API-Schlüssel abrufen)","error.billing.xai-not-configured":"Nicht eingerichtet: XAI_MANAGEMENT_KEY (Guthaben und Rechnungen von xAI lassen sich nur mit einem Management-Schlüssel abrufen)","error.billing.baseten-not-configured":"Nicht eingerichtet: BASETEN_API_KEY","error.billing.qiniu-not-configured":"Nicht eingerichtet: QINIU_API_KEY","host.actualMonthlyBillFromAnthropic":"Ausgaben dieses Monats aus dem Anthropic-Kostenbericht. Gezählt wird nach UTC-Tagen; der heutige Tag kommt nach Tagesende dazu","host.xaiInvoiceAndPrepaid":"Fälliger Betrag für den aktuellen Abrechnungszeitraum laut xAI-Rechnungsvorschau","host.actualMonthlyBillFromBaseten":"Model-APIs-Ausgaben dieses Monats laut Baseten-Nutzungsübersicht","host.actualMonthlyBillFromQiniu":"Ausgaben dieses Monats bei Qiniu mit diesem Schlüssel, zum Listenpreis vor Abzug von Ressourcenpaketen","ui.credentialAnthropicAdminLabel":"Anthropic-Admin-API-Schlüssel","ui.credentialAnthropicAdminHint":"Ein Admin-Schlüssel (sk-ant-admin01-…), erstellt in den Organisationseinstellungen der Claude Console. Er liest die Ausgaben dieses Monats; normale Schlüssel und Workspace-Schlüssel können das nicht. Ein persönliches Konto muss zuerst eine Organisation anlegen.","ui.credentialXaiManagementLabel":"xAI-Management-Schlüssel","ui.credentialXaiManagementHint":"Ein Management-Schlüssel, erstellt unter Settings → Management Keys in der Grok Console. Er liest das Prepaid-Guthaben und die Rechnung dieses Zeitraums; ein normaler Inferenz-Schlüssel kann das nicht.","ui.credentialQoderPatLabel":"Persönliches Qoder-Zugriffstoken","ui.credentialQoderPatHint":"Ein Personal Access Token aus den Qoder-Kontoeinstellungen. Internationale und chinesische Token sind nicht austauschbar. Ein normaler Inferenz-Schlüssel liest den Planverbrauch nicht.","ui.credentialQoderCnPatLabel":"Persönliches Qoder-CN-Zugriffstoken","ui.credentialQoderCnPatHint":"Ein Personal Access Token aus dem Qoder-China-Konto. Es geht nur an openapi.qoder.com.cn und wird nicht mit dem internationalen Token vermischt.","ui.credentialXfyunCliLabel":"iFlytek-CLI-Token","ui.credentialXfyunCliHint":"Das Token der offiziellen iFlytek-Astron-CLI-Anmeldung. Es liest das Kontoguthaben. Ein MaaS-Inferenz-Schlüssel kann das nicht.","ui.billingCredentialSetupTitle":"Tragen Sie {credential} für {serviceName} unter Plugin-Einstellungen → Kontingent-Anmeldedaten ein; die Monatsausgaben aktualisieren sich nach dem Speichern","ui.billingCredentialSetupText":"{serviceName} braucht eigene Zugangsdaten: {credential}. Tragen Sie sie unter Plugin-Einstellungen → Kontingent-Anmeldedaten ein, um die Ausgaben dieses Monats zu sehen.","error.billing.request-failed":"Unerwarteter Fehler bei der Abrechnungsabfrage","host.spendSummaryFileMissingArchived":"Ausgabenübersicht fehlt: Archivierte Beträge sind nicht in den angezeigten Summen enthalten. Details bleiben in usage-archive/ zur manuellen Wiederherstellung.","host.spendLedgerCouldNotBe":"Ausgabenübersicht konnte nicht gespeichert werden","host.usageLedgerBusy":"Eine Antwort läuft noch. Abrechnungsaufzeichnungen erst nach deren Abschluss löschen.","error.ledger.clear-failed":"Abrechnungsaufzeichnungen konnten nicht vollständig gelöscht werden: {value}","error.ledger.snapshot-stale":"Archivierte Ausgabenübersichten konnten nicht gespeichert werden: {value}","host.basedOnYourLastSessions":"Basierend auf deinen letzten {count} Sitzungen","host.estimatedFromSpendingOverThe":"Geschätzt anhand der Ausgaben der letzten {SPEND_DAYS} Tage","host.patchMustIncludeFieldsOr":"patch muss fields, colors, timeZones oder customText enthalten","host.timeZonesMustBeAnObject":"timeZones muss ein Objekt sein","host.timeZoneMustBeAValid":"Zeitzone muss eine gültige IANA-Zone sein: {key}","host.customTextMustBeAString":"Eigener Text muss eine Zeichenkette sein","host.customTextTooLong":"Eigener Text darf 64 Zeichen nicht überschreiten","host.quotaDisplayModeInvalid":"Der Prozentmodus für Abonnement-Zeitfenster muss \"used\" oder \"remaining\" sein","host.displayCurrencyInvalid":"Die Anzeigewährung muss auto, USD, CNY, EUR, GBP, JPY, HKD oder KRW sein","host.infoDensityMustBeFullOrCompact":"Die Informationsanzeige muss full oder compact sein","host.fieldsMustBeAnObject":"fields muss ein Objekt sein","host.unknownFieldId":"Unbekannte Feld-ID: {key}","host.fieldVisibilityMustBeA":"Feldsichtbarkeit muss ein boolescher Wert sein: {key}","host.colorsMustBeAnObject":"colors muss ein Objekt sein","host.colorMustBeAPreset":"Farbe muss ein voreingestellter Name oder #RRGGBB sein: {key}","field.anchorGroup.label":"Anbieter und Modell","field.anchorGroup.note":"Zeigt Anbieter und Modell dieser Unterhaltung.","field.subServiceGroup.label":"Abonnementdienst und Modell","field.subServiceGroup.note":"Zeigt den Abonnementdienst und das aktuelle Modell oder den Tarif.","field.billingServiceGroup.label":"Abrechnungsdienst und Modell","field.billingServiceGroup.note":"Zeigt den Abrechnungsdienst und das aktuelle Modell.","field.customText.label":"Eigener Text","field.customText.note":"Zeigt eigenen Text als Notiz oder Signatur.","field.mainTime.label":"Hauptzeit","field.mainTime.note":"Zeigt die Hauptzeitzone; unter Uhrzeit und Datum anpassen.","field.worldTime.label":"Weltzeit","field.worldTime.note":"Zeigt eine weitere Zeitzone.","field.sessionCost.label":"Sitzungsausgaben","field.sessionCost.note":"Zeigt die tatsächlichen Ausgaben dieser Sitzung einschließlich Unteragenten.","field.todaySpend.label":"Heutige Ausgaben","field.todaySpend.note":"Zeigt die heutigen Ausgaben für das aktuelle Anbieter-Konto, Pekinger Zeit. Nutzung vor Beginn der Aufzeichnung durch das Plug-in ist nicht enthalten.","field.last30dSpend.label":"Letzte 30 Tage","field.last30dSpend.note":"Zeigt die Ausgaben der letzten 30 Tage. Auf breiten Bildschirmen erscheint eine zusätzliche Spalte; auf dem Handy entfällt sie.","field.balance.note":"Zeigt das Kontoguthaben; niedriges Guthaben wird rot hervorgehoben.","field.period.label":"Aktueller Zeitraum","field.period.note":"Zeigt bei Anbietern mit Spitzen-/Nebenzeitpreisen den aktuellen Zeitraum.","field.countdown.label":"Nächste Preisänderung","field.countdown.note":"Zeigt die Zeit bis zum nächsten Wechsel zwischen Spitzen- und Nebenzeitpreisen.","field.expiry.label":"Abonnementablauf","field.expiry.note":"Wird angezeigt, wenn der Anbieter ein Ablaufdatum liefert.","field.subWindow5h.label":"5-Stunden-Kontingent","field.subWindow5h.note":"Zeigt das verbleibende Kontingent im rollierenden 5-Stunden-Zeitfenster.","field.subWindowWeek.label":"Wöchentliches Kontingent","field.subWindowWeek.note":"Zeigt das verbleibende wöchentliche Kontingent.","field.subWindowMonth.label":"Monatliches Kontingent","field.subWindowMonth.note":"Zeigt das verbleibende monatliche Kontingent.","field.resetCountdown.label":"Kontingentzurücksetzung","field.resetCountdown.note":"Zeigt die verbleibende Zeit bis zur Zurücksetzung des aktuellen Kontingents.","field.subBalance.label":"Verfügbares Guthaben oder Credits","field.subBalance.note":"Zeigt das verfügbare Guthaben nutzungsabhängiger Konten oder verbleibende Credits bei Abonnements ohne sichtbares Kontingent-Zeitfenster.","field.billingSpend.label":"Monatliche Nutzung","field.billingSpend.note":"Zeigt tatsächliche Nutzung oder Ausgaben des aktuellen Abrechnungszeitraums.","field.budget.label":"Budgetstatus","field.budget.note":"Wird angezeigt, wenn der Anbieter einen Budgetprozentsatz meldet.","field.freeQuota.label":"Freikontingent","field.freeQuota.note":"Wird angezeigt, wenn der Anbieter ein Freikontingent anbietet, mit Restmenge und Zurücksetzungszeit.","field.nativeActivity.label":"Sitzungsstatistik","field.nativeActivity.note":"Zeigt die native Sitzungsstatistik-Schaltfläche von Harness (Gesprächsrunden, Schritte, Ausgabegeschwindigkeit). Klicken Sie darauf, um Details zu sehen; sie erscheint nur im vollständigen Modus.","field.nativeUsage.label":"Nutzung","field.nativeUsage.note":"Zeigt die native Nutzungsschaltfläche von Harness (Token-Gesamtmenge, Cache-Treffer). Klicken Sie darauf, um Details zu sehen; sie erscheint nur im vollständigen Modus.","field.turnsSteps.label":"Gesprächsrunden und Schritte","field.turnsSteps.note":"Zeigt Gesprächsrunden und Schritte dieser Sitzung.","field.llmTime.label":"Modellzeit","field.llmTime.note":"Zeigt die gesamte Inferenzzeit des Modells.","field.toolTime.label":"Werkzeugzeit","field.toolTime.note":"Zeigt die gesamte Ausführungszeit der Werkzeuge.","field.avgTTFT.label":"Durchschnittliche Zeit bis zum ersten Token","field.avgTTFT.note":"Zeigt die durchschnittliche Zeit bis zum ersten Token über die Modellschritte dieser Sitzung.","field.outputSpeed.label":"Ausgabegeschwindigkeit","field.outputSpeed.note":"Zeigt die durchschnittliche Ausgabegeschwindigkeit der Modellschritte mit Nutzungsdaten in dieser Sitzung (Token/s).","field.cacheHit.note":"Zeigt die Trefferquote des Prompt-Caches.","field.tokensIO.label":"Eingabe-/Ausgabetokens","field.tokensIO.note":"Zeigt die gesamten Eingabe-/Ausgabetokens dieser Sitzung.","field.contextUsage.label":"Kontextnutzung","field.contextUsage.note":"Zeigt die Kontextnutzung; je voller der Ring, desto weniger beschreibbarer Platz bleibt.","ui.contextAria":"{percent} des Kontexts genutzt","ui.contextUsed":"Genutzter Kontext","ui.contextSystem":"System-Prompt","ui.contextTools":"Werkzeugdefinitionen","ui.contextMessages":"Nachrichten der Unterhaltung","ui.contextFigures":"~{used} / {window}","number.thousand":"{value} Tsd.","number.million":"{value} Mio.","group.native":"Native Informationen","group.plugin":"Plugin-Informationen","group.notice":"Hinweise","group.native.desc":"Felder, die bereits in der DSH-Leiste vorhanden waren. Sie stehen in der nativen Statistikzeile, die nur im vollständigen Modus erscheint.","group.native.desc.pills":"Die beiden nativen Schaltflächen von Harness. Jede lässt sich einzeln ein- oder ausblenden; klicken Sie auf eine Schaltfläche, um Details zu sehen. Sie erscheinen nur im vollständigen Modus.","group.plugin.desc":"Felder, die dieses Plugin ergänzt, einschließlich des übernommenen Kontextrings. Sie stehen in der Hauptzeile, die in beiden Modi erscheint.","section.identity.label":"Anbieter und Modell","section.identity.desc":"Unabhängig von der Zahlungsart: Dienst und Modell dieser Unterhaltung.","section.subscription.label":"Abonnement: Monatstarif mit Kontingent","section.subscription.desc":"Ein Tarif wie ChatGPT füllt nur die folgenden Angaben: Kontingent-Zeitfenster, Kontingentzurücksetzung, Ablaufdatum und verfügbares Guthaben.","section.balance.label":"Prepaid-Guthaben: aufladen, dann nach Nutzung abbuchen","section.balance.desc":"Diese Anbieter füllen nur die folgenden Angaben: Guthaben, Sitzungsausgaben, aktueller Zeitraum und nächste Preisänderung.","section.billing.label":"Abgerechnete Nutzung: erst nutzen, dann monatliche Rechnung","section.billing.desc":"Diese Anbieter füllen nur die folgenden Angaben: Monatsnutzung, Budget und Freikontingent.","section.common.label":"Allgemeine Angaben","section.common.desc":"Unabhängig von der Abrechnung und bei jedem Anbieter nützlich: eigener Text, Uhren, Kontextnutzung.","ui.listSeparator":", ","ui.sentenceEnd":".","ui.fieldErrorPrefix":"„{label}“: ","ui.turnCount":"{count} Gesprächsrunde","ui.turnCountPlural":"{count} Gesprächsrunden","ui.stepCount":"{count} Schritt","ui.stepCountPlural":"{count} Schritte","ui.mainTimeZone":"Hauptzeitzone","ui.worldTimeZone":"Weltzeitzone","ui.customTextTitle":"Eigener Text","ui.customTextPlaceholder":"Text eingeben (höchstens 64 Zeichen)","ui.searchPlaceholder":"Nach Name oder Beschreibung suchen…","ui.searchFieldsLabel":"Anzeigbare Inhalte suchen","ui.searchResultCount":"{count} gefunden","ui.enabledFieldsCount":"{count} aktiviert","ui.noSearchResults":"Keine passenden Einstellungen gefunden","ui.mainTime":"Hauptzeit","ui.worldTime":"Weltzeit","ui.customText":"Eigener Text","language.title":"Sprache","language.description":"DSH folgen oder in diesem Browser eine Sprache für dieses Plugin wählen.","language.auto":"DSH folgen","language.saveFailed":"Spracheinstellung konnte nicht gespeichert werden. Lokalen Speicher erlauben und erneut versuchen."},"it":{"meta.title":"Barra informazioni inferiore","meta.description":"Mostra il modello attuale, il saldo e le spese sotto il campo di composizione.","ui.requestTimedOut":"Richiesta scaduta","ui.requestCanceled":"Richiesta annullata","ui.couldNotParseResponse":"Impossibile interpretare la risposta","ui.rpcFailed":"RPC non riuscita","ui.refreshFailed":"Aggiornamento non riuscito","color.red":"Rosso","color.green":"Verde","color.blue":"Blu","color.purple":"Viola","color.orange":"Arancione","color.neutral":"Neutro","ui.pleaseTryAgainLater":"Riprova più tardi","ui.restoreDefaultColor":"Ripristina il colore predefinito","ui.infoBarSettings":"Barra informazioni","ui.settingsAreTemporarilyUnavailable":"Le impostazioni sono temporaneamente indisponibili","ui.loadingInfoBarSettings":"Caricamento delle impostazioni…","ui.couldNotLoadInfoBar":"Impossibile caricare le impostazioni della barra informazioni: ","ui.changesAppliedButCouldNot":"Applicato, ma impossibile salvare in locale: ","ui.unknownReason":"Motivo sconosciuto","ui.couldNotSave":"{errorPrefix}Impossibile salvare: {value}","ui.color":"Colore di «{value}»: ","ui.hasAnInvalidColorEnter":"«{value}» ha un colore non valido. Inserisci #RRGGBB (ad esempio #0044CC).","ui.defaultColorsRestored":"Colori predefiniti ripristinati","ui.defaultLabelsRestored":"Visualizzazione predefinita ripristinata","ui.couldNotReset":"Impossibile ripristinare: {value}","ui.show":"Mostra {label}","ui.clickToHide":"Fai clic per nascondere","ui.clickToShow":"Fai clic per mostrare","ui.presetColor":"Colore predefinito di {label}","ui.customColor":"Colore personalizzato di {label}","ui.customColorOpenColorPicker":"Colore personalizzato (apri il selettore)","ui.customColorItem":"Personalizzato…","ui.colorSwatchLabel":"Colore di {label}","ui.hexColor":"Colore esadecimale di {label}","ui.expand":"Espandi","ui.collapse":"Comprimi","ui.saving":"Salvataggio…","ui.processing":"Elaborazione…","ui.visibleFields":"Informazioni da mostrare","ui.visibleFieldsDesc":"Gli interruttori di visualizzazione e i colori di ogni voce della barra sono qui, raggruppati e richiudibili.","ui.preview":"Anteprima","ui.densityTitle":"Densità","ui.densityDesc":"Colonne e dettaglio del pannello seguono questa scelta","ui.densityHint":"Standard mostra account, sessione e contesto; minimo solo account e contesto.","ui.appearance":"Aspetto","ui.advancedDesc":"Testo personalizzato, lingua, fusi e pulsanti nativi","ui.infoDetails":"Dettagli","ui.account":"Account","ui.refresh":"Aggiorna","ui.advanced":"Avanzato","ui.colors":"Colori","ui.presetMinimal":"Minimo","ui.presetStandard":"Standard","ui.presetFull":"Completo","ui.percent":"Quota","number.compactK":"K","number.compactM":"M","number.compactB":"Mld","number.compactWan":"K","number.compactYi":"M","ui.timeDateTitle":"Ora e data","ui.timeDateDesc":"Fusi orari dell’ora principale e mondiale.","ui.customTextSectionDesc":"Mostra una riga di testo personalizzato nella barra informazioni.","ui.resetConfirmTitle":"Ripristina le impostazioni della barra informazioni","ui.resetConfirmDescFields":"Ripristina tutte le scelte di visualizzazione predefinite. I colori personalizzati restano invariati e la modifica si applica subito.","ui.resetConfirmDescColors":"Tutti i colori personalizzati saranno cancellati e quelli predefiniti ripristinati. Gli interruttori dei campi restano invariati. Si applica subito alla barra informazioni.","ui.resetConfirmAcknowledge":"Comprendo che questo ripristino è irreversibile","ui.resetConfirmCancel":"Annulla","ui.resetConfirmConfirm":"Ripristina","ui.resetLabels":"Ripristina visualizzazione","ui.resetColors":"Ripristina colori","ui.resetRowTitle":"Ripristina valori predefiniti","ui.resetRowDesc":"Ripristina gli elementi visualizzati o i colori predefiniti.","ui.customTextCount":"{value}/64 caratteri","ui.couldNotDisplayInfoBar":"Impossibile mostrare le impostazioni della barra informazioni: {value}","ui.dataAndBilling":"Dati di fatturazione","ui.dataAndBillingDesc":"Esporta o cancella i registri di utilizzo e spesa salvati da questo plugin.","ui.exportBillingRecords":"Esporta fatturazione","ui.exportBillingRecordsDesc":"Esporta i registri come file CSV o JSON.","ui.exportBillingCsv":"Esporta CSV","ui.exportBillingJson":"Esporta JSON","ui.clearBillingRecords":"Cancella fatturazione","ui.clearBillingRecordsDesc":"Questa azione è irreversibile.","ui.clearBillingRecordsConfirm":"Cancellare tutti i registri di fatturazione salvati da questo plugin? Esportali prima. Questa azione è irreversibile, ma le impostazioni e i dati di accesso resteranno invariati.","ui.exportedBillingRecords":"Esportati {count} registri di fatturazione ({format})","ui.exportDownloadStarted":"Download di {count} registri di fatturazione ({format}).","ui.noBillingRecordsToExport":"Non ci sono registri di fatturazione da esportare.","ui.exportFailed":"Esportazione non riuscita: {value}","ui.exportIncomplete":"Impossibile leggere alcuni registri storici di fatturazione: {value}. Non è stato esportato nulla; riprova più tardi.","ui.clearFailed":"Impossibile cancellare i registri di fatturazione: {value}","ui.clearFailedWithoutDetails":"Impossibile cancellare completamente i registri di fatturazione","ui.clearedBillingRecords":"Cancellati {count} registri di fatturazione","ui.clearCanceled":"Annullato","ui.exportNotSupported":"Il download di file non è supportato in questo ambiente.","ui.weekly":"Settimanale","ui.monthly":"Mensile","ui.window":"Finestra","ui.quotaDisplayUsed":"Utilizzato","ui.quotaDisplayRemaining":"Rimanente","ui.quotaDisplayModeTitle":"Percentuale della finestra di abbonamento","ui.displayCurrencyTitle":"Valuta di visualizzazione","ui.displayCurrencyDesc":"Automatica: ogni importo viene mostrato nella sua valuta di fatturazione. Se scegli una valuta, gli importi vengono convertiti con un tasso approssimativo integrato (non in tempo reale); gli importi convertiti sono preceduti da ~.","ui.displayCurrencyAuto":"Automatica (valuta di fatturazione)","ui.pricingCatalogTitle":"Catalogo prezzi","ui.pricingCatalogVerified":"Ultima verifica: {time}","ui.pricingCatalogBuiltin":"Prezzi integrati verificati il {date}","ui.pricingCatalogStale":"Il catalogo è stato verificato l’ultima volta {time}, più di 7 giorni fa; da usare solo come riferimento","ui.pricingCatalogHolidaysExpired":"La tabella delle festività copre solo fino al {year}; i giorni festivi feriali di quell’anno potrebbero essere addebitati alla tariffa di punta","ui.quotaDisplayModeDesc":"Mostra le quote di abbonamento rimanenti o utilizzate. L’avviso di quota bassa si attiva sempre quando rimane meno del 20%.","ui.windowUsedRemaining":"Finestra {label}: utilizzato {usedPercent}% (rimanente {value}%)","ui.windowUsedRemainingResets":"Finestra {label}: utilizzato {usedPercent}% (rimanente {value}%) · Ripristino {value4}","ui.minimax":"MiniMax","ui.supportsImageInput":"Supporta immagini in ingresso.","ui.vision":"Visione","ui.unknown":"Sconosciuto","ui.unknownModel":"Modello sconosciuto","ui.modelSelectionPending":"Lettura del modello attuale","ui.modelCapabilityPending":"Verifica del supporto delle immagini in ingresso","ui.pluginVersion":"\nVersione del plugin: {current}","ui.provider":"Fornitore: {provLabel} {modelLabel}\n","ui.pricingPeakOffPeakBeijing":"Tariffe: ore di punta/non di punta (ora di Pechino; punta nei giorni feriali 09:00-12:00 e 14:00-18:00; non di punta nei fine settimana e nei giorni festivi cinesi)","ui.pricingFixed":"Tariffe: fisse","ui.pricingNotListedUsingDefaults":"Tariffe: non pubblicate; spesa non calcolata","ui.zhipu":"Zhipu","ui.xiaomiMiMo":"Xiaomi MiMo","ui.commandCode":"Command Code","ui.qwenTokenPlan":"Qwen Token Plan","ui.kimiCoding":"Kimi Coding","ui.subscription":"Abbonamento","ui.noSubscriptionFound":"Questo account non ha una quota di abbonamento {serviceName} leggibile. Verifica che l’abbonamento sia acquistato e attivo.","ui.cloudBilling":"Fatturazione cloud","ui.plan":"\nPiano: {plan}","ui.expiresLocalTime":"\nScadenza: {value} (ora locale)","ui.subscriptionServiceModel":"Servizio di abbonamento: {serviceName}\nModello: {rawModelLabel}{planLine}{expiryLine}{versionLine}","ui.balanceLookupIsNotYet":"Il saldo di questo fornitore non è ancora disponibile.","ui.notSupported":"Non supportato","ui.accountDataUnavailable":"Nessun dato pubblico dell’account","ui.accountDataUnavailableDetail":"Questo fornitore supporta il riconoscimento del modello e la contabilizzazione locale dell’utilizzo, ma non offre un endpoint pubblico di saldo o quota che il plugin possa leggere in sicurezza.","ui.notConfigured":"Non configurato: ","ui.notConfiguredConfigureItIn":"Non configurato: {credName}. Configuralo in Impostazioni → Modelli.","ui.notConfiguredSettingsModels":"{credName} non è configurato. Aggiungilo in Impostazioni → Modelli.","ui.accountSignedOut":"Account disconnesso","ui.accountSignedOutHow":"Accedi al tuo account DeepSeek nelle impostazioni DSH, sezione Account, e il saldo apparirà qui.","ui.balance":"Saldo: {symbol}{value}","ui.balanceDetailToppedUp":"Saldo ricaricato: {symbol}{value}","ui.balanceDetailGranted":"Saldo assegnato: {symbol}{value}","ui.balance.pushBalanceGroups":"Saldo","ui.low":"Basso","ui.balanceIsTemporarilyUnavailableShowing":"Il saldo è temporaneamente indisponibile. Sono mostrati gli ultimi dati e il tentativo verrà ripetuto automaticamente.","ui.couldNotLoadBalanceCheck":"Impossibile caricare il saldo. Controlla la connessione e la chiave API.","ui.balanceUnavailable":"Saldo non disponibile","ui.beijingTime":"Ora di Pechino: ","ui.peakPrice":"Tariffa di punta","ui.offPeakPrice":"Tariffa non di punta","ui.input":": ingresso ¥","ui.mCachedInput":"/M · ingresso in cache ¥","ui.mOutput":"/M · uscita ¥","ui.beijingTimeSwitchesTo":"Ora di Pechino: {atLabel}, passaggio a ","ui.until":"Fino a ","ui.offPeak":"ore non di punta","ui.peak":"ore di punta","ui.today":"Oggi {symbol}{value}","ui.lastDays":"Ultimi 30 giorni {symbol}{value}","ui.allTime":"Totale {symbol}{value}","ui.sessionIncludingSubagents":"Sessione {costTxt} (inclusi gli agenti secondari){value}","ui.session":"Sessione","ui.thisChat":"Questa chat","ui.sessionCostSince":"Conteggiato da {time}; l'uso precedente all'attivazione del plugin non è incluso.","ui.spendIsTemporarilyUnavailableChat":"La spesa è temporaneamente indisponibile. La chat non è interessata.","ui.spendUnavailable":"Spesa non disponibile","ui.noSignInCredentialsFound":"Nessun dato di accesso trovato per {serviceName}. Autorizza di nuovo.","ui.credentialsHaveExpiredPleaseReauthorize":"I dati di accesso a {serviceName} sono scaduti. Autorizza di nuovo.","ui.deniedAccessReauthorizeOrTry":"{serviceName} ha negato l’accesso. Autorizza di nuovo o riprova più tardi.","ui.rateLimitReachedPleaseTry":"Limite di richieste di {serviceName} raggiunto. Riprova più tardi.","ui.timedOutCheckYourConnection":"Tempo scaduto per {serviceName}. Controlla la connessione e riprova.","ui.returnedAnUnrecognizedResponsePlease":"{serviceName} ha restituito una risposta non riconosciuta. Riprova più tardi.","ui.isTemporarilyUnavailableCheckYour":"{serviceName} è temporaneamente indisponibile. Controlla la connessione e riprova.","ui.subscriptionExpiresLocalTime":"Scadenza abbonamento: {value} (ora locale)","ui.expires":"Scadenza","ui.subscriptionSource":"Origine abbonamento: {value} (","ui.prepaidBalance":"Saldo disponibile","ui.billingPrepaidBalance":"Saldo prepagato: {value}","ui.availableBalanceLabel":"Saldo disponibile","ui.remainingCredits":"Crediti rimanenti","ui.availableBalance":"Saldo disponibile: {balTxt}","ui.availableCredits":"Crediti rimanenti: {value}","ui.tokenPassRemaining":"Token Pass rimanente: {value}","ui.subscriptionSource.titleLines":"Origine abbonamento: {value}","ui.windowRemainingUsed":"Finestra {label}: rimanente {value}% (utilizzato {usedPercent}%)","ui.resetsResetsIn":" · Ripristino {value} · Tra {value2}","ui.windowRemainingUsedResets":"Finestra {label}: rimanente {value}% (utilizzato {usedPercent}%) · Ripristino {value4}","ui.resetsIn":"Ripristino tra","ui.configureItInSettingsModels":". Configuralo in Impostazioni → Modelli.","ui.deniedAccessTheTokenMay":"{serviceName} ha negato l’accesso: il token potrebbe non avere il permesso di lettura della fatturazione.","ui.billingIsTemporarilyUnavailableCheck":"La fatturazione di {serviceName} è temporaneamente indisponibile. Controlla connessione e permessi, poi riprova.","ui.billingSource":"Origine fatturazione: {value}","ui.thisMonthSSpend":"Spesa del mese: {symbol}{value}","ui.budgetUsed":"Budget utilizzato: {value}%","ui.dailyFreeQuotaRemaining":"Quota gratuita giornaliera rimanente: {value}","ui.thisMonth":"Questo mese","ui.thisMonthSUsage":"Utilizzo del mese","ui.budget":"Budget","ui.free":"Gratuito","ui.resetsIn.pushBillingGroups":"{value} · Ripristino tra {value2}","ui.billingServiceModel":"Servizio di fatturazione: {serviceName}\nModello: {modelLabel}{versionLine}","ui.pricing":"Tariffe","ui.spend":"Spesa","ui.mode":"Modalità","ui.subscriptionQuota":"Quota abbonamento","ui.billing":"Fatturazione","ui.temporarilyUnavailableKeepingTheLast":": temporaneamente indisponibile. Gli ultimi dati sono conservati e il tentativo verrà ripetuto automaticamente.","ui.spendJournalSavedButThe":"Diario delle spese salvato, ma il registro leggibile non è stato aggiornato: ","ui.thisSpendRecordWasNot":"Questa spesa non è stata salvata e non verrà aggiunta ai totali: ","ui.ledgerUpdatePending":"Aggiornamento del registro in attesa","ui.spendNotSaved":"Spesa non salvata","ui.versionAndUpdateTitle":"Versione e aggiornamenti","ui.versionAndUpdateDesc":"Gli aggiornamenti sostituiscono solo i file del plugin; i registri di fatturazione e le impostazioni restano invariati.","ui.versionUnavailable":"DSH attualmente in esecuzione non ha ancora caricato questa versione del plugin, quindi qui può essere mostrata solo questa riga. Riavvia DSH per vedere la versione attiva, la modalità di aggiornamento e il pulsante di verifica.","ui.versionRunning":"Versione in esecuzione {version}","ui.versionLatest":"Ultima versione {version}","ui.versionLastCheck":"Ultima verifica {time}","ui.versionUnknown":"Sconosciuta","ui.timeJustNow":"adesso","ui.timeMinutesAgo":"{n} min fa","ui.timeHoursAgo":"{n} h fa","ui.timeDaysAgo":"{n} giorni fa","ui.autoUpdateTitle":"Metodo di aggiornamento","ui.updateModeAutoDesc":"Verifica e installa all’avvio di DSH. Durante l’uso, una verifica manuale chiede conferma prima dell’installazione.","ui.updateModeManualDesc":"Non installa all’avvio. Durante l’uso, una verifica manuale chiede conferma prima dell’installazione.","ui.updateModeAuto":"Aggiornamenti automatici","ui.updateModeManual":"Aggiornamenti manuali","ui.updateConfirm":"È disponibile la versione {version}. Aggiornare ora il plugin? Riavvia DSH per applicarla.","ui.updateConfirmTitle":"Installare la nuova versione?","ui.updateConfirmAcknowledge":"Ho capito la nota sopra","ui.updateConfirmCancel":"Annulla","ui.updateConfirmConfirm":"Conferma","ui.updateCheckNow":"Verifica ora","ui.updateChecking":"Verifica…","ui.updateInstallNow":"Aggiorna a {version}","ui.updateInstalling":"Aggiornamento a {version}…","ui.updateAvailableNow":"La versione {version} è pronta; puoi aggiornare ora.","ui.updateRollbackFailed":"Il ripristino non è riuscito perché non esiste un backup utilizzabile. Disinstalla e reinstalla dalla pagina dei plugin.","ui.updateHostOutdated":"Questa azione non è stata eseguita: DSH in esecuzione usa ancora la vecchia logica di aggiornamento. Riavvia DSH per far funzionare il pulsante.","ui.updateUpToDate":"Aggiornato.","ui.updateDisabled":"Gli aggiornamenti automatici non sono disponibili qui","ui.updateDisabledWhy":"Gli aggiornamenti automatici richiedono che il plugin sia installato nella cartella dei plugin DSH. Questa copia proviene dal codice sorgente o da un collegamento; usa il comando di aggiornamento originale.","ui.updatePendingRestart":"Aggiornato a {version}. Riavvia DSH per attivarla.","ui.updateFailed":"L’ultimo aggiornamento non è riuscito","ui.updateFallbackWhy":"Se la nuova versione dà problemi, puoi tornare a quella precedente.","ui.updateHoldWhy":"Hai bloccato questa versione, quindi non verrà installata automaticamente.","ui.updateErrorIncompleteDownload":"Il download era incompleto (connessione interrotta). Questo aggiornamento è stato abbandonato e la versione attuale è rimasta intatta.","ui.updateErrorIntegrityMismatch":"Il pacchetto di aggiornamento non ha superato il controllo di sicurezza ed è stato scartato. La versione attuale è rimasta intatta.","ui.updateErrorDownloadFailed":"Impossibile raggiungere il server degli aggiornamenti. Riprova più tardi.","ui.updateErrorTooLarge":"Il pacchetto di aggiornamento era insolitamente grande ed è stato scartato.","ui.updateErrorPayloadMismatch":"Il pacchetto di aggiornamento non corrispondeva al numero di versione ed è stato scartato.","ui.updateErrorPayloadUnsafe":"Il pacchetto di aggiornamento conteneva un percorso di file inatteso ed è stato scartato.","ui.updateErrorCheckFailed":"La verifica della versione non è riuscita, forse per un problema di rete.","ui.updateErrorUnknown":"L’aggiornamento non è riuscito. I dettagli sono nel registro degli aggiornamenti.","ui.updateRollback":"Torna alla versione precedente","ui.updateRolledBack":"Ripristinata la versione precedente {version}.","ui.updateDowngradePending":"La versione su disco {version} è precedente a quella in esecuzione {running}. Riavvia DSH per tornare a {version}.","ui.updateHeld":"La versione {version} è bloccata e non verrà installata automaticamente.","ui.updateAllowHeld":"Consenti aggiornamento a {version}","ui.updateRestartBadge":"Riavvia per applicare","ui.updateFailedBadge":"Aggiornamento non riuscito","ui.whatsNewMany":"{count} novità","ui.whatsNewDismiss":"Ignora","ui.whatsNewRecord":"Cronologia aggiornamenti","ui.whatsNewPending":"Novità in {version}","ui.whatsNewFullLog":"Registro completo su GitHub","ui.credentialsTitle":"Dati di accesso per la quota","ui.credentialCardCrashed":"La sezione delle credenziali di quota non è stata visualizzata. Le altre impostazioni non sono interessate; aggiorna la pagina o riavvia DSH per recuperare.","ui.credentialGuide":"Qui compaiono solo i provider che richiedono credenziali quota aggiuntive; collega le chiavi dei modelli in Impostazioni DSH → Modelli.","ui.credentialSummaryBound":"{count} provider collegati ({names})","ui.credentialSummaryNone":"Nessuna credenziale quota collegata rilevata","ui.credentialOthers":"Altri provider ({count})","ui.credentialBoundGroup":"Collegati ({count})","ui.credentialNoneBound":"Nessun provider collegato rilevato; apri «Altri provider» per aggiungere credenziali.","ui.quotaCredentialSetupTitle":"Compila {credential} di {serviceName} in Impostazioni plugin → Dati di accesso per la quota; la quota si aggiorna automaticamente al salvataggio","ui.quotaCredentialSetupText":"Questo provider richiede dati di accesso dedicati per la quota: {credential}. Apri Impostazioni plugin → Dati di accesso per la quota e compila per mostrare la quota","ui.credentialsDesc":"I provider che richiedono dati di accesso di sola lettura dedicati si compilano qui; i valori vanno nei dati di accesso DSH (.credentials.yaml locale, modalità 0600), non nelle impostazioni del plugin.","ui.credentialAlibabaIdLabel":"Alibaba Cloud AccessKey ID","ui.credentialAlibabaIdHint":"AccessKey ID di un account Alibaba Cloud o di un utente RAM, usato per consultare la quota Token Plan.","ui.credentialAlibabaSecretLabel":"Alibaba Cloud AccessKey Secret","ui.credentialAlibabaHint":"L'utente RAM necessita di AliyunTokenPlanReadOnlyAccess e AliyunBSSReadOnlyAccess, oltre al permesso di pacchetto di abbonamento assegnato nella Gestione account della console Bailian; le percentuali mensili del piano individuale richiedono anche modelstudio:GenerateCLIAccessToken. Le chiavi dei piani di inferenza (sk-sp-…) non possono leggere la quota.","ui.credentialKimiKeyLabel":"Kimi API Key","ui.credentialKimiHint":"KIMI_API_KEY, solo per consultare la quota di Kimi For Coding; l’accesso ai modelli Kimi resta in Impostazioni DSH → Modelli.","ui.credentialKimiLoginReused":"Si usa l’accesso DSH (nessuna chiave necessaria)","ui.credentialGenericLabel":"{provider} · {ref}","ui.credentialGenericHint":"Chiave del provider. Se vuota, continua a usare la chiave con lo stesso nome in Impostazioni DSH.","ui.credentialConfigured":"Configurato ({source})","ui.credentialNotConfigured":"Non configurato","ui.credentialSourceFile":"file dei dati di accesso locale","ui.credentialSourceEnv":"variabile d’ambiente","ui.credentialSourceOther":"altra origine","ui.credentialSourceProjectEnv":"file .env del progetto","ui.credentialSourceUserEnv":"file .env dell’utente","ui.credentialPlaceholder":"Incolla il valore e salva","ui.credentialSave":"Salva","ui.credentialClear":"Cancella","ui.credentialSaved":"Salvato. La barra delle informazioni si aggiorna subito.","ui.credentialCleared":"Cancellato","ui.credentialInvalidValue":"Formato non valido: niente spazi né interruzioni di riga.","ui.credentialWriteFailed":"Salvataggio non riuscito. Riprova più tardi.","ui.credentialWriteUnsupported":"Questo host non può scrivere dati di accesso qui; configura le variabili d’ambiente con lo stesso nome.","ui.credentialStorageHint":"I dati di accesso vanno solo nell’archivio dei dati di accesso di DSH (file locale .credentials.yaml, permessi 0600). Le impostazioni del plugin non vengono toccate e i valori salvati non vengono mai più mostrati.","ui.credentialFootnote":"Le chiavi dei provider di saldo e fatturazione cloud si impostano in Impostazioni DSH → Modelli e questo plugin le riusa; anche i provider che leggono un accesso locale (Codex ecc.) non devono inserire nulla qui.","ui.tools":"Strumenti","ui.avgTTFT":"TTFT medio","ui.cacheHit":"Riscontri cache","ui.cacheHitScope":"Per token: {hit} riscontri / {miss} mancati ({percent}% di riscontri).\nAmbito: solo l’agente principale di questa sessione, esclusi gli agenti secondari.","ui.tokenScope":"Ingresso/uscita sommano solo l’agente principale di questa sessione (esclusi gli agenti secondari); il costo della sessione include gli agenti secondari.","ui.spendPartlyUnpriced":"Alcune chiamate non hanno un prezzo pubblicato (non viene sostituito con il prezzo di un altro modello); il costo reale supera quello mostrato.","ui.input.BottomInfoBar":"Ingresso","ui.output":"Uscita","ui.savingView":"Salvataggio della visualizzazione…","ui.clickToSwitchFullCompact":"Fai clic per passare tra visualizzazione completa e compatta","ui.pressEnterOrSpaceFor":"Premi Invio o Spazio per la visualizzazione compatta.","ui.pressEnterOrSpaceFor.BottomInfoBar":"Premi Invio o Spazio per la visualizzazione completa.","host.hour":"5 ore","host.unknownProvider":"Fornitore sconosciuto","error.subscription.request-failed":"Errore inatteso nella richiesta della quota di abbonamento","host.settingsFileCouldNotBe":"Impossibile salvare il file delle impostazioni","error.settings.save-failed":"Impossibile salvare settings.json: {value}","error.balance.credentials":"Impossibile leggere le credenziali","error.balance.not-configured":"Non configurato: {credential}","error.balance.account-signed-out":"L’account integrato è disconnesso","error.balance.account-unavailable":"Questo host non ha un servizio account integrato","error.balance.account-request-failed":"Impossibile recuperare il saldo dell’account integrato","error.request.http":"Richiesta non riuscita: HTTP {status}.","error.request.parse":"Formato della risposta inatteso","error.subscription.not-connected":"L’abbonamento ChatGPT non è collegato: credenziali non trovate in ~/.codex/auth.json. Installa dsh-chatgpt-sub e accedi.","error.subscription.credentials-missing":"Nelle credenziali dell’abbonamento ChatGPT manca id_token. Installa dsh-chatgpt-sub e autorizza di nuovo.","error.subscription.app-auth-denied":"ChatGPT ha negato l'accesso alla lettura del quota. Autorizzalo di nuovo nella pagina account dell'app DSH.","error.subscription.app-auth-expired":"L'autorizzazione ChatGPT è scaduta. Autorizzala di nuovo nella pagina account dell'app DSH.","error.subscription.app-auth-network":"Impossibile raggiungere il servizio quota di ChatGPT. Controlla la rete e riprova.","error.subscription.app-auth-not-signed-in":"ChatGPT non è ancora connesso. Autorizzalo nella pagina account dell'app DSH, poi aggiorna.","error.subscription.app-auth-rate-limited":"La lettura del quota ChatGPT è limitata per frequenza. Riprova tra poco.","error.subscription.app-auth-unavailable":"Il servizio quota di ChatGPT non ha restituito dati utilizzabili. Riprova tra poco.","error.subscription.app-auth-unsupported":"Questa versione di DSH non può leggere il quota di ChatGPT. Aggiorna l'app DSH.","error.subscription.opencode-not-configured":"OpenCode Go non è configurato. Imposta OPENCODE_GO_API_KEY o usa auth.json di opencode.","error.subscription.commandcode-not-configured":"Command Code non è configurato. Imposta COMMAND_CODE_API_KEY, CMD_API_KEY o accedi con la CLI di Command Code.","error.subscription.commandcode-auth-failed":"Le credenziali Command Code sono state rifiutate. Accedi di nuovo o aggiorna la chiave API.","error.subscription.commandcode-unrecognized":"Command Code ha restituito un formato di quota non riconosciuto; i dati precedenti sono stati conservati.","error.subscription.openkodo-not-configured":"OpenKodo non è configurato. Imposta OPENKODO_API_KEY in Impostazioni DSH → Modelli.","error.subscription.openkodo-auth-failed":"La chiave API di OpenKodo non è più valida. Aggiornala.","error.subscription.openkodo-unrecognized":"OpenKodo ha restituito un formato di quota non riconosciuto (l'API potrebbe essere cambiata). Conservo gli ultimi dati.","error.subscription.openkodo-no-plan":"Questo account OpenKodo non ha un piano attivo, quindi non ci sono finestre di quota da mostrare.","error.subscription.volcengine-not-configured":"AK/SK Volcengine Ark non configurati. Aggiungi VOLC_ACCESS_KEY / VOLC_SECRET_KEY in Credenziali quota nelle impostazioni del plugin.","error.subscription.volcengine-auth-failed":"AK/SK Volcengine Ark non valido o senza accesso in sola lettura. Controlla l'AccessKey e concedi ArkReadOnlyAccess.","error.subscription.volcengine-unrecognized":"Volcengine Ark ha restituito un formato di quota non riconosciuto (l'API potrebbe essere cambiata). Conservo gli ultimi dati.","error.subscription.volcengine-no-plan":"Questo account Volcengine Ark non ha un Agent Plan / Coding Plan attivo, quindi non ci sono finestre di quota da mostrare.","ui.credentialVolcengineIdLabel":"AccessKey ID Volcengine","ui.credentialVolcengineIdHint":"AccessKey ID di un account Volcengine o sotto-utente IAM, usato per consultare la quota del piano Ark.","ui.credentialVolcengineSecretLabel":"AccessKey Secret Volcengine","ui.credentialVolcengineHint":"Il sotto-utente ha bisogno della policy ArkReadOnlyAccess. Le chiavi di inferenza del piano non leggono la quota; l'API di controllo richiede firma AK/SK.","error.subscription.clinepass-not-configured":"ClinePass non configurato. Imposta CLINE_API_KEY in Impostazioni DSH → Modelli.","error.subscription.clinepass-auth-failed":"Chiave API ClinePass non valida. Aggiornala.","error.subscription.clinepass-unrecognized":"ClinePass ha restituito un formato di quota non riconosciuto (l'API potrebbe essere cambiata). Conservo gli ultimi dati.","error.subscription.clinepass-no-plan":"Questo account ClinePass non ha un piano attivo, quindi non ci sono finestre di quota da mostrare.","error.subscription.stepfun-plan-not-configured":"StepFun Step Plan non configurato. Imposta STEP_PLAN_API_KEY in Impostazioni DSH → Modelli.","error.subscription.stepfun-plan-auth-failed":"Chiave API StepFun Step Plan non valida. Aggiornala.","error.subscription.stepfun-plan-unrecognized":"StepFun Step Plan ha restituito un formato di quota non riconosciuto (l'API potrebbe essere cambiata). Conservo gli ultimi dati.","error.subscription.stepfun-plan-no-plan":"Questo account StepFun non ha uno Step Plan attivo, quindi non ci sono finestre di quota da mostrare.","error.subscription.provider-no-key":"{provider} non è configurato. Imposta {credential}.","error.subscription.provider-auth":"La credenziale {provider} non è valida o non ha permessi. Controlla {credential}.","error.subscription.provider-unrecognized":"{provider} ha restituito un formato di quota non riconosciuto (l'API potrebbe essere cambiata). Conservo gli ultimi dati.","error.subscription.provider-no-plan":"Questo account {provider} non ha un piano attivo, quindi non ci sono finestre di quota da mostrare.","ui.credentialZenmuxLabel":"Chiave API di gestione ZenMux","ui.credentialZenmuxHint":"Una Management API Key creata nella console ZenMux per leggere la quota di abbonamento. Le normali chiavi di inferenza non possono leggerla.","ui.credentialGatewayUrlLabel":"URL del sito gateway","ui.credentialGatewayUrlHint":"L'URL del tuo sito New API / One API / Sub2API, es. https://www.packyapi.com (senza /v1).","ui.credentialGatewayKeyLabel":"API Key del gateway","ui.credentialGatewayHint":"La chiave API di quel sito. Viene inviata solo all'URL sopra per leggere la quota, mai memorizzata né inviata altrove.","error.subscription.tencent-not-configured":"SecretId/SecretKey Tencent Cloud non configurati. Imposta TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY in Credenziali quota nelle impostazioni del plugin.","error.subscription.tencent-auth-failed":"SecretId/SecretKey Tencent Cloud non valido o senza accesso in sola lettura. Controlla la chiave e concedi il permesso TokenHub in sola lettura.","error.subscription.tencent-unrecognized":"Tencent Token Plan ha restituito un formato quota non riconosciuto (l'API potrebbe essere cambiata); ultimi dati conservati.","error.subscription.tencent-no-plan":"Questo account Tencent Cloud non ha un pacchetto personale Token Plan attivo, quindi non ci sono finestre di quota da mostrare.","ui.credentialTencentIdLabel":"SecretId Tencent Cloud","ui.credentialTencentIdHint":"SecretId del tuo account o sotto-utente Tencent Cloud, usato per interrogare la quota del pacchetto personale Token Plan.","ui.credentialTencentSecretLabel":"SecretKey Tencent Cloud","ui.credentialTencentHint":"I sotto-utenti necessitano del permesso TokenHub in sola lettura. La chiave di inferenza del piano non può leggere la quota; l'API del piano di controllo richiede la firma SecretId/SecretKey.","host.zhipu":"Zhipu {mapped}","host.zhipu.parseZaiQuota":"Zhipu {value}{value2}","error.subscription.zhipu-not-configured":"La chiave API Zhipu non è configurata. Imposta ZAI_API_KEY o ZAI_CODING_CN_API_KEY.","error.subscription.zhipu-auth-failed":"Autenticazione API Zhipu non riuscita: la chiave è scaduta o non valida.","error.subscription.zhipu-unrecognized":"Zhipu ha restituito un formato di quota non riconosciuto (l’API potrebbe essere cambiata); gli ultimi dati noti sono conservati.","error.request.failed":"Richiesta non riuscita: {value} {msg}.","error.subscription.xiaomi-not-configured":"Le credenziali Xiaomi MiMo Token Plan non sono configurate: {credName} o XIAOMI_API_KEY.","error.subscription.xiaomi-http":"Richiesta non riuscita: HTTP {value}.","error.subscription.minimax-not-configured":"MiniMax non è configurato. Imposta MINIMAX_API_KEY o MINIMAX_CN_API_KEY. Le richieste Token Plan richiedono una Subscription Key; le chiavi API a consumo sono rifiutate dal server.","error.subscription.minimax-auth-failed":"MiniMax ha rifiutato la chiave API: le richieste Token Plan richiedono una Subscription Key (generata nella pagina di abbonamento Token Plan). Le chiavi a consumo sono rifiutate (status_code=1004 / HTTP 401).","error.subscription.minimax-unrecognized":"MiniMax ha restituito un formato di quota non riconosciuto (l’API potrebbe essere cambiata); gli ultimi dati noti sono conservati.","error.subscription.alibaba-not-configured":"L’AccessKey di Alibaba Cloud non è configurata. Imposta ALIBABA_CLOUD_ACCESS_KEY_ID e ALIBABA_CLOUD_ACCESS_KEY_SECRET per interrogare la quota Token Plan.","error.subscription.alibaba-auth-failed":"Alibaba Cloud ha rifiutato l'AccessKey attuale. Verifica che appartenga all'account Token Plan, che disponga di AliyunTokenPlanReadOnlyAccess e AliyunBSSReadOnlyAccess e che abbia il permesso di pacchetto di abbonamento assegnato nella Gestione account della console Bailian; le percentuali mensili del piano individuale richiedono anche modelstudio:GenerateCLIAccessToken.","error.subscription.alibaba-no-subscription":"Nessun abbonamento Token Plan leggibile è stato trovato in questo account Alibaba Cloud. La quota del piano individuale deve essere acquistata e attiva nell’account a cui appartiene questa AccessKey.","error.subscription.alibaba-unrecognized":"Alibaba Cloud ha restituito dati Token Plan non riconosciuti; l’ultima istantanea valida è stata mantenuta.","error.subscription.kimi-not-configured":"Le credenziali di Kimi Coding Plan non sono configurate. Imposta KIMI_CODING_API_KEY o MOONSHOT_API_KEY.","error.subscription.kimi-auth-failed":"Kimi ha rifiutato la chiave API attuale. Verifica che sia la chiave dedicata all’abbonamento Kimi For Coding.","error.subscription.kimi-unrecognized":"Kimi ha restituito dati di quota non riconosciuti; l’ultima istantanea valida è stata mantenuta.","error.billing.together-not-configured":"Non configurato: TOGETHER_API_KEY","host.actualMonthlyBillFromThe":"Fattura mensile effettiva dall’API Together Usage","error.billing.fireworks-not-configured":"Non configurato: FIREWORKS_API_KEY","error.billing.fireworks-account":"Impossibile leggere l’account (account_id mancante)","host.actualBillForThisPeriod":"Fattura effettiva per questo periodo (Fireworks Billing Summary)","host.actualUsageForThisPeriod":"Utilizzo effettivo per questo periodo (ripiego billingUsage; senza importo della spesa)","error.billing.aws-not-configured":"Non configurato: credenziali AWS (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY)","error.billing.aws-http":"Richiesta non riuscita: HTTP {status}. Il token potrebbe non avere il permesso ce:GetCostAndUsage","host.actualMonthlyBillFromAWS":"Fattura mensile effettiva da AWS Cost Explorer (ritardo di circa 24 ore)","error.billing.cloudflare-not-configured":"Non configurato: CLOUDFLARE_API_KEY (richiede un token a livello di account con permesso di lettura Billing)","error.billing.cloudflare-account":"Non configurato: CLOUDFLARE_ACCOUNT_ID","error.billing.cloudflare-http":"Richiesta non riuscita: HTTP {status}. Il token richiede il permesso di lettura Billing","host.actualMonthlyUsageFromThe":"Utilizzo mensile effettivo dall’API Cloudflare Billable Usage (Alpha)","error.billing.huggingface-not-configured":"Non configurato: HF_TOKEN (i token con permessi granulari richiedono la lettura Billing)","host.actualMonthlyBillFromHF":"Fattura mensile effettiva dall’API Hugging Face Billing","error.billing.openai-not-configured":"Non configurato: OPENAI_ADMIN_KEY (la spesa mensile di OpenAI si legge solo con una chiave API amministratore)","host.actualMonthlyBillFromOpenAI":"Spesa effettiva di questo mese dall’API Costs di OpenAI","ui.credentialOpenaiAdminLabel":"Chiave API amministratore OpenAI","ui.credentialOpenaiAdminHint":"Una chiave Admin (sk-admin-…) creata in Impostazioni organizzazione → Admin keys sulla piattaforma OpenAI. Serve a leggere la spesa del mese; una normale chiave API non può.","error.billing.anthropic-not-configured":"Non configurato: ANTHROPIC_ADMIN_KEY (la spesa mensile di Anthropic si legge solo con una chiave API amministratore)","error.billing.xai-not-configured":"Non configurato: XAI_MANAGEMENT_KEY (saldo e fatture di xAI si leggono solo con una chiave di gestione)","error.billing.baseten-not-configured":"Non configurato: BASETEN_API_KEY","error.billing.qiniu-not-configured":"Non configurato: QINIU_API_KEY","host.actualMonthlyBillFromAnthropic":"Spesa di questo mese dal report costi di Anthropic. Il conteggio è per giorni UTC e la giornata di oggi si aggiunge quando finisce","host.xaiInvoiceAndPrepaid":"Importo dovuto per il periodo di fatturazione corrente, dall’anteprima fattura di xAI","host.actualMonthlyBillFromBaseten":"Spesa Model APIs di questo mese, dal riepilogo utilizzo di Baseten","host.actualMonthlyBillFromQiniu":"Spesa di questo mese su Qiniu con questa chiave, a prezzo di listino prima dei pacchetti di risorse","ui.credentialAnthropicAdminLabel":"Chiave API amministratore Anthropic","ui.credentialAnthropicAdminHint":"Una chiave Admin (sk-ant-admin01-…) creata nelle impostazioni dell’organizzazione della Claude Console. Legge la spesa del mese; le chiavi normali e di workspace non possono. Un account personale deve prima creare un’organizzazione.","ui.credentialXaiManagementLabel":"Chiave di gestione xAI","ui.credentialXaiManagementHint":"Una chiave di gestione creata in Settings → Management Keys della Grok Console. Legge il saldo prepagato e la fattura del periodo; una normale chiave di inferenza non può.","ui.credentialQoderPatLabel":"Token di accesso personale Qoder","ui.credentialQoderPatHint":"Un Personal Access Token creato nelle impostazioni dell’account Qoder. I token internazionale e Cina non sono intercambiabili. Una normale chiave di inferenza non legge l’uso del piano.","ui.credentialQoderCnPatLabel":"Token di accesso personale Qoder CN","ui.credentialQoderCnPatHint":"Un Personal Access Token dell’account Qoder Cina. Viene inviato solo a openapi.qoder.com.cn e non si mescola con il token internazionale.","ui.credentialXfyunCliLabel":"Token CLI iFlytek","ui.credentialXfyunCliHint":"Il token di accesso della CLI ufficiale iFlytek Astron. Legge il saldo del conto. Una chiave di inferenza MaaS non può.","ui.billingCredentialSetupTitle":"Inserisci {credential} di {serviceName} in Impostazioni plugin → Dati di accesso per la quota; la spesa del mese si aggiorna dopo il salvataggio","ui.billingCredentialSetupText":"{serviceName} richiede una credenziale dedicata: {credential}. Aggiungila in Impostazioni plugin → Dati di accesso per la quota per vedere la spesa del mese.","error.billing.request-failed":"Errore inatteso nella richiesta di fatturazione","host.spendSummaryFileMissingArchived":"File di riepilogo delle spese mancante: gli importi archiviati non sono inclusi nei totali mostrati. I dettagli restano in usage-archive/ per il recupero manuale.","host.spendLedgerCouldNotBe":"Impossibile salvare il registro delle spese","host.usageLedgerBusy":"Una risposta è ancora in corso. Cancella i registri di fatturazione al termine.","error.ledger.clear-failed":"Impossibile cancellare completamente i registri di fatturazione: {value}","error.ledger.snapshot-stale":"Impossibile salvare i riepiloghi delle spese archiviate: {value}","host.basedOnYourLastSessions":"In base alle ultime {count} sessioni","host.estimatedFromSpendingOverThe":"Stima basata sulla spesa degli ultimi {SPEND_DAYS} giorni","host.patchMustIncludeFieldsOr":"patch deve includere fields, colors, timeZones o customText","host.timeZonesMustBeAnObject":"timeZones deve essere un oggetto","host.timeZoneMustBeAValid":"Il fuso orario deve essere una zona IANA valida: {key}","host.customTextMustBeAString":"Il testo personalizzato deve essere una stringa","host.customTextTooLong":"Il testo personalizzato non deve superare 64 caratteri","host.quotaDisplayModeInvalid":"La modalità percentuale della finestra di abbonamento deve essere \"used\" o \"remaining\"","host.displayCurrencyInvalid":"La valuta di visualizzazione deve essere auto, USD, CNY, EUR, GBP, JPY, HKD o KRW","host.infoDensityMustBeFullOrCompact":"La visualizzazione delle informazioni deve essere full o compact","host.fieldsMustBeAnObject":"fields deve essere un oggetto","host.unknownFieldId":"Identificatore di campo sconosciuto: {key}","host.fieldVisibilityMustBeA":"La visibilità del campo deve essere un valore booleano: {key}","host.colorsMustBeAnObject":"colors deve essere un oggetto","host.colorMustBeAPreset":"Il colore deve essere un nome predefinito o #RRGGBB: {key}","field.anchorGroup.label":"Fornitore e modello","field.anchorGroup.note":"Mostra il fornitore e il modello usati in questa conversazione.","field.subServiceGroup.label":"Servizio di abbonamento e modello","field.subServiceGroup.note":"Mostra il servizio di abbonamento e il modello o piano attuale.","field.billingServiceGroup.label":"Servizio di fatturazione e modello","field.billingServiceGroup.note":"Mostra il servizio di fatturazione e il modello attuale.","field.customText.label":"Testo personalizzato","field.customText.note":"Mostra testo personalizzato come nota o firma.","field.mainTime.label":"Ora principale","field.mainTime.note":"Mostra il fuso orario principale; modificalo in Ora e data.","field.worldTime.label":"Ora mondiale","field.worldTime.note":"Mostra un altro fuso orario.","field.sessionCost.label":"Spesa della sessione","field.sessionCost.note":"Mostra la spesa effettiva di questa sessione, inclusi gli agenti secondari.","field.todaySpend.label":"Spesa di oggi","field.todaySpend.note":"Mostra la spesa accumulata di oggi per l'account attuale del provider, ora di Pechino. L'utilizzo precedente all'inizio della registrazione del plug-in non è incluso.","field.last30dSpend.label":"Ultimi 30 giorni","field.last30dSpend.note":"Mostra la spesa degli ultimi 30 giorni. Su schermi larghi compare una colonna in più; su mobile non occupa spazio.","field.balance.note":"Mostra il saldo dell’account; un saldo basso è evidenziato in rosso.","field.period.label":"Periodo attuale","field.period.note":"Per i fornitori con tariffe di punta/non di punta, mostra il periodo attuale.","field.countdown.label":"Prossimo cambio tariffa","field.countdown.note":"Mostra il tempo fino al prossimo cambio tra tariffe di punta e non di punta.","field.expiry.label":"Scadenza abbonamento","field.expiry.note":"Mostrato quando il fornitore restituisce una data di scadenza.","field.subWindow5h.label":"Quota di 5 ore","field.subWindow5h.note":"Mostra la quota rimanente nella finestra mobile di 5 ore.","field.subWindowWeek.label":"Quota settimanale","field.subWindowWeek.note":"Mostra la quota settimanale rimanente.","field.subWindowMonth.label":"Quota mensile","field.subWindowMonth.note":"Mostra la quota mensile rimanente.","field.resetCountdown.label":"Ripristino quota","field.resetCountdown.note":"Mostra il tempo rimanente fino al ripristino della quota attuale.","field.subBalance.label":"Saldo o crediti disponibili","field.subBalance.note":"Mostra il saldo disponibile degli account a consumo o i crediti rimanenti quando un abbonamento non ha una finestra di quota visibile.","field.billingSpend.label":"Utilizzo mensile","field.billingSpend.note":"Mostra l’utilizzo o la spesa effettivi del periodo di fatturazione attuale.","field.budget.label":"Stato del budget","field.budget.note":"Mostrato quando il fornitore comunica una percentuale di budget.","field.freeQuota.label":"Quota gratuita","field.freeQuota.note":"Mostrato quando il fornitore offre una quota gratuita, con quantità rimanente e orario di ripristino.","field.nativeActivity.label":"Statistiche della sessione","field.nativeActivity.note":"Mostra il pulsante nativo delle statistiche della sessione di Harness (turni, passaggi, velocità di output). Fai clic sul pulsante per i dettagli; compare solo in modalità completa.","field.nativeUsage.label":"Utilizzo","field.nativeUsage.note":"Mostra il pulsante nativo dell’utilizzo di Harness (totale token, riscontri cache). Fai clic sul pulsante per i dettagli; compare solo in modalità completa.","field.turnsSteps.label":"Turni e passaggi","field.turnsSteps.note":"Mostra i turni e i passaggi di questa sessione.","field.llmTime.label":"Tempo del modello","field.llmTime.note":"Mostra il tempo totale di inferenza del modello.","field.toolTime.label":"Tempo degli strumenti","field.toolTime.note":"Mostra il tempo totale di esecuzione degli strumenti.","field.avgTTFT.label":"Tempo medio al primo token","field.avgTTFT.note":"Mostra il tempo medio al primo token nei passaggi del modello di questa sessione.","field.outputSpeed.label":"Velocità di uscita","field.outputSpeed.note":"Mostra la velocità media di uscita dei passaggi del modello che riportano l’utilizzo in questa sessione (token/s).","field.cacheHit.note":"Mostra la percentuale di riscontri della cache dei prompt.","field.tokensIO.label":"Token in ingresso / uscita","field.tokensIO.note":"Mostra il totale dei token in ingresso/uscita di questa sessione.","field.contextUsage.label":"Utilizzo del contesto","field.contextUsage.note":"Mostra l’utilizzo del contesto; più l’anello è pieno, meno spazio scrivibile rimane.","ui.contextAria":"{percent} del contesto utilizzato","ui.contextUsed":"Contesto utilizzato","ui.contextSystem":"Prompt di sistema","ui.contextTools":"Definizioni degli strumenti","ui.contextMessages":"Messaggi della conversazione","ui.contextFigures":"~{used} / {window}","number.thousand":"{value} mila","number.million":"{value} mln","group.native":"Informazioni native","group.plugin":"Informazioni del plugin","group.notice":"Avvisi","group.native.desc":"Campi già presenti nella barra DSH. Si trovano nella riga delle statistiche native, mostrata solo in modalità completa.","group.native.desc.pills":"I due pulsanti nativi di Harness. Puoi mostrare o nascondere ciascuno; fai clic su un pulsante per i dettagli. Compaiono solo in modalità completa.","group.plugin.desc":"Campi aggiunti da questo plugin, incluso l’anello del contesto adottato. Si trovano nella riga principale, mostrata in entrambe le modalità.","section.identity.label":"Fornitore e modello","section.identity.desc":"Mostrato con qualsiasi metodo di pagamento: servizio e modello usati in questa conversazione.","section.subscription.label":"Abbonamento: piano mensile con quota inclusa","section.subscription.desc":"Un piano come ChatGPT compila solo le voci seguenti: finestre di quota, ripristino quota, scadenza e saldo disponibile.","section.balance.label":"Saldo prepagato: ricarica, poi addebito a consumo","section.balance.desc":"Questi fornitori compilano solo le voci seguenti: saldo, spesa della sessione, periodo attuale e prossimo cambio tariffa.","section.billing.label":"Utilizzo fatturato: usa prima, fattura mensile dopo","section.billing.desc":"Questi fornitori compilano solo le voci seguenti: utilizzo del mese, budget e quota gratuita.","section.common.label":"Voci generali","section.common.desc":"Indipendenti dalla fatturazione, utili con ogni fornitore: testo personalizzato, orologi, utilizzo del contesto.","ui.listSeparator":", ","ui.sentenceEnd":".","ui.fieldErrorPrefix":"«{label}»: ","ui.turnCount":"{count} turno","ui.turnCountPlural":"{count} turni","ui.stepCount":"{count} passaggio","ui.stepCountPlural":"{count} passaggi","ui.mainTimeZone":"Fuso orario principale","ui.worldTimeZone":"Fuso orario mondiale","ui.customTextTitle":"Testo personalizzato","ui.customTextPlaceholder":"Inserisci testo (fino a 64 caratteri)","ui.searchPlaceholder":"Cerca per nome o descrizione…","ui.searchFieldsLabel":"Cerca contenuti visualizzabili","ui.searchResultCount":"{count} risultati","ui.enabledFieldsCount":"{count} attivati","ui.noSearchResults":"Nessuna impostazione corrispondente trovata","ui.mainTime":"Ora principale","ui.worldTime":"Ora mondiale","ui.customText":"Testo personalizzato","language.title":"Lingua","language.description":"Segui DSH o scegli una lingua per questo plugin in questo browser.","language.auto":"Segui DSH","language.saveFailed":"Impossibile salvare la preferenza della lingua. Consenti l’archiviazione locale e riprova."},"ru":{"meta.title":"Нижняя информационная панель","meta.description":"Показывает текущую модель, баланс и расходы под полем сообщения.","ui.requestTimedOut":"Время ожидания запроса истекло","ui.requestCanceled":"Запрос отменён","ui.couldNotParseResponse":"Не удалось разобрать ответ","ui.rpcFailed":"Ошибка RPC","ui.refreshFailed":"Ошибка обновления","color.red":"Красный","color.green":"Зелёный","color.blue":"Синий","color.purple":"Фиолетовый","color.orange":"Оранжевый","color.neutral":"Нейтральный","ui.pleaseTryAgainLater":"Повторите попытку позже","ui.restoreDefaultColor":"Восстановить цвет по умолчанию","ui.infoBarSettings":"Информационная панель","ui.settingsAreTemporarilyUnavailable":"Настройки временно недоступны","ui.loadingInfoBarSettings":"Загрузка настроек…","ui.couldNotLoadInfoBar":"Не удалось загрузить настройки панели: ","ui.changesAppliedButCouldNot":"Изменения применены, но не сохранены локально: ","ui.unknownReason":"Неизвестная причина","ui.couldNotSave":"{errorPrefix}Не удалось сохранить: {value}","ui.color":"Цвет «{value}»: ","ui.hasAnInvalidColorEnter":"Цвет «{value}» недопустим. Введите #RRGGBB (например, #0044CC).","ui.defaultColorsRestored":"Цвета по умолчанию восстановлены","ui.defaultLabelsRestored":"Отображение по умолчанию восстановлено","ui.couldNotReset":"Не удалось сбросить: {value}","ui.show":"Показать {label}","ui.clickToHide":"Нажмите, чтобы скрыть","ui.clickToShow":"Нажмите, чтобы показать","ui.presetColor":"Предустановленный цвет {label}","ui.customColor":"Свой цвет {label}","ui.customColorOpenColorPicker":"Свой цвет (открыть выбор цвета)","ui.customColorItem":"Свой…","ui.colorSwatchLabel":"Цвет {label}","ui.hexColor":"Шестнадцатеричный цвет {label}","ui.expand":"Развернуть","ui.collapse":"Свернуть","ui.saving":"Сохранение…","ui.processing":"Обработка…","ui.visibleFields":"Отображаемая информация","ui.visibleFieldsDesc":"Переключатели показа и цвета каждой строки панели собраны здесь, сгруппированы и складываются.","ui.preview":"Предпросмотр","ui.densityTitle":"Плотность","ui.densityDesc":"Количество колонок и детализация панели следуют этому выбору","ui.densityHint":"Стандарт показывает аккаунт, сеанс и контекст; минимум — только аккаунт и контекст.","ui.appearance":"Внешний вид","ui.advancedDesc":"Свой текст, язык, часовые пояса и нативные кнопки","ui.infoDetails":"Подробности","ui.account":"Аккаунт","ui.refresh":"Обновить","ui.advanced":"Дополнительно","ui.colors":"Цвета","ui.presetMinimal":"Минимум","ui.presetStandard":"Стандарт","ui.presetFull":"Полный","ui.percent":"Доля","number.compactK":"тыс.","number.compactM":"млн","number.compactB":"млрд","number.compactWan":"тыс.","number.compactYi":"млн","ui.timeDateTitle":"Время и дата","ui.timeDateDesc":"Часовые пояса основного и мирового времени.","ui.customTextSectionDesc":"Показывает строку своего текста на панели.","ui.resetConfirmTitle":"Сбросить настройки панели","ui.resetConfirmDescFields":"Восстановить все настройки отображения по умолчанию. Свои цвета сохранятся. Изменения применятся сразу.","ui.resetConfirmDescColors":"Все свои цвета будут удалены и заменены цветами по умолчанию. Видимость полей не изменится. Изменения применятся к панели сразу.","ui.resetConfirmAcknowledge":"Я понимаю, что сброс нельзя отменить","ui.resetConfirmCancel":"Отмена","ui.resetConfirmConfirm":"Сбросить","ui.resetLabels":"Восстановить отображение","ui.resetColors":"Восстановить цвета","ui.resetRowTitle":"Восстановить по умолчанию","ui.resetRowDesc":"Восстановить отображаемые элементы или цвета по умолчанию.","ui.customTextCount":"{value}/64 символа","ui.couldNotDisplayInfoBar":"Не удалось показать настройки панели: {value}","ui.dataAndBilling":"Данные расходов","ui.dataAndBillingDesc":"Экспортируйте или удалите записи использования и расходов, сохранённые плагином.","ui.exportBillingRecords":"Экспорт расходов","ui.exportBillingRecordsDesc":"Экспорт записей в файл CSV или JSON.","ui.exportBillingCsv":"Экспорт CSV","ui.exportBillingJson":"Экспорт JSON","ui.clearBillingRecords":"Удалить расходы","ui.clearBillingRecordsDesc":"Это действие нельзя отменить.","ui.clearBillingRecordsConfirm":"Удалить все записи расходов, сохранённые плагином? Сначала экспортируйте их. Удаление нельзя отменить. Настройки и данные входа сохранятся.","ui.exportedBillingRecords":"Экспортировано записей расходов: {count} ({format})","ui.exportDownloadStarted":"Загрузка записей расходов: {count} ({format}).","ui.noBillingRecordsToExport":"Нет записей расходов для экспорта.","ui.exportFailed":"Ошибка экспорта: {value}","ui.exportIncomplete":"Некоторые старые записи расходов не удалось прочитать: {value}. Ничего не экспортировано; повторите попытку позже.","ui.clearFailed":"Не удалось удалить записи расходов: {value}","ui.clearFailedWithoutDetails":"Записи расходов удалены не полностью","ui.clearedBillingRecords":"Удалено записей расходов: {count}","ui.clearCanceled":"Отменено","ui.exportNotSupported":"В этой среде скачивание файлов не поддерживается.","ui.weekly":"За неделю","ui.monthly":"За месяц","ui.window":"Период","ui.quotaDisplayUsed":"Использовано","ui.quotaDisplayRemaining":"Осталось","ui.quotaDisplayModeTitle":"Процент квоты за период подписки","ui.displayCurrencyTitle":"Валюта отображения","ui.displayCurrencyDesc":"Авто: каждая сумма показывается в валюте счёта. Если выбрать валюту, суммы пересчитываются по встроенному приблизительному курсу (не в реальном времени); пересчитанные суммы помечаются знаком ~.","ui.displayCurrencyAuto":"Авто (валюта счёта)","ui.pricingCatalogTitle":"Каталог цен","ui.pricingCatalogVerified":"Последняя проверка: {time}","ui.pricingCatalogBuiltin":"Встроенные цены проверены {date}","ui.pricingCatalogStale":"Каталог цен последний раз проверялся {time}, более 7 дней назад. Только для справки","ui.pricingCatalogHolidaysExpired":"Таблица праздников действует только до {year} года; праздничные будни этого года могут тарифицироваться по пиковому тарифу","ui.quotaDisplayModeDesc":"Показывать оставшуюся или использованную квоту подписки. Предупреждение о низкой квоте всегда срабатывает, когда осталось менее 20%.","ui.windowUsedRemaining":"Период {label}: использовано {usedPercent}% (осталось {value}%)","ui.windowUsedRemainingResets":"Период {label}: использовано {usedPercent}% (осталось {value}%) · Сброс {value4}","ui.minimax":"MiniMax","ui.supportsImageInput":"Поддерживает ввод изображений.","ui.vision":"Зрение","ui.unknown":"Неизвестно","ui.unknownModel":"Неизвестная модель","ui.modelSelectionPending":"Определение текущей модели","ui.modelCapabilityPending":"Проверка поддержки изображений","ui.pluginVersion":"\nВерсия плагина: {current}","ui.provider":"Провайдер: {provLabel} {modelLabel}\n","ui.pricingPeakOffPeakBeijing":"Тарифы: пиковые/непиковые часы (время Пекина; пик в будни 09:00-12:00 и 14:00-18:00; выходные и китайские праздники — непиковые)","ui.pricingFixed":"Тарифы: фиксированные","ui.pricingNotListedUsingDefaults":"Тарифы: не указаны; расходы не рассчитываются","ui.zhipu":"Zhipu","ui.xiaomiMiMo":"Xiaomi MiMo","ui.commandCode":"Command Code","ui.qwenTokenPlan":"Qwen Token Plan","ui.kimiCoding":"Kimi Coding","ui.subscription":"Подписка","ui.noSubscriptionFound":"В этом аккаунте нет доступной для чтения квоты подписки {serviceName}. Убедитесь, что подписка куплена и активна.","ui.cloudBilling":"Облачные расходы","ui.plan":"\nТариф: {plan}","ui.expiresLocalTime":"\nИстекает: {value} (местное время)","ui.subscriptionServiceModel":"Сервис подписки: {serviceName}\nМодель: {rawModelLabel}{planLine}{expiryLine}{versionLine}","ui.balanceLookupIsNotYet":"Баланс этого провайдера пока недоступен.","ui.notSupported":"Не поддерживается","ui.accountDataUnavailable":"Нет открытых данных аккаунта","ui.accountDataUnavailableDetail":"Плагин распознаёт модели этого провайдера и учитывает использование локально, но у провайдера нет открытого интерфейса баланса или квоты, который плагин мог бы безопасно читать.","ui.notConfigured":"Не настроено: ","ui.notConfiguredConfigureItIn":"Не настроено: {credName}. Настройте в разделе Настройки → Модели.","ui.notConfiguredSettingsModels":"{credName} не настроено. Добавьте в разделе Настройки → Модели.","ui.accountSignedOut":"Вход в аккаунт не выполнен","ui.accountSignedOutHow":"Войдите в аккаунт DeepSeek в разделе настроек DSH «Аккаунт», и баланс появится здесь.","ui.balance":"Баланс: {symbol}{value}","ui.balanceDetailToppedUp":"Пополненный баланс: {symbol}{value}","ui.balanceDetailGranted":"Бонусный баланс: {symbol}{value}","ui.balance.pushBalanceGroups":"Баланс","ui.low":"Низкий","ui.balanceIsTemporarilyUnavailableShowing":"Баланс временно недоступен. Показаны последние данные; повторная попытка выполняется автоматически.","ui.couldNotLoadBalanceCheck":"Не удалось загрузить баланс. Проверьте соединение и ключ API.","ui.balanceUnavailable":"Баланс недоступен","ui.beijingTime":"Время Пекина: ","ui.peakPrice":"Пиковый тариф","ui.offPeakPrice":"Непиковый тариф","ui.input":": ввод ¥","ui.mCachedInput":"/M · кэшированный ввод ¥","ui.mOutput":"/M · вывод ¥","ui.beijingTimeSwitchesTo":"Время Пекина: в {atLabel} переход на ","ui.until":"До ","ui.offPeak":"непиковый","ui.peak":"пиковый","ui.today":"Сегодня {symbol}{value}","ui.lastDays":"За 30 дней {symbol}{value}","ui.allTime":"За всё время {symbol}{value}","ui.sessionIncludingSubagents":"Сессия {costTxt} (включая субагентов){value}","ui.session":"Сессия","ui.thisChat":"Этот чат","ui.sessionCostSince":"Учитывается с {time}; использование до включения плагина не учитывается.","ui.spendIsTemporarilyUnavailableChat":"Расходы временно недоступны. Чат работает.","ui.spendUnavailable":"Расходы недоступны","ui.noSignInCredentialsFound":"Данные входа {serviceName} не найдены. Авторизуйтесь снова.","ui.credentialsHaveExpiredPleaseReauthorize":"Срок действия данных входа {serviceName} истёк. Авторизуйтесь снова.","ui.deniedAccessReauthorizeOrTry":"{serviceName} отказал в доступе. Авторизуйтесь снова или повторите попытку позже.","ui.rateLimitReachedPleaseTry":"Достигнут лимит запросов {serviceName}. Повторите попытку позже.","ui.timedOutCheckYourConnection":"Время ожидания {serviceName} истекло. Проверьте соединение и повторите попытку.","ui.returnedAnUnrecognizedResponsePlease":"{serviceName} вернул нераспознанный ответ. Повторите попытку позже.","ui.isTemporarilyUnavailableCheckYour":"{serviceName} временно недоступен. Проверьте соединение и повторите попытку.","ui.subscriptionExpiresLocalTime":"Подписка истекает: {value} (местное время)","ui.expires":"Истекает","ui.subscriptionSource":"Источник подписки: {value} (","ui.prepaidBalance":"Доступный баланс","ui.billingPrepaidBalance":"Предоплаченный баланс: {value}","ui.availableBalanceLabel":"Доступный баланс","ui.remainingCredits":"Оставшиеся кредиты","ui.availableBalance":"Доступный баланс: {balTxt}","ui.availableCredits":"Оставшиеся кредиты: {value}","ui.tokenPassRemaining":"Token Pass осталось: {value}","ui.subscriptionSource.titleLines":"Источник подписки: {value}","ui.windowRemainingUsed":"Период {label}: осталось {value}% (использовано {usedPercent}%)","ui.resetsResetsIn":" · Сброс {value} · Через {value2}","ui.windowRemainingUsedResets":"Период {label}: осталось {value}% (использовано {usedPercent}%) · Сброс {value4}","ui.resetsIn":"Сброс через","ui.configureItInSettingsModels":". Настройте в разделе Настройки → Модели.","ui.deniedAccessTheTokenMay":"{serviceName} отказал в доступе: у токена может отсутствовать разрешение на чтение расходов.","ui.billingIsTemporarilyUnavailableCheck":"Данные расходов {serviceName} временно недоступны. Проверьте соединение и разрешения, затем повторите попытку.","ui.billingSource":"Источник расходов: {value}","ui.thisMonthSSpend":"Расходы за месяц: {symbol}{value}","ui.budgetUsed":"Использовано бюджета: {value}%","ui.dailyFreeQuotaRemaining":"Оставшаяся дневная бесплатная квота: {value}","ui.thisMonth":"Этот месяц","ui.thisMonthSUsage":"Использование за месяц","ui.budget":"Бюджет","ui.free":"Бесплатно","ui.resetsIn.pushBillingGroups":"{value} · Сброс через {value2}","ui.billingServiceModel":"Сервис расходов: {serviceName}\nМодель: {modelLabel}{versionLine}","ui.pricing":"Тарифы","ui.spend":"Расходы","ui.mode":"Режим","ui.subscriptionQuota":"Квота подписки","ui.billing":"Расходы","ui.temporarilyUnavailableKeepingTheLast":": временно недоступно. Последние данные сохранены; повторная попытка выполняется автоматически.","ui.spendJournalSavedButThe":"Журнал расходов сохранён, но читаемый реестр не обновлён: ","ui.thisSpendRecordWasNot":"Эта запись расходов не сохранена и не будет включена в итог: ","ui.ledgerUpdatePending":"Ожидается обновление реестра","ui.spendNotSaved":"Расходы не сохранены","ui.versionAndUpdateTitle":"Версия и обновления","ui.versionAndUpdateDesc":"Обновления заменяют только файлы плагина; записи расходов и настройки сохраняются.","ui.versionUnavailable":"Запущенный DSH ещё не загрузил эту версию плагина, поэтому здесь показана только эта строка. Перезапустите DSH: появятся текущая версия, режим обновления и кнопка проверки.","ui.versionRunning":"Запущенная версия {version}","ui.versionLatest":"Последняя версия {version}","ui.versionLastCheck":"Последняя проверка {time}","ui.versionUnknown":"Неизвестна","ui.timeJustNow":"только что","ui.timeMinutesAgo":"{n} мин назад","ui.timeHoursAgo":"{n} ч назад","ui.timeDaysAgo":"{n} д назад","ui.autoUpdateTitle":"Способ обновления","ui.updateModeAutoDesc":"Проверяет и устанавливает при запуске DSH. Во время работы ручная проверка запрашивает подтверждение перед установкой.","ui.updateModeManualDesc":"Не устанавливает при запуске. Во время работы ручная проверка запрашивает подтверждение перед установкой.","ui.updateModeAuto":"Автоматические обновления","ui.updateModeManual":"Ручные обновления","ui.updateConfirm":"Доступна версия {version}. Обновить плагин сейчас? Для применения перезапустите DSH.","ui.updateConfirmTitle":"Установить новую версию?","ui.updateConfirmAcknowledge":"Я понимаю описанные последствия","ui.updateConfirmCancel":"Отмена","ui.updateConfirmConfirm":"Подтвердить","ui.updateCheckNow":"Проверить сейчас","ui.updateChecking":"Проверка…","ui.updateInstallNow":"Обновить до {version}","ui.updateInstalling":"Обновление до {version}…","ui.updateAvailableNow":"Версия {version} готова; можно обновить сейчас.","ui.updateRollbackFailed":"Откат не удался: нет пригодной резервной копии. Удалите и установите плагин заново на странице плагинов.","ui.updateHostOutdated":"Действие не выполнено: запущенный DSH использует старую логику обновления. Перезапустите DSH, чтобы кнопка заработала.","ui.updateUpToDate":"Установлена последняя версия.","ui.updateDisabled":"Автоматические обновления здесь недоступны","ui.updateDisabledWhy":"Для автоматических обновлений плагин должен быть установлен в папку плагинов DSH. Эта копия запущена из исходников или по ссылке; используйте исходную команду обновления.","ui.updatePendingRestart":"Обновлено до {version}. Перезапустите DSH для активации.","ui.updateFailed":"Последнее обновление не удалось","ui.updateFallbackWhy":"Если новая версия работает неправильно, можно вернуться к предыдущей.","ui.updateHoldWhy":"Вы отложили эту версию, поэтому она не установится автоматически.","ui.updateErrorIncompleteDownload":"Загрузка неполная (соединение прервано). Обновление отменено, текущая версия сохранена.","ui.updateErrorIntegrityMismatch":"Пакет обновления не прошёл проверку безопасности и был отклонён. Текущая версия сохранена.","ui.updateErrorDownloadFailed":"Не удалось связаться с сервером обновлений. Повторите попытку позже.","ui.updateErrorTooLarge":"Пакет обновления необычно большой и был отклонён.","ui.updateErrorPayloadMismatch":"Пакет не соответствовал номеру версии и был отклонён.","ui.updateErrorPayloadUnsafe":"Пакет содержал неожиданный путь к файлу и был отклонён.","ui.updateErrorCheckFailed":"Проверка версии не удалась, возможно, из-за сети.","ui.updateErrorUnknown":"Обновление не удалось. Подробности в журнале обновления.","ui.updateRollback":"Откатить к предыдущей версии","ui.updateRolledBack":"Восстановлена предыдущая версия {version}.","ui.updateDowngradePending":"Версия на диске {version} старше запущенной версии {running}. Перезапустите DSH, чтобы вернуться к {version}.","ui.updateHeld":"Версия {version} отложена и не будет установлена автоматически.","ui.updateAllowHeld":"Разрешить обновление до {version}","ui.updateRestartBadge":"Перезапустите для применения","ui.updateFailedBadge":"Ошибка обновления","ui.whatsNewMany":"Новых функций: {count}","ui.whatsNewDismiss":"Скрыть","ui.whatsNewRecord":"История обновлений","ui.whatsNewPending":"Новое в {version}","ui.whatsNewFullLog":"Полный журнал на GitHub","ui.credentialsTitle":"Данные входа для квоты","ui.credentialCardCrashed":"Не удалось отобразить раздел данных входа для квоты. Остальные настройки не затронуты; обновите страницу или перезапустите DSH.","ui.credentialGuide":"Здесь показаны только провайдеры, которым нужны дополнительные данные входа для квот; ключи моделей привязываются в настройках DSH → Модели.","ui.credentialSummaryBound":"Подключено провайдеров: {count} ({names})","ui.credentialSummaryNone":"Подключённые данные входа для квот не обнаружены","ui.credentialOthers":"Другие провайдеры ({count})","ui.credentialBoundGroup":"Подключено ({count})","ui.credentialNoneBound":"Подключённые провайдеры не обнаружены; раскройте «Другие провайдеры», чтобы добавить данные входа.","ui.quotaCredentialSetupTitle":"Укажите {credential} для {serviceName} в Настройки плагина → Данные входа для квоты; квота обновится автоматически после сохранения","ui.quotaCredentialSetupText":"Этому провайдеру нужны отдельные данные входа для квоты: {credential}. Откройте Настройки плагина → Данные входа для квоты и заполните их, чтобы видеть квоту","ui.credentialsDesc":"Провайдеры, которым нужны отдельные данные входа только для чтения, заполняются здесь; значения попадают в данные входа DSH (локальный .credentials.yaml, права 0600), а не в настройки плагина.","ui.credentialAlibabaIdLabel":"Alibaba Cloud AccessKey ID","ui.credentialAlibabaIdHint":"AccessKey ID аккаунта Alibaba Cloud или пользователя RAM для запроса квоты Token Plan.","ui.credentialAlibabaSecretLabel":"Alibaba Cloud AccessKey Secret","ui.credentialAlibabaHint":"RAM-пользователю нужны AliyunTokenPlanReadOnlyAccess и AliyunBSSReadOnlyAccess, а также право пакета подписки, назначенное в управлении учётными записями консоли Bailian; для месячных процентов индивидуального плана нужен также modelstudio:GenerateCLIAccessToken. Ключи тарифов инференса (sk-sp-…) не позволяют читать квоту.","ui.credentialKimiKeyLabel":"Kimi API Key","ui.credentialKimiHint":"KIMI_API_KEY, только для запроса квоты Kimi For Coding; вход в модели Kimi по-прежнему выполняется в настройках DSH → Модели.","ui.credentialKimiLoginReused":"Используется вход DSH (ключ не нужен)","ui.credentialGenericLabel":"{provider} · {ref}","ui.credentialGenericHint":"Ключ провайдера. Оставьте пустым, чтобы использовать одноимённый ключ из настроек DSH.","ui.credentialConfigured":"Настроено ({source})","ui.credentialNotConfigured":"Не настроено","ui.credentialSourceFile":"локальный файл данных входа","ui.credentialSourceEnv":"переменная окружения","ui.credentialSourceOther":"другой источник","ui.credentialSourceProjectEnv":"файл .env проекта","ui.credentialSourceUserEnv":"файл .env пользователя","ui.credentialPlaceholder":"Вставьте значение и нажмите «Сохранить»","ui.credentialSave":"Сохранить","ui.credentialClear":"Очистить","ui.credentialSaved":"Сохранено. Информационная панель обновится сразу.","ui.credentialCleared":"Очищено","ui.credentialInvalidValue":"Неверный формат: без пробелов и переносов строк.","ui.credentialWriteFailed":"Не удалось сохранить. Повторите попытку позже.","ui.credentialWriteUnsupported":"Этот хост не может хранить здесь данные входа; настройте одноимённые переменные окружения.","ui.credentialStorageHint":"Данные входа записываются только в хранилище данных входа DSH (локальный файл .credentials.yaml, права 0600). Настройки плагина не меняются, сохранённые значения больше не показываются.","ui.credentialFootnote":"Ключи провайдеров баланса и облачных счетов настраиваются в настройках DSH → Модели, плагин использует их напрямую; провайдерам, читающим локальный вход (Codex и т. п.), здесь тоже ничего не нужно.","ui.tools":"Инструменты","ui.avgTTFT":"Среднее TTFT","ui.cacheHit":"Попадания в кэш","ui.cacheHitScope":"По токенам: {hit} попаданий / {miss} промахов ({percent}% попаданий).\nОбласть: только главный агент этой сессии, без субагентов.","ui.tokenScope":"Ввод/вывод учитывает только главного агента этой сессии (без субагентов); расходы сессии включают субагентов.","ui.spendPartlyUnpriced":"Для некоторых вызовов цена не указана (цена другой модели не подставляется); реальные расходы выше показанных.","ui.input.BottomInfoBar":"Ввод","ui.output":"Вывод","ui.savingView":"Сохранение вида…","ui.clickToSwitchFullCompact":"Нажмите для переключения полного и компактного вида","ui.pressEnterOrSpaceFor":"Нажмите Enter или пробел для компактного вида.","ui.pressEnterOrSpaceFor.BottomInfoBar":"Нажмите Enter или пробел для полного вида.","host.hour":"5 часов","host.unknownProvider":"Неизвестный провайдер","error.subscription.request-failed":"Непредвиденная ошибка запроса квоты подписки","host.settingsFileCouldNotBe":"Не удалось сохранить файл настроек","error.settings.save-failed":"Не удалось сохранить settings.json: {value}","error.balance.credentials":"Не удалось прочитать учётные данные","error.balance.not-configured":"Не настроено: {credential}","error.balance.account-signed-out":"Встроенный аккаунт не авторизован","error.balance.account-unavailable":"В этой среде нет сервиса встроенного аккаунта","error.balance.account-request-failed":"Не удалось получить баланс встроенного аккаунта","error.request.http":"Ошибка запроса: HTTP {status}.","error.request.parse":"Неожиданный формат ответа","error.subscription.not-connected":"Подписка ChatGPT не подключена: учётные данные не найдены в ~/.codex/auth.json. Установите dsh-chatgpt-sub и войдите.","error.subscription.credentials-missing":"В данных подписки ChatGPT отсутствует id_token. Установите dsh-chatgpt-sub и авторизуйтесь снова.","error.subscription.app-auth-denied":"ChatGPT отклонил доступ к запросу квоты. Авторизуйте его заново на странице аккаунта в приложении DSH.","error.subscription.app-auth-expired":"Срок авторизации ChatGPT истёк. Авторизуйте его заново на странице аккаунта в приложении DSH.","error.subscription.app-auth-network":"Не удаётся подключиться к сервису квот ChatGPT. Проверьте сеть и повторите попытку.","error.subscription.app-auth-not-signed-in":"ChatGPT ещё не авторизован. Авторизуйте его на странице аккаунта в приложении DSH и обновите данные.","error.subscription.app-auth-rate-limited":"Запросы квоты ChatGPT выполняются слишком часто. Повторите попытку чуть позже.","error.subscription.app-auth-unavailable":"Сервис квот ChatGPT не вернул пригодных данных. Повторите попытку чуть позже.","error.subscription.app-auth-unsupported":"Эта версия DSH не умеет запрашивать квоту ChatGPT. Обновите приложение DSH.","error.subscription.opencode-not-configured":"OpenCode Go не настроен. Задайте OPENCODE_GO_API_KEY или используйте auth.json opencode.","error.subscription.commandcode-not-configured":"Command Code не настроен. Задайте COMMAND_CODE_API_KEY, CMD_API_KEY или войдите через Command Code CLI.","error.subscription.commandcode-auth-failed":"Command Code отклонил учётные данные. Войдите снова или обновите ключ API.","error.subscription.commandcode-unrecognized":"Command Code вернул нераспознанный формат квоты; предыдущие данные сохранены.","error.subscription.openkodo-not-configured":"OpenKodo не настроен. Задайте OPENKODO_API_KEY в настройках DSH → Модели.","error.subscription.openkodo-auth-failed":"Ключ API OpenKodo больше недействителен. Обновите его.","error.subscription.openkodo-unrecognized":"OpenKodo вернул нераспознанный формат квоты (API мог измениться). Сохраняю последние данные.","error.subscription.openkodo-no-plan":"У этого аккаунта OpenKodo нет активного тарифа, поэтому окон квоты для показа нет.","error.subscription.volcengine-not-configured":"AK/SK Volcengine Ark не настроены. Добавьте VOLC_ACCESS_KEY / VOLC_SECRET_KEY в «Учётные данные квоты» в настройках плагина.","error.subscription.volcengine-auth-failed":"AK/SK Volcengine Ark недействителен или нет доступа только для чтения. Проверьте AccessKey и выдайте ArkReadOnlyAccess.","error.subscription.volcengine-unrecognized":"Volcengine Ark вернул нераспознанный формат квоты (API мог измениться). Сохраняю последние данные.","error.subscription.volcengine-no-plan":"У этого аккаунта Volcengine Ark нет активного Agent Plan / Coding Plan, поэтому окон квоты для показа нет.","ui.credentialVolcengineIdLabel":"AccessKey ID Volcengine","ui.credentialVolcengineIdHint":"AccessKey ID аккаунта Volcengine или IAM-подпользователя для запроса квоты тарифа Ark.","ui.credentialVolcengineSecretLabel":"AccessKey Secret Volcengine","ui.credentialVolcengineHint":"Подпользователю нужна политика ArkReadOnlyAccess. Ключи инференса тарифа не читают квоту; управляющему API нужна подпись AK/SK.","error.subscription.clinepass-not-configured":"ClinePass не настроен. Задайте CLINE_API_KEY в настройках DSH → Модели.","error.subscription.clinepass-auth-failed":"API-ключ ClinePass недействителен. Обновите его.","error.subscription.clinepass-unrecognized":"ClinePass вернул нераспознанный формат квоты (API мог измениться). Сохраняю последние данные.","error.subscription.clinepass-no-plan":"У этого аккаунта ClinePass нет активного тарифа, поэтому окон квоты для показа нет.","error.subscription.stepfun-plan-not-configured":"StepFun Step Plan не настроен. Задайте STEP_PLAN_API_KEY в настройках DSH → Модели.","error.subscription.stepfun-plan-auth-failed":"API-ключ StepFun Step Plan недействителен. Обновите его.","error.subscription.stepfun-plan-unrecognized":"StepFun Step Plan вернул нераспознанный формат квоты (API мог измениться). Сохраняю последние данные.","error.subscription.stepfun-plan-no-plan":"У этого аккаунта StepFun нет активного Step Plan, поэтому окон квоты для показа нет.","error.subscription.provider-no-key":"{provider} не настроен. Укажите {credential}.","error.subscription.provider-auth":"Учётные данные {provider} недействительны или нет прав. Проверьте {credential}.","error.subscription.provider-unrecognized":"{provider} вернул нераспознанный формат квоты (API мог измениться). Сохраняю последние данные.","error.subscription.provider-no-plan":"У этого аккаунта {provider} нет активного плана, поэтому окон квоты для показа нет.","ui.credentialZenmuxLabel":"Ключ Management API ZenMux","ui.credentialZenmuxHint":"Management API Key, созданный в консоли ZenMux, для чтения квоты подписки. Обычные ключи инференса её не читают.","ui.credentialGatewayUrlLabel":"URL сайта шлюза","ui.credentialGatewayUrlHint":"URL вашего сайта New API / One API / Sub2API, напр. https://www.packyapi.com (без /v1).","ui.credentialGatewayKeyLabel":"API Key шлюза","ui.credentialGatewayHint":"API-ключ этого сайта. Он отправляется только на URL выше для чтения квоты, не хранится и никуда больше не отправляется.","error.subscription.tencent-not-configured":"SecretId/SecretKey Tencent Cloud не настроены. Задайте TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY в разделе «Учётные данные квоты» настроек плагина.","error.subscription.tencent-auth-failed":"SecretId/SecretKey Tencent Cloud недействителен или нет доступа только для чтения. Проверьте ключ и выдайте разрешение TokenHub только для чтения.","error.subscription.tencent-unrecognized":"Tencent Token Plan вернул нераспознанный формат квоты (API мог измениться); сохранены последние данные.","error.subscription.tencent-no-plan":"У этого аккаунта Tencent Cloud нет активного личного пакета Token Plan, поэтому окон квоты для показа нет.","ui.credentialTencentIdLabel":"SecretId Tencent Cloud","ui.credentialTencentIdHint":"SecretId вашего аккаунта или подчинённого пользователя Tencent Cloud для запроса квоты личного пакета Token Plan.","ui.credentialTencentSecretLabel":"SecretKey Tencent Cloud","ui.credentialTencentHint":"Подчинённым пользователям нужно разрешение TokenHub только для чтения. Ключ вывода тарифа не может читать квоту; API плоскости управления требует подписи SecretId/SecretKey.","host.zhipu":"Zhipu {mapped}","host.zhipu.parseZaiQuota":"Zhipu {value}{value2}","error.subscription.zhipu-not-configured":"Ключ API Zhipu не настроен. Задайте ZAI_API_KEY или ZAI_CODING_CN_API_KEY.","error.subscription.zhipu-auth-failed":"Ошибка авторизации API Zhipu: ключ просрочен или недействителен.","error.subscription.zhipu-unrecognized":"Zhipu вернул нераспознанный формат квоты (API мог измениться); последние известные данные сохранены.","error.request.failed":"Ошибка запроса: {value} {msg}.","error.subscription.xiaomi-not-configured":"Данные Xiaomi MiMo Token Plan не настроены: {credName} или XIAOMI_API_KEY.","error.subscription.xiaomi-http":"Ошибка запроса: HTTP {value}.","error.subscription.minimax-not-configured":"MiniMax не настроен. Задайте MINIMAX_API_KEY или MINIMAX_CN_API_KEY. Запросы Token Plan требуют Subscription Key; сервер отклоняет ключи API с оплатой по использованию.","error.subscription.minimax-auth-failed":"MiniMax отклонил ключ API: запросы Token Plan требуют Subscription Key (создаётся на странице подписки Token Plan). Ключи с оплатой по использованию отклоняются (status_code=1004 / HTTP 401).","error.subscription.minimax-unrecognized":"MiniMax вернул нераспознанный формат квоты (API мог измениться); последние известные данные сохранены.","error.subscription.alibaba-not-configured":"AccessKey Alibaba Cloud не настроен. Задайте ALIBABA_CLOUD_ACCESS_KEY_ID и ALIBABA_CLOUD_ACCESS_KEY_SECRET, чтобы запрашивать квоту Token Plan.","error.subscription.alibaba-auth-failed":"Alibaba Cloud отклонил текущий AccessKey. Убедитесь, что он принадлежит аккаунту Token Plan, имеет AliyunTokenPlanReadOnlyAccess и AliyunBSSReadOnlyAccess, и ему назначено право пакета подписки в управлении учётными записями консоли Bailian; для месячных процентов индивидуального плана нужен также modelstudio:GenerateCLIAccessToken.","error.subscription.alibaba-no-subscription":"В этом аккаунте Alibaba Cloud не найдено доступной для чтения подписки Token Plan. Квоту индивидуального плана нужно купить и активировать в аккаунте, которому принадлежит этот AccessKey.","error.subscription.alibaba-unrecognized":"Alibaba Cloud вернул нераспознанные данные Token Plan; сохранён последний успешный снимок.","error.subscription.kimi-not-configured":"Учётные данные Kimi Coding Plan не настроены. Задайте KIMI_CODING_API_KEY или MOONSHOT_API_KEY.","error.subscription.kimi-auth-failed":"Kimi отклонил текущий ключ API. Убедитесь, что это выделенный ключ подписки Kimi For Coding.","error.subscription.kimi-unrecognized":"Kimi вернул нераспознанные данные о квоте; сохранён последний успешный снимок.","error.billing.together-not-configured":"Не настроено: TOGETHER_API_KEY","host.actualMonthlyBillFromThe":"Фактические месячные расходы из Together Usage API","error.billing.fireworks-not-configured":"Не настроено: FIREWORKS_API_KEY","error.billing.fireworks-account":"Не удалось прочитать аккаунт (отсутствует account_id)","host.actualBillForThisPeriod":"Фактические расходы за период (Fireworks Billing Summary)","host.actualUsageForThisPeriod":"Фактическое использование за период (резервный billingUsage; без суммы расходов)","error.billing.aws-not-configured":"Не настроено: учётные данные AWS (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY)","error.billing.aws-http":"Ошибка запроса: HTTP {status}. У токена может отсутствовать разрешение ce:GetCostAndUsage","host.actualMonthlyBillFromAWS":"Фактические месячные расходы из AWS Cost Explorer (задержка около 24 часов)","error.billing.cloudflare-not-configured":"Не настроено: CLOUDFLARE_API_KEY (нужен токен уровня аккаунта с разрешением на чтение Billing)","error.billing.cloudflare-account":"Не настроено: CLOUDFLARE_ACCOUNT_ID","error.billing.cloudflare-http":"Ошибка запроса: HTTP {status}. Токену нужно разрешение на чтение Billing","host.actualMonthlyUsageFromThe":"Фактическое месячное использование из Cloudflare Billable Usage API (Alpha)","error.billing.huggingface-not-configured":"Не настроено: HF_TOKEN (токенам с детальными правами нужно разрешение на чтение Billing)","host.actualMonthlyBillFromHF":"Фактические месячные расходы из Hugging Face Billing API","error.billing.openai-not-configured":"Не настроено: OPENAI_ADMIN_KEY (расходы OpenAI за месяц читаются только с ключом Admin API)","host.actualMonthlyBillFromOpenAI":"Фактические расходы за этот месяц из OpenAI Costs API","ui.credentialOpenaiAdminLabel":"Ключ OpenAI Admin API","ui.credentialOpenaiAdminHint":"Ключ Admin (sk-admin-…), созданный в разделе «Настройки организации → Admin keys» на платформе OpenAI. Нужен для чтения расходов за месяц; обычный API-ключ этого не может.","error.billing.anthropic-not-configured":"Не настроено: ANTHROPIC_ADMIN_KEY (расходы Anthropic за месяц читаются только с ключом Admin API)","error.billing.xai-not-configured":"Не настроено: XAI_MANAGEMENT_KEY (баланс и счета xAI читаются только с ключом Management)","error.billing.baseten-not-configured":"Не настроено: BASETEN_API_KEY","error.billing.qiniu-not-configured":"Не настроено: QINIU_API_KEY","host.actualMonthlyBillFromAnthropic":"Расходы за этот месяц из отчёта Anthropic о затратах. Считаются по дням UTC, сегодняшний день добавляется после его окончания","host.xaiInvoiceAndPrepaid":"Сумма к оплате за текущий расчётный период по предварительному счёту xAI","host.actualMonthlyBillFromBaseten":"Расходы Model APIs за этот месяц по сводке использования Baseten","host.actualMonthlyBillFromQiniu":"Расходы за этот месяц в Qiniu по этому ключу, по стандартной цене до вычета пакетов ресурсов","ui.credentialAnthropicAdminLabel":"Ключ Anthropic Admin API","ui.credentialAnthropicAdminHint":"Ключ Admin (sk-ant-admin01-…), созданный в настройках организации Claude Console. Читает расходы за месяц; обычные ключи и ключи workspace этого не могут. Личному аккаунту сначала нужно создать организацию.","ui.credentialXaiManagementLabel":"Ключ xAI Management","ui.credentialXaiManagementHint":"Ключ Management, созданный в разделе Settings → Management Keys в Grok Console. Читает предоплаченный баланс и счёт за текущий период; обычный ключ для запросов этого не может.","ui.credentialQoderPatLabel":"Персональный токен доступа Qoder","ui.credentialQoderPatHint":"Personal Access Token из настроек аккаунта Qoder. Международный и китайский токены не взаимозаменяемы. Обычный ключ для запросов не читает расход тарифа.","ui.credentialQoderCnPatLabel":"Персональный токен доступа Qoder CN","ui.credentialQoderCnPatHint":"Personal Access Token аккаунта Qoder China. Отправляется только на openapi.qoder.com.cn и не смешивается с международным токеном.","ui.credentialXfyunCliLabel":"Токен CLI iFlytek","ui.credentialXfyunCliHint":"Токен входа официальной CLI iFlytek Astron. Читает баланс счёта. Ключ инференса MaaS этого не может.","ui.billingCredentialSetupTitle":"Укажите {credential} для {serviceName} в Настройки плагина → Данные входа для квоты; расходы за месяц обновятся после сохранения","ui.billingCredentialSetupText":"{serviceName} нужен отдельный ключ: {credential}. Добавьте его в Настройки плагина → Данные входа для квоты, чтобы видеть расходы за месяц.","error.billing.request-failed":"Непредвиденная ошибка запроса расходов","host.spendSummaryFileMissingArchived":"Файл сводки расходов отсутствует: архивные суммы не входят в показанные итоги. Подробности остались в usage-archive/ для ручного восстановления.","host.spendLedgerCouldNotBe":"Не удалось сохранить реестр расходов","host.usageLedgerBusy":"Ответ ещё формируется. Удалите записи расходов после завершения.","error.ledger.clear-failed":"Не удалось полностью удалить записи расходов: {value}","error.ledger.snapshot-stale":"Не удалось сохранить архивные сводки расходов: {value}","host.basedOnYourLastSessions":"На основе последних {count} сессий","host.estimatedFromSpendingOverThe":"Оценка по расходам за последние {SPEND_DAYS} дней","host.patchMustIncludeFieldsOr":"patch должен содержать fields, colors, timeZones или customText","host.timeZonesMustBeAnObject":"timeZones должен быть объектом","host.timeZoneMustBeAValid":"Часовой пояс должен быть допустимым поясом IANA: {key}","host.customTextMustBeAString":"Свой текст должен быть строкой","host.customTextTooLong":"Свой текст не должен превышать 64 символа","host.quotaDisplayModeInvalid":"Режим процента квоты подписки должен быть \"used\" или \"remaining\"","host.displayCurrencyInvalid":"Валюта отображения должна быть auto, USD, CNY, EUR, GBP, JPY, HKD или KRW","host.infoDensityMustBeFullOrCompact":"Режим отображения должен быть full или compact","host.fieldsMustBeAnObject":"fields должен быть объектом","host.unknownFieldId":"Неизвестный идентификатор поля: {key}","host.fieldVisibilityMustBeA":"Видимость поля должна быть логическим значением: {key}","host.colorsMustBeAnObject":"colors должен быть объектом","host.colorMustBeAPreset":"Цвет должен быть названием предустановки или #RRGGBB: {key}","field.anchorGroup.label":"Провайдер и модель","field.anchorGroup.note":"Показывает провайдера и модель этой беседы.","field.subServiceGroup.label":"Сервис подписки и модель","field.subServiceGroup.note":"Показывает сервис подписки и текущую модель или тариф.","field.billingServiceGroup.label":"Сервис расходов и модель","field.billingServiceGroup.note":"Показывает сервис расходов и текущую модель.","field.customText.label":"Свой текст","field.customText.note":"Показывает свой текст для заметки или подписи.","field.mainTime.label":"Основное время","field.mainTime.note":"Показывает основной часовой пояс; настройте его в разделе «Время и дата».","field.worldTime.label":"Мировое время","field.worldTime.note":"Показывает другой часовой пояс.","field.sessionCost.label":"Расходы сессии","field.sessionCost.note":"Показывает фактические расходы этой сессии, включая субагентов.","field.todaySpend.label":"Расход за сегодня","field.todaySpend.note":"Показывает расход за сегодня для текущей учётной записи провайдера, по пекинскому времени. Расход до начала записи плагином не учитывается.","field.last30dSpend.label":"Расход за 30 дней","field.last30dSpend.note":"Показывает расход за последние 30 дней. На широком экране добавляется отдельный столбец, на телефоне он скрыт.","field.balance.note":"Показывает баланс аккаунта; низкий баланс выделен красным.","field.period.label":"Текущий период","field.period.note":"У провайдеров с пиковыми и непиковыми тарифами показывает текущий период.","field.countdown.label":"Следующая смена тарифа","field.countdown.note":"Показывает время до следующей смены пикового/непикового тарифа.","field.expiry.label":"Срок подписки","field.expiry.note":"Показывается, когда провайдер сообщает дату окончания.","field.subWindow5h.label":"Квота на 5 часов","field.subWindow5h.note":"Показывает оставшуюся квоту за скользящий период 5 часов.","field.subWindowWeek.label":"Недельная квота","field.subWindowWeek.note":"Показывает оставшуюся недельную квоту.","field.subWindowMonth.label":"Месячная квота","field.subWindowMonth.note":"Показывает оставшуюся месячную квоту.","field.resetCountdown.label":"Сброс квоты","field.resetCountdown.note":"Показывает время до сброса текущей квоты.","field.subBalance.label":"Доступный баланс или кредиты","field.subBalance.note":"Показывает доступный баланс при оплате по использованию или оставшиеся кредиты, если у подписки нет видимого периода квоты.","field.billingSpend.label":"Месячное использование","field.billingSpend.note":"Показывает фактическое использование или расходы за текущий расчётный период.","field.budget.label":"Состояние бюджета","field.budget.note":"Показывается, когда провайдер сообщает процент бюджета.","field.freeQuota.label":"Бесплатная квота","field.freeQuota.note":"Показывается при наличии бесплатной квоты у провайдера: остаток и время сброса.","field.nativeActivity.label":"Статистика сеанса","field.nativeActivity.note":"Показывает встроенную кнопку статистики сеанса Harness (ходы, шаги, скорость вывода). Нажмите на кнопку, чтобы открыть подробности; отображается только в полном режиме.","field.nativeUsage.label":"Использование","field.nativeUsage.note":"Показывает встроенную кнопку использования Harness (общее число токенов, попадания в кэш). Нажмите на кнопку, чтобы открыть подробности; отображается только в полном режиме.","field.turnsSteps.label":"Ходы и шаги","field.turnsSteps.note":"Показывает ходы и шаги этой сессии.","field.llmTime.label":"Время модели","field.llmTime.note":"Показывает общее время работы модели.","field.toolTime.label":"Время инструментов","field.toolTime.note":"Показывает общее время выполнения инструментов.","field.avgTTFT.label":"Среднее время до первого токена","field.avgTTFT.note":"Показывает среднее время до первого токена по шагам модели в этой сессии.","field.outputSpeed.label":"Скорость вывода","field.outputSpeed.note":"Показывает среднюю скорость вывода по шагам модели, сообщающим об использовании в этой сессии (tok/s).","field.cacheHit.note":"Показывает долю попаданий в кэш запросов.","field.tokensIO.label":"Токены ввода / вывода","field.tokensIO.note":"Показывает общее число токенов ввода и вывода этой сессии.","field.contextUsage.label":"Использование контекста","field.contextUsage.note":"Показывает использование контекста: чем полнее кольцо, тем меньше места остаётся для записи.","ui.contextAria":"Использовано {percent} контекста","ui.contextUsed":"Использованный контекст","ui.contextSystem":"Системная инструкция","ui.contextTools":"Определения инструментов","ui.contextMessages":"Сообщения беседы","ui.contextFigures":"~{used} / {window}","number.thousand":"{value}K","number.million":"{value}M","group.native":"Встроенная информация","group.plugin":"Информация плагина","group.notice":"Уведомления","group.native.desc":"Поля, уже имевшиеся на панели DSH. Они находятся во встроенной строке статистики, видимой только в полном режиме.","group.native.desc.pills":"Две встроенные кнопки Harness. Каждую можно показать или скрыть; нажмите на кнопку, чтобы открыть подробности. Они отображаются только в полном режиме.","group.plugin.desc":"Поля, добавляемые плагином, включая встроенное кольцо контекста. Они находятся в основной строке и видны в обоих режимах.","section.identity.label":"Провайдер и модель","section.identity.desc":"Показывается при любом способе оплаты: сервис и модель этой беседы.","section.subscription.label":"Подписка: месячный тариф с квотой","section.subscription.desc":"Тариф вроде ChatGPT заполняет только эти пункты: периоды квоты, сброс квоты, срок действия и доступный баланс.","section.balance.label":"Предоплата: пополнение и списание за использование","section.balance.desc":"Эти провайдеры заполняют только эти пункты: баланс, расходы сессии, текущий период и следующая смена тарифа.","section.billing.label":"Постоплата: использование с месячным счётом","section.billing.desc":"Эти провайдеры заполняют только эти пункты: использование за месяц, бюджет и бесплатная квота.","section.common.label":"Общие пункты","section.common.desc":"Не связаны с оплатой и полезны у любого провайдера: свой текст, часы, использование контекста.","ui.listSeparator":", ","ui.sentenceEnd":".","ui.fieldErrorPrefix":"«{label}»: ","ui.turnCount":"{count} ход","ui.turnCountPlural":"{count} ходов","ui.stepCount":"{count} шаг","ui.stepCountPlural":"{count} шагов","ui.mainTimeZone":"Основной часовой пояс","ui.worldTimeZone":"Мировой часовой пояс","ui.customTextTitle":"Свой текст","ui.customTextPlaceholder":"Введите текст (до 64 символов)","ui.searchPlaceholder":"Поиск по названию или описанию…","ui.searchFieldsLabel":"Поиск отображаемого содержимого","ui.searchResultCount":"Найдено: {count}","ui.enabledFieldsCount":"Включено: {count}","ui.noSearchResults":"Подходящие настройки не найдены","ui.mainTime":"Основное время","ui.worldTime":"Мировое время","ui.customText":"Свой текст","language.title":"Язык","language.description":"Используйте язык DSH или выберите язык плагина в этом браузере.","language.auto":"Как в DSH","language.saveFailed":"Не удалось сохранить выбранный язык. Разрешите локальное хранилище и повторите попытку."},"hi":{"meta.title":"निचला जानकारी बार","meta.description":"लिखने वाले बॉक्स के नीचे वर्तमान मॉडल, शेष राशि और खर्च दिखाता है।","ui.requestTimedOut":"अनुरोध का समय समाप्त हो गया","ui.requestCanceled":"अनुरोध रद्द किया गया","ui.couldNotParseResponse":"जवाब को पढ़ा नहीं जा सका","ui.rpcFailed":"RPC विफल हुआ","ui.refreshFailed":"रीफ़्रेश विफल हुआ","color.red":"लाल","color.green":"हरा","color.blue":"नीला","color.purple":"बैंगनी","color.orange":"नारंगी","color.neutral":"तटस्थ","ui.pleaseTryAgainLater":"कृपया थोड़ी देर बाद फिर कोशिश करें","ui.restoreDefaultColor":"डिफ़ॉल्ट रंग बहाल करें","ui.infoBarSettings":"जानकारी बार","ui.settingsAreTemporarilyUnavailable":"सेटिंग अभी उपलब्ध नहीं हैं","ui.loadingInfoBarSettings":"सेटिंग लोड हो रही हैं…","ui.couldNotLoadInfoBar":"जानकारी बार की सेटिंग लोड नहीं हो सकीं: ","ui.changesAppliedButCouldNot":"लागू किया, लेकिन स्थानीय रूप से सहेज नहीं सके: ","ui.unknownReason":"अज्ञात कारण","ui.couldNotSave":"{errorPrefix}सहेज नहीं सके: {value}","ui.color":"“{value}” का रंग: ","ui.hasAnInvalidColorEnter":"“{value}” का रंग अमान्य है। #RRGGBB दर्ज करें (उदाहरण: #0044CC)।","ui.defaultColorsRestored":"डिफ़ॉल्ट रंग बहाल कर दिए गए","ui.defaultLabelsRestored":"डिफ़ॉल्ट प्रदर्शन बहाल कर दिया गया","ui.couldNotReset":"रीसेट नहीं कर सके: {value}","ui.show":"{label} दिखाएँ","ui.clickToHide":"छिपाने के लिए क्लिक करें","ui.clickToShow":"दिखाने के लिए क्लिक करें","ui.presetColor":"{label} का पूर्वनिर्धारित रंग","ui.customColor":"{label} का अपना रंग","ui.customColorOpenColorPicker":"अपना रंग (रंग चुनने वाला खोलें)","ui.customColorItem":"अपना रंग…","ui.colorSwatchLabel":"{label} का रंग","ui.hexColor":"{label} का हेक्स रंग","ui.expand":"विस्तृत करें","ui.collapse":"समेटें","ui.saving":"सहेजा जा रहा है…","ui.processing":"काम चल रहा है…","ui.visibleFields":"दिखाई जाने वाली जानकारी","ui.visibleFieldsDesc":"पट्टी की हर पंक्ति के दिखाने के स्विच और रंग यहाँ हैं, समूह में तह करके प्रबंधित।","ui.preview":"पूर्वावलोकन","ui.densityTitle":"घनत्व","ui.densityDesc":"कॉलम और पैनल विवरण इसके अनुसार","ui.densityHint":"मानक खाता, सत्र और संदर्भ दिखाता है; न्यूनतम केवल खाता और संदर्भ।","ui.appearance":"रूपरंग","ui.advancedDesc":"कस्टम टेक्स्ट, भाषा, समय क्षेत्र और नेटिव बटन","ui.infoDetails":"विवरण","ui.account":"खाता","ui.refresh":"रीफ़्रेश","ui.advanced":"उन्नत","ui.colors":"रंग","ui.presetMinimal":"न्यूनतम","ui.presetStandard":"मानक","ui.presetFull":"पूर्ण","ui.percent":"हिस्सा","number.compactK":"K","number.compactM":"M","number.compactB":"B","number.compactWan":"K","number.compactYi":"M","ui.timeDateTitle":"समय और तारीख","ui.timeDateDesc":"मुख्य समय और विश्व समय के समय क्षेत्र।","ui.customTextSectionDesc":"जानकारी बार में अपने लिखे पाठ की एक पंक्ति दिखाता है।","ui.resetConfirmTitle":"जानकारी बार की सेटिंग रीसेट करें","ui.resetConfirmDescFields":"सभी प्रदर्शन विकल्पों को डिफ़ॉल्ट पर बहाल करें। अपने चुने रंग नहीं बदलेंगे और बदलाव तुरंत लागू होगा।","ui.resetConfirmDescColors":"अपने चुने सभी रंग मिटा दिए जाएँगे और डिफ़ॉल्ट रंग बहाल होंगे। जानकारी दिखाने वाले स्विच नहीं बदलेंगे। यह जानकारी बार पर तुरंत लागू होगा।","ui.resetConfirmAcknowledge":"मैं समझता हूँ कि इस रीसेट को वापस नहीं किया जा सकता","ui.resetConfirmCancel":"रद्द करें","ui.resetConfirmConfirm":"रीसेट करें","ui.resetLabels":"प्रदर्शन बहाल करें","ui.resetColors":"रंग बहाल करें","ui.resetRowTitle":"डिफ़ॉल्ट पर बहाल करें","ui.resetRowDesc":"दिखाए जाने वाले मदों या रंगों को डिफ़ॉल्ट पर बहाल करें।","ui.customTextCount":"{value}/64 अक्षर","ui.couldNotDisplayInfoBar":"जानकारी बार की सेटिंग दिखाई नहीं जा सकीं: {value}","ui.dataAndBilling":"बिलिंग डेटा","ui.dataAndBillingDesc":"इस प्लगइन के सहेजे हुए उपयोग और खर्च के रिकॉर्ड निर्यात करें या मिटाएँ।","ui.exportBillingRecords":"बिलिंग निर्यात करें","ui.exportBillingRecordsDesc":"रिकॉर्ड को CSV या JSON फ़ाइल के रूप में निर्यात करें।","ui.exportBillingCsv":"CSV निर्यात करें","ui.exportBillingJson":"JSON निर्यात करें","ui.clearBillingRecords":"बिलिंग मिटाएँ","ui.clearBillingRecordsDesc":"इसे वापस नहीं किया जा सकता।","ui.clearBillingRecordsConfirm":"इस प्लगइन के सहेजे हुए सभी बिलिंग रिकॉर्ड मिटाएँ? पहले निर्यात करें। इसे वापस नहीं किया जा सकता, लेकिन सेटिंग और साइन-इन जानकारी नहीं बदलेंगी।","ui.exportedBillingRecords":"{count} बिलिंग रिकॉर्ड निर्यात किए गए ({format})","ui.exportDownloadStarted":"{count} बिलिंग रिकॉर्ड डाउनलोड हो रहे हैं ({format})।","ui.noBillingRecordsToExport":"निर्यात करने के लिए कोई बिलिंग रिकॉर्ड नहीं है।","ui.exportFailed":"निर्यात विफल हुआ: {value}","ui.exportIncomplete":"कुछ पुराने बिलिंग रिकॉर्ड पढ़े नहीं जा सके: {value}। कुछ भी निर्यात नहीं हुआ; थोड़ी देर बाद फिर कोशिश करें।","ui.clearFailed":"बिलिंग रिकॉर्ड मिटा नहीं सके: {value}","ui.clearFailedWithoutDetails":"सभी बिलिंग रिकॉर्ड पूरी तरह नहीं मिट सके","ui.clearedBillingRecords":"{count} बिलिंग रिकॉर्ड मिटा दिए गए","ui.clearCanceled":"रद्द किया गया","ui.exportNotSupported":"इस वातावरण में फ़ाइल डाउनलोड उपलब्ध नहीं है।","ui.weekly":"साप्ताहिक","ui.monthly":"मासिक","ui.window":"अवधि","ui.quotaDisplayUsed":"इस्तेमाल हुआ","ui.quotaDisplayRemaining":"शेष","ui.quotaDisplayModeTitle":"सदस्यता अवधि का प्रतिशत","ui.displayCurrencyTitle":"प्रदर्शन मुद्रा","ui.displayCurrencyDesc":"स्वचालित: प्रत्येक राशि उसकी बिलिंग मुद्रा में दिखाई जाती है। कोई मुद्रा चुनने पर राशियाँ अंतर्निहित अनुमानित विनिमय दर से बदली जाती हैं (लाइव नहीं); बदली गई राशियों के आगे ~ लगता है।","ui.displayCurrencyAuto":"स्वचालित (बिलिंग मुद्रा)","ui.pricingCatalogTitle":"मूल्य सूची","ui.pricingCatalogVerified":"अंतिम सत्यापन {time}","ui.pricingCatalogBuiltin":"अंतर्निहित मूल्य {date} को सत्यापित","ui.pricingCatalogStale":"मूल्य सूची का अंतिम सत्यापन {time} हुआ था, 7 दिन से अधिक हो गए हैं। केवल संदर्भ हेतु उपयोग करें","ui.pricingCatalogHolidaysExpired":"अवकाश तालिका केवल {year} तक है; उस वर्ष के कार्यदिवसीय अवकाशों पर पीक दर लग सकती है","ui.quotaDisplayModeDesc":"सदस्यता कोटे की अवधि को शेष या इस्तेमाल हुए प्रतिशत के रूप में दिखाएँ। शेष कोटा 20% से कम होने पर कम-कोटे की चेतावनी हमेशा दी जाती है।","ui.windowUsedRemaining":"{label} कोटा: इस्तेमाल {usedPercent}% (शेष {value}%)","ui.windowUsedRemainingResets":"{label} कोटा: इस्तेमाल {usedPercent}% (शेष {value}%) · रीसेट {value4}","ui.minimax":"MiniMax","ui.supportsImageInput":"छवि इनपुट का समर्थन करता है।","ui.vision":"छवि पहचान","ui.unknown":"अज्ञात","ui.unknownModel":"अज्ञात मॉडल","ui.modelSelectionPending":"वर्तमान मॉडल पढ़ा जा रहा है","ui.modelCapabilityPending":"छवि इनपुट का समर्थन जाँचा जा रहा है","ui.pluginVersion":"\nप्लगइन संस्करण: {current}","ui.provider":"प्रदाता: {provLabel} {modelLabel}\n","ui.pricingPeakOffPeakBeijing":"मूल्य: पीक/ऑफ़-पीक (बीजिंग समय; कार्यदिवसों में पीक 09:00–12:00 और 14:00–18:00; सप्ताहांत और चीन के सार्वजनिक अवकाश ऑफ़-पीक)","ui.pricingFixed":"मूल्य: तय","ui.pricingNotListedUsingDefaults":"मूल्य: सूची में नहीं है; खर्च की गणना नहीं होती","ui.zhipu":"Zhipu","ui.xiaomiMiMo":"Xiaomi MiMo","ui.commandCode":"Command Code","ui.qwenTokenPlan":"Qwen Token Plan","ui.kimiCoding":"Kimi Coding","ui.subscription":"सदस्यता","ui.noSubscriptionFound":"इस खाते में पढ़ने योग्य {serviceName} सदस्यता कोटा नहीं है। जाँचें कि सदस्यता खरीदी गई है और सक्रिय है।","ui.cloudBilling":"क्लाउड बिलिंग","ui.plan":"\nप्लान: {plan}","ui.expiresLocalTime":"\nसमाप्ति: {value} (स्थानीय समय)","ui.subscriptionServiceModel":"सदस्यता सेवा: {serviceName}\nमॉडल: {rawModelLabel}{planLine}{expiryLine}{versionLine}","ui.balanceLookupIsNotYet":"इस प्रदाता की शेष राशि अभी उपलब्ध नहीं है।","ui.notSupported":"समर्थित नहीं है","ui.accountDataUnavailable":"सार्वजनिक खाता डेटा नहीं है","ui.accountDataUnavailableDetail":"इस प्रदाता के मॉडल की पहचान और स्थानीय उपयोग की गणना समर्थित है, लेकिन प्लगइन के सुरक्षित पढ़ने के लिए कोई सार्वजनिक शेष राशि या कोटा API उपलब्ध नहीं है।","ui.notConfigured":"सेट नहीं है: ","ui.notConfiguredConfigureItIn":"{credName} सेट नहीं है। इसे सेटिंग → मॉडल में सेट करें।","ui.notConfiguredSettingsModels":"{credName} सेट नहीं है। इसे सेटिंग → मॉडल में जोड़ें।","ui.accountSignedOut":"खाते से साइन आउट है","ui.accountSignedOutHow":"DSH की सेटिंग → खाता में अपने DeepSeek खाते से साइन इन करें, फिर शेष राशि यहाँ दिखाई देगी।","ui.balance":"शेष राशि: {symbol}{value}","ui.balanceDetailToppedUp":"रीचार्ज की शेष राशि: {symbol}{value}","ui.balanceDetailGranted":"दी गई शेष राशि: {symbol}{value}","ui.balance.pushBalanceGroups":"शेष राशि","ui.low":"कम","ui.balanceIsTemporarilyUnavailableShowing":"शेष राशि अभी उपलब्ध नहीं है। पिछला डेटा दिखाया जा रहा है और अपने-आप फिर कोशिश होगी।","ui.couldNotLoadBalanceCheck":"शेष राशि लोड नहीं हो सकी। अपना कनेक्शन और API कुंजी जाँचें।","ui.balanceUnavailable":"शेष राशि उपलब्ध नहीं है","ui.beijingTime":"बीजिंग समय: ","ui.peakPrice":"पीक मूल्य","ui.offPeakPrice":"ऑफ़-पीक मूल्य","ui.input":": इनपुट ¥","ui.mCachedInput":"/M · कैश किया हुआ इनपुट ¥","ui.mOutput":"/M · आउटपुट ¥","ui.beijingTimeSwitchesTo":"बीजिंग समय: {atLabel} पर बदलेगा: ","ui.until":"बदलाव तक ","ui.offPeak":"ऑफ़-पीक","ui.peak":"पीक","ui.today":"आज {symbol}{value}","ui.lastDays":"पिछले 30 दिन {symbol}{value}","ui.allTime":"कुल {symbol}{value}","ui.sessionIncludingSubagents":"इस सत्र का खर्च {costTxt} (उप-एजेंटों सहित){value}","ui.session":"सत्र","ui.thisChat":"यह चैट","ui.sessionCostSince":"{time} से गणना; प्लगइन सक्रिय होने से पहले का उपयोग शामिल नहीं है।","ui.spendIsTemporarilyUnavailableChat":"खर्च अभी उपलब्ध नहीं है। चैट पर कोई असर नहीं है।","ui.spendUnavailable":"खर्च उपलब्ध नहीं है","ui.noSignInCredentialsFound":"{serviceName} की साइन-इन जानकारी नहीं मिली। कृपया फिर अनुमति दें।","ui.credentialsHaveExpiredPleaseReauthorize":"{serviceName} की साइन-इन जानकारी समाप्त हो गई है। कृपया फिर अनुमति दें।","ui.deniedAccessReauthorizeOrTry":"{serviceName} ने पहुँच अस्वीकार कर दी। फिर अनुमति दें या थोड़ी देर बाद फिर कोशिश करें।","ui.rateLimitReachedPleaseTry":"{serviceName} की अनुरोध सीमा पूरी हो गई है। कृपया थोड़ी देर बाद फिर कोशिश करें।","ui.timedOutCheckYourConnection":"{serviceName} का समय समाप्त हो गया। कनेक्शन जाँचें और फिर कोशिश करें।","ui.returnedAnUnrecognizedResponsePlease":"{serviceName} ने अपरिचित जवाब दिया। कृपया थोड़ी देर बाद फिर कोशिश करें।","ui.isTemporarilyUnavailableCheckYour":"{serviceName} अभी उपलब्ध नहीं है। कनेक्शन जाँचें और फिर कोशिश करें।","ui.subscriptionExpiresLocalTime":"सदस्यता की समाप्ति: {value} (स्थानीय समय)","ui.expires":"समाप्ति","ui.subscriptionSource":"सदस्यता स्रोत: {value} (","ui.prepaidBalance":"उपलब्ध शेष राशि","ui.billingPrepaidBalance":"प्रीपेड बैलेंस: {value}","ui.availableBalanceLabel":"उपलब्ध शेष राशि","ui.remainingCredits":"शेष क्रेडिट","ui.availableBalance":"उपलब्ध शेष राशि: {balTxt}","ui.availableCredits":"शेष क्रेडिट: {value}","ui.tokenPassRemaining":"Token Pass शेष: {value}","ui.subscriptionSource.titleLines":"सदस्यता स्रोत: {value}","ui.windowRemainingUsed":"{label} कोटा: शेष {value}% (इस्तेमाल {usedPercent}%)","ui.resetsResetsIn":" · रीसेट {value} · रीसेट होने में {value2}","ui.windowRemainingUsedResets":"{label} कोटा: शेष {value}% (इस्तेमाल {usedPercent}%) · रीसेट {value4}","ui.resetsIn":"रीसेट होने में","ui.configureItInSettingsModels":"। इसे सेटिंग → मॉडल में सेट करें।","ui.deniedAccessTheTokenMay":"{serviceName} ने पहुँच अस्वीकार की: टोकन में बिलिंग पढ़ने की अनुमति नहीं हो सकती है।","ui.billingIsTemporarilyUnavailableCheck":"{serviceName} की बिलिंग अभी उपलब्ध नहीं है। कनेक्शन और अनुमति जाँचें, फिर कोशिश करें।","ui.billingSource":"बिलिंग स्रोत: {value}","ui.thisMonthSSpend":"इस महीने का खर्च: {symbol}{value}","ui.budgetUsed":"इस्तेमाल हुआ बजट: {value}%","ui.dailyFreeQuotaRemaining":"दैनिक मुफ़्त कोटा शेष: {value}","ui.thisMonth":"इस महीने","ui.thisMonthSUsage":"इस महीने का उपयोग","ui.budget":"बजट","ui.free":"मुफ़्त","ui.resetsIn.pushBillingGroups":"{value} · रीसेट होने में {value2}","ui.billingServiceModel":"बिलिंग सेवा: {serviceName}\nमॉडल: {modelLabel}{versionLine}","ui.pricing":"मूल्य","ui.spend":"खर्च","ui.mode":"मोड","ui.subscriptionQuota":"सदस्यता कोटा","ui.billing":"बिलिंग","ui.temporarilyUnavailableKeepingTheLast":": अभी उपलब्ध नहीं है। पिछला डेटा रखा जा रहा है और अपने-आप फिर कोशिश होगी।","ui.spendJournalSavedButThe":"खर्च का लॉग सहेजा गया, लेकिन पढ़ने योग्य खाता-बही अभी अपडेट नहीं हुई: ","ui.thisSpendRecordWasNot":"यह खर्च रिकॉर्ड सहेजा नहीं गया और कुल में नहीं जोड़ा जाएगा: ","ui.ledgerUpdatePending":"खाता-बही अपडेट बाकी है","ui.spendNotSaved":"खर्च सहेजा नहीं गया","ui.versionAndUpdateTitle":"संस्करण और अपडेट","ui.versionAndUpdateDesc":"अपडेट केवल प्लगइन की अपनी फ़ाइलें बदलते हैं; बिलिंग रिकॉर्ड और सेटिंग नहीं बदलतीं।","ui.versionUnavailable":"अभी चल रहे DSH ने प्लगइन का यह संस्करण लोड नहीं किया है, इसलिए यहाँ केवल यह पंक्ति दिखाई जा सकती है। DSH फिर शुरू करें, तब चल रहा संस्करण, अपडेट मोड और जाँच बटन दिखाई देंगे।","ui.versionRunning":"चल रहा संस्करण {version}","ui.versionLatest":"नवीनतम संस्करण {version}","ui.versionLastCheck":"पिछली जाँच {time}","ui.versionUnknown":"अज्ञात","ui.timeJustNow":"अभी-अभी","ui.timeMinutesAgo":"{n} मिनट पहले","ui.timeHoursAgo":"{n} घंटे पहले","ui.timeDaysAgo":"{n} दिन पहले","ui.autoUpdateTitle":"अपडेट का तरीका","ui.updateModeAutoDesc":"DSH शुरू होने पर जाँच करके इंस्टॉल करता है। उपयोग के दौरान मैन्युअल जाँच में इंस्टॉल करने से पहले आपकी पुष्टि माँगता है।","ui.updateModeManualDesc":"शुरू होने पर इंस्टॉल नहीं करता। उपयोग के दौरान मैन्युअल जाँच में इंस्टॉल करने से पहले आपकी पुष्टि माँगता है।","ui.updateModeAuto":"अपने-आप अपडेट","ui.updateModeManual":"मैन्युअल अपडेट","ui.updateConfirm":"संस्करण {version} उपलब्ध है। अभी प्लगइन अपडेट करें? इसे लागू करने के लिए DSH फिर शुरू करें।","ui.updateConfirmTitle":"नया संस्करण इंस्टॉल करें?","ui.updateConfirmAcknowledge":"मैंने ऊपर लिखी बात समझ ली है","ui.updateConfirmCancel":"रद्द करें","ui.updateConfirmConfirm":"पुष्टि करें","ui.updateCheckNow":"अभी जाँचें","ui.updateChecking":"जाँच हो रही है…","ui.updateInstallNow":"{version} पर अपडेट करें","ui.updateInstalling":"{version} पर अपडेट हो रहा है…","ui.updateAvailableNow":"संस्करण {version} तैयार है; आप अभी अपडेट कर सकते हैं।","ui.updateRollbackFailed":"कोई उपयोग योग्य बैकअप न होने के कारण पिछला संस्करण बहाल नहीं हुआ। प्लगइन पृष्ठ से अनइंस्टॉल करके फिर इंस्टॉल करें।","ui.updateHostOutdated":"यह कार्रवाई नहीं हुई: अभी चल रहे DSH में अपडेट करने का पुराना तरीका है। DSH फिर शुरू करें, तब बटन काम करेगा।","ui.updateUpToDate":"नवीनतम संस्करण है।","ui.updateDisabled":"यहाँ अपने-आप अपडेट उपलब्ध नहीं हैं","ui.updateDisabledWhy":"अपने-आप अपडेट के लिए प्लगइन का DSH की प्लगइन डायरेक्टरी में इंस्टॉल होना ज़रूरी है। यह प्रति स्रोत कोड या लिंक से आई है, इसलिए मूल अपडेट कमांड इस्तेमाल करें।","ui.updatePendingRestart":"{version} पर अपडेट किया गया। सक्रिय करने के लिए DSH फिर शुरू करें।","ui.updateFailed":"पिछला अपडेट सफल नहीं हुआ","ui.updateFallbackWhy":"नए संस्करण में समस्या होने पर आप पिछले संस्करण पर लौट सकते हैं।","ui.updateHoldWhy":"आपने इस संस्करण को रोक रखा है, इसलिए यह अपने-आप इंस्टॉल नहीं होगा।","ui.updateErrorIncompleteDownload":"डाउनलोड अधूरा था (कनेक्शन टूट गया)। यह अपडेट छोड़ दिया गया और आपका वर्तमान संस्करण नहीं बदला।","ui.updateErrorIntegrityMismatch":"अपडेट पैकेज सुरक्षा जाँच में सफल नहीं हुआ, इसलिए अपडेट छोड़ दिया गया। आपका वर्तमान संस्करण नहीं बदला।","ui.updateErrorDownloadFailed":"अपडेट सर्वर से संपर्क नहीं हो सका। थोड़ी देर बाद फिर कोशिश करें।","ui.updateErrorTooLarge":"अपडेट पैकेज असामान्य रूप से बड़ा था, इसलिए अपडेट छोड़ दिया गया।","ui.updateErrorPayloadMismatch":"अपडेट पैकेज अपने संस्करण नंबर से मेल नहीं खाता था, इसलिए अपडेट छोड़ दिया गया।","ui.updateErrorPayloadUnsafe":"अपडेट पैकेज में अप्रत्याशित फ़ाइल पथ था, इसलिए अपडेट छोड़ दिया गया।","ui.updateErrorCheckFailed":"संस्करण की जाँच सफल नहीं हुई; नेटवर्क की समस्या हो सकती है।","ui.updateErrorUnknown":"अपडेट सफल नहीं हुआ। विवरण अपडेट लॉग में हैं।","ui.updateRollback":"पिछला संस्करण बहाल करें","ui.updateRolledBack":"पिछला संस्करण {version} बहाल कर दिया गया।","ui.updateDowngradePending":"डिस्क पर मौजूद संस्करण {version} चल रहे संस्करण {running} से पुराना है। {version} पर लौटने के लिए DSH को फिर से शुरू करें।","ui.updateHeld":"संस्करण {version} रोका गया है और अपने-आप इंस्टॉल नहीं होगा।","ui.updateAllowHeld":"{version} पर अपडेट की अनुमति दें","ui.updateRestartBadge":"लागू करने के लिए फिर शुरू करें","ui.updateFailedBadge":"अपडेट विफल","ui.whatsNewMany":"{count} नए फ़ीचर","ui.whatsNewDismiss":"बंद करें","ui.whatsNewRecord":"अपडेट इतिहास","ui.whatsNewPending":"{version} में नया","ui.whatsNewFullLog":"GitHub पर पूरा लॉग","ui.credentialsTitle":"कोटा साइन-इन जानकारी","ui.credentialCardCrashed":"कोटा क्रेडेंशियल सेक्शन दिखाने में विफल। अन्य सेटिंग्स प्रभावित नहीं हुईं; पृष्ठ रीफ्रेश करें या DSH पुनः प्रारंभ करें।","ui.credentialGuide":"यहाँ केवल वे प्रदाता दिखते हैं जिन्हें कोटा के लिए अतिरिक्त क्रेडेंशियल चाहिए; मॉडल कुंजियाँ DSH सेटिंग → मॉडल में बाइंड करें।","ui.credentialSummaryBound":"{count} प्रदाता बाउंड हैं ({names})","ui.credentialSummaryNone":"कोई बाउंड कोटा क्रेडेंशियल नहीं मिला","ui.credentialOthers":"अन्य प्रदाता ({count})","ui.credentialBoundGroup":"बाउंड ({count})","ui.credentialNoneBound":"कोई बाउंड प्रदाता नहीं मिला; क्रेडेंशियल जोड़ने के लिए 「अन्य प्रदाता」 खोलें।","ui.quotaCredentialSetupTitle":"प्लगइन सेटिंग्स → कोटा साइन-इन जानकारी में {serviceName} की {credential} भरें; सेव करने के बाद कोटा अपने आप अपडेट होगा","ui.quotaCredentialSetupText":"इस प्रदाता के लिए समर्पित कोटा क्रेडेंशियल ज़रूरी है: {credential}. प्लगइन सेटिंग्स → कोटा साइन-इन जानकारी खोलकर भरें, तब कोटा दिखेगा","ui.credentialsDesc":"जिन प्रदाताओं को अलग read-only साइन-इन जानकारी चाहिए वे यहाँ भरें; मान DSH साइन-इन जानकारी (लोकल .credentials.yaml, अनुमति 0600) में जाएगा, प्लगइन सेटिंग में नहीं।","ui.credentialAlibabaIdLabel":"Alibaba Cloud AccessKey ID","ui.credentialAlibabaIdHint":"Token Plan कोटा देखने के लिए Alibaba Cloud खाते या RAM उपयोगकर्ता का AccessKey ID।","ui.credentialAlibabaSecretLabel":"Alibaba Cloud AccessKey Secret","ui.credentialAlibabaHint":"RAM उपयोगकर्ता को AliyunTokenPlanReadOnlyAccess और AliyunBSSReadOnlyAccess दोनों चाहिए, साथ ही Bailian कंसोल के खाता प्रबंधन में उसे सदस्यता पैकेज अनुमति भी देनी होगी; व्यक्तिगत प्लान के मासिक प्रतिशत के लिए modelstudio:GenerateCLIAccessToken भी चाहिए। inference प्लान की कुंजियाँ (sk-sp-…) कोटा नहीं पढ़ सकतीं।","ui.credentialKimiKeyLabel":"Kimi API Key","ui.credentialKimiHint":"KIMI_API_KEY, केवल Kimi For Coding कोटा देखने के लिए; Kimi मॉडल में साइन इन अभी भी DSH सेटिंग → मॉडल में होता है।","ui.credentialKimiLoginReused":"DSH साइन-इन का उपयोग हो रहा है (कुंजी की ज़रूरत नहीं)","ui.credentialGenericLabel":"{provider} · {ref}","ui.credentialGenericHint":"इस प्रदाता की कुंजी भरें; खाली छोड़ने पर DSH सेटिंग में मौजूद उसी नाम की कुंजी इस्तेमाल होती रहेगी।","ui.credentialConfigured":"सेट है ({source})","ui.credentialNotConfigured":"सेट नहीं है","ui.credentialSourceFile":"स्थानीय साइन-इन जानकारी फ़ाइल","ui.credentialSourceEnv":"environment variable","ui.credentialSourceOther":"अन्य स्रोत","ui.credentialSourceProjectEnv":"प्रोजेक्ट .env फ़ाइल","ui.credentialSourceUserEnv":"उपयोगकर्ता .env फ़ाइल","ui.credentialPlaceholder":"चिपकाएँ, फिर सहेजें दबाएँ","ui.credentialSave":"सहेजें","ui.credentialClear":"हटाएँ","ui.credentialSaved":"सहेजा गया। सूचना पट्टी तुरंत रीफ़्रेश होगी।","ui.credentialCleared":"हटा दिया गया","ui.credentialInvalidValue":"प्रारूप गलत है: इसमें स्पेस या पंक्ति ब्रेक न रखें।","ui.credentialWriteFailed":"सहेजा नहीं जा सका। कुछ देर बाद फिर कोशिश करें।","ui.credentialWriteUnsupported":"यह होस्ट यहाँ साइन-इन जानकारी नहीं लिख सकता; उसी नाम के environment variables सेट करें।","ui.credentialStorageHint":"साइन-इन जानकारी केवल DSH के साइन-इन जानकारी स्टोर में लिखी जाती है (स्थानीय .credentials.yaml, अनुमतियाँ 0600)। प्लगइन सेटिंग नहीं बदलती और सहेजे गए मान दोबारा नहीं दिखाए जाते।","ui.credentialFootnote":"बैलेंस और क्लाउड बिलिंग वाले प्रदाताओं की कुंजियाँ DSH सेटिंग → मॉडल में सेट होती हैं, यह प्लगइन उन्हें सीधे इस्तेमाल करता है; Codex जैसे स्थानीय साइन-इन पढ़ने वाले प्रदाताओं को भी यहाँ कुछ नहीं भरना है।","ui.tools":"टूल","ui.avgTTFT":"औसत TTFT","ui.cacheHit":"कैश हिट","ui.cacheHitScope":"टोकन के अनुसार: हिट {hit} / मिस {miss} ({percent}% हिट)।\nदायरा: केवल इस सत्र का मुख्य Agent, उप-एजेंट शामिल नहीं हैं।","ui.tokenScope":"इनपुट/आउटपुट केवल इस सत्र के मुख्य Agent के लिए जुड़ते हैं (उप-एजेंट शामिल नहीं); सत्र के खर्च में उप-एजेंट शामिल हैं।","ui.spendPartlyUnpriced":"कुछ कॉल का मूल्य सूची में नहीं है (किसी दूसरे मॉडल का मूल्य नहीं लगाया जाता); वास्तविक खर्च दिखाए गए खर्च से अधिक है।","ui.input.BottomInfoBar":"इनपुट","ui.output":"आउटपुट","ui.savingView":"प्रदर्शन सहेजा जा रहा है…","ui.clickToSwitchFullCompact":"पूरा/संक्षिप्त प्रदर्शन बदलने के लिए क्लिक करें","ui.pressEnterOrSpaceFor":"संक्षिप्त प्रदर्शन के लिए Enter या Space दबाएँ।","ui.pressEnterOrSpaceFor.BottomInfoBar":"पूरा प्रदर्शन के लिए Enter या Space दबाएँ।","host.hour":"5 घंटे","host.unknownProvider":"अज्ञात प्रदाता","error.subscription.request-failed":"सदस्यता कोटा अनुरोध में अप्रत्याशित विफलता","host.settingsFileCouldNotBe":"सेटिंग फ़ाइल सहेजी नहीं जा सकी","error.settings.save-failed":"settings.json सहेज नहीं सके: {value}","error.balance.credentials":"साइन-इन जानकारी पढ़ी नहीं जा सकी","error.balance.not-configured":"सेट नहीं है: {credential}","error.balance.account-signed-out":"अंतर्निहित खाते से साइन आउट है","error.balance.account-unavailable":"इस होस्ट में अंतर्निहित खाता सेवा नहीं है","error.balance.account-request-failed":"अंतर्निहित खाते की शेष राशि नहीं मिल सकी","error.request.http":"अनुरोध विफल हुआ: HTTP {status}।","error.request.parse":"अप्रत्याशित जवाब प्रारूप","error.subscription.not-connected":"ChatGPT सदस्यता जुड़ी नहीं है: ~/.codex/auth.json में साइन-इन जानकारी नहीं मिली। dsh-chatgpt-sub इंस्टॉल करें और साइन इन करें।","error.subscription.credentials-missing":"ChatGPT सदस्यता की साइन-इन जानकारी में id_token नहीं है। dsh-chatgpt-sub इंस्टॉल करें और फिर अनुमति दें।","error.subscription.app-auth-denied":"ChatGPT ने कोटा जाँच की अनुमति अस्वीकार कर दी। DSH ऐप के खाता पृष्ठ पर फिर से अनुमति दें।","error.subscription.app-auth-expired":"ChatGPT का प्राधिकरण समाप्त हो गया। DSH ऐप के खाता पृष्ठ पर फिर से अनुमति दें।","error.subscription.app-auth-network":"ChatGPT कोटा सेवा से कनेक्ट नहीं हो पा रहा। नेटवर्क जाँचें और फिर से प्रयास करें।","error.subscription.app-auth-not-signed-in":"ChatGPT में अभी साइन इन नहीं है। DSH ऐप के खाता पृष्ठ पर अनुमति दें, फिर रीफ़्रेश करें।","error.subscription.app-auth-rate-limited":"ChatGPT कोटा जाँच बहुत बार हो रही है। थोड़ी देर बाद फिर प्रयास करें।","error.subscription.app-auth-unavailable":"ChatGPT कोटा सेवा ने कोई उपयोगी डेटा नहीं लौटाया। थोड़ी देर बाद फिर प्रयास करें।","error.subscription.app-auth-unsupported":"यह DSH संस्करण ChatGPT कोटा नहीं जाँच सकता। DSH ऐप अपडेट करें।","error.subscription.opencode-not-configured":"OpenCode Go सेट नहीं है। OPENCODE_GO_API_KEY सेट करें या opencode auth.json इस्तेमाल करें।","error.subscription.commandcode-not-configured":"Command Code सेट नहीं है। COMMAND_CODE_API_KEY, CMD_API_KEY सेट करें, या Command Code CLI से साइन इन करें।","error.subscription.commandcode-auth-failed":"Command Code ने साइन-इन जानकारी अस्वीकार कर दी। फिर साइन इन करें या API कुंजी अपडेट करें।","error.subscription.commandcode-unrecognized":"Command Code ने अपरिचित कोटा प्रारूप लौटाया; पिछला डेटा रखा गया है।","error.subscription.openkodo-not-configured":"OpenKodo कॉन्फ़िगर नहीं है। DSH सेटिंग्स → मॉडल में OPENKODO_API_KEY सेट करें।","error.subscription.openkodo-auth-failed":"OpenKodo API कुंजी अब मान्य नहीं है। कृपया उसे अपडेट करें।","error.subscription.openkodo-unrecognized":"OpenKodo ने अपरिचित कोटा प्रारूप लौटाया (API बदल गया होगा)। पिछला डेटा रखा गया है।","error.subscription.openkodo-no-plan":"इस OpenKodo खाते में कोई सक्रिय प्लान नहीं है, इसलिए दिखाने के लिए कोई कोटा विंडो नहीं है।","error.subscription.volcengine-not-configured":"Volcengine Ark AK/SK कॉन्फ़िगर नहीं है। प्लगइन सेटिंग्स में कोटा क्रेडेंशियल के तहत VOLC_ACCESS_KEY / VOLC_SECRET_KEY जोड़ें।","error.subscription.volcengine-auth-failed":"Volcengine Ark AK/SK अमान्य है या केवल-पढ़ने की पहुँच नहीं है। AccessKey जाँचें और ArkReadOnlyAccess दें।","error.subscription.volcengine-unrecognized":"Volcengine Ark ने अपरिचित कोटा प्रारूप लौटाया (API बदल सकता है)। पिछला डेटा रखा गया है।","error.subscription.volcengine-no-plan":"इस Volcengine Ark खाते में कोई सक्रिय Agent Plan / Coding Plan नहीं है, इसलिए दिखाने के लिए कोई कोटा विंडो नहीं है।","ui.credentialVolcengineIdLabel":"Volcengine AccessKey ID","ui.credentialVolcengineIdHint":"Ark प्लान कोटा पूछने के लिए Volcengine खाते या IAM उप-उपयोगकर्ता की AccessKey ID।","ui.credentialVolcengineSecretLabel":"Volcengine AccessKey Secret","ui.credentialVolcengineHint":"उप-उपयोगकर्ता को ArkReadOnlyAccess नीति चाहिए। प्लान अनुमान कुंजियाँ कोटा नहीं पढ़ सकतीं; नियंत्रण API को AK/SK हस्ताक्षर चाहिए।","error.subscription.clinepass-not-configured":"ClinePass कॉन्फ़िगर नहीं है। DSH सेटिंग्स → मॉडल में CLINE_API_KEY सेट करें।","error.subscription.clinepass-auth-failed":"ClinePass API कुंजी अमान्य है। कृपया अपडेट करें।","error.subscription.clinepass-unrecognized":"ClinePass ने अपरिचित कोटा प्रारूप लौटाया (API बदल सकता है)। पिछला डेटा रखा गया है।","error.subscription.clinepass-no-plan":"इस ClinePass खाते में कोई सक्रिय प्लान नहीं है, इसलिए दिखाने के लिए कोई कोटा विंडो नहीं है।","error.subscription.stepfun-plan-not-configured":"StepFun Step Plan कॉन्फ़िगर नहीं है। DSH सेटिंग्स → मॉडल में STEP_PLAN_API_KEY सेट करें।","error.subscription.stepfun-plan-auth-failed":"StepFun Step Plan API कुंजी अमान्य है। कृपया अपडेट करें।","error.subscription.stepfun-plan-unrecognized":"StepFun Step Plan ने अपरिचित कोटा प्रारूप लौटाया (API बदल सकता है)। पिछला डेटा रखा गया है।","error.subscription.stepfun-plan-no-plan":"इस StepFun खाते में कोई सक्रिय Step Plan नहीं है, इसलिए दिखाने के लिए कोई कोटा विंडो नहीं है।","error.subscription.provider-no-key":"{provider} कॉन्फ़िगर नहीं है। कृपया {credential} सेट करें।","error.subscription.provider-auth":"{provider} क्रेडेंशियल अमान्य है या अनुमति नहीं है। कृपया {credential} जाँचें।","error.subscription.provider-unrecognized":"{provider} ने अज्ञात कोटा प्रारूप लौटाया (API बदल सकता है)। पिछला डेटा रखा गया है।","error.subscription.provider-no-plan":"इस {provider} खाते में कोई सक्रिय प्लान नहीं है, इसलिए दिखाने के लिए कोई कोटा विंडो नहीं है।","ui.credentialZenmuxLabel":"ZenMux प्रबंधन API कुंजी","ui.credentialZenmuxHint":"ZenMux कंसोल में बनाई गई Management API Key, सब्सक्रिप्शन कोटा पढ़ने के लिए। सामान्य इन्फ़रेंस कुंजियाँ इसे नहीं पढ़ सकतीं।","ui.credentialGatewayUrlLabel":"गेटवे साइट URL","ui.credentialGatewayUrlHint":"आपकी New API / One API / Sub2API साइट का URL, जैसे https://www.packyapi.com (/v1 के बिना)।","ui.credentialGatewayKeyLabel":"गेटवे API Key","ui.credentialGatewayHint":"उस साइट की API कुंजी। यह कोटा पढ़ने के लिए केवल ऊपर के URL पर भेजी जाती है, कभी संग्रहीत या कहीं और नहीं भेजी जाती।","error.subscription.tencent-not-configured":"Tencent Cloud SecretId/SecretKey कॉन्फ़िगर नहीं है। प्लगइन सेटिंग्स में कोटा क्रेडेंशियल्स के अंतर्गत TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY सेट करें।","error.subscription.tencent-auth-failed":"Tencent Cloud SecretId/SecretKey अमान्य है या केवल-पढ़ने की पहुँच नहीं है। कुंजी जाँचें और TokenHub केवल-पढ़ने की अनुमति दें।","error.subscription.tencent-unrecognized":"Tencent Token Plan ने अज्ञात कोटा प्रारूप लौटाया (API बदल गया हो सकता है); पिछला डेटा रखा गया है।","error.subscription.tencent-no-plan":"इस Tencent Cloud खाते में कोई सक्रिय Token Plan व्यक्तिगत पैकेज नहीं है, इसलिए दिखाने के लिए कोई कोटा विंडो नहीं है।","ui.credentialTencentIdLabel":"Tencent Cloud SecretId","ui.credentialTencentIdHint":"Token Plan व्यक्तिगत पैकेज कोटा पूछने के लिए आपके Tencent Cloud खाते या उप-उपयोगकर्ता का SecretId।","ui.credentialTencentSecretLabel":"Tencent Cloud SecretKey","ui.credentialTencentHint":"उप-उपयोगकर्ताओं को TokenHub केवल-पढ़ने की अनुमति चाहिए। प्लान की अनुमान कुंजी कोटा नहीं पढ़ सकती; नियंत्रण-तल API को SecretId/SecretKey हस्ताक्षर चाहिए।","host.zhipu":"Zhipu {mapped}","host.zhipu.parseZaiQuota":"Zhipu {value}{value2}","error.subscription.zhipu-not-configured":"Zhipu API कुंजी सेट नहीं है। ZAI_API_KEY या ZAI_CODING_CN_API_KEY सेट करें।","error.subscription.zhipu-auth-failed":"Zhipu API प्रमाणीकरण विफल हुआ: कुंजी समाप्त हो गई है या अमान्य है।","error.subscription.zhipu-unrecognized":"Zhipu ने अपरिचित कोटा प्रारूप लौटाया (API बदल गई हो सकती है); अंतिम ज्ञात डेटा रखा गया है।","error.request.failed":"अनुरोध विफल हुआ: {value} {msg}।","error.subscription.xiaomi-not-configured":"Xiaomi MiMo Token Plan की साइन-इन जानकारी सेट नहीं है: {credName} या XIAOMI_API_KEY।","error.subscription.xiaomi-http":"अनुरोध विफल हुआ: HTTP {value}।","error.subscription.minimax-not-configured":"MiniMax सेट नहीं है। MINIMAX_API_KEY या MINIMAX_CN_API_KEY सेट करें। Token Plan की जाँच के लिए Subscription Key ज़रूरी है; इस्तेमाल के हिसाब से भुगतान वाली API कुंजियाँ सर्वर अस्वीकार करता है।","error.subscription.minimax-auth-failed":"MiniMax ने API कुंजी अस्वीकार की: Token Plan की जाँच के लिए Subscription Key ज़रूरी है (Token Plan सदस्यता पृष्ठ पर बनाई जाती है)। इस्तेमाल के हिसाब से भुगतान वाली कुंजियाँ अस्वीकार होती हैं (status_code=1004 / HTTP 401)।","error.subscription.minimax-unrecognized":"MiniMax ने अपरिचित कोटा प्रारूप लौटाया (API बदल गई हो सकती है); अंतिम ज्ञात डेटा रखा गया है।","error.subscription.alibaba-not-configured":"Alibaba Cloud AccessKey सेट नहीं है। Token Plan कोटा देखने के लिए ALIBABA_CLOUD_ACCESS_KEY_ID और ALIBABA_CLOUD_ACCESS_KEY_SECRET सेट करें।","error.subscription.alibaba-auth-failed":"Alibaba Cloud ने मौजूदा AccessKey अस्वीकार कर दिया। जाँचें कि यह Token Plan खाते का है, इसे AliyunTokenPlanReadOnlyAccess और AliyunBSSReadOnlyAccess दोनों मिले हैं, और Bailian कंसोल के खाता प्रबंधन में इसे सदस्यता पैकेज अनुमति दी गई है; व्यक्तिगत प्लान के मासिक प्रतिशत के लिए modelstudio:GenerateCLIAccessToken भी चाहिए।","error.subscription.alibaba-no-subscription":"इस Alibaba Cloud खाते में पढ़ने योग्य Token Plan सदस्यता नहीं मिली। व्यक्तिगत प्लान का कोटा उसी खाते में खरीदा और सक्रिय होना चाहिए जिसका यह AccessKey है।","error.subscription.alibaba-unrecognized":"Alibaba Cloud ने पहचान से बाहर का Token Plan डेटा लौटाया; पिछली सफल कोटा जानकारी रखी गई है।","error.subscription.kimi-not-configured":"Kimi Coding Plan क्रेडेंशियल सेट नहीं हैं। KIMI_CODING_API_KEY या MOONSHOT_API_KEY सेट करें।","error.subscription.kimi-auth-failed":"Kimi ने मौजूदा API कुंजी अस्वीकार कर दी। जाँचें कि यह Kimi For Coding सदस्यता की समर्पित कुंजी है।","error.subscription.kimi-unrecognized":"Kimi ने पहचान से बाहर का कोटा डेटा लौटाया; पिछली सफल कोटा जानकारी रखी गई है।","error.billing.together-not-configured":"सेट नहीं है: TOGETHER_API_KEY","host.actualMonthlyBillFromThe":"Together Usage API से इस महीने का वास्तविक बिल","error.billing.fireworks-not-configured":"सेट नहीं है: FIREWORKS_API_KEY","error.billing.fireworks-account":"खाता नहीं पढ़ सके (account_id नहीं है)","host.actualBillForThisPeriod":"इस अवधि का वास्तविक बिल (Fireworks Billing Summary)","host.actualUsageForThisPeriod":"इस अवधि का वास्तविक उपयोग (वैकल्पिक billingUsage स्रोत; खर्च की राशि नहीं है)","error.billing.aws-not-configured":"सेट नहीं है: AWS साइन-इन जानकारी (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY)","error.billing.aws-http":"अनुरोध विफल हुआ: HTTP {status}। टोकन में ce:GetCostAndUsage की अनुमति नहीं हो सकती है","host.actualMonthlyBillFromAWS":"AWS Cost Explorer से इस महीने का वास्तविक बिल (लगभग 24 घंटे की देरी)","error.billing.cloudflare-not-configured":"सेट नहीं है: CLOUDFLARE_API_KEY (Billing पढ़ने की अनुमति वाला खाता-स्तर का टोकन ज़रूरी है)","error.billing.cloudflare-account":"सेट नहीं है: CLOUDFLARE_ACCOUNT_ID","error.billing.cloudflare-http":"अनुरोध विफल हुआ: HTTP {status}। टोकन को Billing पढ़ने की अनुमति चाहिए","host.actualMonthlyUsageFromThe":"Cloudflare Billable Usage API (Alpha) से इस महीने का वास्तविक उपयोग","error.billing.huggingface-not-configured":"सेट नहीं है: HF_TOKEN (विशिष्ट अनुमतियों वाले टोकन को Billing पढ़ने की अनुमति चाहिए)","host.actualMonthlyBillFromHF":"Hugging Face Billing API से इस महीने का वास्तविक बिल","error.billing.openai-not-configured":"सेट नहीं है: OPENAI_ADMIN_KEY (OpenAI का इस महीने का खर्च सिर्फ़ Admin API key से पढ़ा जा सकता है)","host.actualMonthlyBillFromOpenAI":"OpenAI Costs API से इस महीने का वास्तविक खर्च","ui.credentialOpenaiAdminLabel":"OpenAI Admin API key","ui.credentialOpenaiAdminHint":"OpenAI प्लेटफ़ॉर्म पर Organization settings → Admin keys में बनाई गई Admin key (sk-admin-…)। इससे इस महीने का खर्च पढ़ा जाता है; सामान्य API key से नहीं पढ़ा जा सकता।","error.billing.anthropic-not-configured":"सेट नहीं है: ANTHROPIC_ADMIN_KEY (Anthropic का इस महीने का खर्च सिर्फ़ Admin API key से पढ़ा जा सकता है)","error.billing.xai-not-configured":"सेट नहीं है: XAI_MANAGEMENT_KEY (xAI का बैलेंस और बिल सिर्फ़ Management key से पढ़ा जा सकता है)","error.billing.baseten-not-configured":"सेट नहीं है: BASETEN_API_KEY","error.billing.qiniu-not-configured":"सेट नहीं है: QINIU_API_KEY","host.actualMonthlyBillFromAnthropic":"Anthropic Cost Report से इस महीने का खर्च। गिनती UTC दिनों में होती है, और आज का खर्च दिन खत्म होने पर जुड़ता है","host.xaiInvoiceAndPrepaid":"xAI इनवॉइस प्रीव्यू के अनुसार मौजूदा बिलिंग अवधि की देय राशि","host.actualMonthlyBillFromBaseten":"Baseten उपयोग सारांश से इस महीने का Model APIs खर्च","host.actualMonthlyBillFromQiniu":"Qiniu पर इस key से इस महीने का खर्च, रिसोर्स पैक घटाने से पहले की सूची कीमत पर","ui.credentialAnthropicAdminLabel":"Anthropic Admin API key","ui.credentialAnthropicAdminHint":"Claude Console की Organization settings में बनाई गई Admin key (sk-ant-admin01-…)। इससे इस महीने का खर्च पढ़ा जाता है; सामान्य और workspace key से नहीं पढ़ा जा सकता। निजी खाते को पहले organization बनानी होगी।","ui.credentialXaiManagementLabel":"xAI Management key","ui.credentialXaiManagementHint":"Grok Console में Settings → Management Keys में बनाई गई Management key। इससे प्रीपेड बैलेंस और इस अवधि का बिल पढ़ा जाता है; सामान्य inference key से नहीं पढ़ा जा सकता।","ui.credentialQoderPatLabel":"Qoder व्यक्तिगत एक्सेस टोकन","ui.credentialQoderPatHint":"Qoder खाता सेटिंग में बनाया गया Personal Access Token। अंतरराष्ट्रीय और चीन टोकन आपस में नहीं चलते। सामान्य inference key प्लान उपयोग नहीं पढ़ सकती।","ui.credentialQoderCnPatLabel":"Qoder CN व्यक्तिगत एक्सेस टोकन","ui.credentialQoderCnPatHint":"Qoder चीन खाते का Personal Access Token। यह केवल openapi.qoder.com.cn पर जाता है और अंतरराष्ट्रीय टोकन के साथ नहीं मिलता।","ui.credentialXfyunCliLabel":"iFlytek CLI टोकन","ui.credentialXfyunCliHint":"आधिकारिक iFlytek Astron CLI लॉगिन का टोकन। यह खाता शेष पढ़ता है। MaaS inference key ऐसा नहीं कर सकती।","ui.billingCredentialSetupTitle":"प्लगइन सेटिंग्स → कोटा साइन-इन जानकारी में {serviceName} का {credential} भरें; सेव करने के बाद इस महीने का खर्च अपने-आप रीफ़्रेश होगा","ui.billingCredentialSetupText":"{serviceName} को अलग क्रेडेंशियल चाहिए: {credential}। इस महीने का खर्च देखने के लिए इसे प्लगइन सेटिंग्स → कोटा साइन-इन जानकारी में जोड़ें।","error.billing.request-failed":"बिलिंग अनुरोध में अप्रत्याशित विफलता","host.spendSummaryFileMissingArchived":"खर्च की सारांश फ़ाइल नहीं है: संग्रहित राशियाँ दिखाए गए कुल में शामिल नहीं हैं। विवरण usage-archive/ में हैं और हाथ से बहाल किए जा सकते हैं।","host.spendLedgerCouldNotBe":"खर्च की खाता-बही सहेजी नहीं जा सकी","host.usageLedgerBusy":"एक जवाब अभी चल रहा है। उसके पूरा होने के बाद बिलिंग रिकॉर्ड मिटाएँ।","error.ledger.clear-failed":"बिलिंग रिकॉर्ड पूरी तरह नहीं मिट सके: {value}","error.ledger.snapshot-stale":"संग्रहित खर्च के सारांश सहेज नहीं सके: {value}","host.basedOnYourLastSessions":"आपके पिछले {count} सत्रों पर आधारित","host.estimatedFromSpendingOverThe":"पिछले {SPEND_DAYS} दिनों के खर्च से अनुमानित","host.patchMustIncludeFieldsOr":"patch में fields, colors, timeZones या customText शामिल होना चाहिए","host.timeZonesMustBeAnObject":"timeZones एक ऑब्जेक्ट होना चाहिए","host.timeZoneMustBeAValid":"समय क्षेत्र मान्य IANA क्षेत्र होना चाहिए: {key}","host.customTextMustBeAString":"अपना पाठ एक स्ट्रिंग होना चाहिए","host.customTextTooLong":"अपना पाठ 64 अक्षरों से अधिक नहीं होना चाहिए","host.quotaDisplayModeInvalid":"सदस्यता अवधि के प्रतिशत का मोड “used” या “remaining” होना चाहिए","host.displayCurrencyInvalid":"प्रदर्शन मुद्रा auto, USD, CNY, EUR, GBP, JPY, HKD या KRW होनी चाहिए","host.infoDensityMustBeFullOrCompact":"जानकारी का प्रदर्शन full या compact होना चाहिए","host.fieldsMustBeAnObject":"fields एक ऑब्जेक्ट होना चाहिए","host.unknownFieldId":"अज्ञात फ़ील्ड आईडी: {key}","host.fieldVisibilityMustBeA":"फ़ील्ड की दृश्यता बूलियन होनी चाहिए: {key}","host.colorsMustBeAnObject":"colors एक ऑब्जेक्ट होना चाहिए","host.colorMustBeAPreset":"रंग पूर्वनिर्धारित नाम या #RRGGBB होना चाहिए: {key}","field.anchorGroup.label":"प्रदाता और मॉडल","field.anchorGroup.note":"इस बातचीत में इस्तेमाल हो रहे प्रदाता और मॉडल को दिखाता है।","field.subServiceGroup.label":"सदस्यता सेवा और मॉडल","field.subServiceGroup.note":"सदस्यता सेवा और वर्तमान मॉडल या प्लान को दिखाता है।","field.billingServiceGroup.label":"बिलिंग सेवा और मॉडल","field.billingServiceGroup.note":"बिलिंग सेवा और वर्तमान मॉडल को दिखाता है।","field.customText.label":"अपना पाठ","field.customText.note":"नोट या हस्ताक्षर के लिए अपना पाठ दिखाता है।","field.mainTime.label":"मुख्य समय","field.mainTime.note":"मुख्य समय क्षेत्र का समय दिखाता है; समय और तारीख में क्षेत्र बदलें।","field.worldTime.label":"विश्व समय","field.worldTime.note":"दूसरे समय क्षेत्र का समय दिखाता है।","field.sessionCost.label":"सत्र का खर्च","field.sessionCost.note":"उप-एजेंटों सहित इस सत्र का वास्तविक खर्च दिखाता है।","field.todaySpend.label":"आज का खर्च","field.todaySpend.note":"आज का कुल खर्च दिखाता है: वर्तमान प्रदाता खाता, बीजिंग समय के अनुसार। प्लगइन के रिकॉर्डिंग शुरू करने से पहले का उपयोग शामिल नहीं है।","field.last30dSpend.label":"पिछले 30 दिनों का खर्च","field.last30dSpend.note":"पिछले 30 दिनों का कुल खर्च दिखाता है। चौड़ी स्क्रीन पर एक अतिरिक्त कॉलम जुड़ता है, मोबाइल चौड़ाई में जगह नहीं लेता।","field.balance.note":"खाते की शेष राशि दिखाता है; कम शेष राशि लाल रंग में दिखाई जाती है।","field.period.label":"वर्तमान अवधि","field.period.note":"पीक/ऑफ़-पीक मूल्य वाले प्रदाताओं के लिए दिखाता है कि वर्तमान अवधि पीक है या ऑफ़-पीक।","field.countdown.label":"अगला मूल्य बदलाव","field.countdown.note":"अगले पीक/ऑफ़-पीक मूल्य बदलाव तक का समय दिखाता है।","field.expiry.label":"सदस्यता की समाप्ति","field.expiry.note":"प्रदाता के समाप्ति तारीख लौटाने पर दिखाया जाता है।","field.subWindow5h.label":"5 घंटे का कोटा","field.subWindow5h.note":"पिछले 5 घंटे के चलते रहने वाले कोटे में शेष मात्रा दिखाता है।","field.subWindowWeek.label":"साप्ताहिक कोटा","field.subWindowWeek.note":"शेष साप्ताहिक कोटा दिखाता है।","field.subWindowMonth.label":"मासिक कोटा","field.subWindowMonth.note":"शेष मासिक कोटा दिखाता है।","field.resetCountdown.label":"कोटा रीसेट","field.resetCountdown.note":"वर्तमान कोटा रीसेट होने तक शेष समय दिखाता है।","field.subBalance.label":"उपलब्ध शेष राशि या क्रेडिट","field.subBalance.note":"इस्तेमाल के हिसाब से भुगतान वाले खातों में उपलब्ध शेष राशि दिखाता है, या ऐसी सदस्यता में शेष क्रेडिट दिखाता है जिसका अवधि-आधारित कोटा दिखाई नहीं देता।","field.billingSpend.label":"मासिक उपयोग","field.billingSpend.note":"वर्तमान बिलिंग अवधि का वास्तविक उपयोग या खर्च दिखाता है।","field.budget.label":"बजट की स्थिति","field.budget.note":"प्रदाता के बजट का प्रतिशत बताने पर दिखाया जाता है।","field.freeQuota.label":"मुफ़्त कोटा","field.freeQuota.note":"प्रदाता के मुफ़्त कोटा देने पर शेष मात्रा और रीसेट समय दिखाता है।","field.nativeActivity.label":"सत्र के आँकड़े","field.nativeActivity.note":"Harness का मूल सत्र-आँकड़े बटन दिखाता है (बारी, चरण, आउटपुट गति)। विवरण देखने के लिए बटन पर क्लिक करें; यह केवल पूरे मोड में दिखाई देता है।","field.nativeUsage.label":"उपयोग","field.nativeUsage.note":"Harness का मूल उपयोग बटन दिखाता है (कुल टोकन, कैश हिट)। विवरण देखने के लिए बटन पर क्लिक करें; यह केवल पूरे मोड में दिखाई देता है।","field.turnsSteps.label":"बारी और चरण","field.turnsSteps.note":"इस सत्र की बारियाँ और चरण दिखाता है।","field.llmTime.label":"मॉडल समय","field.llmTime.note":"मॉडल के अनुमान लगाने का कुल समय दिखाता है।","field.toolTime.label":"टूल समय","field.toolTime.note":"टूल चलने का कुल समय दिखाता है।","field.avgTTFT.label":"पहले टोकन तक औसत समय","field.avgTTFT.note":"इस सत्र के मॉडल चरणों में पहले टोकन तक का औसत समय दिखाता है।","field.outputSpeed.label":"आउटपुट गति","field.outputSpeed.note":"इस सत्र के उपयोग रिपोर्ट करने वाले मॉडल चरणों की औसत आउटपुट गति (tok/s) दिखाता है।","field.cacheHit.note":"प्रॉम्प्ट कैश की हिट दर दिखाता है।","field.tokensIO.label":"इनपुट / आउटपुट टोकन","field.tokensIO.note":"इस सत्र के कुल इनपुट / आउटपुट टोकन दिखाता है।","field.contextUsage.label":"संदर्भ का उपयोग","field.contextUsage.note":"संदर्भ का उपयोग दिखाता है; घेरा जितना भरा होगा, लिखने की शेष जगह उतनी कम होगी।","ui.contextAria":"संदर्भ का {percent} इस्तेमाल हुआ","ui.contextUsed":"इस्तेमाल हुआ संदर्भ","ui.contextSystem":"सिस्टम प्रॉम्प्ट","ui.contextTools":"टूल की परिभाषाएँ","ui.contextMessages":"बातचीत के संदेश","ui.contextFigures":"~{used} / {window}","number.thousand":"{value}K","number.million":"{value}M","group.native":"मूल जानकारी","group.plugin":"प्लगइन की जानकारी","group.notice":"सूचनाएँ","group.native.desc":"DSH बार में पहले से मौजूद फ़ील्ड। ये मूल आँकड़ों की पंक्ति में हैं, जो केवल पूरे मोड में दिखाई देती है।","group.native.desc.pills":"Harness के दो मूल बटन। हर एक को अलग से दिखाया या छिपाया जा सकता है; विवरण के लिए बटन पर क्लिक करें। ये केवल पूरे मोड में दिखाई देते हैं।","group.plugin.desc":"इस प्लगइन के जोड़े हुए फ़ील्ड, जिसमें अपनाया गया संदर्भ घेरा भी है। ये मुख्य पंक्ति में हैं और दोनों मोड में दिखाई देते हैं।","section.identity.label":"प्रदाता और मॉडल","section.identity.desc":"भुगतान के किसी भी तरीके में दिखाता है कि इस बातचीत में कौन सी सेवा और मॉडल चल रहा है।","section.subscription.label":"सदस्यता: कोटे वाला मासिक प्लान","section.subscription.desc":"ChatGPT जैसे प्लान केवल नीचे के मद भरते हैं: कोटा अवधि, कोटा रीसेट, समाप्ति तारीख और उपलब्ध शेष राशि।","section.balance.label":"प्रीपेड शेष राशि: पहले रीचार्ज, फिर उपयोग के अनुसार कटौती","section.balance.desc":"ये प्रदाता केवल नीचे के मद भरते हैं: शेष राशि, सत्र का खर्च, वर्तमान अवधि और अगला मूल्य बदलाव।","section.billing.label":"बिल वाला उपयोग: पहले इस्तेमाल, फिर मासिक बिल","section.billing.desc":"ये प्रदाता केवल नीचे के मद भरते हैं: इस महीने का उपयोग, बजट और मुफ़्त कोटा।","section.common.label":"सामान्य मद","section.common.desc":"बिलिंग से अलग, किसी भी प्रदाता पर उपयोगी: अपना पाठ, घड़ियाँ और संदर्भ का उपयोग।","ui.listSeparator":", ","ui.sentenceEnd":"।","ui.fieldErrorPrefix":"“{label}”: ","ui.turnCount":"{count} बारी","ui.turnCountPlural":"{count} बारियाँ","ui.stepCount":"{count} चरण","ui.stepCountPlural":"{count} चरण","ui.mainTimeZone":"मुख्य समय क्षेत्र","ui.worldTimeZone":"विश्व समय क्षेत्र","ui.customTextTitle":"अपना पाठ","ui.customTextPlaceholder":"पाठ दर्ज करें (अधिकतम 64 अक्षर)","ui.searchPlaceholder":"नाम या विवरण से खोजें…","ui.searchFieldsLabel":"दिखाई देने वाली जानकारी खोजें","ui.searchResultCount":"{count} मिले","ui.enabledFieldsCount":"{count} चालू हैं","ui.noSearchResults":"कोई मेल खाती सेटिंग नहीं मिली","ui.mainTime":"मुख्य समय","ui.worldTime":"विश्व समय","ui.customText":"अपना पाठ","language.title":"भाषा","language.description":"DSH की भाषा अपनाएँ या इस ब्राउज़र में इस प्लगइन के लिए अलग भाषा चुनें।","language.auto":"DSH की भाषा अपनाएँ","language.saveFailed":"भाषा की पसंद सहेज नहीं सके। स्थानीय संग्रहण की अनुमति दें और फिर कोशिश करें।"},"id":{"meta.title":"Bilah Info Bawah","meta.description":"Menampilkan model aktif, saldo, dan biaya di bawah kotak pesan.","ui.requestTimedOut":"Waktu permintaan habis","ui.requestCanceled":"Permintaan dibatalkan","ui.couldNotParseResponse":"Respons tidak dapat diuraikan","ui.rpcFailed":"RPC gagal","ui.refreshFailed":"Penyegaran gagal","color.red":"Merah","color.green":"Hijau","color.blue":"Biru","color.purple":"Ungu","color.orange":"Jingga","color.neutral":"Netral","ui.pleaseTryAgainLater":"Coba lagi nanti","ui.restoreDefaultColor":"Pulihkan warna bawaan","ui.infoBarSettings":"Bilah Info","ui.settingsAreTemporarilyUnavailable":"Pengaturan sementara tidak tersedia","ui.loadingInfoBarSettings":"Memuat pengaturan…","ui.couldNotLoadInfoBar":"Pengaturan Bilah Info tidak dapat dimuat: ","ui.changesAppliedButCouldNot":"Diterapkan, tetapi tidak dapat disimpan secara lokal: ","ui.unknownReason":"Penyebab tidak diketahui","ui.couldNotSave":"{errorPrefix}Tidak dapat menyimpan: {value}","ui.color":"Warna \"{value}\": ","ui.hasAnInvalidColorEnter":"Warna \"{value}\" tidak valid. Masukkan #RRGGBB (misalnya #0044CC).","ui.defaultColorsRestored":"Warna bawaan dipulihkan","ui.defaultLabelsRestored":"Tampilan bawaan dipulihkan","ui.couldNotReset":"Tidak dapat mengatur ulang: {value}","ui.show":"Tampilkan {label}","ui.clickToHide":"Klik untuk menyembunyikan","ui.clickToShow":"Klik untuk menampilkan","ui.presetColor":"Warna prasetel {label}","ui.customColor":"Warna khusus {label}","ui.customColorOpenColorPicker":"Warna khusus (buka pemilih warna)","ui.customColorItem":"Khusus…","ui.colorSwatchLabel":"Warna {label}","ui.hexColor":"Warna heksadesimal {label}","ui.expand":"Perluas","ui.collapse":"Ciutkan","ui.saving":"Menyimpan…","ui.processing":"Memproses…","ui.visibleFields":"Informasi yang ditampilkan","ui.visibleFieldsDesc":"Sakelar tampilan dan warna setiap baris bilah ada di sini, dikelompokkan dan bisa dilipat.","ui.preview":"Pratinjau","ui.densityTitle":"Kepadatan","ui.densityDesc":"Kolom dan detail panel mengikuti pilihan ini","ui.densityHint":"Standar menampilkan akun, sesi, dan konteks; minimal hanya akun dan konteks.","ui.appearance":"Tampilan","ui.advancedDesc":"Teks khusus, bahasa, zona waktu, dan tombol native","ui.infoDetails":"Detail","ui.account":"Akun","ui.refresh":"Segarkan","ui.advanced":"Lanjutan","ui.colors":"Warna","ui.presetMinimal":"Minimal","ui.presetStandard":"Standar","ui.presetFull":"Lengkap","ui.percent":"Porsi","number.compactK":"rb","number.compactM":"jt","number.compactB":"M","number.compactWan":"rb","number.compactYi":"jt","ui.timeDateTitle":"Waktu dan tanggal","ui.timeDateDesc":"Zona waktu utama dan dunia.","ui.customTextSectionDesc":"Menampilkan satu baris teks khusus pada bilah info.","ui.resetConfirmTitle":"Atur ulang pengaturan Bilah Info","ui.resetConfirmDescFields":"Pulihkan semua pilihan tampilan ke bawaan. Warna khusus tidak berubah dan perubahan langsung diterapkan.","ui.resetConfirmDescColors":"Semua warna khusus akan dihapus dan warna bawaan dipulihkan. Sakelar bidang tidak berubah. Langsung diterapkan pada Bilah Info.","ui.resetConfirmAcknowledge":"Saya memahami pengaturan ulang ini tidak dapat dibatalkan","ui.resetConfirmCancel":"Batal","ui.resetConfirmConfirm":"Atur ulang","ui.resetLabels":"Pulihkan tampilan","ui.resetColors":"Pulihkan warna","ui.resetRowTitle":"Pulihkan bawaan","ui.resetRowDesc":"Pulihkan item tampilan atau warna ke bawaan.","ui.customTextCount":"{value}/64 karakter","ui.couldNotDisplayInfoBar":"Pengaturan Bilah Info tidak dapat ditampilkan: {value}","ui.dataAndBilling":"Data tagihan","ui.dataAndBillingDesc":"Ekspor atau hapus catatan penggunaan dan biaya yang disimpan plugin ini.","ui.exportBillingRecords":"Ekspor tagihan","ui.exportBillingRecordsDesc":"Ekspor catatan sebagai berkas CSV atau JSON.","ui.exportBillingCsv":"Ekspor CSV","ui.exportBillingJson":"Ekspor JSON","ui.clearBillingRecords":"Hapus tagihan","ui.clearBillingRecordsDesc":"Tindakan ini tidak dapat dibatalkan.","ui.clearBillingRecordsConfirm":"Hapus semua catatan tagihan plugin ini? Ekspor terlebih dahulu. Tindakan ini tidak dapat dibatalkan, tetapi pengaturan dan informasi masuk tidak berubah.","ui.exportedBillingRecords":"{count} catatan tagihan diekspor ({format})","ui.exportDownloadStarted":"Mengunduh {count} catatan tagihan ({format}).","ui.noBillingRecordsToExport":"Tidak ada catatan tagihan untuk diekspor.","ui.exportFailed":"Ekspor gagal: {value}","ui.exportIncomplete":"Sebagian catatan tagihan lama tidak dapat dibaca: {value}. Tidak ada yang diekspor; coba lagi nanti.","ui.clearFailed":"Catatan tagihan tidak dapat dihapus: {value}","ui.clearFailedWithoutDetails":"Catatan tagihan tidak dapat dihapus seluruhnya","ui.clearedBillingRecords":"{count} catatan tagihan dihapus","ui.clearCanceled":"Dibatalkan","ui.exportNotSupported":"Unduhan berkas tidak didukung di lingkungan ini.","ui.weekly":"Mingguan","ui.monthly":"Bulanan","ui.window":"Jendela","ui.quotaDisplayUsed":"Terpakai","ui.quotaDisplayRemaining":"Tersisa","ui.quotaDisplayModeTitle":"Persentase jendela langganan","ui.displayCurrencyTitle":"Mata uang tampilan","ui.displayCurrencyDesc":"Otomatis: setiap jumlah ditampilkan dalam mata uang penagihannya. Jika Anda memilih mata uang, jumlah akan dikonversi dengan kurs perkiraan bawaan (bukan kurs langsung); jumlah yang dikonversi ditandai dengan ~.","ui.displayCurrencyAuto":"Otomatis (mata uang penagihan)","ui.pricingCatalogTitle":"Katalog harga","ui.pricingCatalogVerified":"Terakhir diverifikasi {time}","ui.pricingCatalogBuiltin":"Harga bawaan diverifikasi pada {date}","ui.pricingCatalogStale":"Katalog harga terakhir diverifikasi {time}, sudah lebih dari 7 hari. Hanya sebagai referensi","ui.pricingCatalogHolidaysExpired":"Tabel hari libur hanya mencakup hingga {year}; hari libur pada hari kerja tahun itu dapat ditagih dengan tarif puncak","ui.quotaDisplayModeDesc":"Tampilkan kuota langganan sebagai tersisa atau terpakai. Peringatan kuota rendah selalu muncul saat sisa kurang dari 20%.","ui.windowUsedRemaining":"Jendela {label}: terpakai {usedPercent}% (tersisa {value}%)","ui.windowUsedRemainingResets":"Jendela {label}: terpakai {usedPercent}% (tersisa {value}%) · Diatur ulang {value4}","ui.minimax":"MiniMax","ui.supportsImageInput":"Mendukung masukan gambar.","ui.vision":"Visi","ui.unknown":"Tidak diketahui","ui.unknownModel":"Model tidak diketahui","ui.modelSelectionPending":"Membaca model aktif","ui.modelCapabilityPending":"Memeriksa dukungan masukan gambar","ui.pluginVersion":"\nVersi plugin: {current}","ui.provider":"Penyedia: {provLabel} {modelLabel}\n","ui.pricingPeakOffPeakBeijing":"Harga: jam sibuk/sepi (waktu Beijing; hari kerja 09:00-12:00 dan 14:00-18:00 sibuk; akhir pekan dan hari libur nasional Tiongkok sepi)","ui.pricingFixed":"Harga: tetap","ui.pricingNotListedUsingDefaults":"Harga: belum tercantum; biaya tidak dihitung","ui.zhipu":"Zhipu","ui.xiaomiMiMo":"Xiaomi MiMo","ui.commandCode":"Command Code","ui.qwenTokenPlan":"Qwen Token Plan","ui.kimiCoding":"Kimi Coding","ui.subscription":"Langganan","ui.noSubscriptionFound":"Akun ini tidak memiliki kuota langganan {serviceName} yang dapat dibaca. Pastikan langganan sudah dibeli dan aktif.","ui.cloudBilling":"Tagihan cloud","ui.plan":"\nPaket: {plan}","ui.expiresLocalTime":"\nKedaluwarsa: {value} (waktu lokal)","ui.subscriptionServiceModel":"Layanan langganan: {serviceName}\nModel: {rawModelLabel}{planLine}{expiryLine}{versionLine}","ui.balanceLookupIsNotYet":"Saldo penyedia ini belum tersedia.","ui.notSupported":"Tidak didukung","ui.accountDataUnavailable":"Tidak ada data akun publik","ui.accountDataUnavailableDetail":"Penyedia ini mendukung pengenalan model dan pencatatan penggunaan lokal, tetapi tidak memiliki layanan saldo atau kuota publik yang dapat dibaca plugin dengan aman.","ui.notConfigured":"Belum dikonfigurasi: ","ui.notConfiguredConfigureItIn":"{credName} belum dikonfigurasi. Atur di Pengaturan → Model.","ui.notConfiguredSettingsModels":"{credName} belum dikonfigurasi. Tambahkan di Pengaturan → Model.","ui.accountSignedOut":"Akun belum masuk","ui.accountSignedOutHow":"Masuk ke akun DeepSeek melalui Pengaturan DSH → Akun untuk menampilkan saldo di sini.","ui.balance":"Saldo: {symbol}{value}","ui.balanceDetailToppedUp":"Saldo isi ulang: {symbol}{value}","ui.balanceDetailGranted":"Saldo bonus: {symbol}{value}","ui.balance.pushBalanceGroups":"Saldo","ui.low":"Rendah","ui.balanceIsTemporarilyUnavailableShowing":"Saldo sementara tidak tersedia. Menampilkan data terakhir dan mencoba lagi secara otomatis.","ui.couldNotLoadBalanceCheck":"Saldo tidak dapat dimuat. Periksa koneksi dan kunci API.","ui.balanceUnavailable":"Saldo tidak tersedia","ui.beijingTime":"Waktu Beijing: ","ui.peakPrice":"Harga jam sibuk","ui.offPeakPrice":"Harga jam sepi","ui.input":": masukan ¥","ui.mCachedInput":"/M · masukan tersimpan ¥","ui.mOutput":"/M · keluaran ¥","ui.beijingTimeSwitchesTo":"Waktu Beijing: {atLabel} beralih ke ","ui.until":"Hingga ","ui.offPeak":"jam sepi","ui.peak":"jam sibuk","ui.today":"Hari ini {symbol}{value}","ui.lastDays":"30 hari terakhir {symbol}{value}","ui.allTime":"Sepanjang waktu {symbol}{value}","ui.sessionIncludingSubagents":"Sesi {costTxt} (termasuk subagen){value}","ui.session":"Sesi","ui.thisChat":"Chat ini","ui.sessionCostSince":"Dihitung sejak {time}; pemakaian sebelum plugin diaktifkan tidak termasuk.","ui.spendIsTemporarilyUnavailableChat":"Biaya sementara tidak tersedia. Percakapan tidak terpengaruh.","ui.spendUnavailable":"Biaya tidak tersedia","ui.noSignInCredentialsFound":"Informasi masuk {serviceName} tidak ditemukan. Otorisasi ulang.","ui.credentialsHaveExpiredPleaseReauthorize":"Informasi masuk {serviceName} kedaluwarsa. Otorisasi ulang.","ui.deniedAccessReauthorizeOrTry":"{serviceName} menolak akses. Otorisasi ulang atau coba lagi nanti.","ui.rateLimitReachedPleaseTry":"Batas permintaan {serviceName} tercapai. Coba lagi nanti.","ui.timedOutCheckYourConnection":"Waktu permintaan {serviceName} habis. Periksa koneksi dan coba lagi.","ui.returnedAnUnrecognizedResponsePlease":"Format respons {serviceName} tidak dikenali. Coba lagi nanti.","ui.isTemporarilyUnavailableCheckYour":"{serviceName} sementara tidak tersedia. Periksa koneksi dan coba lagi.","ui.subscriptionExpiresLocalTime":"Langganan kedaluwarsa: {value} (waktu lokal)","ui.expires":"Kedaluwarsa","ui.subscriptionSource":"Sumber langganan: {value} (","ui.prepaidBalance":"Saldo tersedia","ui.billingPrepaidBalance":"Saldo prabayar: {value}","ui.availableBalanceLabel":"Saldo tersedia","ui.remainingCredits":"Kredit tersisa","ui.availableBalance":"Saldo tersedia: {balTxt}","ui.availableCredits":"Kredit tersisa: {value}","ui.tokenPassRemaining":"Token Pass tersisa: {value}","ui.subscriptionSource.titleLines":"Sumber langganan: {value}","ui.windowRemainingUsed":"Jendela {label}: tersisa {value}% (terpakai {usedPercent}%)","ui.resetsResetsIn":" · Diatur ulang {value} · Diatur ulang dalam {value2}","ui.windowRemainingUsedResets":"Jendela {label}: tersisa {value}% (terpakai {usedPercent}%) · Diatur ulang {value4}","ui.resetsIn":"Diatur ulang dalam","ui.configureItInSettingsModels":". Atur di Pengaturan → Model.","ui.deniedAccessTheTokenMay":"{serviceName} menolak akses: token mungkin tidak memiliki izin baca tagihan.","ui.billingIsTemporarilyUnavailableCheck":"Tagihan {serviceName} sementara tidak tersedia. Periksa koneksi dan izin, lalu coba lagi.","ui.billingSource":"Sumber tagihan: {value}","ui.thisMonthSSpend":"Biaya bulan ini: {symbol}{value}","ui.budgetUsed":"Anggaran terpakai: {value}%","ui.dailyFreeQuotaRemaining":"Kuota gratis harian tersisa: {value}","ui.thisMonth":"Bulan ini","ui.thisMonthSUsage":"Penggunaan bulan ini","ui.budget":"Anggaran","ui.free":"Gratis","ui.resetsIn.pushBillingGroups":"{value} · Diatur ulang dalam {value2}","ui.billingServiceModel":"Layanan tagihan: {serviceName}\nModel: {modelLabel}{versionLine}","ui.pricing":"Harga","ui.spend":"Biaya","ui.mode":"Mode","ui.subscriptionQuota":"Kuota langganan","ui.billing":"Tagihan","ui.temporarilyUnavailableKeepingTheLast":": sementara tidak tersedia. Data terakhir dipertahankan dan dicoba lagi secara otomatis.","ui.spendJournalSavedButThe":"Jurnal biaya disimpan, tetapi buku catatan belum diperbarui: ","ui.thisSpendRecordWasNot":"Catatan biaya ini belum disimpan dan tidak masuk total: ","ui.ledgerUpdatePending":"Pembaruan buku catatan tertunda","ui.spendNotSaved":"Biaya belum disimpan","ui.versionAndUpdateTitle":"Versi dan pembaruan","ui.versionAndUpdateDesc":"Pembaruan hanya mengganti berkas plugin; catatan tagihan dan pengaturan tetap utuh.","ui.versionUnavailable":"DSH yang sedang berjalan belum memuat versi plugin ini. Mulai ulang DSH agar versi aktif, mode pembaruan, dan tombol pemeriksaan muncul.","ui.versionRunning":"Versi aktif {version}","ui.versionLatest":"Versi terbaru {version}","ui.versionLastCheck":"Terakhir diperiksa {time}","ui.versionUnknown":"Tidak diketahui","ui.timeJustNow":"baru saja","ui.timeMinutesAgo":"{n} menit lalu","ui.timeHoursAgo":"{n} jam lalu","ui.timeDaysAgo":"{n} hari lalu","ui.autoUpdateTitle":"Metode pembaruan","ui.updateModeAutoDesc":"Memeriksa dan memasang saat DSH mulai. Saat digunakan, pemeriksaan manual meminta konfirmasi sebelum memasang.","ui.updateModeManualDesc":"Tidak memasang saat mulai. Saat digunakan, pemeriksaan manual meminta konfirmasi sebelum memasang.","ui.updateModeAuto":"Pembaruan otomatis","ui.updateModeManual":"Pembaruan manual","ui.updateConfirm":"Versi {version} tersedia. Perbarui plugin sekarang? Mulai ulang DSH untuk menerapkan.","ui.updateConfirmTitle":"Pasang versi baru?","ui.updateConfirmAcknowledge":"Saya memahami catatan di atas","ui.updateConfirmCancel":"Batal","ui.updateConfirmConfirm":"Konfirmasi","ui.updateCheckNow":"Periksa sekarang","ui.updateChecking":"Memeriksa…","ui.updateInstallNow":"Perbarui ke {version}","ui.updateInstalling":"Memperbarui ke {version}…","ui.updateAvailableNow":"Versi {version} siap; Anda dapat memperbarui sekarang.","ui.updateRollbackFailed":"Pemulihan gagal karena tidak ada cadangan yang dapat digunakan. Hapus lalu pasang ulang melalui halaman plugin.","ui.updateHostOutdated":"Tindakan tidak dijalankan karena DSH masih menggunakan logika pembaruan lama. Mulai ulang DSH agar tombol berfungsi.","ui.updateUpToDate":"Sudah terbaru.","ui.updateDisabled":"Pembaruan otomatis tidak tersedia di sini","ui.updateDisabledWhy":"Pembaruan otomatis memerlukan pemasangan di direktori plugin DSH. Salinan ini berasal dari kode sumber atau tautan; gunakan perintah pembaruan semula.","ui.updatePendingRestart":"Diperbarui ke {version}. Mulai ulang DSH untuk mengaktifkan.","ui.updateFailed":"Pembaruan terakhir gagal","ui.updateFallbackWhy":"Jika versi baru bermasalah, Anda dapat kembali ke versi sebelumnya.","ui.updateHoldWhy":"Versi ini Anda tunda sehingga tidak dipasang secara otomatis.","ui.updateErrorIncompleteDownload":"Unduhan tidak lengkap karena koneksi terputus. Pembaruan dibatalkan dan versi yang terpasang tidak berubah.","ui.updateErrorIntegrityMismatch":"Paket pembaruan gagal pemeriksaan keamanan. Pembaruan dibatalkan dan versi yang terpasang tidak berubah.","ui.updateErrorDownloadFailed":"Server pembaruan tidak dapat dihubungi. Coba lagi nanti.","ui.updateErrorTooLarge":"Paket pembaruan terlalu besar sehingga dibatalkan.","ui.updateErrorPayloadMismatch":"Paket pembaruan tidak cocok dengan nomor versinya sehingga dibatalkan.","ui.updateErrorPayloadUnsafe":"Paket pembaruan berisi jalur berkas tidak terduga sehingga dibatalkan.","ui.updateErrorCheckFailed":"Pemeriksaan versi gagal, mungkin karena masalah jaringan.","ui.updateErrorUnknown":"Pembaruan gagal. Rincian ada di log pembaruan.","ui.updateRollback":"Kembali ke versi sebelumnya","ui.updateRolledBack":"Dipulihkan ke versi sebelumnya {version}.","ui.updateDowngradePending":"Versi di disk {version} lebih lama daripada versi yang berjalan {running}. Mulai ulang DSH untuk kembali ke {version}.","ui.updateHeld":"Versi {version} ditunda dan tidak akan dipasang secara otomatis.","ui.updateAllowHeld":"Izinkan pembaruan ke {version}","ui.updateRestartBadge":"Mulai ulang untuk menerapkan","ui.updateFailedBadge":"Pembaruan gagal","ui.whatsNewMany":"{count} fitur baru","ui.whatsNewDismiss":"Tutup","ui.whatsNewRecord":"Riwayat pembaruan","ui.whatsNewPending":"Baru di {version}","ui.whatsNewFullLog":"Log lengkap di GitHub","ui.credentialsTitle":"Informasi masuk kuota","ui.credentialCardCrashed":"Bagian informasi masuk kuota gagal ditampilkan. Pengaturan lain tidak terpengaruh; muat ulang halaman atau mulai ulang DSH untuk memulihkan.","ui.credentialGuide":"Hanya penyedia yang memerlukan kredensial kuota tambahan yang muncul di sini; ikat kunci model di Pengaturan DSH → Model.","ui.credentialSummaryBound":"{count} penyedia terikat ({names})","ui.credentialSummaryNone":"Tidak ada kredensial kuota yang terikat","ui.credentialOthers":"Penyedia lain ({count})","ui.credentialBoundGroup":"Terikat ({count})","ui.credentialNoneBound":"Tidak ada penyedia terikat yang terdeteksi; buka 「Penyedia lain」 untuk menambahkan kredensial.","ui.quotaCredentialSetupTitle":"Isi {credential} untuk {serviceName} di Pengaturan plugin → Informasi masuk kuota; kuota diperbarui otomatis setelah disimpan","ui.quotaCredentialSetupText":"Penyedia ini memerlukan informasi masuk kuota khusus: {credential}. Buka Pengaturan plugin → Informasi masuk kuota dan isi untuk menampilkan kuota","ui.credentialsDesc":"Penyedia yang memerlukan informasi masuk hanya-baca tersendiri diisi di sini; nilai disimpan ke informasi masuk DSH (.credentials.yaml lokal, mode 0600), bukan ke pengaturan plugin.","ui.credentialAlibabaIdLabel":"Alibaba Cloud AccessKey ID","ui.credentialAlibabaIdHint":"AccessKey ID akun Alibaba Cloud atau pengguna RAM, dipakai untuk memeriksa kuota Token Plan.","ui.credentialAlibabaSecretLabel":"Alibaba Cloud AccessKey Secret","ui.credentialAlibabaHint":"Pengguna RAM memerlukan AliyunTokenPlanReadOnlyAccess dan AliyunBSSReadOnlyAccess, serta izin paket langganan yang ditetapkan di Manajemen Akun konsol Bailian; persentase bulanan paket individu juga memerlukan modelstudio:GenerateCLIAccessToken. Kunci paket inferensi (sk-sp-…) tidak dapat membaca kuota.","ui.credentialKimiKeyLabel":"Kimi API Key","ui.credentialKimiHint":"KIMI_API_KEY, hanya untuk memeriksa kuota Kimi For Coding; masuk ke model Kimi tetap di Pengaturan DSH → Model.","ui.credentialKimiLoginReused":"Menggunakan login DSH (tanpa kunci)","ui.credentialGenericLabel":"{provider} · {ref}","ui.credentialGenericHint":"Kunci penyedia. Biarkan kosong untuk tetap memakai kunci dengan nama yang sama di Pengaturan DSH.","ui.credentialConfigured":"Dikonfigurasi ({source})","ui.credentialNotConfigured":"Belum dikonfigurasi","ui.credentialSourceFile":"berkas informasi masuk lokal","ui.credentialSourceEnv":"variabel lingkungan","ui.credentialSourceOther":"sumber lain","ui.credentialSourceProjectEnv":"berkas .env proyek","ui.credentialSourceUserEnv":"berkas .env pengguna","ui.credentialPlaceholder":"Tempel lalu tekan simpan","ui.credentialSave":"Simpan","ui.credentialClear":"Hapus","ui.credentialSaved":"Tersimpan. Bilah info akan segera diperbarui.","ui.credentialCleared":"Dihapus","ui.credentialInvalidValue":"Format tidak valid: jangan sertakan spasi atau jeda baris.","ui.credentialWriteFailed":"Gagal menyimpan. Coba lagi nanti.","ui.credentialWriteUnsupported":"Host ini tidak dapat menyimpan informasi masuk di sini; atur variabel lingkungan dengan nama yang sama.","ui.credentialStorageHint":"Informasi masuk hanya ditulis ke penyimpanan informasi masuk DSH (berkas lokal .credentials.yaml, izin 0600). Pengaturan plugin tidak diubah dan nilai tersimpan tidak pernah ditampilkan lagi.","ui.credentialFootnote":"Kunci penyedia saldo dan tagihan cloud diatur di Pengaturan DSH → Model dan plugin ini memakainya langsung; penyedia yang membaca login lokal (Codex dan sejenisnya) juga tidak perlu diisi di sini.","ui.tools":"Alat","ui.avgTTFT":"Rata-rata TTFT","ui.cacheHit":"Cache cocok","ui.cacheHitScope":"Berdasarkan token: {hit} cocok / {miss} tidak cocok ({percent}% cocok).\nCakupan: hanya agen utama sesi ini, tanpa subagen.","ui.tokenScope":"Masukan/keluaran hanya menghitung agen utama sesi ini (tanpa subagen); biaya sesi mencakup subagen.","ui.spendPartlyUnpriced":"Sebagian panggilan belum memiliki harga tercantum (harga model lain tidak digunakan); biaya sebenarnya lebih tinggi dari yang ditampilkan.","ui.input.BottomInfoBar":"Masukan","ui.output":"Keluaran","ui.savingView":"Menyimpan tampilan…","ui.clickToSwitchFullCompact":"Klik untuk beralih antara tampilan lengkap/ringkas","ui.pressEnterOrSpaceFor":"Tekan Enter atau Spasi untuk tampilan ringkas.","ui.pressEnterOrSpaceFor.BottomInfoBar":"Tekan Enter atau Spasi untuk tampilan lengkap.","host.hour":"5 jam","host.unknownProvider":"Penyedia tidak diketahui","error.subscription.request-failed":"Permintaan kuota langganan gagal secara tidak terduga","host.settingsFileCouldNotBe":"Berkas pengaturan tidak dapat disimpan","error.settings.save-failed":"settings.json tidak dapat disimpan: {value}","error.balance.credentials":"Informasi masuk tidak dapat dibaca","error.balance.not-configured":"Belum dikonfigurasi: {credential}","error.balance.account-signed-out":"Akun bawaan belum masuk","error.balance.account-unavailable":"Host ini tidak memiliki layanan akun bawaan","error.balance.account-request-failed":"Saldo akun bawaan tidak dapat diambil","error.request.http":"Permintaan gagal: HTTP {status}.","error.request.parse":"Format respons tidak terduga","error.subscription.not-connected":"Langganan ChatGPT belum terhubung: informasi masuk tidak ditemukan di ~/.codex/auth.json. Pasang dsh-chatgpt-sub lalu masuk.","error.subscription.credentials-missing":"Informasi masuk langganan ChatGPT tidak memiliki id_token. Pasang dsh-chatgpt-sub dan otorisasi ulang.","error.subscription.app-auth-denied":"ChatGPT menolak akses ke pemeriksaan kuota. Otorisasi ulang di halaman akun aplikasi DSH.","error.subscription.app-auth-expired":"Otorisasi ChatGPT sudah kedaluwarsa. Otorisasi ulang di halaman akun aplikasi DSH.","error.subscription.app-auth-network":"Tidak dapat menghubungi layanan kuota ChatGPT. Periksa jaringan lalu coba lagi.","error.subscription.app-auth-not-signed-in":"ChatGPT belum masuk. Otorisasi di halaman akun aplikasi DSH, lalu segarkan.","error.subscription.app-auth-rate-limited":"Pemeriksaan kuota ChatGPT terlalu sering. Coba lagi sebentar lagi.","error.subscription.app-auth-unavailable":"Layanan kuota ChatGPT tidak mengembalikan data yang bisa dipakai. Coba lagi sebentar lagi.","error.subscription.app-auth-unsupported":"Versi DSH ini tidak bisa memeriksa kuota ChatGPT. Perbarui aplikasi DSH.","error.subscription.opencode-not-configured":"OpenCode Go belum dikonfigurasi. Atur OPENCODE_GO_API_KEY atau gunakan opencode auth.json.","error.subscription.commandcode-not-configured":"Command Code belum dikonfigurasi. Atur COMMAND_CODE_API_KEY, CMD_API_KEY, atau masuk melalui CLI Command Code.","error.subscription.commandcode-auth-failed":"Informasi masuk Command Code ditolak. Masuk kembali atau perbarui kunci API.","error.subscription.commandcode-unrecognized":"Format kuota Command Code tidak dikenali; data sebelumnya dipertahankan.","error.subscription.openkodo-not-configured":"OpenKodo belum dikonfigurasi. Atur OPENKODO_API_KEY di Pengaturan DSH → Model.","error.subscription.openkodo-auth-failed":"Kunci API OpenKodo sudah tidak valid. Perbarui kunci tersebut.","error.subscription.openkodo-unrecognized":"OpenKodo mengembalikan format kuota yang tidak dikenali (API mungkin berubah). Data terakhir dipertahankan.","error.subscription.openkodo-no-plan":"Akun OpenKodo ini tidak memiliki paket aktif, jadi tidak ada jendela kuota untuk ditampilkan.","error.subscription.volcengine-not-configured":"AK/SK Volcengine Ark belum dikonfigurasi. Tambahkan VOLC_ACCESS_KEY / VOLC_SECRET_KEY di Kredensial kuota pada pengaturan plugin.","error.subscription.volcengine-auth-failed":"AK/SK Volcengine Ark tidak valid atau tanpa akses baca-saja. Periksa AccessKey dan berikan ArkReadOnlyAccess.","error.subscription.volcengine-unrecognized":"Volcengine Ark mengembalikan format kuota yang tidak dikenal (API mungkin berubah). Data terakhir dipertahankan.","error.subscription.volcengine-no-plan":"Akun Volcengine Ark ini tidak memiliki Agent Plan / Coding Plan aktif, jadi tidak ada jendela kuota untuk ditampilkan.","ui.credentialVolcengineIdLabel":"AccessKey ID Volcengine","ui.credentialVolcengineIdHint":"AccessKey ID akun Volcengine atau sub-pengguna IAM, dipakai untuk menanyakan kuota paket Ark.","ui.credentialVolcengineSecretLabel":"AccessKey Secret Volcengine","ui.credentialVolcengineHint":"Sub-pengguna memerlukan kebijakan ArkReadOnlyAccess. Kunci inferensi paket tidak dapat membaca kuota; API kontrol memerlukan tanda tangan AK/SK.","error.subscription.clinepass-not-configured":"ClinePass belum dikonfigurasi. Atur CLINE_API_KEY di Pengaturan DSH → Model.","error.subscription.clinepass-auth-failed":"Kunci API ClinePass tidak valid. Perbarui kunci tersebut.","error.subscription.clinepass-unrecognized":"ClinePass mengembalikan format kuota yang tidak dikenal (API mungkin berubah). Data terakhir dipertahankan.","error.subscription.clinepass-no-plan":"Akun ClinePass ini tidak memiliki paket aktif, jadi tidak ada jendela kuota untuk ditampilkan.","error.subscription.stepfun-plan-not-configured":"StepFun Step Plan belum dikonfigurasi. Atur STEP_PLAN_API_KEY di Pengaturan DSH → Model.","error.subscription.stepfun-plan-auth-failed":"Kunci API StepFun Step Plan tidak valid. Perbarui kunci tersebut.","error.subscription.stepfun-plan-unrecognized":"StepFun Step Plan mengembalikan format kuota yang tidak dikenal (API mungkin berubah). Data terakhir dipertahankan.","error.subscription.stepfun-plan-no-plan":"Akun StepFun ini tidak memiliki Step Plan aktif, jadi tidak ada jendela kuota untuk ditampilkan.","error.subscription.provider-no-key":"{provider} belum dikonfigurasi. Silakan atur {credential}.","error.subscription.provider-auth":"Kredensial {provider} tidak valid atau tidak ada izin. Periksa {credential}.","error.subscription.provider-unrecognized":"{provider} mengembalikan format kuota yang tidak dikenali (API mungkin berubah). Data terakhir dipertahankan.","error.subscription.provider-no-plan":"Akun {provider} ini tidak memiliki paket aktif, jadi tidak ada jendela kuota untuk ditampilkan.","ui.credentialZenmuxLabel":"Kunci API Manajemen ZenMux","ui.credentialZenmuxHint":"Management API Key yang dibuat di Konsol ZenMux untuk membaca kuota langganan. Kunci inferensi biasa tidak dapat membacanya.","ui.credentialGatewayUrlLabel":"URL situs gateway","ui.credentialGatewayUrlHint":"URL situs New API / One API / Sub2API Anda, mis. https://www.packyapi.com (tanpa /v1).","ui.credentialGatewayKeyLabel":"API Key gateway","ui.credentialGatewayHint":"Kunci API situs tersebut. Kunci hanya dikirim ke URL di atas untuk membaca kuota, tidak pernah disimpan atau dikirim ke tempat lain.","error.subscription.tencent-not-configured":"SecretId/SecretKey Tencent Cloud belum dikonfigurasi. Atur TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY di Kredensial kuota pada pengaturan plugin.","error.subscription.tencent-auth-failed":"SecretId/SecretKey Tencent Cloud tidak valid atau tidak memiliki akses hanya-baca. Periksa kunci dan berikan izin hanya-baca TokenHub.","error.subscription.tencent-unrecognized":"Tencent Token Plan mengembalikan format kuota yang tidak dikenali (API mungkin berubah); data terakhir dipertahankan.","error.subscription.tencent-no-plan":"Akun Tencent Cloud ini tidak memiliki paket personal Token Plan aktif, jadi tidak ada jendela kuota untuk ditampilkan.","ui.credentialTencentIdLabel":"SecretId Tencent Cloud","ui.credentialTencentIdHint":"SecretId akun atau sub-pengguna Tencent Cloud Anda, digunakan untuk menanyakan kuota paket personal Token Plan.","ui.credentialTencentSecretLabel":"SecretKey Tencent Cloud","ui.credentialTencentHint":"Sub-pengguna memerlukan izin hanya-baca TokenHub. Kunci inferensi paket tidak dapat membaca kuota; API bidang kontrol memerlukan tanda tangan SecretId/SecretKey.","host.zhipu":"Zhipu {mapped}","host.zhipu.parseZaiQuota":"Zhipu {value}{value2}","error.subscription.zhipu-not-configured":"Kunci API Zhipu belum dikonfigurasi. Atur ZAI_API_KEY atau ZAI_CODING_CN_API_KEY.","error.subscription.zhipu-auth-failed":"Autentikasi API Zhipu gagal: kunci kedaluwarsa atau tidak valid.","error.subscription.zhipu-unrecognized":"Format kuota Zhipu tidak dikenali (API mungkin berubah); data terakhir dipertahankan.","error.request.failed":"Permintaan gagal: {value} {msg}.","error.subscription.xiaomi-not-configured":"Informasi masuk Xiaomi MiMo Token Plan belum dikonfigurasi: {credName} atau XIAOMI_API_KEY.","error.subscription.xiaomi-http":"Permintaan gagal: HTTP {value}.","error.subscription.minimax-not-configured":"MiniMax belum dikonfigurasi. Atur MINIMAX_API_KEY atau MINIMAX_CN_API_KEY. Token Plan memerlukan Subscription Key; kunci API bayar sesuai pemakaian ditolak server.","error.subscription.minimax-auth-failed":"MiniMax menolak kunci API: Token Plan memerlukan Subscription Key dari halaman langganan Token Plan. Kunci bayar sesuai pemakaian ditolak (status_code=1004 / HTTP 401).","error.subscription.minimax-unrecognized":"Format kuota MiniMax tidak dikenali (API mungkin berubah); data terakhir dipertahankan.","error.subscription.alibaba-not-configured":"AccessKey Alibaba Cloud belum diatur. Atur ALIBABA_CLOUD_ACCESS_KEY_ID dan ALIBABA_CLOUD_ACCESS_KEY_SECRET untuk memeriksa kuota Token Plan.","error.subscription.alibaba-auth-failed":"Alibaba Cloud menolak AccessKey saat ini. Pastikan AccessKey milik akun Token Plan, memiliki AliyunTokenPlanReadOnlyAccess dan AliyunBSSReadOnlyAccess, serta diberi izin paket langganan di Manajemen Akun konsol Bailian; persentase bulanan paket individu juga memerlukan modelstudio:GenerateCLIAccessToken.","error.subscription.alibaba-no-subscription":"Tidak ada langganan Token Plan yang dapat dibaca di akun Alibaba Cloud ini. Kuota paket individu harus dibeli dan aktif di akun tempat AccessKey ini berada.","error.subscription.alibaba-unrecognized":"Alibaba Cloud mengembalikan data Token Plan yang tidak dikenali; cuplikan kuota terakhir yang berhasil tetap disimpan.","error.subscription.kimi-not-configured":"Kredensial Kimi Coding Plan belum diatur. Atur KIMI_CODING_API_KEY atau MOONSHOT_API_KEY.","error.subscription.kimi-auth-failed":"Kimi menolak kunci API saat ini. Pastikan kunci ini adalah kunci khusus langganan Kimi For Coding.","error.subscription.kimi-unrecognized":"Kimi mengembalikan data kuota yang tidak dikenali; cuplikan kuota terakhir yang berhasil tetap disimpan.","error.billing.together-not-configured":"Belum dikonfigurasi: TOGETHER_API_KEY","host.actualMonthlyBillFromThe":"Tagihan bulanan sebenarnya dari Together Usage API","error.billing.fireworks-not-configured":"Belum dikonfigurasi: FIREWORKS_API_KEY","error.billing.fireworks-account":"Akun tidak dapat dibaca (account_id tidak ada)","host.actualBillForThisPeriod":"Tagihan sebenarnya periode ini (Fireworks Billing Summary)","host.actualUsageForThisPeriod":"Penggunaan sebenarnya periode ini (cadangan billingUsage; tanpa jumlah biaya)","error.billing.aws-not-configured":"Kredensial AWS belum dikonfigurasi (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY)","error.billing.aws-http":"Permintaan gagal: HTTP {status}. Token mungkin tidak memiliki izin ce:GetCostAndUsage","host.actualMonthlyBillFromAWS":"Tagihan bulanan sebenarnya dari AWS Cost Explorer (terlambat sekitar 24 jam)","error.billing.cloudflare-not-configured":"CLOUDFLARE_API_KEY belum dikonfigurasi (memerlukan token tingkat akun dengan izin baca Billing)","error.billing.cloudflare-account":"Belum dikonfigurasi: CLOUDFLARE_ACCOUNT_ID","error.billing.cloudflare-http":"Permintaan gagal: HTTP {status}. Token memerlukan izin baca Billing","host.actualMonthlyUsageFromThe":"Penggunaan bulanan sebenarnya dari Cloudflare Billable Usage API (Alpha)","error.billing.huggingface-not-configured":"HF_TOKEN belum dikonfigurasi (token terperinci memerlukan izin baca Billing)","host.actualMonthlyBillFromHF":"Tagihan bulanan sebenarnya dari Hugging Face Billing API","error.billing.openai-not-configured":"OPENAI_ADMIN_KEY belum dikonfigurasi (pengeluaran bulanan OpenAI hanya bisa dibaca dengan Admin API key)","host.actualMonthlyBillFromOpenAI":"Pengeluaran sebenarnya bulan ini dari OpenAI Costs API","ui.credentialOpenaiAdminLabel":"OpenAI Admin API key","ui.credentialOpenaiAdminHint":"Admin key (sk-admin-…) yang dibuat di Organization settings → Admin keys pada platform OpenAI. Dipakai untuk membaca pengeluaran bulan ini; API key biasa tidak bisa.","error.billing.anthropic-not-configured":"ANTHROPIC_ADMIN_KEY belum dikonfigurasi (pengeluaran bulanan Anthropic hanya bisa dibaca dengan Admin API key)","error.billing.xai-not-configured":"XAI_MANAGEMENT_KEY belum dikonfigurasi (saldo dan tagihan xAI hanya bisa dibaca dengan Management key)","error.billing.baseten-not-configured":"Belum dikonfigurasi: BASETEN_API_KEY","error.billing.qiniu-not-configured":"Belum dikonfigurasi: QINIU_API_KEY","host.actualMonthlyBillFromAnthropic":"Pengeluaran bulan ini dari laporan biaya Anthropic. Dihitung per hari UTC, dan hari ini baru ditambahkan setelah harinya berakhir","host.xaiInvoiceAndPrepaid":"Jumlah yang harus dibayar untuk periode tagihan saat ini, dari pratinjau tagihan xAI","host.actualMonthlyBillFromBaseten":"Pengeluaran Model APIs bulan ini dari ringkasan penggunaan Baseten","host.actualMonthlyBillFromQiniu":"Pengeluaran bulan ini di Qiniu untuk key ini, dengan harga daftar sebelum dipotong paket sumber daya","ui.credentialAnthropicAdminLabel":"Anthropic Admin API key","ui.credentialAnthropicAdminHint":"Admin key (sk-ant-admin01-…) yang dibuat di Organization settings pada Claude Console. Dipakai untuk membaca pengeluaran bulan ini; key biasa dan key workspace tidak bisa. Akun pribadi harus membuat organisasi dulu.","ui.credentialXaiManagementLabel":"xAI Management key","ui.credentialXaiManagementHint":"Management key yang dibuat di Settings → Management Keys pada Grok Console. Dipakai untuk membaca saldo prabayar dan tagihan periode ini; key inferensi biasa tidak bisa.","ui.credentialQoderPatLabel":"Token akses pribadi Qoder","ui.credentialQoderPatHint":"Personal Access Token dari pengaturan akun Qoder. Token internasional dan Tiongkok tidak bisa ditukar. Key inferensi biasa tidak bisa membaca pemakaian paket.","ui.credentialQoderCnPatLabel":"Token akses pribadi Qoder CN","ui.credentialQoderCnPatHint":"Personal Access Token akun Qoder Tiongkok. Hanya dikirim ke openapi.qoder.com.cn dan tidak dicampur dengan token internasional.","ui.credentialXfyunCliLabel":"Token CLI iFlytek","ui.credentialXfyunCliHint":"Token login CLI resmi iFlytek Astron. Dipakai untuk membaca saldo akun. Key inferensi MaaS tidak bisa.","ui.billingCredentialSetupTitle":"Isi {credential} milik {serviceName} di Pengaturan plugin → Informasi masuk kuota; pengeluaran bulan ini diperbarui otomatis setelah disimpan","ui.billingCredentialSetupText":"{serviceName} butuh kredensial khusus: {credential}. Tambahkan di Pengaturan plugin → Informasi masuk kuota untuk menampilkan pengeluaran bulan ini.","error.billing.request-failed":"Permintaan tagihan gagal secara tidak terduga","host.spendSummaryFileMissingArchived":"Berkas ringkasan biaya tidak ada: jumlah arsip tidak masuk total tampilan. Rincian tetap di usage-archive/ untuk pemulihan manual.","host.spendLedgerCouldNotBe":"Buku catatan biaya tidak dapat disimpan","host.usageLedgerBusy":"Respons masih berlangsung. Hapus catatan tagihan setelah selesai.","error.ledger.clear-failed":"Catatan tagihan tidak dapat dihapus seluruhnya: {value}","error.ledger.snapshot-stale":"Ringkasan biaya arsip tidak dapat disimpan: {value}","host.basedOnYourLastSessions":"Berdasarkan {count} sesi terakhir","host.estimatedFromSpendingOverThe":"Perkiraan dari biaya selama {SPEND_DAYS} hari terakhir","host.patchMustIncludeFieldsOr":"patch harus berisi fields, colors, timeZones, atau customText","host.timeZonesMustBeAnObject":"timeZones harus berupa objek","host.timeZoneMustBeAValid":"Zona waktu harus berupa zona IANA yang valid: {key}","host.customTextMustBeAString":"Teks khusus harus berupa teks","host.customTextTooLong":"Teks khusus tidak boleh melebihi 64 karakter","host.quotaDisplayModeInvalid":"Mode persentase jendela langganan harus \"used\" atau \"remaining\"","host.displayCurrencyInvalid":"Mata uang tampilan harus auto, USD, CNY, EUR, GBP, JPY, HKD, atau KRW","host.infoDensityMustBeFullOrCompact":"Tampilan informasi harus lengkap atau ringkas","host.fieldsMustBeAnObject":"fields harus berupa objek","host.unknownFieldId":"ID bidang tidak diketahui: {key}","host.fieldVisibilityMustBeA":"Visibilitas bidang harus berupa boolean: {key}","host.colorsMustBeAnObject":"colors harus berupa objek","host.colorMustBeAPreset":"Warna harus berupa nama prasetel atau #RRGGBB: {key}","field.anchorGroup.label":"Penyedia dan model","field.anchorGroup.note":"Menampilkan penyedia dan model percakapan ini.","field.subServiceGroup.label":"Layanan langganan dan model","field.subServiceGroup.note":"Menampilkan layanan langganan serta model atau paket aktif.","field.billingServiceGroup.label":"Layanan tagihan dan model","field.billingServiceGroup.note":"Menampilkan layanan tagihan dan model aktif.","field.customText.label":"Teks khusus","field.customText.note":"Menampilkan teks khusus untuk catatan atau tanda tangan.","field.mainTime.label":"Waktu utama","field.mainTime.note":"Menampilkan zona waktu utama; ubah di Waktu dan tanggal.","field.worldTime.label":"Waktu dunia","field.worldTime.note":"Menampilkan zona waktu lain.","field.sessionCost.label":"Biaya sesi","field.sessionCost.note":"Menampilkan biaya sebenarnya sesi ini, termasuk subagen.","field.todaySpend.label":"Pengeluaran hari ini","field.todaySpend.note":"Menampilkan total pengeluaran hari ini untuk akun penyedia saat ini, waktu Beijing. Penggunaan sebelum plugin mulai mencatat tidak termasuk.","field.last30dSpend.label":"Pengeluaran 30 hari terakhir","field.last30dSpend.note":"Menampilkan pengeluaran 30 hari terakhir. Di layar lebar muncul kolom tambahan; di ponsel tidak memakan ruang.","field.balance.note":"Menampilkan saldo akun; saldo rendah ditandai merah.","field.period.label":"Periode aktif","field.period.note":"Untuk harga jam sibuk/sepi, menampilkan jenis periode aktif.","field.countdown.label":"Perubahan harga berikutnya","field.countdown.note":"Menampilkan waktu hingga perubahan harga jam sibuk/sepi berikutnya.","field.expiry.label":"Kedaluwarsa langganan","field.expiry.note":"Ditampilkan jika penyedia memberi tanggal kedaluwarsa.","field.subWindow5h.label":"Kuota 5 jam","field.subWindow5h.note":"Menampilkan sisa kuota bergulir 5 jam.","field.subWindowWeek.label":"Kuota mingguan","field.subWindowWeek.note":"Menampilkan sisa kuota mingguan.","field.subWindowMonth.label":"Kuota bulanan","field.subWindowMonth.note":"Menampilkan sisa kuota bulanan.","field.resetCountdown.label":"Pengaturan ulang kuota","field.resetCountdown.note":"Menampilkan waktu tersisa hingga kuota aktif diatur ulang.","field.subBalance.label":"Saldo atau kredit tersedia","field.subBalance.note":"Menampilkan saldo akun bayar sesuai pemakaian, atau kredit tersisa jika langganan tidak memiliki jendela kuota terlihat.","field.billingSpend.label":"Penggunaan bulanan","field.billingSpend.note":"Menampilkan penggunaan atau biaya sebenarnya untuk periode tagihan aktif.","field.budget.label":"Status anggaran","field.budget.note":"Ditampilkan jika penyedia melaporkan persentase anggaran.","field.freeQuota.label":"Kuota gratis","field.freeQuota.note":"Ditampilkan jika penyedia memberi kuota gratis, beserta jumlah tersisa dan waktu pengaturan ulang.","field.nativeActivity.label":"Statistik sesi","field.nativeActivity.note":"Menampilkan tombol statistik sesi bawaan Harness (giliran, langkah, kecepatan keluaran). Klik tombolnya untuk melihat rincian; hanya tampil dalam mode Lengkap.","field.nativeUsage.label":"Penggunaan","field.nativeUsage.note":"Menampilkan tombol penggunaan bawaan Harness (total token, kecocokan cache). Klik tombolnya untuk melihat rincian; hanya tampil dalam mode Lengkap.","field.turnsSteps.label":"Giliran dan langkah","field.turnsSteps.note":"Menampilkan giliran dan langkah dalam sesi ini.","field.llmTime.label":"Waktu model","field.llmTime.note":"Menampilkan total waktu pemrosesan model.","field.toolTime.label":"Waktu alat","field.toolTime.note":"Menampilkan total waktu pelaksanaan alat.","field.avgTTFT.label":"Rata-rata waktu token pertama","field.avgTTFT.note":"Menampilkan rata-rata waktu hingga token pertama untuk langkah model sesi ini.","field.outputSpeed.label":"Kecepatan keluaran","field.outputSpeed.note":"Menampilkan rata-rata kecepatan keluaran langkah model dengan laporan penggunaan sesi ini (tok/s).","field.cacheHit.note":"Menampilkan tingkat kecocokan cache prompt.","field.tokensIO.label":"Token masukan / keluaran","field.tokensIO.note":"Menampilkan total token masukan / keluaran sesi ini.","field.contextUsage.label":"Penggunaan konteks","field.contextUsage.note":"Menampilkan penggunaan konteks; lingkaran semakin penuh berarti ruang yang dapat ditulis semakin sedikit.","ui.contextAria":"{percent} konteks terpakai","ui.contextUsed":"Konteks terpakai","ui.contextSystem":"Prompt sistem","ui.contextTools":"Definisi alat","ui.contextMessages":"Pesan percakapan","ui.contextFigures":"~{used} / {window}","number.thousand":"{value}K","number.million":"{value}M","group.native":"Informasi bawaan","group.plugin":"Informasi plugin","group.notice":"Pemberitahuan","group.native.desc":"Bidang yang sudah ada pada bilah DSH, di baris statistik bawaan yang hanya terlihat dalam mode Lengkap.","group.native.desc.pills":"Dua tombol bawaan Harness. Tampilkan atau sembunyikan masing-masing; klik tombolnya untuk melihat rincian. Keduanya hanya tampil dalam mode Lengkap.","group.plugin.desc":"Bidang yang ditambahkan plugin, termasuk lingkaran konteks; di baris utama yang terlihat dalam kedua mode.","section.identity.label":"Penyedia dan model","section.identity.desc":"Menampilkan layanan dan model percakapan ini, untuk semua cara pembayaran.","section.subscription.label":"Langganan: paket bulanan dengan kuota","section.subscription.desc":"Paket seperti ChatGPT hanya mengisi kuota, pengaturan ulang kuota, tanggal kedaluwarsa, dan saldo tersedia di bawah.","section.balance.label":"Saldo prabayar: isi ulang, lalu biaya penggunaan dipotong","section.balance.desc":"Penyedia ini hanya mengisi saldo, biaya sesi, periode aktif, dan perubahan harga berikutnya di bawah.","section.billing.label":"Tagihan penggunaan: pakai dahulu, ditagih bulanan","section.billing.desc":"Penyedia ini hanya mengisi penggunaan bulan ini, anggaran, dan kuota gratis di bawah.","section.common.label":"Item umum","section.common.desc":"Berguna untuk semua penyedia dan tidak terkait tagihan: teks khusus, jam, penggunaan konteks.","ui.listSeparator":", ","ui.sentenceEnd":".","ui.fieldErrorPrefix":"\"{label}\": ","ui.turnCount":"{count} giliran","ui.turnCountPlural":"{count} giliran","ui.stepCount":"{count} langkah","ui.stepCountPlural":"{count} langkah","ui.mainTimeZone":"Zona waktu utama","ui.worldTimeZone":"Zona waktu dunia","ui.customTextTitle":"Teks khusus","ui.customTextPlaceholder":"Masukkan teks (maksimal 64 karakter)","ui.searchPlaceholder":"Cari berdasarkan nama atau deskripsi…","ui.searchFieldsLabel":"Cari konten yang terlihat","ui.searchResultCount":"{count} ditemukan","ui.enabledFieldsCount":"{count} diaktifkan","ui.noSearchResults":"Tidak ada pengaturan yang cocok","ui.mainTime":"Waktu utama","ui.worldTime":"Waktu dunia","ui.customText":"Teks khusus","language.title":"Bahasa","language.description":"Ikuti DSH atau pilih bahasa plugin ini di peramban ini.","language.auto":"Ikuti DSH","language.saveFailed":"Pilihan bahasa tidak dapat disimpan. Izinkan penyimpanan lokal dan coba lagi."}};
let t;
let localeService;
// 语言选择行：与设置页里的时区选择共用同一条原生控件路径——锚点是宿主原生 Button，
// 展开的是宿主原生 Menu 卡片（宿主没有 Menu 的老版本才退回 <select>，见 bibSetSelect）。
// 原先这里是一个裸 <select>：那是操作系统自带的古老控件（灰色直角框 + 系统菜单），
// 和旁边的原生按钮/输入框明显不是一套东西，所以改成姊妹插件（dsh-chatgpt-sub）同款的原生下拉，
// 整行的形状/配色/动效都交还宿主维护。语言本身仍只存在本浏览器的 localStorage，不改 DSH 偏好。
function bibSetLanguagePicker(props) {
  const runtime = props.runtime;
  const options = [{ id: 'auto', label: t('language.auto') }].concat(
    runtime.options().map(function (language) { return { id: language.id, label: language.label }; }));
  // 2026-11-12 卡片化统一：语言选择是独立一张设置卡（与其它区块同一张面），
  // 不再是悬在页面顶部的裸行 —— 整页每个区块共用同一套卡面（fill/stroke/radius-xl）。
  return React.createElement('section', { className: 'bib-set-card bib-set-card--panel', 'aria-label': t('language.title') },
    React.createElement('div', { className: 'bib-set-row' },
      React.createElement('div', { className: 'bib-set-rowText' },
        React.createElement('label', { htmlFor: 'bib-language', className: 'bib-set-rowTitle' }, t('language.title')),
        React.createElement('p', { className: 'bib-set-rowDesc' }, t('language.description'))),
      React.createElement(bibSetSelect, {
        id: 'bib-language',
        value: runtime.preference(),
        label: t('language.title'),
        options: options,
        fallbackClassName: 'bib-set-language',
        onChange: function (next) {
          try { runtime.setPreference(next); props.onError(null); }
          catch { props.onError({ text: function () { return t('language.saveFailed'); } }); }
        },
      })));
}
function createLanguageRuntime(namespace, dictionaries, service, environment) {
  const env = environment || (typeof window !== 'undefined' ? window : {});
  const storageKey = namespace + ':language';
  const listeners = new Set();
  const labels = {
    zh: '简体中文', 'zh-hant': '繁體中文', en: 'English', ja: '日本語', ko: '한국어',
    es: 'Español', pt: 'Português', fr: 'Français', de: 'Deutsch', it: 'Italiano',
    ru: 'Русский', hi: 'हिन्दी', id: 'Bahasa Indonesia',
  };
  function normalize(tag) {
    const value = String(tag || '').toLowerCase().replace(/_/g, '-');
    if (/^zh-(hant|tw|hk|mo)(-|$)/.test(value)) return dictionaries['zh-hant'] ? 'zh-hant' : 'zh';
    if (dictionaries[value]) return value;
    const base = value.split('-')[0];
    return dictionaries[base] ? base : undefined;
  }
  function readPreference() {
    try {
      const saved = env.localStorage && env.localStorage.getItem(storageKey);
      return saved && Object.hasOwn(dictionaries, saved) ? saved : 'auto';
    } catch { return 'auto'; }
  }
  let preference = readPreference();
  let bound;
  try { bound = service && typeof service.bind === 'function' ? service.bind(namespace) : undefined; } catch { /* fall back to dictionaries */ }
  function hostLanguage() {
    try {
      const snapshot = service && (typeof service.getSnapshot === 'function' ? service.getSnapshot()
        : typeof service.getLocale === 'function' ? service.getLocale() : undefined);
      if (snapshot && typeof snapshot.active === 'string') return snapshot.active;
      // Older hosts expose only bind(): identify the locale using a unique built-in phrase.
      if (bound) {
        const description = bound('meta.description');
        const language = Object.keys(dictionaries).find(id => dictionaries[id]['meta.description'] === description);
        if (language) return language;
      }
      return undefined;
    } catch { return undefined; }
  }
  function browserLanguage() {
    const nav = env.navigator || (typeof navigator !== 'undefined' ? navigator : {});
    for (const tag of nav.languages && nav.languages.length ? nav.languages : [nav.language]) {
      const language = normalize(tag);
      if (language) return language;
    }
    return 'en';
  }
  function activeLanguage() {
    if (preference !== 'auto') return preference;
    const host = hostLanguage();
    return host ? normalize(host) || 'en' : browserLanguage();
  }
  function format(template, params) {
    return String(template).replace(/\{(\w+)\}/g, (match, key) =>
      params && Object.hasOwn(params, key) ? String(params[key]) : match);
  }
  function translate(key, params) {
    // Legacy hosts without snapshots still expose their active language through bind().
    if (preference === 'auto' && !hostLanguage() && bound) {
      try {
        const text = bound(key, params);
        if (typeof text === 'string' && text && text !== key) return format(text, params);
      } catch { /* use the local dictionary */ }
    }
    const dictionary = dictionaries[activeLanguage()] || dictionaries.en;
    return format(dictionary[key] ?? dictionaries.en[key] ?? key, params);
  }
  function notify() { listeners.forEach(listener => listener()); }
  function setPreference(value) {
    if (value !== 'auto' && !Object.hasOwn(dictionaries, value)) throw new Error('Unsupported language');
    // A failed write must not look like a saved preference.
    const storage = env.localStorage;
    if (!storage) throw new Error(translate('language.saveFailed'));
    if (value === 'auto') storage.removeItem(storageKey);
    else storage.setItem(storageKey, value);
    preference = value;
    notify();
  }
  function onStorage(event) {
    if (event.key !== storageKey && event.key !== null) return;
    preference = readPreference();
    notify();
  }
  let unsubscribeHost;
  try { if (service && typeof service.subscribe === 'function') unsubscribeHost = service.subscribe(notify); } catch { /* legacy host */ }
  if (typeof env.addEventListener === 'function') env.addEventListener('storage', onStorage);
  return {
    t: translate, locale: activeLanguage, normalize, preference: () => preference,
    options: () => Object.keys(labels).filter(id => dictionaries[id]).map(id => ({ id, label: labels[id] })),
    setPreference,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    dispose() {
      if (typeof unsubscribeHost === 'function') unsubscribeHost();
      if (typeof env.removeEventListener === 'function') env.removeEventListener('storage', onStorage);
      listeners.clear();
    },
  };
}
let languageRuntime;
function createTranslator(service) {
  if (languageRuntime) languageRuntime.dispose();
  languageRuntime = createLanguageRuntime(LOCALE_NAMESPACE, LOCALES, service);
  return languageRuntime.t;
}
t = createTranslator(null);
// Compatibility with existing host snapshots, whose display fields are text.
// Known labels and messages follow the browser locale even while snapshots are cached.
function localizeHostText(message, translate, dictionaries) {
  if (typeof message !== 'string' || message.length === 0) return message
  const cache = localizeHostText.cache || (localizeHostText.cache = new WeakMap())
  let index = cache.get(dictionaries)
  if (!index) {
    const zh = dictionaries.zh || {}
    const languages = Object.keys(dictionaries)
    const exact = new Map()
    const templates = []
    for (const key of Object.keys(zh)) {
      for (const language of languages) {
        const value = dictionaries[language][key]
        if (typeof value === 'string' && !exact.has(value)) exact.set(value, key)
      }
      // host.* 是宿主自述文案；error.* 是「宿主错误码 → 中英文案」的同一批句子（v1.15 起错误键改名为
      // error.<code>），两者都可能出现在旧快照的 message 里，都要能按模板反查回客户端语言。
      if (key.startsWith('host.') || key.startsWith('error.')) {
        for (const language of languages) {
          const template = dictionaries[language][key]
          if (typeof template !== 'string' || !/\{\w+\}/.test(template)) continue
          const names = []
          const pattern = template.split(/(\{\w+\})/).map(function (part) {
            if (/^\{\w+\}$/.test(part)) { names.push(part.slice(1, -1)); return '([\\s\\S]*?)' }
            return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          }).join('')
          templates.push({ key: key, names: names, re: new RegExp('^' + pattern + '$') })
        }
      }
    }
    index = { exact: exact, templates: templates }
    cache.set(dictionaries, index)
  }
  if (index.exact.has(message)) return translate(index.exact.get(message))
  for (const entry of index.templates) {
    const match = entry.re.exec(message)
    if (match) {
      const params = {}
      entry.names.forEach(function (name, number) { params[name] = match[number + 1] })
      return translate(entry.key, params)
    }
  }
  return message
}
function hostText(message) { return localizeHostText(message, t, LOCALES); }
// 宿主错误文案（v1.15）：优先按稳定 code 取中英文案（error.<code>，宿主与客户端共用同一份字典），
// 字典里没有这个 code 时退回宿主原文（旧快照 / 宿主新错误码的兜底）。这样以后改宿主文案
// 不会让界面串语言，也不需要靠「按文案反查」来猜。
function errorText(error) {
  if (!error) return '';
  if (typeof error === 'string') return hostText(error);
  if (error.code) {
    const key = 'error.' + error.code;
    const localized = t(key, error.params);
    if (localized !== key) return localized;
  }
  return typeof error.message === 'string' ? hostText(error.message) : '';
}

const RPC_BASE = '/_dsh/dsh-bottom-info-bar';

// RPC 超时兜底：host 侧 15s 超时之上再留余量；端点挂起时 20s 内必失败，杜绝永久"加载中…"
const RPC_TIMEOUT_MS = 20000;

// 首启强制刷新窗口：页面刚打开/用户手动刷新后的这几秒内，快照请求带 force=true，
// host 会绕过缓存与失败退避当场重查服务商——用户刷新页面立即看到最新余额/额度，
// 不必干等后台 60s 自动周期。覆盖窗口需容纳会话模型从空到确定的短暂翻转期。
const BOOT_AT = Date.now();
const FORCE_REFRESH_WINDOW_MS = 6000;
// 版本提醒的重读间隔：npm 侧由 host 按 TTL 缓存，这里只是读本地接口，
// 60 秒一次足够让「本地副本更新完」的提醒自己消失，也不会给宿主添负担。
const UPDATE_INFO_REFRESH_MS = 60000;

// rpc(method, args, externalSignal)：
// - 超时：20s 未响应 → abort 并以"请求超时"失败（fetch 挂起不阻塞界面）
// - 可中止：传入外部 AbortSignal（组件卸载时 abort）→ 立即取消并拒绝"请求已取消"
function rpc(method, args, externalSignal) {
  let abortReason = null;
  const controller = new AbortController();
  // 无定时器的极简宿主里 timer 为 null：按无超时继续（与 host 侧 timeoutSignal 缺席降级同型）。
  const timer = scheduleTimeout(function () { abortReason = t('ui.requestTimedOut'); controller.abort(); }, RPC_TIMEOUT_MS);
  function onExternalAbort() { abortReason = t('ui.requestCanceled'); controller.abort(); }
  function cleanup() {
    cancelTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
  if (externalSignal) {
    if (externalSignal.aborted) {
      cleanup();
      return Promise.reject(new Error(t('ui.requestCanceled')));
    }
    externalSignal.addEventListener('abort', onExternalAbort);
  }
  return fetch(RPC_BASE + '/' + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(args || {}),
    signal: controller.signal,
  }).then(function (res) {
    if (!res.ok) {
      return res.text().then(function (raw) {
        let body = null;
        try { body = JSON.parse(raw); } catch (e) { /* 非 JSON 错误体 */ }
        throw new Error((body && body.error) || ('HTTP ' + res.status));
      });
    }
    return res.text().then(function (raw) {
      try { return JSON.parse(raw); } catch (e) { throw new Error(t('ui.couldNotParseResponse')); }
    });
  }).catch(function (err) {
    // 本函数主动 abort（超时/外部取消）→ 统一为可读错误；其余错误原样抛出
    if (abortReason !== null) throw new Error(abortReason);
    if (err && err.name === 'AbortError') throw new Error(t('ui.requestCanceled'));
    throw err;
  }).finally(cleanup);
}

// load() 的逐接口容错状态合并（模块级纯函数，供单测提取）：
// 成功端点 → 写新值 + 清除错误；失败端点 → 保留旧值（无旧数据则为 null）+ 记录错误信息。
// results 与端点顺序一一对应：balance / pricing / usage / billingMode / sub / billing。
function mergeLoadResults(prev, results, selectionKey) {
  const keys = ['balance', 'pricing', 'usage', 'billingMode', 'sub', 'billing'];
  const hasSelectionKey = typeof selectionKey === 'string';
  const previousSelectionKey = prev && typeof prev.selectionKey === 'string' ? prev.selectionKey : '';
  const nextSelectionKey = hasSelectionKey ? selectionKey : previousSelectionKey;
  const sameSelection = !hasSelectionKey || previousSelectionKey === nextSelectionKey;
  const next = { loading: false, selectionKey: nextSelectionKey, errors: { balance: null, pricing: null, usage: null, billingMode: null, sub: null, billing: null } };
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const r = results[i];
    if (r && r.status === 'fulfilled') {
      next[key] = r.value;
    } else {
      // A failed request may keep the last good value only for the same
      // session/model. Never let a previous session balance, quota, bill,
      // or spend cross the selection boundary while the new request fails.
      next[key] = sameSelection ? prev[key] : null;
      const reason = r && r.reason;
      next.errors[key] = reason && reason.message ? String(reason.message) : String(reason || t('ui.rpcFailed'));
    }
  }
  return next;
}

// ---------- v1.9.0 PR2：字段显隐/颜色配置（宿主落盘，设置页变更后经 CustomEvent 即时同步） ----------
// 字段注册表/预设色板由构建从 constants.js 注入（单一来源，宿主白名单同源）
const FIELD_REGISTRY = [
  // ---------- 插件信息 · 身份锚点（服务商 · 模型；三种计费形态各一个，用户可隐藏） ----------
  { id: 'anchorGroup', label: "field.anchorGroup.label", group: 'plugin', section: 'identity', anchor: true, colorKind: 'provider', note: "field.anchorGroup.note" },
  { id: 'subServiceGroup', label: "field.subServiceGroup.label", group: 'plugin', section: 'identity', anchor: true, colorKind: 'provider', note: "field.subServiceGroup.note" },
  { id: 'billingServiceGroup', label: "field.billingServiceGroup.label", group: 'plugin', section: 'identity', anchor: true, colorKind: 'provider', note: "field.billingServiceGroup.note" },
  // ---------- 插件信息 · 通用（任何计费形态都可能出现） ----------
  // 自定义文字：纯自定义，位于服务商/模型左侧；为空时不渲染（开关可保持开启，无内容就无占位）
  { id: 'customText', label: "field.customText.label", group: 'plugin', section: 'common', defaultOff: true, colorKind: 'inherit', note: "field.customText.note" },
  // 主/世界时间：时区在设置页「时间与日期」中独立配置；显示统一用通用格式
  { id: 'mainTime', label: "field.mainTime.label", group: 'plugin', section: 'common', defaultOff: true, colorKind: 'inherit', note: "field.mainTime.note" },
  { id: 'worldTime', label: "field.worldTime.label", group: 'plugin', section: 'common', defaultOff: true, colorKind: 'inherit', note: "field.worldTime.note" },
  // 今天花费（issue #341）：桌面主行紧跟「会话」右侧渲染，与其它字段同一套开关；
  // 宽屏增量列（DSH Go，2026-11-13）仍保留，手机档不占位。默认开启。
  { id: 'todaySpend', label: "field.todaySpend.label", group: 'plugin', section: 'common', colorKind: 'inherit', note: "field.todaySpend.note" },
  // 近 30 天花费仍只留 DSH Go 宽屏增量列（桌面主行已有两个金额，不再抢位置）。
  // goOnly：只有 DSH Go 配置页列这一行；桌面信息栏没有对应渲染分支，
  // 桌面设置页再摆一个「点了没效果」的开关只会误导（用户 2026-11-13 拍板）。
  { id: 'last30dSpend', label: "field.last30dSpend.label", group: 'plugin', section: 'common', colorKind: 'inherit', note: "field.last30dSpend.note", goOnly: true },
  // 上下文占用圆环（DSH 原生 ContextMeter 的接管版）：外观、几何与交互面板与原生一致，显隐/配色并入本插件字段体系；
  // 固定在主行最右端，原生那一份由样式隐藏。归 plugin 组是结论而非笔误：它住在主行，而主行两种模式都可见。
  { id: 'contextUsage', label: "field.contextUsage.label", group: 'plugin', section: 'common', colorKind: 'meter', note: "field.contextUsage.note" },
  // ---------- 插件信息 · 余额制（balance） ----------
  // 本会话花费：余额制与"订阅 · 充值余额"形态共用（见 pushSessionCost）
  { id: 'sessionCost', label: "field.sessionCost.label", group: 'plugin', section: 'balance', colorKind: 'inherit', note: "field.sessionCost.note" },
  { id: 'balance', label: "ui.balance.pushBalanceGroups", group: 'plugin', section: 'balance', colorKind: 'inherit', note: "field.balance.note" },
  { id: 'period', label: "field.period.label", group: 'plugin', section: 'balance', colorKind: 'period', note: "field.period.note" },
  { id: 'countdown', label: "field.countdown.label", group: 'plugin', section: 'balance', colorKind: 'inherit', note: "field.countdown.note" },
  // ---------- 插件信息 · 订阅制（subscription） ----------
  { id: 'expiry', label: "field.expiry.label", group: 'plugin', section: 'subscription', colorKind: 'inherit', note: "field.expiry.note" },
  { id: 'subWindow5h', label: "field.subWindow5h.label", group: 'plugin', section: 'subscription', colorKind: 'inherit', note: "field.subWindow5h.note" },
  { id: 'subWindowWeek', label: "field.subWindowWeek.label", group: 'plugin', section: 'subscription', colorKind: 'inherit', note: "field.subWindowWeek.note" },
  { id: 'subWindowMonth', label: "field.subWindowMonth.label", group: 'plugin', section: 'subscription', colorKind: 'inherit', note: "field.subWindowMonth.note" },
  { id: 'resetCountdown', label: "field.resetCountdown.label", group: 'plugin', section: 'subscription', colorKind: 'inherit', note: "field.resetCountdown.note" },
  { id: 'subBalance', label: "field.subBalance.label", group: 'plugin', section: 'subscription', colorKind: 'inherit', note: "field.subBalance.note" },
  // ---------- 插件信息 · 账单制（billing） ----------
  { id: 'billingSpend', label: "field.billingSpend.label", group: 'plugin', section: 'billing', colorKind: 'inherit', note: "field.billingSpend.note" },
  { id: 'budget', label: "field.budget.label", group: 'plugin', section: 'billing', colorKind: 'inherit', note: "field.budget.note" },
  { id: 'freeQuota', label: "field.freeQuota.label", group: 'plugin', section: 'billing', colorKind: 'inherit', note: "field.freeQuota.note" },
  // ---------- 原生信息 · 新宿主（DSH 0.2.1）的两个原生按钮 ----------
  // 新版把旧统计行换成了 Harness 自己的 activity / usage 两个按钮，点开各有明细弹窗。
  // 这两个开关只控制「显示 / 隐藏对应按钮」，不接管按钮组件、不改它的行为；
  // 和旧原生行一样，整行只在完整模式可见。旧宿主没有这两个入口，因此不在旧宿主设置页出现。
  { id: 'nativeActivity', label: "field.nativeActivity.label", group: 'native', colorKind: 'inherit', noColor: true, note: "field.nativeActivity.note" },
  { id: 'nativeUsage', label: "field.nativeUsage.label", group: 'native', colorKind: 'inherit', noColor: true, note: "field.nativeUsage.note" },
  // ---------- 原生信息 · 旧宿主（DSH 0.2.0 及更早）统计行的七个字段 ----------
  { id: 'turnsSteps', label: "field.turnsSteps.label", group: 'native', colorKind: 'inherit', note: "field.turnsSteps.note" },
  { id: 'llmTime', label: "field.llmTime.label", group: 'native', colorKind: 'inherit', note: "field.llmTime.note" },
  { id: 'toolTime', label: "field.toolTime.label", group: 'native', colorKind: 'inherit', note: "field.toolTime.note" },
  { id: 'avgTTFT', label: "field.avgTTFT.label", group: 'native', colorKind: 'inherit', note: "field.avgTTFT.note" },
  { id: 'outputSpeed', label: "field.outputSpeed.label", group: 'native', colorKind: 'inherit', note: "field.outputSpeed.note" },
  { id: 'cacheHit', label: "ui.cacheHit", group: 'native', colorKind: 'inherit', note: "field.cacheHit.note" },
  { id: 'tokensIO', label: "field.tokensIO.label", group: 'native', colorKind: 'inherit', note: "field.tokensIO.note" },
];
// DSH 0.2.1 owns its clickable activity/usage entries. Observe their actual
// registrations rather than guessing a version or copying private components.
const nativeDockState = { pills: false, listeners: new Set() };
function hasNativeDockPills(slots) {
  if (!slots || typeof slots.entries !== 'function') return false;
  const entries = slots.entries('conversation.composer.dock');
  return entries.some(function (entry) {
    const id = entry.options && entry.options.id;
    return id === 'activity' || id === 'usage';
  });
}
function useNativeDockPills() {
  const [pills, setPills] = React.useState(nativeDockState.pills);
  React.useEffect(function () {
    nativeDockState.listeners.add(setPills);
    setPills(nativeDockState.pills);
    return function () { nativeDockState.listeners.delete(setPills); };
  }, []);
  return pills;
}
function settingsFieldsForHost(pills) {
  // 新宿主（Harness 自己的 activity/usage 按钮）：用两个「原生按钮」开关，旧统计行的七个字段不再出现；
  // 旧宿主没有这两个入口，反过来隐藏它们。两组开关永不混在同一个设置页里。
  if (pills) return FIELD_REGISTRY.filter(function (field) {
    return field.group !== 'native' || NATIVE_PILL_FIELDS.some(function (entry) { return entry.fieldId === field.id; });
  });
  return FIELD_REGISTRY.filter(function (field) {
    return !NATIVE_PILL_FIELDS.some(function (entry) { return entry.fieldId === field.id; });
  });
}
// 桌面设置页的字段清单：goOnly 字段（近 30 天花费这类 DSH Go 宽屏增量列）
// 只在 Go 配置页出现。桌面信息栏没有对应渲染分支，开关在这里点了没有效果，
// 所以桌面设置页既不列行、也不计入「已启用 N 项」（用户 2026-11-13 拍板）。
// 今天花费自 issue #341 起有了桌面渲染分支，不再是 goOnly，桌面设置页照常列行并计入启用数。
// Go 配置页仍走 settingsFieldsForHost 全量，行为不变。
function settingsFieldsForPage(pills) {
  return settingsFieldsForHost(pills).filter(function (field) { return field.goOnly !== true; });
}
// 新宿主原生按钮的字段 id ↔ 宿主 data-composer-stat 值。设置页开关只隐藏对应入口，
// 不复制、不重注册宿主组件 —— 按钮的弹窗、快捷键与 Harness 设置全部保持宿主所有。
const NATIVE_PILL_FIELDS = [
  { fieldId: 'nativeActivity', stat: 'activity' },
  { fieldId: 'nativeUsage', stat: 'usage' },
];
const NATIVE_PILL_HIDDEN_ATTR = 'data-bi-native-hidden';
// 把字段开关落成 documentElement 属性，交给样式隐藏宿主按钮。
// 放在模块级而不是组件里：插件信息全部关掉时信息栏根节点不渲染，但原生按钮的开关仍必须生效。
function applyNativePillVisibility() {
  if (typeof document === 'undefined' || !document || !document.documentElement) return;
  // 字面量 fieldVisible(...) 是显示模型测试的锚点：两个开关都必须走同一套显隐判定。
  const hidden = [];
  if (!fieldVisible('nativeActivity')) hidden.push('activity');
  if (!fieldVisible('nativeUsage')) hidden.push('usage');
  if (hidden.length > 0) document.documentElement.setAttribute(NATIVE_PILL_HIDDEN_ATTR, hidden.join(' '));
  else document.documentElement.removeAttribute(NATIVE_PILL_HIDDEN_ATTR);
}
function clearNativePillVisibility() {
  if (typeof document === 'undefined' || !document || !document.documentElement) return;
  document.documentElement.removeAttribute(NATIVE_PILL_HIDDEN_ATTR);
}
const PRESET_COLORS = ['red', 'green', 'blue', 'purple', 'orange', 'neutral'];
// v1.28：显示货币换算表（构建从 constants.js 注入，与上面诸表同规；见 DISPLAY_CURRENCY_META）。
const DISPLAY_CURRENCY_META = {
  'USD': { symbol: '$', decimals: 2, perUsd: 1 },
  'CNY': { symbol: '¥', decimals: 2, perUsd: 6.67 },
  'EUR': { symbol: '€', decimals: 2, perUsd: 0.91 },
  'GBP': { symbol: '£', decimals: 2, perUsd: 0.763 },
  'JPY': { symbol: '¥', decimals: 0, perUsd: 159 },
  'HKD': { symbol: 'HK$', decimals: 2, perUsd: 7.84 },
  'KRW': { symbol: '₩', decimals: 0, perUsd: 1343 },
};
// v1.6 T7 / v1.7 FR-14：订阅/账单 provider 集合（构建注入，永不变）。以前在 BottomInfoBar 里每次渲染重建
// 字面量——值从不变，多建的只是垃圾。提到模块级，var 拼法保留（一致性测试按该字面锚点提取）。
var SUBSCRIPTION_PROVIDERS = ['codex', 'chatgpt', 'chatgpt-siwc', 'opencode-go', 'opencode', 'dsh-opencode-go', 'openai-codex', 'zai', 'zai-coding-cn', 'xiaomi-token-plan-cn', 'xiaomi-token-plan-sgp', 'xiaomi-token-plan-ams', 'command', 'command-code', 'minimax', 'minimax-cn', 'qwen-token-plan-cn', 'qwen-token-plan', 'qwen-token-plan-individual', 'qwen-token-plan-individual-cn', 'qwen-token-plan-team', 'qwen-token-plan-team-cn', 'kimi-coding', 'openkodo', 'volcengine-ark', 'ark-agent-plan', 'ark-coding-plan', 'clinebot', 'clinepass', 'cline-pass', 'tokenhub-plan', 'tencent-tokenplan', 'tencent-token-plan', 'stepfun-plan', 'step-plan', 'stepfun-plan-intl', 'zenmux', 'nanogpt', 'synthetic', 'ollama-cloud', 'ollama', 'new-api', 'one-api', 'sub2api', 'packycode', 'packyapi', 'anyrouter', 'agentrouter', 'vercel-ai-gateway', 'fireworks-nexus', 'nexus', 'mistral', 'github-copilot', 'v0', 'qoder', 'qoder-cn'];
var BILLING_PROVIDERS = ['together', 'fireworks', 'amazon-bedrock', 'cloudflare-ai-gateway', 'cloudflare-workers-ai', 'huggingface', 'openai', 'anthropic', 'xai', 'baseten', 'qiniu'];
// dsh-model-sync 派生分组（如 opencode-go-responses）：只剥协议 slug 且基底在名单内才沿用基底模式，与宿主 providerIdentityFor 同规。
function providerListHas(list, providerId) {
  if (!providerId) return false;
  if (list.indexOf(providerId) >= 0) return true;
  var suffixes = ['-openai', '-anthropic', '-responses', '-google'];
  for (var i = 0; i < suffixes.length; i++) {
    var suf = suffixes[i];
    if (providerId.length > suf.length && providerId.slice(-suf.length) === suf) {
      return list.indexOf(providerId.slice(0, -suf.length)) >= 0;
    }
  }
  return false;
}
const PRESET_COLOR_SET = new Set(PRESET_COLORS);

// v1.16：订阅窗口百分比方向（quotaDisplayMode）。'remaining' = 历史行为（默认），'used' = 显示已用。
// 契约：宿主缺字段 / 给出非法值时一律回退 'remaining'，任何输入都不得抛错（老宿主 = 老行为）。
const QUOTA_DISPLAY_MODES = ['used', 'remaining'];
const DEFAULT_QUOTA_DISPLAY_MODE = 'remaining';
function normalizeQuotaDisplayMode(value) {
  return value === 'used' || value === 'remaining' ? value : DEFAULT_QUOTA_DISPLAY_MODE;
}
// v1.28：显示货币（displayCurrency，issue #317）。'auto' = 历史行为（默认）：每笔金额
// 按其原生计费币种显示，不换算；选定一种货币后，全部金额按 DISPLAY_CURRENCY_META
// 的内置近似汇率换算显示（非实时汇率），换算过的金额前面带 ~（与「部分未计价 ≈」
// 同一套「界面不冒充精确值」的标记语言）。账本与导出永远保留原生币种。
// 契约：宿主缺字段 / 给出非法值时一律回退 'auto'，任何输入都不得抛错（老宿主 = 老行为）。
const DISPLAY_CURRENCIES = ['auto', 'USD', 'CNY', 'EUR', 'GBP', 'JPY', 'HKD', 'KRW'];
const DEFAULT_DISPLAY_CURRENCY = 'auto';
function normalizeDisplayCurrency(value) {
  return DISPLAY_CURRENCIES.indexOf(value) !== -1 ? value : DEFAULT_DISPLAY_CURRENCY;
}
// 信息栏渲染期读取当前显示货币（模块级配置，随 fieldConfigVersion 触发重渲染）
function activeDisplayCurrency() {
  return normalizeDisplayCurrency(fieldConfig.displayCurrency);
}
// 金额落屏前的唯一换算口（显示层共用）：把原生币种金额换成当前显示货币。
// 返回 { currency, value, converted }。target='auto'、目标与原生相同、
// 币种未知或数值非有限时一律不换算（converted=false），绝不抛错。
function convertDisplayMoney(currency, value) {
  const meta = (typeof DISPLAY_CURRENCY_META === 'object' && DISPLAY_CURRENCY_META !== null)
    ? DISPLAY_CURRENCY_META : {};
  const n = typeof value === 'number' && isFinite(value) ? value : 0;
  const targetCode = activeDisplayCurrency();
  if (targetCode === 'auto' || targetCode === currency) return { currency: currency, value: n, converted: false };
  const from = meta[currency];
  const to = meta[targetCode];
  if (!from || !to || !from.perUsd || !to.perUsd) return { currency: currency, value: n, converted: false };
  const usd = currency === 'USD' ? n : n / from.perUsd;
  const out = targetCode === 'USD' ? usd : usd * to.perUsd;
  if (!isFinite(out)) return { currency: currency, value: n, converted: false };
  return { currency: targetCode, value: out, converted: true };
}
// 落屏格式化：返回 { symbol, text, converted }：symbol 含换算标记 ~（未换算时就是
// 原生符号）；text 是带千分位、不带符号的数字本体（负号在数字前）；digits 为 null
// 时按币种惯例小数位（JPY/KRW 0 位，其余 2 位），传 3 则用于本会话 3 位小数那一处。
function displayMoneyParts(currency, value, digits) {
  const meta = (typeof DISPLAY_CURRENCY_META === 'object' && DISPLAY_CURRENCY_META !== null)
    ? DISPLAY_CURRENCY_META : {};
  const converted = convertDisplayMoney(currency, value);
  const m = meta[converted.currency] || { symbol: converted.currency === 'USD' ? '$' : '¥', decimals: 2 };
  const decimals = digits == null ? m.decimals : digits;
  const fixed = Math.abs(converted.value).toFixed(decimals);
  const whole = fixed.split('.')[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const text = (converted.value < 0 ? '-' : '') + whole + (decimals > 0 ? '.' + (fixed.split('.')[1] || '') : '');
  return { symbol: (converted.converted ? '~' : '') + m.symbol, text: text, converted: converted.converted };
}
// 信息栏渲染期读取当前方向（模块级配置，随 fieldConfigVersion 触发重渲染）
function activeQuotaDisplayMode() {
  return normalizeQuotaDisplayMode(fieldConfig.quotaDisplayMode);
}

let fieldConfig = { fields: {}, colors: {}, timeZones: { main: 'Asia/Shanghai', world: 'UTC' }, customText: '', quotaDisplayMode: DEFAULT_QUOTA_DISPLAY_MODE, displayCurrency: DEFAULT_DISPLAY_CURRENCY };
let fieldConfigVersion = 0;
let fieldConfigServerVersion = -1; // 宿主 configVersion（-1=尚未取得）；过期响应据此丢弃（D3）
const fieldConfigListeners = new Set();
let fieldConfigInFlight = false;
let fieldConfigRefetchPending = false; // 在途期间收到刷新请求（如设置页 CustomEvent）→ 当前响应落地后立即补拉（D3）

function applyFieldConfigSnapshot(next) {
  fieldConfig = {
    fields: next && next.fields && typeof next.fields === 'object' ? next.fields : {},
    colors: next && next.colors && typeof next.colors === 'object' ? next.colors : {},
    timeZones: next && next.timeZones && typeof next.timeZones === 'object' ? next.timeZones : { main: 'Asia/Shanghai', world: 'UTC' },
    customText: typeof (next && next.customText) === 'string' ? next.customText : '',
    quotaDisplayMode: normalizeQuotaDisplayMode(next && next.quotaDisplayMode),
    displayCurrency: normalizeDisplayCurrency(next && next.displayCurrency),
  };
  if (next && typeof next.customTextValue === 'string' && !next.customText) fieldConfig.customText = next.customTextValue;
  fieldConfigVersion += 1;
  fieldConfigListeners.forEach(function (listener) { listener(); });
}
// 每次配置快照落地都同步一次原生按钮显隐（监听器只在模块初始化时注册一次，
// 因此单独抽出的配置切片测试不会因为缺少 helper 而抛错）。
fieldConfigListeners.add(function () {
  // 切片测试只抽配置状态机、不带 helper：typeof 守卫让同一段源码在两种求值方式下都安全。
  if (typeof applyNativePillVisibility === 'function') applyNativePillVisibility();
});

// 版本守卫（纯函数，供单测）：只有严格更新的快照才应用。
// - incoming 缺失（旧宿主无 configVersion）→ 接受，兼容不阻断；
// - 尚未应用过任何快照（applied < 0）→ 接受；
// - 相同版本不重复应用（宿主每次变更必 +1，同版本即同内容，省去 30s 轮询的无谓重渲染）；
// - 过期响应（incoming < applied）→ 拒绝，绝不回退用户刚保存的配置。
// 注：宿主重启必然伴随 dsh web 重启与页面重载，客户端版本号随之重置，不存在版本回退场景。
function fieldConfigSnapshotIsNewer(incomingVersion, appliedVersion) {
  if (typeof incomingVersion !== 'number') return true;
  if (!(appliedVersion >= 0)) return true;
  return incomingVersion > appliedVersion;
}

// 宿主把配置常驻内存缓存，拉取即回；在途去重避免 30s 轮询叠加请求。
// D3：在途期间的新刷新请求（设置页 CustomEvent）记为 pending，当前响应落地后立即补拉，
// 配合版本守卫——过期响应直接丢弃——保证刚保存的配置最迟一次往返内生效，绝不被旧响应覆盖。
function refreshFieldConfig() {
  if (fieldConfigInFlight) { fieldConfigRefetchPending = true; return; }
  fieldConfigInFlight = true;
  rpc('getFieldConfig').then(function (cfg) {
    fieldConfigInFlight = false;
    if (cfg && typeof cfg === 'object') {
      const incoming = typeof cfg.configVersion === 'number' ? cfg.configVersion : null;
      if (fieldConfigSnapshotIsNewer(incoming, fieldConfigServerVersion)) {
        if (incoming !== null) fieldConfigServerVersion = incoming;
        applyFieldConfigSnapshot(cfg);
      }
      // 过期/相同版本响应：直接丢弃，不触发重渲染
    }
    if (fieldConfigRefetchPending) { fieldConfigRefetchPending = false; refreshFieldConfig(); }
  }).catch(function () {
    fieldConfigInFlight = false;
    if (fieldConfigRefetchPending) { fieldConfigRefetchPending = false; refreshFieldConfig(); }
  });
}

// 未知/缺省 id 一律视为显示：与历史行为一致（默认值全部=显示），前向兼容新字段
function fieldVisible(id) {
  return fieldConfig.fields[id] !== false;
}

function fieldColor(id) {
  const value = fieldConfig.colors[id];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

// 时间格式化（主/世界共用）：固定通用格式 YYYY-MM-DD HH:mm，不提供自定义选项。
const _formatClockCache = new Map();
function _getClockFormatter(timeZone) {
  const zone = typeof timeZone === 'string' && timeZone.length > 0 ? timeZone : 'UTC';
  let f = _formatClockCache.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    if (_formatClockCache.size >= 16) {
      const first = _formatClockCache.keys().next().value;
      _formatClockCache.delete(first);
    }
    _formatClockCache.set(zone, f);
  }
  return f;
}
function pad2(x) { return String(x).padStart(2, '0'); }
function formatClock(nowMs, timeZone) {
  const zone = typeof timeZone === 'string' && timeZone.length > 0 ? timeZone : 'UTC';
  try {
    const parts = _getClockFormatter(zone).formatToParts(new Date(nowMs));
    const map = {};
    for (let i = 0; i < parts.length; i++) { const p = parts[i]; if (p.type !== 'literal') map[p.type] = p.value; }
    if (!map.year || !map.month || !map.day || !map.hour || !map.minute) return '';
    return map.year + '-' + map.month + '-' + map.day + ' ' + map.hour + ':' + map.minute;
  } catch (e) {
    return '';
  }
}
const TIME_ZONE_OPTIONS = ['Asia/Shanghai', 'UTC', 'Asia/Tokyo', 'Asia/Singapore', 'Asia/Dubai', 'Europe/London', 'Europe/Berlin', 'Europe/Moscow', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney'];

// 深色主题下把自定义 hex 向白色混合 45%，避免深底上不可读；预设色名走三套主题变量，无需处理
function readableDarkVariant(hex) {
  const value = parseInt(hex.slice(1), 16);
  function mix(channel) { return Math.round(channel + (255 - channel) * 0.45); }
  const r = mix((value >> 16) & 255);
  const g = mix((value >> 8) & 255);
  const b = mix(value & 255);
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase();
}

// WCAG 相对亮度（对比度计算用，纯函数供单测）
function hexLuminance(value) {
  function linear(channel) {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  return 0.2126 * linear((value >> 16) & 255) + 0.7152 * linear((value >> 8) & 255) + 0.0722 * linear(value & 255);
}

// 浅色主题钳制（D2）：自定义 hex 对白底对比度 < 4.5:1 时逐级向黑混合（每步 5%，至多 95%），
// 直到可读；本就可读的颜色原样返回（大写规范化）。深浅两套变量由此始终各自可读。
function readableLightVariant(hex) {
  const value = parseInt(hex.slice(1), 16);
  if (1.05 / (hexLuminance(value) + 0.05) >= 4.5) return hex.toUpperCase();
  for (let step = 1; step <= 19; step++) {
    const keep = 1 - step * 0.05;
    const r = Math.round(((value >> 16) & 255) * keep);
    const g = Math.round(((value >> 8) & 255) * keep);
    const b = Math.round((value & 255) * keep);
    const candidate = (r << 16) | (g << 8) | b;
    if (step === 19 || 1.05 / (hexLuminance(candidate) + 0.05) >= 4.5) {
      return '#' + candidate.toString(16).padStart(6, '0').toUpperCase();
    }
  }
  return hex.toUpperCase();
}

// 字段已自定义颜色时返回要注入的 CSS 变量；未自定义返回 undefined → 变量不存在 → 完全沿用现有颜色（零回归）
// 浅色默认层取浅色钳制变体（--bi-field-<id>），深色覆盖层取向白加亮变体（--bi-field-<id>-dark）
function fieldStyle(id) {
  const color = fieldColor(id);
  if (!color) return undefined;
  const style = {};
  if (PRESET_COLOR_SET.has(color)) {
    style['--bi-field-' + id] = 'var(--bi-palette-' + color + ')';
    return style;
  }
  style['--bi-field-' + id] = readableLightVariant(color);
  style['--bi-field-' + id + '-dark'] = readableDarkVariant(color);
  return style;
}

// 字段级颜色 CSS 生成：回退值=各字段原语义色，未自定义时渲染结果与旧版一致。
// 深色主题规则用更高优先级选择器优先取 hex 加亮变体（--bi-field-<id>-dark；预设色名无该变量时自然回落）。
function buildFieldColorCss() {
  const rules = [];
  for (let i = 0; i < FIELD_REGISTRY.length; i++) {
    const field = FIELD_REGISTRY[i];
    const id = field.id;
    const kind = field.colorKind;
    const attr = '[data-field="' + id + '"]';
    let pairs;
    if (kind === 'alert') {
      pairs = [
        ['.bi-root ' + attr + '.bi-err', 'var(--bi-state-alert)'],
        ['.bi-root ' + attr + '.bi-stale', 'var(--bi-state-alert)'],
        ['.bi-root ' + attr + '.bi-update', 'var(--bi-state-alert)'],
      ];
    } else if (kind === 'period') {
      pairs = [
        ['.bi-root ' + attr + '.bi-peak', 'var(--bi-state-alert)'],
        ['.bi-root ' + attr + '.bi-offpeak', 'var(--bi-state-price-low)'],
      ];
    } else if (kind === 'provider') {
      pairs = [
        ['.bi-root ' + attr, 'inherit'],
        ['.bi-root ' + attr + ' .bi-model-provider', 'var(--bi-label-primary)'],
      ];
    } else if (kind === 'meter') {
      // 原生圆环类：回退原生同款弱提示色（--bi-separator 即 --dsw-alias-label-tertiary，与原生 ContextMeter 同色）
      pairs = [['.bi-root ' + attr, 'var(--bi-separator)']];
    } else if (kind === 'muted') {
      pairs = [['.bi-root ' + attr, 'var(--bi-label-supporting)']];
    } else {
      pairs = [['.bi-root ' + attr, 'inherit']];
    }
    for (let j = 0; j < pairs.length; j++) {
      const selector = pairs[j][0];
      const fallback = pairs[j][1];
      const light = 'var(--bi-field-' + id + ', ' + fallback + ')';
      const dark = 'var(--bi-field-' + id + '-dark, ' + light + ')';
      rules.push(selector + ' { color: ' + light + '; }');
      rules.push('body[data-ds-dark-theme] ' + selector + ' { color: ' + dark + '; }');
    }
  }
  return rules.join('\n');
}
const FIELD_COLOR_CSS = buildFieldColorCss();
// 订阅窗口元表（一个概念只允许一张表）：key → 字段 id / 排序优先级 / 完整标签字典键 / 紧凑缩写。
// 三个窗口是三个独立字段，各自开关、各自着色，两种模式一视同仁；未知 key 走兜底（字段回 subWindow5h、标签回传进来的 label）。
const WINDOW_META = {
  five_hour: { field: 'subWindow5h', priority: 1, labelKey: 'host.hour', short: '5h' },
  seven_day: { field: 'subWindowWeek', priority: 2, labelKey: 'ui.weekly', short: null },
  monthly: { field: 'subWindowMonth', priority: 3, labelKey: 'ui.monthly', short: null },
};
function windowMeta(key) {
  return Object.hasOwn(WINDOW_META, key) ? WINDOW_META[key] : null;
}
function windowFieldVisible(key) {
  const meta = windowMeta(key);
  return meta ? fieldVisible(meta.field) : true;
}

// 降级节点现在包着 data-field 容器（fieldSpan 着色），文案要穿透一层包装再读
function trailingErrorText(node) {
  let current = node;
  for (let depth = 0; depth < 3 && current && current.props; depth++) {
    const child = current.props.children;
    if (typeof child === 'string') return child;
    current = child;
  }
  return '';
}

// 行组装（模块级纯函数，createElement 注入以便单测用桩验证分隔符收合与全隐藏零输出）：
// 居中组之间插一个分隔符；尾部错误组多来源「刷新失败」去重后逐个接在右侧，
// 分隔符只在已有内容之后出现——全空输入返回空数组（D6：零节点/零分隔符）。
function assembleInfoBarRow(groups, trailingErrorGroups, createElement) {
  const nodes = [];
  for (let i = 0; i < groups.length; i++) {
    if (i > 0) nodes.push(createElement('span', { key: 'sep' + i, className: 'bi-sep' }, '|'));
    nodes.push(createElement('span', { key: 'g' + i }, groups[i]));
  }
  const seenRefreshFailure = { value: false };
  const visibleErrors = trailingErrorGroups.filter(function (node) {
    const text = trailingErrorText(node);
    if (text !== t('ui.refreshFailed')) return true;
    if (seenRefreshFailure.value) return false;
    seenRefreshFailure.value = true;
    return true;
  });
  for (let i = 0; i < visibleErrors.length; i++) {
    if (groups.length > 0 || i > 0) nodes.push(createElement('span', { key: 'errsep' + i, className: 'bi-sep' }, '|'));
    nodes.push(createElement('span', { key: 'err' + i }, visibleErrors[i]));
  }
  return nodes;
}

// 上下文圆环的落位（2026-09-24 用户报「圆环被单独挤到下一行并居中」）：
// 圆环原本作为主行的独立 flex 子项追加在末尾 —— 行满换行时它会独占一行，居中后非常难看。
// 改为与「最后一个内容节点」一起包进同一个 nowrap 尾巴（.bi-tail）：要换行两者一起走，
// 圆环永远不会孤零零占一行；没有内容节点时（只显示圆环）保持原样。
function attachContextMeter(nodes, contextNode, createElement) {
  if (!contextNode) return nodes.slice();
  if (nodes.length === 0) return [contextNode];
  const out = nodes.slice();
  out[out.length - 1] = createElement('span', { key: 'tail', className: 'bi-tail' }, out[out.length - 1], contextNode);
  return out;
}

// D6 用户拍板：全部字段隐藏 = 底栏彻底移除。此判定为纯函数供单测：
// 注册表内没有任何可见字段，或渲染结果（原生行/主行/错误组）全空 → 信息栏整体不渲染，
// 不留空行、占位高度或悬空分隔符；density 点击因无 DOM 而天然无副作用。
function infoBarShouldRemoveAll(registry, isVisible) {
  for (let i = 0; i < registry.length; i++) {
    if (isVisible(registry[i].id)) return false;
  }
  return registry.length > 0;
}

// ---------- 触屏基础适配：hover 明细 → 点按内联面板（2026-11-12） ----------
// 信息栏的明细（余额构成、今天/近一月/全部花费、定价模式、订阅窗口明细、错误原因）历来只挂在
// title 属性上：桌面端 hover 可读，触屏设备没有 hover，这些内容等于永远看不到（DSH Go 网页版、
// 手机浏览器同理；issue #274 的红色「刷新失败」原因就只写在 title 里）。
// 这里在「hover 不可用 / coarse pointer」的设备上把整栏点击改成「展开内联明细」：
//   · 面板是信息栏的兄弟节点、在文档流里展开，不覆盖输入框，也不改动任何字段显隐
//     （字段开关仍是唯一显隐来源；面板只搬运本来就存在的 title 文案）；
//   · 桌面端不渲染面板、行为与像素零变化（matchMedia 不可用 / hover 可用 → 保持原样）；
//   · 触屏上完整/简洁切换改由面板里的按钮触发，原「点整栏切换」在触屏让位给「看明细」。
function touchDetailsEnabled() {
  try {
    if (typeof window === 'undefined' || !window || typeof window.matchMedia !== 'function') return false;
    const hover = window.matchMedia('(hover: hover)');
    if (hover && hover.matches) return false;
    const coarse = window.matchMedia('(pointer: coarse)');
    if (coarse && coarse.matches) return true;
    return typeof navigator !== 'undefined' && navigator !== null && navigator.maxTouchPoints > 0;
  } catch (err) {
    // 媒体查询不可用的极简宿主：按桌面处理，绝不让适配逻辑挡住信息栏本身。
    return false;
  }
}

// 收集栏内各字段的 hover 明细（title 原文，与桌面端看到的是同一份文案）。
// 只收「当前真正可见」的节点：简洁模式收起的原生行高度为 0，不能把用户已收起的明细再列出来；
// 同一段文案只列一次（嵌套节点会重复），顺序即字段在栏内的视觉顺序。
function collectInfoBarDetails(rootEl) {
  if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return [];
  const nodes = rootEl.querySelectorAll('[title]');
  const seen = new Set();
  const out = [];
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    const raw = el.getAttribute('title');
    if (typeof raw !== 'string') continue;
    const text = raw.trim();
    if (text.length === 0 || seen.has(text)) continue;
    // 标题与可见文本逐字相同 = 这行没有额外信息（如自定义文字），不占面板篇幅。
    const visibleText = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (visibleText === text.replace(/\s+/g, ' ').trim()) continue;
    let node = el;
    let visible = true;
    while (node && node !== rootEl) {
      let rect = null;
      try { if (typeof node.getBoundingClientRect === 'function') rect = node.getBoundingClientRect(); } catch (err) { rect = null; }
      if (rect && (!(rect.width > 0) || !(rect.height > 0))) { visible = false; break; }
      let style = null;
      try {
        if (typeof window !== 'undefined' && window && typeof window.getComputedStyle === 'function') style = window.getComputedStyle(node);
      } catch (err) { style = null; }
      if (style && (style.visibility === 'hidden' || style.display === 'none')) { visible = false; break; }
      node = node.parentElement;
    }
    if (!visible) continue;
    seen.add(text);
    out.push(text);
  }
  return out;
}

// ---------- DSH Go 皮肤层门控（2026-11-12，只做门控与信号归一，不含视觉） ----------
// DSH Go 的网页版/整页 WebView 岛会在 <html> 上留下三种信号之一：
//   ① data-dsh-app-layout（网页版：drawer / desktop，见 dsh-Go assets/web/dsh_web_phone.js）
//   ② data-dsh-go-island（若宿主直接注入）
//   ③ location.hash 里的 dsh-go-island= 片段，或注入的 window.DshGoIsland 通道（整页岛）
// 这里把 ②③ 归一成 data-dsh-go-island 属性，CSS 与 JS 共用同一个信号；桌面浏览器三者皆无，
// 属性不存在 → 皮肤层不生效（桌面像素不变）。视觉规则等 design-go v2 稿再落地。
function dshGoSurfaceEnabled() {
  try {
    if (typeof document === 'undefined' || !document || !document.documentElement) return false;
    const root = document.documentElement;
    if (root.getAttribute('data-dsh-app-layout') !== null) return true;
    if (root.getAttribute('data-dsh-go-island') !== null) return true;
    let island = false;
    try {
      island = typeof window !== 'undefined' && window && typeof window.DshGoIsland !== 'undefined';
    } catch (err) { island = false; }
    if (!island && typeof window !== 'undefined' && window && window.location) {
      island = String(window.location.hash || '').indexOf('dsh-go-island=') !== -1;
    }
    if (island) {
      try { root.setAttribute('data-dsh-go-island', '1'); } catch (err) { /* 写不了属性就只靠 JS 判定 */ }
      return true;
    }
    return false;
  } catch (err) {
    return false;
  }
}
// DSH Go 形态：只要在 DSH Go 表面内就套 Go 皮肤，不再额外要求触屏。
// DSH Go 跑在平板、大窗或被鼠标操作时依然是 DSH Go，不能退回桌面那条双行 pill；
// 尺寸差异交给 CSS 断点（≤360 / 常规 / ≥600），形态与行为保持一套。
// 桌面 DSH 没有上面任何一个信号，dshGoSurfaceEnabled() 为 false，像素不变。
function dshGoCompactEnabled() {
  return dshGoSurfaceEnabled();
}

// 余额悬停明细（2026-10-07 用户拍板）：底栏只放得下一个总数，但用户想知道其中「充的钱」与
// 「送的钱」各是多少 —— 两者的来源与规则不同，并成一个数就分不清了。
// 文案与 DSH 设置页逐字对齐（充值余额 / 赠金余额，见 src/locales.js）：宿主已经这么叫，
// 插件换一套说法只会让同一个数在同一个界面上有两个名字。
// 展开条件只有一条「赠金为正」：
//   · 赠金为 0 时（大多数服务商没有赠金概念）多出来的两行只是把同一个数字说三遍；
//   · 首行直接沿用调用方给的既有文案，不展开时与老版本逐字一致 —— 零回归。
// 金额取不到（老快照 / 非数字形态）按 0 处理：宁可少显示一行明细，也不猜一个数。
function balanceHoverLines(baseTitle, data, symbol, translate, format) {
  const lines = [baseTitle];
  if (!data || typeof data !== 'object') return lines;
  const granted = typeof data.granted === 'number' && isFinite(data.granted) ? data.granted : 0;
  if (!(granted > 0)) return lines;
  const toppedUp = typeof data.toppedUp === 'number' && isFinite(data.toppedUp) ? data.toppedUp : 0;
  lines.push(translate('ui.balanceDetailToppedUp', { symbol: symbol, value: format(toppedUp) }));
  lines.push(translate('ui.balanceDetailGranted', { symbol: symbol, value: format(granted) }));
  return lines;
}

// 两处样式安装函数各自先探 DOM（无 DOM 的宿主启动路径上直接返回空 disposer，绝不抛）：
// 有意各写一遍而不抽 helper——两个函数都会被测试单独抽出求值（installStyles 走切片、
// bibSetInstallStyles 走单函数抽取），helper 在抽离求值时不可见（localizeHostText 自包含原则）；
// 改一处必须改另一处， tests/test-static-client.cjs 把两处同时锁死。
function installStyles() {
  if (typeof document === 'undefined' || !document
    || typeof document.querySelector !== 'function'
    || typeof document.createElement !== 'function' || !document.head) return function () {};
  const id = 'dsh-bottom-info-bar';
  const existing = document.querySelector('style[data-plugin-css="' + id + '"]');
  if (existing !== null) return function () {};
  const style = document.createElement('style');
  style.dataset.plugin = 'dsh-bottom-info-bar';
  style.dataset.pluginCss = id;
  style.textContent = `
      /* 样式源约定（P1-20 收尾）：信息栏只用 --bi-*，设置页只用 --bib-*，色板/状态色共用同一套。
         两边零交叉引用是测出来的（见测试），不是约出来的——新规则不许串台，串了测试会红。 */
      /* 垂直节奏只有 --bi-line 一个来源：两行永远相邻，行间间距恒为 0（无 gap、无 margin）。
         宽度取宿主的内容宽度令牌（确定值），而不是让 fit-content 的 dock 按内容反推宽度——
         否则「文字变长 → 根节点变宽 → 另一行换行时机改变」会让版式随内容抖动。
         本节点是 column flex + 两个 flex:none 的行：既不会被拉伸/压扁，也不会增长；
         justify-content / align-content 双双收尾（flex 与 grid 各认一个），
         保证「万一祖先强行给出多余高度」时，多余部分只会落在第一行之上（栏外侧），
         绝不会落在两行之间——那正是用户看到的「间距异常扩大」。
         align-self / height 是防拉伸护栏，让本节点高度只由内容决定。
         宽度与字号都必须是「宿主的确定值」，且不得再叠加任何近似推导：
         · 宽度取 --dsh-chat-content-width。宿主侧 --dsh-composer-card-max-width = 内容宽度 + 32px，
           而卡片自身左右各有 --dsh-composer-side-clearance(16px) 内边距，两者相抵 ——
           **卡片的文字区宽度恰好等于内容宽度**，也就是本节点的宽度。
           所以本节点左右内边距必须是 0：再补 clearance+16px 属于把已经算过的账算第二遍，
           可用宽度白白少 64px（2026-09-25 用户报「能一行显示却换行」的直接原因）。
         · 字号取 --dsh-content-font-size-secondary（宿主次级字号），行高 = 基础 20px + 宿主的字号增量。
           不得写死 px：宿主提供字号设置，写死会让信息栏在用户调大字号后仍停在旧尺寸。 */
      /* 视觉胶囊配色是固定值而非色板变量：色板蓝在深色主题会翻成 #66a3ff，而胶囊的白字对比度是按 #0057ff 实测的，跟随翻转会跌破 4.5:1。 */
      .bi-root { --bi-vision-border: #0044cc; --bi-vision-bg: #0057ff; --bi-label-primary: var(--dsw-alias-label-primary, #333); --bi-label-supporting: #3f444a; --bi-separator: var(--dsw-alias-label-tertiary, rgba(128,128,128,0.5)); --bi-state-price-low: #087f5b; --bi-state-alert: #d92d20; --bi-line: calc(20px + var(--dsh-content-font-delta-secondary, 0px)); --bi-extra-h: var(--bi-line); text-align: center; box-sizing: border-box; width: var(--dsh-chat-content-width, 100%); max-width: 100%; padding: 4px 0px 0px; margin: 0 auto; display: flex; flex-direction: column; justify-content: flex-end; align-content: end; align-items: stretch; gap: 0; align-self: center; height: auto; font-size: var(--dsh-content-font-size-secondary, 13px); line-height: var(--bi-line); color: var(--bi-label-supporting); font-variant-numeric: tabular-nums; cursor: pointer; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
      .bi-root[data-density-saving="true"] { cursor: progress; }
      /* Keep native entries in the real host outlet: no copied dialog or private API.
         Visual order (user decision 2026-10-17): the native line on top, the plugin line below.
         DOM order cannot express this because it follows registration priority, so flex order
         lifts the plugin row to the second line while the native entries keep order 0. */
      [data-composer-dock]:has(.bi-root[data-native-pills="true"]) { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; column-gap: 12px; row-gap: 0; }
      [data-composer-dock]:has(.bi-root[data-native-pills="true"]) > [data-slot="conversation.composer.dock"] { display: contents; }
      [data-composer-dock] .bi-root[data-native-pills="true"] { flex: 0 0 100%; width: 100%; min-width: 0; order: 1; }
      [data-composer-dock]:has(.bi-root[data-native-pills="true"]) [data-composer-stat] { order: 0; min-width: 0; max-width: 100%; max-height: calc(22px + var(--dsh-content-font-delta-secondary, 0px)); overflow: hidden; opacity: 1; visibility: visible; transition: max-height 160ms cubic-bezier(0.2, 0, 0, 1), opacity 120ms linear, visibility 0s linear 0s; }
      /* 简洁模式收合原生那一行：和旧宿主统计行同一套节奏（160ms 高度 + 120ms 淡出）。
         原生按钮由宿主渲染、插件不能包一层容器，因此收合落在每个 [data-composer-stat] 上：
         高度归零 → 整条 flex 行高随之归零，行序仍是「原生在上、插件在下」。
         visibility 延迟到高度动画结束后才隐藏，既保留过渡又让隐藏按钮退出 Tab 序与读屏树。 */
      [data-composer-dock]:has(.bi-root[data-native-pills="true"][data-density="compact"]) [data-composer-stat] { max-height: 0px; opacity: 0; visibility: hidden; pointer-events: none; transition: max-height 160ms cubic-bezier(0.2, 0, 0, 1), opacity 120ms linear, visibility 0s linear 160ms; }
      @media (prefers-reduced-motion: reduce) {
        [data-composer-dock]:has(.bi-root[data-native-pills="true"]) [data-composer-stat] { transition: none; }
      }
      /* 两个原生按钮各自的开关：只隐藏对应入口，不碰 Harness 的组件与弹窗。
         属性挂在 documentElement 上，因此插件行全部关闭、根节点不渲染时开关照样生效。 */
      [data-bi-native-hidden~="activity"] [data-composer-dock] [data-composer-stat="activity"],
      [data-bi-native-hidden~="usage"] [data-composer-dock] [data-composer-stat="usage"] { display: none; }
      /* 以 DSH 实际外观属性切换，避免用户在 DSH 内手动选择外观时与系统偏好失配。 */
      body[data-ds-dark-theme] .bi-root { --bi-label-supporting: var(--dsw-alias-label-secondary, #cfd3d6); --bi-state-price-low: #86efac; --bi-state-alert: #ff6961; }
      /* 系统要求增强对比度时，浅色使用更深的同语义色；深色仅提高尚未达到 7:1 的警示红。 */
      @media (prefers-contrast: more) { body:not([data-ds-dark-theme]) .bi-root { --bi-state-price-low: #05603a; --bi-state-alert: #ad1717; } body[data-ds-dark-theme] .bi-root { --bi-state-alert: #ff7770; } }
      .bi-native-row { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; width: 100%; }
      /* 密度切换只收合完整模式独有的原生统计行：160ms 足以表达层级变化，又不会拖慢连续操作。
         高度必须是「确定值」：full = 原生行实测高度（--bi-extra-h，默认一行），compact = 0px。
         严禁改用 fr 轨道（grid-template-rows: 1fr/0fr）收合：fr 轨道会吸收容器的自由空间，
         一旦祖先被拉伸或拿到确定高度，那段自由空间就正好落在两行之间变成凭空的空隙
         （2026-09-23 用户报告的「偶发间距异常扩大」就是这一形态：文字仍贴在行首，下面多出一段空白）。 */
      .bi-root > .bi-density-extra { flex: none; display: block; height: var(--bi-extra-h); overflow: hidden; opacity: 1; transition: height 160ms cubic-bezier(0.2, 0, 0, 1), opacity 120ms linear; }
      .bi-root[data-density="compact"] > .bi-density-extra { height: 0px; opacity: 0; }
      @media (prefers-reduced-motion: reduce) { .bi-density-extra { transition: none; } }
      /* 整条信息栏始终作为一个居中的内容组；不会超过上方对话框的内容宽度。 */
      .bi-root > .bi-row2 { flex: none; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; width: 100%; }
      .bi-native-row > span, .bi-row2 > span { white-space: nowrap; }
      /* 圆环与最后一个内容节点同组：换行时一起走，绝不单独占一行（见 attachContextMeter） */
      .bi-tail { display: inline-flex; align-items: center; flex: 0 0 auto; max-width: 100%; white-space: nowrap; }
      /* 只有模型组可在窄宽度折行；服务商与模型详情仍成组，不会让圆点落在行尾。 */
      .bi-row2 > .bi-model-group { white-space: normal; }
      /* 组间 6px、模型内部圆点 4px：保留分组层级，同时避免过大的留白把这一行文字拉散。 */
      .bi-sep { color: var(--bi-separator); margin: 0 6px; }
      /* 服务商名等一般强调：加粗 600 */
      .bi-root b { color: var(--bi-label-primary); font-weight: 600; }
      /* 数字：加粗 700（余额/倒计时/本会话花费/原生统计数字） */
      .bi-root b.bi-num { font-weight: 700; }
      /* 标签与数据不用字符空格拼接：统一由 4px 布局间距控制，避免中英文/数字字宽造成忽松忽紧。 */
      .bi-metric { display: inline-flex; align-items: baseline; white-space: nowrap; }
      .bi-metric-data { margin-left: 4px; }
      /* 状态标签用 600；核心数值才用 700，避免颜色、字重双重过度强调。 */
      .bi-peak    { color: var(--bi-state-alert); font-weight: 600; }
      .bi-offpeak { color: var(--bi-state-price-low); font-weight: 600; }
      /* 状态标签统一软底胶囊（2026-11-12 重设计，与 DSH 原生状态徽章同语言）：
         底色由文字色派生（color-mix currentColor 14%）—— 字段自定义色照常生效（改色时底色跟着走），
         明暗主题都不引入新的前景/背景配对；去掉旧 1px 描边胶囊，色块自成形，更轻、更原生。
         高度锁 16px；vertical-align: middle 让 16px 胶囊在 20px 文字行里取文本的光学中心，
         不再因 top 对齐把上沿顶出整行（2026-11-13 用户报告的「重启生效」上沿超出）。
         超长引导文案缩略、完整说明保留在 title 悬停。 */
      .bi-err, .bi-stale { display: inline-flex; align-items: center; box-sizing: border-box; flex: 0 1 auto; min-width: 0; max-width: 100%; height: 16px; padding: 0 7px; border-radius: 999px; background: color-mix(in srgb, currentColor 14%, transparent); color: var(--bi-state-alert); font-weight: 600; line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; vertical-align: middle; }
      .bi-muted{ color: var(--bi-label-supporting); }
      /* 低余额/低额度是数值的状态修饰，而非独立组件：无框“低”字避免制造第二个视觉焦点。 */
      .bi-low-status { margin-left: 3px; color: var(--bi-state-alert); font-weight: 600; }
      .bi-root b.bi-alert-num, .bi-root b.bi-quota-low { color: var(--bi-state-alert); font-weight: 700; }
      /* 新版本需要用户处理：与其它提醒统一用鲜红警示色，不伪装成链接。
         只用手型光标作提示——不加下划线、不改颜色，保持「告警」而非「链接」的语义
         （test-update-check 有「无下划线」的专项断言）。 */
      .bi-update{ color: var(--bi-state-alert); font-weight: 600; cursor: pointer; }
      /* 自更新状态短标记：只在「已下载待重启」或「上次自动更新失败」时出现，重启/修复后自动消失。
         与 .bi-update 区分：它不需要用户点击，用默认光标 + 软底胶囊（同 .bi-err 语法），
         明确「这是状态标签，不是可点链接」。失败态用更高浓度底色分层，不换颜色不加字重。 */
      /* 与 .bi-err/.bi-stale 同一套垂直居中口径：16px 胶囊按文本光学中心对齐，不再上沿顶出。 */
      .bi-update-badge{ margin-left: 6px; display: inline-flex; align-items: center; box-sizing: border-box; flex: 0 1 auto; min-width: 0; max-width: 100%; height: 16px; padding: 0 7px; border: 0; border-radius: 999px; background: color-mix(in srgb, currentColor 14%, transparent); color: var(--bi-state-alert); font-weight: 600; line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; vertical-align: middle; cursor: default; }
      /* 胶囊的字段容器撑满当前行高并 flex 居中：不同字号下行高会变成 20/24/…，
         vertical-align: middle 仍会低 0.6–1.1px；这里直接按行高中线对齐，和左右文字同一条中线。
         只作用于两个更新标记字段，不碰其它 data-field 的文本基线。 */
      .bi-row2 span[data-field="updateNotice"], .bi-row2 span[data-field="updateFailure"] { display: inline-flex; align-items: center; height: var(--bi-line); }
      /* 失败态比「待重启」（可预期的正常流程）更需要被看见：底色浓度分层（24% vs 14%）。 */
      .bi-update-badge--error{ background: color-mix(in srgb, currentColor 24%, transparent); }
      /* 更新亮点一句话（2026-12-23 方向一）：纯文字、无底无框无卡，与余额/本会话同级；
         限宽省略防撑爆，窄栏先藏文字只留 ×（余额花费不动）。 */
      .bi-whats-new{ display: inline-flex; align-items: center; min-width: 0; max-width: 220px; color: var(--bi-label-secondary, inherit); white-space: nowrap; }
      .bi-whats-new-text{ min-width: 0; overflow: hidden; text-overflow: ellipsis; }
      .bi-whats-new-x{ flex: none; margin-left: 5px; padding: 2px 3px; border: 0; background: none; color: var(--bi-label-tertiary, inherit); font: inherit; font-size: 11px; line-height: 1; cursor: pointer; }
      @media (max-width: 560px) { .bi-whats-new-text{ display: none; } }
      /* 设置页更新记录：折叠行 + 黑点（有没看过的新条目），条目左标题右版本日期退后。 */
      .bib-set-wn-dot{ display: inline-block; width: 6px; height: 6px; margin-left: 7px; border-radius: 50%; background: var(--dsw-alias-label-primary); vertical-align: 2px; }
      .bib-set-wn-entry{ display: flex; align-items: baseline; justify-content: space-between; gap: 16px; padding: 5px 0; }
      .bib-set-wn-meta{ flex: none; color: var(--dsw-alias-label-tertiary); font-size: 12px; }
      /* 视觉能力是模型属性，不是告警：电光蓝实色、白字；高度收紧到字形范围内，避免压过同一行文字。 */
      /* 服务商、圆点、视觉胶囊在同一 20px flex 行内居中，避免混用文字基线造成上下漂移。 */
      .bi-model-group { display: inline-flex; align-items: center; justify-content: center; flex-wrap: wrap; max-width: 100%; min-width: 0; min-height: var(--bi-line); vertical-align: top; }
      .bi-model-provider, .bi-model-dot { display: inline-flex; align-items: center; height: 16px; line-height: 14px; }
      .bi-model-detail { display: inline-flex; align-items: center; min-width: 0; max-width: 100%; }
      .bi-model-dot { margin: 0 4px; flex: 0 0 auto; }
      .bi-model-name { min-width: 0; overflow-wrap: anywhere; }
      .bi-vision { display: inline-flex; align-items: center; box-sizing: border-box; min-width: 0; max-width: 100%; height: 16px; margin: 0; padding: 0 6px; border: 1px solid var(--bi-vision-border); border-radius: 999px; color: #fff; background: var(--bi-vision-bg); font-size: 12px; font-weight: 600; line-height: 14px; white-space: nowrap; }
      .bi-vision-model { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
      .bi-vision-kind { flex: 0 0 auto; margin-left: 4px; }
      /* 会话目录未给出能力时，保留模型名称；只等待能力标识，不猜测为文本模型。 */
      .bi-model-capability-pending { pointer-events: none; }
      /* 读屏说明不参与视觉排版。 */
      .bi-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
      /* v1.9.0 PR2 预设色板：浅色默认 → 深色覆盖 → 增强对比三套成对（与现有语义色同一套规则）；设置页共用 .bib-set-root 取同一色板 */
      .bi-root, .bib-set-root { --bi-palette-red: #d92d20; --bi-palette-green: #087f5b; --bi-palette-blue: #0044cc; --bi-palette-purple: #6941c6; --bi-palette-orange: #b54708; --bi-palette-neutral: var(--dsw-alias-label-primary, var(--bi-label-primary, #333)); }
      body[data-ds-dark-theme] .bi-root, body[data-ds-dark-theme] .bib-set-root { --bi-palette-red: #ff6961; --bi-palette-green: #86efac; --bi-palette-blue: #66a3ff; --bi-palette-purple: #b19cf7; --bi-palette-orange: #fdb022; }
      @media (prefers-contrast: more) { body:not([data-ds-dark-theme]) .bi-root, body:not([data-ds-dark-theme]) .bib-set-root { --bi-palette-red: #ad1717; --bi-palette-green: #05603a; --bi-palette-blue: #003399; --bi-palette-purple: #4a1fb8; --bi-palette-orange: #7a2e0e; } body[data-ds-dark-theme] .bi-root, body[data-ds-dark-theme] .bib-set-root { --bi-palette-red: #ff7770; --bi-palette-blue: #80b3ff; --bi-palette-purple: #c9b8ff; --bi-palette-orange: #ffcc80; } }
      /* 上下文占用圆环（接管 DSH 原生 ContextMeter）：几何、字体、字号、圆角与原生逐条对齐，
         唯一的变化是它现在住在信息栏主行最右端，与这一行文字共用同一条基线。 */
      .bi-ctx { display: inline-flex; align-items: center; flex: 0 0 auto; margin-left: 8px; }
      /* 颜色走字段体系：容器带 data-field，描边用 currentColor，因此换色只改一处（未自定义时回退原生弱提示色）。 */
      .bi-ctx-trigger { display: inline-flex; align-items: center; gap: 6px; flex: none; margin: 0; padding: 1px 8px; border: none; border-radius: 24px; background: 0 0; color: inherit; font-family: inherit; font-size: var(--dsh-content-font-size-secondary, 13px); font-variant-numeric: tabular-nums; line-height: var(--bi-line); white-space: nowrap; cursor: pointer; }
      .bi-ctx-trigger:hover, .bi-ctx-trigger[aria-expanded="true"] { background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.14)); color: var(--bi-label-primary); }
      .bi-ctx-ring { flex: none; display: block; }
      .bi-ctx-track { fill: none; stroke: var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.35)); stroke-width: 2px; }
      .bi-ctx-fill { fill: none; stroke: currentColor; stroke-width: 2px; stroke-linecap: round; }
      /* 构成明细面板：与原生 ContextMeter 面板同构（264px 宽 / 12px 内边距 / 12px 圆角 / 4px 构成条）。
         宽度另见 CONTEXT_PANEL_WIDTH（JS 定位算法用同一数值，两处改必须一起改）。 */
      /* 面板底色必须不透明（2026-09-24 用户报「面板透明、文字和底下的信息栏叠在一起看不清」）：
         宿主 --dsw-specific-menu 是带 alpha 的色（浅 #f8f9fa94 / 深 #30313680），且宿主菜单另有毛玻璃层，
         本面板悬在信息栏文字之上，直接用它必然透字。改用不透明的层级底色（浅 #fff / 深 #353638，随主题走），
         并保留宿主阴影；不引用任何可能带 alpha 的 token。 */
      .bi-ctx-panel { z-index: 1100; box-sizing: border-box; width: min(264px, calc(100vw - 24px)); padding: 12px; border: 0.5px solid var(--dsw-alias-border-l4, rgba(128, 128, 128, 0.28)); border-radius: 12px; background: var(--dsw-alias-bg-layer-3, #fff); color: var(--dsw-alias-label-secondary, #5a6169); box-shadow: var(--dsw-elevation-prominent, 0 8px 24px rgba(0, 0, 0, 0.18)); font-size: 12px; line-height: var(--bi-line); cursor: default; position: fixed; }
      .bi-ctx-panel-header { display: flex; align-items: center; gap: 6px; }
      .bi-ctx-panel-headline { color: var(--dsw-alias-label-tertiary, #8a9099); }
      .bi-ctx-panel-headline:empty { display: none; }
      .bi-ctx-panel-percent { color: var(--dsw-alias-label-primary, #1f2328); font-weight: 500; }
      .bi-ctx-panel-figures { margin-left: auto; color: var(--dsw-alias-label-primary, #1f2328); font-weight: 500; font-variant-numeric: tabular-nums; }
      .bi-ctx-panel-bar { display: flex; gap: 1px; height: 4px; margin: 10px 0 12px; border-radius: 999px; background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.14)); overflow: hidden; }
      .bi-ctx-segment { flex: none; min-width: 2px; height: 100%; border-radius: 1px; background: var(--bi-ctx-tint, var(--dsw-alias-label-tertiary, #8a9099)); }
      .bi-ctx-seg-system { --bi-ctx-tint: var(--dsw-static-neutral-bluish-400, #a5b4fc); }
      .bi-ctx-seg-tools { --bi-ctx-tint: #a78bfa; }
      .bi-ctx-seg-messages { --bi-ctx-tint: var(--dsw-static-blue-450, #3b7bfa); }
      .bi-ctx-panel-rows { display: block; margin: 6px 0 0; }
      .bi-ctx-panel-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 2px 0; }
      .bi-ctx-panel-row dt { display: flex; align-items: center; color: var(--dsw-alias-label-secondary, #5a6169); }
      .bi-ctx-panel-row dd { margin: 0; color: var(--dsw-alias-label-primary, #1f2328); font-variant-numeric: tabular-nums; }
      .bi-ctx-swatch { display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 2px; background: var(--bi-ctx-tint, var(--dsw-alias-label-tertiary, #8a9099)); }
      /* 圆环已由本插件接管：隐藏信息栏所在 dock 里的原生那一份，保证屏幕上有且只有一个圆环。
         不绑 DSH 的哈希类名，只认结构——「同一个 dock 行 + 直接子级 span + 内含 14px 圆环按钮」，
         并要求该 span 内不含本插件信息栏（避免误伤包着信息栏的插槽包装元素）。 */
      [class*="_dock"]:has(.bi-root) > span:not(:has(.bi-root)):has(button[aria-haspopup="dialog"] svg[viewBox="0 0 14 14"]) { display: none !important; }
      /* ---------- 触屏点按明细（hover 不可用时的替代路径，2026-11-12） ----------
         只有组件判定为触屏（hover 不可用 / coarse pointer）时才渲染这个面板；桌面端没有这个 DOM，
         像素零变化。面板是信息栏的兄弟节点、在文档流里展开（不 position:fixed），因此不会盖住
         输入框，也不依赖任何浮层定位；明细内容就是各字段原有的 title 文案。 */
      .bi-mobile-details { box-sizing: border-box; width: 100%; max-height: 40vh; overflow: hidden auto; overscroll-behavior: contain; flex: 0 0 100%; order: 2; margin: 4px 0 0; padding: 8px 12px; border-top: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.2)); color: var(--dsw-alias-label-secondary, #5a6169); font-size: var(--dsh-content-font-size-secondary, 13px); line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px)); text-align: left; user-select: text; -webkit-user-select: text; }
      .bi-mobile-details-list { margin: 0; padding: 0; list-style: none; }
      .bi-mobile-details-item { padding: 6px 0; white-space: pre-line; overflow-wrap: anywhere; }
      .bi-mobile-details-item + .bi-mobile-details-item { border-top: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.14)); }
      .bi-mobile-details-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
      .bi-mobile-details-button { flex: 1 1 140px; min-height: 44px; margin: 0; padding: 8px 12px; border: 1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.35)); border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary, #1f2328); font: inherit; line-height: 1.3; cursor: pointer; -webkit-tap-highlight-color: transparent; }
      .bi-mobile-details-button:active { background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.14)); }
      /* 手机宽度（含 320px 极窄）与横屏矮视口的基础适配：全部规则落在媒体查询里，
         桌面端一条都不生效（像素零变化）。几何仍取宿主令牌，插件只表达意图：
         触控目标、可折行、分隔符不悬空、安全区不重叠。 */
      @media (max-width: 480px), (orientation: landscape) and (max-height: 480px) {
        /* 触控目标：整栏本身是一个 role=button。DSH Go 网页版对 [data-slot="main"] 里的
           button/[role=button] 强制 44px（assets/web/dsh_web_phone.css）；独立移动浏览器没有
           这条，这里补同一意图。min-height 只在单行时生效（多行本来就高），
           上下内边距保持 4px，避免为了触控把整条底栏撑高。 */
        .bi-root { min-height: 44px; padding: 4px 0 max(4px, env(safe-area-inset-bottom, 0px)); justify-content: center; }
        /* 折行：桌面上「一个字段组不拆行」是版式；窄屏下单个 nowrap 组（长模型名、三个订阅窗口、
           长错误提示、自定义文字）会撑破容器。允许组内折行，桌面端不变。 */
        .bi-root > .bi-row2 > span:not(.bi-tail) { white-space: normal; overflow-wrap: anywhere; }
        /* 分隔符是独立 flex 项：折行时会孤零零落在行首或行尾（320px 实测每行都有）。
           窄屏改用间距分组（组间 8px），分隔符不参与排版；圆环尾巴仍整体不折行，
           避免圆环被单独挤到下一行（2026-09-24 修过的回归）。 */
        .bi-root > .bi-row2, .bi-root > .bi-density-extra .bi-native-row { column-gap: 8px; }
        .bi-root > .bi-row2 > .bi-sep, .bi-root > .bi-density-extra .bi-native-row > .bi-sep { display: none; }
        /* 上下文圆环按钮原高 22px：用伪元素把命中区扩到 44px，而不把整行撑到 44px。
           DSH Go 网页版已由宿主对按钮强制 44px；独立移动浏览器用这条补同一意图。 */
        .bi-ctx-trigger { position: relative; }
        .bi-ctx-trigger::after { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 44px; transform: translateY(-50%); }
      }
      /* 横屏矮视口：把上下留白再压回一点，高度还给对话区。 */
      @media (orientation: landscape) and (max-height: 480px) {
        .bi-root { padding-top: 4px; padding-bottom: max(4px, env(safe-area-inset-bottom, 0px)); }
      }
      /* ---------- DSH Go 皮肤层：门控 + token（DESIGN-FINAL 定稿，只定义变量，不改现有视觉） ----------
         门控信号：:root[data-dsh-app-layout]（DSH Go 网页版）或 :root[data-dsh-go-island]
         （整页 WebView 岛，由模块级 dshGoSurfaceEnabled 从 hash / DshGoIsland 通道归一）。
         不再叠 pointer:coarse：DSH Go 在平板 / 大窗 / 鼠标环境里还是 DSH Go，皮肤跟着表面走，
         尺寸差异由断点处理。桌面 DSH 两者皆无 → 不生效，像素不变。
         数值唯一来源：.private/mobile-design/DESIGN-FINAL.md §1/§2/§3/§7（真机 412×915）。 */
      :root[data-dsh-app-layout], :root[data-dsh-go-island] {
        /* 颜色（§1） */
        --dshgo-accent: #4B67B4; --dshgo-accent-soft: #DEE8FF; --dshgo-danger: #A54743;
        --dshgo-bg-1: #F1F4FB; --dshgo-bg-2: #FAFBFE;
        --dshgo-surface: #FBFCFF; --dshgo-surface-low: #F6F9FE;
        --dshgo-ink: #1E232E; --dshgo-label: #4F5562; --dshgo-muted: #646974; --dshgo-faint: #646974; --dshgo-ghost: #A1A5AC;
        --dshgo-line: rgba(30, 35, 46, 0.07);
        --dshgo-card: rgba(255, 255, 255, 0.62); --dshgo-card-rim: rgba(255, 255, 255, 0.70);
        /* 卡片实体感：底色比页面背景亮一档 + 极轻投影，边界靠「亮 + 影 + 发丝线」三层，
           不靠色差（surface-low #F6F9FE 与背景 #FAFBFE 只差 4 个灰阶，白底上等于没有卡片）。 */
        --dshgo-card-bg: #FFFFFF;
        --dshgo-card-shadow: 0 1px 2px rgba(16, 24, 40, 0.05), 0 10px 24px -16px rgba(16, 24, 40, 0.26);
        /* 展开面板是「从卡片下方抽出的抽屉」：比卡片低一档，上层亮、下层沉，层次一眼分得开。 */
        --dshgo-sheet-bg: #F1F4FB;
        --dshgo-sheet-shadow: 0 12px 28px -20px rgba(16, 24, 40, 0.22);
        /* 几何（§3） */
        --dshgo-hairline: 0.5px;
        --dshgo-radius-card: 20px; --dshgo-radius-sheet: 28px; --dshgo-radius-control: 14px; --dshgo-radius-segment: 18px;
        --dshgo-page-x: 16px; --dshgo-config-page-x: 20px;
        --dshgo-gap: 8px; --dshgo-group-gap: 24px; --dshgo-card-pad: 16px; --dshgo-row-gap: 2px;
        --dshgo-row-h: 56px; --dshgo-row-h2: 64px; --dshgo-panel-row: 40px; --dshgo-panel-row2: 56px;
        --dshgo-switch-w: 52px; --dshgo-switch-h: 32px; --dshgo-switch-thumb: 28px;
        --dshgo-seg-h: 36px; --dshgo-seg-thumb: 30px;
        --dshgo-control-h: 44px;
        --dshgo-panel-max: 40vh;
        /* 字号 / 行高（§2） */
        --dshgo-font-title: 26px; --dshgo-font-panel-title: 16px; --dshgo-font-value: 16px;
        --dshgo-font-row: 15px; --dshgo-font-label: 14px; --dshgo-font-setting: 14px;
        --dshgo-font-desc: 13px; --dshgo-font-caption: 12px; --dshgo-font-micro: 11px;
        --dshgo-lh-value: 20px; --dshgo-lh-panel: 22px; --dshgo-lh-body: 1.4; --dshgo-lh-desc: 1.45;
        --dshgo-safe-bottom: var(--dsh-app-inset-bottom, env(safe-area-inset-bottom, 0px));
      }
      :root[data-dsh-app-layout] body[data-ds-dark-theme], :root[data-dsh-go-island] body[data-ds-dark-theme] {
        --dshgo-accent: #97B1F0; --dshgo-accent-soft: #2E3C5F; --dshgo-danger: #E69089;
        --dshgo-bg-1: #1D222C; --dshgo-bg-2: #171920;
        --dshgo-surface: #232730; --dshgo-surface-low: #232730;
        --dshgo-ink: #E6E9F0; --dshgo-label: #B6BBC5; --dshgo-muted: #9A9EA9; --dshgo-faint: #9A9EA9; --dshgo-ghost: #656971;
        --dshgo-line: rgba(230, 233, 240, 0.08);
        --dshgo-card: rgba(255, 255, 255, 0.05); --dshgo-card-rim: rgba(255, 255, 255, 0);
        /* 暗色里投影没有意义（背景比卡片更暗），修正一层：卡片比背景亮一档自身就是边界。 */
        --dshgo-card-bg: #232730; --dshgo-card-shadow: none;
        --dshgo-sheet-bg: #1F232C; --dshgo-sheet-shadow: none;
      }
      /* ---------- DSH Go 信息栏三列卡 + 展开面板（DESIGN-FINAL §3/§4/§5；无分割线） ----------
         只在 Go 表面内生效；三档断点：≤360 收边距降字号、360–599 定稿值、≥600 收版心居中。
         三列之间不画竖线：页边 16、间隙用 space-between 均分；卡内行间 2px 空隙、分组 16。 */
      /* 卡片与上方内容（DSH Go 宿主自带的原生统计行 / 对话区）之间留 8px 呼吸：
         宿主那行 pill 是它自己的 DOM，删不得，只能把卡片往下让一档，两者才不会粘成一片。 */
      /* 一个容器承载「条 + 明细」：收起时卡面在 strip 上，展开时卡面整个交给容器，
         strip 与 sheet 都变成内部区域（无边框、无间距、无第二层背景），
         所以展开后是同一张卡往下长，而不是条下面再摆一张卡。 */
      :root[data-dsh-app-layout] .bi-go-card, :root[data-dsh-go-island] .bi-go-card { display: block; width: calc(100% - var(--dshgo-page-x, 16px) * 2); box-sizing: border-box; margin: var(--dshgo-gap, 8px) auto 0; padding: 0; }
      :root[data-dsh-app-layout] .bi-go-card[data-open="1"], :root[data-dsh-go-island] .bi-go-card[data-open="1"] { overflow: hidden; border: var(--dshgo-hairline, 0.5px) solid var(--dshgo-line); border-radius: var(--dshgo-radius-card, 20px); background: var(--dshgo-card-bg, #FFFFFF); box-shadow: var(--dshgo-card-shadow, none); }
      :root[data-dsh-app-layout] .bi-root.bi-go-bar, :root[data-dsh-go-island] .bi-root.bi-go-bar { display: block; width: 100%; max-width: 100%; min-height: 0; padding: 0; margin: 0; box-sizing: border-box; cursor: pointer; text-align: left; }
      /* 三列卡已承载完整信息：原生统计行在 Go 模式整体隐藏（结构保留，靠 CSS 收合，不条件渲染）。 */
      :root[data-dsh-app-layout] .bi-root.bi-go-bar .bi-density-extra, :root[data-dsh-go-island] .bi-root.bi-go-bar .bi-density-extra { display: none; }
      /* 宿主 StatsPills 直挂在同一个 composer.dock slot 里，与插件根是兄弟；
         Go 模式下它的内容全部在「原生信息」分组里有了，样式又是宿主自己的，故收合。 */
      :root[data-dsh-app-layout] [data-slot="conversation.composer.dock"] > span:not([class*="bi-"]),
      :root[data-dsh-go-island] [data-slot="conversation.composer.dock"] > span:not([class*="bi-"]) { display: none !important; }
      :root[data-dsh-app-layout] .bi-go-row2, :root[data-dsh-go-island] .bi-go-row2 { display: block; width: 100%; }
      :root[data-dsh-app-layout] .bi-go-strip, :root[data-dsh-go-island] .bi-go-strip { display: flex; align-items: center; justify-content: space-between; gap: 10px; box-sizing: border-box; width: 100%; height: 56px; padding: 0 16px; border: var(--dshgo-hairline, 0.5px) solid var(--dshgo-line); border-radius: var(--dshgo-radius-card, 20px); background: var(--dshgo-card-bg, #FFFFFF); box-shadow: var(--dshgo-card-shadow, none); overflow: hidden; -webkit-tap-highlight-color: transparent; transition: background-color 120ms linear; }
      :root[data-dsh-app-layout] .bi-go-strip:active, :root[data-dsh-go-island] .bi-go-strip:active { background: color-mix(in srgb, var(--dshgo-ink) 6%, var(--dshgo-card-bg, #FFFFFF)); }
      /* 三列按内容宽度排布，再用 space-between 均分剩余空间：
         首列贴左页边、末列贴右页边、三块之间的两个间隙严格相等。
         如果用等分网格再各自左对齐，末列内容短的时候右边就会空出一大块。 */
      :root[data-dsh-app-layout] .bi-go-col, :root[data-dsh-go-island] .bi-go-col { display: flex; flex: 0 1 auto; flex-direction: column; align-items: flex-start; justify-content: center; min-width: 0; max-width: calc((100% - 20px) / 3); padding: 0; }
      :root[data-dsh-app-layout] .bi-go-col:last-child, :root[data-dsh-go-island] .bi-go-col:last-child { align-items: flex-end; text-align: right; }
      /* 列内元素按内容收缩（不撑满列宽），但不得超过列宽，省略号才会正常出现。 */
      :root[data-dsh-app-layout] .bi-go-col > .bi-go-cap, :root[data-dsh-go-island] .bi-go-col > .bi-go-cap,
      :root[data-dsh-app-layout] .bi-go-col > .bi-go-val, :root[data-dsh-go-island] .bi-go-col > .bi-go-val,
      :root[data-dsh-app-layout] .bi-go-col > .bi-go-ringrow, :root[data-dsh-go-island] .bi-go-col > .bi-go-ringrow { max-width: 100%; }
      :root[data-dsh-app-layout] .bi-go-cap, :root[data-dsh-go-island] .bi-go-cap { margin-bottom: 2px; font-size: var(--dshgo-font-caption, 12px); font-weight: 500; line-height: 16px; letter-spacing: 0.2px; color: var(--dshgo-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      :root[data-dsh-app-layout] .bi-go-val, :root[data-dsh-go-island] .bi-go-val { font-size: var(--dshgo-font-value, 16px); font-weight: 600; line-height: var(--dshgo-lh-value, 20px); color: var(--dshgo-ink); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      :root[data-dsh-app-layout] .bi-go-val--shrink, :root[data-dsh-go-island] .bi-go-val--shrink { font-size: 11px; letter-spacing: -0.5px; }
      :root[data-dsh-app-layout] .bi-go-val--low, :root[data-dsh-go-island] .bi-go-val--low { color: var(--dshgo-danger); }
      :root[data-dsh-app-layout] .bi-go-ph, :root[data-dsh-go-island] .bi-go-ph { display: block; width: 64px; max-width: 100%; height: 10px; margin-top: 6px; border-radius: 4px; background: var(--dshgo-ghost); opacity: 0.34; }
      :root[data-dsh-app-layout] .bi-go-ringrow, :root[data-dsh-go-island] .bi-go-ringrow { display: flex; align-items: center; gap: 5px; min-width: 0; }
      :root[data-dsh-app-layout] .bi-go-ring, :root[data-dsh-go-island] .bi-go-ring { flex: none; display: block; }
      :root[data-dsh-app-layout] .bi-go-ring-track, :root[data-dsh-go-island] .bi-go-ring-track { stroke: var(--dshgo-line); }
      :root[data-dsh-app-layout] .bi-go-ring-fill, :root[data-dsh-go-island] .bi-go-ring-fill { stroke: var(--dshgo-accent); }
      /* 展开面板：卡内无分割线（行间 2px、分组 16）；动作行无上边框，靠 16 上间距 + 右对齐。 */
      :root[data-dsh-app-layout] .bi-go-sheet, :root[data-dsh-go-island] .bi-go-sheet { flex: 0 0 100%; order: 2; box-sizing: border-box; display: flex; flex-direction: column; max-height: var(--dshgo-panel-max, 40vh); margin: var(--dshgo-gap, 8px) 0 0; overflow: hidden; border: var(--dshgo-hairline, 0.5px) solid var(--dshgo-line); border-radius: var(--dshgo-radius-sheet, 28px); background: var(--dshgo-sheet-bg, #F1F4FB); box-shadow: var(--dshgo-sheet-shadow, none); color: var(--dshgo-ink); text-align: left; }
      :root[data-dsh-app-layout] .bi-go-card[data-open="1"] .bi-go-strip, :root[data-dsh-go-island] .bi-go-card[data-open="1"] .bi-go-strip { border: 0; border-radius: 0; box-shadow: none; background: transparent; }
      :root[data-dsh-app-layout] .bi-go-card[data-open="1"] .bi-go-strip:active, :root[data-dsh-go-island] .bi-go-card[data-open="1"] .bi-go-strip:active { background: transparent; }
      :root[data-dsh-app-layout] .bi-go-card[data-open="1"] .bi-go-sheet, :root[data-dsh-go-island] .bi-go-card[data-open="1"] .bi-go-sheet { margin: 0; border: 0; border-radius: 0; box-shadow: none; background: transparent; }
      :root[data-dsh-app-layout] .bi-go-sheet-head, :root[data-dsh-go-island] .bi-go-sheet-head { display: flex; align-items: center; justify-content: space-between; min-height: 48px; padding: 0 8px 0 16px; flex: none; }
      :root[data-dsh-app-layout] .bi-go-sheet-title, :root[data-dsh-go-island] .bi-go-sheet-title { font-size: var(--dshgo-font-panel-title, 16px); font-weight: 600; line-height: 1.4; color: var(--dshgo-ink); }
      :root[data-dsh-app-layout] .bi-go-sheet-body, :root[data-dsh-go-island] .bi-go-sheet-body { flex: 1 1 auto; min-height: 0; padding: 0 16px 16px; overflow: hidden auto; overscroll-behavior: contain; }
      :root[data-dsh-app-layout] .bi-go-sheet-body[data-more="1"], :root[data-dsh-go-island] .bi-go-sheet-body[data-more="1"] { -webkit-mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - 24px), transparent 100%); mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - 24px), transparent 100%); }
      :root[data-dsh-app-layout] .bi-go-sec, :root[data-dsh-go-island] .bi-go-sec { margin-top: var(--dshgo-section-gap, 16px); }
      :root[data-dsh-app-layout] .bi-go-sec:first-child, :root[data-dsh-go-island] .bi-go-sec:first-child { margin-top: 0; }
      :root[data-dsh-app-layout] .bi-go-sec-lbl, :root[data-dsh-go-island] .bi-go-sec-lbl { margin: 0 0 4px; font-size: var(--dshgo-font-caption, 12px); font-weight: 600; line-height: 16px; letter-spacing: 0.4px; color: var(--dshgo-muted); }
      :root[data-dsh-app-layout] .bi-go-rows, :root[data-dsh-go-island] .bi-go-rows { display: flex; flex-direction: column; gap: var(--dshgo-row-gap, 2px); }
      :root[data-dsh-app-layout] .bi-go-row, :root[data-dsh-go-island] .bi-go-row { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; min-height: var(--dshgo-panel-row, 40px); padding: 8px 0; box-sizing: border-box; }
      :root[data-dsh-app-layout] .bi-go-row--sub, :root[data-dsh-go-island] .bi-go-row--sub { min-height: var(--dshgo-panel-row2, 56px); align-items: flex-start; }
      :root[data-dsh-app-layout] .bi-go-k, :root[data-dsh-go-island] .bi-go-k { flex: none; font-size: var(--dshgo-font-label, 14px); line-height: var(--dshgo-lh-panel, 22px); color: var(--dshgo-muted); }
      :root[data-dsh-app-layout] .bi-go-v-wrap, :root[data-dsh-go-island] .bi-go-v-wrap { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; min-width: 0; text-align: right; }
      :root[data-dsh-app-layout] .bi-go-v, :root[data-dsh-go-island] .bi-go-v { font-size: var(--dshgo-font-row, 15px); font-weight: 600; line-height: var(--dshgo-lh-panel, 22px); color: var(--dshgo-ink); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
      :root[data-dsh-app-layout] .bi-go-v--low, :root[data-dsh-go-island] .bi-go-v--low { color: var(--dshgo-danger); }
      :root[data-dsh-app-layout] .bi-go-small, :root[data-dsh-go-island] .bi-go-small { font-size: var(--dshgo-font-caption, 12px); font-weight: 400; line-height: 16px; color: var(--dshgo-muted); }
      :root[data-dsh-app-layout] .bi-go-progress, :root[data-dsh-go-island] .bi-go-progress { display: block; width: 132px; max-width: 100%; height: 4px; margin-top: 3px; border-radius: 2px; background: var(--dshgo-line); overflow: hidden; }
      :root[data-dsh-app-layout] .bi-go-progress-fill, :root[data-dsh-go-island] .bi-go-progress-fill { display: block; height: 100%; border-radius: 2px; background: var(--dshgo-accent); }
      :root[data-dsh-app-layout] .bi-go-progress--low .bi-go-progress-fill, :root[data-dsh-go-island] .bi-go-progress--low .bi-go-progress-fill { background: var(--dshgo-danger); }
      /* 额度行整行宽两段式：头行左窗口名/右百分比+倒计时，进度条铺满整行，消除右侧窄列留下的大片左空白。 */
      :root[data-dsh-app-layout] .bi-go-row--meter, :root[data-dsh-go-island] .bi-go-row--meter { flex-direction: column; align-items: stretch; justify-content: flex-start; gap: 6px; }
      :root[data-dsh-app-layout] .bi-go-meter-head, :root[data-dsh-go-island] .bi-go-meter-head { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; }
      :root[data-dsh-app-layout] .bi-go-meter-val, :root[data-dsh-go-island] .bi-go-meter-val { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
      :root[data-dsh-app-layout] .bi-go-row--meter .bi-go-progress, :root[data-dsh-go-island] .bi-go-row--meter .bi-go-progress { width: 100%; margin-top: 0; }
      /* 标题行唯一动作「刷新」：15/600 accent、右对齐、44 热区（用户拍板 A：收起靠点信息栏本体）。 */
      :root[data-dsh-app-layout] .bi-go-act, :root[data-dsh-go-island] .bi-go-act { display: inline-flex; align-items: center; min-height: 44px; margin-left: auto; padding: 0 8px; border: 0; border-radius: 12px; background: transparent; color: var(--dshgo-accent); font: inherit; font-size: 15px; font-weight: 600; cursor: pointer; }
      :root[data-dsh-app-layout] .bi-go-act:active, :root[data-dsh-go-island] .bi-go-act:active { opacity: 0.7; }
      :root[data-dsh-app-layout] .bi-go-empty, :root[data-dsh-go-island] .bi-go-empty { padding: 8px 0 4px; font-size: 13px; line-height: var(--dshgo-lh-value, 20px); color: var(--dshgo-muted); }
      /* ---------- DSH Go 窄屏自适应（≤360，SE 一档） ----------
         412 定稿的 12px 列内边距 + 16px 数值在 320 上放不下：可用宽只剩 60px，
         「¥123万」和「上下文用量」都会被省略号吞掉。窄屏收边距并各降一档字号，
         宁可小一档也不丢信息。必须写成组合媒体查询（CSS 不支持 @media 套 @media）。 */
      @media (max-width: 360px) {
        :root[data-dsh-app-layout] .bi-go-strip, :root[data-dsh-go-island] .bi-go-strip { gap: 8px; padding: 0 12px; }
        :root[data-dsh-app-layout] .bi-go-col, :root[data-dsh-go-island] .bi-go-col { max-width: calc((100% - 16px) / 3); }
        :root[data-dsh-app-layout] .bi-go-cap, :root[data-dsh-go-island] .bi-go-cap { font-size: 11px; letter-spacing: 0.1px; }
        :root[data-dsh-app-layout] .bi-go-val, :root[data-dsh-go-island] .bi-go-val { font-size: 15px; }
        :root[data-dsh-app-layout] .bi-go-val--shrink, :root[data-dsh-go-island] .bi-go-val--shrink { font-size: 12px; letter-spacing: -0.3px; }
        :root[data-dsh-app-layout] .bi-go-card[data-open="1"] .bi-go-strip, :root[data-dsh-go-island] .bi-go-card[data-open="1"] .bi-go-strip { border: 0; border-radius: 0; box-shadow: none; background: transparent; }
        :root[data-dsh-app-layout] .bi-go-card[data-open="1"] .bi-go-strip:active, :root[data-dsh-go-island] .bi-go-card[data-open="1"] .bi-go-strip:active { background: transparent; }
        :root[data-dsh-app-layout] .bi-go-card[data-open="1"] .bi-go-sheet, :root[data-dsh-go-island] .bi-go-card[data-open="1"] .bi-go-sheet { margin: 0; border: 0; border-radius: 0; box-shadow: none; background: transparent; }
        :root[data-dsh-app-layout] .bi-go-sheet-head, :root[data-dsh-go-island] .bi-go-sheet-head { padding: 0 8px 0 14px; }
      }
      /* ---------- DSH Go 宽屏自适应（≥600，平板竖屏 / 桌面浏览器大窗） ----------
         卡片始终跟输入框同宽（100% − 16 页边），宽出来的空间不放空、也不把三列硬拉开：
         ① 收起态按宽度递进补列（今天 / 近 30 天 / 累计），一屏能看到的花费越来越多；
         ② 展开面板 ≥760 变双栏，同一块 40vh 高度里一屏能读完两倍的行。
         形态仍是 Go 的卡（20 圆角 / 发丝线 / 三列语言），不退回桌面那条双行 pill。 */
      @media (min-width: 600px) {
        :root[data-dsh-app-layout] .bi-go-strip, :root[data-dsh-go-island] .bi-go-strip { padding: 0 20px; }
        :root[data-dsh-app-layout] .bi-go-sheet-head, :root[data-dsh-go-island] .bi-go-sheet-head { padding: 0 8px 0 20px; }
        :root[data-dsh-app-layout] .bi-go-sheet-body, :root[data-dsh-go-island] .bi-go-sheet-body { padding: 0 20px 20px; }
      }
      /* 增量列默认不占位：DOM 里存在，display:none 后不参与 space-between 的分配，
         手机档与定稿逐像素一致。 */
      :root[data-dsh-app-layout] .bi-go-col[data-extra], :root[data-dsh-go-island] .bi-go-col[data-extra] { display: none; }
      @media (min-width: 760px) {
        :root[data-dsh-app-layout] .bi-go-col[data-extra="1"], :root[data-dsh-go-island] .bi-go-col[data-extra="1"] { display: flex; }
        /* 用百分比而不是 fr：信息栏样式表里有「不得出现 fr 轨道」的节奏锁（历史回归）。 */
        :root[data-dsh-app-layout] .bi-go-sheet-body, :root[data-dsh-go-island] .bi-go-sheet-body {
          display: grid; grid-template-columns: calc(50% - 22px) calc(50% - 22px);
          column-gap: 44px; row-gap: 24px; align-items: start;
        }
        :root[data-dsh-app-layout] .bi-go-sheet-body .bi-go-sec, :root[data-dsh-go-island] .bi-go-sheet-body .bi-go-sec { margin-top: 0; }
        :root[data-dsh-app-layout] .bi-go-progress, :root[data-dsh-go-island] .bi-go-progress { width: 160px; }
      }
      /* 档位按「加一列后列间距仍落在 ~160px」推出来，而不是拍数字：
         4 列 = 40 内边距 + 222 内容 + 3×160 ≈ 736 卡宽（视口 768）；
         5 列 ≈ 990 卡宽（视口 1022）；6 列 ≈ 1206 卡宽（视口 1238）。
         取 760 / 960 / 1180 留出余量，顺带让 1024、1280 这两个常见窗口
         各自落进正确档位——否则 1024 会卡在 1040 门口，中间空出一大片。 */
      @media (min-width: 960px) {
        :root[data-dsh-app-layout] .bi-go-col[data-extra="2"], :root[data-dsh-go-island] .bi-go-col[data-extra="2"] { display: flex; }
      }
      @media (min-width: 1180px) {
        :root[data-dsh-app-layout] .bi-go-col[data-extra="3"], :root[data-dsh-go-island] .bi-go-col[data-extra="3"] { display: flex; }
      }
      /* 字段级颜色消费规则由注册表生成，拼接在样式表顶层（任何环境生效）——严禁并入上方 @media 块（D1 回归警戒） */
` + FIELD_COLOR_CSS + `
    `;
  document.head.appendChild(style);
  return function () { style.remove(); };
}

// ---------- 上下文占用圆环（接管 DSH 原生 ContextMeter） ----------
// DSH 0.1.6-alpha.2 起，原生把「上下文占用」圆环从输入框工具行挪到了信息栏所在的 dock 行，
// 于是它与本插件注册进同一 dock 的信息栏成了同一行的两个兄弟节点（原生固定 12px 间隙，看起来是两块东西）。
// 用户拍板（2026-09-18）：圆环由本插件接管——外观、几何、文字与交互面板与原生完全一致，
// 但显隐（fields.contextUsage）与配色（colors.contextUsage）并入本插件的字段体系，
// 并渲染在本插件信息栏主行（即「简洁模式」可见的那一行）最右端；原生那一份由样式隐藏，
// 屏幕上有且只有一个圆环，且它不再是"另一块"，而是这一行的收尾。
// 几何与原生 ContextMeter 相同：14px viewBox、2px 描边、半径 5.5。
const CONTEXT_RADIUS = 5.5;
const CONTEXT_CIRCUMFERENCE = 2 * Math.PI * CONTEXT_RADIUS;
// 本地化占位标记：把「上下文已用 {percent}」这句按语序切开，让百分比单独着色（与原生同一手法，兼容中英语序）。
const CONTEXT_READING_SLOT = '\u0000';
// 面板位置参数与原生 useAnchoredPosition(side:'top', gap:8, margin:12) 一致。
const CONTEXT_PANEL_GAP = 8;
const CONTEXT_PANEL_MARGIN = 12;
// 与 CSS 中 .bi-ctx-panel 的 264px 是同一数值（定位退避算法用，两处改必须一起改）。
const CONTEXT_PANEL_WIDTH = 264;
// 构成明细三行（顺序即色块顺序；色值与原生 ContextMeter 完全相同）。
const CONTEXT_PANEL_ROWS = [
  { key: 'systemTokens', label: 'ui.contextSystem', tint: 'bi-ctx-seg-system' },
  { key: 'toolsTokens', label: 'ui.contextTools', tint: 'bi-ctx-seg-tools' },
  { key: 'messageTokens', label: 'ui.contextMessages', tint: 'bi-ctx-seg-messages' },
];
// 原生圆环的悬浮说明走 primitives 的 Tooltip（组件而非浏览器 title）；定义见文件顶部的 CONTEXT_TOOLTIP。

// 上下文占用（算法与 DSH 原生 contextOccupancy 完全一致）：分子优先取 projectedTokens，退回 pressureTokens；
// 分子或容量任一缺失就整块不渲染——与原生"两者齐备才显示"同一条规矩，绝不猜数字。
function contextOccupancy(pressure) {
  if (!pressure) return null;
  const usedTokens = pressure.projectedTokens != null ? pressure.projectedTokens : pressure.pressureTokens;
  const contextWindow = pressure.contextWindow;
  // 容量必须为正：原生对 0 会算出 Infinity / NaN（渲染成 100% 或 NaN%），这里按"没有容量"处理。
  if (usedTokens == null || contextWindow == null || !(contextWindow > 0)) return null;
  const percent = Math.min(100, Math.round((usedTokens / contextWindow) * 100));
  if (!isFinite(percent)) return null;
  return { percent: percent, usedTokens: usedTokens, contextWindow: contextWindow };
}

// 与原生的 formatTokens 同规则；K/M 缩写走 number.thousand / number.million，
// 字典里带了一份与宿主 common 命名空间同值的兜底（缺键时界面会直接显示键名）。
function contextTokenText(value) {
  const scaled = function (candidate) { return candidate >= 100 ? String(Math.round(candidate)) : String(Math.round(candidate * 10) / 10); };
  if (value < 1e3) return String(value);
  if (value < 1e6) return t('number.thousand', { value: scaled(value / 1e3) });
  return t('number.million', { value: scaled(value / 1e6) });
}

// 圆环 + 可点开的构成明细面板。props：{ context: contextOccupancy 结果, breakdown: contextBreakdown 投影 }
function ContextMeterRing(props) {
  const context = props.context;
  const [open, setOpen] = React.useState(false);
  const [panelPosition, setPanelPosition] = React.useState(null);
  const rootRef = React.useRef(null);
  const panelRef = React.useRef(null);

  // 数据消失时收起面板（与原生同一处理）：面板内容依赖 context，留着会显示空白。
  React.useEffect(function () {
    if (!context && open) setOpen(false);
  }, [context, open]);

  // 打开时才量一次位置：超出视口就翻到下方，滚动/缩放时重算，避免面板飘离圆环。
  React.useEffect(function () {
    if (!open || !context) return undefined;
    if (typeof window === 'undefined') return undefined;
    const place = function () {
      const root = rootRef.current;
      if (!root || typeof root.getBoundingClientRect !== 'function') return;
      const rect = root.getBoundingClientRect();
      const panel = panelRef.current;
      const width = panel && panel.offsetWidth ? panel.offsetWidth : CONTEXT_PANEL_WIDTH;
      const height = panel && panel.offsetHeight ? panel.offsetHeight : 0;
      const maxLeft = Math.max(CONTEXT_PANEL_MARGIN, window.innerWidth - CONTEXT_PANEL_MARGIN - width);
      let left = rect.left + rect.width / 2 - width / 2;
      left = Math.min(Math.max(left, CONTEXT_PANEL_MARGIN), maxLeft);
      let top = rect.top - CONTEXT_PANEL_GAP - height;
      if (top < CONTEXT_PANEL_MARGIN) {
        top = Math.min(window.innerHeight - CONTEXT_PANEL_MARGIN - height, rect.bottom + CONTEXT_PANEL_GAP);
        if (top < CONTEXT_PANEL_MARGIN) top = CONTEXT_PANEL_MARGIN;
      }
      setPanelPosition({ left: left, top: top });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return function () {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, context]);

  // Esc 关闭 + 点圆环与面板之外关闭（与原生 useDismissOnOutsidePointer 同一行为）
  React.useEffect(function () {
    if (!open) return undefined;
    if (typeof document === 'undefined') return undefined;
    const onKeyDown = function (event) { if (event.key === 'Escape') setOpen(false); };
    const onPointerDown = function (event) {
      const target = event && event.target;
      const root = rootRef.current;
      const panel = panelRef.current;
      if (root && target && root.contains(target)) return;
      if (panel && target && panel.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    return function () {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open]);

  // 数据不足整块不渲染（与原生一致）。hooks 已全部就位，调用顺序稳定。
  if (!context) return null;

  const percent = context.percent;
  const reading = percent + '%';
  const ariaText = t('ui.contextAria', { percent: reading });
  const parts = t('ui.contextAria', { percent: CONTEXT_READING_SLOT }).split(CONTEXT_READING_SLOT);
  const headBefore = String(parts[0] || '').trim();
  const headAfter = String(parts[1] || '').trim();
  const breakdown = props.breakdown || null;
  const breakdownTotal = breakdown
    ? (breakdown.systemTokens || 0) + (breakdown.toolsTokens || 0) + (breakdown.messageTokens || 0)
    : 0;
  // 有构成数据就按三段着色，否则退化成整条（与原生同一降级）。
  const segments = (!breakdown || breakdownTotal <= 0
    ? [{ key: 'total', tint: 'bi-ctx-seg-total', width: percent }]
    : CONTEXT_PANEL_ROWS.map(function (row) {
      return { key: row.key, tint: row.tint, width: (percent * (breakdown[row.key] || 0)) / breakdownTotal };
    })).filter(function (segment) { return segment.width > 0; });

  const buttonProps = {
    type: 'button',
    className: 'bi-ctx-trigger',
    'aria-label': ariaText,
    'aria-haspopup': 'dialog',
    'aria-expanded': open,
    // 信息栏根节点自带 onClick（切换完整/简洁），不拦下冒泡会把界面顺带切走。
    onClick: function (event) { event.stopPropagation(); setOpen(!open); },
    onKeyDown: function (event) { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); },
  };
  if (CONTEXT_TOOLTIP === null) buttonProps.title = ariaText;
  const button = React.createElement('button', buttonProps,
    React.createElement('svg', { className: 'bi-ctx-ring', viewBox: '0 0 14 14', width: 14, height: 14, 'aria-hidden': true },
      React.createElement('circle', { className: 'bi-ctx-track', cx: 7, cy: 7, r: CONTEXT_RADIUS }),
      React.createElement('circle', {
        className: 'bi-ctx-fill', cx: 7, cy: 7, r: CONTEXT_RADIUS,
        strokeDasharray: (CONTEXT_CIRCUMFERENCE * percent / 100) + ' ' + CONTEXT_CIRCUMFERENCE,
        transform: 'rotate(-90 7 7)',
      })),
    React.createElement('span', { className: 'bi-ctx-percent' }, reading));
  // Keep the native tooltip appearance and delay, but mount its bubble outside the dock.
  // Avoid hover-time descendant changes in the dock (Issue #218); the host-supported
  // body portal also escapes clipping ancestors.
  // Opening the statistics panel still disables the tooltip.
  const trigger = CONTEXT_TOOLTIP === null ? button
    : React.createElement(CONTEXT_TOOLTIP, { label: ariaText, side: 'top', delayMs: 200, disabled: open, portal: true }, button);

  const panel = open ? React.createElement('div', {
    ref: panelRef,
    className: 'bi-ctx-panel',
    style: panelPosition || { visibility: 'hidden', left: 0, top: 0 },
    role: 'dialog',
    'aria-label': t('ui.contextUsed'),
    onClick: function (event) { event.stopPropagation(); },
  },
    React.createElement('div', { className: 'bi-ctx-panel-header' },
      React.createElement('span', { className: 'bi-ctx-panel-headline' }, headBefore),
      React.createElement('span', { className: 'bi-ctx-panel-percent' }, reading),
      React.createElement('span', { className: 'bi-ctx-panel-headline' }, headAfter),
      React.createElement('span', { className: 'bi-ctx-panel-figures' },
        t('ui.contextFigures', { used: contextTokenText(context.usedTokens), window: contextTokenText(context.contextWindow) }))),
    React.createElement('div', { className: 'bi-ctx-panel-bar' },
      segments.map(function (segment) {
        return React.createElement('div', {
          key: segment.key, className: 'bi-ctx-segment ' + segment.tint, style: { width: segment.width + '%' },
        });
      })),
    breakdown && breakdownTotal > 0 ? React.createElement('dl', { className: 'bi-ctx-panel-rows' },
      CONTEXT_PANEL_ROWS.map(function (row) {
        return React.createElement('div', { key: row.key, className: 'bi-ctx-panel-row' },
          React.createElement('dt', null,
            React.createElement('span', { className: 'bi-ctx-swatch ' + row.tint, 'aria-hidden': true }),
            t(row.label)),
          React.createElement('dd', null, '~' + contextTokenText(breakdown[row.key] || 0)));
      })) : null) : null;

  // 面板挂到 body（原生同样 portal 到 body）；react-dom 不可用时降级为就地渲染，position:fixed 仍按量到的坐标摆。
  const portalTarget = typeof document !== 'undefined' && document.body ? document.body : null;
  const panelNode = panel === null ? null
    : (ReactDOM !== null && portalTarget ? ReactDOM.createPortal(panel, portalTarget) : panel);

  return React.createElement('span', {
    ref: rootRef,
    className: 'bi-ctx',
    'data-field': 'contextUsage',
    style: fieldStyle('contextUsage'),
  }, trigger, panelNode);
}

// ---------- 插件配置页 ----------
// 与信息栏共用同一 bundle 作用域；页面只负责呈现配置状态和提交用户操作。
const BIB_SET_EVENT = 'dsh-bib-config-changed';
const BIB_LEDGER_EVENT = 'dsh-bib-ledger-changed';
const BIB_SET_PRESET_LABELS = { red: "color.red", green: "color.green", blue: "color.blue", purple: "color.purple", orange: "color.orange", neutral: "color.neutral" };
// 原生取色器（input[type=color]）在未自定义时显示的代表色（浅色主题值；实际信息栏渲染仍按主题变量）
const BIB_SET_PRESET_WELL_HEX = { red: '#D92D20', green: '#087F5B', blue: '#0044CC', purple: '#6941C6', orange: '#B54708', neutral: '#333333' };
const BIB_SET_HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;
// 字段分组由 constants.js 注入，保持宿主白名单、信息栏和设置页一致。
const FIELD_GROUP_ORDER = ['native', 'plugin'];
const FIELD_GROUP_LABELS = {
  native: "group.native",
  plugin: "group.plugin",
};
// 三组的分工说明（2026-09-25 用户拍板新增第三组「提醒信息」）：只在这里给「整组一句」，
// 不在每个字段上重复解释 —— 字段行的小字继续只讲「什么条件下会出现」。
// 这一句也是唯一说明「开关与显示模式的关系」的地方，不另设模式开关。
const FIELD_GROUP_DESC_KEYS = { native: 'group.native.desc', plugin: 'group.plugin.desc' };
// 设置页小节（顺序 + 标题 + 一句话说明），构建时从 src/constants.js 注入。
// 只有「插件信息」这一组有 section；native / notice 两个组本来就只有一块，不设小节。
const FIELD_SECTIONS = [
  { id: 'identity', label: "section.identity.label", desc: "section.identity.desc" },
  { id: 'balance', label: "section.balance.label", desc: "section.balance.desc" },
  { id: 'subscription', label: "section.subscription.label", desc: "section.subscription.desc" },
  { id: 'billing', label: "section.billing.label", desc: "section.billing.desc" },
  { id: 'common', label: "section.common.label", desc: "section.common.desc" },
];
function bibSetDispatchChanged() {
  // 设置页保存成功后广播：信息栏监听并立即重拉配置（宿主内存缓存，即回）
  try { document.dispatchEvent(new CustomEvent(BIB_SET_EVENT)); } catch (err) { /* 事件总线不可用时静默：30s 周期校准兜底 */ }
}

function bibSetDispatchLedgerChanged() {
  // 清理账单后让正在显示的信息栏立即重拉会话花费，不必等 30 秒轮询。
  try { document.dispatchEvent(new CustomEvent(BIB_LEDGER_EVENT)); } catch (err) { /* 下一轮刷新会校准 */ }
}

function bibSetOperationMessage(err) {
  return String((err && err.message) || err || t('ui.pleaseTryAgainLater'));
}

// 「宿主还是旧版」的辨认（2026-09-26）：插件刚更新完、DSH 还没重启时，页面已经换上新版界面，
// 而进程里跑的仍是旧 host —— 新增的动作接口在它那里不存在，路由回 404 unknown method。
// 这个窗口真实存在（用户恰恰最爱在更新后立刻打开设置页），必须给一句人话而不是英文报错。
function bibSetMissingMethod(err) {
  return String((err && err.message) || err || '').indexOf('unknown method') >= 0;
}

// 设置页不需要显示滚动条轨道，但仍要保留滚轮、触控板和键盘滚动。
// 不改宿主的 overflow/尺寸，只给当前设置滚动祖先加一个生命周期内的标记，
// 因而不会再次触发宽度重排；插件卸载时恢复原属性。
function bibSetHideHostScrollbars(root) {
  if (!root || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return function () {};
  }
  const hosts = [];
  let parent = root.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    let computed = null;
    try { computed = window.getComputedStyle(parent); } catch (err) { computed = null; }
    const overflowY = computed && computed.overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') hosts.push(parent);
    parent = parent.parentElement;
  }
  if (hosts.length === 0) return function () {};

  const attr = 'data-dsh-bib-hide-scrollbars';
  const previous = hosts.map(function (host) {
    return { host: host, value: host.getAttribute(attr) };
  });
  hosts.forEach(function (entry) { entry.setAttribute(attr, 'true'); });

  return function () {
    previous.forEach(function (entry) {
      if (entry.value === null) entry.host.removeAttribute(attr);
      else entry.host.setAttribute(attr, entry.value);
    });
  };
}

// ---------- 更新动作的滚动位置保护（2026-09-26） ----------
// 更新是一次「替换插件自己的包文件」的动作，宿主有可能因为包变了而重建插件页 ——
// 用户看到的现象是「点完更新，插件的设置页直接滑到了屏幕最上端，没有停留在原地」（用户原报）。
// 插件拦不住宿主重建页面，但可以在动作前记住偏移、动作完成后察觉「它被重置为 0」再还原。
// 三条自我约束，防止变成抢用户的滚动条：
//   ① 只在动作那一刻偏移确实 > 0 时才记（用户本来就在顶部就什么都不用做）；
//   ② 只在 2 秒窗口内、且当前确实被重置为 0 时才还原（用户自己滑到顶部时目标值本来就是 0）；
//   ③ 节点已脱离文档（页面真被重建过）时不再猜，直接放弃 —— 猜错会把用户弹到莫名其妙的位置。
const BIB_SET_SCROLL_RESTORE_MS = 2000;
let bibSetScrollRestore = null;

// 与 bibSetHideHostScrollbars 同一套判定：设置页自身不滚动，真正的滚动层是宿主的某个祖先。
function bibSetScrollHost(node) {
  if (!node || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return null;
  let parent = node;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    let computed = null;
    try { computed = window.getComputedStyle(parent); } catch (err) { computed = null; }
    const overflowY = computed && computed.overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') return parent;
    parent = parent.parentElement;
  }
  return null;
}

function bibSetRememberScroll(root) {
  bibSetScrollRestore = null;
  const host = bibSetScrollHost(root);
  if (!host || !(host.scrollTop > 0)) return;
  bibSetScrollRestore = { host: host, top: host.scrollTop, expiresAt: Date.now() + BIB_SET_SCROLL_RESTORE_MS };
}

function bibSetRestoreScroll() {
  const pending = bibSetScrollRestore;
  if (!pending) return;
  bibSetScrollRestore = null;
  if (Date.now() > pending.expiresAt) return;
  if (!pending.host.isConnected) return;
  if (pending.host.scrollTop !== 0) return;
  pending.host.scrollTop = pending.top;
}

// ---------- 插件配置页样式（融入 DSH 面板：卡片/行布局/控件全部走 --dsw-alias-* 令牌） ----------
function bibSetInstallStyles() {
  if (typeof document === 'undefined' || !document
    || typeof document.querySelector !== 'function'
    || typeof document.createElement !== 'function' || !document.head) return function () {};
  const id = 'dsh-bottom-info-bar-settings';
  const existing = document.querySelector('style[data-plugin-css="' + id + '"]');
  if (existing !== null) return function () {};
  const style = document.createElement('style');
  style.dataset.plugin = 'dsh-bottom-info-bar';
  style.dataset.pluginCss = id;
  style.textContent = `
      /* ============================================================================
         度量层（唯一的数值来源）
         ----------------------------------------------------------------------------
         本插件的配置区由宿主渲染进「插件详情页」的 .X_2TxG_detailSection 里，
         所以视觉基线**只有一套**：宿主自己的 dsh-client-ui-plugin-manager 的 X_2TxG_*。
         为避免数值散落在上百条规则里、以后又各改各的，这里把全部度量抽成变量；
         下面所有规则只准引用变量，不准再写裸数字。

         变量命名与取值来源（逐条实测 2026-09-22 / DSH 0.1.7-alpha.1，见 docs/DSH-PLUGIN-PAGE-BASELINE.md）：
           --bib-sec-gap        .X_2TxG_detailSections { gap: 32px }
           --bib-sec-inner      .X_2TxG_detailSection  { gap: 12px }
           --bib-head-gap       .X_2TxG_sectionHead    { align-items: baseline; gap: 10px }
           --bib-title-size/weight/line  .X_2TxG_sectionTitle { 14 / 500 / 20 }
           --bib-desc-*         .X_2TxG_cardDesc       { 13 / 400 / 18, label-tertiary }
           --bib-row-pad        .X_2TxG_row            { padding: 12px 2px }
           --bib-row-rule       .X_2TxG_row            { border-bottom: .5px, last-child 无线 }
           --bib-row-gap        .X_2TxG_rowLine        { gap: 16px }
           --bib-row-label-*    .X_2TxG_rowId          { 13.5 / 500 / 20 }
           --bib-row-hint-*     .X_2TxG_rowModule      { 11.5 / 400 / 16, label-tertiary }
           --bib-btn-h/radius/pad/font  primitives Button.module.css .sm { 28 / 8 / 0 10 / 12 18 }
           --bib-input-h/radius/pad/font  primitives settings-form fields.module.css .input { 34 / 12 / 0 12 / 13 }

         2026-10-13 / DSH 0.2.0-rc.2 复测（安装版 app.asar；重点是圆角，其余数字顺手复核）：
           · Button.module.css：.button 声明 border-radius: var(--dsw-radius-md)，.sm 覆盖为
             var(--dsw-radius-sm)；tokens --dsw-radius-sm = 8px → 按钮圆角 8px（旧注释写 14，订正）。
           · settings-form fields.module.css：.input 的 border-radius: var(--dsw-radius-md) = 12px
             （旧注释写 8，订正；兜底输入框随之改为单独取 --dsw-radius-md，见变量块里的注释）。
           · 其余与旧注释一致、未改：.sm { 28 / 12 / 0 10 / 12 18 } 与 .input { 34 / 0 12 / 13 /
             .5px border-l4 / bg-layer-3 }；tokens --dsw-radius-xs/sm/md/lg = 4 / 8 / 12 / 16。

         【横向对齐铁律】宿主给我们的容器 .X_2TxG_detailSection 实测 padding:0、左沿 323.2，
         宿主自己的区块标题文字左沿也是 323.2。所以我们的内容块一律 padding 左右为 0，
         横向内缩只能来自行自己的 --bib-row-pad；任何内容块自带左右内边距都会整体错位。

         【宽度铁律】宿主的 .X_2TxG_page > * 已经把宽度钉在 min(100%, 960px)。插件根节点
         **不得再设 px 级 max-width**（曾经写 max-width:760px，在 ≥816px 的视口里把内容
         整体压窄 200px，右侧控件够不到宿主右边界——这就是「被裁掉/对不齐」的真凶）。
         只允许 max-inline-size: 100%。 */
      .bib-set-root {
        --bib-set-brand: #4d6bfe; /* 固定品牌蓝（focus 轮廓 / 链接等），不跟随 --dsw-alias-brand-primary 在深色主题下变浅 */
        /* 填充式选中态专用深档：同一品牌蓝族。#4d6bfe × #fff 实测仅 4.33:1（历史提交 #38 写的「4.6:1」是算错的），
           达不到 AGENTS.md 对比度铁律的 4.5:1 主句；#4a63e8 × #fff = 4.95:1，肉眼与 #4d6bfe 几乎无差。 */
        --bib-set-brand-strong: #4a63e8;
        /* 配置区只是详情页里的**一个** section：区块间距取宿主 .X_2TxG_detailSection 的 12px，
           不取 .X_2TxG_detailSections 的 32px（那是区块之间的间距，套进来会凭空多出大段空白）。
           同一区块中的独立操作组 16px；卡片内部 16px；相邻行 0px。 */
        /* 2026-11-12 设计体系迁移（DSH 0.2.2 settings-form 实测）：
           原生设置表单已经卡片化 —— tUAPGa_rowCard { .5px settings-card-stroke / settings-card-fill /
           radius-xl / 12px 14px 内衬 }，卡片列表 rows { gap:8px }，字段 .field { 列向 gap:6px }，
           行与行、组与组之间**没有任何分隔线**，分层全靠留白与卡片表面。
           本页随之整体迁移：区块 = 设置卡（fill + stroke + radius-xl），行间只留白，废除全部发丝线。 */
        --bib-sec-gap: 24px;      /* 卡片之间（页面留白） */
        --bib-sec-inner: 12px;    /* 卡片内部（标题/行/提示条之间的节奏） */
        --bib-card-fill: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-2, rgba(128,128,128,0.05)));
        --bib-card-stroke: var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l4, rgba(128,128,128,0.22)));
        --bib-card-radius: var(--dsw-radius-xl, 20px);
        --bib-card-pad-block: 14px; --bib-card-pad-inline: 16px;
        --bib-group-gap: 16px;
        --bib-head-gap: 10px;
        --bib-title-size: 14px; --bib-title-weight: 500; --bib-title-line: 20px;
        --bib-sub-label-size: 12px; --bib-sub-label-weight: 600; --bib-sub-label-line: 18px;
        --bib-desc-size: 13px; --bib-desc-line: 18px;
        --bib-row-pad-block: 8px; --bib-row-pad-inline: 10px;
        --bib-row-gap: 16px;
        --bib-row-label-size: 13.5px; --bib-row-label-weight: 500; --bib-row-label-line: 20px;
        --bib-row-hint-size: 11.5px; --bib-row-hint-line: 16px;
        --bib-control-radius: 8px;
        --bib-btn-height: 28px; --bib-btn-radius: var(--bib-control-radius); --bib-btn-pad-inline: 10px; --bib-btn-size: 12px; --bib-btn-line: 18px;
        /* 兜底输入框（老宿主取不到 primitives）：几何照宿主 0.2.2 settings-form fields.module.css 的 .input
           —— 32px / r12 / 0 10px / 14px / .5px border-l4 / bg-layer-1（2026-11-12 复测 tUAPGa_input）。
           圆角必须单独取 --dsw-radius-md（12px），**不能**跟 --bib-control-radius（8px）走：后者管的是
           行 hover 填充、色块、警示条、分段控件槽那类「8px 形状」，两者形状不同。 */
        --bib-input-height: 32px; --bib-input-radius: var(--dsw-radius-md, 12px); --bib-input-pad-inline: 10px; --bib-input-size: 14px;
        --bib-input-bg: var(--dsw-alias-bg-layer-1, transparent);
        --bib-swatch-size: 20px; --bib-swatch-radius: var(--bib-control-radius);
        --bib-menu-dot-size: 12px;
        box-sizing: border-box; max-inline-size: 100%; min-inline-size: 0;
      }
      .bib-settings, .bib-settings * { box-sizing: border-box; }
      /* 2026-10-14：页面标题与 .bib-set-page-head 一并删除——详情页顶部已由宿主渲染插件名与简介。
         区块标题一律走 .bib-set-card-title（14/500/20），不需要第二套字号。 */
      /* 只保留 DSH 设置面板这一层纵向滚动：根节点比宿主视口多 2px，确保收起时也会
         进入同一个滚动状态；插件自身和字段清单不再创建第二、第三条滚动轨道。
         注意：这里**不能**设 px 级 max-width（见上面「宽度铁律」）。 */
      .bib-settings { display: flex; flex: 0 0 auto; align-self: stretch; width: 100%; inline-size: 100%; max-inline-size: 100%; min-width: 0; min-inline-size: 0; min-height: calc(100% + 2px); min-block-size: calc(100% + 2px); overflow: visible; contain: inline-size; flex-direction: column; gap: var(--bib-sec-gap); color: var(--dsw-alias-label-primary); }
      /* 仅隐藏视觉轨道，不关闭滚动能力；宿主标记由组件生命周期维护。 */
      .bib-settings, .bib-set-field-list, [data-dsh-bib-hide-scrollbars="true"] { scrollbar-width: none; -ms-overflow-style: none; }
      .bib-settings::-webkit-scrollbar, .bib-set-field-list::-webkit-scrollbar, [data-dsh-bib-hide-scrollbars="true"]::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }
      /* 区块说明：原生 pageIntro 的 13/20 二级色（宿主 .X_2TxG_pageIntro）。 */
      /* 搜索行：独立一张安静的面（卡片内首行），不再画下边线 —— 行间分层只靠留白。 */
      .bib-set-toolbar { width: 100%; max-width: 100%; min-width: 0; min-inline-size: 0; box-sizing: border-box; padding: 0; }
      .bib-set-search-row { display: block; width: 100%; min-width: 0; min-height: var(--bib-input-height); padding: 0 0 8px; }
      .bib-set-search-shell { position: relative; width: 100%; min-width: 0; }
      .bib-set-search { box-sizing: border-box; display: block; width: 100%; height: var(--bib-input-height); min-height: var(--bib-input-height); padding: 0 30px 0 var(--bib-input-pad-inline); border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--bib-input-radius); background: var(--bib-input-bg); color: var(--dsw-alias-label-primary); font: inherit; font-size: var(--bib-input-size); line-height: 1.5; }
      .bib-set-search::placeholder { color: var(--dsw-alias-label-tertiary); }
      .bib-set-search:focus-visible { outline: 2px solid var(--bib-set-brand); outline-offset: 1px; }
      .bib-set-count { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; }
      /* ===== 区块：2026-11-12 迁移到 DSH 0.2.2 原生设置表单的卡片语法（tUAPGa_rowCard）=====
         原生设置表单（模型/凭据/服务器等配置页）现在是一张张设置卡：
           rowCard { border:.5px settings-card-stroke; background:settings-card-fill;
                     border-radius:radius-xl(20px); padding:12px 14px; 内部 column gap:12px }
           rows    { 列向 gap:8px，无分隔线 }
         行与行、组与组之间没有任何线 —— 分层靠卡片表面 + 留白。本页所有顶层区块跟随该语法：
         .bib-set-card--panel 即一张设置卡；内部行保留两栏语法但废除发丝线，
         行自带 8px 纵向留白与 8px 圆角 hover 填充（宿主 --dsw-alias-interactive-bg-hover）。 */
      .bib-set-card { box-sizing: border-box; display: flex; flex-direction: column; gap: var(--bib-sec-inner); flex: 0 0 auto; width: 100%; inline-size: 100%; max-width: 100%; max-inline-size: 100%; min-width: 0; min-inline-size: 0; overflow: visible; border: 0; background: transparent; border-radius: 0; }
      .bib-set-card-header { appearance: none; box-sizing: border-box; display: flex; flex-direction: column; gap: 0; width: 100%; margin: 0; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; }
      .bib-set-card-header:not(.bib-set-card-header--static) { cursor: pointer; user-select: none; -webkit-user-select: none; }
      .bib-set-card-header:not(.bib-set-card-header--static):hover { background: transparent; }
      .bib-set-card-header:not(.bib-set-card-header--static):focus-visible { outline: 2px solid var(--bib-set-brand); outline-offset: 2px; }
      .bib-set-card-header--static { cursor: default; }
      /* 标题与折叠箭头同一基线、间距 10px（照原生 sectionHead 的 align-items:baseline + gap:10px）。 */
      .bib-set-card-header-main { display: flex; align-items: baseline; justify-content: flex-start; gap: var(--bib-head-gap); width: 100%; min-width: 0; }
      /* 实测基线（宿主插件详情页）：区块标题 14/500/20；行标题 13.5/500/20（原生 .rowId）；
         区块说明 13/20 二级色（原生 pageIntro）；行说明 12/18 三级色（原生 .detailName）。 */
      .bib-set-card-title { min-width: 0; margin: 0; font-size: var(--bib-title-size); font-weight: var(--bib-title-weight); line-height: var(--bib-title-line); color: var(--dsw-alias-label-primary); }
      .bib-set-card-desc { width: 100%; min-width: 0; margin: 0; font-size: var(--bib-desc-size); line-height: var(--bib-desc-line); color: var(--dsw-alias-label-secondary); }
      /* 字段清单以 grid-template-rows 0fr→1fr 展开：高度本身参与过渡，不再用
         max-height 巨值把内容瞬间撑开、再让淡入/位移拖满 220ms（观感拖沓的来源）。
         仍然保持挂载（不用 display:none），避免宿主 WebView 重新计算固有宽度。 */
      .bib-set-collapse { display: grid; grid-template-rows: 0fr; width: 100%; inline-size: 100%; max-width: 100%; max-inline-size: 100%; min-width: 0; min-inline-size: 0; overflow: hidden; opacity: 0; visibility: hidden; contain: layout paint; transition: grid-template-rows 150ms cubic-bezier(0.4, 0, 0.2, 1), opacity 120ms ease, visibility 0s linear 150ms; }
      .bib-set-collapse--expanded { grid-template-rows: 1fr; opacity: 1; visibility: visible; transition: grid-template-rows 150ms cubic-bezier(0.4, 0, 0.2, 1), opacity 120ms ease 30ms, visibility 0s linear 0s; }
      .bib-set-collapse-inner { width: 100%; inline-size: 100%; max-width: 100%; max-inline-size: 100%; min-width: 0; min-inline-size: 0; min-height: 0; overflow: visible; }
      /* 字段清单跟随唯一的宿主滚动层，避免覆盖式滚动条彼此重叠。
         形态照原生 .X_2TxG_rows：纵向 flex、gap 0（行的分隔靠 .5px 下边线，不靠间距）。 */
      .bib-set-field-list { display: flex; flex-direction: column; gap: 0; width: 100%; inline-size: 100%; max-width: 100%; max-inline-size: 100%; min-width: 0; min-inline-size: 0; max-height: none; overflow: visible; }
      .bib-set-body { width: 100%; inline-size: 100%; max-width: 100%; max-inline-size: 100%; min-width: 0; min-inline-size: 0; box-sizing: border-box; margin: 0; padding: 0; background: transparent; }
      .bib-set-empty { margin: 0; padding: 16px 0; text-align: center; color: var(--dsw-alias-label-tertiary); font-size: 13px; line-height: 20px; }
      /* ===== 内容分组 =====
         这是“可进入的设置分组”，不是一行注释。采用受 macOS 设置启发的分组表单：
         一整块可点击的表面、标题/状态/动作文字三层信息，以及稳定可见的“展开/收起”。
         这样用户不会把一个小箭头旁的文字误认为说明文案。 */
      /* 两个可展开分组是并列的独立入口，留出 16px 呼吸空间，不能像同一列表行挤在一起。 */
      /* 扁平化之后分组就是一条条相邻的行，行间靠 .5px 分割线，不再留 16px 卡片间距
         （宿主 .rows 也是 gap:0）。 */
      .bib-set-field-list { gap: 0; }
      /* 2026-10-14：区块去卡片化。原先每组/每区都是「描边 + 8px 圆角 + 底色」的卡片，
         与姊妹插件的扁平列表（标题 + 右控件 + 分割线）不是一套东西。现在只留一条 1px 顶线
         做区块分界（照姊妹插件的 .cgpt-updates：border-top 1px border-primary + padding-top 16px），
         组内/行间的分隔一律靠 .5px 分割线。 */
      .bib-set-group { display: flex; flex-direction: column; gap: 0; width: 100%; inline-size: 100%; max-width: 100%; max-inline-size: 100%; min-width: 0; min-inline-size: 0; }
      /* 区块即设置卡：表面/描边/圆角/内衬全部取宿主 rowCard 同款 token（值见 token 层注释）。
         卡片自身不再画任何线 —— 区块与区块之间只有 --bib-sec-gap 的留白。 */
      .bib-set-card--panel { border: 0.5px solid var(--bib-card-stroke); background: var(--bib-card-fill); border-radius: var(--bib-card-radius); padding: var(--bib-card-pad-block) var(--bib-card-pad-inline); }
      .bib-set-group-head { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      .bib-set-group-label { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--bib-title-size); font-weight: var(--bib-title-weight); line-height: var(--bib-title-line); color: var(--dsw-alias-label-primary); }
      /* 分组说明（三组区分 + 模式归属）走次要色 12/1.5，与字段行小字同一套排版基线。 */
      /* 分组说明与行说明同一套排版基线（11.5/16 三级色），不再自带 12/1.5 那一档。 */
      .bib-set-group-desc { display: block; min-width: 0; font-size: var(--bib-row-hint-size); font-weight: 400; line-height: var(--bib-row-hint-line); color: var(--dsw-alias-label-tertiary); }
      /* 小节：只做阅读分组，让「余额制 / 订阅制 / 账单制 / 通用」一眼分得开。
         三级层级不变：卡片标题 14/500 主色 → 小节眉 12/600 次色单行眉题 → 字段行 13.5/500 主色。
         节与节之间不再画线，只靠眉题上方的留白分组（12px 眉题 + 8px 行距）。 */
      .bib-set-subsection { display: flex; flex-direction: column; gap: 0; min-width: 0; }
      .bib-set-subsection-head { display: flex; flex-direction: row; align-items: baseline; gap: 8px; min-width: 0; padding: 16px var(--bib-row-pad-inline) 2px; }
      .bib-set-subsection-label { flex: none; min-width: 0; font-size: var(--bib-sub-label-size); font-weight: var(--bib-sub-label-weight); line-height: var(--bib-sub-label-line); color: var(--dsw-alias-label-secondary); white-space: nowrap; }
      .bib-set-subsection-desc { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--bib-sub-label-size); font-weight: 400; line-height: var(--bib-sub-label-line); color: var(--dsw-alias-label-tertiary); }
      /* 分组头也是一行：左「名称 + 分工说明」、右「展开/收起 + 箭头」，几何与 .bib-set-row 同源
         （8px 10px 内边距 + 8px 圆角），整块仍是可点击面；行间不再画线。 */
      .bib-set-group-fallback-head { appearance: none; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: var(--bib-row-gap); width: 100%; min-width: 0; box-sizing: border-box; margin: 0; padding: var(--bib-row-pad-block) var(--bib-row-pad-inline); border: 0; border-radius: var(--bib-control-radius); background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; transition: background-color 120ms ease; }
      .bib-set-group-fallback-head:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.06)); }
      .bib-set-group-fallback-head:focus-visible { position: relative; z-index: 1; outline: 2px solid var(--bib-set-brand); outline-offset: -2px; }
      /* 展开/收起不再用品牌蓝：宿主自己的 DisclosureRow 是三级色起、hover 升二级色，
         姊妹插件的行里也没有任何彩色文字。统一成中性色，hover 时提一级。 */
      .bib-set-group-action { display: inline-flex; align-items: center; gap: 4px; flex: none; color: var(--dsw-alias-label-secondary); font-size: 13px; font-weight: 500; line-height: 20px; white-space: nowrap; }
      .bib-set-group-fallback-head:hover .bib-set-group-action { color: var(--dsw-alias-label-primary); }
      .bib-set-group-action .bib-set-chevron { color: currentColor; }
      .bib-set-group .bib-set-body { padding: 0; }
      /* 行 = 设置卡内的标准行：两栏语法不变（左「标题 + 说明」、右控件），但废除 .5px 下边线 ——
         行与行之间只有行自带的 8px 纵向留白（两行相邻 = 16px 呼吸）。
         行是可交互面：8px 圆角 + hover 浅填充（宿主 --dsw-alias-interactive-bg-hover，
         ≈6% 墨色，与原生设置卡的行 hover 同款），指针扫过时行自己浮起来。 */
      .bib-set-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--bib-row-gap); width: 100%; min-width: 0; box-sizing: border-box; margin: 0; padding: var(--bib-row-pad-block) var(--bib-row-pad-inline); border: 0; border-radius: var(--bib-control-radius); transition: background-color 120ms ease; }
      .bib-set-row:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.06)); }
      .bib-set-collapse-inner > .bib-set-row:last-child { padding-bottom: var(--bib-row-pad-block); }
      .bib-set-row--field { flex-direction: column; align-items: stretch; gap: 0; }
      /* 字段行 = 单行网格：「标签」col1、「开关」col2、「色块」col3。不再有第二行
         （决策 1：调色板收进色块弹层；决策 3：时区/格式/自定义文字拆去独立设置区）。
         fallback（宿主无 Menu）时控件块仍按 grid-column: 1 / -1 落第二行，见 .bib-set-controls--field。 */
      .bib-set-row-main { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; column-gap: var(--bib-row-gap); row-gap: 8px; align-items: start; width: 100%; min-width: 0; }
      /* 只有开关、没有颜色控件的行（新宿主两个原生按钮）：去掉空的第三列，避免多出一段栏间距。 */
      .bib-set-row-main--switch-only { grid-template-columns: minmax(0, 1fr) auto; }
      /* 语言下拉的兜底形态（仅老宿主没有原生 Menu 时走）：几何照宿主 .input —— 34px 高 / r12 /
         0.5px border-l4 / bg-layer-3 / 13px，与同一页的输入框、时区下拉同高同形。
         原生 Menu 分支不读这条规则（锚点是宿主 Button，外观归宿主）。 */
      .bib-set-language { box-sizing: border-box; height: var(--bib-input-height); max-width: 100%; min-width: 0; padding: 0 var(--bib-input-pad-inline); border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--bib-input-radius); background: var(--bib-input-bg); color: var(--dsw-alias-label-primary); font: inherit; font-size: var(--bib-input-size); line-height: 1.5; }
      /* 行内两栏 = 宿主 .rowLine(flex/gap16) + .rowMain(flex:1/column/gap2)：
         文字块吃掉剩余宽度，控件自然贴右，不再靠 space-between 硬推。 */
      .bib-set-rowText { display: flex; flex-direction: column; flex: 1; gap: 2px; min-width: 0; }
      .bib-set-rowText--field { min-width: 0; }
      /* 行标题照原生 .X_2TxG_rowId：13.5/500/20。 */
      .bib-set-rowTitle { display: flex; align-items: center; gap: 6px; font-size: var(--bib-row-label-size); font-weight: var(--bib-row-label-weight); line-height: var(--bib-row-label-line); color: var(--dsw-alias-label-primary); }
      /* margin 必须清零：<p> 的浏览器默认上下边距（1em）会把每一行顶高 23px，
         行高变成 86px 而不是 62px——正是「比姊妹插件的行更松散」的来源。 */
      .bib-set-rowDesc { margin: 0; font-size: var(--bib-row-hint-size); line-height: var(--bib-row-hint-line); color: var(--dsw-alias-label-tertiary); }
      /* ===== 原生组件衔接 ===== */
      /* 开关：宿主原生 Switch 自带 track/thumb 几何，插件只允许给它布局类声明。
         宿主开关规则（._switch_*）与 .bib-set-switch-host 特异性同为 (0,1,0)，而插件 <style>
         后插入 → 任何外观声明都会反过来压过宿主：OFF 态轨道 background 被清成透明（整列开关
         看不见，实测对比度 light 1.00:1 / dark 1.02:1）、轨道 padding 被清零（滑块 18/2 →
         16/4，2px 错位）。故原生分支只挂 .bib-set-switch-host；本规则体内禁止出现
         appearance/background/border/padding/margin/transform/opacity/width/height/
         border-radius 等任何外观或尺寸声明。 */
      .bib-set-switch-host { flex: none; }
      /* 原生 Switch 的行内定位：它目前靠 CSS 网格自动放置「恰好」落在 (1,2)，但这是顺序依赖的隐式
         定位——同容器里 .bib-set-controls--field 带 grid-column: 1 / -1，一旦有人把 controls 挪到
         switch 之前，自动放置游标就会把开关挤到第二行。本规则只做定位、不含任何外观或尺寸声明
         （外观一律交还宿主，见上），把开关的行内位置显式钉死，不再取决于兄弟节点的书写顺序。
         旧版写死的正是 grid-column: 2; grid-row: 1; align-self: start;，本次按新类名恢复回来。 */
      .bib-set-row-main > .bib-set-switch-host { grid-column: 2; grid-row: 1; align-self: start; }
      /* 色块（决策 1）的行内定位：与开关同一套显式钉死思路，落在 col3。
         两个选择器成对写是因为原生 Menu 传了 portal:true——弹层去 body，但锚点根节点
         到底以 .bib-set-color-host 还是 .bib-set-swatch 出现在行内，取决于宿主 Menu
         是否再包一层；两个都钉死，哪个是网格直接子级就用哪个，不赌实现细节。
         本规则体同样只做定位、不含任何外观或尺寸声明——色块本体（.bib-set-swatch）
         是插件自绘控件，外观声明写在自己的规则里，不经过宿主原生组件。 */
      .bib-set-row-main > .bib-set-color-host, .bib-set-row-main > .bib-set-swatch { grid-column: 3; grid-row: 1; align-self: start; }
      /* 时区下拉：锚点是原生 Button，展开的是原生 Menu 卡片（替代系统自带的 <select>）。 */
      .bib-set-select { display: inline-flex; flex: none; min-width: 0; }
      .bib-set-select-trigger { justify-content: space-between; gap: 6px; min-width: 160px; max-width: 100%; }
      .bib-set-select-value { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bib-set-select-chevron { flex: none; color: var(--dsw-alias-label-tertiary); }
      .bib-set-select-trigger--open .bib-set-select-chevron { color: var(--dsw-alias-label-primary); }
      /* ===== 原生输入框衔接（2026-10-13）=====
         宿主原生 Input 的外观（边框 / 底色 / 圆角 / 焦点态）全部交还宿主；插件只补三类声明：
         ① 布局（整行宽度 / 不拉伸）② 宿主没有的 hex 等宽 + 固定宽度 ③ 宿主没有的非法态描红。
         绝不把 .bib-set-search / .bib-set-custom-text-input / .bib-set-hex 这些自绘外观类挂给原生 Input——
         同特异性 + 插件样式后插入 = 反向覆盖宿主（与原生 Button / Switch 同一个坑）。 */
      .bib-set-input { min-width: 0; }
      .bib-set-input--block { display: flex; width: 100%; min-inline-size: 0; }
      /* placeholder 可读性修正（2026-11-13，浅色主题实测）：宿主原生 Input 的 ::placeholder
         在浅色主题下渲染成近白（rgb(225,229,238)），插件页搜索框/凭据输入框在浅色卡片上
         几乎不可读——DSH 自己的会话搜索框用的是 tertiary（#81858c），两级明显不一致。
         这里把插件域内的原生 Input placeholder 统一取宿主自己的 --dsw-alias-label-tertiary，
         明暗两主题都不劣化；宿主将来修正 placeholder 色后这条可整体移除。 */
      .bib-set-input input::placeholder { color: var(--dsw-alias-label-tertiary); opacity: 1; }
      /* 行内右栏的输入框：宽度收窄到一栏控件的量级（与下拉触发器同宽），不铺满整行。
         只声明布局宽度，边框/底色/圆角/焦点态仍全部由宿主 Input 维护。 */
      .bib-set-input--field { display: flex; flex: none; width: 260px; max-width: 100%; min-inline-size: 0; }
      .bib-set-input--hex { flex: none; }
      .bib-set-input--hex input { flex: none; width: 96px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
      .bib-set-input--invalid { border-color: var(--dsw-alias-state-error-primary, var(--dsw-alias-label-error, #d92d20)); }
      /* ===== 原生分段控件衔接（2026-10-13）=====
         原生 SegmentedControl 是 inline-grid：落进列向 flex 会被默认的 stretch 拉满整行，
         这里只把布局收口（外观仍全部交还宿主）。 */
      .bib-set-segmented { align-self: flex-start; max-width: 100%; min-width: 0; }
      /* ===== 提示条：照宿主插件详情页的三种原生形态 ===== */
      /* 错误：.X_2TxG_failure（错误色 + 行内 + gap 10）+ .X_2TxG_reason（12/18、可任意换行） */
      .bib-set-alerts { display: flex; flex-direction: column; gap: 12px; width: 100%; min-width: 0; padding: 0; }
      .bib-set-alert { width: 100%; min-width: 0; box-sizing: border-box; margin: 0; font-size: 12px; line-height: 18px; }
      /* 错误：完全照原生 .X_2TxG_failure（行内 flex + 错误色 + gap 10）+ .X_2TxG_reason（12/18 可换行）。
         左边界与区块标题一致（都是容器左边缘），不再有自己的内缩。 */
      .bib-set-alert--error { display: flex; align-items: center; gap: 10px; color: var(--dsw-alias-state-error-primary, var(--dsw-alias-label-error, #d92d20)); overflow-wrap: anywhere; white-space: pre-wrap; }
      /* 警示：.X_2TxG_banner（12% 警示色底、r10、8px 12px 内边距） */
      .bib-set-alert--warning { background: color-mix(in srgb, var(--dsw-alias-state-warning-primary, #f59e0b) 12%, transparent); color: var(--dsw-alias-label-primary); border-radius: var(--bib-control-radius); padding: 8px 12px; }
      /* 信息/加载中：安静的一行（原生 sectionCount 的字号与色阶） */
      .bib-set-alert--info { color: var(--dsw-alias-label-secondary); }
      /* 只使用 DSH 已验证的原生下箭头；展开态旋转 SVG 本身，确保跨宿主版本仍是上下方向。 */
      .bib-set-chevron { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; width: 14px; height: 14px; margin: 0; flex: none; color: var(--dsw-alias-label-tertiary); pointer-events: none; }
      .bib-set-card-header:not(.bib-set-card-header--static):hover .bib-set-chevron, .bib-set-card-header:not(.bib-set-card-header--static):focus-visible .bib-set-chevron { color: var(--dsw-alias-label-primary); }
      .bib-set-chevron-icon { display: block; width: 14px; height: 14px; transform-box: fill-box; transform-origin: center; backface-visibility: hidden; will-change: transform; transition: transform 160ms cubic-bezier(0.32, 0.72, 0, 1), color 120ms ease; }
      .bib-set-chevron-icon--expanded { transform: rotate(180deg); }
      /* 兜底箭头：宿主 primitives 两边都取不到图标时使用（见 BIB_SET_CHEVRON_ICON）。
         尺寸/描边对齐 14px 图标观感，方向由父级 data-expanded 驱动，不依赖任何宿主类名。 */
      .bib-set-chevron-glyph { display: block; width: 6px; height: 6px; margin-top: -3px; border-right: 1.6px solid currentColor; border-bottom: 1.6px solid currentColor; transform: rotate(45deg); backface-visibility: hidden; transition: transform 160ms cubic-bezier(0.32, 0.72, 0, 1), color 120ms ease; }
      .bib-set-chevron[data-expanded="true"] .bib-set-chevron-glyph { transform: rotate(225deg); }
      /* 开关：本规则只服务插件自己的兜底 <button>（宿主 primitives 取不到原生 Switch 时才走这条路径）。
         原生分支不得使用 .bib-set-switch 这个类名——它带外观声明，会以「同特异性 + 后插入」压过宿主，
         详见上方「原生组件衔接」处的说明。兜底几何对齐宿主原生 Switch
         （36×20 轨道 + 16px 圆钮 + 10px 圆角），语义 = role:switch + aria-checked */
      .bib-set-switch { appearance: none; background: 0 0; border: 0; padding: 0; margin: 0; cursor: pointer; display: inline-flex; flex: none; border-radius: 10px; }
      .bib-set-switch:disabled { cursor: default; opacity: 0.5; }
      .bib-set-switch:focus-visible { outline: 2px solid var(--bib-set-brand); outline-offset: 2px; }
      .bib-set-switch-track { position: relative; display: inline-block; box-sizing: border-box; width: 36px; height: 20px; border-radius: 10px; background: var(--dsw-alias-border-l3, rgba(128,128,128,0.4)); transition: background-color 120ms ease; }
      .bib-set-switch-track[data-on="true"] { background: var(--dsw-alias-brand-primary, var(--bib-set-brand)); }
      .bib-set-switch-thumb { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-label-primary-foreground, #fff); box-shadow: 0 1px 2px rgba(0,0,0,0.2); transition: transform 120ms ease; }
      .bib-set-switch-track[data-on="true"] .bib-set-switch-thumb { transform: translateX(16px); }
      /* 色板圆点：role:radio + roving tabindex（方向键/Home/End 可达），选中态外圈描边 */
      .bib-set-row-main > .bib-set-switch { grid-column: 2; grid-row: 1; align-self: start; }
      .bib-set-controls { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px; min-width: 0; }
      .bib-set-controls--field { grid-column: 1 / -1; justify-content: flex-start; }
      /* ===== 独立参数设置区（决策 3）=====
         「时间与日期」「自定义文字」两个字段块照宿主 settings-form fields.module.css 基线：
         .field 列向 + gap 6 + padding 12px 0；相邻字段块之间 .5px 细线；label 13/500；
         输入框 34px / r8 / 0 12px；hint 12/1.5。全部度量走 --bib-* token。 */
      .bib-set-fieldblocks { display: flex; flex-direction: column; gap: 0; width: 100%; inline-size: 100%; max-width: 100%; max-inline-size: 100%; min-width: 0; min-inline-size: 0; box-sizing: border-box; }
      /* 参数区（时区 / 自定义文字 / 额度凭据）行与字段节的通用几何。
         【对齐铁律】行 / 字段节 / 组头 / 可点击卡头的横向内衬只用于 hover 填充外扩，
         文字必须仍压在卡面 16px 内衬线上 —— 用负 margin 抵掉横向 padding。
         没有这条，行内文字会比卡头缩进多 10px，出现「标题一层缩进、行文字另一层缩进」
         的碎节奏（2026-11-12 用户截图点名）。 */
      .bib-set-row, .bib-set-fieldblock, .bib-set-data-row, .bib-set-group-fallback-head,
      .bib-set-subsection-head, .bib-set-field, .bib-set-card-header:not(.bib-set-card-header--static) { margin-inline: calc(-1 * var(--bib-row-pad-inline)); }
      .bib-set-fieldblock { display: flex; flex-wrap: wrap; align-items: center; gap: var(--bib-row-gap); min-width: 0; box-sizing: border-box; padding: var(--bib-row-pad-block) var(--bib-row-pad-inline); border: 0; border-radius: var(--bib-control-radius); transition: background-color 120ms ease; }
      .bib-set-fieldblock:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.06)); }
      /* 行左侧的「标题 + 说明」两行堆叠（与 .bib-set-rowText 同构）。 */
      .bib-set-fieldblock-copy { display: flex; flex-direction: column; flex: 1; gap: 2px; min-width: 0; }
      .bib-set-fieldblock-label { flex: none; min-width: 0; font-size: var(--bib-row-label-size); font-weight: var(--bib-row-label-weight); line-height: var(--bib-row-label-line); color: var(--dsw-alias-label-primary); }
      /* 行右侧的控件列：竖排（控件在下、计数/说明在上或下）时右对齐，单控件时也走这一层。 */
      .bib-set-fieldblock-control { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex: none; min-width: 0; }
      /* 需要横跨整行的附属说明（如分段控件的 tabpanel）：换行到控件下方，仍是同一行的一部分。 */
      .bib-set-fieldblock-panel { flex: 1 0 100%; }
      .bib-set-fieldblock-hint { margin: 0; font-size: var(--bib-row-hint-size); line-height: var(--bib-row-hint-line); color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
      /* ===== 字段节（2026-11-12 体系化）=====
         参数型字段（凭据、自定义文字）照 DSH 0.2.2 原生 settings-form 的 .field 语法排：
         列向 gap 6px —— 第一行「标签 + 状态」、第二行说明、第三行控件（输入框满宽 + 动作按钮同行）。
         与两栏「行」是两套语义：行承载开关与入口（copy 左 + 控件右），字段节承载输入。
         凭据行原先把三行文字挤在左、窄输入框和孤立按钮堆在右，正是没有这套语义的产物
         （2026-11-12 用户在真实客户端截图点名「突然多出来两节」）。 */
      .bib-set-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; box-sizing: border-box; padding: var(--bib-row-pad-block) var(--bib-row-pad-inline); border: 0; border-radius: var(--bib-control-radius); transition: background-color 120ms ease; }
      .bib-set-field:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.06)); }
      .bib-set-field-head { display: flex; align-items: center; justify-content: space-between; gap: var(--bib-row-gap); min-width: 0; }
      .bib-set-field-label { flex: none; min-width: 0; font-size: var(--bib-row-label-size); font-weight: var(--bib-row-label-weight); line-height: var(--bib-row-label-line); color: var(--dsw-alias-label-primary); }
      .bib-set-field-hint { margin: 0; font-size: var(--bib-row-hint-size); line-height: var(--bib-row-hint-line); color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
      .bib-set-field-control { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-start; gap: 6px; min-width: 0; }
      /* 字段节里的输入框吃满剩余宽度：512 长度的凭据值在 260px 窄框里没法核对首尾。
         原生分支吃 layout 类（--block），兜底分支吃外观类，两条都要覆盖。 */
      .bib-set-field-control .bib-set-input--block,
      .bib-set-field-control .bib-set-credential-input { flex: 1 1 240px; }
      /* 状态胶囊：与信息栏软底徽章同一语言（14% 同色底 + 999 胶囊）。已配置=次要色胶囊、
         未配置=三级色裸文字 —— 一眼分出两态，不引入红绿装饰色。 */
      .bib-set-status-pill { display: inline-flex; align-items: center; height: 16px; padding: 0 7px; border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-label-secondary) 14%, transparent); color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 600; line-height: 1; white-space: nowrap; }
      .bib-set-status-plain { font-size: var(--bib-row-hint-size); line-height: var(--bib-row-hint-line); color: var(--dsw-alias-label-tertiary); white-space: nowrap; }
      .bib-set-custom-text-input { box-sizing: border-box; width: 100%; height: var(--bib-input-height); padding: 0 var(--bib-input-pad-inline); border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--bib-input-radius); background: var(--bib-input-bg); color: var(--dsw-alias-label-primary); font: inherit; font-size: var(--bib-input-size); line-height: 1.5; }
      /* v1.24.0：额度凭据输入框与自定义文字同一套自绘外观（宿主没有原生 Input 时走这里）。
         独立声明块而不是合并选择器：几何守卫按类逐个检查 --bib-input-radius。 */
      .bib-set-credential-input { box-sizing: border-box; width: 260px; max-width: 100%; height: var(--bib-input-height); padding: 0 var(--bib-input-pad-inline); border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--bib-input-radius); background: var(--bib-input-bg); color: var(--dsw-alias-label-primary); font: inherit; font-size: var(--bib-input-size); line-height: 1.5; }
      .bib-set-custom-text-input:focus-visible, .bib-set-credential-input:focus-visible, .bib-set-time-zone:focus-visible, .bib-set-language:focus-visible { outline: 2px solid var(--bib-set-brand); outline-offset: 1px; }
      .bib-set-time-zone { box-sizing: border-box; height: var(--bib-input-height); max-width: 100%; min-width: 0; padding: 0 var(--bib-input-pad-inline); border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--bib-input-radius); background: var(--bib-input-bg); color: var(--dsw-alias-label-primary); font: inherit; font-size: var(--bib-input-size); line-height: 1.5; }
      .bib-set-dots { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
      /* 色板：预设色不再描边（描边 + 虚线圈是「手绘控件」的观感），选中用宿主主文字色的双环，
         hover 用一层浅环；「默认」用一个带斜杠的空圈，与原生「无/恢复默认」的语义一致。 */
      .bib-set-dot { appearance: none; width: 22px; height: 22px; padding: 0; margin: 0; border-radius: 50%; border: 0; background: transparent; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; transition: box-shadow 120ms var(--ds-ease-in-out, ease); }
      .bib-set-dot:hover { box-shadow: 0 0 0 2px var(--dsw-alias-fill-tsp-secondary, rgba(128,128,128,0.16)); }
      .bib-set-dot:focus-visible { outline: 2px solid var(--bib-set-brand); outline-offset: 2px; }
      .bib-set-dot[aria-checked="true"] { box-shadow: 0 0 0 2px var(--dsw-alias-bg-layer-2, #fff), 0 0 0 4px var(--dsw-alias-label-primary); }
      .bib-set-dot-core { display: block; width: 16px; height: 16px; border-radius: 50%; }
      /* 「默认」色点描边改用 label-tertiary：border-l3 在浅色主题只有 12% 黑，16px 小圆上对比度约 1.3:1 等于看不见；label-tertiary 与中间那道斜线同令牌，浅色约 3.9:1、深色约 5:1，达标且随主题自动翻转。
         决策 1 后行内色块的未设置态与「默认」色点同语义：选择器成对扩展到 .bib-set-swatch--default。 */
      .bib-set-dot-default .bib-set-dot-core, .bib-set-swatch--default .bib-set-swatch-core { background: var(--dsw-alias-bg-layer-2, transparent); box-shadow: inset 0 0 0 1px var(--dsw-alias-label-tertiary, rgba(128,128,128,0.5)); position: relative; overflow: hidden; }
      .bib-set-dot-default .bib-set-dot-core::after, .bib-set-swatch--default .bib-set-swatch-core::after { content: ''; position: absolute; left: -2px; top: 50%; width: 20px; height: 1px; background: var(--dsw-alias-label-tertiary, rgba(128,128,128,0.5)); transform: rotate(-45deg); }
      /* ===== 行内色块（决策 1）===== 
         字段行右侧唯一颜色入口：20px 圆角色块显示当前色（预设走 --bi-palette-*，
         自定义 hex 直填）；未设置时显示与「默认」色点同语义的斜线态。
         点击打开原生 Menu 弹层（6 预设 + 自定义… + 恢复默认 + hex 输入）。 */
      .bib-set-color-host { display: inline-flex; flex: none; min-width: 0; }
      .bib-set-swatch { appearance: none; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; width: var(--bib-swatch-size); height: var(--bib-swatch-size); padding: 0; margin: 0; border: 0.5px solid var(--dsw-alias-border-l4, rgba(128,128,128,0.4)); border-radius: var(--bib-swatch-radius); background: var(--dsw-alias-bg-layer-3, transparent); cursor: pointer; transition: box-shadow 120ms ease; }
      .bib-set-swatch:hover { box-shadow: 0 0 0 2px var(--dsw-alias-fill-tsp-secondary, rgba(128,128,128,0.16)); }
      .bib-set-swatch:focus-visible { outline: 2px solid var(--bib-set-brand); outline-offset: 2px; }
      .bib-set-swatch-core { display: block; width: calc(var(--bib-swatch-size) - 6px); height: calc(var(--bib-swatch-size) - 6px); border-radius: calc(var(--bib-swatch-radius) - 2px); }
      /* 色块弹层内的预设色点（Menu item icon） */
      .bib-set-menu-dot { display: inline-block; flex: none; width: var(--bib-menu-dot-size); height: var(--bib-menu-dot-size); border-radius: 50%; }
      /* 弹层底部 hex 输入行 + 隐藏的系统取色器（「自定义…」菜单项触发 .click()） */
      .bib-set-color-menu-extra { display: flex; align-items: center; gap: 6px; min-width: 0; box-sizing: border-box; padding: 6px 8px; }
      .bib-set-color-native-input { position: absolute; width: 1px; height: 1px; padding: 0; margin: 0; border: 0; opacity: 0; pointer-events: none; }
      /* 原生取色器色井：保留系统行为，仅样式化为圆角色井 */
      .bib-set-well { display: inline-flex; flex: none; }
      .bib-set-well input[type="color"] { appearance: none; -webkit-appearance: none; box-sizing: border-box; width: 28px; height: 28px; padding: 3px; border: 0.5px solid var(--dsw-alias-border-l4, rgba(128,128,128,0.4)); border-radius: var(--bib-control-radius); background: var(--dsw-alias-bg-layer-3, transparent); cursor: pointer; }
      .bib-set-well input[type="color"]::-webkit-color-swatch-wrapper { padding: 2px; }
      .bib-set-well input[type="color"]::-webkit-color-swatch { border: none; border-radius: 5px; }
      .bib-set-well input[type="color"]::-moz-color-swatch { border: none; border-radius: 5px; }
      .bib-set-well input[type="color"]:focus-visible { outline: 2px solid var(--bib-set-brand); outline-offset: 2px; }
      /* hex 输入：等宽字体、即时校验（非法描红 + aria-invalid），Enter/失焦提交，非法回退 */
      .bib-set-hex { box-sizing: border-box; width: 96px; height: var(--bib-input-height); padding: 0 var(--bib-input-pad-inline); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: var(--bib-input-size); line-height: 1.5; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-3, transparent); border: 0.5px solid var(--dsw-alias-border-l4, rgba(128,128,128,0.4)); border-radius: var(--bib-input-radius); }
      .bib-set-hex:focus-visible { outline: 2px solid var(--bib-set-brand); outline-offset: 1px; }
      .bib-set-hex[data-invalid="true"] { border-color: var(--dsw-alias-state-error-primary, var(--dsw-alias-label-error, #d92d20)); }
      /* 页脚操作行已被「恢复默认」行取代：它现在是「显示内容」区块里的最后一个
         .bib-set-data-row（同「导出账单」的行几何），不再悬浮在页面右下角。 */
      .bib-set-reset-row { margin-top: 4px; }
      .bib-set-reset-row .bib-set-data-copy { display: flex; flex-direction: column; gap: 2px; }
      /* 按钮优先渲染宿主原生 Button（.sm = h28 / r8 / 12px / 0 10px）；
         下面这份只是宿主没有 Button 时的等价兜底。 */
      .bib-set-btn { appearance: none; font: inherit; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; height: var(--bib-btn-height); border: 0.5px solid var(--dsw-alias-border-l3); color: var(--dsw-alias-label-primary); background: transparent; border-radius: var(--bib-btn-radius); padding: 0 var(--bib-btn-pad-inline); font-size: var(--bib-btn-size); font-weight: 400; line-height: var(--bib-btn-line); transition: background-color 120ms ease, border-color 120ms ease; }
      .bib-set-btn:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.08)); border-color: var(--dsw-alias-border-l3); }
      .bib-set-btn:focus-visible { outline: 2px solid var(--bib-set-brand); outline-offset: 2px; }
      .bib-set-btn:disabled { opacity: 0.5; cursor: default; }
      .bib-set-notice { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; flex: 1 1 auto; min-width: 0; }
      .bib-set-data-actions { display: flex; flex-direction: column; gap: 2px; width: 100%; min-width: 0; box-sizing: border-box; margin: 0; padding: 0; }
      /* 账单数据行同样是设置卡内的标准行几何（8px 10px 内衬 + 圆角 hover，无线）。 */
      .bib-set-data-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: var(--bib-row-gap); width: 100%; min-width: 0; padding: var(--bib-row-pad-block) var(--bib-row-pad-inline); border: 0; border-radius: var(--bib-control-radius); transition: background-color 120ms ease; }
      .bib-set-data-row:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.06)); }
      .bib-set-data-copy { min-width: 0; }
      .bib-set-data-title { margin: 0 0 2px; color: var(--dsw-alias-label-primary); font-size: var(--bib-row-label-size); font-weight: var(--bib-row-label-weight); line-height: var(--bib-row-label-line); }
      .bib-set-data-desc { margin: 0; color: var(--dsw-alias-label-tertiary); font-size: var(--bib-row-hint-size); line-height: var(--bib-row-hint-line); }
      /* align-items: center 不能省（2026-09-25 用户报「按钮一个上一个下，不协调」）：
         这一组里放的是「有确定高度」的控件（两段式 33px / 按钮 28px），而 flex 默认 align-items: stretch
         对确定高度的子项退化为「按顶边对齐」——分组行本身的 align-items: center 只管到分组这一层，
         管不到分组内部的并排控件，于是两个盒子顶边齐平、整体高度差 2.5px，看上去就是错位。 */
      .bib-set-data-button-group { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px; min-width: 0; }
      .bib-set-btn--destructive { border-color: var(--dsw-alias-state-error-primary, var(--dsw-alias-label-error, #d92d20)); color: var(--dsw-alias-state-error-primary, var(--dsw-alias-label-error, #d92d20)); }
      .bib-set-btn--destructive:hover { background: rgba(217,45,32,0.08); border-color: var(--dsw-alias-state-error-primary, var(--dsw-alias-label-error, #d92d20)); }
      @media (max-width: 600px) { .bib-settings { gap: 24px; } .bib-set-rowText { min-width: 0; flex-basis: 100%; } .bib-set-data-row { grid-template-columns: 1fr; gap: 10px; } .bib-set-data-button-group { justify-content: flex-start; } }
      /* ===== 订阅窗口百分比方向：两段式分段控件（v1.16）=====
         对比度铁律的**主句是可度量的阈值**（文字与背景 ≥ 4.5:1），品牌色只是当时的配方：
         实测 #4d6bfe × #fff = 4.33:1（历史提交 #38 写的「4.6:1」是算错的），达不到 4.5:1。
         因此填充式选中态改用同色相深档 --bib-set-brand-strong（#4a63e8 × #fff = 4.95:1）；
         --bib-set-brand（#4d6bfe）本身保持不变，focus 轮廓等仍在用。
         hover 仍保持该深档（绝不加 filter/brightness 提亮），浅深主题同一条规则、不跟随
         --dsw-alias-brand-primary 变浅。以上数值由 tests/test-quota-display-mode.js 用真实
         sRGB 相对亮度计算锁死——真实计算，不用字符串断言代替。 */
      .bib-set-quota-mode { display: inline-flex; align-items: center; gap: 2px; width: fit-content; max-width: 100%; min-width: 0; box-sizing: border-box; padding: 2px; border: 0.5px solid var(--dsw-alias-border-l4, rgba(128,128,128,0.4)); border-radius: var(--bib-control-radius); background: var(--dsw-alias-bg-layer-3, transparent); }
      .bib-set-quota-mode-opt { appearance: none; font: inherit; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; min-width: 72px; height: var(--bib-btn-height); padding: 0 var(--bib-input-pad-inline); border: 0; border-radius: calc(var(--bib-control-radius) - 2px); background: transparent; color: var(--dsw-alias-label-primary); font-size: var(--bib-input-size); line-height: var(--bib-btn-line); transition: background-color 120ms ease, color 120ms ease; }
      .bib-set-quota-mode-opt:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.08)); }
      .bib-set-quota-mode-opt:focus-visible { outline: 2px solid var(--bib-set-brand); outline-offset: 1px; }
      .bib-set-quota-mode-opt[aria-checked="true"] { background: var(--bib-set-brand-strong); color: #fff; font-weight: 600; }
      .bib-set-quota-mode-opt[aria-checked="true"]:hover { background: var(--bib-set-brand-strong); color: #fff; }
      @media (forced-colors: active) { .bib-set-quota-mode-opt[aria-checked="true"] { forced-color-adjust: none; background: Highlight; color: HighlightText; } }
      /* DSH Go 皮肤层：token 定义在 installStyles 的 :root 门控块里（同一文档只定义一次），
         设置页规则只消费 --dshgo-*，不重复定义；视觉规则等 design-go v2 稿再落地。 */
      /* ---------- DSH Go 配置页（DESIGN-FINAL §2/§3/§6；412×915；卡内无分割线） ----------
         只在 Go 表面内生效；桌面设置页结构/像素不变。控件全部自绘，数值走 --dshgo-* token。 */
      :root[data-dsh-app-layout] .bib-go-page, :root[data-dsh-go-island] .bib-go-page { box-sizing: border-box; width: 100%; max-width: 100%; min-width: 0; padding: 16px var(--dshgo-config-page-x, 20px) calc(24px + var(--dshgo-safe-bottom, 0px)); background: linear-gradient(180deg, var(--dshgo-bg-1), var(--dshgo-bg-2)); color: var(--dshgo-ink); display: flex; flex-direction: column; gap: var(--dshgo-group-gap, 24px); }
      :root[data-dsh-app-layout] .bib-go-head, :root[data-dsh-go-island] .bib-go-head { padding: 0 0 0; }
      :root[data-dsh-app-layout] .bib-go-title, :root[data-dsh-go-island] .bib-go-title { margin: 0; font-size: var(--dshgo-font-title, 26px); font-weight: 600; line-height: 1.3; letter-spacing: 0; color: var(--dshgo-ink); }
      :root[data-dsh-app-layout] .bib-go-subtitle, :root[data-dsh-go-island] .bib-go-subtitle { margin: 8px 0 0; font-size: var(--dshgo-font-row, 15px); font-weight: 400; line-height: 1.45; color: var(--dshgo-muted); }
      :root[data-dsh-app-layout] .bib-go-section, :root[data-dsh-go-island] .bib-go-section { display: flex; flex-direction: column; gap: var(--dshgo-gap, 8px); }
      :root[data-dsh-app-layout] .bib-go-section-label, :root[data-dsh-go-island] .bib-go-section-label { padding: 0 4px; font-size: var(--dshgo-font-desc, 13px); font-weight: 600; line-height: 1.4; color: var(--dshgo-muted); }
      :root[data-dsh-app-layout] .bib-go-hint, :root[data-dsh-go-island] .bib-go-hint { margin: 0; padding: 0 4px; font-size: var(--dshgo-font-desc, 13px); line-height: 1.45; color: var(--dshgo-muted); }
      :root[data-dsh-app-layout] .bib-go-card, :root[data-dsh-go-island] .bib-go-card { box-sizing: border-box; width: 100%; min-width: 0; padding: 4px 0; border: var(--dshgo-hairline, 0.5px) solid var(--dshgo-line); border-radius: var(--dshgo-radius-card, 20px); background: var(--dshgo-card); box-shadow: inset 0 0 0 0.5px var(--dshgo-card-rim); }
      :root[data-dsh-app-layout] .bib-go-srow, :root[data-dsh-go-island] .bib-go-srow { display: flex; align-items: center; gap: 12px; min-height: var(--dshgo-row-h, 56px); padding: 0 16px; box-sizing: border-box; }
      :root[data-dsh-app-layout] .bib-go-srow--tall, :root[data-dsh-go-island] .bib-go-srow--tall { min-height: var(--dshgo-row-h2, 64px); }
      :root[data-dsh-app-layout] .bib-go-srow-main, :root[data-dsh-go-island] .bib-go-srow-main { flex: 1 1 auto; min-width: 0; }
      :root[data-dsh-app-layout] .bib-go-srow-title, :root[data-dsh-go-island] .bib-go-srow-title { font-size: var(--dshgo-font-row, 15px); font-weight: 600; line-height: 1.4; color: var(--dshgo-ink); }
      :root[data-dsh-app-layout] .bib-go-srow-desc, :root[data-dsh-go-island] .bib-go-srow-desc { margin-top: 2px; font-size: var(--dshgo-font-desc, 13px); font-weight: 400; line-height: 1.45; color: var(--dshgo-muted); }
      :root[data-dsh-app-layout] .bib-go-srow-control, :root[data-dsh-go-island] .bib-go-srow-control { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
      :root[data-dsh-app-layout] .bib-go-group-label, :root[data-dsh-go-island] .bib-go-group-label { padding: 12px 16px 4px; font-size: var(--dshgo-font-caption, 12px); font-weight: 600; line-height: 1.4; letter-spacing: 0.4px; color: var(--dshgo-muted); }
      :root[data-dsh-app-layout] .bib-go-group-label:first-child, :root[data-dsh-go-island] .bib-go-group-label:first-child { padding-top: 8px; }
        :root[data-dsh-app-layout] .bib-go-switch, :root[data-dsh-go-island] .bib-go-switch { position: relative; flex: none; width: var(--dshgo-switch-w, 52px); height: var(--dshgo-switch-h, 32px); padding: 0; border: 0; border-radius: var(--dshgo-radius-pill, 999px); background: var(--dshgo-surface-low); box-shadow: inset 0 0 0 var(--dshgo-hairline, 0.5px) var(--dshgo-line); cursor: pointer; transition: background-color 160ms ease; }
        /* 描边走 inset 阴影而不是 border：0.5px 的 border 会被浏览器取整成 1px，
           上下各吃掉 1px 后轨道内高只剩 30，28 的滑块贴底、右侧顶边 —— 看起来整排开关都是歪的。 */
        :root[data-dsh-app-layout] .bib-go-switch--on, :root[data-dsh-go-island] .bib-go-switch--on { background: var(--dshgo-accent); box-shadow: none; }
      :root[data-dsh-app-layout] .bib-go-switch-thumb, :root[data-dsh-go-island] .bib-go-switch-thumb { position: absolute; top: 2px; left: 2px; width: var(--dshgo-switch-thumb, 28px); height: var(--dshgo-switch-thumb, 28px); display: flex; align-items: center; justify-content: center; border-radius: var(--dshgo-radius-pill, 999px); background: #fff; color: var(--dshgo-accent); transition: transform 160ms ease; }
      :root[data-dsh-app-layout] .bib-go-switch--on .bib-go-switch-thumb, :root[data-dsh-go-island] .bib-go-switch--on .bib-go-switch-thumb { transform: translateX(20px); }
      :root[data-dsh-app-layout] .bib-go-seg, :root[data-dsh-go-island] .bib-go-seg { display: inline-flex; align-items: center; gap: 2px; padding: 3px; height: var(--dshgo-seg-h, 36px); box-sizing: border-box; border-radius: var(--dshgo-radius-segment, 18px); background: var(--dshgo-surface-low); border: var(--dshgo-hairline, 0.5px) solid var(--dshgo-line); }
      :root[data-dsh-app-layout] .bib-go-seg-opt, :root[data-dsh-go-island] .bib-go-seg-opt { appearance: none; height: var(--dshgo-seg-thumb, 30px); padding: 0 12px; border: 0; border-radius: calc(var(--dshgo-radius-segment, 18px) - 2px); background: transparent; color: var(--dshgo-muted); font: inherit; font-size: var(--dshgo-font-setting, 14px); font-weight: 400; cursor: pointer; white-space: nowrap; }
      :root[data-dsh-app-layout] .bib-go-seg-opt--active, :root[data-dsh-go-island] .bib-go-seg-opt--active { background: var(--dshgo-accent-soft); color: var(--dshgo-ink); font-weight: 600; }
      :root[data-dsh-app-layout] .bib-go-btn, :root[data-dsh-go-island] .bib-go-btn { appearance: none; min-height: var(--dshgo-control-h, 44px); padding: 0 16px; border: var(--dshgo-hairline, 0.5px) solid var(--dshgo-line); border-radius: var(--dshgo-radius-control, 14px); background: var(--dshgo-surface); color: var(--dshgo-ink); font: inherit; font-size: var(--dshgo-font-row, 15px); font-weight: 600; cursor: pointer; }
      :root[data-dsh-app-layout] .bib-go-btn--primary, :root[data-dsh-go-island] .bib-go-btn--primary { border-color: transparent; background: var(--dshgo-accent); color: #fff; }
      :root[data-dsh-app-layout] .bib-go-btn--danger, :root[data-dsh-go-island] .bib-go-btn--danger { border-color: var(--dshgo-danger); background: transparent; color: var(--dshgo-danger); }
      :root[data-dsh-app-layout] .bib-go-btn:disabled, :root[data-dsh-go-island] .bib-go-btn:disabled { opacity: 0.5; cursor: default; }
      :root[data-dsh-app-layout] .bib-go-disclosure, :root[data-dsh-go-island] .bib-go-disclosure { display: block; }
      :root[data-dsh-app-layout] .bib-go-disclosure-head, :root[data-dsh-go-island] .bib-go-disclosure-head { display: flex; align-items: center; gap: 12px; width: 100%; min-height: var(--dshgo-row-h, 56px); padding: 0 16px; border: 0; background: transparent; text-align: left; font: inherit; cursor: pointer; box-sizing: border-box; }
      :root[data-dsh-app-layout] .bib-go-chevron, :root[data-dsh-go-island] .bib-go-chevron { flex: none; display: flex; align-items: center; justify-content: center; color: var(--dshgo-faint); transition: transform 160ms ease; }
      :root[data-dsh-app-layout] .bib-go-chevron--up, :root[data-dsh-go-island] .bib-go-chevron--up { transform: rotate(180deg); }
      :root[data-dsh-app-layout] .bib-go-disclosure-body, :root[data-dsh-go-island] .bib-go-disclosure-body { padding-bottom: 4px; }
      :root[data-dsh-app-layout] .bib-go-static-row, :root[data-dsh-go-island] .bib-go-static-row { display: flex; align-items: center; min-height: 44px; padding: 0 16px; box-sizing: border-box; }
      :root[data-dsh-app-layout] .bib-go-actions, :root[data-dsh-go-island] .bib-go-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-start; gap: 8px; min-width: 0; padding: 8px 16px; }
      @media (max-width: 600px) {
        :root[data-dsh-app-layout] .bib-go-srow--stack, :root[data-dsh-go-island] .bib-go-srow--stack { flex-direction: column; align-items: stretch; gap: 8px; }
        :root[data-dsh-app-layout] .bib-go-srow--stack .bib-go-srow-control, :root[data-dsh-go-island] .bib-go-srow--stack .bib-go-srow-control { flex: none; justify-content: flex-start; }
      }
      /* 预览卡与真实卡同一套几何（2026-11-13 用户指出）：56 高、20 圆角、16 页边、
         三列按 content 均分且无 chevron；不再用 28px 箭头列和每列 12px 内边距把比例拉歪。 */
      :root[data-dsh-app-layout] .bib-go-preview, :root[data-dsh-go-island] .bib-go-preview { display: flex; align-items: center; justify-content: space-between; gap: 10px; height: 100%; padding: 0 16px; box-sizing: border-box; }
      :root[data-dsh-app-layout] .bib-go-preview-col, :root[data-dsh-go-island] .bib-go-preview-col { display: flex; flex: 0 1 auto; flex-direction: column; align-items: flex-start; justify-content: center; min-width: 0; max-width: calc((100% - 20px) / 3); padding: 0; }
      :root[data-dsh-app-layout] .bib-go-preview-col:last-child, :root[data-dsh-go-island] .bib-go-preview-col:last-child { align-items: flex-end; text-align: right; }
      :root[data-dsh-app-layout] .bib-go-preview-cap, :root[data-dsh-go-island] .bib-go-preview-cap { margin-bottom: 2px; font-size: var(--dshgo-font-caption, 12px); font-weight: 500; line-height: 16px; letter-spacing: 0.2px; color: var(--dshgo-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      :root[data-dsh-app-layout] .bib-go-preview-val, :root[data-dsh-go-island] .bib-go-preview-val { font-size: var(--dshgo-font-value, 16px); font-weight: 600; line-height: var(--dshgo-lh-value, 20px); color: var(--dshgo-ink); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      :root[data-dsh-app-layout] .bib-go-preview-ring, :root[data-dsh-go-island] .bib-go-preview-ring { display: flex; align-items: center; gap: 5px; color: var(--dshgo-accent); }
      :root[data-dsh-app-layout] .bib-go-preview-ring span, :root[data-dsh-go-island] .bib-go-preview-ring span { color: var(--dshgo-ink); }
      :root[data-dsh-app-layout] .bib-go-preview-card, :root[data-dsh-go-island] .bib-go-preview-card { height: 56px; padding: 0; box-sizing: border-box; }
      :root[data-dsh-app-layout] .bib-go-feedback, :root[data-dsh-go-island] .bib-go-feedback { padding: 0 4px; font-size: var(--dshgo-font-desc, 13px); color: var(--dshgo-muted); }
      :root[data-dsh-app-layout] .bib-go-footer, :root[data-dsh-go-island] .bib-go-footer { padding: 8px 4px 0; text-align: center; font-size: var(--dshgo-font-caption, 12px); line-height: 1.5; color: var(--dshgo-faint); }
      :root[data-dsh-app-layout] .bib-go-page .bib-set-dots, :root[data-dsh-go-island] .bib-go-page .bib-set-dots { display: flex; align-items: center; gap: 6px; }
      :root[data-dsh-app-layout] .bib-go-page .bib-set-dot, :root[data-dsh-go-island] .bib-go-page .bib-set-dot { width: 28px; height: 28px; }
      /* 宽屏（平板 / 浏览器大窗）：Go 配置页按表单阅读宽度收在 720 居中；
         不铺满整屏，否则行标题与开关之间空出 1000px，眼睛要在两点之间来回找。 */
      @media (min-width: 600px) {
        :root[data-dsh-app-layout] .bib-go-page, :root[data-dsh-go-island] .bib-go-page { max-width: 720px; margin: 0 auto; padding: 24px var(--dshgo-config-page-x, 20px) calc(40px + var(--dshgo-safe-bottom, 0px)); }
      }
      @media (prefers-reduced-motion: reduce) { .bib-set-card-header, .bib-set-chevron-icon, .bib-set-chevron-glyph, .bib-set-collapse, .bib-set-btn, .bib-set-switch-track, .bib-set-switch-thumb, .bib-set-quota-mode-opt { transition: none; } .bib-set-collapse--collapsed { grid-template-rows: 0fr; visibility: hidden; } .bib-set-collapse--expanded { grid-template-rows: 1fr; visibility: visible; } }
    `;
  document.head.appendChild(style);
  return function () { style.remove(); };
}

// ---------- 控件 ----------
// 开关：优先用宿主原生 Switch（几何/配色/动效由宿主维护）；取不到时退回插件内实现，
// 两者语义一致（role=switch + aria-checked）。
function bibSetSwitch(props) {
  const checked = !!props.checked;
  if (BIB_SET_NATIVE_SWITCH) {
    return React.createElement(BIB_SET_NATIVE_SWITCH, {
      checked: checked,
      onChange: function (next) { if (props.onToggle) props.onToggle(next); },
      label: props.label,
      disabled: props.disabled === true,
      title: props.title,
      // 只挂布局类：绝不把插件的外观类名交给宿主原生 Switch（会反向覆盖宿主外观，见该规则处注释）
      className: 'bib-set-switch-host',
    });
  }
  return React.createElement('button', {
    type: 'button',
    className: 'bib-set-switch',
    role: 'switch',
    'aria-checked': checked,
    'aria-label': props.label,
    disabled: props.disabled === true,
    title: props.title,
    onClick: function () { if (props.onToggle) props.onToggle(!checked); },
  },
  React.createElement('span', { className: 'bib-set-switch-track', 'data-on': checked ? 'true' : 'false', 'aria-hidden': 'true' },
    React.createElement('span', { className: 'bib-set-switch-thumb' })));
}

// 按钮：优先用宿主原生 Button（size=sm 即 28px、8px 圆角，与插件详情页的原生按钮同一套几何）。
// variant: 'outline' 普通、'primary' 主操作、'ghost' 无边框。
//
// 【原生分支只准挂布局类与插件专有态类】宿主按钮的外观规则（.button / .sm / .outline / hover /
// focus-visible / disabled）与插件规则特异性同为 (0,1,0)，而插件 <style> 后插入 —— 只要把
// .bib-set-btn 交给原生 Button，插件的边框/圆角/hover/焦点环/禁用不透明度就会反过来压过宿主，
// 宿主换皮时按钮也不跟随（与原生 Switch 同一个坑，见测试 ⑤-2 的取证）。
// 因此 .bib-set-btn 只服务兜底 <button>；原生分支最多挂两类：
//   · props.className            —— 调用方给的纯布局类（如 bib-set-select-trigger）
//   · .bib-set-btn--destructive  —— 宿主没有「危险按钮」变体，这一条外观必须由插件补。
function bibSetButton(props) {
  const variant = props.variant || (props.primary ? 'primary' : 'outline');
  const destructive = props.destructive ? ' bib-set-btn--destructive' : '';
  const layout = props.className ? ' ' + props.className : '';
  const children = props.children;
  // id / role / aria-label 原样透传：下拉锚点要靠 id 与左侧可见 <label for> 配对，
  // 原生按钮的 role/aria-* 也都是调用方给的语义，不该在包装层丢掉。
  const semantics = {
    id: props.id,
    role: props.role,
    'aria-label': props.ariaLabel,
    disabled: props.disabled === true,
    title: props.title,
    onClick: props.onClick,
  };
  if (BIB_SET_NATIVE_BUTTON) {
    return React.createElement(BIB_SET_NATIVE_BUTTON, Object.assign({}, semantics, {
      type: 'button',
      variant: variant,
      size: 'sm',
      className: (destructive + layout).trim() || undefined,
    }), children);
  }
  return React.createElement('button', Object.assign({}, semantics, {
    type: 'button',
    className: 'bib-set-btn' + destructive + layout,
  }), children);
}

// 文本输入：优先用宿主原生 Input（.wrap 的边框 / 底色 / 圆角 / 焦点态都由宿主维护）。
// 与 Button / Switch 同一条铁律：原生分支只挂布局类与宿主没有的插件态类，绝不把 .bib-set-*
// 的自绘外观交给宿主组件（同特异性 + 插件样式后插入 = 反向覆盖）。
//   attrs             —— 直接透传给 <input> 的属性（value / onChange / aria-* / data-* 等）
//   layout            —— 原生分支的附加布局类（bib-set-input 本体由本函数补）
//   fallbackClassName —— 宿主没有 Input 时使用的自绘外观类
function bibSetInput(props) {
  const attrs = props.attrs || {};
  if (BIB_SET_NATIVE_INPUT) {
    return React.createElement(BIB_SET_NATIVE_INPUT, Object.assign({}, attrs, {
      className: 'bib-set-input' + (props.layout ? ' ' + props.layout : ''),
    }));
  }
  return React.createElement('input', Object.assign({}, attrs, { className: props.fallbackClassName }));
}

// 提示条：照宿主插件详情页的三种原生形态做——
//   error   → .X_2TxG_failure（错误色、行内、gap 10）+ .X_2TxG_reason（12/18、可换行）
//   warning → .X_2TxG_banner（12% 警示色底、r10、8px 12px 内边距、12/18）
//   info    → 中性 12/18 次要色
// 原先是一段裸色文字贴在标题旁边，既没有形状也和页面其它部分对不齐。
function bibSetAlert(props) {
  const tone = props.tone || 'info';
  const className = 'bib-set-alert bib-set-alert--' + tone + (props.className ? ' ' + props.className : '');
  const role = tone === 'error' ? 'alert' : 'status';
  return React.createElement('div', { className: className, role: role }, props.children);
}

// 色板圆点组：默认 + 预设色名；role=radiogroup/radio + roving tabindex（方向键/Home/End）
function bibSetPalette(props) {
  const options = ['default'].concat(PRESET_COLORS);
  const refs = React.useRef({});
  const isSelected = function (option) {
    return option === 'default' ? props.value === null : props.value === option;
  };
  const select = function (option) {
    if (props.onSelect) props.onSelect(option === 'default' ? null : option);
  };
  const move = function (from, step) {
    const next = (from + step + options.length) % options.length;
    const node = refs.current[next];
    if (node && typeof node.focus === 'function') node.focus();
    select(options[next]);
  };
  const onKey = function (event, index) {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') { event.preventDefault(); move(index, 1); }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') { event.preventDefault(); move(index, -1); }
    else if (event.key === 'Home') { event.preventDefault(); move(index, -index); }
    else if (event.key === 'End') { event.preventDefault(); move(index, options.length - 1 - index); }
  };
  const children = options.map(function (option, index) {
    const selected = isSelected(option);
    const isDefault = option === 'default';
    const coreStyle = {};
    if (!isDefault) coreStyle.background = 'var(--bi-palette-' + option + ')';
    const ariaLabel = isDefault ? t('ui.restoreDefaultColor') : (t(BIB_SET_PRESET_LABELS[option]) || option);
    return React.createElement('button', {
      key: option,
      type: 'button',
      ref: function (node) { refs.current[index] = node; },
      className: 'bib-set-dot' + (isDefault ? ' bib-set-dot-default' : ''),
      role: 'radio',
      'aria-checked': selected,
      'aria-label': ariaLabel,
      title: ariaLabel,
      tabIndex: selected ? 0 : -1,
      onClick: function () { select(option); },
      onKeyDown: function (event) { onKey(event, index); },
    }, React.createElement('span', { className: 'bib-set-dot-core', style: coreStyle, 'aria-hidden': 'true' }));
  });
  return React.createElement('span', { className: 'bib-set-dots', role: 'radiogroup', 'aria-label': props.label }, children);
}

// 下拉选择：浏览器原生 <select> 是操作系统自带的古老控件（灰色直角框 + 系统菜单），
// 与 DSH 的观感完全脱节。这里优先用宿主原生 Menu（锚点 = 原生 outline Button，列表 = 原生菜单卡片），
// 宿主没有 Menu 时才退回 <select>，保证老版本仍可用。
// 时区与语言两处共用这一条路径：锚点/弹层/选中态/关闭行为只有一套实现，
// 原生分支只给宿主组件挂布局类，形状/配色/hover/焦点态全部由宿主维护。
//   id / value / label / options([{id,label}]) / fallbackClassName / onChange
function bibSetSelect(props) {
  const [open, setOpen] = React.useState(false);
  const value = props.value;
  const options = props.options || [];
  if (!BIB_SET_NATIVE_MENU) {
    return React.createElement('select', {
      id: props.id,
      className: props.fallbackClassName,
      value: value,
      'aria-label': props.label,
      onChange: function (event) { props.onChange(event.target.value); },
    }, options.map(function (option) {
      return React.createElement('option', { key: option.id, value: option.id }, option.label);
    }));
  }
  let current = null;
  for (let i = 0; i < options.length; i++) {
    if (options[i].id === value) current = options[i];
  }
  const anchor = bibSetButton({
    id: props.id,
    variant: 'outline',
    className: 'bib-set-select-trigger' + (open ? ' bib-set-select-trigger--open' : ''),
    ariaLabel: props.label,
    title: props.label,
    onClick: function () { setOpen(!open); },
    children: [
      React.createElement('span', { key: 'v', className: 'bib-set-select-value' }, current ? current.label : String(value)),
      BIB_SET_CHEVRON_ICON
        ? React.createElement(BIB_SET_CHEVRON_ICON, { key: 'c', size: 14, className: 'bib-set-select-chevron' })
        : React.createElement('span', { key: 'c', className: 'bib-set-chevron-glyph bib-set-select-chevron' }),
    ],
  });
  // v1.29.1：Menu 的 key 跟 value 走（issue #317 跟进）。宿主原生 Menu 在挂载时快照
  // 锚点按钮，之后 value 变了它不重画锚点文字——选 USD 后锚点仍显示 Automatic，只有
  // 重开面板（整树重挂载）才对。key 随 value 变 = 换值即重挂 Menu 与锚点，显示立刻跟上。
  // open 态在 bibSetSelect 自己的 useState 里，不随 Menu 重挂丢失；选值时 onSelect 先
  // 关菜单再 onChange，重挂发生在菜单已关时。兜底 <select> 是受控组件，重渲染即更新，不用 key。
  return React.createElement(BIB_SET_NATIVE_MENU, {
    key: value,
    open: open,
    anchor: anchor,
    items: options.map(function (option) { return { id: option.id, label: option.label }; }),
    selectedId: value,
    onSelect: function (id) { setOpen(false); props.onChange(id); },
    onClose: function () { setOpen(false); },
    align: 'start',
    portal: true,
    className: 'bib-set-select',
  });
}

function bibSetTimeZonePicker(props) {
  return React.createElement(bibSetSelect, {
    value: props.value,
    label: props.label,
    options: TIME_ZONE_OPTIONS.map(function (z) { return { id: z, label: z }; }),
    fallbackClassName: 'bib-set-time-zone',
    onChange: props.onChange,
  });
}

// ---------- 页面组件 ----------
// 2026-10-14：页面内不再自造标题。宿主详情页顶部已经渲染了插件名（底部信息栏）与简介，
// 这里再写一个「信息栏」h1 就是同一件事说两遍——姊妹插件（dsh-chatgpt-sub）同样不放页面标题。
// 首渲保障不变：任何状态下都先输出「语言」这一行，页面不会是白屏。

function bibSetChevron(props) {
  const iconClass = 'bib-set-chevron-icon' + (props.expanded ? ' bib-set-chevron-icon--expanded' : '');
  // 宿主图标缺失时退回同一位置上的 CSS 箭头（见 .bib-set-chevron-glyph）：
  // 宁可少一个图形，也不让 React 收到 undefined 类型的元素。
  const glyph = BIB_SET_CHEVRON_ICON
    ? React.createElement(BIB_SET_CHEVRON_ICON, { size: 14, className: iconClass })
    : React.createElement('span', { className: 'bib-set-chevron-glyph' });
  return React.createElement('span', {
    className: 'bib-set-chevron',
    'data-expanded': props.expanded ? 'true' : 'false',
    'aria-hidden': 'true',
  }, glyph);
}

function bibSetCardHeader(props) {
  const className = 'bib-set-card-header' + (props.static ? ' bib-set-card-header--static' : '');
  // 标题与折叠箭头同一行、左对齐（对齐原生 X_2TxG_sectionHead 的「标题 + 计数」排布）；
  // 箭头紧贴标题，不再甩到整行最右端留出几百像素空白。
  const title = React.createElement('span', {
    id: props.titleId,
    className: 'bib-set-card-title',
    role: 'heading',
    'aria-level': 2,
  }, props.title);
  const main = React.createElement('span', { className: 'bib-set-card-header-main' },
    title,
    props.static ? null : bibSetChevron({ expanded: props.expanded }));
  const description = props.description
    ? React.createElement('span', { className: 'bib-set-card-desc' }, props.description)
    : null;
  if (props.static) return React.createElement('div', { className: className }, main, description);
  return React.createElement('button', {
    type: 'button',
    className: className,
    'aria-expanded': props.expanded,
    'aria-controls': props.contentId,
    onClick: props.onToggle,
  }, main, description);
}

// 行内色块 + Menu 弹层（决策 1）：
// 字段行右侧唯一颜色入口。弹层项依次为 6 个预设色（带色点）、「自定义…」（触发系统
// <input type="color">）、「恢复默认」；弹层底部是 hex 输入框（Enter/失焦提交，非法回退）。
// 仅在宿主有原生 Menu 时走本组件；没有 Menu 时 bibSetFieldRow 退回旧的行内控件。
function bibSetColorPicker(props) {
  const [open, setOpen] = React.useState(false);
  const customInputRef = React.useRef(null);
  const value = props.value; // null = 默认 | 预设色名 | '#RRGGBB'
  const isDefault = value === null;
  const isPreset = !isDefault && PRESET_COLOR_SET.has(value);
  const swatchStyle = {};
  if (!isDefault) swatchStyle.background = isPreset ? 'var(--bi-palette-' + value + ')' : value;
  const swatch = React.createElement('button', {
    type: 'button',
    className: 'bib-set-swatch' + (isDefault ? ' bib-set-swatch--default' : ''),
    'aria-label': t('ui.colorSwatchLabel', { label: props.label }),
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    title: t('ui.colorSwatchLabel', { label: props.label }),
    onClick: function () { setOpen(!open); },
  }, React.createElement('span', { className: 'bib-set-swatch-core', style: swatchStyle, 'aria-hidden': 'true' }));
  const items = PRESET_COLORS.map(function (name) {
    return {
      id: name,
      label: t(BIB_SET_PRESET_LABELS[name]) || name,
      icon: React.createElement('span', {
        className: 'bib-set-menu-dot',
        style: { background: 'var(--bi-palette-' + name + ')' },
        'aria-hidden': 'true',
      }),
    };
  });
  items.push({ id: 'bib-set-color-sep', type: 'separator' });
  items.push({ id: 'custom', label: t('ui.customColorItem') });
  items.push({ id: 'default', label: t('ui.restoreDefaultColor') });
  const onSelect = function (id) {
    if (id === 'custom') {
      // 系统取色器由隐藏的 <input type="color"> 承担；.click() 处于用户点击链路内。
      const input = customInputRef.current;
      if (input && typeof input.click === 'function') input.click();
      return;
    }
    if (id === 'default') { setOpen(false); props.onColorChange(null); return; }
    if (PRESET_COLOR_SET.has(id)) { setOpen(false); props.onColorChange(id); }
  };
  // 弹层底部：hex 输入 + 隐藏的系统取色器。children 渲染在 Menu 视口内，
  // pointerdown/Escape 的关闭逻辑都把列表内部当作菜单自身，输入不会被误关。
  const menuExtra = React.createElement('div', { className: 'bib-set-color-menu-extra' },
    React.createElement('input', {
      ref: customInputRef,
      type: 'color',
      className: 'bib-set-color-native-input',
      'aria-label': t('ui.customColor', { label: props.label }),
      title: t('ui.customColorOpenColorPicker'),
      value: isPreset ? (BIB_SET_PRESET_WELL_HEX[value] || '#333333') : (isDefault ? '#333333' : value),
      onChange: function (event) {
        const picked = event && event.target ? event.target.value : null;
        if (picked && BIB_SET_HEX_PATTERN.test(picked)) props.onColorChange(picked.toUpperCase());
      },
    }),
    (function () {
      const draft = props.hexDraftOf(props.fieldId);
      const hexValue = draft !== null ? draft : props.committedHexText(props.fieldId);
      const hexInvalid = draft !== null && draft.trim().length > 0 && !BIB_SET_HEX_PATTERN.test(draft.trim());
      // 原生 Input 的非法态：宿主没有错误变体，插件用 .bib-set-input--invalid 补一条描红
      // （只覆盖 border-color，几何与焦点态仍归宿主）；兜底路径继续用 data-invalid 描红。
      return bibSetInput({
        layout: 'bib-set-input--hex' + (hexInvalid ? ' bib-set-input--invalid' : ''),
        fallbackClassName: 'bib-set-hex',
        attrs: {
          type: 'text',
          'aria-label': t('ui.hexColor', { label: props.label }),
          'aria-invalid': hexInvalid ? 'true' : 'false',
          'data-invalid': hexInvalid ? 'true' : 'false',
          placeholder: '#RRGGBB',
          spellCheck: false,
          maxLength: 7,
          value: hexValue,
          onChange: function (event) { props.onHexChange(props.fieldId, event && event.target ? event.target.value : ''); },
          onBlur: function () { props.onHexCommit(props.fieldId); },
          onKeyDown: function (event) { if (event.key === 'Enter') { event.preventDefault(); props.onHexCommit(props.fieldId); } },
        },
      });
    })());
  return React.createElement(BIB_SET_NATIVE_MENU, {
    open: open,
    anchor: swatch,
    items: items,
    selectedId: isPreset ? value : undefined,
    onSelect: onSelect,
    onClose: function () { setOpen(false); },
    align: 'end',
    portal: true,
    className: 'bib-set-color-host',
  }, menuExtra);
}

function bibSetFieldRow(field, props) {
  const descParts = [];
  if (field.note) descParts.push(t(field.note));

  const value = props.colorOf(field.id);
  const isPreset = value !== null && PRESET_COLOR_SET.has(value);
  const isHex = value !== null && !isPreset;
  const draft = props.hexDraftOf(field.id);
  const hexValue = draft !== null ? draft : props.committedHexText(field.id);
  const hexInvalid = draft !== null && draft.trim().length > 0 && !BIB_SET_HEX_PATTERN.test(draft.trim());
  const wellValue = isHex ? value : (isPreset ? (BIB_SET_PRESET_WELL_HEX[value] || '#333333') : '#333333');
  const fieldLabel = t(field.label);

  // 决策 1：行内右侧 = 开关 + 一个色块。宿主没有原生 Menu 时才退回旧的行内控件组
  // （色板圆点 + 系统取色器色井 + hex 输入）——这是兜底路径，不是死代码。
  // noColor 字段（新宿主两个原生按钮）只给开关：颜色由 Harness 自己决定，插件不提供假色块。
  let colorControl = null;
  if (field.noColor === true) {
    colorControl = null;
  } else if (BIB_SET_NATIVE_MENU) {
    colorControl = React.createElement(bibSetColorPicker, {
      key: 'color-picker',
      fieldId: field.id,
      label: fieldLabel,
      value: value,
      onColorChange: function (next) { props.onColorChange(field.id, next); },
      hexDraftOf: props.hexDraftOf,
      committedHexText: props.committedHexText,
      onHexChange: props.onHexChange,
      onHexCommit: props.onHexCommit,
    });
  } else {
    colorControl = React.createElement('div', { className: 'bib-set-controls bib-set-controls--field' },
      React.createElement(bibSetPalette, {
        label: t('ui.presetColor', { label: fieldLabel }),
        value: value,
        onSelect: function (next) { props.onColorChange(field.id, next); },
      }),
      React.createElement('label', { className: 'bib-set-well' },
        React.createElement('input', {
          type: 'color',
          'aria-label': t('ui.customColor', { label: fieldLabel }),
          title: t('ui.customColorOpenColorPicker'),
          value: wellValue,
          onChange: function (event) {
            const picked = event && event.target ? event.target.value : null;
            if (picked && BIB_SET_HEX_PATTERN.test(picked)) props.onColorChange(field.id, picked.toUpperCase());
          },
        })),
      bibSetInput({
        layout: 'bib-set-input--hex' + (hexInvalid ? ' bib-set-input--invalid' : ''),
        fallbackClassName: 'bib-set-hex',
        attrs: {
          type: 'text',
          'aria-label': t('ui.hexColor', { label: fieldLabel }),
          'aria-invalid': hexInvalid ? 'true' : 'false',
          'data-invalid': hexInvalid ? 'true' : 'false',
          placeholder: '#RRGGBB',
          spellCheck: false,
          maxLength: 7,
          value: hexValue,
          onChange: function (event) { props.onHexChange(field.id, event && event.target ? event.target.value : ''); },
          onBlur: function () { props.onHexCommit(field.id); },
          onKeyDown: function (event) { if (event.key === 'Enter') { event.preventDefault(); props.onHexCommit(field.id); } },
        },
      }));
  }

  const rowMain = React.createElement('div', { className: 'bib-set-row-main' + (field.noColor === true ? ' bib-set-row-main--switch-only' : '') },
    React.createElement('div', { className: 'bib-set-rowText bib-set-rowText--field' },
      React.createElement('div', { className: 'bib-set-rowTitle' }, fieldLabel),
      React.createElement('div', { className: 'bib-set-rowDesc' }, descParts)),
    bibSetSwitch({
      label: t('ui.show', { label: fieldLabel }),
      checked: props.fieldOn(field.id),
      title: props.fieldOn(field.id) ? t('ui.clickToHide') : t('ui.clickToShow'),
      onToggle: function (next) { props.onFieldToggle(field.id, next); },
    }),
    colorControl);

  // 决策 3：带参数的字段（主/世界时间、自定义文字）已拆出为独立设置区，
  // 字段行从此单行，只承载「显隐开关 + 颜色」。
  return React.createElement('div', { key: field.id, className: 'bib-set-row bib-set-row--field' },
    rowMain);
}

// 分组折叠头：整块表面都是明确的操作入口，末端以“展开/收起”文字补足箭头的含义。
// 这比把 DisclosureRow 当作标题文字更接近 macOS 设置里的可进入分组，也保留原生 button 语义。
function bibSetDisclosure(props) {
  const open = props.open === true;
  const onToggle = function () { if (props.onToggle) props.onToggle(); };
  return React.createElement('section', { className: 'bib-set-group' + (open ? ' bib-set-group--expanded' : '') },
    React.createElement('button', {
      type: 'button',
      className: 'bib-set-group-fallback-head',
      'aria-expanded': open,
      'aria-controls': props.contentId,
      onClick: onToggle,
    },
      props.title,
      React.createElement('span', { className: 'bib-set-group-action', 'aria-hidden': 'true' },
        open ? t('ui.collapse') : t('ui.expand'),
        bibSetChevron({ expanded: open }))),
    // 收合态隐藏三件套：grid 0fr（无高度）+ visibility（不可见且不可聚焦）+ aria-hidden（读屏隐藏）。
    // 不再挂 inert：visibility:hidden 的内容本来就进不了 Tab 序，React 18 又不认识这个属性。
    React.createElement('div', {
      id: props.contentId,
      className: 'bib-set-collapse' + (open ? ' bib-set-collapse--expanded' : ' bib-set-collapse--collapsed'),
      'aria-hidden': open ? undefined : 'true',
    }, React.createElement('div', { className: 'bib-set-collapse-inner' }, props.children)));
}

// 「插件信息」内部的小节分块：同一计费形态的字段放在一块，各自带标题与一句话说明。
// 只做阅读分组 —— 不改变任何字段的显隐、顺序语义或信息栏位置（section 与 group 互不读写）。
// 没有声明 section 的组（native / notice）原样返回，一个字节都不用改。
function bibSetFieldBlocks(visibleFields, props) {
  const rowsOf = function (fields) { return fields.map(function (field) { return bibSetFieldRow(field, props); }); };
  if (!visibleFields.some(function (field) { return !!field.section; })) return rowsOf(visibleFields);
  const known = FIELD_SECTIONS.map(function (section) { return section.id; });
  const blocks = [];
  for (const section of FIELD_SECTIONS) {
    const sectionFields = visibleFields.filter(function (field) { return field.section === section.id; });
    if (sectionFields.length === 0) continue;
    blocks.push(React.createElement('div', { key: 's-' + section.id, className: 'bib-set-subsection' },
      React.createElement('span', { className: 'bib-set-subsection-head' },
        React.createElement('span', { className: 'bib-set-subsection-label' }, t(section.label)),
        React.createElement('span', { className: 'bib-set-subsection-desc' }, t(section.desc))),
      rowsOf(sectionFields)));
  }
  // 认不出小节的字段不能被悄悄丢掉（漏标由守卫测试拦，这里保证渲染不丢行），排在最后。
  const orphans = visibleFields.filter(function (field) { return known.indexOf(field.section) === -1; });
  if (orphans.length > 0) blocks.push(React.createElement('div', { key: 's-orphan', className: 'bib-set-subsection' }, rowsOf(orphans)));
  return blocks;
}

function bibSetFieldGroups(props) {
  const groups = [];
  // 设置页只列「当前宿主真正有效」的开关：新宿主 = 两个原生按钮开关；旧宿主 = 旧统计行七个字段。
  // 桌面页再用 settingsFieldsForPage 去掉 goOnly 字段（只在 DSH Go 配置页出现）。
  const hostFields = settingsFieldsForPage(props.nativePills);
  for (let g = 0; g < FIELD_GROUP_ORDER.length; g++) {
    const group = FIELD_GROUP_ORDER[g];
    const groupFields = hostFields.filter(function (field) { return field.group === group; });
    if (groupFields.length === 0) continue;
    const visibleFields = groupFields.filter(function (field) { return props.matchesSearch(field, props.query); });
    // 搜索无命中的组整组不渲染（空状态由上层统一给出）
    if (props.searchActive && visibleFields.length === 0) continue;
    const groupLabel = FIELD_GROUP_LABELS[group] ? t(FIELD_GROUP_LABELS[group]) : group;
    // 组卡只保留名称、分工说明与明确的动作；状态数字会增加阅读负担。
    // 新宿主原生组只有两个「原生按钮」开关，说明文字必须换成按钮版（旧说明讲的是统计行七个字段）。
    const descKey = group === 'native' && props.nativePills
      ? 'group.native.desc.pills'
      : (props.nativePills && group === 'plugin' ? 'meta.description' : FIELD_GROUP_DESC_KEYS[group]);
    const title = React.createElement('span', { className: 'bib-set-group-head' },
      React.createElement('span', { className: 'bib-set-group-label' }, groupLabel),
      descKey ? React.createElement('span', { className: 'bib-set-group-desc' }, t(descKey)) : null);
    groups.push(React.createElement(bibSetDisclosure, {
      key: 'g-' + group,
      title: title,
      contentId: 'bib-set-group-' + group,
      open: props.groupOpenOf(group),
      onToggle: function () { props.onGroupToggle(group); },
    }, React.createElement('div', { className: 'bib-set-body' }, bibSetFieldBlocks(visibleFields, props))));
  }
  return groups;
}

// 「时间与日期」独立设置区（决策 3）：主/世界时间的时区。时间显示统一用通用格式，不提供格式选项。
// 对应字段开关全关时整区隐藏；区内每个字段块照宿主 settings-form 字段基线。
function bibSetTimeDateSection(props) {
  const mainOn = props.fieldOn('mainTime');
  const worldOn = props.fieldOn('worldTime');
  if (!mainOn && !worldOn) return null;
  const zoneRow = function (key, labelKey, zone) {
    // 与「语言」卡同一行语义：label 左、控件右（B 型参数行）。select 右对齐后
    // 两行的控件边缘齐线，不再随 label 宽度漂移（2026-11-12 概览审计）。
    return React.createElement('div', { key: key, className: 'bib-set-fieldblock' },
      React.createElement('div', { className: 'bib-set-fieldblock-copy' },
        React.createElement('span', { className: 'bib-set-fieldblock-label' }, t(labelKey))),
      React.createElement('div', { className: 'bib-set-fieldblock-control' },
        React.createElement(bibSetTimeZonePicker, {
          label: t(labelKey),
          value: zone,
          onChange: function (value) { props.onTimeZoneChange(key === 'main-zone' ? 'main' : 'world', value); },
        })));
  };
  const blocks = [];
  if (mainOn) blocks.push(zoneRow('main-zone', 'ui.mainTimeZone', props.timeZonesOf().main));
  if (worldOn) blocks.push(zoneRow('world-zone', 'ui.worldTimeZone', props.timeZonesOf().world));
  return React.createElement('section', { className: 'bib-set-card bib-set-card--panel', 'aria-labelledby': 'bib-set-time-date-title' },
    bibSetCardHeader({
      static: true,
      titleId: 'bib-set-time-date-title',
      title: t('ui.timeDateTitle'),
      description: t('ui.timeDateDesc'),
    }),
    React.createElement('div', { className: 'bib-set-fieldblocks' }, blocks));
}

// 「自定义文字」独立设置区（决策 3）：与其它区块同一张卡面 + 同一个一级卡头，
// 输入框是字段节（C 型）：控件满宽在上、字数提示在下（照原生 field「控件上、说明下」）。
// 对应开关关闭时整区隐藏。
function bibSetCustomTextSection(props) {
  if (!props.fieldOn('customText')) return null;
  return React.createElement('section', { className: 'bib-set-card bib-set-card--panel', 'aria-labelledby': 'bib-set-custom-text-title' },
    bibSetCardHeader({
      static: true,
      titleId: 'bib-set-custom-text-title',
      // 与字段开关同一名字（field.customText.label「自定义文字」）：ui.customTextTitle 是
      // 「自定义文本」，同一东西两个名字会被读成两个功能（概览审计抓出）。
      title: t('field.customText.label'),
      description: t('ui.customTextSectionDesc'),
    }),
    React.createElement('div', { className: 'bib-set-fieldblocks' },
      React.createElement('div', { className: 'bib-set-field' },
        bibSetInput({
          layout: 'bib-set-input--block',
          fallbackClassName: 'bib-set-custom-text-input',
          attrs: {
            id: 'bib-set-custom-text-input',
            type: 'text',
            placeholder: t('ui.customTextPlaceholder'),
            maxLength: 64,
            value: props.customTextDraft !== null ? props.customTextDraft : props.customTextOf(),
            onChange: function (event) { props.onCustomTextChange(event.target.value); },
            onBlur: props.onCustomTextCommit,
            onKeyDown: function (event) { if (event.key === 'Enter') { event.preventDefault(); props.onCustomTextCommit(); } },
            'aria-label': t('field.customText.label'),
          },
        }),
        React.createElement('p', { className: 'bib-set-field-hint' },
          t('ui.customTextCount', { value: props.customTextOf().length })))));
}

// ===== 插件设置页的通用两段式分段控件 =====
// 最初只服务「订阅窗口百分比方向」（quotaDisplayMode），2026-09-25 起也服务「更新方式」
// （全自动更新 / 手动更新），因此取值归一改为可注入：默认仍是 normalizeQuotaDisplayMode，
// 别的用途必须显式传 normalize —— 否则非余额方向的值会被归一成 remaining，出现「两项都没选中」。
//
// 2026-10-13：优先渲染宿主原生 SegmentedControl（半透明轨道 + 白色滑块 + 主色文字，
// 与宿主自己的「添加方式」等两选一控件完全同一套外观，宿主换皮自动跟随）。
// 它的语义是 tablist：每个 tab 用 aria-controls 指向 <id>-<value>-panel，调用方必须把
// 对应的 tabpanel 一起渲染出来（本插件的两处用法都这样做，见 bibSetQuotaDisplaySection
// 与 bibSetVersionSection）——不渲染就会留下悬空引用。
//
// 兜底路径（老宿主没有该组件）仍是插件自绘的两段式：role=radiogroup + 子项 role=radio + aria-checked
// + roving tabindex，方向键 / Home / End 键盘可达（与色板圆点同一套交互约定）。
// 兜底选中态：background: var(--bib-set-brand-strong)（#4a63e8 同色相深档 × #fff = 4.95:1，
// 满足 AGENTS.md 对比度铁律 4.5:1 主句；#4d6bfe 实测只有 4.33:1 达不到）+ #fff + font-weight:600，
// hover 仍保持该深档、不跟随主题变浅。真实色值由 tests/test-quota-display-mode.js 做真实
// sRGB 相对亮度计算锁定（不用字符串断言代替）。
function bibSetQuotaMode(props) {
  const options = props.options || [
    { value: 'remaining', label: t('ui.quotaDisplayRemaining') },
    { value: 'used', label: t('ui.quotaDisplayUsed') },
  ];
  const normalize = typeof props.normalize === 'function' ? props.normalize : normalizeQuotaDisplayMode;
  const normalized = normalize(props.value);
  // 归一结果必须落在选项集合里：原生控件用「选中项的下标」摆滑块，落在集合外会让
  // selected = -1（滑块消失、所有 tab 的 tabIndex 都是 -1，整组不可 Tab）。落空时取第一项。
  const current = options.some(function (option) { return option.value === normalized; })
    ? normalized
    : options[0].value;
  if (BIB_SET_NATIVE_SEGMENTED) {
    return React.createElement(BIB_SET_NATIVE_SEGMENTED, {
      id: props.id || 'bib-set-quota-mode',
      value: current,
      options: options,
      label: props.label || t('ui.quotaDisplayModeTitle'),
      disabled: props.disabled === true,
      className: props.className,
      onChange: function (next) { if (props.onSelect) props.onSelect(next); },
    });
  }
  const refs = React.useRef({});
  const select = function (value) { if (props.onSelect) props.onSelect(value); };
  const moveTo = function (value) {
    const node = refs.current[value];
    if (node && typeof node.focus === 'function') node.focus();
    select(value);
  };
  const step = function (value, offset) {
    let index = 0;
    for (let i = 0; i < options.length; i++) { if (options[i].value === value) index = i; }
    moveTo(options[(index + offset + options.length) % options.length].value);
  };
  const onKey = function (event, value) {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') { event.preventDefault(); step(value, 1); }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') { event.preventDefault(); step(value, -1); }
    else if (event.key === 'Home') { event.preventDefault(); moveTo(options[0].value); }
    else if (event.key === 'End') { event.preventDefault(); moveTo(options[options.length - 1].value); }
  };
  return React.createElement('span', {
    className: 'bib-set-quota-mode',
    role: 'radiogroup',
    'aria-label': props.label || t('ui.quotaDisplayModeTitle'),
  }, options.map(function (option) {
    const selected = option.value === current;
    return React.createElement('button', {
      key: option.value,
      type: 'button',
      ref: function (node) { refs.current[option.value] = node; },
      className: props.optionClassName || 'bib-set-quota-mode-opt',
      role: 'radio',
      'aria-checked': selected,
      tabIndex: selected ? 0 : -1,
      onClick: function () { select(option.value); },
      onKeyDown: function (event) { onKey(event, option.value); },
    }, option.label);
  }));
}

// 「订阅窗口百分比方向」独立设置区：与「时间与日期」「自定义文字」同构（静态卡片头 + 字段块）。
// 三个订阅窗口字段（5 小时 / 周 / 月）全关时整区隐藏，与其它设置区的显隐规则一致。
const BIB_SET_QUOTA_MODE_ID = 'bib-set-quota-mode';
function bibSetQuotaDisplaySection(props) {
  const windowsOn = ['subWindow5h', 'subWindowWeek', 'subWindowMonth'].some(function (id) { return props.fieldOn(id); });
  if (!windowsOn) return null;
  const native = !!BIB_SET_NATIVE_SEGMENTED;
  const mode = normalizeQuotaDisplayMode(props.modeOf());
  const desc = t('ui.quotaDisplayModeDesc');
  // 原生分段控件是 tablist，用 aria-controls 指向 <id>-<value>-panel。宿主自己的用法是
  // 「两个 panel 都渲染、非选中项 hidden」，照做：页面上不留悬空引用，说明文案也就近放在控件下面
  // （与宿主「控件在上、说明在下」的排布一致）。兜底路径没有 tablist，说明仍留在区块头里。
  const panels = native ? ['remaining', 'used'].map(function (value) {
    return React.createElement('p', {
      key: value,
      id: BIB_SET_QUOTA_MODE_ID + '-' + value + '-panel',
      role: 'tabpanel',
      'aria-labelledby': BIB_SET_QUOTA_MODE_ID + '-' + value,
      className: 'bib-set-fieldblock-hint',
      hidden: value !== mode,
    }, desc);
  }) : null;
  // 卡头承载「标题」与其他区块同一层级；说明不进卡头 —— 原生分支里说明是选中的那条
  // 可见 tabpanel（控件下方，随选中项切换），卡头再放一份就是重复文案（概览审计抓出）；
  // 兜底分支没有 tabpanel，说明留在卡头。
  return React.createElement('section', { className: 'bib-set-card bib-set-card--panel', 'aria-labelledby': 'bib-set-quota-mode-title' },
    bibSetCardHeader({
      static: true,
      titleId: 'bib-set-quota-mode-title',
      title: t('ui.quotaDisplayModeTitle'),
      description: native ? undefined : desc,
    }),
    React.createElement('div', { className: 'bib-set-fieldblocks' },
      React.createElement('div', { className: 'bib-set-field' },
        React.createElement('div', { className: 'bib-set-field-control' },
          React.createElement(bibSetQuotaMode, {
            id: BIB_SET_QUOTA_MODE_ID,
            label: t('ui.quotaDisplayModeTitle'),
            value: mode,
            onSelect: props.onModeChange,
            // 布局类：原生控件是 inline-grid，落在列向 flex 里会被 stretch 拉满整行；
            // 只做 align-self / 最大宽度这类布局声明，外观仍全部交还宿主。
            className: native ? 'bib-set-segmented' : null,
          })),
        native ? panels : null)));
}

// v1.28.0：显示货币卡片（issue #317）。与额度显示方向同属「数字怎么显示」的偏好卡，
// 同一套卡片语法：卡头（标题＋说明）＋下拉选择器。控件选 bibSetSelect（宿主原生
// Menu＋<select> 兜底，时区同款），不用分段控件：8 个选项按分段控件每项最小 72px
// 会溢出；不用开关：这是多选一，不是二值。选项标签用币种代码＋符号（如 USD $），
// 语言中立，不另增文案键；auto 一项用文案键（各语已翻）。
function bibSetDisplayCurrencySection(props) {
  const current = normalizeDisplayCurrency(props.currencyOf());
  return React.createElement('section', { className: 'bib-set-card bib-set-card--panel', 'aria-labelledby': 'bib-set-display-currency-title' },
    bibSetCardHeader({
      static: true,
      titleId: 'bib-set-display-currency-title',
      title: t('ui.displayCurrencyTitle'),
      description: t('ui.displayCurrencyDesc'),
    }),
    React.createElement('div', { className: 'bib-set-fieldblocks' },
      React.createElement('div', { className: 'bib-set-field' },
        React.createElement('div', { className: 'bib-set-field-control' },
          React.createElement(bibSetSelect, {
            value: current,
            label: t('ui.displayCurrencyTitle'),
            options: displayCurrencyOptions(),
            fallbackClassName: 'bib-set-display-currency',
            onChange: props.onCurrencyChange,
          })))));
}

// 显示货币下拉选项（设置页两条渲染路径共用）：auto 一项用文案键，其余「代码＋符号」。
function displayCurrencyOptions() {
  return [{ id: 'auto', label: t('ui.displayCurrencyAuto') }].concat(
    DISPLAY_CURRENCIES.filter(function (c) { return c !== 'auto'; }).map(function (c) {
      const meta = DISPLAY_CURRENCY_META[c] || { symbol: '' };
      return { id: c, label: c + ' ' + meta.symbol };
    }));
}

// 价目表验证状态卡（pricing-watch）：只读，无控件。host 随 getFieldConfig 下发
// { checkedAt, stale, source, holidaysThrough, holidaysExpired }；
// 老宿主不下发该字段时本区返回 null、不占位。stale（>7 天未验证）与节假日表过期时
// 各出一行警告；正常时只在卡头说明里写最后验证时间。
function bibSetPricingCatalogSection(props) {
  const status = props.pricingCatalog;
  if (!status || typeof status !== 'object') return null;
  const checkedAt = Number.isFinite(status.checkedAt) && status.checkedAt > 0 ? status.checkedAt : null;
  const timeText = checkedAt ? bibSetRelativeTime(checkedAt) : null;
  const desc = status.source === 'builtin'
    ? t('ui.pricingCatalogBuiltin', { date: checkedAt ? new Date(checkedAt).toISOString().slice(0, 10) : '' })
    : t('ui.pricingCatalogVerified', { time: timeText || '' });
  return React.createElement('section', { className: 'bib-set-card bib-set-card--panel', 'aria-labelledby': 'bib-set-pricing-catalog-title' },
    bibSetCardHeader({
      static: true,
      titleId: 'bib-set-pricing-catalog-title',
      title: t('ui.pricingCatalogTitle'),
      description: desc,
    }),
    status.stale && timeText
      ? bibSetAlert({ tone: 'warning', children: t('ui.pricingCatalogStale', { time: timeText }) })
      : null,
    status.holidaysExpired
      ? bibSetAlert({ tone: 'warning', children: t('ui.pricingCatalogHolidaysExpired', { year: status.holidaysThrough }) })
      : null);
}

// 设置区注册表：设置页的区块组成与顺序只在这里排。要加一个新区 = 在这张表里加一行，
// 不要在 InfoBarSettingsSection 的 return 里再插一段（体系统一化：加东西改 1 处）。
// 每行 render(ctx) 收到同一个上下文包；返回 null 的区不占位（与原来直写 null 一致）。

// ---------- v1.24.0：额度凭据设置区（阿里 AccessKey / Kimi Key）----------
// 目的：用户不看发布说明，也能在插件页里把「查额度需要的只读凭据」配好。
// 值由 host 侧写进 DSH 凭据存储（ctx.credentials.set → 本机 .credentials.yaml，0600），
// 插件自己的 settings.json 里不留明文，界面保存后也不再回显。
// v1.24.0：额度凭据目录（构建时从 src/constants.js 注入；新增额度来源只改那张表）
const CREDENTIAL_CATALOG = [
  {
    id: 'alibaba',
    labelKey: 'ui.qwenTokenPlan',
    mode: 'subscription',
    providers: ['qwen-token-plan', 'qwen-token-plan-cn', 'qwen-token-plan-individual', 'qwen-token-plan-individual-cn', 'qwen-token-plan-team', 'qwen-token-plan-team-cn'],
    official: true,
    verification: 'unverified',
    detectRefs: ['QWEN_TOKEN_PLAN_API_KEY', 'QWEN_TOKEN_PLAN_CN_API_KEY', 'QWEN_TOKEN_PLAN_INDIVIDUAL_API_KEY', 'QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY', 'QWEN_TOKEN_PLAN_TEAM_API_KEY', 'QWEN_TOKEN_PLAN_TEAM_CN_API_KEY'],
    credentials: [
      { ref: 'ALIBABA_CLOUD_ACCESS_KEY_ID', labelKey: 'ui.credentialAlibabaIdLabel', hintKey: 'ui.credentialAlibabaIdHint', inline: true },
      { ref: 'ALIBABA_CLOUD_ACCESS_KEY_SECRET', labelKey: 'ui.credentialAlibabaSecretLabel', hintKey: 'ui.credentialAlibabaHint', inline: true },
    ],
  },
  {
    id: 'kimi-coding',
    labelKey: 'ui.kimiCoding',
    mode: 'subscription',
    providers: ['kimi-coding'],
    oauthRecord: 'llm-pi-ai/kimi-coding',
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'KIMI_API_KEY', labelKey: 'ui.credentialKimiKeyLabel', hintKey: 'ui.credentialKimiHint', inline: false },
    ],
  },
  {
    id: 'minimax',
    labelKey: 'ui.minimax',
    mode: 'subscription',
    providers: ['minimax', 'minimax-cn'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'MINIMAX_API_KEY', inline: false },
      { ref: 'MINIMAX_CN_API_KEY', inline: false },
    ],
  },
  {
    id: 'xiaomi-token-plan',
    labelKey: 'ui.xiaomiMiMo',
    mode: 'subscription',
    providers: ['xiaomi', 'xiaomi-token-plan-cn', 'xiaomi-token-plan-sgp', 'xiaomi-token-plan-ams'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'XIAOMI_TOKEN_PLAN_CN_API_KEY', inline: false },
      { ref: 'XIAOMI_TOKEN_PLAN_SGP_API_KEY', inline: false },
      { ref: 'XIAOMI_TOKEN_PLAN_AMS_API_KEY', inline: false },
      // XIAOMI_API_KEY 是按量余额的推理 Key（DSH 设置 → 模型 里配），不进插件设置页。
      { ref: 'XIAOMI_API_KEY', inline: false },
    ],
    detectRefs: ['XIAOMI_API_KEY', 'XIAOMI_TOKEN_PLAN_CN_API_KEY', 'XIAOMI_TOKEN_PLAN_SGP_API_KEY', 'XIAOMI_TOKEN_PLAN_AMS_API_KEY'],
  },
  {
    id: 'zhipu',
    labelKey: 'ui.zhipu',
    mode: 'subscription',
    providers: ['zai', 'zai-coding-cn'],
    official: false,
    verification: 'third-party',
    // 两个 Key 都是推理 Key（DSH 设置 → 模型 里 zai / zai-coding-cn 的模型 Key），查额度直接复用：
    // 插件设置页不再提供第二遍输入，只靠 detectRefs 识别「已绑定」。
    credentials: [
      { ref: 'ZAI_API_KEY', inline: false },
      { ref: 'ZAI_CODING_CN_API_KEY', inline: false },
    ],
    detectRefs: ['ZAI_API_KEY', 'ZAI_CODING_CN_API_KEY'],
  },
  {
    id: 'command-code',
    labelKey: 'ui.commandCode',
    mode: 'subscription',
    providers: ['command', 'command-code'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'COMMAND_CODE_API_KEY', inline: false },
      { ref: 'CMD_API_KEY', inline: false },
    ],
  },
  {
    id: 'opencode-go',
    label: 'OpenCode Go',
    mode: 'subscription',
    providers: ['opencode-go', 'opencode', 'dsh-opencode-go'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'OPENCODE_GO_API_KEY', inline: false },
    ],
  },
  {
    id: 'openkodo',
    label: 'OpenKodo',
    mode: 'subscription',
    providers: ['openkodo'],
    official: true,
    verification: 'third-party',
    // 推理 Key（ok_live_…）本身就能查官方用量接口，复用 DSH 设置 → 模型 里配的那把，不重复输入。
    credentials: [
      { ref: 'OPENKODO_API_KEY', inline: false },
    ],
    detectRefs: ['OPENKODO_API_KEY'],
  },
  {
    id: 'volcengine-ark',
    label: 'Volcengine Ark',
    mode: 'subscription',
    providers: ['volcengine-ark', 'ark-agent-plan', 'ark-coding-plan'],
    official: true,
    verification: 'third-party',
    // 用量在控制面 OpenAPI（GetAFPUsage / GetCodingPlanUsage），推理套餐 Key 调不动，
    // 必须另配火山引擎 AK/SK 签名——与阿里 Token Plan 同例，inline 在插件设置页填。
    credentials: [
      { ref: 'VOLC_ACCESS_KEY', labelKey: 'ui.credentialVolcengineIdLabel', hintKey: 'ui.credentialVolcengineIdHint', inline: true },
      { ref: 'VOLC_SECRET_KEY', labelKey: 'ui.credentialVolcengineSecretLabel', hintKey: 'ui.credentialVolcengineHint', inline: true },
    ],
    detectRefs: ['ARK_AGENT_PLAN_API_KEY', 'ARK_CODING_PLAN_API_KEY'],
  },
  {
    id: 'clinepass',
    label: 'ClinePass',
    mode: 'subscription',
    providers: ['clinebot', 'clinepass', 'cline-pass'],
    official: false,
    verification: 'third-party',
    // 推理 Key 本身就能查用量接口，复用 DSH 设置 → 模型 里配的那把，不重复输入。
    credentials: [
      { ref: 'CLINE_API_KEY', inline: false },
      { ref: 'CLINEBOT_API_KEY', inline: false },
    ],
    detectRefs: ['CLINE_API_KEY', 'CLINEBOT_API_KEY'],
  },
  {
    id: 'tencent-token-plan',
    label: 'Tencent Token Plan',
    mode: 'subscription',
    providers: ['tokenhub-plan', 'tencent-tokenplan', 'tencent-token-plan'],
    official: true,
    verification: 'third-party',
    // 用量在腾讯云控制面 API（DescribeTokenPlanPersonalPackage），套餐推理 Key（sk-tp-…）
    // 调不动，必须另配腾讯云 SecretId/SecretKey 做 TC3 签名——与阿里/火山同例，inline 填。
    credentials: [
      { ref: 'TENCENTCLOUD_SECRET_ID', labelKey: 'ui.credentialTencentIdLabel', hintKey: 'ui.credentialTencentIdHint', inline: true },
      { ref: 'TENCENTCLOUD_SECRET_KEY', labelKey: 'ui.credentialTencentSecretLabel', hintKey: 'ui.credentialTencentHint', inline: true },
    ],
    detectRefs: ['TOKENPLAN_API_KEY', 'TOKENHUB_API_KEY'],
  },
  {
    id: 'stepfun-plan',
    label: 'StepFun Step Plan',
    mode: 'subscription',
    providers: ['stepfun-plan', 'step-plan', 'stepfun-plan-intl'],
    official: true,
    verification: 'third-party',
    // Step Plan 套餐 Key 本身就能查官方用量接口（GET /step_plan/v1/usage），复用
    // DSH 设置 → 模型 里配的那把，不重复输入。按量计费的 STEPFUN_API_KEY 在套餐
    // 端点会被拒，不登记进来冒充。
    credentials: [
      { ref: 'STEP_PLAN_API_KEY', inline: false },
      { ref: 'STEPFUN_PLAN_API_KEY', inline: false },
    ],
    detectRefs: ['STEP_PLAN_API_KEY', 'STEPFUN_PLAN_API_KEY'],
  },
  {
    id: 'zenmux',
    label: 'ZenMux',
    mode: 'subscription',
    providers: ['zenmux'],
    official: true,
    verification: 'third-party',
    // 官方订阅详情接口只接受 Management API Key，普通推理 Key 不支持，
    // 必须在插件设置页「额度凭据」另填（与阿里/火山/腾讯同例）。
    credentials: [
      { ref: 'ZENMUX_MANAGEMENT_API_KEY', labelKey: 'ui.credentialZenmuxLabel', hintKey: 'ui.credentialZenmuxHint', inline: true },
    ],
    detectRefs: ['ZENMUX_API_KEY'],
  },
  {
    id: 'nanogpt',
    label: 'NanoGPT',
    mode: 'subscription',
    providers: ['nanogpt'],
    official: true,
    verification: 'third-party',
    credentials: [
      { ref: 'NANOGPT_API_KEY', inline: false },
    ],
    detectRefs: ['NANOGPT_API_KEY'],
  },
  {
    id: 'synthetic',
    label: 'Synthetic',
    mode: 'subscription',
    providers: ['synthetic'],
    official: true,
    verification: 'third-party',
    credentials: [
      { ref: 'SYNTHETIC_API_KEY', inline: false },
    ],
    detectRefs: ['SYNTHETIC_API_KEY'],
  },
  {
    id: 'ollama-cloud',
    label: 'Ollama Cloud',
    mode: 'subscription',
    providers: ['ollama-cloud', 'ollama'],
    official: true,
    verification: 'third-party',
    credentials: [
      { ref: 'OLLAMA_API_KEY', inline: false },
    ],
    detectRefs: ['OLLAMA_API_KEY'],
  },
  {
    id: 'custom-gateway',
    label: 'New API / Sub2API',
    mode: 'subscription',
    providers: ['new-api', 'one-api', 'sub2api', 'packycode', 'packyapi', 'anyrouter', 'agentrouter'],
    official: false,
    verification: 'third-party',
    // 通用网关（New API / One API / Sub2API 家族，PackyCode 等站点同底座）：
    // 站点地址因人而异，插件拿不到 DSH 里自定义 provider 的 baseURL，
    // 需在插件设置页「额度凭据」填站点地址 + 该站点的 API Key，只发往该站点。
    credentials: [
      { ref: 'CUSTOM_GATEWAY_BASE_URL', labelKey: 'ui.credentialGatewayUrlLabel', hintKey: 'ui.credentialGatewayUrlHint', inline: true },
      { ref: 'CUSTOM_GATEWAY_API_KEY', labelKey: 'ui.credentialGatewayKeyLabel', hintKey: 'ui.credentialGatewayHint', inline: true },
    ],
  },
  {
    id: 'vercel-ai-gateway',
    label: 'Vercel AI Gateway',
    mode: 'subscription',
    providers: ['vercel-ai-gateway'],
    official: true,
    verification: 'third-party',
    // 官方 credits 接口（GET ai-gateway.vercel.sh/v1/credits）同一响应含预付
    // balance 与 Token Pass 订阅 token_pass（remaining/resets_at/5 小时 window）；
    // 推理 Key 本身可查，不重复输入。无 Token Pass 时显示预付余额。
    credentials: [
      { ref: 'AI_GATEWAY_API_KEY', inline: false },
    ],
    detectRefs: ['AI_GATEWAY_API_KEY'],
  },
  {
    id: 'fireworks-nexus',
    label: 'Fireworks Nexus',
    mode: 'subscription',
    providers: ['fireworks-nexus', 'nexus'],
    official: true,
    verification: 'third-party',
    // Fireworks Nexus 订阅（Pro/Max/Ultra/Team，含用量 5 小时滚动窗 + 月窗）：
    // 官方开源 Nexus CLI（fw-ai-external/nexus-cli）credit-standing 源码核对——
    // GET api.fireworks.ai/verifyApiKey 取 account/email 头 → ListUsers 按邮箱
    // 定位座位 → GET /v1/accounts/{a}/users/{u}/nexusPlanUsage 读
    // monthly.usedPercent / rollingWindow.usedPercent（0–100 口径）。
    // Nexus 在 DSH 里默认写 provider id `fireworks`（与平台按量账单同 id 同
    // FIREWORKS_API_KEY，三态互斥下保持账单口径）；把 provider id 改成
    // fireworks-nexus / nexus 即显示订阅窗口。Key 复用推理 Key，不重复输入；
    // 目录 ref 用 Nexus DSH profile 的凭据名，避免与账单条目 ref 重复。
    credentials: [
      { ref: 'NEXUS_DSH_FIREWORKS_API_KEY', inline: false },
    ],
    detectRefs: ['NEXUS_DSH_FIREWORKS_API_KEY', 'FIREWORKS_API_KEY'],
  },
  {
    id: 'mistral',
    label: 'Mistral Vibe',
    mode: 'subscription',
    providers: ['mistral'],
    official: true,
    verification: 'third-party',
    // Mistral Vibe 订阅（Pro/Max/Team，Vibe 用量 5h/周/月窗口 + API 月度
    // allowance）：官方 Beta Billing 文档（docs.mistral.ai）与官方开源 Vibe
    // CLI（mistralai/mistral-vibe）_billing.py 源码逐项核对——
    // GET api.mistral.ai/v1/billing/budget 读 vibe_budget windows 与
    // api_budget，GET /v1/billing/subscription 补 plan_name。无组织用量
    // 权限时官方返回用户自己座位的预算，推理 Key 本身可查，不重复输入；
    // 无座位 403 按无套餐明确提示。
    credentials: [
      { ref: 'MISTRAL_API_KEY', inline: false },
    ],
    detectRefs: ['MISTRAL_API_KEY'],
  },
  {
    id: 'codex',
    label: 'ChatGPT / Codex',
    mode: 'subscription',
    providers: ['openai-codex', 'chatgpt', 'chatgpt-siwc', 'codex'],
    official: true,
    verification: 'third-party',
    credentials: [],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    mode: 'balance',
    providers: ['deepseek', 'deepseek-official', 'deepseek-account'],
    official: true,
    verification: 'third-party',
    credentials: [],
  },
  {
    id: 'moonshot',
    label: 'Moonshot / Kimi',
    mode: 'balance',
    providers: ['moonshotai', 'moonshotai-cn', 'kimi-coding'],
    official: true,
    verification: 'third-party',
    credentials: [{ ref: 'MOONSHOT_API_KEY', inline: false }],
    detectRefs: ['MOONSHOT_API_KEY'],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    mode: 'balance',
    providers: ['openrouter'],
    official: true,
    verification: 'third-party',
    credentials: [{ ref: 'OPENROUTER_API_KEY', inline: false }],
    detectRefs: ['OPENROUTER_API_KEY'],
  },
  {
    id: 'stepfun',
    label: 'StepFun',
    mode: 'balance',
    providers: ['stepfun'],
    official: true,
    verification: 'third-party',
    credentials: [{ ref: 'STEPFUN_API_KEY', inline: false }],
    detectRefs: ['STEPFUN_API_KEY'],
  },
  {
    id: 'together',
    label: 'Together',
    mode: 'billing',
    providers: ['together'],
    official: true,
    verification: 'third-party',
    credentials: [{ ref: 'TOGETHER_API_KEY', inline: false }],
    detectRefs: ['TOGETHER_API_KEY'],
  },
  {
    id: 'fireworks',
    label: 'Fireworks',
    mode: 'billing',
    providers: ['fireworks'],
    official: true,
    verification: 'third-party',
    credentials: [{ ref: 'FIREWORKS_API_KEY', inline: false }],
    detectRefs: ['FIREWORKS_API_KEY'],
  },
  {
    id: 'cloudflare',
    label: 'Cloudflare',
    mode: 'billing',
    providers: ['cloudflare-ai-gateway', 'cloudflare-workers-ai'],
    official: true,
    verification: 'third-party',
    credentials: [
      { ref: 'CLOUDFLARE_API_KEY', inline: false },
      { ref: 'CLOUDFLARE_ACCOUNT_ID', inline: false },
    ],
    detectRefs: ['CLOUDFLARE_API_KEY', 'CLOUDFLARE_ACCOUNT_ID'],
  },
  {
    id: 'huggingface',
    label: 'Hugging Face',
    mode: 'billing',
    providers: ['huggingface'],
    official: true,
    verification: 'third-party',
    credentials: [
      { ref: 'HF_TOKEN', inline: false },
      { ref: 'HUGGING_FACE_HUB_TOKEN', inline: false },
    ],
    detectRefs: ['HF_TOKEN', 'HUGGING_FACE_HUB_TOKEN'],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    mode: 'billing',
    providers: ['openai'],
    official: true,
    verification: 'unverified',
    // OpenAI 没有公开余额接口；官方 Costs API（GET /v1/organization/costs）给组织本月真实花费，
    // 但只接受 Admin API Key（sk-admin-…），推理 Key 调不动——与 ZenMux 同例，inline 在插件设置页填。
    credentials: [
      { ref: 'OPENAI_ADMIN_KEY', labelKey: 'ui.credentialOpenaiAdminLabel', hintKey: 'ui.credentialOpenaiAdminHint', inline: true },
    ],
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    mode: 'billing',
    providers: ['anthropic'],
    official: true,
    verification: 'unverified',
    // Anthropic 没有余额接口；Cost Report（GET /v1/organizations/cost_report）给组织本月花费，
    // 只接受 Admin API Key（sk-ant-admin01-…），推理 Key 与 workspace Key 都不行。
    credentials: [
      { ref: 'ANTHROPIC_ADMIN_KEY', labelKey: 'ui.credentialAnthropicAdminLabel', hintKey: 'ui.credentialAnthropicAdminHint', inline: true },
    ],
    detectRefs: ['ANTHROPIC_ADMIN_KEY'],
  },
  {
    id: 'xai',
    label: 'xAI',
    mode: 'billing',
    providers: ['xai'],
    official: true,
    verification: 'unverified',
    // xAI 的预付余额与账单在 Management API，只接受 Management Key（推理 Key 不行）；
    // 团队 id 由 Key 校验接口自动取得，不用用户另填。
    credentials: [
      { ref: 'XAI_MANAGEMENT_KEY', labelKey: 'ui.credentialXaiManagementLabel', hintKey: 'ui.credentialXaiManagementHint', inline: true },
    ],
    detectRefs: ['XAI_MANAGEMENT_KEY'],
  },
  {
    id: 'baseten',
    label: 'Baseten',
    mode: 'billing',
    providers: ['baseten'],
    official: true,
    verification: 'unverified',
    credentials: [{ ref: 'BASETEN_API_KEY', inline: false }],
    detectRefs: ['BASETEN_API_KEY'],
  },
  {
    id: 'qiniu',
    label: 'Qiniu',
    mode: 'billing',
    providers: ['qiniu'],
    official: true,
    verification: 'unverified',
    credentials: [{ ref: 'QINIU_API_KEY', inline: false }],
    detectRefs: ['QINIU_API_KEY'],
  },
  {
    id: 'ppio',
    label: 'PPIO',
    mode: 'balance',
    providers: ['ppio'],
    official: true,
    verification: 'unverified',
    credentials: [{ ref: 'PPIO_API_KEY', inline: false }],
    detectRefs: ['PPIO_API_KEY'],
  },
  {
    id: 'venice',
    label: 'Venice',
    mode: 'balance',
    providers: ['venice'],
    official: true,
    verification: 'unverified',
    credentials: [{ ref: 'VENICE_API_KEY', inline: false }],
    detectRefs: ['VENICE_API_KEY'],
  },
  {
    id: 'cubence',
    label: 'Cubence',
    mode: 'balance',
    providers: ['cubence'],
    official: true,
    verification: 'unverified',
    credentials: [{ ref: 'CUBENCE_API_KEY', inline: false }],
    detectRefs: ['CUBENCE_API_KEY'],
  },
  {
    id: 'radius',
    label: 'Radius',
    mode: 'balance',
    providers: ['radius'],
    official: true,
    verification: 'unverified',
    credentials: [{ ref: 'RADIUS_API_KEY', inline: false }],
    detectRefs: ['RADIUS_API_KEY'],
  },
  {
    id: 'yescode',
    label: 'YesCode',
    mode: 'balance',
    providers: ['yescode'],
    official: false,
    verification: 'third-party',
    credentials: [{ ref: 'YESCODE_API_KEY', inline: false }],
    detectRefs: ['YESCODE_API_KEY'],
  },
  {
    id: 'kilo',
    label: 'Kilo Code',
    mode: 'balance',
    providers: ['kilo'],
    official: false,
    verification: 'third-party',
    credentials: [{ ref: 'KILO_API_KEY', inline: false }],
    detectRefs: ['KILO_API_KEY'],
  },
  {
    id: 'modelscope',
    label: 'ModelScope',
    mode: 'balance',
    providers: ['modelscope'],
    official: true,
    verification: 'unverified',
    credentials: [{ ref: 'MODELSCOPE_API_KEY', inline: false }],
    detectRefs: ['MODELSCOPE_API_KEY'],
  },
  {
    id: 'github-copilot',
    label: 'GitHub Copilot',
    mode: 'subscription',
    providers: ['github-copilot'],
    official: false,
    verification: 'third-party',
    credentials: [{ ref: 'COPILOT_GITHUB_TOKEN', inline: false }],
    detectRefs: ['COPILOT_GITHUB_TOKEN'],
  },
  {
    id: 'v0',
    label: 'v0',
    mode: 'subscription',
    providers: ['v0'],
    official: true,
    verification: 'unverified',
    credentials: [{ ref: 'V0_API_KEY', inline: false }],
    detectRefs: ['V0_API_KEY'],
  },
  {
    id: 'qoder',
    label: 'Qoder',
    mode: 'subscription',
    providers: ['qoder'],
    official: true,
    verification: 'unverified',
    credentials: [
      { ref: 'QODER_PERSONAL_ACCESS_TOKEN', labelKey: 'ui.credentialQoderPatLabel', hintKey: 'ui.credentialQoderPatHint', inline: true },
    ],
  },
  {
    id: 'qoder-cn',
    label: 'Qoder CN',
    mode: 'subscription',
    providers: ['qoder-cn'],
    official: true,
    verification: 'unverified',
    credentials: [
      { ref: 'QODERCN_PERSONAL_ACCESS_TOKEN', labelKey: 'ui.credentialQoderCnPatLabel', hintKey: 'ui.credentialQoderCnPatHint', inline: true },
    ],
  },
  {
    id: 'amp',
    label: 'Amp',
    mode: 'balance',
    providers: ['amp'],
    official: false,
    verification: 'third-party',
    credentials: [{ ref: 'AMP_API_KEY', inline: false }],
    detectRefs: ['AMP_API_KEY'],
  },
  {
    id: 'xfyun',
    label: 'iFLYTEK Astron',
    mode: 'balance',
    providers: ['xfyun-coding', 'xfyun-token'],
    official: true,
    verification: 'unverified',
    credentials: [
      { ref: 'XFYUN_CLI_TOKEN', labelKey: 'ui.credentialXfyunCliLabel', hintKey: 'ui.credentialXfyunCliHint', inline: true },
    ],
  },
  {
    id: 'amazon-bedrock',
    label: 'AWS Bedrock',
    mode: 'billing',
    providers: ['amazon-bedrock'],
    official: true,
    verification: 'third-party',
    credentials: [
      { ref: 'AWS_ACCESS_KEY_ID', inline: false },
      { ref: 'AWS_SECRET_ACCESS_KEY', inline: false },
      { ref: 'AWS_SESSION_TOKEN', inline: false },
    ],
  },
];

function bibSetCredentialSourceLabel(source) {
  // 来源取自 DSH 凭据服务的 describe()：file / env / project-env / user-env（后两者是 .env 文件）
  if (source === 'file') return t('ui.credentialSourceFile');
  if (source === 'env') return t('ui.credentialSourceEnv');
  if (source === 'project-env') return t('ui.credentialSourceProjectEnv');
  if (source === 'user-env') return t('ui.credentialSourceUserEnv');
  if (typeof source === 'string' && source.length > 0) return source;
  return t('ui.credentialSourceOther');
}

// 把「设置页要渲染的凭据行」从 host 返回的 groups 拍平；老宿主还没实现该接口时，
// 退回目录表本身（状态未知、写入不可用），至少把「需要配什么」告诉用户。
function bibSetCredentialRowsFromCatalog(state) {
  const rows = [];
  const groups = state && Array.isArray(state.groups) ? state.groups : [];
  if (groups.length > 0) {
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      const credentials = group && Array.isArray(group.credentials) ? group.credentials : [];
      for (let j = 0; j < credentials.length; j++) {
        const c = credentials[j];
        if (!c || typeof c.ref !== 'string') continue;
        rows.push({
          ref: c.ref,
          providerLabel: (typeof group.labelKey === 'string' && group.labelKey.length > 0) ? t(group.labelKey) : (typeof group.label === 'string' && group.label.length > 0 ? group.label : t('ui.subscription')),
          labelText: (typeof c.labelKey === 'string' && c.labelKey.length > 0) ? t(c.labelKey) : null,
          hintText: (typeof c.hintKey === 'string' && c.hintKey.length > 0) ? t(c.hintKey) : t('ui.credentialGenericHint'),
          configured: c.configured === true,
          source: c.source || null,
          writable: c.writable !== false,
          kimiLoginReused: false,
        });
      }
    }
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].ref === 'KIMI_API_KEY' && !rows[i].configured && state && state.kimiLogin && state.kimiLogin.configured === true) {
        rows[i].kimiLoginReused = true;
      }
    }
    return rows;
  }
  for (let i = 0; i < CREDENTIAL_CATALOG.length; i++) {
    const entry = CREDENTIAL_CATALOG[i];
    const credentials = entry && Array.isArray(entry.credentials) ? entry.credentials : [];
    for (let j = 0; j < credentials.length; j++) {
      const c = credentials[j];
      if (!c || c.inline !== true || typeof c.ref !== 'string') continue;
      rows.push({
        ref: c.ref,
        providerLabel: (typeof entry.labelKey === 'string' && entry.labelKey.length > 0) ? t(entry.labelKey) : (typeof entry.label === 'string' && entry.label.length > 0 ? entry.label : t('ui.subscription')),
        labelText: (typeof c.labelKey === 'string' && c.labelKey.length > 0) ? t(c.labelKey) : null,
        hintText: (typeof c.hintKey === 'string' && c.hintKey.length > 0) ? t(c.hintKey) : t('ui.credentialGenericHint'),
        configured: false,
        source: null,
        writable: false,
        kimiLoginReused: false,
      });
    }
  }
  return rows;
}

// host groups（含 bound）或目录 fallback → 分组行视图。老宿主没返回 bound 时全部归「其他」。
// 行字段与 bibSetCredentialRowsFromCatalog 一致（labelText 通用模板键、hintText 悬停提示）。
function bibSetCredentialGroupsFromCatalog(state) {
  const makeRow = function (group, c, kimiLoginReused) {
    return {
      ref: c.ref,
      providerLabel: (typeof group.labelKey === 'string' && group.labelKey.length > 0) ? t(group.labelKey) : (typeof group.label === 'string' && group.label.length > 0 ? group.label : t('ui.subscription')),
      labelText: (typeof c.labelKey === 'string' && c.labelKey.length > 0) ? t(c.labelKey) : null,
      hintText: (typeof c.hintKey === 'string' && c.hintKey.length > 0) ? t(c.hintKey) : t('ui.credentialGenericHint'),
      configured: c.configured === true,
      source: c.source || null,
      writable: c.writable !== false,
      kimiLoginReused: kimiLoginReused === true,
    };
  };
  const hostGroups = state && Array.isArray(state.groups) ? state.groups : [];
  if (hostGroups.length > 0) {
    const kimiLoginOn = state && state.kimiLogin && state.kimiLogin.configured === true;
    const groups = [];
    for (let i = 0; i < hostGroups.length; i++) {
      const group = hostGroups[i];
      const credentials = group && Array.isArray(group.credentials) ? group.credentials : [];
      const rows = [];
      let kimiBound = false;
      for (let j = 0; j < credentials.length; j++) {
        const c = credentials[j];
        if (!c || typeof c.ref !== 'string') continue;
        const reused = c.ref === 'KIMI_API_KEY' && c.configured !== true && kimiLoginOn;
        if (reused) kimiBound = true;
        rows.push(makeRow(group, c, reused));
      }
      if (rows.length === 0) continue;
      groups.push({ id: group.id, providerLabel: rows[0].providerLabel, bound: group.bound === true || kimiBound, credentials: rows });
    }
    return groups;
  }
  // 目录 fallback（老宿主无接口）：只列目录里的 inline 凭据，状态未知、写入不可用。
  const groups = [];
  for (let i = 0; i < CREDENTIAL_CATALOG.length; i++) {
    const entry = CREDENTIAL_CATALOG[i];
    const credentials = entry && Array.isArray(entry.credentials) ? entry.credentials : [];
    const rows = [];
    for (let j = 0; j < credentials.length; j++) {
      const c = credentials[j];
      if (!c || c.inline !== true || typeof c.ref !== 'string') continue;
      rows.push(makeRow(entry, c, false));
    }
    if (rows.length === 0) continue;
    groups.push({ id: entry.id, providerLabel: rows[0].providerLabel, bound: false, credentials: rows });
  }
  return groups;
}

// 额度凭据卡的错误边界（2026-11-12）：卡内任何渲染错误都收敛成一张警示条，
// 不允许再出现「一个区块崩 → 整页设置打不开」（v1.24.1 事故）。宿主 React 缺少
// Component（极端老宿主）时退回直通组件，至少不比没有边界更差。
const bibCredentialsErrorBoundary = (typeof React === 'object' && React && typeof React.Component === 'function')
  ? class extends React.Component {
      constructor(props) { super(props); this.state = { failed: false }; }
      static getDerivedStateFromError() { return { failed: true }; }
      componentDidCatch(err) { try { console.warn('[dsh-bottom-info-bar] credentials card render failed: ' + ((err && err.message) || err)); } catch (e) { /* 日志失败无害 */ } }
      render() {
        if (this.state.failed) {
          return React.createElement('section', { className: 'bib-set-card bib-set-card--panel', 'aria-labelledby': 'bib-set-credentials-title' },
            bibSetCardHeader({ static: true, titleId: 'bib-set-credentials-title', title: t('ui.credentialsTitle'), description: t('ui.credentialsDesc') }),
            bibSetAlert({ tone: 'error', children: t('ui.credentialCardCrashed') }));
        }
        return this.props.children;
      }
    }
  : function (props) { return props.children; };

// 额度凭据卡本体：真正的 React 组件。useState/useEffect 必须由 React 管理（v1.24.1 的 React #310
// 教训：折叠卡如果作为普通函数在父渲染里内联执行，函数体里的 hooks 实际挂在父组件上，
// 父渲染路径一变 hooks 计数就漂移，整个设置页崩）。
// 结构完全走插件体系：卡片头与其它区块同款（static 头 + 动态摘要做说明），
// 折叠用组卡同款的 bibSetDisclosure（展开/收起文字 + 原生箭头 + grid 收合动画），
// 行用 v1.24.0 的 fieldblock 基线（copy=标签+说明+状态，control=原生 Input+保存/清除）。
// 不自绘任何体系外的折叠头、组标题或展开按钮。
function bibCredentialsCard(props) {
  // 默认折叠（2026-11-12 用户拍板）：与「原生信息 / 插件信息」等折叠区块同一行为 ——
  // 卡头可点、右侧展开箭头，摘要（已绑定 / 未检测到）常驻说明位。
  const [open, setOpen] = React.useState(false);
  const state = props.credentialState;
  // 还没读到状态（首次加载/旧宿主没有该接口）时不显示"不支持写入"警告，避免闪一下；
  // 输入框在状态到达前保持禁用，读到 canWrite=true 后启用。
  const loaded = state !== null;
  const canWrite = loaded && state.canWrite === true;
  const drafts = props.credentialDrafts || {};
  const feedback = props.credentialFeedback;
  // 目录口径：只有必须单独填写额度凭据的服务商（当前仅阿里百炼）会出现。
  // 其余服务商全部复用推理 Key / 登录态自动检测，没在用就不占设置页一寸地方。
  const groups = bibSetCredentialGroupsFromCatalog(state);
  const boundGroups = groups.filter(function (g) { return g.bound; });
  const boundNames = boundGroups.map(function (g) { return g.providerLabel; });
  const summaryNames = boundNames.slice(0, 3).join('、') + (boundNames.length > 3 ? ' +' + String(boundNames.length - 3) : '');
  const summary = boundGroups.length > 0
    ? t('ui.credentialSummaryBound', { count: boundGroups.length, names: summaryNames })
    : t('ui.credentialSummaryNone');
  function renderRow(row) {
    const busy = props.credentialBusyRef === row.ref;
    const draft = typeof drafts[row.ref] === 'string' ? drafts[row.ref] : '';
    const labelId = 'bib-set-credential-' + row.ref + '-label';
    // 标签单一来源：有专属 labelKey 用专属文案，否则用通用模板键（{provider} · {ref}），
    // 不在客户端拼接字符串 —— 文案改一处即可，也不会绕开 locale 测试的键覆盖检查。
    const labelText = row.labelText || t('ui.credentialGenericLabel', { provider: row.providerLabel, ref: row.ref });
    const statusText = row.kimiLoginReused
      ? t('ui.credentialKimiLoginReused')
      : (row.configured
        ? t('ui.credentialConfigured', { source: bibSetCredentialSourceLabel(row.source) })
        : t('ui.credentialNotConfigured'));
    // 字段节（C 型，照原生 .field 列向语法）：「标签 + 状态」在上、说明居中、控件满宽在下。
    // 状态是同一行里与标签相对的胶囊/裸文字，不再混进说明堆里（2026-11-12 用户点名）。
    return React.createElement('div', { key: row.ref, className: 'bib-set-field' },
      React.createElement('div', { className: 'bib-set-field-head' },
        React.createElement('label', { id: labelId, htmlFor: 'bib-set-credential-' + row.ref, className: 'bib-set-field-label' }, labelText),
        row.configured
          ? React.createElement('span', { className: 'bib-set-status-pill' }, statusText)
          : React.createElement('span', { className: 'bib-set-status-plain' }, statusText)),
      React.createElement('span', { className: 'bib-set-field-hint' }, row.hintText),
      React.createElement('div', { className: 'bib-set-field-control' },
        bibSetInput({
          layout: 'bib-set-input--block',
          fallbackClassName: 'bib-set-credential-input',
          attrs: {
            id: 'bib-set-credential-' + row.ref,
            type: 'password',
            autoComplete: 'new-password',
            spellCheck: false,
            maxLength: 512,
            placeholder: t('ui.credentialPlaceholder'),
            value: draft,
            disabled: !canWrite || busy,
            onChange: function (event) { props.onCredentialDraft(row.ref, event && event.target ? event.target.value : ''); },
            'aria-labelledby': labelId,
          },
        }),
        bibSetButton({
          disabled: !canWrite || busy || draft.trim().length === 0,
          onClick: function () { props.onCredentialSave(row.ref); },
          children: t('ui.credentialSave'),
        }),
        row.configured ? bibSetButton({
          disabled: !canWrite || busy,
          onClick: function () { props.onCredentialClear(row.ref); },
          children: t('ui.credentialClear'),
        }) : null));
  }
  function renderRows(list) {
    const nodes = [];
    for (let i = 0; i < list.length; i++) {
      for (let j = 0; j < list[i].credentials.length; j++) nodes.push(renderRow(list[i].credentials[j]));
    }
    return nodes;
  }
  // 卡头与「原生信息 / 插件信息」折叠组同一布局组件（bibSetDisclosure）：
  // 左侧「标题 + 摘要说明」、右侧「展开 / 收起 ⌄」——展开标识与其它区块逐字逐形一致
  //（2026-11-12 用户拍板：图标和“展开”两个字都要和其他的保持一样，布局组件写成同一个）。
  return React.createElement('section', { className: 'bib-set-card bib-set-card--panel', 'aria-labelledby': 'bib-set-credentials-title' },
    React.createElement(bibSetDisclosure, {
      contentId: 'bib-set-credentials-body',
      open: open,
      onToggle: function () { setOpen(function (v) { return !v; }); },
      title: React.createElement('span', { className: 'bib-set-group-head' },
        React.createElement('span', { id: 'bib-set-credentials-title', className: 'bib-set-group-label' }, t('ui.credentialsTitle')),
        React.createElement('span', { className: 'bib-set-group-desc' }, summary)),
    },
      React.createElement('p', { className: 'bib-set-fieldblock-hint' }, t('ui.credentialGuide')),
      React.createElement('div', { className: 'bib-set-fieldblocks' }, renderRows(groups)),
      loaded && !canWrite ? bibSetAlert({ tone: 'warning', children: t('ui.credentialWriteUnsupported') }) : null,
      feedback ? bibSetAlert({ tone: feedback.tone || 'info', children: feedback.text }) : null,
      React.createElement('p', { className: 'bib-set-fieldblock-hint' }, t('ui.credentialStorageHint')),
      React.createElement('p', { className: 'bib-set-fieldblock-hint' }, t('ui.credentialFootnote'))));
}

// 设置页区块入口保持普通函数（render(deps) 内联调用）：hooks 全部在 bibCredentialsCard
// 这个真组件里，由 React 管理 —— 这里只做 createElement，任何渲染路径下 hooks 计数恒定。
function bibSetCredentialsSection(props) {
  return React.createElement(bibCredentialsErrorBoundary, { key: 'bib-credentials-card' },
    React.createElement(bibCredentialsCard, {
      credentialState: props.credentialState,
      credentialDrafts: props.credentialDrafts,
      credentialBusyRef: props.credentialBusyRef,
      credentialFeedback: props.credentialFeedback,
      onCredentialDraft: props.onCredentialDraft,
      onCredentialSave: props.onCredentialSave,
      onCredentialClear: props.onCredentialClear,
    }));
}

const BIB_SET_SECTIONS = [
  { id: 'timeDate', render: function (deps) { return bibSetTimeDateSection({ fieldOn: deps.fieldOn, timeZonesOf: deps.timeZonesOf, onTimeZoneChange: deps.setTimeZone }); } },
  { id: 'customText', render: function (deps) { return bibSetCustomTextSection({ fieldOn: deps.fieldOn, customTextDraft: deps.customTextDraft, customTextOf: deps.customTextOf, onCustomTextChange: deps.onCustomTextChange, onCustomTextCommit: deps.commitCustomText }); } },
  { id: 'quota', render: function (deps) { return bibSetQuotaDisplaySection({ fieldOn: deps.fieldOn, modeOf: deps.quotaDisplayModeOf, onModeChange: deps.setQuotaDisplayMode }); } },
  { id: 'currency', render: function (deps) { return bibSetDisplayCurrencySection({ currencyOf: deps.displayCurrencyOf, onCurrencyChange: deps.setDisplayCurrency }); } },
  { id: 'pricing', render: function (deps) { return bibSetPricingCatalogSection({ pricingCatalog: deps.pricingCatalog }); } },
  { id: 'credentials', render: function (deps) { return bibSetCredentialsSection({ credentialState: deps.credentialState, credentialDrafts: deps.credentialDrafts, credentialBusyRef: deps.credentialBusyRef, credentialFeedback: deps.credentialFeedback, onCredentialDraft: deps.onCredentialDraft, onCredentialSave: deps.onCredentialSave, onCredentialClear: deps.onCredentialClear }); } },
  { id: 'data', render: function (deps) { return bibSetDataCard({ busy: deps.busy, onExport: deps.runExport, onClear: deps.runClearRecords }); } },
  { id: 'version', render: function (deps) { return bibSetVersionSection({ state: deps.updateState, error: deps.updateError, busy: deps.updateBusy, phase: deps.updatePhase, onToggleAuto: deps.onToggleUpdateAuto, onCheck: deps.onCheckUpdate, onInstall: deps.onInstallUpdate, onForce: deps.onForceUpdate, onRollback: deps.onRollbackUpdate, onWhatsNewRecordSeen: deps.onWhatsNewRecordSeen }); } },
];
function bibSetSectionNodes(deps) {
  return BIB_SET_SECTIONS.map(function (section) {
    const node = section.render(deps);
    // 数组子节点需要稳定 key（直写多参数时 React 按位置隐式处理，map 则不会）：
    // 有 key 直接用，没有就补一个，补不上也不抛（null 区本来就不占位）。
    if (node && typeof node === 'object' && (node.key === undefined || node.key === null)) {
      try { return React.cloneElement(node, { key: 'bib-set-section-' + section.id }); } catch (err) { return node; }
    }
    return node;
  });
}

const USAGE_EXPORT_COLUMNS = [
  ['timestamp', function (record) { return usageExportTimestamp(record.ts); }],
  ['provider', function (record) { return record.provider; }],
  ['model', function (record) { return record.model; }],
  ['sessionId', function (record) { return record.sessionId; }],
  ['purpose', function (record) { return record.purpose; }],
  ['inputTokens', function (record) { return record.input; }],
  ['cacheReadTokens', function (record) { return record.cacheRead; }],
  ['cacheWriteTokens', function (record) { return record.cacheWrite; }],
  ['outputTokens', function (record) { return record.output; }],
  ['currency', function (record) { return record.currency; }],
  ['cost', function (record) { return usageExportCost(record.cost); }],
  ['pricingStatus', function (record) { return record.pricingStatus; }],
  ['pricingVersion', function (record) { return record.pricingVersion; }],
  ['status', function (record) { return record.status; }],
];

function usageExportTimestamp(value) {
  const date = new Date(Number(value));
  return Number.isFinite(date.getTime()) ? date.toISOString() : '';
}

// issue #354：与 host 流式导出同口径——cost 写普通小数（最多 12 位小数、总有效
// 数字不超过表格的 15 位上限、去尾零），不把 JS 浮点尾数写进 CSV，否则
// WPS/Excel 会把超长小数当文本、求和漏计。JSON 导出保持账本原值不动。
function usageExportCost(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return value;
  const integerDigits = Math.abs(value) >= 1 ? String(Math.floor(Math.abs(value))).length : 1;
  const decimals = Math.max(0, Math.min(12, 15 - integerDigits));
  let text = value.toFixed(decimals);
  if (text.indexOf('.') !== -1) text = text.replace(/0+$/, '').replace(/\.$/, '');
  return text === '-0' ? '0' : text;
}

function usageExportCsv(payload) {
  function cell(value) {
    if (value === null || value === undefined) return '';
    const text = String(value);
    return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }
  const rows = [USAGE_EXPORT_COLUMNS.map(function (column) { return cell(column[0]); }).join(',')];
  const records = payload && Array.isArray(payload.records) ? payload.records : [];
  for (let i = 0; i < records.length; i++) {
    rows.push(USAGE_EXPORT_COLUMNS.map(function (column) { return cell(column[1](records[i])); }).join(','));
  }
  return rows.join('\r\n') + '\r\n';
}

function downloadUsageExport(format, payload) {
  if (payload && payload.downloadUrl === '/_dsh/dsh-bottom-info-bar/downloadUsageRecords') {
    if (typeof document === 'undefined' || !document.body) throw new Error(t('ui.exportNotSupported'));
    const link = document.createElement('a');
    link.href = payload.downloadUrl + '?format=' + (format === 'csv' ? 'csv' : 'json');
    link.download = 'dsh-bottom-info-bar-billing.' + (format === 'csv' ? 'csv' : 'json');
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    try { link.click(); } finally { if (link.parentNode) link.parentNode.removeChild(link); }
    return;
  }
  if (typeof window === 'undefined' || !window.URL || typeof window.URL.createObjectURL !== 'function'
      || typeof window.URL.revokeObjectURL !== 'function' || typeof Blob === 'undefined'
      || typeof document === 'undefined' || !document.body) {
    throw new Error(t('ui.exportNotSupported'));
  }
  const isCsv = format === 'csv';
  const content = isCsv ? usageExportCsv(payload) : JSON.stringify(payload, null, 2) + '\n';
  const mime = isCsv ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8';
  const extension = isCsv ? 'csv' : 'json';
  const blob = new Blob([content], { type: mime });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'dsh-bottom-info-bar-billing-' + new Date().toISOString().replace(/[:.]/g, '-') + '.' + extension;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  try { link.click(); } finally {
    if (link.parentNode) link.parentNode.removeChild(link);
    const revoke = function () { window.URL.revokeObjectURL(url); };
    if (scheduleTimeout(revoke, 0) === null) revoke();
  }
}

// ---------- 版本与更新（2026-09-25 自更新体系）----------
// 宿主插件管理没有「更新」动作，插件自己把新版替到包内（见 src/self-update.js 与
// docs/DECISIONS-AUTO-UPDATE.md）。这里只把进度讲清楚，并在失败时给人工兜底。
// 「运行中版本」与「磁盘版本」是两个概念：替换完成后磁盘已是新版、内存里仍跑旧代码，
// 所以要明确提示重启，而不是把版本号一改了事。
// 轮询定时器：极简宿主 / 测试桩可能不提供 window 定时器。缺了就退化为「不轮询」——
// 设置页仍能手动点「检查更新」，绝不因为缺一个定时器把整页打崩（与上面 document 的守卫同源）。
function bibSetPollingStart(fn, ms) {
  return scheduleInterval(fn, ms);
}
function bibSetPollingStop(id) {
  cancelInterval(id);
}
// 相对时间：设置页每 15 秒轮询一次更新状态，所以「刚刚 / N 分钟前」会自己往前走，不需要额外定时器。
// 拿不到时间戳（从未检查过、或当前环境不支持自更新）时返回 null，调用方直接不显示这一段。
function bibSetRelativeTime(stamp) {
  if (typeof stamp !== 'number' || !Number.isFinite(stamp) || stamp <= 0) return null;
  const diff = Date.now() - stamp;
  if (diff < 60000) return t('ui.timeJustNow');
  const minutes = Math.floor(diff / 60000);
  if (minutes < 60) return t('ui.timeMinutesAgo', { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('ui.timeHoursAgo', { n: hours });
  return t('ui.timeDaysAgo', { n: Math.floor(hours / 24) });
}
// 更新失败原因：引擎把技术报错归一成稳定代号（见 self-update.js 的 describeUpdateError），这里翻成人话。
// 认不出的代号回退成「原因已记进更新日志」，绝不把 "unexpected end of file" 这种英文报错甩给用户。
const UPDATE_ERROR_COPY = {
  'incomplete-download': 'ui.updateErrorIncompleteDownload',
  'integrity-mismatch': 'ui.updateErrorIntegrityMismatch',
  'download-failed': 'ui.updateErrorDownloadFailed',
  'too-large': 'ui.updateErrorTooLarge',
  'payload-mismatch': 'ui.updateErrorPayloadMismatch',
  'payload-unsafe': 'ui.updateErrorPayloadUnsafe',
  'check-failed': 'ui.updateErrorCheckFailed',
};
function updateErrorText(kind) {
  return t(UPDATE_ERROR_COPY[kind] || 'ui.updateErrorUnknown');
}
// 重启方向：优先认 host 给的三分类 restartKind（'update' / 'rollback' / 'downgrade'）。
// 宿主还是旧版时（包文件已替换、DSH 没重启 —— 正是这块最常出问题的窗口）没有这个字段，
// 就用回滚记录现场判一次：只做字符串相等，不做版本比较（版本比较的唯一出口在 host）。
// 拿不到「用户点过回滚」的凭据就只能中性陈述，绝不替用户编一个他没做过的动作。
function bibSetRestartKind(state) {
  if (!state) return null;
  if (state.restartKind === 'update' || state.restartKind === 'rollback' || state.restartKind === 'downgrade') return state.restartKind;
  if (state.restartDirection === 'update') return 'update';
  if (state.restartDirection !== 'rollback') return null;
  return typeof state.holdVersion === 'string' && state.holdVersion.length > 0 && state.holdVersion === state.runningVersion
    ? 'rollback' : 'downgrade';
}
// 设置页「版本与更新」区。三层结构（2026-09-25 第三轮用户拍板「分三层：状态—设置—兜底」）：
//   ① 状态：一句结论 + 一行事实（运行中 / 最新 / 上次检查）+ 动作按钮（只看 / 只装）；
//   ② 设置：唯一的决策项「更新方式」二选一，说明跟着选中项变；
//   ③ 兜底：只在真需要处置时出现，并说明为什么会出现。
// 为什么改成这样：三块内容性质不同（事实 / 决策 / 异常处置），原来平铺成三行掺在一起，
// 同一套机制还在卡片说明、更新方式说明、状态行里讲了三遍 —— 用户原话「感觉就是乱加上去的」。
//
// 2026-09-26：按钮从「更新方式」行挪到状态行（结论旁边），并拆成两个语义 ——
//   检查更新（只读：问一次 npm，绝不下载 / 不替换）与 更新到 X（唯一的写动作）。
//   以前只有一个按钮，它落到引擎里走的是「检查 + 下载 + 替换」同一条流水线，于是点「检查更新」
//   等于立即安装、设置页还会被弹回顶部（用户原话：「我刚刚的测试发现，点了一下检查更新，
//   它就直接装好了」）。语义拆开之后，检查是纯读动作，按钮放在哪里都无害，也就不必再按方式隐藏。
const BIB_SET_UPDATE_MODE_ID = 'bib-set-update-mode';
// 更新亮点条目标题：中英两语随包，当前语言缺失回退 en → zh（zh-hant 用简体）。
function whatsNewEntryTitle(entry) {
  const title = entry && entry.title ? entry.title : {};
  let language = null;
  try { language = languageRuntime && languageRuntime.locale(); } catch (err) { language = null; }
  if (language && title[language]) return title[language];
  if (language === 'zh-hant' && title.zh) return title.zh;
  return title.en || title.zh || '';
}
function whatsNewEntryRow(entry) {
  return React.createElement('div', { key: entry.id, className: 'bib-set-wn-entry' },
    React.createElement('span', null, whatsNewEntryTitle(entry)),
    React.createElement('span', { className: 'bib-set-wn-meta' }, entry.minVersion + ' · ' + entry.date));
}
// 设置页更新记录（方向二底座）：折叠行，黑点=有没看过的新条目，展开看过消失；
// 页脚链 GitHub 完整日志。记录与信息栏提醒独立，关提醒不消黑点。
function bibSetWhatsNewRecord(props) {
  const whatsNew = props.whatsNew;
  const entries = whatsNew && Array.isArray(whatsNew.recordEntries) ? whatsNew.recordEntries : [];
  const expandedState = React.useState(false);
  const expanded = expandedState[0];
  const setExpanded = expandedState[1];
  if (entries.length === 0) return null;
  const unseen = whatsNew.unseenRecord === true && !expanded;
  return React.createElement('div', { className: 'bib-set-data-row' },
    React.createElement('div', { className: 'bib-set-data-copy' },
      React.createElement('button', {
        type: 'button',
        className: 'bib-set-data-title',
        'aria-expanded': expanded ? 'true' : 'false',
        style: { background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer', textAlign: 'left' },
        onClick: function () {
          const next = !expanded;
          setExpanded(next);
          if (next && whatsNew.unseenRecord === true && props.onRecordSeen) props.onRecordSeen();
        },
      }, t('ui.whatsNewRecord'),
        unseen ? React.createElement('span', { className: 'bib-set-wn-dot', 'aria-hidden': 'true' }) : null,
        React.createElement(bibSetChevron, { expanded: expanded })),
      expanded ? React.createElement('div', null,
        entries.map(whatsNewEntryRow),
        React.createElement('p', { className: 'bib-set-data-desc' },
          React.createElement('a', {
            href: 'https://github.com/songoao25/dsh-bottom-info-bar/blob/main/CHANGELOG.md',
            target: '_blank', rel: 'noreferrer',
          }, t('ui.whatsNewFullLog')))) : null));
}
function bibSetVersionSection(props) {
  const state = props.state;
  // 【2026-09-25 血案】宿主进程还没加载到这一版插件代码时（典型场景：包文件已被替换成新版，
  // 但 DSH 还跑着启动时载入的旧 host —— 桌面端更新插件后没重启就是这个样子），
  // getUpdateState 这个接口在旧 host 里根本不存在，读状态必然失败。
  // 旧写法是 `if (!state) return null` —— 整块连同标题一起消失。用户看到一个「完全没有更新入口」
  // 的设置页，只能得出「还是得卸载重装」的结论。所以失败时**必须保留板块**并讲清原因。
  if (!state) {
    if (!props.error) return null;
    return React.createElement('section', { className: 'bib-set-card bib-set-card--panel', 'aria-labelledby': 'bib-set-version-title' },
      bibSetCardHeader({
        static: true,
        titleId: 'bib-set-version-title',
        title: t('ui.versionAndUpdateTitle'),
        description: t('ui.versionAndUpdateDesc'),
      }),
      React.createElement('div', { className: 'bib-set-data-actions' },
        React.createElement('div', { className: 'bib-set-data-row' },
          React.createElement('div', { className: 'bib-set-data-copy' },
            React.createElement('p', { className: 'bib-set-data-desc' }, t('ui.versionUnavailable'))))));
  }
  const busy = props.busy === true;
  // 进行中的动作（本地态）：只有它能让结论行说「正在更新到 X」。装的过程有好几秒，
  // 不写清楚用户会以为按钮点漏了。
  const phase = props.phase === 'check' || props.phase === 'install' ? props.phase : null;
  const disabled = state.disabled === true;
  // 「手动更新」= 自动下载关掉了。方向必须按 `=== false` 判定：任何非 false 的值都算全自动。
  const manual = state.autoUpdate === false;
  const shown = function (value) { return typeof value === 'string' && value.length > 0 ? value : t('ui.versionUnknown'); };
  // 方向由 host 判定（见 getUpdateState）：update = 磁盘已是新版待重启；rollback = 用户点过回滚、
  // 磁盘比运行版本旧；downgrade = 磁盘比运行版本旧，但不是用户回滚的（插件被外部装成了旧版）。
  // 三者都只有重启才生效，但说法必须分开：把外部降级说成「已回滚」既冤枉用户又让人看不懂。
  const restartKind = bibSetRestartKind(state);
  const latest = typeof state.latest === 'string' && state.latest.length > 0 ? state.latest : null;
  // 「有新版可装」由 host 判定（latest 严格高于磁盘版本）。没有确切版本号就不摆出装按钮 ——
  // 文案里带不出版本号的按钮，等于让用户闭着眼睛点。
  const available = state.available === true && latest !== null;
  // 回滚过的版本被暂缓：默认不再装回来，需要用户显式点「允许更新到 X」才会覆盖。
  // 此时不能再摆「更新到 X」（那次点击会被引擎的暂缓分支吃掉，界面看起来像没反应）。
  const held = typeof state.holdVersion === 'string' && state.holdVersion.length > 0
    && state.holdVersion === state.latest;
  // ③ 兜底的显示条件（2026-09-25 第三轮拍板「按需出现」）：
  // 这里**刻意不再包含 pendingVersion**。它为了在回滚时定位备份而永不清除（见 self-update.js），
  // 于是只要成功更新过一次，「回滚到上一版」就永远挂在界面上 —— 这正是用户觉得最像「乱加」的一处。
  // 真正需要逃生门的窗口只有两个：新版已装好但还没重启（restartKind === 'update'，此时退回最省事），
  // 以及上次更新失败（lastError）。磁盘已经比运行中旧（'rollback' / 'downgrade'）时不再显示 ——
  // 回滚过的那次 pendingVersion 已清空，外部降级则根本没有可回滚的对象，点了也没意义。
  const canRollback = restartKind === 'update' || !!state.lastError;
  const showFallback = !disabled && (canRollback || held);
  const showInstall = !disabled && available && !held;
  // ① 状态层：先给结论，再把事实摆在下面
  let statusText = t(latest ? 'ui.updateUpToDate' : 'ui.updateErrorCheckFailed');
  if (disabled) statusText = t('ui.updateDisabled');
  else if (busy && phase === 'install' && latest) statusText = t('ui.updateInstalling', { version: latest });
  else if (restartKind === 'update') statusText = t('ui.updatePendingRestart', { version: shown(state.diskVersion) });
  else if (restartKind === 'rollback') statusText = t('ui.updateRolledBack', { version: shown(state.diskVersion) });
  else if (restartKind === 'downgrade') statusText = t('ui.updateDowngradePending', { version: shown(state.diskVersion), running: shown(state.runningVersion) });
  else if (state.lastError) statusText = t('ui.updateFailed');
  else if (held) statusText = t('ui.updateHeld', { version: state.holdVersion });
  else if (available) statusText = t('ui.updateAvailableNow', { version: latest });
  // 事实行：运行中 / 最新 / 上次检查时间。最后一项是这一轮新加的 —— 状态文件里一直记着它，
  // 界面却不显示，用户没法确认「它到底有没有在干活」（用户第三轮的原问题就是「实现了吗」）。
  const facts = [
    t('ui.versionRunning', { version: shown(state.runningVersion) }),
    t('ui.versionLatest', { version: shown(state.latest) }),
  ];
  const checkedAt = bibSetRelativeTime(state.lastCheckAt);
  if (checkedAt) facts.push(t('ui.versionLastCheck', { time: checkedAt }));
  // 动作按钮：两个动词分开就是这一轮的全部要点 ——
  // 「检查更新」只问不装（纯读），「更新到 X」才装。全自动模式下同样给出「检查更新」：
  // 它现在是无害的，而用户想立刻确认有没有新版时不必为此切换更新方式。
  const actions = disabled ? null : React.createElement('div', { className: 'bib-set-data-button-group' },
    bibSetButton({
      disabled: busy,
      onClick: props.onCheck,
      children: busy && phase === 'check' ? t('ui.updateChecking') : t('ui.updateCheckNow'),
    }),
    showInstall ? bibSetButton({
      disabled: busy,
      onClick: props.onInstall,
      children: busy && phase === 'install'
        ? t('ui.updateInstalling', { version: latest })
        : t('ui.updateInstallNow', { version: latest }),
    }) : null);
  return React.createElement('section', { className: 'bib-set-card bib-set-card--panel', 'aria-labelledby': 'bib-set-version-title' },
    bibSetCardHeader({
      static: true,
      titleId: 'bib-set-version-title',
      title: t('ui.versionAndUpdateTitle'),
      description: t('ui.versionAndUpdateDesc'),
    }),
    React.createElement('div', { className: 'bib-set-data-actions' },
      // ① 状态：结论在上（大字），事实在下（小字）；按钮就贴在结论右侧 —— 结论与处置同一处，
      // 不再让用户去「更新方式」那一行找按钮（那里是设置，不是动作）。
      React.createElement('div', { className: 'bib-set-data-row' },
        React.createElement('div', { className: 'bib-set-data-copy' },
          React.createElement('p', { className: 'bib-set-data-title' }, statusText),
          React.createElement('p', { className: 'bib-set-data-desc' }, disabled
            ? t('ui.versionRunning', { version: shown(state.runningVersion) }) + ' · ' + t('ui.updateDisabledWhy')
            : facts.join(' · '))),
        actions),
      // 失败原因单独一行讲人话：代号由 host 归一（历史数据里的原始报错同样能被翻译成代号）。
      state.lastError && !disabled ? React.createElement('div', { className: 'bib-set-data-row' },
        React.createElement('div', { className: 'bib-set-data-copy' },
          React.createElement('p', { className: 'bib-set-data-desc' }, updateErrorText(state.lastErrorKind || state.lastError)))) : null,
      // ② 更新方式：这一块唯一的设置项。说明跟着选中项走，不再把两种方式的说明并排摊开成一段话。
      // 当前环境不支持自更新时整块不渲染：摆出用不了的控件，只会让人以为是自己点错了地方。
      disabled ? null : React.createElement('div', { className: 'bib-set-data-row' },
        React.createElement('div', { className: 'bib-set-data-copy' },
          React.createElement('p', { className: 'bib-set-data-title' }, t('ui.autoUpdateTitle')),
          // 原生分段控件是 tablist：两种方式的说明各自成为一个 tabpanel（非选中项 hidden），
          // 供 tab 的 aria-controls 指向。兜底路径没有 tablist，仍是一句随选中项切换的说明。
          BIB_SET_NATIVE_SEGMENTED
            ? [
              React.createElement('p', {
                key: 'auto',
                id: BIB_SET_UPDATE_MODE_ID + '-auto-panel',
                role: 'tabpanel',
                'aria-labelledby': BIB_SET_UPDATE_MODE_ID + '-auto',
                className: 'bib-set-data-desc',
                hidden: manual,
              }, t('ui.updateModeAutoDesc')),
              React.createElement('p', {
                key: 'manual',
                id: BIB_SET_UPDATE_MODE_ID + '-manual-panel',
                role: 'tabpanel',
                'aria-labelledby': BIB_SET_UPDATE_MODE_ID + '-manual',
                className: 'bib-set-data-desc',
                hidden: !manual,
              }, t('ui.updateModeManualDesc')),
            ]
            : React.createElement('p', { className: 'bib-set-data-desc' }, manual ? t('ui.updateModeManualDesc') : t('ui.updateModeAutoDesc'))),
        // 更新方式用两段式选择而不是开关：用户拍板「全自动更新 / 手动更新」是二选一，不是开与关。
        // 组件复用订阅窗口方向的两段式（同一套几何与对比度），必须以 createElement 创建（内部有 hooks）。
        React.createElement('div', { className: 'bib-set-data-button-group' },
          React.createElement(bibSetQuotaMode, {
            id: BIB_SET_UPDATE_MODE_ID,
            label: t('ui.autoUpdateTitle'),
            value: manual ? 'manual' : 'auto',
            // 更新动作在途时锁住分段控件（与旁边两个按钮的 disabled 同步），避免切换方式与在途写操作打架。
            disabled: busy,
            // 取值归一必须显式给出：控件默认按「订阅窗口方向」归一，会把 auto/manual 折成 remaining，
            // 结果是两个子项都没选中（2026-09-25 由 tests/test-quota-display-mode.cjs 抓出）。
            normalize: function (value) { return value === 'manual' ? 'manual' : 'auto'; },
            onSelect: function (value) {
              if (busy) return;
              props.onToggleAuto(value !== 'manual');
            },
            options: [
              { value: 'auto', label: t('ui.updateModeAuto') },
              { value: 'manual', label: t('ui.updateModeManual') },
            ],
          }))),
      // ③ 兜底：平时不占位；出现时先说清为什么会出现，再给按钮。
      showFallback ? React.createElement('div', { className: 'bib-set-data-row' },
        React.createElement('div', { className: 'bib-set-data-copy' },
          React.createElement('p', { className: 'bib-set-data-desc' }, canRollback ? t('ui.updateFallbackWhy') : t('ui.updateHoldWhy'))),
        React.createElement('div', { className: 'bib-set-data-button-group' },
          canRollback ? bibSetButton({ disabled: busy, onClick: props.onRollback, children: t('ui.updateRollback') }) : null,
          held ? bibSetButton({ disabled: busy, onClick: props.onForce, children: t('ui.updateAllowHeld', { version: state.holdVersion }) }) : null)) : null,
      // 手动更新：装之前看「更新到 X 会新增」区间亮点，看完再决定；装后提醒照常只弹一次。
      manual && available && state.whatsNew && Array.isArray(state.whatsNew.pendingEntries) && state.whatsNew.pendingEntries.length > 0
        ? React.createElement('div', { className: 'bib-set-data-row' },
          React.createElement('div', { className: 'bib-set-data-copy' },
            React.createElement('p', { className: 'bib-set-data-title' }, t('ui.whatsNewPending', { version: latest })),
            state.whatsNew.pendingEntries.map(whatsNewEntryRow))) : null,
      // 更新记录底座：常驻可查，黑点表示有没看过的新条目。
      React.createElement(bibSetWhatsNewRecord, { whatsNew: state.whatsNew, onRecordSeen: props.onWhatsNewRecordSeen })));
}

function bibSetDataCard(props) {
  const disabled = props.busy === true;
  return React.createElement('section', { className: 'bib-set-card bib-set-card--panel', 'aria-labelledby': 'bib-set-data-title' },
    bibSetCardHeader({
      static: true,
      titleId: 'bib-set-data-title',
      title: t('ui.dataAndBilling'),
      description: t('ui.dataAndBillingDesc'),
    }),
    React.createElement('div', { className: 'bib-set-data-actions' },
      React.createElement('div', { className: 'bib-set-data-row' },
        React.createElement('div', { className: 'bib-set-data-copy' },
          React.createElement('p', { className: 'bib-set-data-title' }, t('ui.exportBillingRecords')),
          React.createElement('p', { className: 'bib-set-data-desc' }, t('ui.exportBillingRecordsDesc'))),
        React.createElement('div', { className: 'bib-set-data-button-group' },
          bibSetButton({ disabled: disabled, onClick: function () { props.onExport('csv'); }, children: t('ui.exportBillingCsv') }),
          bibSetButton({ disabled: disabled, onClick: function () { props.onExport('json'); }, children: t('ui.exportBillingJson') }))),
      React.createElement('div', { className: 'bib-set-data-row' },
        React.createElement('div', { className: 'bib-set-data-copy' },
          React.createElement('p', { className: 'bib-set-data-title' }, t('ui.clearBillingRecords')),
          React.createElement('p', { className: 'bib-set-data-desc' }, t('ui.clearBillingRecordsDesc'))),
        React.createElement('div', { className: 'bib-set-data-button-group' },
          bibSetButton({ destructive: true, disabled: disabled, onClick: props.onClear, children: t('ui.clearBillingRecords') })))));
}

// ---------- DSH Go 配置页（DESIGN-FINAL §6，2026-11-12） ----------
// 只在 DSH Go 表面（网页版/整页岛，见 dshGoCompactEnabled）下渲染；桌面走原设置页，结构与像素不变。
// 不额外要求触屏或手机宽度：平板/大窗/鼠标仍是 DSH Go，尺寸差异交给 CSS 断点。
// 控件全部自绘（开关 52×32 / 分段 36 / 按钮 44）；卡片玻璃面、卡内无分割线（行间 2、分组 24）。
// 动作全部复用原设置页的同一批函数（rpc / 字段语义不变）。
const BIB_GO_MINIMAL_FIELDS = ['contextUsage', 'balance', 'subBalance', 'subWindow5h', 'subWindowWeek', 'subWindowMonth', 'billingSpend'];
const BIB_GO_ACCOUNT_FIELDS = ['anchorGroup', 'subServiceGroup', 'billingServiceGroup', 'balance', 'subBalance', 'subWindow5h', 'subWindowWeek', 'subWindowMonth', 'resetCountdown', 'expiry', 'billingSpend', 'budget', 'freeQuota'];
// 宽屏增量列（todaySpend / last30dSpend）与花费同组：只在卡片宽到装得下时出现，
// 但开关在这里就得能关——用户不必猜「为什么宽屏多了一列」。
const BIB_GO_COST_FIELDS = ['sessionCost', 'todaySpend', 'last30dSpend', 'period', 'countdown', 'contextUsage'];
const BIB_GO_ADVANCED_FIELDS = ['customText', 'mainTime', 'worldTime'];
const BIB_GO_PRESETS = [
  { id: 'minimal', labelKey: 'ui.presetMinimal' },
  { id: 'standard', labelKey: 'ui.presetStandard' },
  { id: 'full', labelKey: 'ui.presetFull' },
];
function bibSetGoDesired(field, preset) {
  if (preset === 'full') return true;
  if (preset === 'minimal') return BIB_GO_MINIMAL_FIELDS.indexOf(field.id) !== -1;
  return field.defaultOff !== true;
}
function BibSetGoSwitch(props) {
  const checked = props.checked === true;
  return React.createElement('button', {
    type: 'button', role: 'switch', 'aria-checked': checked, 'aria-label': props.label,
    disabled: props.disabled === true,
    className: 'bib-go-switch' + (checked ? ' bib-go-switch--on' : ''),
    onClick: function () { if (props.disabled !== true && props.onToggle) props.onToggle(!checked); },
  }, React.createElement('span', { className: 'bib-go-switch-thumb', 'aria-hidden': 'true' }));
}
function BibSetGoSegmented(props) {
  const options = props.options || [];
  const disabled = props.disabled === true;
  return React.createElement('div', { className: 'bib-go-seg', role: 'tablist', 'aria-label': props.label },
    options.map(function (option) {
      const active = option.value === props.value;
      return React.createElement('button', {
        key: option.value, type: 'button', role: 'tab', 'aria-selected': active,
        disabled: disabled,
        className: 'bib-go-seg-opt' + (active ? ' bib-go-seg-opt--active' : ''),
        onClick: function () { if (!disabled && !active && props.onChange) props.onChange(option.value); },
      }, option.label);
    }));
}
function BibSetGoButton(props) {
  return React.createElement('button', {
    type: 'button',
    disabled: props.disabled === true,
    className: 'bib-go-btn' + (props.variant ? ' bib-go-btn--' + props.variant : ''),
    onClick: props.onClick,
  }, props.children);
}
function BibSetGoRow(props) {
  return React.createElement('div', { className: 'bib-go-srow' + (props.desc ? ' bib-go-srow--tall' : '') + (props.stack ? ' bib-go-srow--stack' : '') },
    React.createElement('div', { className: 'bib-go-srow-main' },
      React.createElement('div', { className: 'bib-go-srow-title' }, props.title),
      props.desc ? React.createElement('div', { className: 'bib-go-srow-desc' }, props.desc) : null),
    props.control != null ? React.createElement('div', { className: 'bib-go-srow-control' }, props.control) : null);
}
function BibSetGoCard(props) {
  return React.createElement('div', { className: 'bib-go-card' + (props.className ? ' ' + props.className : '') }, props.children);
}
function BibSetGoDisclosure(props) {
  return React.createElement('div', { className: 'bib-go-disclosure' },
    React.createElement('button', {
      type: 'button', className: 'bib-go-disclosure-head', 'aria-expanded': props.open === true,
      onClick: function () { if (props.onToggle) props.onToggle(!(props.open === true)); },
    },
      React.createElement('div', { className: 'bib-go-srow-main' },
        React.createElement('div', { className: 'bib-go-srow-title' }, props.title),
        props.desc ? React.createElement('div', { className: 'bib-go-srow-desc' }, props.desc) : null),
      React.createElement('span', { className: 'bib-go-chevron' + (props.open === true ? ' bib-go-chevron--up' : ''), 'aria-hidden': 'true' },
        React.createElement('svg', { viewBox: '0 0 16 16', width: 16, height: 16 },
          React.createElement('path', { d: 'M4 6l4 4 4-4', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' })))),
    props.open === true ? React.createElement('div', { className: 'bib-go-disclosure-body' }, props.children) : null);
}
function BibSetDshGoPage(props) {
  const deps = props.deps;
  const [bibGoAdvancedOpen, setBibGoAdvancedOpen] = React.useState(false);
  const [bibGoColorsOpen, setBibGoColorsOpen] = React.useState(false);
  const hostFields = settingsFieldsForHost(deps.nativePills);
  const byIds = function (ids) {
    return ids.map(function (id) {
      for (let i = 0; i < hostFields.length; i++) if (hostFields[i].id === id) return hostFields[i];
      return null;
    }).filter(Boolean);
  };
  const rowFor = function (field) {
    return React.createElement(BibSetGoRow, {
      key: field.id,
      title: t(field.label),
      desc: field.note ? t(field.note) : null,
      control: React.createElement(BibSetGoSwitch, {
        label: t('ui.show', { label: t(field.label) }),
        checked: deps.fieldOn(field.id),
        onToggle: function (next) { deps.onFieldToggle(field.id, next); },
      }),
    });
  };
  const rowsFor = function (ids) { return byIds(ids).map(rowFor); };
  const densityOptions = BIB_GO_PRESETS.map(function (preset) { return { value: preset.id, label: t(preset.labelKey) }; });
  const activePreset = deps.activePreset();
  const preview = React.createElement(BibSetGoCard, { className: 'bib-go-preview-card' },
    React.createElement('div', { className: 'bib-go-preview' },
      React.createElement('div', { className: 'bib-go-preview-col' },
        React.createElement('span', { className: 'bib-go-preview-cap' }, t('ui.balance.pushBalanceGroups')),
        React.createElement('span', { className: 'bib-go-preview-val' }, '¥123.45')),
      React.createElement('div', { className: 'bib-go-preview-col' },
        React.createElement('span', { className: 'bib-go-preview-cap' }, t('ui.session')),
        React.createElement('span', { className: 'bib-go-preview-val' }, '¥1.23')),
      React.createElement('div', { className: 'bib-go-preview-col' },
        React.createElement('span', { className: 'bib-go-preview-cap' }, t('field.contextUsage.label')),
        React.createElement('span', { className: 'bib-go-preview-val bib-go-preview-ring' },
          React.createElement('svg', { viewBox: '0 0 20 20', width: 17, height: 17, 'aria-hidden': 'true' },
            React.createElement('circle', { cx: 10, cy: 10, r: 7.5, fill: 'none', stroke: 'currentColor', strokeOpacity: 0.25, strokeWidth: 2.5 }),
            React.createElement('circle', { cx: 10, cy: 10, r: 7.5, fill: 'none', stroke: 'currentColor', strokeWidth: 2.5, strokeLinecap: 'round', strokeDasharray: 47.1, strokeDashoffset: 32.5, transform: 'rotate(-90 10 10)' })),
          React.createElement('span', null, '31%')))));
  const colorRows = hostFields.filter(function (field) { return field.noColor !== true; }).map(function (field) {
    return React.createElement(BibSetGoRow, {
      key: 'c-' + field.id,
      title: t(field.label),
      desc: null,
      stack: true,
      control: React.createElement(bibSetPalette, {
        label: t('ui.presetColor', { label: t(field.label) }),
        value: deps.colorOf(field.id),
        onSelect: function (next) { deps.onColorChange(field.id, next); },
      }),
    });
  });
  // 版本/更新区与桌面 bibSetVersionSection 同一套判定（结论→事实→动作→方式→兜底），
  // 只是换成 Go 的行语言。旧 Go 版只摆运行/最新两行 + 一个自动开关 + 右挤按钮排，
  // 缺结论/上次检查/失败原因/回滚逃生门，且「允许更新到 X」误接回滚、暂缓时仍摆安装按钮。
  const update = deps.updateState || {};
  // 读不到更新状态（首次加载 / 旧宿主没有 getUpdateState）时不能谎报「检查更新没成功」并摆出会报错的按钮：
  // 结论与桌面 bibSetVersionSection 一致（无错误=还没读到，有错误=旧宿主），但 Go 页有固定分区骨架，
  // 所以这里给一行占位（桌面那边则整块隐藏），不能留一张空卡。
  const upNull = deps.updateState == null;
  const upBusy = deps.updateBusy === true;
  const upPhase = deps.updatePhase === 'check' || deps.updatePhase === 'install' ? deps.updatePhase : null;
  const upDisabled = update.disabled === true;
  const upManual = update.autoUpdate === false;
  const upShown = function (v) { return typeof v === 'string' && v.length > 0 ? v : t('ui.versionUnknown'); };
  const upRestartKind = bibSetRestartKind(update);
  const upLatest = typeof update.latest === 'string' && update.latest.length > 0 ? update.latest : null;
  const upAvailable = update.available === true && upLatest !== null;
  const upHeld = typeof update.holdVersion === 'string' && update.holdVersion.length > 0 && update.holdVersion === update.latest;
  const upCanRollback = upRestartKind === 'update' || !!update.lastError;
  const upShowFallback = !upDisabled && (upCanRollback || upHeld);
  const upShowInstall = !upDisabled && upAvailable && !upHeld;
  let upStatus = t(upLatest ? 'ui.updateUpToDate' : 'ui.updateErrorCheckFailed');
  if (upDisabled) upStatus = t('ui.updateDisabled');
  else if (upBusy && upPhase === 'install' && upLatest) upStatus = t('ui.updateInstalling', { version: upLatest });
  else if (upRestartKind === 'update') upStatus = t('ui.updatePendingRestart', { version: upShown(update.diskVersion) });
  else if (upRestartKind === 'rollback') upStatus = t('ui.updateRolledBack', { version: upShown(update.diskVersion) });
  else if (upRestartKind === 'downgrade') upStatus = t('ui.updateDowngradePending', { version: upShown(update.diskVersion), running: upShown(update.runningVersion) });
  else if (update.lastError) upStatus = t('ui.updateFailed');
  else if (upHeld) upStatus = t('ui.updateHeld', { version: update.holdVersion });
  else if (upAvailable) upStatus = t('ui.updateAvailableNow', { version: upLatest });
  const upFacts = [
    t('ui.versionRunning', { version: upShown(update.runningVersion) }),
    t('ui.versionLatest', { version: upShown(update.latest) }),
  ];
  const upCheckedAt = bibSetRelativeTime(update.lastCheckAt);
  if (upCheckedAt) upFacts.push(t('ui.versionLastCheck', { time: upCheckedAt }));
  // 统一卡片语言：行只放设置/状态控件，所有「动作按钮」收进卡底 .bib-go-actions 一条，
  // 不再出现「按钮挤在行右 / 按钮垫在状态字下面 / 重置按钮串到别的卡」三种摆法混用。
  const upButtons = [];
  if (!upDisabled) {
    upButtons.push(React.createElement(BibSetGoButton, { key: 'check', variant: 'secondary', disabled: upBusy, onClick: deps.onCheckUpdate },
      upBusy && upPhase === 'check' ? t('ui.updateChecking') : t('ui.updateCheckNow')));
    if (upShowInstall) upButtons.push(React.createElement(BibSetGoButton, { key: 'install', variant: 'primary', disabled: upBusy, onClick: deps.onInstallUpdate },
      upBusy && upPhase === 'install' ? t('ui.updateInstalling', { version: upLatest }) : t('ui.updateInstallNow', { version: upLatest })));
    if (upCanRollback) upButtons.push(React.createElement(BibSetGoButton, { key: 'rb', variant: 'secondary', disabled: upBusy, onClick: deps.onRollbackUpdate }, t('ui.updateRollback')));
    if (upHeld) upButtons.push(React.createElement(BibSetGoButton, { key: 'held', variant: 'secondary', disabled: upBusy, onClick: deps.onForceUpdate }, t('ui.updateAllowHeld', { version: update.holdVersion })));
  }
  const upActionBar = upButtons.length > 0 ? React.createElement('div', { className: 'bib-go-actions' }, upButtons) : null;
  const upStatusRow = React.createElement(BibSetGoRow, {
    title: upStatus,
    desc: upDisabled
      ? t('ui.versionRunning', { version: upShown(update.runningVersion) }) + ' · ' + t('ui.updateDisabledWhy')
      : upFacts.join(' · '),
  });
  const upErrorRow = (update.lastError && !upDisabled) ? React.createElement('div', { className: 'bib-go-static-row' },
    React.createElement('span', { className: 'bib-go-srow-desc' }, updateErrorText(update.lastErrorKind || update.lastError))) : null;
  const upModeRow = upDisabled ? null : React.createElement(BibSetGoRow, {
    title: t('ui.autoUpdateTitle'),
    desc: upManual ? t('ui.updateModeManualDesc') : t('ui.updateModeAutoDesc'),
    stack: true,
    control: React.createElement(BibSetGoSegmented, {
      label: t('ui.autoUpdateTitle'), value: upManual ? 'manual' : 'auto', disabled: upBusy,
      options: [
        { value: 'auto', label: t('ui.updateModeAuto') },
        { value: 'manual', label: t('ui.updateModeManual') },
      ],
      onChange: function (value) { if (!upBusy) deps.onToggleUpdateAuto(value !== 'manual'); },
    }),
  });
  const upFallbackRow = upShowFallback ? React.createElement('div', { className: 'bib-go-static-row' },
    React.createElement('span', { className: 'bib-go-srow-desc' }, upCanRollback ? t('ui.updateFallbackWhy') : t('ui.updateHoldWhy'))) : null;
  return React.createElement('div', { ref: deps.rootRef, className: 'bib-set-root bib-settings bib-go-page' },
    React.createElement('header', { className: 'bib-go-head' },
      React.createElement('h1', { className: 'bib-go-title' }, t('ui.infoBarSettings')),
      React.createElement('p', { className: 'bib-go-subtitle' }, t('meta.description'))),
    React.createElement('div', { className: 'bib-go-section' },
      React.createElement('div', { className: 'bib-go-section-label' }, t('ui.preview')),
      preview,
      React.createElement(BibSetGoCard, null,
        React.createElement(BibSetGoRow, {
          title: t('ui.densityTitle'),
          desc: t('ui.densityDesc'),
          stack: true,
          control: React.createElement(BibSetGoSegmented, { label: t('ui.densityTitle'), options: densityOptions, value: activePreset || 'standard', onChange: deps.applyPreset }),
        })),
      React.createElement('p', { className: 'bib-go-hint' }, t('ui.densityHint'))),
    React.createElement('div', { className: 'bib-go-section' },
      React.createElement('div', { className: 'bib-go-section-label' }, t('ui.visibleFields')),
      React.createElement(BibSetGoCard, null,
        React.createElement('div', { className: 'bib-go-group-label' }, t('ui.account')),
        rowsFor(BIB_GO_ACCOUNT_FIELDS),
        React.createElement('div', { className: 'bib-go-group-label' }, t('ui.spend')),
        rowsFor(BIB_GO_COST_FIELDS),
        React.createElement(BibSetGoDisclosure, {
          title: t('ui.advanced'),
          desc: t('ui.advancedDesc'),
          open: bibGoAdvancedOpen,
          onToggle: setBibGoAdvancedOpen,
        },
          React.createElement('div', { className: 'bib-go-group-label' }, t('field.customText.label')),
          React.createElement(BibSetGoRow, {
            title: t('field.customText.label'),
            desc: t('field.customText.note'),
            stack: true,
            control: bibSetInput({
              layout: 'bib-set-input--block',
              fallbackClassName: 'bib-set-custom-text-input',
              attrs: {
                type: 'text', maxLength: 64,
                value: deps.customTextDraft !== null ? deps.customTextDraft : deps.customTextOf(),
                placeholder: t('field.customText.note'),
                'aria-label': t('field.customText.label'),
                onChange: function (event) { deps.onCustomTextChange(event && event.target ? event.target.value : ''); },
                onBlur: function () { deps.onCustomTextCommit(); },
              },
            }),
          }),
          React.createElement('div', { className: 'bib-go-group-label' }, t('ui.timeDateTitle')),
          React.createElement(BibSetGoRow, {
            title: t('ui.mainTime'),
            control: bibSetInput({
              layout: 'bib-set-input--field', fallbackClassName: 'bib-set-time-zone',
              attrs: { type: 'text', value: deps.timeZonesOf().main, 'aria-label': t('ui.mainTime'), onChange: function (event) { deps.onTimeZoneChange('main', event && event.target ? event.target.value : ''); } },
            }),
          }),
          React.createElement(BibSetGoRow, {
            title: t('ui.worldTime'),
            control: bibSetInput({
              layout: 'bib-set-input--field', fallbackClassName: 'bib-set-time-zone',
              attrs: { type: 'text', value: deps.timeZonesOf().world, 'aria-label': t('ui.worldTime'), onChange: function (event) { deps.onTimeZoneChange('world', event && event.target ? event.target.value : ''); } },
            }),
          }),
          React.createElement('div', { className: 'bib-go-group-label' }, t('group.native')),
          rowsFor(['nativeActivity', 'nativeUsage'])),
        React.createElement('div', { className: 'bib-go-actions' },
          React.createElement(BibSetGoButton, { variant: 'secondary', disabled: deps.busy === true, onClick: function () { deps.requestReset('fields'); } }, t('ui.resetLabels'))))),
      React.createElement('div', { className: 'bib-go-section' },
        React.createElement('div', { className: 'bib-go-section-label' }, t('ui.appearance')),
        React.createElement(BibSetGoCard, null,
          React.createElement(BibSetGoRow, {
            title: t('ui.quotaDisplayModeTitle'),
            desc: t('ui.quotaDisplayModeDesc'),
            stack: true,
            control: React.createElement(BibSetGoSegmented, {
              label: t('ui.quotaDisplayModeTitle'),
              options: [{ value: 'remaining', label: t('ui.quotaDisplayRemaining') }, { value: 'used', label: t('ui.quotaDisplayUsed') }],
              value: deps.quotaDisplayModeOf(),
              onChange: deps.setQuotaDisplayMode,
            }),
          }),
          // 显示货币（issue #317）：Go 页没有 8 选项的分段/下拉控件，复用 bibSetSelect
          //（宿主原生 Menu＋<select> 兜底，时区同款），不另造控件。
          React.createElement(BibSetGoRow, {
            title: t('ui.displayCurrencyTitle'),
            desc: t('ui.displayCurrencyDesc'),
            stack: true,
            control: React.createElement(bibSetSelect, {
              value: deps.displayCurrencyOf(),
              label: t('ui.displayCurrencyTitle'),
              options: displayCurrencyOptions(),
              fallbackClassName: 'bib-set-display-currency',
              onChange: deps.setDisplayCurrency,
            }),
          }),
          React.createElement(BibSetGoDisclosure, { title: t('ui.colors'), desc: null, open: bibGoColorsOpen, onToggle: setBibGoColorsOpen }, colorRows),
          React.createElement('div', { className: 'bib-go-actions' },
            React.createElement(BibSetGoButton, { variant: 'secondary', disabled: deps.busy === true, onClick: function () { deps.requestReset('colors'); } }, t('ui.resetColors'))))),
      // 额度凭据：直接复用宿主的凭据卡（自带标题与折叠、自带错误边界）。
      // 不在这里用 Go 自绘控件重写一遍 —— 那会把凭据校验、错误码、OAuth 复用等逻辑分叉成两份。
      React.createElement('div', { className: 'bib-go-section' },
        bibSetCredentialsSection({
          credentialState: deps.credentialState,
          credentialDrafts: deps.credentialDrafts,
          credentialBusyRef: deps.credentialBusyRef,
          credentialFeedback: deps.credentialFeedback,
          onCredentialDraft: deps.onCredentialDraft,
          onCredentialSave: deps.onCredentialSave,
          onCredentialClear: deps.onCredentialClear,
        })),
      React.createElement('div', { className: 'bib-go-section' },
        React.createElement('div', { className: 'bib-go-section-label' }, t('ui.dataAndBilling')),
        React.createElement(BibSetGoCard, null,
          React.createElement(BibSetGoRow, { title: t('ui.exportBillingRecords'), desc: t('ui.exportBillingRecordsDesc') }),
          React.createElement(BibSetGoRow, { title: t('ui.clearBillingRecords'), desc: t('ui.clearBillingRecordsDesc') }),
          React.createElement('div', { className: 'bib-go-actions' },
            React.createElement(BibSetGoButton, { variant: 'secondary', disabled: deps.busy === true, onClick: function () { deps.runExport('csv'); } }, t('ui.exportBillingCsv')),
            React.createElement(BibSetGoButton, { variant: 'secondary', disabled: deps.busy === true, onClick: function () { deps.runExport('json'); } }, t('ui.exportBillingJson')),
            React.createElement(BibSetGoButton, { variant: 'danger', disabled: deps.busy === true, onClick: deps.runClearRecords }, t('ui.clearBillingRecords'))))),
      React.createElement('div', { className: 'bib-go-section' },
        React.createElement('div', { className: 'bib-go-section-label' }, t('ui.versionAndUpdateTitle')),
        React.createElement(BibSetGoCard, null,
          upNull
            ? React.createElement(BibSetGoRow, { title: deps.updateError ? t('ui.versionUnavailable') : t('ui.loadingInfoBarSettings') })
            : upStatusRow,
          upNull ? null : upErrorRow,
          upNull ? null : upModeRow,
          upNull ? null : upFallbackRow,
          upNull ? null : upActionBar)),
    deps.feedback ? React.createElement('div', { className: 'bib-go-feedback' }, deps.feedback) : null,
    deps.alerts.length > 0 ? React.createElement('div', { className: 'bib-go-alerts' }, deps.alerts) : null,
    deps.resetDialog,
    deps.installDialog,
    React.createElement('footer', { className: 'bib-go-footer' }, t('meta.title') + ' · DSH Go' + (typeof update.runningVersion === 'string' ? ' · ' + update.runningVersion : '')));
}

function InfoBarSettingsSection() {
  const [snapshot, setSnapshot] = React.useState(null);
  // DSH Go 配置页门控（见模块级 dshGoCompactEnabled）：桌面端 false，走原设置页。
  // 用普通常量而不是 useState：门控在页面生命周期内不变，也避免测试装置的 hook 顺序被新状态挤位。
  const dshGoPage = dshGoCompactEnabled();
  const [status, setStatus] = React.useState('loading');
  const [loadError, setLoadError] = React.useState(null);
  const [opError, setOpError] = React.useState(null);
  const [notice, setNotice] = React.useState(null);
  const [saving, setSaving] = React.useState(false);
  const [dataBusy, setDataBusy] = React.useState(false);
  const [hexDrafts, setHexDrafts] = React.useState({});
  const [customTextDraft, setCustomTextDraft] = React.useState(null);
  const opSeqRef = React.useRef(0); // 版本号守卫：慢响应绝不覆盖更新的操作
  const savingCountRef = React.useRef(0);
  const settingsRootRef = React.useRef(null);
  // 宿主滚动祖先只加“隐藏轨道”的标记，不改变其尺寸或 overflow，避免再次引入布局抖动。
  const useLayoutEffect = React.useLayoutEffect || React.useEffect;
  useLayoutEffect(function () {
    // 页面若因更新被重建，这里是唯一能补回滚动位置的地方（记录存在模块作用域，跨重建存活）。
    bibSetRestoreScroll();
    return bibSetHideHostScrollbars(settingsRootRef.current);
  }, []);

  // Language changes redraw this page without reloading or changing DSH preferences.
  const [, setLocaleRevision] = React.useState(0);
  React.useEffect(function () {
    return languageRuntime.subscribe(function () {
      setLocaleRevision(function (value) { return value + 1; });
    });
  }, []);
  const [searchQuery, setSearchQuery] = React.useState('');
  // 三个分组各自独立折叠，**默认全部收起**（2026-09-25 用户拍板）：
  // 全展开会让设置页一次性铺满几十行，用户找不到想看的那一组；先给三行标题，
  // 想看哪组点哪组。搜索框一有输入就自动全展开（见下方搜索框的 onChange），
  // 所以「找字段」这条路径不会因为默认收起而变慢。
  const [groupOpen, setGroupOpen] = React.useState({ native: false, plugin: false, notice: false });
  // 决策 4：重置的二次确认。null=未在确认；'fields'/'colors'=待确认的重置类别。
  const [resetConfirm, setResetConfirm] = React.useState(null);
  const [resetAcknowledged, setResetAcknowledged] = React.useState(false);
  // 安装新版本的二次确认（2026-11-13，对齐 dsh-chatgpt-sub 同款弹窗）：
  // null=未在确认；{ version, force }=待确认的安装动作。勾选态独立保存，每次打开都重置。
  const [installConfirm, setInstallConfirm] = React.useState(null);
  const [installAck, setInstallAck] = React.useState(false);
  const nativePills = useNativeDockPills();
  function matchesSearch(field, query) {
    if (!query) return true;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const label = t(field.label).toLowerCase();
    const note = field.note ? t(field.note).toLowerCase() : '';
    const id = field.id.toLowerCase();
    return label.indexOf(q) !== -1 || note.indexOf(q) !== -1 || id.indexOf(q) !== -1;
  }

  React.useEffect(function () {
    let active = true;
    rpc('getFieldConfig').then(function (cfg) {
      if (!active) return;
      if (cfg && typeof cfg === 'object' && cfg.fields) {
        setSnapshot({ fields: cfg.fields, colors: cfg.colors || {}, infoDensity: cfg.infoDensity === 'compact' ? 'compact' : 'full', timeZones: cfg.timeZones || { main: 'Asia/Shanghai', world: 'UTC' }, customText: typeof cfg.customText === 'string' ? cfg.customText : '', quotaDisplayMode: normalizeQuotaDisplayMode(cfg.quotaDisplayMode), displayCurrency: normalizeDisplayCurrency(cfg.displayCurrency), pricingCatalog: cfg.pricingCatalog || null, configVersion: cfg.configVersion || 0 });
        setStatus('ready');
      } else {
        setLoadError(t('ui.settingsAreTemporarilyUnavailable')); setStatus('error');
      }
    }).catch(function (err) {
      if (!active) return;
      setLoadError(bibSetOperationMessage(err)); setStatus('error');
    });
    return function () { active = false; };
  }, []);

  // ---------- 版本与更新（自更新体系）----------
  // 进入插件设置页就通知宿主：本次启动的自动更新若尚未安装，应留待下次重启。
  // 旧宿主不认识这个接口时安静降级，新页仍可查看版本信息。
  React.useEffect(function () {
    rpc('enterUpdatePage').catch(function () {});
  }, []);
  // 与设置快照分开维护：更新状态可能异步变化，定期跟随而不刷新整页。
  const [updateState, setUpdateState] = React.useState(null);
  const [updateBusy, setUpdateBusy] = React.useState(false);
  // 正在跑的是哪个动作（'check' / 'install' / 'mode'）。结论行据此说「正在更新到 X」——
  // 安装要好几秒，不写清楚用户会以为按钮点漏了。
  const [updatePhase, setUpdatePhase] = React.useState(null);
  // 读不到更新状态时保留原因：不能只是静默不显示（见 bibSetVersionSection 顶部）。
  // 一旦成功读到过一次就清掉；此后的偶发失败沿用上一次的好状态，不打断已显示的版本信息。
  const [updateError, setUpdateError] = React.useState(null);
  // 更新状态只有一个读入口（轮询与动作之后共用同一条），所以不存在「动作返回值 vs 轮询结果」
  // 拼出来的半状态 —— 那种半状态会让结论行说谎：点完检查更新，界面还说「已是最新」，
  // 要等最多 15 秒的下一次轮询才对上（2026-09-26 用户报的问题之一）。
  function loadUpdateState() {
    return rpc('getUpdateState').then(function (res) {
      setUpdateError(null);
      if (res && typeof res === 'object') setUpdateState(res);
      return res;
    }).catch(function (err) {
      // 读不到更新状态不影响设置页其余部分
      setUpdateError(String((err && err.message) || err || 'unknown'));
      return null;
    });
  }
  React.useEffect(function () {
    let active = true;
    function load() { if (active) loadUpdateState(); }
    load();
    const timer = bibSetPollingStart(load, 15000);
    return function () { active = false; bibSetPollingStop(timer); };
  }, []);
  // 所有更新动作的统一通道：忙碌态 + 动作名 → 执行 → 重新读一次状态。
  // 「重新读一次」是刻意的：动作的返回值可能与轮询到的状态形状不同，而界面只认一个形状。
  function runUpdateAction(phase, factory) {
    bibSetRememberScroll(settingsRootRef.current);
    setUpdateBusy(true);
    setUpdatePhase(phase);
    const settle = function () {
      setUpdateBusy(false);
      setUpdatePhase(null);
    };
    return factory().then(function (res) {
      settle();
      return loadUpdateState().then(function () {
        bibSetRestoreScroll();
        return res;
      });
    }).catch(function (err) {
      settle();
      bibSetRestoreScroll();
      // 新版界面 + 旧版宿主（更新后还没重启）：给一句能解释得通的话，而不是 unknown method: xxx。
      if (bibSetMissingMethod(err)) {
        setOpError({ text: function () { return t('ui.updateHostOutdated'); } });
        return;
      }
      setOpError({ text: function () { return t('ui.couldNotSave', { errorPrefix: t('ui.versionAndUpdateTitle'), value: hostText(bibSetOperationMessage(err)) }); } });
    });
  }
  function onToggleUpdateAuto(next) {
    const enabled = next !== false;
    setUpdateState(function (prev) { return prev ? Object.assign({}, prev, { autoUpdate: enabled }) : prev; });
    runUpdateAction('mode', function () { return rpc('setUpdateAuto', { enabled: enabled }); });
  }
  // 安装确认（2026-11-13）：对齐 ChatGPT 订阅插件（dsh-chatgpt-sub）的同款确认窗 ——
  // 新宿主用原生 RiskConfirmation（「安装新版本？」+ 说明 + 勾选「我已了解」后才能点确认）；
  // 组件缺失（旧宿主）退回 window.confirm。两条路径都保证「未确认不执行」。
  function runConfirmedInstall(force) {
    return runUpdateAction('install', function () { return rpc('installUpdate', force ? { force: true } : undefined); });
  }
  function requestInstall(version, force) {
    if (typeof version !== 'string' || !version) return;
    if (!BIB_SET_NATIVE_RISK_CONFIRM) {
      let ok = false;
      try {
        ok = typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm(t('ui.updateConfirm', { version: version })) : false;
      } catch (err) { ok = false; }
      if (ok) runConfirmedInstall(force === true);
      return;
    }
    setInstallAck(false);
    setInstallConfirm({ version: version, force: force === true });
  }
  // 「检查更新」只问版本；发现新版后在当前页面弹窗确认，确认才走安装接口。
  // 暂缓版本（holdVersion === latest）不弹窗：那次安装会被引擎的暂缓分支吃掉，
  // 弹了等于让用户确认一个注定没反应的动作 —— 与版本卡「暂缓时不摆更新按钮」同一条规矩。
  function onCheckUpdate() {
    return runUpdateAction('check', function () { return rpc('checkUpdate'); }).then(function (state) {
      if (state && state.available === true && state.pendingRestart !== true && state.holdVersion !== state.latest) requestInstall(state.latest, false);
      return state;
    });
  }
  // 状态轮询出现的「更新到 X」按钮也须确认，不能绕过弹窗。
  function onInstallUpdate() {
    if (!updateState) return;
    requestInstall(updateState.latest, false);
  }
  // 「允许更新到 X」：用户回滚过的版本默认不再装回来（引擎侧 holdVersion），
  // 只有这个显式动作才解除暂缓 —— 逃生门不能被自动流程悄悄重新打开。
  function onForceUpdate() {
    if (!updateState) return;
    requestInstall(updateState.holdVersion, true);
  }
  function onWhatsNewRecordSeen() {
    rpc('markWhatsNewRecordSeen').then(function (res) {
      if (res && typeof res === 'object') setUpdateState(res);
    }).catch(function () { /* 黑点下次再消，不打扰 */ });
  }
  function onRollbackUpdate() {
    // 回滚也是「替换包文件」，但结论行不能借用安装的文案（那会说成「正在更新到 X」）。
    // 它的阶段名独立，结论行沿用回滚前的那句，动作完成后再由重读到的状态改写。
    return runUpdateAction('rollback', function () { return rpc('rollbackUpdate'); }).then(function (res) {
      // 回滚失败（没有备份 / 没有可回滚版本）必须说出来：点一下什么都没发生，用户只会以为坏了。
      if (res && res.rollback && res.rollback.restored !== true) {
        setOpError({ text: function () { return t('ui.updateRollbackFailed'); } });
      }
    });
  }

  // ---------- v1.24.0：额度凭据（阿里 AccessKey / Kimi Key）----------
  // 只保存到 DSH 凭据存储；读状态与动作结果都不含明文，保存成功后清空输入框。
  const [credentialState, setCredentialState] = React.useState(null);
  const [credentialDrafts, setCredentialDrafts] = React.useState({});
  const [credentialBusyRef, setCredentialBusyRef] = React.useState(null);
  const [credentialFeedback, setCredentialFeedback] = React.useState(null);
  React.useEffect(function () {
    let active = true;
    rpc('getCredentialConfig').then(function (res) {
      if (active && res && Array.isArray(res.items)) setCredentialState(res);
    }).catch(function () {
      // 旧宿主没有该接口：区块照常显示，但写入能力标为不可用，避免给出假按钮。
      if (active) setCredentialState({ items: [], canWrite: false });
    });
    return function () { active = false; };
  }, []);
  function credentialErrorText(code) {
    if (code === 'invalid-value') return t('ui.credentialInvalidValue');
    if (code === 'write-unsupported') return t('ui.credentialWriteUnsupported');
    return t('ui.credentialWriteFailed');
  }
  function runCredentialAction(ref, factory, successKey) {
    setCredentialBusyRef(ref);
    setCredentialFeedback(null);
    return factory().then(function (res) {
      setCredentialBusyRef(null);
      if (res && res.ok) {
        setCredentialState(res);
        setCredentialFeedback({ tone: 'info', text: t(successKey) });
        // 信息栏监听该事件后立即重拉，不用等 30 秒轮询才看到新额度。
        bibSetDispatchLedgerChanged();
      } else {
        setCredentialFeedback({ tone: 'error', text: credentialErrorText(res && res.code) });
      }
      return res;
    }).catch(function (err) {
      setCredentialBusyRef(null);
      setCredentialFeedback({ tone: 'error', text: bibSetOperationMessage(err) });
    });
  }
  function onCredentialDraft(ref, value) {
    setCredentialDrafts(function (prev) { const next = Object.assign({}, prev); next[ref] = value; return next; });
  }
  function onCredentialSave(ref) {
    const value = typeof credentialDrafts[ref] === 'string' ? credentialDrafts[ref].trim() : '';
    if (value.length === 0) return Promise.resolve();
    return runCredentialAction(ref, function () { return rpc('setCredential', { ref: ref, value: value }); }, 'ui.credentialSaved').then(function (res) {
      if (res && res.ok) setCredentialDrafts(function (prev) { const next = Object.assign({}, prev); next[ref] = ''; return next; });
    });
  }
  function onCredentialClear(ref) {
    return runCredentialAction(ref, function () { return rpc('clearCredential', { ref: ref }); }, 'ui.credentialCleared');
  }
  const beginOp = React.useCallback(function () {
    savingCountRef.current += 1;
    setSaving(true);
  }, []);
  const endOp = React.useCallback(function () {
    savingCountRef.current = Math.max(0, savingCountRef.current - 1);
    if (savingCountRef.current === 0) setSaving(false);
  }, []);

  // 渲染期异常显示在页面内，避免设置页变成白屏。
  try {
    if (status === 'loading') {
      return React.createElement('div', { ref: settingsRootRef, className: 'bib-set-root bib-settings' },
        React.createElement(bibSetLanguagePicker, { runtime: languageRuntime, onError: setOpError }),
        bibSetAlert({ tone: 'info', children: t('ui.loadingInfoBarSettings') }));
    }
    if (status === 'error') {
      return React.createElement('div', { ref: settingsRootRef, className: 'bib-set-root bib-settings' },
        React.createElement(bibSetLanguagePicker, { runtime: languageRuntime, onError: setOpError }),
        bibSetAlert({ tone: 'error', children: t('ui.couldNotLoadInfoBar') + (hostText(loadError) || t('ui.pleaseTryAgainLater')) }));
    }

  const fieldsById = {};
  for (let i = 0; i < FIELD_REGISTRY.length; i++) fieldsById[FIELD_REGISTRY[i].id] = FIELD_REGISTRY[i];
  function fieldOn(id) { return snapshot.fields[id] !== false; }
  function colorOf(id) {
    const value = snapshot.colors[id];
    return typeof value === 'string' && value.length > 0 ? value : null;
  }
  function labelOf(id) { const f = fieldsById[id]; return f ? t(f.label) : id; }
  function makePair(key, value) { const pair = {}; pair[key] = value; return pair; }
  function toggleGroup(group) {
    setGroupOpen(function (state) { return Object.assign({}, state, makePair(group, !(state && state[group] === true))); });
  }

  // 服务端快照回写（configVersion 一并更新；persisted=false 时如实提示落盘失败）
  function applyServerResult(res) {
    if (!res || typeof res !== 'object') return;
    setSnapshot(function (prev) {
      return {
        fields: res.fields || (prev && prev.fields) || {},
        colors: res.colors || (prev && prev.colors) || {},
        infoDensity: res.infoDensity === 'compact' ? 'compact' : ((res.infoDensity === 'full') ? 'full' : ((prev && prev.infoDensity) || 'full')),
        timeZones: res.timeZones || (prev && prev.timeZones) || { main: 'Asia/Shanghai', world: 'UTC' },
        customText: typeof res.customText === 'string' ? res.customText : ((prev && prev.customText) || ''),
        // 旧宿主不回传该字段时保留本地值（绝不因一次保存把方向重置掉）
        quotaDisplayMode: typeof res.quotaDisplayMode === 'string' ? normalizeQuotaDisplayMode(res.quotaDisplayMode) : normalizeQuotaDisplayMode(prev && prev.quotaDisplayMode),
        configVersion: typeof res.configVersion === 'number' ? res.configVersion : ((prev && prev.configVersion) || 0),
      };
    });
    if (res.persisted === false) setNotice({ text: function () { return t('ui.changesAppliedButCouldNot') + (errorText(res.warning) || t('ui.unknownReason')); } });
  }

  // 乐观更新 + 失败回退（参照 density toggle）+ 版本号守卫
  function commit(patch, applyOptimistic, revertOptimistic, errorPrefix) {
    setOpError(null);
    setNotice(null);
    const seq = ++opSeqRef.current;
    applyOptimistic();
    beginOp();
    rpc('setFieldConfig', patch).then(function (res) {
      if (seq !== opSeqRef.current) { endOp(); return; }
      endOp();
      applyServerResult(res);
      bibSetDispatchChanged();
    }).catch(function (err) {
      if (seq !== opSeqRef.current) { endOp(); return; }
      endOp();
      revertOptimistic();
      // Translate feedback during rendering, including its field label. The
      // object wrapper prevents React from treating the thunk as a state updater.
      setOpError({ text: function () { return t('ui.couldNotSave', { errorPrefix: errorPrefix(), value: hostText(bibSetOperationMessage(err)) }); } });
    });
  }

  function setFieldFlag(id, next) {
    const previous = fieldOn(id);
    if (previous === next) return;
    commit({ fields: makePair(id, next) },
      function () { setSnapshot(function (s) { return Object.assign({}, s, { fields: Object.assign({}, s.fields, makePair(id, next)) }); }); },
      function () { setSnapshot(function (s) { return Object.assign({}, s, { fields: Object.assign({}, s.fields, makePair(id, previous)) }); }); },
      function () { return t('ui.fieldErrorPrefix', { label: labelOf(id) }); });
  }

  function setColor(id, next) {
    const previous = colorOf(id);
    if (previous === next) {
      setHexDrafts(function (drafts) { return Object.assign({}, drafts, makePair(id, undefined)); });
      return;
    }
    commit({ colors: makePair(id, next) },
      function () { setSnapshot(function (s) { return Object.assign({}, s, { colors: Object.assign({}, s.colors, makePair(id, next)) }); }); },
      function () { setSnapshot(function (s) { return Object.assign({}, s, { colors: Object.assign({}, s.colors, makePair(id, previous)) }); }); },
      function () { return t('ui.color', { value: labelOf(id) }); });
  }

  // hex 输入：输入中仅标记非法（描红 + aria-invalid）；Enter/失焦时合法才提交，非法回退当前值
  function hexDraftOf(id) {
    const draft = hexDrafts[id];
    return typeof draft === 'string' ? draft : null;
  }
  function committedHexText(id) {
    const value = colorOf(id);
    if (value === null) return '';
    return PRESET_COLOR_SET.has(value) ? value.toUpperCase() : value;
  }
  function onHexChange(id, raw) {
    setHexDrafts(function (drafts) { return Object.assign({}, drafts, makePair(id, raw)); });
  }
  function commitHex(id) {
    const draft = hexDraftOf(id);
    if (draft === null) return;
    const value = draft.trim();
    setHexDrafts(function (drafts) { return Object.assign({}, drafts, makePair(id, undefined)); });
    if (value.length === 0) return;
    if (!BIB_SET_HEX_PATTERN.test(value)) {
      setOpError({ text: function () { return t('ui.hasAnInvalidColorEnter', { value: labelOf(id) }); } });
      return;
    }
    setColor(id, value.toUpperCase());
  }
  function timeZonesOf() { return snapshot.timeZones || { main: 'Asia/Shanghai', world: 'UTC' }; }
  function customTextOf() { return typeof snapshot.customText === 'string' ? snapshot.customText : ''; }
  function quotaDisplayModeOf() { return normalizeQuotaDisplayMode(snapshot.quotaDisplayMode); }
  function displayCurrencyOf() { return normalizeDisplayCurrency(snapshot.displayCurrency); }
  function infoDensityOf() { return snapshot.infoDensity === 'compact' ? 'compact' : 'full'; }
  function setTimeZone(which, next) {
    const current = timeZonesOf();
    if (current[which] === next) return;
    const patch = { timeZones: Object.assign({}, current, makePair(which, next)) };
    const prev = current[which];
    commit(patch,
      function () { setSnapshot(function (s) { return Object.assign({}, s, { timeZones: Object.assign({}, s.timeZones, makePair(which, next)) }); }); },
      function () { setSnapshot(function (s) { return Object.assign({}, s, { timeZones: Object.assign({}, s.timeZones, makePair(which, prev)) }); }); },
      function () { return which === 'main' ? t('ui.mainTimeZone') : t('ui.worldTimeZone'); });
  }
  // 订阅窗口百分比方向：复用与字段开关/颜色同一条 commit()（乐观更新 + 失败回滚 + 版本号守卫），
  // 成功由 applyServerResult 回写快照并广播 CustomEvent，信息栏随即重拉配置。
  function setQuotaDisplayMode(next) {
    const value = normalizeQuotaDisplayMode(next);
    const previous = quotaDisplayModeOf();
    if (previous === value) return;
    commit({ quotaDisplayMode: value },
      function () { setSnapshot(function (s) { return Object.assign({}, s, { quotaDisplayMode: value }); }); },
      function () { setSnapshot(function (s) { return Object.assign({}, s, { quotaDisplayMode: previous }); }); },
      function () { return t('ui.quotaDisplayModeTitle'); });
  }
  // 显示货币：与上面同一条 commit()（乐观更新 + 失败回滚 + 版本号守卫），
  // 成功由 applyServerResult 回写快照并广播 CustomEvent，信息栏随即重拉配置。
  function setDisplayCurrency(next) {
    const value = normalizeDisplayCurrency(next);
    const previous = displayCurrencyOf();
    if (previous === value) return;
    commit({ displayCurrency: value },
      function () { setSnapshot(function (s) { return Object.assign({}, s, { displayCurrency: value }); }); },
      function () { setSnapshot(function (s) { return Object.assign({}, s, { displayCurrency: previous }); }); },
      function () { return t('ui.displayCurrencyTitle'); });
  }

  function onCustomTextChange(raw) { setCustomTextDraft(raw); }
  function committedCustomText() { return customTextOf(); }
  function commitCustomText() {
    const draft = customTextDraft;
    if (draft === null) return;
    const value = draft;
    setCustomTextDraft(null);
    if (value === committedCustomText()) return;
    if (value.length > 64) {
      setOpError({ text: function () { return t('host.customTextTooLong'); } });
      return;
    }
    commit({ customText: value },
      function () { setSnapshot(function (s) { return Object.assign({}, s, { customText: value }); }); },
      function () { setSnapshot(function (s) { return Object.assign({}, s, { customText: committedCustomText() }); }); },
      function () { return t('ui.customText'); });
  }

  function runReset(kind) {
    setOpError(null);
    setNotice(null);
    const seq = ++opSeqRef.current;
    beginOp();
    rpc(kind === 'colors' ? 'resetFieldColors' : 'resetFieldConfig').then(function (res) {
      if (seq !== opSeqRef.current) { endOp(); return; }
      endOp();
      applyServerResult(res);
      bibSetDispatchChanged();
      setNotice({ text: function () { return kind === 'colors' ? t('ui.defaultColorsRestored') : t('ui.defaultLabelsRestored'); } });
    }).catch(function (err) {
      if (seq !== opSeqRef.current) { endOp(); return; }
      endOp();
      setOpError({ text: function () { return t('ui.couldNotReset', { value: hostText(bibSetOperationMessage(err)) }); } });
    });
  }

  // 决策 4：重置不再一键执行。宿主有原生 RiskConfirmation 时先弹确认（勾选后才能确认）；
  // 取不到时退回 window.confirm——两条路径都保证「未确认不执行」。
  function requestReset(kind) {
    if (!BIB_SET_NATIVE_RISK_CONFIRM) {
      let confirmed = false;
      try {
        confirmed = typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm(kind === 'colors' ? t('ui.resetConfirmDescColors') : t('ui.resetConfirmDescFields')) : false;
      } catch (err) { confirmed = false; }
      if (confirmed) runReset(kind);
      return;
    }
    setResetAcknowledged(false);
    setResetConfirm(kind === 'colors' ? 'colors' : 'fields');
  }

  function runExport(format) {
    if (saving || dataBusy) return;
    setOpError(null);
    setNotice(null);
    setDataBusy(true);
    rpc('exportUsageRecords', { metadata: true }).then(function (payload) {
      if (payload && payload.archiveReadError) {
        throw new Error(t('ui.exportIncomplete', { value: hostText(payload.archiveReadError) }));
      }
      const records = payload && Array.isArray(payload.records) ? payload.records : [];
      const count = payload && payload.downloadUrl ? payload.recordCount : records.length;
      if (count === 0) {
        setNotice({ text: function () { return t('ui.noBillingRecordsToExport'); } });
        return;
      }
      downloadUsageExport(format, payload);
      setNotice({ text: function () { return t(payload && payload.downloadUrl ? 'ui.exportDownloadStarted' : 'ui.exportedBillingRecords', { count: count, format: format.toUpperCase() }); } });
    }).catch(function (err) {
      setOpError({ text: function () { return t('ui.exportFailed', { value: hostText(bibSetOperationMessage(err)) }); } });
    }).finally(function () { setDataBusy(false); });
  }

  function runClearRecords() {
    if (saving || dataBusy) return;
    let confirmed = false;
    try {
      confirmed = typeof window !== 'undefined' && typeof window.confirm === 'function'
        ? window.confirm(t('ui.clearBillingRecordsConfirm')) : false;
    } catch (err) { confirmed = false; }
    if (!confirmed) {
      setNotice({ text: function () { return t('ui.clearCanceled'); } });
      return;
    }
    setOpError(null);
    setNotice(null);
    setDataBusy(true);
    rpc('clearUsageRecords').then(function (result) {
      if (!result || result.cleared !== true) throw new Error((result && result.warning) || t('ui.clearFailedWithoutDetails'));
      setNotice({ text: function () { return t('ui.clearedBillingRecords', { count: result.recordCount || 0 }); } });
      bibSetDispatchLedgerChanged();
    }).catch(function (err) {
      setOpError({ text: function () { return t('ui.clearFailed', { value: hostText(bibSetOperationMessage(err)) }); } });
    }).finally(function () { setDataBusy(false); });
  }

  // DSH Go 三档密度预设：复用同一批字段开关（RPC 语义不变）。
  function applyFieldPreset(preset) {
    const hostFields = settingsFieldsForHost(nativePills);
    for (let i = 0; i < hostFields.length; i++) {
      const field = hostFields[i];
      const desired = bibSetGoDesired(field, preset);
      if (fieldOn(field.id) !== desired) setFieldFlag(field.id, desired);
    }
  }
  function activeFieldPreset() {
    const hostFields = settingsFieldsForHost(nativePills);
    const matches = function (preset) {
      for (let i = 0; i < hostFields.length; i++) {
        if (fieldOn(hostFields[i].id) !== bibSetGoDesired(hostFields[i], preset)) return false;
      }
      return true;
    };
    if (matches('minimal')) return 'minimal';
    if (matches('full')) return 'full';
    if (matches('standard')) return 'standard';
    return null;
  }

  // ---- 渲染 ----
  // 搜索只负责筛选；输入时两分组自动展开（决策 2），但用户随后仍可明确折叠，
  // 箭头和 aria-expanded 始终反映真实 DOM 状态。
  const searchActive = searchQuery.trim().length > 0;
  const fieldsEnabledCount = settingsFieldsForPage(nativePills).filter(function (f) { return fieldOn(f.id); }).length;
  const fieldsMatchCount = settingsFieldsForPage(nativePills).filter(function (f) { return matchesSearch(f, searchQuery); }).length;
  const groupsChildren = bibSetFieldGroups({
    nativePills: nativePills,
    query: searchQuery,
    searchActive: searchActive,
    matchesSearch: matchesSearch,
    groupOpenOf: function (group) { return groupOpen && groupOpen[group] === true; },
    onGroupToggle: toggleGroup,
    fieldOn: fieldOn,
    colorOf: colorOf,
    hexDraftOf: hexDraftOf,
    committedHexText: committedHexText,
    onFieldToggle: setFieldFlag,
    onColorChange: setColor,
    onHexChange: onHexChange,
    onHexCommit: commitHex,
    timeZonesOf: timeZonesOf,
    onTimeZoneChange: setTimeZone,
    customTextDraft: customTextDraft,
    customTextOf: customTextOf,
    onCustomTextChange: onCustomTextChange,
    onCustomTextCommit: commitCustomText,
  });

  // 提示分两类：错误/警示是独立整块（照宿主 .X_2TxG_failure / .X_2TxG_banner 的形态），
  // 状态文字（已保存/保存中）是页脚左侧的安静一行（照宿主 .X_2TxG_sectionCount 的 12/18 次要色）。
  const alerts = [];
  if (opError) alerts.push(bibSetAlert({ tone: 'error', key: 'err', children: opError.text() }));
  const feedback = [];
  if (notice) feedback.push(React.createElement('span', { key: 'notice', className: 'bib-set-notice', role: 'status' }, notice.text()));
  else if (saving) feedback.push(React.createElement('span', { key: 'saving', className: 'bib-set-notice', 'aria-live': 'polite' }, t('ui.saving')));
  else if (dataBusy) feedback.push(React.createElement('span', { key: 'processing', className: 'bib-set-notice', 'aria-live': 'polite' }, t('ui.processing')));

  const fieldSummary = searchActive
    ? t('ui.searchResultCount', { count: fieldsMatchCount })
    : t('ui.enabledFieldsCount', { count: fieldsEnabledCount });
  // 字段卡片 = 搜索工具栏 + 两个独立折叠的分组（决策 2）。搜索无命中时给明确空状态。
  // 分组必须作为 field-list 的直接子项，flex gap 才会真实落在两张卡之间；
  // 旧的 .bib-set-body 包装层让 16px 间距只存在于样式表中，画面上仍会挤在一起。
  const fieldsBody = React.createElement('div', { className: 'bib-set-field-list' },
    searchActive && fieldsMatchCount === 0
      ? React.createElement('p', { className: 'bib-set-empty', role: 'status' }, t('ui.noSearchResults'))
      : groupsChildren);
  // 决策 4：确认弹窗（勾选前「确认」按钮由 RiskConfirmation 禁用）。
  const resetDialog = resetConfirm !== null && BIB_SET_NATIVE_RISK_CONFIRM
    ? React.createElement(BIB_SET_NATIVE_RISK_CONFIRM, {
      open: true,
      title: t('ui.resetConfirmTitle'),
      description: resetConfirm === 'colors' ? t('ui.resetConfirmDescColors') : t('ui.resetConfirmDescFields'),
      acknowledgeLabel: t('ui.resetConfirmAcknowledge'),
      cancelLabel: t('ui.resetConfirmCancel'),
      closeLabel: t('ui.resetConfirmCancel'),
      confirmLabel: t('ui.resetConfirmConfirm'),
      acknowledged: resetAcknowledged,
      onAcknowledgedChange: function (next) { setResetAcknowledged(next === true); },
      onCancel: function () { setResetConfirm(null); },
      onConfirm: function () {
        const kind = resetConfirm;
        setResetConfirm(null);
        if (kind) runReset(kind);
      },
    })
    : null;
  // 安装确认弹窗（2026-11-13，对齐 dsh-chatgpt-sub 同款）：勾选前「确定」按钮由 RiskConfirmation
  // 保持禁用；「取消 / 右上角关闭 / Esc」都只是关窗，不产生任何安装动作。
  const installDialog = installConfirm !== null && BIB_SET_NATIVE_RISK_CONFIRM
    ? React.createElement(BIB_SET_NATIVE_RISK_CONFIRM, {
      open: true,
      title: t('ui.updateConfirmTitle'),
      description: t('ui.updateConfirm', { version: installConfirm.version }),
      acknowledgeLabel: t('ui.updateConfirmAcknowledge'),
      cancelLabel: t('ui.updateConfirmCancel'),
      closeLabel: t('ui.updateConfirmCancel'),
      confirmLabel: t('ui.updateConfirmConfirm'),
      acknowledged: installAck,
      disabled: updateBusy,
      onAcknowledgedChange: function (next) { setInstallAck(next === true); },
      onCancel: function () { setInstallConfirm(null); },
      onConfirm: function () {
        const requested = installConfirm;
        setInstallConfirm(null);
        if (requested) runConfirmedInstall(requested.force);
      },
    })
    : null;
  // DSH Go 配置页（4 屏单页）：只换呈现层与信息架构，动作全部复用上面的函数。
  if (dshGoPage) {
    return React.createElement(BibSetDshGoPage, {
      deps: {
        nativePills: nativePills,
        fieldOn: fieldOn,
        onFieldToggle: setFieldFlag,
        applyPreset: applyFieldPreset,
        activePreset: activeFieldPreset,
        colorOf: colorOf,
        onColorChange: setColor,
        timeZonesOf: timeZonesOf,
        onTimeZoneChange: setTimeZone,
        customTextDraft: customTextDraft,
        customTextOf: customTextOf,
        onCustomTextChange: onCustomTextChange,
        onCustomTextCommit: commitCustomText,
        quotaDisplayModeOf: quotaDisplayModeOf,
        setQuotaDisplayMode: setQuotaDisplayMode,
        displayCurrencyOf: displayCurrencyOf,
        setDisplayCurrency: setDisplayCurrency,
        // 额度凭据是 v1.24 才有的设置分区（Go 分支分叉时还不存在）。Go 页整个替换掉设置页，
        // 不接这一组依赖的话，DSH Go 用户就没有任何入口配置额度凭据了。
        credentialState: credentialState,
        credentialDrafts: credentialDrafts,
        credentialBusyRef: credentialBusyRef,
        credentialFeedback: credentialFeedback,
        onCredentialDraft: onCredentialDraft,
        onCredentialSave: onCredentialSave,
        onCredentialClear: onCredentialClear,
        busy: saving || dataBusy,
        runExport: runExport,
        runClearRecords: runClearRecords,
        updateState: updateState,
        updateError: updateError,
        updateBusy: updateBusy,
        updatePhase: updatePhase,
        onToggleUpdateAuto: onToggleUpdateAuto,
        onCheckUpdate: onCheckUpdate,
        onInstallUpdate: onInstallUpdate,
        onForceUpdate: onForceUpdate,
        onRollbackUpdate: onRollbackUpdate,
        onWhatsNewRecordSeen: onWhatsNewRecordSeen,
        languageRuntime: languageRuntime,
        onLanguageError: setOpError,
        feedback: feedback,
        alerts: alerts,
        resetDialog: resetDialog,
        // 安装确认弹窗与重置弹窗同源：Go 页整个替换设置页，不传这一项的话，
        // Go 模式点「更新到 X」只会设确认态却不弹窗，安装动作永远落不了地。
        installDialog: installDialog,
        requestReset: requestReset,
        rootRef: settingsRootRef,
      },
    });
  }
  return React.createElement('div', { ref: settingsRootRef, className: 'bib-set-root bib-settings' },
    React.createElement(bibSetLanguagePicker, { runtime: languageRuntime, onError: setOpError }),
    React.createElement('section', { className: 'bib-set-card bib-set-card--panel', 'aria-label': t('ui.visibleFields') },
      // 卡头（2026-11-12）：与「账单数据 / 版本」等区块同一套「一级标题 + 汇总说明」，
      // 整页层级拉齐 —— 之前这张卡只有搜索行和分组，缺一级标题，观感上高一级低一级不成体系。
      bibSetCardHeader({
        static: true,
        titleId: 'bib-set-visible-fields-title',
        title: t('ui.visibleFields'),
        description: t('ui.visibleFieldsDesc'),
      }),
      React.createElement('div', { className: 'bib-set-toolbar' },
        React.createElement('div', { className: 'bib-set-search-row' },
          React.createElement('div', { className: 'bib-set-search-shell' },
            bibSetInput({
              layout: 'bib-set-input--block',
              fallbackClassName: 'bib-set-search',
              attrs: {
                type: 'search',
                placeholder: t('ui.searchPlaceholder') || '搜索内容…',
                value: searchQuery,
                onChange: function (e) {
                  const value = e && e.target ? e.target.value : '';
                  setSearchQuery(value);
                  if (value.trim().length > 0) setGroupOpen({ native: true, plugin: true, notice: true });
                },
                'aria-label': t('ui.searchFieldsLabel') || 'Search visible content',
              },
            })),
          React.createElement('span', { className: 'bib-set-count', role: 'status', 'aria-live': 'polite' }, fieldSummary))),
      fieldsBody,
      // 「恢复默认」行（决策 4：带二次确认）：照「导出账单」的原生行几何，
      // 挂在「显示内容」区块底部，不再悬浮在页面右下角。
      React.createElement('div', { className: 'bib-set-data-row bib-set-reset-row' },
        React.createElement('div', { className: 'bib-set-data-copy' },
          React.createElement('p', { className: 'bib-set-data-title' }, t('ui.resetRowTitle')),
          React.createElement('p', { className: 'bib-set-data-desc' }, t('ui.resetRowDesc')),
          feedback),
        React.createElement('div', { className: 'bib-set-data-button-group' },
          bibSetButton({
            disabled: saving || dataBusy,
            onClick: function () { requestReset('fields'); },
            children: t('ui.resetLabels'),
          }),
          bibSetButton({
            disabled: saving || dataBusy,
            onClick: function () { requestReset('colors'); },
            children: t('ui.resetColors'),
          })))),
    bibSetSectionNodes({
      fieldOn: fieldOn,
      timeZonesOf: timeZonesOf,
      setTimeZone: setTimeZone,
      customTextDraft: customTextDraft,
      customTextOf: customTextOf,
      onCustomTextChange: onCustomTextChange,
      commitCustomText: commitCustomText,
      quotaDisplayModeOf: quotaDisplayModeOf,
      setQuotaDisplayMode: setQuotaDisplayMode,
      displayCurrencyOf: displayCurrencyOf,
      setDisplayCurrency: setDisplayCurrency,
      pricingCatalog: snapshot.pricingCatalog || null,
      busy: saving || dataBusy,
      runExport: runExport,
      runClearRecords: runClearRecords,
      updateState: updateState,
      updateError: updateError,
      updateBusy: updateBusy,
      updatePhase: updatePhase,
      onToggleUpdateAuto: onToggleUpdateAuto,
      onCheckUpdate: onCheckUpdate,
      onInstallUpdate: onInstallUpdate,
      onForceUpdate: onForceUpdate,
      onRollbackUpdate: onRollbackUpdate,
      onWhatsNewRecordSeen: onWhatsNewRecordSeen,
      credentialState: credentialState,
      credentialDrafts: credentialDrafts,
      credentialBusyRef: credentialBusyRef,
      credentialFeedback: credentialFeedback,
      onCredentialDraft: onCredentialDraft,
      onCredentialSave: onCredentialSave,
      onCredentialClear: onCredentialClear,
    }),
    alerts.length > 0 ? React.createElement('div', { className: 'bib-set-alerts' }, alerts) : null,
    resetDialog,
    installDialog);
  } catch (err) {
    return React.createElement('div', { ref: settingsRootRef, className: 'bib-set-root bib-settings' },
      React.createElement(bibSetLanguagePicker, { runtime: languageRuntime, onError: setOpError }),
      bibSetAlert({ tone: 'error', children: t('ui.couldNotDisplayInfoBar', { value: bibSetOperationMessage(err) }) }));
  }
}

// DSH 0.1.6-alpha.2 的 bundle 配置入口：显示在插件页里本 bundle 自己的页面上。
// 宿主通过 props.view 要两种形态：'summary' 是标题下那一行简介，'page' 是带自己保存控件的表单。
// 插件页是唯一配置入口，避免与全局设置页维护两份相同表单。
function InfoBarBundleConfig(props) {
  const view = props && props.view;
  if (view === 'summary') {
    // 摘要与插件描述同源（姊妹插件同款）：宿主已经渲染过标题，这里不再自造第二句描述。
    return React.createElement('span', null, t('meta.description'));
  }
  return React.createElement(InfoBarSettingsSection);
}

module.exports = {
  inject: ['slots', 'locale'],
  async apply(ctx) {
    // 先把 DSH Go 表面信号归一成 data-dsh-go-island（见 dshGoSurfaceEnabled 注释）：
    // 必须在样式安装与组件挂载之前，CSS 门控才能第一时间生效。
    dshGoSurfaceEnabled();
    // locale 是 inject 里声明过的服务，但宿主版本差异与测试替身都可能缺席/抛错；
    // 取值与注册全部 try/catch，失败就退回浏览器语言（见 createTranslator）。
    try { localeService = ctx.locale; } catch (err) { localeService = null; }
    if (!localeService && typeof ctx.get === 'function') {
      try { localeService = ctx.get('locale'); } catch (err) { localeService = null; }
    }
    if (localeService && typeof localeService.register === 'function') {
      try {
        const disposeDictionaries = localeService.register(LOCALE_NAMESPACE, LOCALES);
        if (typeof ctx.effect === 'function') ctx.effect(function () { return disposeDictionaries; }, 'info bar: dictionaries');
      } catch (err) { /* 注册失败：退回浏览器语言 */ }
    }
    t = createTranslator(localeService);
    ctx.effect(function () { return function () { languageRuntime.dispose(); }; }, 'dsh-bottom-info-bar: language preference');
    // slots 服务可能晚于 apply 就绪：优先 ctx.slots（inject 注入属性），回退 ctx.get('slots')；
    // 轮询等待采用渐进退避（300ms 起步，逐步增至 1s，总计约 45s），避免固定间隔在启动慢时过早放弃
    let slots = ctx.slots || ctx.get('slots');
    for (let i = 0; slots === undefined && i < 80; i++) {
      const delay = Math.min(300 + i * 20, 1000);
      // 无定时器的极简宿主里 scheduleTimeout 返回 null：不等直接重试，重试 80 次即放弃（不抛错）。
      await new Promise(function (resolve) { if (scheduleTimeout(resolve, delay) === null) resolve(); });
      slots = ctx.slots || ctx.get('slots');
    }
    if (slots === undefined) {
      console.warn('[dsh-bottom-info-bar] slots 服务 45s 内未就绪，信息栏未注册');
      return;
    }

    ctx.effect(function () {
      const disposeStyles = installStyles();
      return function () { disposeStyles(); };
    }, 'dsh-bottom-info-bar: styles');

    // 卸载时把宿主按钮的隐藏属性摘掉：插件不在了，Harness 自己的两个按钮必须恢复原样。
    ctx.effect(function () {
      return function () { clearNativePillVisibility(); };
    }, 'dsh-bottom-info-bar: native pill switches');

    // Watch late registration, removal and remounts; native buttons retain their
    // own components, settings, dialogs and injected capabilities.
    const syncNativeDock = function () {
      const pills = hasNativeDockPills(slots);
      if (nativeDockState.pills === pills) return;
      nativeDockState.pills = pills;
      nativeDockState.listeners.forEach(function (listener) { listener(pills); });
    };
    ctx.effect(function () {
      const stop = typeof slots.subscribe === 'function'
        ? slots.subscribe('conversation.composer.dock', syncNativeDock) : null;
      syncNativeDock();
      return function () {
        if (typeof stop === 'function') stop();
        nativeDockState.pills = false;
        nativeDockState.listeners.forEach(function (listener) { listener(false); });
      };
    }, 'dsh-bottom-info-bar: native statistics contract');

    // ---------- 注册：旧宿主替换 stats；新版保留原生 activity / usage ----------
    let density = 'full';
    let toggling = false; // 持久化期间禁止重复切换（只允许 full/compact 两态）
    let densityVersion = 0;
    let occupantDispose = null;
    const densityListeners = new Set();
    const densityBusyListeners = new Set();
    // Survives composer remounts, so returning to an already visited session
    // does not require even one paint of an intermediate state.
    function applyMode() {
      if (occupantDispose) { occupantDispose(); occupantDispose = null; }
      occupantDispose = slots.register(
        // 静态注册无动态沙箱的优先级自动分配：显式给低 priority（最低者渲染）以遮蔽原生 stats 栏（priority 0）
        { name: 'conversation.composer.dock', id: 'stats', priority: -1000, locale: LOCALE_NAMESPACE },
        function (slotProps) {
          return React.createElement(BottomInfoBar, Object.assign({}, slotProps, { density: density, onToggleDensity: onToggleDensity }));
        }
      );
    }

    // 不重新注册 slot：保留同一个 React 树，CSS 才能连续地收合/展开行高。
    function setDensity(next) {
      density = next;
      densityListeners.forEach(function (listener) { listener(next); });
    }

    function setDensitySaving(next) {
      toggling = next;
      densityBusyListeners.forEach(function (listener) { listener(next); });
    }

    function onToggleDensity() {
      if (toggling) return; // 切换进行中，忽略连点
      const requestVersion = ++densityVersion;
      setDensitySaving(true);
      const previous = density;
      const next = density === 'full' ? 'compact' : 'full';
      // 交互反馈不等网络；写入失败才回退，避免慢网络让点击看似没有生效。
      setDensity(next);
      rpc('setInfoDensity', { density: next }).then(function () {
        if (requestVersion === densityVersion) setDensitySaving(false);
      }).catch(function (err) {
        if (requestVersion !== densityVersion) return;
        setDensitySaving(false);
        if (density === next) setDensity(previous);
        console.error('Bottom Info Bar 切换信息密度失败', err);
      });
    }

    slots.inject('conversation.composer.dock', function () {
      applyMode();
      return function () { if (occupantDispose) occupantDispose(); };
    });

    // 插件配置页与信息栏同一 bundle/生命周期；样式在插件页打开时复用。
    ctx.effect(function () {
      return bibSetInstallStyles();
    }, 'dsh-bottom-info-bar: plugin config styles');
    // Bundle 自己的配置页，键为本 bundle 的包名。卸载时随 slots.inject 一起撤销。
    slots.inject('plugins.bundle.config', function () {
      return slots.register(
        // `plugins.bundle.config` is a keyed slot. DSH validates `key` (the
        // bundle package name), not the list-slot `id` field; using `id` makes
        // this entire web entry fail during boot.
        { name: 'plugins.bundle.config', key: 'dsh-bottom-info-bar', locale: LOCALE_NAMESPACE, label: function () { return t('meta.title'); } },
        InfoBarBundleConfig);
    });

    const initialDensityVersion = densityVersion;
    try {
      const cfg = await rpc('getConfig');
      // 用户已经作出新选择时，绝不让启动阶段的旧配置覆盖它。
      if (initialDensityVersion === densityVersion && cfg && (cfg.infoDensity === 'full' || cfg.infoDensity === 'compact') && cfg.infoDensity !== density) {
        setDensity(cfg.infoDensity);
      }
    } catch (err) { /* 默认完整 */ }

    // 字段配置与密度同型——启动拉取一次；插件页保存成功后派发 CustomEvent 即时同步；
    // load() 周期顺带校准（宿主常驻内存缓存，拉取即回）
    refreshFieldConfig();
    ctx.effect(function () {
      if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined;
      const onConfigChanged = function () { refreshFieldConfig(); };
      document.addEventListener('dsh-bib-config-changed', onConfigChanged);
      return function () { document.removeEventListener('dsh-bib-config-changed', onConfigChanged); };
    }, 'dsh-bottom-info-bar: field config sync');

    // ---------- 组件 ----------
    function BottomInfoBar(props) {
      const nativePills = useNativeDockPills();
      // 原生/会话投影（hooks 无条件调用）
      const statsProj = props.useProjection ? props.useProjection('sessionStats') : undefined;
      const usageProj = props.useProjection ? props.useProjection('tokenUsage') : undefined;
      // DSH 0.1.6-alpha.2 原生上下文圆环的同一对投影：插件接管后由这里读数。
      // 键缺席时快照是 undefined（不是缺面），因此与原生一样"没数据就不渲染"。
      const pressureProj = props.useProjection ? props.useProjection('contextPressure') : undefined;
      const breakdownProj = props.useProjection ? props.useProjection('contextBreakdown') : undefined;

      const [state, setState] = React.useState({
        loading: true, selectionKey: '', balance: null, pricing: null, usage: null, billingMode: null, sub: null, billing: null,
        errors: { balance: null, pricing: null, usage: null, billingMode: null, sub: null, billing: null },
      });
      // 版本信息由 host 在启动时从 package.json 读取；无论是否有新版，都用于服务商/模型 hover 展示。
      const [languageRevision, setLanguageRevision] = React.useState(0);
      React.useEffect(function () {
        return languageRuntime.subscribe(function () { setLanguageRevision(function (value) { return value + 1; }); });
      }, []);
      const [updateInfo, setUpdateInfo] = React.useState(null);
      const [whatsNewHiddenIds, setWhatsNewHiddenIds] = React.useState(null);
      const [now, setNow] = React.useState(Date.now());
      // This state is owned by DSH's per-session model selector, not by the
      // process-wide default for newly-created Agents.
      const [sessionModel, setSessionModel] = React.useState(null);
      const [displayDensity, setDisplayDensity] = React.useState(props.density);
      const [isDensitySaving, setIsDensitySaving] = React.useState(toggling);
      // 触屏基础适配（见模块级 touchDetailsEnabled / collectInfoBarDetails 注释）：
      // 桌面端 touchDetails=false，本组状态与面板都不参与渲染，像素零变化。
      const [touchDetails] = React.useState(touchDetailsEnabled);
      // DSH Go 三列卡门控（见模块级 dshGoCompactEnabled）：桌面/纯浏览器 false。
      const [dshGoCompact] = React.useState(dshGoCompactEnabled);
      if (typeof window !== 'undefined') { try { window.__dshGoDebug = { compact: dshGoCompact, direct: dshGoCompactEnabled(), surface: dshGoSurfaceEnabled(), touch: touchDetailsEnabled() }; } catch (e) { window.__dshGoDebug = String(e); } }
      const [detailsOpen, setDetailsOpen] = React.useState(false);
      const [detailsItems, setDetailsItems] = React.useState([]);
      const barRef = React.useRef(null);

      // 外层持有持久化后的密度；组件只订阅数值变化，避免 slot 卸载重建打断动画。
      React.useEffect(function () {
        densityListeners.add(setDisplayDensity);
        densityBusyListeners.add(setIsDensitySaving);
        // 订阅前后没有异步间隙：立即回读，避免首次 effect 建立前的更新丢失。
        setDisplayDensity(density);
        setIsDensitySaving(toggling);
        return function () {
          densityListeners.delete(setDisplayDensity);
          densityBusyListeners.delete(setIsDensitySaving);
        };
      }, []);

      // 字段配置订阅——插件页保存（CustomEvent）或周期校准更新配置时重渲染。
      // 配置本体存模块级单例，组件只记版本号；订阅建立时立即回读避免首帧用过期配置。
      // 已见配置版本：订阅回调把最新版本号写进来，值变化才重渲染 + 重跑下面的轮询 effect。
      // 相同版本号 set 进来时 React 按值比对直接 bail out；这个值只在下面轮询 effect 的
      // 依赖数组里消费，不需要额外的 void 压住未使用检查。
      const [fieldConfigTick, setFieldConfigTick] = React.useState(fieldConfigVersion);
      React.useEffect(function () {
        const listener = function () { setFieldConfigTick(fieldConfigVersion); };
        fieldConfigListeners.add(listener);
        setFieldConfigTick(fieldConfigVersion);
        return function () { fieldConfigListeners.delete(listener); };
      }, []);

      // 点按明细面板的内容取自栏内各字段的 title（与桌面 hover 同一份文案）。
      // 面板打开期间数据/字段配置/语言变化都会重取；渲染完成后读取 DOM，避免把 title 文案
      // 在渲染层再抄一份（抄一份就多一处会和真实 tooltip 漂移的来源）。
      React.useEffect(function () {
        if (!touchDetails || !detailsOpen) return undefined;
        setDetailsItems(collectInfoBarDetails(barRef.current));
        return undefined;
      }, [touchDetails, detailsOpen, state, fieldConfigTick, languageRevision]);
      // 点卡外收起（DESIGN-FINAL §3「关闭方式」）：面板与信息栏之外按下即关闭。
      React.useEffect(function () {
        if (!detailsOpen) return undefined;
        if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined;
        const onPointerDown = function (event) {
          const target = event && event.target;
          const root = barRef.current;
          if (root && target && root.contains(target)) return;
          if (target && typeof target.closest === 'function' && target.closest('.bi-go-sheet')) return;
          if (target && typeof target.closest === 'function' && target.closest('.bi-mobile-details')) return;
          setDetailsOpen(false);
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        return function () { document.removeEventListener('pointerdown', onPointerDown, true); };
      }, [detailsOpen]);
      // 触屏面板可用 Esc 收起（键盘/外接键盘场景）。
      React.useEffect(function () {
        if (!detailsOpen) return undefined;
        if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined;
        const onKeyDown = function (event) { if (event && event.key === 'Escape') setDetailsOpen(false); };
        document.addEventListener('keydown', onKeyDown);
        return function () { document.removeEventListener('keydown', onKeyDown); };
      }, [detailsOpen]);

      // 当前会话 ID 多路获取：slotProps 标准 kit → session 快照 → 运行时 sessions 服务
      // （DSH 各版本注入方式不同，任一路可用即拿到真实会话 ID，避免回退到上一会话的账）
      const propsRef = React.useRef(props);
      propsRef.current = props;
      // 完整模式的原生统计行容器（.bi-density-extra）：它的 CSS 高度由 --bi-extra-h 决定，
      // 而该变量在下面的 layout effect 里按「原生行自己的高度」实测写入。
      const extraRowRef = React.useRef(null);
      const resolveSessionId = React.useCallback(function () {
        const p = propsRef.current;
        try {
          if (p.sessionId) return p.sessionId;
          if (p.session && p.session.sessionId) return p.session.sessionId;
          const sessions = ctx.get ? ctx.get('sessions') : null;
          const cur = sessions && sessions.list && sessions.list.getSnapshot().current;
          if (cur) return cur;
        } catch (e) { /* 拿不到则返回空串，host 端对空串返回 null（显示 ¥0.000） */ }
        return '';
      }, []);
      const sessionId = resolveSessionId();

      // Subscribe to the exact store the native model seat uses.  A session
      // activation or a successful model switch publishes here immediately;
      // no polling and no host HTTP request sit on the display path.
      React.useEffect(function () {
        let stop = null;
        let active = true;
        setSessionModel(null);
        if (!sessionId) return function () {};
        try {
          let directories = null;
          try { directories = ctx.get ? ctx.get('modelDirectories') : null; } catch (err) { /* property form below */ }
          // cordis 4 的 Context 是 Proxy：读取未 provide 的属性会抛 "cannot get property
          // ... without inject"，所以属性兜底必须自带 try/catch，不能裸取（Issue #67 同类）。
          if (!directories) {
            try { directories = ctx.modelDirectories || null; } catch (err) { /* 该可选服务未提供：保持未知态 */ }
          }
          if (!directories || typeof directories.directoryFor !== 'function') {
            return function () {};
          }
          const directory = directories.directoryFor(sessionId);
          const publish = function () {
            if (!active || !directory.store || typeof directory.store.getSnapshot !== 'function') return;
            const snapshot = directory.store.getSnapshot();
            const selected = snapshot && snapshot.current;
            if (!selected || typeof selected.provider !== 'string' || typeof selected.model !== 'string'
                || selected.provider.trim().length === 0 || selected.model.trim().length === 0) {
              setSessionModel(null);
              return;
            }
            const group = Array.isArray(snapshot.groups) ? snapshot.groups.find(function (g) { return g && g.id === selected.provider; }) : null;
            const model = group && Array.isArray(group.models) ? group.models.find(function (m) { return m && m.id === selected.model; }) : null;
            const inputModalities = model && Array.isArray(model.inputModalities) ? model.inputModalities : null;
            const value = {
              sessionId: sessionId,
              provider: selected.provider,
              model: selected.model,
              providerDisplay: group && typeof group.name === 'string' ? group.name : selected.provider,
              modelDisplay: model && typeof model.name === 'string' ? model.name : selected.model,
              // 某些较新的 DSH 目录只提供身份与名称；能力字段缺失时交给 host
              // 的 resolveModelInfo 查询，不能把缺失当成“不支持图像”。
              acceptsImageInput: inputModalities === null ? null : inputModalities.indexOf('image') !== -1,
            };
            setSessionModel(value);
          };
          publish();
          // The model picker normally loads this directory for itself.  The
          // info bar must also be able to identify a fresh session on its own;
          // otherwise the first render could stay pending until the picker is opened.
          if (typeof directory.load === 'function') {
            Promise.resolve(directory.load()).then(publish, function () { /* keep pending; the next DSH update retries */ });
          }
          if (directory.store && typeof directory.store.subscribe === 'function') stop = directory.store.subscribe(publish);
        } catch (err) { /* no current directory: keep the display in the unknown state */ }
        return function () { active = false; if (typeof stop === 'function') stop(); };
      }, [sessionId]);

      // 组件生命周期 AbortSignal：卸载时中止所有在途 RPC（配合 rpc 20s 超时，双保险防旧响应写 state）
      const abortRef = React.useRef(null);
      React.useEffect(function () {
        const controller = new AbortController();
        abortRef.current = controller;
        return function () { controller.abort(); };
      }, []);

      const loadVersionRef = React.useRef(0);
      const lastSelectionKeyRef = React.useRef('');
      const activeSessionModel = sessionModel && sessionModel.sessionId === sessionId ? sessionModel : null;
      const load = React.useCallback(function (selection) {
        // 周期顺带校准字段配置（宿主内存缓存，即回；插件页变更另有 CustomEvent 即时通道）
        refreshFieldConfig();
        const requestVersion = ++loadVersionRef.current;
        const activeSelection = selection || activeSessionModel;
        const selectionArgs = activeSelection ? { selection: { provider: activeSelection.provider, model: activeSelection.model } } : {};
        const balanceArgs = activeSelection
          ? { selection: { provider: activeSelection.provider, model: activeSelection.model } }
          : {};
        // 首启和切换模型后的第一次请求强制重查，之后的 30s 轮询走缓存节奏。
        // 这样切换回一个很久没用的服务商时不会等宿主下一轮 60s 定时器。
        const selectionKey = activeSelection ? activeSelection.provider + '\u0000' + activeSelection.model : '';
        const selectionChanged = selectionKey !== lastSelectionKeyRef.current;
        lastSelectionKeyRef.current = selectionKey;
        const force = selectionChanged || Date.now() - BOOT_AT < FORCE_REFRESH_WINDOW_MS;
        if (force) { selectionArgs.force = true; }
        const signal = abortRef.current ? abortRef.current.signal : null;
        // 逐接口容错：allSettled 等全部 settle（最坏 20s 超时兜底），任一失败只降级该端点，
        // 不拖垮其他成功数据；合并逻辑在 mergeLoadResults（失败端点保留旧值 + 记录错误）
        Promise.allSettled([
          rpc('getBalanceSnapshot', Object.assign(balanceArgs, force ? { force: true } : {}), signal),
          rpc('getPricing', selectionArgs, signal),
          rpc('getUsageSummary', Object.assign({ sessionId: sessionId }, selectionArgs), signal),
          rpc('getBillingMode', selectionArgs, signal),
          rpc('getSubscriptionSnapshot', selectionArgs, signal),
          rpc('getBillingStatus', selectionArgs, signal),
        ]).then(function (results) {
          // Do not allow a late A response to overwrite newly active B.
          if ((signal && signal.aborted) || requestVersion !== loadVersionRef.current) return;
          setState(function (s) { return mergeLoadResults(s, results, selectionKey); });
        });
      }, [resolveSessionId, activeSessionModel, sessionId]);

      React.useEffect(function () {
        load();
        const id = scheduleInterval(load, 30000);
        return function () { cancelInterval(id); };
      }, [load]);

      // 切换对话 / 切回可见时立即校准字段配置（显示货币只在当前对话生效的根因）：
      // 设置是全局持久化的，但设置页保存后派发的 document 级 CustomEvent 只在同一
      // document 内有效，后台对话的栏收不到；30s 轮询在后台文档里可能被节流/冻结，
      // 切回来要等一整轮才校准。sessionId 变化与重新可见/获得焦点时各拉一次
      // （宿主常驻内存缓存，拉取即回；在途去重 + 版本守卫兜底，重复拉取不产生多余重渲染）。
      // 首挂载不重复拉：启动与 load() 首跑已经各拉过一次，ref 只记变化。
      const fieldConfigSessionRef = React.useRef(sessionId);
      React.useEffect(function () {
        if (fieldConfigSessionRef.current === sessionId) return undefined;
        fieldConfigSessionRef.current = sessionId;
        refreshFieldConfig();
        return undefined;
      }, [sessionId]);

      React.useEffect(function () {
        if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined;
        const onVisibleRefreshConfig = function () {
          if (document.visibilityState === 'visible') refreshFieldConfig();
        };
        document.addEventListener('visibilitychange', onVisibleRefreshConfig);
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('focus', onVisibleRefreshConfig);
          return function () {
            document.removeEventListener('visibilitychange', onVisibleRefreshConfig);
            window.removeEventListener('focus', onVisibleRefreshConfig);
          };
        }
        return function () { document.removeEventListener('visibilitychange', onVisibleRefreshConfig); };
      }, []);

      React.useEffect(function () {
        if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined;
        const onLedgerChanged = function () { load(activeSessionModel || undefined); };
        document.addEventListener(BIB_LEDGER_EVENT, onLedgerChanged);
        return function () { document.removeEventListener(BIB_LEDGER_EVENT, onLedgerChanged); };
      }, [load, activeSessionModel]);

      // 版本信息：打开页面读一次，之后每 60 秒、以及页面重新可见/窗口重新获得焦点时重读。
      // 这样本地副本更新完（git pull + 重建，或 dsh plugin add …@latest）之后，红色提醒会自己消失，
      // 不必等用户刷新页面或重启 dsh web —— 2026-09-24 用户报的「更新完还显示提醒」就出在这里。
      // 每次读的都是本地 host 接口，NPM 只在 host 侧按 TTL 重查，这里不轮询 NPM。
       React.useEffect(function () {
         let active = true;
         const readUpdateInfo = function () {
           rpc('getUpdateInfo').then(function (info) {
             if (active && info && typeof info.current === 'string') setUpdateInfo(info);
           }).catch(function () { /* 版本检查失败静默，不影响信息栏 */ });
         };
         readUpdateInfo();
         const timer = scheduleInterval(readUpdateInfo, UPDATE_INFO_REFRESH_MS);
         if (typeof document === 'undefined' || typeof document.addEventListener !== 'function'
             || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
           return function () { active = false; cancelInterval(timer); };
         }
         const onVisible = function () {
           if (document.visibilityState === 'visible') readUpdateInfo();
         };
         document.addEventListener('visibilitychange', onVisible);
         window.addEventListener('focus', onVisible);
         return function () {
           active = false;
           cancelInterval(timer);
           document.removeEventListener('visibilitychange', onVisible);
           window.removeEventListener('focus', onVisible);
         };
       }, []);

      // 会话统计变化（回复中 turns/steps/tokens 增长，回复完成时停止）→ 防抖后即时刷新花费，
      // 不等下一个 30s 轮询：用户回复一结束即可看到真实金额
      React.useEffect(function () {
        if (!statsProj) return undefined;
        const timer = scheduleTimeout(load, 800);
        return function () { cancelTimeout(timer); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [load,
        statsProj && statsProj.turns,
        statsProj && statsProj.steps,
        statsProj && statsProj.decodeTokens,
      ]);

      React.useEffect(function () {
        function needsTick() {
          return fieldVisible('mainTime') || fieldVisible('worldTime') || fieldVisible('countdown') || fieldVisible('resetCountdown');
        }
        if (!needsTick()) return undefined;
        let id = null;
        function start() {
          if (id !== null) return;
          id = scheduleInterval(function () { setNow(Date.now()); }, 1000);
        }
        function stop() {
          if (id !== null) { cancelInterval(id); id = null; }
        }
        start();
        if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') {
          return function () { stop(); };
        }
        function onVisibility() {
          if (document.hidden) stop();
          else if (needsTick()) start();
        }
        document.addEventListener('visibilitychange', onVisibility);
        const cfgListener = function () {
          if (needsTick()) start();
          else stop();
        };
        fieldConfigListeners.add(cfgListener);
        return function () {
          stop();
          document.removeEventListener('visibilitychange', onVisibility);
          fieldConfigListeners.delete(cfgListener);
        };
      }, [fieldConfigTick]);

      // While background RPCs catch up, render the newly activated session's
      // model and suppress details from the prior session rather than showing
      // a convincing but wrong provider/model combination.
      const waitForSessionModel = !!sessionId && !activeSessionModel;
      const activeSelectionKey = activeSessionModel ? activeSessionModel.provider + '\u0000' + activeSessionModel.model : '';
      // A new session/model is published before its six RPC responses return.
      // Mask every selection-scoped payload during that gap so the old account
      // can never appear beside the new provider/model, even for one render.
      const stateMatchesActiveSelection = !activeSessionModel || state.selectionKey === activeSelectionKey;
      const renderedState = stateMatchesActiveSelection ? state : {
        loading: true,
        selectionKey: activeSelectionKey,
        balance: null,
        pricing: null,
        usage: null,
        billingMode: null,
        sub: null,
        billing: null,
        errors: { balance: null, pricing: null, usage: null, billingMode: null, sub: null, billing: null },
      };
      const visiblePricing = activeSessionModel && (!state.pricing
        || state.pricing.provider !== activeSessionModel.provider || state.pricing.model !== activeSessionModel.model)
        ? { provider: activeSessionModel.provider, model: activeSessionModel.model, providerDisplay: activeSessionModel.providerDisplay, modelDisplay: activeSessionModel.modelDisplay, mode: 'unknown', acceptsImageInput: activeSessionModel.acceptsImageInput }
        : (waitForSessionModel ? null : state.pricing);
      const visibleBillingMode = activeSessionModel && (!state.billingMode
        || state.billingMode.provider !== activeSessionModel.provider || state.billingMode.model !== activeSessionModel.model)
        ? { provider: activeSessionModel.provider, model: activeSessionModel.model, mode: providerListHas(BILLING_PROVIDERS, activeSessionModel.provider) ? 'billing' : (providerListHas(SUBSCRIPTION_PROVIDERS, activeSessionModel.provider) ? 'subscription' : 'balance') }
        : (waitForSessionModel ? null : state.billingMode);
      // ---- 与原生一致格式工具（走模块级 contextTokenText，K/M 经字典，可随宿主语言切换） ----
      function formatTokens(n) {
        return contextTokenText(n);
      }
      function formatDuration(ms) {
        const s = ms / 1e3;
        if (s < 60) return Math.round(s * 10) / 10 + 's';
        const whole = Math.round(s);
        const sec = whole % 60;
        return Math.floor(whole / 60) + 'm' + pad2(sec) + 's';
      }
      function formatTps(tps) {
        const clamped = Math.max(0, tps);
        return clamped >= 10 ? String(Math.round(clamped)) : String(Math.round(clamped * 10) / 10);
      }
      function billedInput(usage) {
        return (usage.uncachedInputTokens || 0) + (usage.cacheReadTokens || 0) + (usage.cacheWriteTokens || 0);
      }
      function fmt(n, digits) {
        if (n == null || isNaN(n)) return '—';
        return n.toFixed(digits == null ? 2 : digits);
      }
      function fmtCountdown(ms) {
        if (ms == null || ms <= 0) return '00:00';
        const totalSec = Math.floor(ms / 1000);
        const h = Math.floor(totalSec / 3600);
        const m = Math.floor((totalSec % 3600) / 60);
        const s = totalSec % 60;
        return h > 0 ? h + 'h' + pad2(m) + 'm' : pad2(m) + ':' + pad2(s);
      }
      // 订阅窗口重置时刻（本地时区，hover 浮窗用）
      function formatDateTime(ms) {
        const d = new Date(ms);
        return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
      }
      // 订阅窗口重置倒计时（天级格式）：≥1 天 → '1d 21h'；≥1 小时 → '3h 12m'；<1 小时 → '12:34'
      function fmtResetCountdown(ms) {
        if (ms == null || ms <= 0) return '00:00';
        const totalSec = Math.floor(ms / 1000);
        const d = Math.floor(totalSec / 86400);
        const h = Math.floor((totalSec % 86400) / 3600);
        const m = Math.floor((totalSec % 3600) / 60);
        if (d > 0) return d + 'd ' + h + 'h';
        if (h > 0) return h + 'h ' + pad2(m) + 'm';
        return pad2(m) + ':' + pad2(totalSec % 60);
      }

      // 订阅窗口剩余百分比（剩余 = 100 - 已用；钳制 ≥0 防接口异常值）
      function remainingPercent(w) {
        return Math.max(0, 100 - w.usedPercent);
      }
      // 订阅窗口紧凑行标签（5小时 → '5h'，周 → '周'，月 → '月'）；hover 明细仍用完整标签
      function quotaWindowLabel(window) {
        const meta = windowMeta(window.key);
        return meta ? t(meta.labelKey) : window.label;
      }
      function compactWindowLabel(key) {
        const meta = windowMeta(key);
        if (meta && meta.short) return meta.short;
        if (meta) return t(meta.labelKey);
        return t('ui.window');
      }
      // v1.16 订阅窗口百分比方向：remaining（默认）= 显示剩余；used = 显示已用（= 100 - 剩余，钳制 [0,100]）。
      // 只改「显示哪个数」，不改告警语义——告警始终等价于「剩余 ≤ 20%」。
      function quotaWindowPercent(w, mode) {
        if (mode !== 'used') return remainingPercent(w);
        const remaining = remainingPercent(w);
        return Number.isFinite(remaining) ? Math.max(0, Math.min(100, 100 - remaining)) : 0;
      }
      // 窗口明细（hover）文案：方向决定键名，两边参数名严格一致（label/value/usedPercent），
      // value 恒为剩余、usedPercent 恒为已用，避免两个方向下含义漂移。
      function quotaWindowDetail(w, mode) {
        return mode === 'used'
          ? t('ui.windowUsedRemaining', { label: quotaWindowLabel(w), value: remainingPercent(w), usedPercent: w.usedPercent })
          : t('ui.windowRemainingUsed', { label: quotaWindowLabel(w), value: remainingPercent(w), usedPercent: w.usedPercent });
      }

      // 数字统一加粗（仅数字本身）
      function num(t, extraClass) {
        return React.createElement('b', { className: 'bi-num' + (extraClass ? ' ' + extraClass : '') }, String(t));
      }

      // 统一数值语法：标签保持常规，数值与紧随的单位/货币符号作为一个加粗的数据令牌。
      function metric(label, value, extraClass) {
        return React.createElement('span', { className: 'bi-metric', 'data-metric-text': label + ' ' + value },
          React.createElement('span', { className: 'bi-metric-label' }, label),
          React.createElement('span', { className: 'bi-metric-data' }, num(value, extraClass)));
      }

      // 仅在 DSH 模型目录明确声明 inputModalities 包含 image 时，将“完整模型名 视觉”合并为一个椭圆。
      function modelLabelWithCapability(pr, modelLabel) {
        if (pr && pr.acceptsImageInput === null) {
          return React.createElement('span', {
            className: 'bi-model-capability-pending bi-model-name',
            title: t('ui.modelCapabilityPending')
          }, modelLabel);
        }
        if (!pr || pr.acceptsImageInput !== true) return React.createElement('span', { className: 'bi-model-name' }, modelLabel);
        return React.createElement('span', { className: 'bi-vision', title: t('ui.supportsImageInput') },
          React.createElement('span', { className: 'bi-vision-model' }, modelLabel),
          React.createElement('span', { className: 'bi-vision-kind' }, t('ui.vision')));
      }

      function modelSeparator() {
        return React.createElement('span', { className: 'bi-model-dot', 'aria-hidden': 'true' }, '·');
      }

      function modelDetail(pr, modelName) {
        return React.createElement('span', { className: 'bi-model-detail' },
          modelSeparator(), modelLabelWithCapability(pr, modelName));
      }

      // 参考图的视觉标签将服务商显示在椭圆外；仅移除重复的服务商前缀，不截断真实模型名。
      function modelLabelWithoutProvider(modelLabel, providerLabel) {
        if (modelLabel.toLowerCase().indexOf(providerLabel.toLowerCase()) !== 0) return modelLabel;
        const suffix = modelLabel.slice(providerLabel.length);
        // 只有目录以分隔符明确写成“服务商 + 模型”时才去重；例如 OpenAICode 不是 OpenAI 的重复前缀。
        if (!/^[\s·._/-]+/.test(suffix)) return modelLabel;
        return suffix.replace(/^[\s·._/-]+/, '') || modelLabel;
      }

      // 服务商 + 具体模型（两种模式共用；纯显示，不拦截点击——点击冒泡到整条信息栏触发密度切换；hover 展示定价模式）
      // 模型目录名可能重复服务商前缀（如 DeepSeek V4 Flash）；始终拆分为“DeepSeek · V4 Flash”，
      // 既保留服务商信息，也不让模型名重复前缀。
      function providerGroup() {
        const pr = visiblePricing;
        const provLabel = (pr && pr.providerDisplay) ? pr.providerDisplay : t('ui.unknown');
        const modelLabel = (pr && pr.modelDisplay) ? pr.modelDisplay
          : (pr && pr.model ? pr.model : t('ui.unknownModel'));
        const modelName = modelLabelWithoutProvider(modelLabel, provLabel);
        const versionLine = updateInfo && typeof updateInfo.current === 'string'
          ? t('ui.pluginVersion', { current: updateInfo.current }) : '';
        const provTitle = t('ui.provider', { provLabel: provLabel, modelLabel: modelLabel })
          + (pr && pr.mode === 'peak-valley' ? t('ui.pricingPeakOffPeakBeijing')
            : (pr && pr.mode === 'flat' ? t('ui.pricingFixed') : t('ui.pricingNotListedUsingDefaults')))
          + versionLine;
        return React.createElement('span', { key: 'prov', className: 'bi-model-group', title: provTitle },
          React.createElement('b', { className: 'bi-model-provider' }, provLabel),
          modelDetail(pr, modelName));
      }

      // 订阅服务名（订阅制模式下"服务商"指订阅服务本身，不是模型厂商）
      // Codex 与 ChatGPT 已合并：实际 provider openai-codex / chatgpt 均显示 ChatGPT；codex 保持 Codex
      // v1.6 T7：新增 zai/zai-coding-cn → '智谱'；v1.7：小米 Token Plan → '小米 MiMo'
      function subscriptionServiceName(provider) {
        if (provider === 'chatgpt' || provider === 'openai-codex' || provider === 'chatgpt-siwc') return 'ChatGPT';
        if (provider === 'codex') return 'Codex';
        if (provider === 'opencode-go' || provider === 'opencode' || provider === 'dsh-opencode-go') return 'OpenCode Go';
        if (provider === 'zai' || provider === 'zai-coding-cn') return t('ui.zhipu');
        if (provider === 'xiaomi-token-plan-cn' || provider === 'xiaomi-token-plan-sgp' || provider === 'xiaomi-token-plan-ams') return t('ui.xiaomiMiMo');
        // v1.16：MiniMax Token Plan（minimax = Global / minimax-cn = CN）；品牌名不翻译，走字典键保持一致来源
        if (provider === 'minimax' || provider === 'minimax-cn') return t('ui.minimax');
        if (provider === 'command' || provider === 'command-code') return t('ui.commandCode');
        // v1.22：阿里 Token Plan（中国站/国际站）与 Kimi For Coding
        if (provider === 'qwen-token-plan' || provider === 'qwen-token-plan-cn' || provider === 'qwen-token-plan-individual' || provider === 'qwen-token-plan-individual-cn') return t('ui.qwenTokenPlan');
        if (provider === 'kimi-coding') return t('ui.kimiCoding');
        if (provider === 'openkodo') return 'OpenKodo';
        if (provider === 'volcengine-ark' || provider === 'ark-agent-plan' || provider === 'ark-coding-plan') return 'Volcengine Ark';
        if (provider === 'clinebot' || provider === 'clinepass' || provider === 'cline-pass') return 'ClinePass';
        if (provider === 'tokenhub-plan' || provider === 'tencent-tokenplan' || provider === 'tencent-token-plan') return 'Tencent Token Plan';
        if (provider === 'stepfun-plan' || provider === 'step-plan' || provider === 'stepfun-plan-intl') return 'StepFun Step Plan';
        if (provider === 'qwen-token-plan-team' || provider === 'qwen-token-plan-team-cn') return t('ui.qwenTokenPlan');
        if (provider === 'zenmux') return 'ZenMux';
        if (provider === 'nanogpt') return 'NanoGPT';
        if (provider === 'synthetic') return 'Synthetic';
        if (provider === 'ollama-cloud' || provider === 'ollama') return 'Ollama Cloud';
        if (provider === 'new-api' || provider === 'one-api' || provider === 'sub2api' || provider === 'packycode' || provider === 'packyapi' || provider === 'anyrouter' || provider === 'agentrouter' || provider === 'custom-gateway') return 'New API / Sub2API';
        if (provider === 'vercel-ai-gateway') return 'Vercel AI Gateway';
        if (provider === 'fireworks-nexus' || provider === 'nexus') return 'Fireworks Nexus';
        if (provider === 'mistral') return 'Mistral Vibe';
        if (provider === 'github-copilot') return 'GitHub Copilot';
        if (provider === 'v0') return 'v0';
        if (provider === 'qoder') return 'Qoder';
        if (provider === 'qoder-cn') return 'Qoder CN';
        return t('ui.subscription');
      }

      // 账单型服务名（v1.7：云账单 provider 显示品牌名，未知保持兜底）
      function billingServiceName(provider) {
        if (provider === 'together') return 'Together';
        if (provider === 'fireworks') return 'Fireworks';
        if (provider === 'amazon-bedrock') return 'AWS Bedrock';
        if (provider === 'cloudflare-ai-gateway' || provider === 'cloudflare-workers-ai') return 'Cloudflare';
        if (provider === 'huggingface') return 'Hugging Face';
        if (provider === 'openai') return 'OpenAI';
        if (provider === 'anthropic') return 'Anthropic';
        if (provider === 'xai') return 'xAI';
        if (provider === 'baseten') return 'Baseten';
        if (provider === 'qiniu') return 'Qiniu';
        return t('ui.cloudBilling');
      }

      // 本地时区 YYYY-MM-DD（订阅到期日）
      function formatDate(ms) {
        if (ms == null || isNaN(ms)) return '—';
        const d = new Date(ms);
        return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
      }

      // 订阅制模型组：订阅服务名 · 具体模型（如 `OpenCode Go · V4 Flash`、`ChatGPT · GPT 5.6 Codex`）
      // 模型位永远显示模型。2026-09-26 修正了 v1.7 FR-8 留下的一个错位：当年只要 id_token 里有
      // 已识别的套餐档位，模型位就被档位顶掉（`ChatGPT · Plus`）—— 于是用户换了模型，信息栏
      // 纹丝不动，看起来像「不显示模型」。档位不是模型，两件事不共用同一个位置；
      // 档位继续留在 hover 里（planLine）。用户报的就是这一条。
      function subscriptionProviderGroup() {
        const pr = visiblePricing;
        const serviceName = subscriptionServiceName(visibleBillingMode && visibleBillingMode.provider);
        const subSnapshot = renderedState.sub;
        const modelLabel = (pr && pr.modelDisplay) ? pr.modelDisplay
          : (pr && pr.model ? pr.model : t('ui.unknownModel'));
        const modelName = modelLabelWithoutProvider(modelLabel, serviceName);
        const versionLine = updateInfo && typeof updateInfo.current === 'string'
          ? t('ui.pluginVersion', { current: updateInfo.current }) : '';
        const planLine = subSnapshot && subSnapshot.plan ? t('ui.plan', { plan: hostText(subSnapshot.plan) }) : '';
        const expiryLine = subSnapshot && subSnapshot.expiryAt ? t('ui.expiresLocalTime', { value: formatDate(subSnapshot.expiryAt) }) : '';
        const title = t('ui.subscriptionServiceModel', { serviceName: serviceName, rawModelLabel: modelLabel, planLine: planLine, expiryLine: expiryLine, versionLine: versionLine });
        return React.createElement('span', { key: 'subprov', className: 'bi-model-group', title: title },
          React.createElement('b', { className: 'bi-model-provider' }, serviceName),
          modelDetail(pr, modelName),
        );
      }

      // 字段包装：带 data-field 与（可选）颜色变量的容器 span，供 CSS 按字段着色（未自定义时变量不存在，零回归）
      function fieldSpan(id, key, children) {
        return React.createElement('span', { key: key, 'data-field': id, style: fieldStyle(id) }, children);
      }

      // 自定义文本：默认位于服务商/模型左侧；为空时不渲染（开关可保持开启，空白无占位）
      function pushCustomText(groups) {
        if (!fieldVisible('customText')) return;
        const txt = fieldConfig.customText;
        if (typeof txt !== 'string' || txt.trim().length === 0) return;
        const title = txt.trim();
        groups.push(fieldSpan('customText', 'ct', React.createElement('span', { title: title }, title)));
      }
      // 时间：主/世界各自独立时区，显示统一用通用格式
      function pushTimeGroups(groups) {
        const zones = fieldConfig.timeZones;
        if (fieldVisible('mainTime')) {
          const txt = formatClock(now, zones && zones.main);
          if (txt) {
            const zoneLabel = zones && zones.main ? zones.main : '';
            groups.push(fieldSpan('mainTime', 'mt', React.createElement('span', { title: zoneLabel ? (t('ui.mainTime') + ' (' + zoneLabel + ')') : t('ui.mainTime') }, metric(t('ui.mainTime'), txt))));
          }
        }
        if (fieldVisible('worldTime')) {
          const txt = formatClock(now, zones && zones.world);
          if (txt) {
            const zoneLabel = zones && zones.world ? zones.world : '';
            groups.push(fieldSpan('worldTime', 'wt', React.createElement('span', { title: zoneLabel ? (t('ui.worldTime') + ' (' + zoneLabel + ')') : t('ui.worldTime') }, metric(t('ui.worldTime'), txt))));
          }
        }
      }

      // 主行开头的「身份区」：自定义文字 → 服务锚点 → 主/世界时间。三种计费形态完全同型，
      // 共用这一个入口 —— 以前三处各抄一遍，还各带一个 `if (full)` 门控，同一个 bug 抄了三遍。
      // 门控只有「锚点字段是否存在」一条；自定义文字与时间各自在自己的函数里判开关，与模式无关。
      function pushIdentityGroups(groups, anchorId, buildAnchor) {
        pushCustomText(groups);
        if (fieldVisible(anchorId)) {
          groups.push(React.cloneElement(buildAnchor(), { 'data-field': anchorId, style: fieldStyle(anchorId) }));
        }
        pushTimeGroups(groups);
      }

      // 「需要你去设置里做点什么」这一类提示：API Key 未配置、内置账号未登录。
      // 两者共用 noKeyHint 这个配置引导槽位，但文案按 error.code 选 —— 靠 kind 猜会把
      // 「账号没登录」说成「未配置 API_KEY」，那是错误的指引。
      function configHintFor(error) {
        if (!error) return null;
        if (error.code === 'balance.account-signed-out') {
          return { title: t('ui.accountSignedOutHow'), text: t('ui.accountSignedOut') };
        }
        if (error.kind !== 'no-key') return null;
        // 凭据名优先取宿主给的结构化 params（跨语言稳定），旧快照才退回从文案里剥前缀。
        const credName = (error.params && error.params.credential)
          ? String(error.params.credential)
          : (error.message ? String(hostText(error.message)).replace(/(?:未配置 |Not configured: )/, '') : 'API_KEY');
        if (error.params && error.params.setup === 'plugin') {
          const keys = Array.isArray(error.params.credentialKeys) ? error.params.credentialKeys : [];
          const credential = keys.length > 0 ? keys.map(function (k) { return t(k); }).join(' / ') : credName;
          const serviceName = (renderedState.balance && renderedState.balance.displayName) || credName;
          return {
            title: t('ui.quotaCredentialSetupTitle', { serviceName: serviceName, credential: credential }),
            text: t('ui.quotaCredentialSetupText', { serviceName: serviceName, credential: credential }),
          };
        }
        return {
          title: t('ui.notConfiguredConfigureItIn', { credName: credName }),
          text: t('ui.notConfiguredSettingsModels', { credName: credName }),
        };
      }

      // ---- 余额制模式（v1.0.0 现状，完全不动）：服务商+模型 → 余额 → 时段 → 倒计时 → 本会话花费 ----
      // v1.9.0 PR2：每个渲染片段按设置过滤（fieldVisible）；隐藏不占位，组间分隔符由组装层自动收合
      function pushBalanceGroups(groups, trailingErrorGroups) {
        const bal = renderedState.balance;
        const errors = renderedState.errors || {};
        if (bal && bal.selectionPending) return;
        const alertActive = !!(bal && bal.alert && bal.alert.active);
        const configHint = configHintFor(bal && bal.error);
        pushIdentityGroups(groups, 'anchorGroup', providerGroup);

        // v1.6 T7：未适配账户渲染"未适配"弱提示
        if (bal && bal.unmapped) {
          trailingErrorGroups.push(fieldSpan('unmapped', 'unmapped',
            React.createElement('span', { className: 'bi-muted', title: t('ui.balanceLookupIsNotYet') }, t('ui.notSupported'))));
        }
        // 已纳入兼容性基线、但服务商没有公开的账户余额/配额接口：保留服务商、模型和
        // 本地 token 账本，不把“没有公开接口”误说成“插件未适配”。
        else if (bal && bal.accountDataUnavailable) {
          trailingErrorGroups.push(fieldSpan('unmapped', 'account-data-unavailable',
            React.createElement('span', { className: 'bi-muted', title: t('ui.accountDataUnavailableDetail') }, t('ui.accountDataUnavailable'))));
        }
        // 配置引导（未配置 API Key / 内置账号未登录）：与数据展示互斥，占 noKeyHint 槽位
        else if (configHint) {
          trailingErrorGroups.push(fieldSpan('noKeyHint', 'nokey',
            React.createElement('span', { className: 'bi-err', title: configHint.title }, configHint.text)));
        } else if (bal && bal.data) {
          // 显示货币：余额块与本会话花费走同一套 displayMoneyParts 落屏换算（余额是
          // 最后一个原生币种直出的金额点）；'auto' 下与今天逐字一致（千分位除外，
          // 与会话花费一致），换算过的金额带 ~。
          const unitBalance = typeof bal.data.unit === 'string' && bal.data.unit.length > 0;
          const balParts = unitBalance ? { symbol: '', text: fmt(bal.data.total, 2) + ' ' + bal.data.unit } : displayMoneyParts(bal.currency, bal.data.total, null);
          const symbol = balParts.symbol;
          const balTitle = unitBalance ? balParts.text : t('ui.balance', { symbol: symbol, value: balParts.text });
          // 悬停明细：赠金为正时在总计下面补「充值余额 / 赠金余额」两行（2026-10-07 拍板）。
          // 原生 title 里的换行符由浏览器渲染成多行；不展开时与老版本逐字一致。
          // 明细行与总计用同一换算口径，避免总计已换算、明细仍是原生币种。
          const balHoverTitle = balanceHoverLines(balTitle, bal.data, symbol, t, function (n) {
            return displayMoneyParts(bal.currency, n, null).text;
          }).join('\n');
          if (fieldVisible('balance')) {
            groups.push(fieldSpan('balance', 'bal', React.createElement('span', { title: balHoverTitle },
              metric(t('ui.balance.pushBalanceGroups'), symbol + balParts.text, alertActive ? 'bi-alert-num' : ''),
              alertActive ? React.createElement('span', { className: 'bi-low-status' }, t('ui.low')) : null,
            )));
          }
          // host 快照失败（bal.error）或本次 RPC 失败（errors.balance）→ 均保留旧数据 + 降级标记
          if (bal.error || errors.balance) {
            trailingErrorGroups.push(fieldSpan('balanceError', 'balerr',
              React.createElement('span', { className: 'bi-stale', title: t('ui.balanceIsTemporarilyUnavailableShowing') }, t('ui.refreshFailed'))));
          }
        } else if (bal && bal.error) {
          trailingErrorGroups.push(fieldSpan('balanceError', 'berr',
            React.createElement('span', { className: 'bi-err', title: t('ui.couldNotLoadBalanceCheck') }, t('ui.balanceUnavailable'))));
        } else if (errors.balance) {
          // 本次 RPC 失败且无旧数据：只降级余额块，其余端点数据照常渲染
          trailingErrorGroups.push(fieldSpan('balanceError', 'berr',
            React.createElement('span', { className: 'bi-err', title: t('ui.couldNotLoadBalanceCheck') }, t('ui.balanceUnavailable'))));
        }

        // 时段：仅峰谷价服务商显示"高峰价/空闲价"（flat/unknown 服务商不显示；hover 展示具体价格）
        const pr = visiblePricing;
        if (pr && pr.mode === 'peak-valley' && fieldVisible('period')) {
          const peakNow = pr.period === 'peak';
          const p = pr.prices || {};
          const periodTitle = t('ui.beijingTime') + (peakNow ? t('ui.peakPrice') : t('ui.offPeakPrice')) + t('ui.input') + (p.inputCacheMiss != null ? p.inputCacheMiss : '?')
            + t('ui.mCachedInput') + (p.inputCacheHit != null ? p.inputCacheHit : '?')
            + t('ui.mOutput') + (p.output != null ? p.output : '?') + '/M';
          groups.push(fieldSpan('period', 'period', React.createElement('span', { className: peakNow ? 'bi-peak' : 'bi-offpeak', title: periodTitle },
            peakNow ? t('ui.peakPrice') : t('ui.offPeakPrice'))));
        }

        // 倒计时：仅峰谷价服务商显示"距高峰/距空闲"（hover 展示下次切换时刻；数字加粗）
        if (pr && pr.mode === 'peak-valley' && pr.nextSwitch && fieldVisible('countdown')) {
          const peakNow = pr.period === 'peak';
          const countdownTitle = t('ui.beijingTimeSwitchesTo', { atLabel: pr.nextSwitch.atLabel }) + (peakNow ? t('ui.offPeakPrice') : t('ui.peakPrice')) + t('ui.sentenceEnd');
          groups.push(fieldSpan('countdown', 'countdown', React.createElement('span', { title: countdownTitle },
            metric(t('ui.until') + (peakNow ? t('ui.offPeak') : t('ui.peak')), fmtCountdown(pr.nextSwitch.at - now)))));
        }

        // 本会话花费（公共小部件 pushSessionCost：只显示钱；hover 显示 今天/近一月/全部）
        // 始终显示：新会话/对话刚开始尚无记账时显示 ¥0.000，hover 仍可查看持久化的 今天/近一月/全部
        pushSessionCost(groups, trailingErrorGroups, !!(bal && bal.currency === 'USD'));
      }

      // 本会话花费块（余额制 与 订阅·充值余额 形态共用的小部件）：
      // 只显示钱；hover 浮窗显示 含子代理说明 + 今天 / 近一月 / 全部；金额数字加粗。
      // usdSymbol：账户币种为美元时，hover 汇总行用 $ 前缀（本会话单值仍按其真实计价币种）
      function pushSessionCost(groups, trailingErrorGroups, usdSymbol) {
        const usg = renderedState.usage;
        // 汇总币种以宿主给的 spendCurrency 为准（与今天/全部花费同源）；老宿主没有该字段时沿用调用方推断
        if (usg && (usg.spendCurrency === 'USD' || usg.spendCurrency === 'CNY')) usdSymbol = usg.spendCurrency === 'USD';
        const errs = renderedState.errors || {};
        if (usg) {
          // 隐藏不占位（错误提示属于独立字段 usageError，两支互斥不受影响）
          if (fieldVisible('sessionCost')) {
            const cs = usg.currentSession;
            const costCNY = cs && cs.costs && cs.costs.CNY != null ? cs.costs.CNY : null;
            const costUSD = cs && cs.costs && cs.costs.USD != null ? cs.costs.USD : null;
            // 显示货币（issue #317）：原生币种仍按今天的规则取（会话取 CNY 优先、汇总行
            // 取账户币种），只在落屏时按 displayCurrency 换算；'auto' 下与今天逐字一致。
            const costNative = costCNY != null ? 'CNY' : 'USD';
            const hoverNative = usdSymbol ? 'USD' : 'CNY';
            const costParts = displayMoneyParts(costNative, costCNY != null ? costCNY : costUSD, 3);
            const symbol = displayMoneyParts(hoverNative, 0, 3).symbol;
            const priced = costCNY != null || costUSD != null;
            const unpricedRecords = cs && cs.unpricedRecords ? cs.unpricedRecords : 0;
            // 有 token 但一条都没定价 → 绝不用 ¥0.000 冒充“没有花费”（审计 2026-10-05）：
            // 未收录模型只记账、不猜价，界面必须直说“暂不可计算”；部分未计价则前缀 ≈。
            const hasTokens = !!(cs && cs.tokens > 0);
            const costTxt = priced
              ? (unpricedRecords > 0 ? '≈' : '') + costParts.symbol + costParts.text
              : (hasTokens ? symbol + '—' : symbol + (0).toFixed(3));
            const today = usg.todaySpend != null ? t('ui.today', { symbol: symbol, value: displayMoneyParts(hoverNative, usg.todaySpend, 3).text }) : '';
            const month = usg.last30dSpend != null ? t('ui.lastDays', { symbol: symbol, value: displayMoneyParts(hoverNative, usg.last30dSpend, 3).text }) : '';
            const total = usg.totalSpend != null ? t('ui.allTime', { symbol: symbol, value: displayMoneyParts(hoverNative, usg.totalSpend, 3).text }) : '';
            const detail = [today, month, total].filter(function (s) { return s.length > 0; }).join(' · ');
            const costTitle = [t('ui.sessionIncludingSubagents', { costTxt: costTxt, value: detail ? '\n' + detail : '' })];
            if (!priced && hasTokens) costTitle.push(t('ui.pricingNotListedUsingDefaults'));
            else if (priced && unpricedRecords > 0) costTitle.push(t('ui.spendPartlyUnpriced'));
            // Issue #245：账本从插件开始运行时才有记录，装插件之前跑掉的调用不在里面。
            // 标签保持「本会话」不动，只在 tooltip 里如实写出统计起点；宿主没给出起点时
            // 一个字都不编（旧宿主 / 本会话尚无记账都走这条空路径）。
            if (cs && cs.sinceTs) costTitle.push(t('ui.sessionCostSince', { time: formatDateTime(cs.sinceTs) }));
            groups.push(fieldSpan('sessionCost', 'convo', React.createElement('span', {
              title: costTitle.join('\n') },
              metric(t('ui.session'), costTxt))));
          }
          // 今天花费（issue #341）：桌面主行紧跟「会话」右侧；与 sessionCost 同一入口，
          // 订阅·充值余额形态同样受益（共用 pushSessionCost）；Go 宽屏增量列不受影响。
          // 数值取 usage.todaySpend（与悬停「今天」同源：当前服务商账户＋币种、北京时间当天、
          // 含子代理）；null / 非有限数不渲染、不占位；今天尚未花费时显示 ¥0.000
          // （与新会话 ¥0.000 同一口径）。显示货币换算与「会话」一致：与悬停「今天」行
          // 同取 hoverNative（usdSymbol ? 'USD' : 'CNY'），主行与悬停两个数永远相同。
          // 注意：hoverNative 只在上面的 sessionCost 分支内声明，这里按同一规则现算，
          // 不能直接引用（sessionCost 关掉时上面整个分支不执行）。
          if (fieldVisible('todaySpend') && usg.todaySpend != null && isFinite(usg.todaySpend)) {
            const todayNative = usdSymbol ? 'USD' : 'CNY';
            const todayParts = displayMoneyParts(todayNative, usg.todaySpend, 3);
            // 标签用短式「今天」（与「本会话」平行；设置页与 Go 增量列用长式
            // field.todaySpend.label「今天花费」）。ui.today 是「今天 {symbol}{value}」的
            // 整句模板，沿用 Go 明细行同一招取裸标签。
            const todayLabel = t('ui.today', { symbol: '¥', value: '' }).replace(/\s*¥?\s*$/, '').trim();
            groups.push(fieldSpan('todaySpend', 'today', React.createElement('span', {
              title: t('field.todaySpend.note') },
              metric(todayLabel, todayParts.symbol + todayParts.text))));
          }
        } else if (errs.usage) {
          trailingErrorGroups.push(fieldSpan('usageError', 'usageerr',
            React.createElement('span', { className: 'bi-err', title: t('ui.spendIsTemporarilyUnavailableChat') }, t('ui.spendUnavailable'))));
        }
      }

      // ---- 订阅制模式（互斥替换余额制版）：
      //      套餐额度型：订阅服务+模型 → 三窗口额度 → 距重置倒计时（余额/时段/花费/token 不显示）
      //      充值余额型（如智谱按量账户，windows 空且有 sub.balance）：服务商+模型 → 余额 → 本会话花费 ----
       function subscriptionFailureHint(error, source) {
         const kind = error && error.kind;
         const serviceName = subscriptionServiceName(source);
         const message = errorText(error);
         // Issue #274：宿主 appAuth 通道（DSH Go / 安卓 App）的错误自带完整指引（例如「到 DSH App
         // 的账号页授权 ChatGPT」），且已按用户语言本地化。通用兜底文案会把这条最有用的原因盖掉，
         // 而手机上没有 hover，只能靠这个 title 说清为什么刷新失败（点按展开由移动适配面板负责）。
         if (error && typeof error.code === 'string' && error.code.indexOf('subscription.app-auth-') === 0) return message;
         // HTTP 状态优先取宿主给的 params（结构化、跨语言稳定），退回从文案里解析（旧快照）。
         const statusMatch = message.match(/HTTP (\d{3})/);
         const status = error && error.params && error.params.status != null ? String(error.params.status) : (statusMatch ? statusMatch[1] : '');
         if (kind === 'no-key') return t('ui.noSignInCredentialsFound', { serviceName: serviceName });
         // v1.22：账号能登录但读不到订阅（阿里 Token Plan 之类 AK/SK 场景）——给准确提示，不说“暂时不可用”
         if (kind === 'no-subscription') return t('ui.noSubscriptionFound', { serviceName: serviceName });
         if (kind === 'auth' || status === '401') return t('ui.credentialsHaveExpiredPleaseReauthorize', { serviceName: serviceName });
         if (status === '403') return t('ui.deniedAccessReauthorizeOrTry', { serviceName: serviceName });
         if (status === '429') return t('ui.rateLimitReachedPleaseTry', { serviceName: serviceName });
         if (kind === 'timeout' || /timeout|timed out|abort/i.test(message)) return t('ui.timedOutCheckYourConnection', { serviceName: serviceName });
         if (kind === 'parse') return t('ui.returnedAnUnrecognizedResponsePlease', { serviceName: serviceName });
          return t('ui.isTemporarilyUnavailableCheckYour', { serviceName: serviceName });
      }

      // 订阅制「配置引导」（2026-11-12）：凭据缺失（kind:'no-key'）时不再只给悬停提示。
      // host 按目录注入 error.params.setup：'plugin' = 该服务商需要插件设置页专属凭据
      // （阿里 AK/SK、MiniMax Subscription Key 等），凭据名以字典键列表下发、在此翻译；
      // 'models' 或缺参 → 返回 null，保持原有"刷新失败"降级，不改变既有行为。
      function subscriptionSetupHint(error) {
        if (!error || error.kind !== 'no-key') return null;
        const params = error.params || {};
        if (params.setup !== 'plugin') return null;
        const keys = Array.isArray(params.credentialKeys) ? params.credentialKeys.filter(function (k) { return typeof k === 'string' && k.length > 0; }) : [];
        const serviceName = subscriptionServiceName(visibleBillingMode && visibleBillingMode.provider);
        const credential = keys.length > 0 ? keys.map(function (k) { return t(k); }).join(' / ') : serviceName;
        return {
          title: t('ui.quotaCredentialSetupTitle', { serviceName: serviceName, credential: credential }),
          text: t('ui.quotaCredentialSetupText', { serviceName: serviceName, credential: credential }),
        };
      }

      function pushSubscriptionGroups(groups, trailingErrorGroups) {
        pushIdentityGroups(groups, 'subServiceGroup', subscriptionProviderGroup);
        const sub = renderedState.sub;
        const errors = renderedState.errors || {};
        // v1.7 FR-8：JWT 订阅卡——真实套餐到期日（纯本地解码；无登录态/解析失败不显示此处）
        if (sub && sub.planType && sub.expiryAt && fieldVisible('expiry')) {
          groups.push(fieldSpan('expiry', 'subexp', React.createElement('span', { title: t('ui.subscriptionExpiresLocalTime', { value: formatDate(sub.expiryAt) }) },
            metric(t('ui.expires'), formatDate(sub.expiryAt)))));
        }
        if (!sub) {
          if (errors.sub) {
            // 本次 RPC 失败且无旧数据：显示失败信息而非永久"加载中…"
            trailingErrorGroups.push(fieldSpan('refreshFailure', 'suberr',
              React.createElement('span', { className: 'bi-stale', title: subscriptionFailureHint({ kind: 'exception', message: String(errors.sub) }, visibleBillingMode && visibleBillingMode.provider) }, t('ui.refreshFailed'))));
          }
          return;
        }
        const rawWindows = Array.isArray(sub.windows) ? sub.windows : [];
        // v1.9.0 PR2：逐窗口显隐过滤（5h/周/月各自独立开关），后续优先窗口/重置倒计时都基于过滤后的集合
        const windows = rawWindows.filter(function (w) {
          return w && typeof w.usedPercent === 'number' && windowFieldVisible(w.key);
        });
        const hasData = windows.length > 0;
        // 错误分支：无旧数据时给出明确引导 / 错误文案；有旧数据时走下方渲染并附"刷新失败"标记。
        // no-key（无令牌/缺 access_token）与 auth（令牌失效 401）→ 统一"未绑定/重新绑定"引导——
        // 令牌由独立插件 dsh-chatgpt-sub 维护，本插件只读令牌显示额度，不自行绑定/续期
        if (sub.error && !hasData) {
          // 凭据缺失（host 按目录注入 params.setup）→ 与余额制同款的配置引导占 noKeyHint 槽位：
          // 需要插件页专属凭据的服务商（阿里 AK/SK、MiniMax Subscription Key 等）直接给出路径，
          // 不再只留一个悬停才看得见的"刷新失败"。
          const setupHint = subscriptionSetupHint(sub.error);
          if (setupHint) {
            trailingErrorGroups.push(fieldSpan('noKeyHint', 'nokey',
              React.createElement('span', { className: 'bi-err', title: setupHint.title }, setupHint.text)));
            return;
          }
          // 其余 no-key（Codex 令牌缺失 / 需在 DSH 设置 → 模型 配置推理 Key 的服务商）：
          // 失败原因不能只放进 title —— 触屏宿主（DSH Go）没有悬停，用户只会看到裸"刷新失败"
          // 而无法自助（Issue #274：已授权 ChatGPT 却只显示刷新失败）。可见文本直接给
          // 「未找到登录凭证」引导（原悬停文案提升为可见），完整说明保留在 title。
          if (sub.error.kind === 'no-key') {
            const noKeySource = sub.source || (visibleBillingMode && visibleBillingMode.provider);
            trailingErrorGroups.push(fieldSpan('noKeyHint', 'nokey',
              React.createElement('span', { className: 'bi-err', title: subscriptionFailureHint(sub.error, noKeySource) },
                t('ui.noSignInCredentialsFound', { serviceName: subscriptionServiceName(noKeySource) }))));
            return;
          }
          trailingErrorGroups.push(fieldSpan('refreshFailure', 'substale',
            React.createElement('span', { className: 'bi-stale', title: subscriptionFailureHint(sub.error, sub.source || (visibleBillingMode && visibleBillingMode.provider)) }, t('ui.refreshFailed'))));
          return;
        }
        // v1.8：充值余额模式——无额度窗口但有 balance 字段（如智谱普通 API 余额用户）
        // 显示"余额 ¥XX.XX"，与 Coding Plan 额度窗口互斥
        if (!hasData && typeof sub.balance === 'number' && isFinite(sub.balance)) {
          const isCreditsBalance = sub.balanceUnit === 'credits';
          // 显示货币：积分余额不是钱，只格式化数字、不带币种符号；金额余额按
          // 快照自带币种（智谱 CNY / Vercel USD，未带时回退历史 CNY），
          // 与主余额块同一套 displayMoneyParts 落屏换算。
          const subBalCurrency = sub.balanceCurrency || 'CNY';
          const subBalParts = isCreditsBalance ? null : displayMoneyParts(subBalCurrency, sub.balance, null);
          const balanceValue = isCreditsBalance ? fmt(sub.balance, 2) : subBalParts.symbol + subBalParts.text;
          const isTokenPassBalance = typeof sub.prepaidBalance === 'number' && isFinite(sub.prepaidBalance);
          if (fieldVisible('subBalance')) {
            const titleLines = [t('ui.subscriptionSource', { value: subscriptionServiceName(visibleBillingMode && visibleBillingMode.provider) }) + (hostText(sub.plan) || (isCreditsBalance ? t('ui.commandCode') : t('ui.prepaidBalance'))) + ')',
              isCreditsBalance ? t('ui.availableCredits', { value: balanceValue })
                : (isTokenPassBalance ? t('ui.tokenPassRemaining', { value: balanceValue }) : t('ui.availableBalance', { balTxt: balanceValue }))];
            if (isTokenPassBalance) {
              const prepaidParts = displayMoneyParts(subBalCurrency, sub.prepaidBalance, null);
              titleLines.push(t('ui.availableBalance', { balTxt: prepaidParts.symbol + prepaidParts.text }));
            }
            if (sub.balanceResetsAt) {
              titleLines.push(t('ui.resetsResetsIn', { value: formatDateTime(sub.balanceResetsAt), value2: fmtResetCountdown(sub.balanceResetsAt - now) }).replace(/^\s*·\s*/, ''));
            }
            groups.push(fieldSpan('subBalance', 'subbal', React.createElement('span', { title: titleLines.join('\n') },
              metric(isCreditsBalance || isTokenPassBalance ? t('ui.remainingCredits') : t('ui.availableBalanceLabel'), balanceValue))));
          }
          // 充值余额用户按量付费，花销与余额同等重要 → 追加公共花费块（含子代理聚合）
          if (!isCreditsBalance) pushSessionCost(groups, trailingErrorGroups, subBalCurrency === 'USD');
          // host 快照失败（sub.error）或本次 RPC 失败（errors.sub）→ 保留旧数据 + 降级标记
          if ((sub.error || errors.sub)) {
            trailingErrorGroups.push(fieldSpan('refreshFailure', 'substale',
              React.createElement('span', { className: 'bi-stale', title: subscriptionFailureHint(sub.error || { kind: 'exception', message: String(errors.sub || '') }, sub.source || (visibleBillingMode && visibleBillingMode.provider)) }, t('ui.refreshFailed'))));
          }
          return;
        }
        // 窗口缺失（如 Codex 无 5 小时窗口）→ 跳过窗口组，不占位、不报错
        if (hasData) {
          // 重置倒计时挂在哪个窗口上？取"时间最短且有重置时刻"的那个（刷新最快，用户最需关注）：
          // 优先级：5小时 > 周 > 月（按窗口时长排序，而非已用百分比）。
          // 窗口组本身按各自的开关全部列出（见下），倒计时只可能挂一个窗口，故单独挑一个。
          const byPriority = function (a, b) {
            const ma = windowMeta(a.key);
            const mb = windowMeta(b.key);
            return (ma ? ma.priority : 99) - (mb ? mb.priority : 99);
          };
          const windowsWithReset = windows.filter(function (w) { return w.resetsAt; });
          // 有重置时刻的窗口优先（倒计时才有意义）；全都没有时退回按时长取最短窗口 ——
          // 否则 resetsAt 缺失会让整组额度静默丢失倒计时（接口不返回 nextResetTime 时）
          const resetWindow = (windowsWithReset.length > 0 ? windowsWithReset : windows)
            .slice().sort(byPriority)[0] || null;

          // 窗口组：开着的窗口全部列出，简洁模式与完整模式一致（2026-09-26 用户拍板：模式不参与字段显隐）
          const visible = windows;

          // 预警触发条件：已用 ≥80%（= 剩余 ≤20%）→ 鲜红色文字；正常额度使用中性文字。
          // 该判定与 quotaDisplayMode 无关（used 模式下即「已用 ≥ 80%」），两种方向语义严格等价。
          const LOW_QUOTA_PERCENT = 20;
          // v1.16 显示方向：remaining（默认，= 历史行为）/ used；缺字段或非法值在读取时已归一。
          const windowMode = activeQuotaDisplayMode();
          const titleLines = [t('ui.subscriptionSource.titleLines', { value: subscriptionServiceName(visibleBillingMode && visibleBillingMode.provider) }) + (sub.plan ? ' (' + hostText(sub.plan) + ')' : '')]
            .concat(sub.balanceUnit === 'credits' && typeof sub.balance === 'number' && isFinite(sub.balance)
              ? [t('ui.availableCredits', { value: fmt(sub.balance, 2) })] : [])
            .concat(typeof sub.prepaidBalance === 'number' && isFinite(sub.prepaidBalance) && typeof sub.balance === 'number' && isFinite(sub.balance)
              ? [t('ui.tokenPassRemaining', { value: (function () { const p = displayMoneyParts(sub.balanceCurrency || 'USD', sub.balance, null); return p.symbol + p.text; })() }),
                t('ui.availableBalance', { balTxt: (function () { const p = displayMoneyParts(sub.balanceCurrency || 'USD', sub.prepaidBalance, null); return p.symbol + p.text; })() })] : [])
            .concat(windows.map(function (w) {
              return quotaWindowDetail(w, windowMode)
                + (w.resetsAt ? t('ui.resetsResetsIn', { value: formatDateTime(w.resetsAt), value2: fmtResetCountdown(w.resetsAt - now) }) : '');
            }));
          const winNodes = [];
          for (let i = 0; i < visible.length; i++) {
            const w = visible[i];
            if (i > 0) winNodes.push(' · ');
            const remaining = remainingPercent(w);
            const numberClass = remaining <= LOW_QUOTA_PERCENT ? 'bi-quota-low' : '';
            // 每个窗口独立 data-field（subWindow5h/Week/Month），色变量按字段注入；「低」字标签保留
            winNodes.push(fieldSpan((windowMeta(w.key) || {}).field || 'subWindow5h', 'w' + i,
              metric(compactWindowLabel(w.key), quotaWindowPercent(w, windowMode) + '%', numberClass)));
            if (remaining <= LOW_QUOTA_PERCENT) winNodes.push(React.createElement('span', { key: 'low' + i, className: 'bi-low-status' }, t('ui.low')));
          }
          // 全部窗口被隐藏（或紧凑模式无候选）→ 整组不推送，分隔符由组装层正确收合
          if (winNodes.length > 0) {
            groups.push(React.createElement('span', { key: 'subwin', title: titleLines.join('\n') }, ...winNodes));
          }
          // host 快照失败（sub.error）或本次 RPC 失败（errors.sub）→ 均保留旧数据 + 降级标记
          if ((sub.error || errors.sub)) {
            trailingErrorGroups.push(fieldSpan('refreshFailure', 'substale',
              React.createElement('span', { className: 'bi-stale', title: subscriptionFailureHint(sub.error || { kind: 'exception', message: String(errors.sub || '') }, sub.source || (visibleBillingMode && visibleBillingMode.provider)) }, t('ui.refreshFailed'))));
          }
          // 距重置倒计时（挂在上面挑出的那个窗口上，与它显示的额度匹配）
          if (resetWindow && resetWindow.resetsAt && fieldVisible('resetCountdown')) {
            const cdTitle = windowMode === 'used'
              ? t('ui.windowUsedRemainingResets', { label: quotaWindowLabel(resetWindow), value: remainingPercent(resetWindow), usedPercent: resetWindow.usedPercent, value4: formatDateTime(resetWindow.resetsAt) })
              : t('ui.windowRemainingUsedResets', { label: quotaWindowLabel(resetWindow), value: remainingPercent(resetWindow), usedPercent: resetWindow.usedPercent, value4: formatDateTime(resetWindow.resetsAt) });
            groups.push(fieldSpan('resetCountdown', 'subcd', React.createElement('span', { title: cdTitle },
              metric(t('ui.resetsIn'), fmtResetCountdown(resetWindow.resetsAt - now)))));
          }
        }
      }

      // ---- v1.7 账单型模式（FR-10~13/FR-14，互斥第三态）：
      //      账单服务+模型 → 本月真实花费 →（预算%）→（免费额度+重置倒计时）；余额/额度/本会话花费均不显示 ----
      function billingFailureHint(error, provider) {
        const serviceName = billingServiceName(provider);
        const message = errorText(error);
        const statusMatch = message.match(/HTTP (\d{3})/);
        const status = error && error.params && error.params.status != null ? String(error.params.status) : (statusMatch ? statusMatch[1] : '');
        if (error && error.kind === 'no-key') return t('ui.notConfigured') + message.replace(/(?:未配置 |Not configured: )/, '') + t('ui.configureItInSettingsModels');
        if (status === '403' || /缺少 .*权限|lack .*permission/.test(message)) return t('ui.deniedAccessTheTokenMay', { serviceName: serviceName });
        if (error && error.kind === 'parse') return t('ui.returnedAnUnrecognizedResponsePlease', { serviceName: serviceName });
        if (/timeout|timed out|abort/i.test(message)) return t('ui.timedOutCheckYourConnection', { serviceName: serviceName });
        return t('ui.billingIsTemporarilyUnavailableCheck', { serviceName: serviceName });
      }

      // 账单制「配置引导」：与订阅制同一套 host 注入参数（params.setup / credentialKeys），
      // 只有需要插件页专属凭据的账单源（OpenAI Admin Key）才有；其余仍走原"刷新失败"降级。
      function billingSetupHint(error) {
        if (!error || error.kind !== 'no-key') return null;
        const params = error.params || {};
        if (params.setup !== 'plugin') return null;
        const keys = Array.isArray(params.credentialKeys) ? params.credentialKeys.filter(function (k) { return typeof k === 'string' && k.length > 0; }) : [];
        const serviceName = billingServiceName(visibleBillingMode && visibleBillingMode.provider);
        const credential = keys.length > 0 ? keys.map(function (k) { return t(k); }).join(' / ') : serviceName;
        return {
          title: t('ui.billingCredentialSetupTitle', { serviceName: serviceName, credential: credential }),
          text: t('ui.billingCredentialSetupText', { serviceName: serviceName, credential: credential }),
        };
      }

      function pushBillingGroups(groups, trailingErrorGroups) {
        pushIdentityGroups(groups, 'billingServiceGroup', billingProviderGroup);
        const bill = renderedState.billing;
        const errors = renderedState.errors || {};
        if (!bill) {
          if (errors.billing) {
            trailingErrorGroups.push(fieldSpan('refreshFailure', 'billerr',
              React.createElement('span', { className: 'bi-stale', title: billingFailureHint({ kind: 'exception', message: String(errors.billing) }, visibleBillingMode && visibleBillingMode.provider) }, t('ui.refreshFailed'))));
          }
          return;
        }
        const d = bill.data;
        const hasSpend = !!(d && (d.currentPeriodSpend != null || d.usage != null));
        if (bill.error && !hasSpend) {
          const setupHint = billingSetupHint(bill.error);
          if (setupHint) {
            trailingErrorGroups.push(fieldSpan('noKeyHint', 'nokey',
              React.createElement('span', { className: 'bi-err', title: setupHint.title }, setupHint.text)));
            return;
          }
          trailingErrorGroups.push(fieldSpan('refreshFailure', 'billstale',
            React.createElement('span', { className: 'bi-stale', title: billingFailureHint(bill.error, bill.type || (visibleBillingMode && visibleBillingMode.provider)) }, t('ui.refreshFailed'))));
          return;
        }
        if (hasSpend) {
          // 显示货币（issue #317）：原生币种 = 账单接口给的 d.currency，落屏时换算。
          const spendParts = d.currentPeriodSpend != null ? displayMoneyParts(d.currency, d.currentPeriodSpend, 2) : null;
          const symbol = spendParts ? spendParts.symbol : (d.currency === 'CNY' ? '¥' : '$');
          const titleLines = [t('ui.billingSource', { value: billingServiceName(visibleBillingMode && visibleBillingMode.provider) })]
            .concat(d.note ? [hostText(d.note)] : [])
            .concat(d.currentPeriodSpend != null ? [t('ui.thisMonthSSpend', { symbol: symbol, value: spendParts.text })] : [])
            .concat(d.budgetPercent != null ? [t('ui.budgetUsed', { value: fmt(d.budgetPercent, 0) })] : [])
            .concat(typeof d.prepaidBalance === 'number' ? [t('ui.billingPrepaidBalance', { value: displayMoneyParts(d.currency, d.prepaidBalance, 2).symbol + displayMoneyParts(d.currency, d.prepaidBalance, 2).text })] : [])
            .concat(d.freeRemaining != null ? [t('ui.dailyFreeQuotaRemaining', { value: fmt(d.freeRemaining, 0) })] : []);
          // v1.9.0 PR2：本月/预算/免费额度三片段各自显隐，分隔符只在可见片段之间
          const nodes = [];
          if (d.currentPeriodSpend != null && fieldVisible('billingSpend')) {
            nodes.push(fieldSpan('billingSpend', 'billspend', metric(t('ui.thisMonth'), spendParts.symbol + spendParts.text)));
          } else if (d.usage != null && fieldVisible('billingSpend')) {
            nodes.push(fieldSpan('billingSpend', 'billspend', metric(t('ui.thisMonthSUsage'), fmt(d.usage, 2) + (d.usageUnit ? ' ' + d.usageUnit : ''))));
          }
          if (d.budgetPercent != null && fieldVisible('budget')) {
            if (nodes.length > 0) nodes.push(' · ');
            nodes.push(fieldSpan('budget', 'billbudget', metric(t('ui.budget'), fmt(d.budgetPercent, 0) + '%')));
          }
          // 免费额度仅当接口显式给出（freeRemaining/resetsAt 同时存在）才显示，绝不编造
          if (d.freeRemaining != null && d.resetsAt && fieldVisible('freeQuota')) {
            if (nodes.length > 0) nodes.push(' · ');
            nodes.push(fieldSpan('freeQuota', 'billfree', metric(t('ui.free'), t('ui.resetsIn.pushBillingGroups', { value: fmt(d.freeRemaining, 0), value2: fmtResetCountdown(d.resetsAt - now) }))));
          }
          if (nodes.length > 0) {
            groups.push(React.createElement('span', { key: 'bill', title: titleLines.join('\n') }, ...nodes));
          }
          if ((bill.error || errors.billing)) {
            trailingErrorGroups.push(fieldSpan('refreshFailure', 'billstale',
              React.createElement('span', { className: 'bi-stale', title: billingFailureHint(bill.error || { kind: 'exception', message: String(errors.billing || '') }, bill.type || (visibleBillingMode && visibleBillingMode.provider)) }, t('ui.refreshFailed'))));
          }
        }
      }

      // 账单型模型组：账单服务名 · 具体模型（如 `AWS Bedrock · Claude`）
      function billingProviderGroup() {
        const pr = visiblePricing;
        const serviceName = billingServiceName(visibleBillingMode && visibleBillingMode.provider);
        const modelLabel = (pr && pr.modelDisplay) ? pr.modelDisplay
          : (pr && pr.model ? pr.model : t('ui.unknownModel'));
        const modelName = modelLabelWithoutProvider(modelLabel, serviceName);
        const versionLine = updateInfo && typeof updateInfo.current === 'string'
          ? t('ui.pluginVersion', { current: updateInfo.current }) : '';
        const title = t('ui.billingServiceModel', { serviceName: serviceName, modelLabel: modelLabel, versionLine: versionLine });
        return React.createElement('span', { key: 'billprov', className: 'bi-model-group', title: title },
          React.createElement('b', { className: 'bi-model-provider' }, serviceName),
          modelDetail(pr, modelName),
        );
      }

      const groups = [];
      // 报错不打断主要信息的阅读顺序：统一延后到整行最右侧。
      const trailingErrorGroups = [];
      // 两态严格判定：density 只能是 'full' 或 'compact'（host 校验 + 本地防抖保证）。
      // 注意：这个变量唯一的语义是「原生统计行是否参与」——它的全部读取点只有下面构造 row1 之后的
      // nativeRowShown 与 aria（pressed / 无障碍说明）。字段显隐一律不读它，读它就是设计被破坏
      // （见 constants.js 的「显示模型」；tests/test-density-toggle.cjs 有硬断言）。
      const full = displayDensity === 'full';
      // 模式互斥：订阅制渲染订阅版 row2，账单制渲染账单版 row2，余额制渲染 v1.0.0 现状——三态绝不叠加（FR-14）
      const isSub = !!(visibleBillingMode && visibleBillingMode.mode === 'subscription');
      const isBilling = !!(visibleBillingMode && visibleBillingMode.mode === 'billing');
      const selectionPending = waitForSessionModel || !visibleBillingMode || visibleBillingMode.mode === 'unknown';
      // Never paint a loading placeholder.  Before the active session's model
      // is available, leave this compact row empty rather than briefly showing
      // either a generic loading label or data from the previous session.
      if (selectionPending) {
        // Intentionally empty: session model publish fills the row immediately.
      } else if (isBilling) {
        pushBillingGroups(groups, trailingErrorGroups);
      } else if (isSub) {
        pushSubscriptionGroups(groups, trailingErrorGroups);
      } else {
        pushBalanceGroups(groups, trailingErrorGroups);
      }

      // ---- DSH Go 信息栏三列卡（DESIGN-FINAL §3/§4/§5）----
      // 只在 DSH Go 表面（网页版/整页岛，dshGoCompact）下替换整行；尺寸差异交给 CSS 断点，不要求触屏。
      // 数据只读 renderedState / fieldVisible，不新增 RPC；字段开关仍是唯一显隐来源。
      const goErrors = renderedState.errors || {};
      const goPending = waitForSessionModel || (renderedState.loading === true && !renderedState.billingMode);
      const goUnknownMode = !visibleBillingMode || visibleBillingMode.mode === 'unknown';
      const goContextInfo = fieldVisible('contextUsage') ? contextOccupancy(pressureProj) : null;
      const goWindowMode = activeQuotaDisplayMode();
      const goLanguage = languageRuntime && typeof languageRuntime.locale === 'function' ? languageRuntime.locale() : 'zh';
      const goNarrow = (function () { try { return typeof window !== 'undefined' && window && typeof window.innerWidth === 'number' && window.innerWidth <= 360; } catch (err) { return false; } })();
      const goUnit = function (key) { return t(key); };
      const goMoneyFull = function (currency, value) {
        const parts = displayMoneyParts(currency, value, null);
        return parts.symbol + parts.text;
      };
      const goMoneyCompact = function (currency, value) {
        const converted = convertDisplayMoney(currency, value);
        const meta = (typeof DISPLAY_CURRENCY_META === 'object' && DISPLAY_CURRENCY_META !== null)
          ? DISPLAY_CURRENCY_META : {};
        const m = meta[converted.currency] || { symbol: converted.currency === 'USD' ? '$' : '¥', decimals: 2 };
        const symbol = (converted.converted ? '~' : '') + m.symbol;
        const n = converted.value;
        const abs = Math.abs(n);
        const cjk = goLanguage === 'zh' || goLanguage === 'zh-hant' || goLanguage === 'ja' || goLanguage === 'ko';
        let scaled = abs;
        let unit = '';
        if (cjk) {
          if (abs >= 1e8) { scaled = abs / 1e8; unit = goUnit('number.compactYi'); }
          else if (abs >= 1e4) { scaled = abs / 1e4; unit = goUnit('number.compactWan'); }
        } else if (abs >= 1e9) { scaled = abs / 1e9; unit = goUnit('number.compactB'); }
        else if (abs >= 1e6) { scaled = abs / 1e6; unit = goUnit('number.compactM'); }
        else if (abs >= 1e3) { scaled = abs / 1e3; unit = goUnit('number.compactK'); }
        if (unit === '') return goMoneyFull(currency, value);
        const digits = Math.min(scaled >= 100 ? 0 : (scaled >= 10 ? 1 : 2), m.decimals);
        const text = scaled.toFixed(digits).replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1');
        return symbol + (n < 0 ? '-' : '') + text + unit;
      };
      // 金额：≤360 用紧凑单位；窄屏 >8 / 宽屏 >10 字符降一档字号（不截断）；面板永远精确值。
      const goMoneySlot = function (currency, value) {
        if (goNarrow) { const compact = goMoneyCompact(currency, value); return { text: compact, shrink: compact.length > 8 }; }
        const full = goMoneyFull(currency, value);
        return { text: full, shrink: full.length > 10 };
      };
      const goPercent = function (value) {
        const n = typeof value === 'number' && isFinite(value) ? value : 0;
        return Math.max(0, Math.min(100, Math.round(n))) + '%';
      };
      const goWindows = (function () {
        if (!isSub || !renderedState.sub || !Array.isArray(renderedState.sub.windows)) return [];
        return renderedState.sub.windows.filter(function (w) {
          return w && typeof w.usedPercent === 'number' && windowFieldVisible(w.key);
        }).slice().sort(function (a, b) {
          const ma = windowMeta(a.key);
          const mb = windowMeta(b.key);
          return (ma ? ma.priority : 99) - (mb ? mb.priority : 99);
        });
      })();
      const goSlots = [];
      const goPushMoney = function (key, caption, currency, value) {
        const money = goMoneySlot(currency, value);
        goSlots.push({ key: key, caption: caption, value: money.text, shrink: money.shrink });
      };
      // 选列按计费方案智能适配（2026-11-13 用户拍板）：订阅制主列铺额度窗口（5h/周/月），
      // 不把「本会话花了多少钱」这种按量概念摆给订阅用户；按量/账单制才用钱列。
      // 上下文环 / 输出速率作补充列；每列仍受设置页同一套显隐开关约束（可自定义）。
      const goCtxSlot = function () {
        if (!fieldVisible('contextUsage')) return null;
        if (goContextInfo !== null) return { key: 'ctx', caption: t('field.contextUsage.label'), percent: goContextInfo.percent };
        return { key: 'ctx', caption: t('field.contextUsage.label'), value: '—' };
      };
      const goSpeedSlot = function () {
        if (statsProj && fieldVisible('outputSpeed') && statsProj.decodeMs > 0) {
          return { key: 'speed', caption: t('field.outputSpeed.label'), value: formatTps(statsProj.decodeTokens / (statsProj.decodeMs / 1e3)) + ' tok/s' };
        }
        return null;
      };
      if (goPending) {
        // 加载骨架：三列都先给 caption + 占位条（DESIGN-FINAL §5）。
        goSlots.push({ key: 'account', caption: t('ui.balance.pushBalanceGroups'), loading: true });
        goSlots.push({ key: 'cost', caption: t('ui.session'), loading: true });
        goSlots.push({ key: 'ctx', caption: t('field.contextUsage.label'), loading: true });
      } else if (isSub) {
        // 订阅：额度窗口按优先级铺主列；满 3 个时上下文环降为宽屏增量列，不足时环补主列。
        const winSlots = goWindows.map(function (w) {
          return { key: 'quota-' + w.key, caption: compactWindowLabel(w.key), value: goPercent(quotaWindowPercent(w, goWindowMode)), low: remainingPercent(w) <= 20 };
        });
        if (winSlots.length > 0) {
          winSlots.forEach(function (s) { goSlots.push(s); });
        } else {
          const sub = renderedState.sub;
          if (sub && typeof sub.balance === 'number' && fieldVisible('subBalance')) goPushMoney('subbal', typeof sub.prepaidBalance === 'number' ? t('ui.remainingCredits') : t('ui.availableBalanceLabel'), sub.balanceCurrency || 'CNY', sub.balance);
          else if (sub && sub.plan) goSlots.push({ key: 'plan', caption: t('ui.account'), value: hostText(sub.plan) });
          else if (sub && sub.error && subscriptionSetupHint(sub.error)) goSlots.push({ key: 'setup', caption: t('ui.account'), value: t('ui.credentialNotConfigured') });
          else goSlots.push({ key: 'unbound', caption: t('ui.account'), value: t('ui.accountSignedOut') });
        }
        const speed = goSpeedSlot();
        if (speed) { speed.extra = winSlots.length >= 3 ? 2 : 1; goSlots.push(speed); }
        const ctxSlot = goCtxSlot();
        if (ctxSlot) { if (winSlots.length >= 3) ctxSlot.extra = 1; goSlots.push(ctxSlot); }
      } else {
        // 按量/账单/未知：账户位 + 本会话 + 上下文；宽屏递进补今天/近30天/速率（插在环前）。
        if (isBilling) {
          // 本月花费列受设置页 billingSpend 开关约束（与桌面 pushBillingGroups 同一套显隐）。
          if (fieldVisible('billingSpend')) {
            const bill = renderedState.billing;
            const d = bill && bill.data;
            if (d && d.currentPeriodSpend != null) goPushMoney('bill', t('ui.thisMonth'), d.currency, d.currentPeriodSpend);
            else if (d && d.usage != null) goSlots.push({ key: 'bill', caption: t('ui.thisMonthSUsage'), value: String(d.usage) + (d.usageUnit ? ' ' + d.usageUnit : '') });
            else goSlots.push({ key: 'bill', caption: t('ui.thisMonth'), value: '—' });
          }
        } else {
          const bal = renderedState.balance;
          if (bal && bal.data && fieldVisible('balance')) {
            if (typeof bal.data.unit === 'string' && bal.data.unit) goSlots.push({ key: 'balance', caption: t('ui.balance.pushBalanceGroups'), value: fmt(bal.data.total, 2) + ' ' + bal.data.unit });
            else goPushMoney('balance', t('ui.balance.pushBalanceGroups'), bal.currency, bal.data.total);
            if (bal.alert && bal.alert.active) goSlots[goSlots.length - 1].low = true;
          } else if (bal && bal.error) {
            goSlots.push({ key: 'unbound', caption: t('ui.account'), value: t('ui.accountSignedOut') });
          } else if (goErrors.balance) {
            goSlots.push({ key: 'error', caption: t('ui.account'), value: '—' });
          } else if (goUnknownMode) {
            const pr = visiblePricing;
            goSlots.push({ key: 'model', caption: t('ui.unknown'), value: pr ? (pr.modelDisplay || pr.model || '—') : '—' });
          } else if (fieldVisible('balance')) {
            goSlots.push({ key: 'account', caption: t('ui.account'), value: '—' });
          }
        }
        // 本会话花费（无价格表退化 token；无数据则隐藏该列，宽度让给其余列）
        if (fieldVisible('sessionCost')) {
          const usg = renderedState.usage;
          const cs = usg && usg.currentSession;
          const costCNY = cs && cs.costs && cs.costs.CNY != null ? cs.costs.CNY : null;
          const costUSD = cs && cs.costs && cs.costs.USD != null ? cs.costs.USD : null;
          if (costCNY != null || costUSD != null) {
            goPushMoney('cost', t('ui.session'), costCNY != null ? 'CNY' : 'USD', costCNY != null ? costCNY : costUSD);
          } else if (cs && cs.tokens > 0) {
            goSlots.push({ key: 'cost', caption: t('ui.session'), value: formatTokens(cs.tokens) + ' tok' });
          } else if (usg || goErrors.usage) {
            goSlots.push({ key: 'cost', caption: t('ui.session'), value: '—' });
          }
        }
        const ctxSlot = goCtxSlot();
        if (ctxSlot) goSlots.push(ctxSlot);
        // 宽屏增量列：今天 → 近 30 天 → 输出速率；data-extra 档位显隐由 CSS 断点决定，
        // 手机档不占位；上下文环始终最后（圆环贴右），增量插在它前面。
        if (renderedState.usage && (fieldVisible('todaySpend') || fieldVisible('last30dSpend'))) {
          const goUsage = renderedState.usage;
          const goInsertExtra = function (slot) {
            const ctxAt = goSlots.findIndex(function (s) { return s.key === 'ctx'; });
            if (ctxAt >= 0) goSlots.splice(ctxAt, 0, slot);
            else goSlots.push(slot);
          };
          const extraSlot = function (key, caption, value, tier) {
            if (value == null || !isFinite(value)) return;
            const money = goMoneySlot(goUsage.spendCurrency === 'USD' ? 'USD' : 'CNY', value);
            goInsertExtra({ key: key, caption: caption, value: money.text, shrink: money.shrink, extra: tier });
          };
          extraSlot('today', t('field.todaySpend.label'), fieldVisible('todaySpend') ? goUsage.todaySpend : null, 1);
          extraSlot('month', t('field.last30dSpend.label'), fieldVisible('last30dSpend') ? goUsage.last30dSpend : null, 2);
          const speed = goSpeedSlot();
          if (speed) { speed.extra = 3; goInsertExtra(speed); }
        }
      }
      const useGoCard = dshGoCompact && goSlots.length > 0;

      // ---- 展开面板数据（DESIGN-FINAL §3/§5；无分割线：行间 2px、分组 16）----
      const goSheetSections = [];
      const goSection = function (label, rows) {
        const list = rows.filter(function (row) { return row && row.v != null && String(row.v).length > 0; });
        if (list.length > 0) goSheetSections.push({ label: label, rows: list });
      };
      if (useGoCard) {
        const accountRows = [];
        const pr = visiblePricing;
        if (pr) {
          const modelText = [pr.providerDisplay, pr.modelDisplay || pr.model].filter(Boolean).join(' · ');
          if (modelText) accountRows.push({ k: t('section.identity.label'), v: modelText });
        }
        if (isSub) {
          const sub = renderedState.sub;
          if (sub && sub.plan) accountRows.push({ k: t('ui.subscription'), v: hostText(sub.plan) });
          if (sub && sub.expiryAt) accountRows.push({ k: t('ui.expires'), v: formatDate(sub.expiryAt) });
          if (sub && typeof sub.balance === 'number' && sub.balanceUnit !== 'credits') accountRows.push({ k: typeof sub.prepaidBalance === 'number' ? t('ui.remainingCredits') : t('ui.availableBalanceLabel'), v: goMoneyFull(sub.balanceCurrency || 'CNY', sub.balance) });
          if (sub && typeof sub.prepaidBalance === 'number' && isFinite(sub.prepaidBalance)) accountRows.push({ k: t('ui.availableBalanceLabel'), v: goMoneyFull(sub.balanceCurrency || 'USD', sub.prepaidBalance) });
        } else if (isBilling) {
          const bill = renderedState.billing;
          const d = bill && bill.data;
          if (d && d.currentPeriodSpend != null) accountRows.push({ k: t('ui.thisMonth'), v: goMoneyFull(d.currency, d.currentPeriodSpend) });
          if (d && d.budgetPercent != null) accountRows.push({ k: t('ui.budget'), v: Math.round(d.budgetPercent) + '%' });
          if (d && d.freeRemaining != null) accountRows.push({ k: t('ui.free'), v: String(d.freeRemaining) });
        } else {
          const bal = renderedState.balance;
          if (bal && bal.data) {
            const granted = typeof bal.data.granted === 'number' && isFinite(bal.data.granted) ? bal.data.granted : 0;
            const toppedUp = typeof bal.data.toppedUp === 'number' && isFinite(bal.data.toppedUp) ? bal.data.toppedUp : 0;
            // 显示货币（issue #317）：余额明细的符号与数字由 displayMoneyParts 分离提供；
            // 旧写法 goMoneyFull(...).slice(1) 假定符号 1 字符，HK$ / ~ 会把它弄坏。
            const upParts = displayMoneyParts(bal.currency, toppedUp, null);
            const grParts = displayMoneyParts(bal.currency, granted, null);
            accountRows.push({
              k: t('ui.balance.pushBalanceGroups'),
              v: goMoneyFull(bal.currency, bal.data.total),
              small: granted > 0 ? t('ui.balanceDetailToppedUp', { symbol: upParts.symbol, value: upParts.text }) + ' · ' + t('ui.balanceDetailGranted', { symbol: grParts.symbol, value: grParts.text }) : null,
            });
          }
        }
        if (goPending) accountRows.push({ k: t('ui.loadingInfoBarSettings'), v: '' });
        goSection(t('ui.account'), accountRows);
        if (!goPending && !isSub && !isBilling && renderedState.balance && renderedState.balance.error) {
          const hint = configHintFor(renderedState.balance.error);
          if (hint) goSection(t('ui.account'), [{ k: t('ui.account'), v: t('ui.accountSignedOut'), small: hint.title }]);
        }
        if (isSub && goWindows.length > 0) {
          goSection(t('ui.subscriptionQuota'), goWindows.map(function (w) {
            const remaining = remainingPercent(w);
            return { k: quotaWindowLabel(w), v: goPercent(quotaWindowPercent(w, goWindowMode)), low: remaining <= 20, bar: quotaWindowPercent(w, goWindowMode), small: (w.resetsAt && fieldVisible('resetCountdown')) ? fmtResetCountdown(w.resetsAt - now) : null };
          }));
        }
        const spendRows = [];
        const usg = renderedState.usage;
        if (usg) {
          const cs = usg.currentSession;
          const costCNY = cs && cs.costs && cs.costs.CNY != null ? cs.costs.CNY : null;
          const costUSD = cs && cs.costs && cs.costs.USD != null ? cs.costs.USD : null;
          if (costCNY != null || costUSD != null) { if (fieldVisible('sessionCost')) spendRows.push({ k: t('ui.session'), v: goMoneyFull(costCNY != null ? 'CNY' : 'USD', costCNY != null ? costCNY : costUSD) }); }
          const totalsCurrency = usg.spendCurrency === 'USD' ? 'USD' : 'CNY';
          if (usg.todaySpend != null && fieldVisible('todaySpend')) spendRows.push({ k: t('ui.today', { symbol: '¥', value: '' }).replace(/\s*¥?\s*$/, '').trim(), v: goMoneyFull(totalsCurrency, usg.todaySpend) });
          if (usg.last30dSpend != null && fieldVisible('last30dSpend')) spendRows.push({ k: t('ui.lastDays', { symbol: '¥', value: '' }).replace(/\s*¥?\s*$/, '').trim(), v: goMoneyFull(totalsCurrency, usg.last30dSpend) });
          if (usg.totalSpend != null) spendRows.push({ k: t('ui.allTime', { symbol: '¥', value: '' }).replace(/\s*¥?\s*$/, '').trim(), v: goMoneyFull(totalsCurrency, usg.totalSpend) });
        }
        goSection(t('ui.spend'), spendRows);
        // 宿主原生统计行的全部指标：不再以宿主样式单独占一行，收进同一套行里。
        const nativeRows = [];
        if (statsProj) {
          if (fieldVisible('turnsSteps')) nativeRows.push({ k: t('field.turnsSteps.label'), v: t(statsProj.turns === 1 ? 'ui.turnCount' : 'ui.turnCountPlural', { count: statsProj.turns }) + ' · ' + t(statsProj.steps === 1 ? 'ui.stepCount' : 'ui.stepCountPlural', { count: statsProj.steps }) });
          if (statsProj.llmMs > 0 && fieldVisible('llmTime')) nativeRows.push({ k: t('field.llmTime.label'), v: formatDuration(statsProj.llmMs) });
          if (statsProj.toolMs > 0 && fieldVisible('toolTime')) nativeRows.push({ k: t('ui.tools'), v: formatDuration(statsProj.toolMs) });
          if (statsProj.ttftSteps > 0 && fieldVisible('avgTTFT')) nativeRows.push({ k: t('ui.avgTTFT'), v: formatDuration(statsProj.ttftMs / statsProj.ttftSteps) });
          if (statsProj.decodeMs > 0 && fieldVisible('outputSpeed')) nativeRows.push({ k: t('field.outputSpeed.label'), v: formatTps(statsProj.decodeTokens / (statsProj.decodeMs / 1e3)) + ' tok/s' });
        }
        if (usageProj) {
          const nativeDenom = billedInput(usageProj);
          const nativeCache = usageProj.cacheReadTokens || 0;
          if (nativeDenom > 0 && fieldVisible('cacheHit')) nativeRows.push({ k: t('ui.cacheHit'), v: (Math.round((nativeCache / nativeDenom) * 1000) / 10) + '%' });
          if (nativeDenom > 0 || (usageProj.outputTokens || 0) > 0) nativeRows.push({ k: t('field.tokensIO.label'), v: formatTokens(nativeDenom) + ' / ' + formatTokens(usageProj.outputTokens || 0) });
        }
        goSection(t('group.native'), nativeRows);
        const periodRows = [];
        if (pr && pr.mode === 'peak-valley' && fieldVisible('period')) periodRows.push({ k: t('field.period.label'), v: pr.period === 'peak' ? t('ui.peakPrice') : t('ui.offPeakPrice') });
        if (pr && pr.mode === 'peak-valley' && pr.nextSwitch && fieldVisible('countdown')) periodRows.push({ k: t('ui.until') + (pr.period === 'peak' ? t('ui.offPeak') : t('ui.peak')), v: fmtCountdown(pr.nextSwitch.at - now) });
        goSection(t('field.period.label'), periodRows);
        if (goContextInfo !== null) {
          goSection(t('field.contextUsage.label'), [
            { k: t('ui.contextUsed'), v: contextTokenText(goContextInfo.usedTokens) + ' / ' + contextTokenText(goContextInfo.contextWindow) },
            { k: t('ui.percent'), v: goPercent(goContextInfo.percent) },
          ]);
        }
        const noticeRows = [];
        if (renderedState.balance && renderedState.balance.error) {
          const hint = configHintFor(renderedState.balance.error);
          noticeRows.push({ k: t('ui.refreshFailed'), v: hint ? hint.text : t('ui.balanceUnavailable') });
        }
        if (goErrors.balance) noticeRows.push({ k: t('ui.refreshFailed'), v: t('ui.balanceUnavailable') });
        if (isSub && renderedState.sub && renderedState.sub.error) {
          // 缺插件专属凭据时给可自助的配置引导（与桌面 noKeyHint 槽位同源），
          // 不再退回通用「未找到登录凭证·请重新授权」——重新授权对缺 AK/SK 无效。
          const subSetupHint = subscriptionSetupHint(renderedState.sub.error);
          noticeRows.push({ k: t('ui.refreshFailed'), v: subSetupHint ? subSetupHint.text : subscriptionFailureHint(renderedState.sub.error, visibleBillingMode && visibleBillingMode.provider) });
        }
        if (isSub && goErrors.sub) noticeRows.push({ k: t('ui.refreshFailed'), v: subscriptionFailureHint({ kind: 'exception', message: String(goErrors.sub) }, visibleBillingMode && visibleBillingMode.provider) });
        if (isBilling && renderedState.billing && renderedState.billing.error) noticeRows.push({ k: t('ui.refreshFailed'), v: billingFailureHint(renderedState.billing.error, visibleBillingMode && visibleBillingMode.provider) });
        if (isBilling && goErrors.billing) noticeRows.push({ k: t('ui.refreshFailed'), v: billingFailureHint({ kind: 'exception', message: String(goErrors.billing) }, visibleBillingMode && visibleBillingMode.provider) });
        if (goErrors.usage) noticeRows.push({ k: t('ui.spendUnavailable'), v: t('ui.spendIsTemporarilyUnavailableChat') });
        if (goErrors.pricing) noticeRows.push({ k: t('ui.pricing'), v: t('ui.refreshFailed') });
        if (goErrors.billingMode) noticeRows.push({ k: t('ui.mode'), v: t('ui.refreshFailed') });
        if (renderedState.usage && renderedState.usage.persistence && renderedState.usage.persistence.state && renderedState.usage.persistence.state !== 'ok') {
          noticeRows.push({ k: t('ui.spend'), v: renderedState.usage.persistence.state === 'snapshot-stale' ? t('ui.ledgerUpdatePending') : t('ui.spendNotSaved') });
        }
        goSection(t('group.notice'), noticeRows);
      }

      // 全局降级提示：任一端点失败 → 旧数据照常渲染 + 角落提示（title 列出失败项），仅失败项降级
      const errors = renderedState.errors || {};
      const failedLabels = [];
      if (errors.balance) failedLabels.push(t('ui.balance.pushBalanceGroups'));
      if (errors.pricing) failedLabels.push(t('ui.pricing'));
      if (errors.usage) failedLabels.push(t('ui.spend'));
      if (errors.billingMode) failedLabels.push(t('ui.mode'));
      if (errors.sub) failedLabels.push(t('ui.subscriptionQuota'));
      if (errors.billing) failedLabels.push(t('ui.billing'));
      if (failedLabels.length > 0) {
        trailingErrorGroups.push(fieldSpan('refreshFailure', 'degraded',
          React.createElement('span', { className: 'bi-stale', key: 'degraded',
            title: failedLabels.join(t('ui.listSeparator')) + t('ui.temporarilyUnavailableKeepingTheLast') }, t('ui.refreshFailed'))));
      }
      const persistence = renderedState.usage && renderedState.usage.persistence;
      if (persistence && persistence.state && persistence.state !== 'ok') {
        const snapshotOnly = persistence.state === 'snapshot-stale';
        trailingErrorGroups.push(fieldSpan('persistWarning', 'ledger-save', React.createElement('span', {
          className: snapshotOnly ? 'bi-stale' : 'bi-err',
          title: snapshotOnly
            ? t('ui.spendJournalSavedButThe') + (errorText(persistence) || t('ui.unknownReason'))
            : t('ui.thisSpendRecordWasNot') + (errorText(persistence) || t('ui.unknownReason')),
        }, snapshotOnly ? t('ui.ledgerUpdatePending') : t('ui.spendNotSaved'))));
      }

       // 新版本是低频维护事件，不是这次对话的状态。桌面客户端也不能可靠执行 Web/终端安装命令，
       // 因此这里不塞更新命令，只在两种真正需要用户动作的情况下给一个短标记：
       // ① 新版已下载、等重启激活；② 上次自动更新失败。升级重启后标记自动消失，平时不占位。
       // 插件没有「打开设置页」的能力（client 仅 inject slots / locale），所以标记只作提示，
       // 点击一律拦在本地 —— 否则会冒泡到根节点，把简洁/完整模式切走。
       // 两条标记各自挂在「提醒信息」组里的独立开关上（2026-09-25 用户拍板）：
       // updateNotice = 有新版本 / 待重启；updateFailure = 自动更新失败。
       // 开关只管「出现还是不出现」，与当前是简洁模式还是完整模式无关 —— 主行两种模式都可见。
       const updateStatus = updateInfo && updateInfo.updateStatus ? updateInfo.updateStatus : null;
       const restartVersion = updateInfo && updateInfo.pendingRestart === true ? updateInfo.diskVersion : null;
       // 悬浮提示也要按重启方向选：磁盘被外部换成旧版时，说「已更新到 X」等于把方向说反了。
       const restartKind = restartVersion ? bibSetRestartKind(updateStatus) : null;
       const restartRunning = updateStatus && typeof updateStatus.runningVersion === 'string' && updateStatus.runningVersion.length > 0
         ? updateStatus.runningVersion : t('ui.versionUnknown');
       const restartTitle = restartKind === 'rollback'
         ? t('ui.updateRolledBack', { version: restartVersion })
         : (restartKind === 'update'
           ? t('ui.updatePendingRestart', { version: restartVersion })
           : t('ui.updateDowngradePending', { version: restartVersion, running: restartRunning }));
       const updateFailed = !!(updateStatus && updateStatus.lastError);
       if (restartVersion) {
         trailingErrorGroups.push(fieldSpan('updateNotice', 'updatebadge', React.createElement('span', {
           key: 'updateBadge',
           className: 'bi-update-badge',
           title: restartTitle,
           onClick: function (event) { event.stopPropagation(); },
           onKeyDown: function (event) { event.stopPropagation(); },
         }, t('ui.updateRestartBadge'))));
       }
       if (updateFailed) {
         trailingErrorGroups.push(fieldSpan('updateFailure', 'updatefailed', React.createElement('span', {
           key: 'updateFailureBadge',
           className: 'bi-update-badge bi-update-badge--error',
           title: t('ui.updateFailed') + ' · ' + updateErrorText(updateStatus.lastErrorKind || updateStatus.lastError),
           onClick: function (event) { event.stopPropagation(); },
           onKeyDown: function (event) { event.stopPropagation(); },
         }, t('ui.updateFailedBadge'))));
       }
       // 更新亮点一句话（方向一）：优先级失败 > 重启 > 亮点，永不同时出现（host 已判定，
       // 这里再守一次，旧 host/半状态也不乱弹）。纯文字与余额同级，× 关闭永不再弹。
       const whatsNewNotice = !restartVersion && !updateFailed && updateStatus && updateStatus.whatsNew
         ? updateStatus.whatsNew.notice : null;
       if (whatsNewNotice && Array.isArray(whatsNewNotice.entries) && whatsNewNotice.entries.length > 0
         && !(whatsNewHiddenIds && whatsNewNotice.ids.every(function (id) { return whatsNewHiddenIds.includes(id); }))) {
         const noticeText = whatsNewNotice.entries.length === 1
           ? whatsNewEntryTitle(whatsNewNotice.entries[0])
           : t('ui.whatsNewMany', { count: whatsNewNotice.entries.length });
         const noticeTitle = whatsNewNotice.entries.map(whatsNewEntryTitle).join(' · ');
         trailingErrorGroups.push(fieldSpan('updateNotice', 'whatsnew', React.createElement('span', {
           key: 'whatsNewLine',
           className: 'bi-whats-new',
           title: noticeTitle,
           onClick: function (event) { event.stopPropagation(); },
         },
           React.createElement('span', { key: 'text', className: 'bi-whats-new-text' }, noticeText),
           React.createElement('button', {
             key: 'x',
             type: 'button',
             className: 'bi-whats-new-x',
             'aria-label': t('ui.whatsNewDismiss'),
             onClick: function (event) {
               event.stopPropagation();
               setWhatsNewHiddenIds(whatsNewNotice.ids.slice());
               rpc('dismissWhatsNew', { ids: whatsNewNotice.ids }).catch(function () { /* 本地已藏，落盘下次判定兜底 */ });
             },
           }, '×'))));
       }

       // ---- 组装（分隔符收合与「刷新失败」去重见模块级 assembleInfoBarRow） ----
       const nodes = assembleInfoBarRow(groups, trailingErrorGroups, React.createElement);
       // 上下文占用圆环（原型是 DSH 原生信息，已由本插件接管）：挂在主行最右端。
       // 与其它字段同源：fields.contextUsage 管显隐、colors.contextUsage 管配色；数据不足时整块不渲染。
       // 归 plugin 组、门控只有 fieldVisible 一条 —— 它住在主行，而主行两种模式都可见（见 constants.js 显示模型）。
       const contextInfo = fieldVisible('contextUsage') ? contextOccupancy(pressureProj) : null;
       const contextNode = contextInfo === null ? null : React.createElement(ContextMeterRing, {
         key: 'ctx',
         context: contextInfo,
         breakdown: breakdownProj,
       });
       // DSH Go 三列卡：无竖线，三列等分，首/中/末分别贴左、居中、贴右。
       const goRingRadius = 8;
       const goRingLength = 2 * Math.PI * goRingRadius;
       const goStrip = !useGoCard ? null : React.createElement('div', { className: 'bi-go-strip', 'data-slots': String(goSlots.length) },
         goSlots.map(function (slot) {
           const cap = React.createElement('span', { key: 'cap', className: 'bi-go-cap' }, slot.caption);
           let body;
           if (slot.loading) {
             body = React.createElement('span', { key: 'ph', className: 'bi-go-ph', 'aria-hidden': 'true' });
           } else if (slot.percent != null) {
             body = React.createElement('span', { key: 'val', className: 'bi-go-ringrow' },
               React.createElement('svg', { className: 'bi-go-ring', viewBox: '0 0 20 20', width: 17, height: 17, 'aria-hidden': 'true' },
                 React.createElement('circle', { className: 'bi-go-ring-track', cx: 10, cy: 10, r: goRingRadius, fill: 'none', strokeWidth: 3 }),
                 React.createElement('circle', { className: 'bi-go-ring-fill', cx: 10, cy: 10, r: goRingRadius, fill: 'none', strokeWidth: 3, strokeLinecap: 'round', strokeDasharray: goRingLength, strokeDashoffset: goRingLength * (1 - slot.percent / 100), transform: 'rotate(-90 10 10)' })),
               React.createElement('span', { className: 'bi-go-val' }, slot.percent + '%'));
           } else {
             body = React.createElement('span', { key: 'val', className: 'bi-go-val' + (slot.low ? ' bi-go-val--low' : '') + (slot.shrink ? ' bi-go-val--shrink' : '') }, slot.value);
           }
           return React.createElement('div', {
             key: slot.key,
             className: 'bi-go-col',
             'data-slot': slot.key,
             'data-extra': slot.extra || undefined,
           }, cap, body);
         }));
       // 桌面/纯浏览器：主行无条件渲染（圆环与末节点同组），保持原有结构与像素。
       const row2 = React.createElement('div', { id: 'dsh-bottom-info-bar-primary', className: 'bi-row2' }, ...attachContextMeter(nodes, contextNode, React.createElement));
       // DSH Go：同一位置换成三列卡（主行仍然无条件渲染，只是内容不同）。
       const goRow2 = useGoCard ? React.createElement('div', { id: 'dsh-bottom-info-bar-primary', className: 'bi-row2 bi-go-row2' }, goStrip) : row2;

      let row1 = null;
      if (statsProj && !nativePills) {
        // 每组：{ nodes: React 节点数组（数字用 num 加粗）, text: 纯文本（title 用）, fieldId: 字段 id（着色用） }
        const ng = [];
        // title：可选的原生悬浮说明。整行已有 title（nativeLine），组级 title 让每个指标
        // 能自带口径说明（例如“缓存命中”按 token 计、只含主 Agent），浏览器悬停取最内层。
        function group(parts, hidden, fieldId, title) {
          const nodesArr = [];
          const texts = [];
          function textOf(part) {
            if (part == null) return '';
            if (typeof part === 'string' || typeof part === 'number') return String(part);
            if (Array.isArray(part)) return part.map(textOf).join('');
            if (part.props && part.props['data-metric-text']) return part.props['data-metric-text'];
            return part.props ? textOf(part.props.children) : '';
          }
          for (let i = 0; i < parts.length; i++) {
            const p = parts[i];
            if (typeof p === 'string') { nodesArr.push(p); texts.push(p); }
            else if (Array.isArray(p)) { for (let j = 0; j < p.length; j++) nodesArr.push(p[j]); texts.push(textOf(p)); }
            else { nodesArr.push(p); texts.push(textOf(p)); }
          }
          ng.push({ nodes: nodesArr, text: texts.join(''), hidden: !!hidden, fieldId: fieldId || null, title: title || null });
        }

        // v1.9.0 PR2：原生统计行字段按设置过滤（隐藏组完全不进 ng，不占版式也不进 title）
        if (fieldVisible('turnsSteps')) {
          // 中文界面遵循数字与汉字混排留白：数值与量词视觉上分开，便于快速扫读。
          group([num(t(statsProj.turns === 1 ? 'ui.turnCount' : 'ui.turnCountPlural', { count: statsProj.turns })), ' · ', num(t(statsProj.steps === 1 ? 'ui.stepCount' : 'ui.stepCountPlural', { count: statsProj.steps }))], false, 'turnsSteps');
        }

        const durations = [];
        if (statsProj.llmMs > 0 && fieldVisible('llmTime')) durations.push(fieldSpan('llmTime', 'durl', metric('LLM', formatDuration(statsProj.llmMs))));
        if (statsProj.toolMs > 0 && fieldVisible('toolTime')) {
          if (durations.length > 0) durations.push(' · ');
          durations.push(fieldSpan('toolTime', 'durt', metric(t('ui.tools'), formatDuration(statsProj.toolMs))));
        }
        if (durations.length > 0) group(durations);

        if (statsProj.ttftSteps > 0 && fieldVisible('avgTTFT')) {
          group([metric(t('ui.avgTTFT'), formatDuration(statsProj.ttftMs / statsProj.ttftSteps))], false, 'avgTTFT');
        }
        if (statsProj.decodeMs > 0 && fieldVisible('outputSpeed')) {
          group([num(formatTps(statsProj.decodeTokens / (statsProj.decodeMs / 1e3)) + ' tok/s')], false, 'outputSpeed');
        }

        if (usageProj && (billedInput(usageProj) > 0 || (usageProj.outputTokens || 0) > 0)) {
          const denom = billedInput(usageProj);
          const cacheReadTokens = usageProj.cacheReadTokens || 0;
          // 一位小数（审计 2026-10-05）：99.6% 过去被四舍五入成“100%”，用户会误以为缓存全命中、
          // 输入几乎免费。100% 只能意味着未命中为 0，否则必须把小数露出来。
          const hit = denom > 0 ? Math.round((cacheReadTokens / denom) * 1000) / 10 : null;
          if (hit != null && fieldVisible('cacheHit')) {
            group([metric(t('ui.cacheHit'), hit + '%')], false, 'cacheHit', t('ui.cacheHitScope', {
              hit: formatTokens(cacheReadTokens),
              miss: formatTokens(Math.max(0, denom - cacheReadTokens)),
              percent: hit,
            }));
          }
          if (fieldVisible('tokensIO')) {
            group([metric(t('ui.input.BottomInfoBar'), formatTokens(billedInput(usageProj)) + ' tok'), ' · ', metric(t('ui.output'), formatTokens(usageProj.outputTokens || 0) + ' tok')], false, 'tokensIO', t('ui.tokenScope'));
          }
        }

        const nativeLine = ng.map(function (g) { return g.text; }).join(' | ');
        const ngNodes = [];
        let visCount = 0;
        for (let i = 0; i < ng.length; i++) {
          if (ng[i].hidden) continue; // 隐藏分组不占版式（title 仍含其文本）
          if (visCount > 0) ngNodes.push(React.createElement('span', { key: 'nsep' + i, className: 'bi-sep' }, '|'));
          visCount++;
          ngNodes.push(React.createElement('span', {
            key: 'ng' + i,
            'data-field': ng[i].fieldId || undefined,
            style: ng[i].fieldId ? fieldStyle(ng[i].fieldId) : undefined,
            title: ng[i].title || undefined,
          }, ng[i].nodes));
        }
        // D6：原生组全部被隐藏（或全空）→ 原生行不渲染（不留空行/占位；hover 浮窗随之消失）
        if (ngNodes.length === 0) row1 = null;
        else row1 = React.createElement('div', { id: 'dsh-bottom-info-bar-native', className: 'bi-native-row', title: nativeLine }, ...ngNodes);
      }

      // 收合行的 CSS 高度 = --bi-extra-h，必须是「确定值且等于原生行自身高度」：
      //  · 单行时就是 --bi-line（20px），与 CSS 默认值一致，首帧即正确；
      //  · 窄宽度下原生行折成两行时同步放大，内容不被裁切；
      //  · 绝不依赖 fr 轨道或容器自由空间，因此祖先被拉伸/定高时也不会在两行之间冒出空隙。
      // ResizeObserver 跟随折行、字号与缩放变化；缺失该 API 的环境退回「只测一次」。
      const row1Present = row1 !== null;
      // `full` 的唯一去处：原生统计行是否参与（可见 + 无障碍名称）。字段显隐与它无关。
      const nativeRowShown = row1Present && full;
      // 优先 layout effect（首帧前测量，折行时不会闪一下裁切）；React shim 只提供 useEffect
      // 时退回它——功能等价，只是晚一帧对齐高度。
      const measureEffect = typeof React.useLayoutEffect === 'function' ? React.useLayoutEffect : React.useEffect;
      measureEffect(function () {
        const host = extraRowRef.current;
        const row = host && host.firstElementChild;
        if (!host || !row) return undefined;
        const sync = function () {
          const measured = row.getBoundingClientRect().height;
          // 高度取整到 0.01px：既保留分数缩放的精度，又避免无意义的亚像素抖动。
          const next = measured > 0 ? Math.round(measured * 100) / 100 : 20;
          host.style.setProperty('--bi-extra-h', next + 'px');
        };
        sync();
        if (typeof ResizeObserver !== 'function') return undefined;
        const observer = new ResizeObserver(sync);
        observer.observe(row);
        return function () { observer.disconnect(); };
      }, [row1Present]);

      // D6 用户拍板：全部字段隐藏 = 底栏彻底移除——不渲染任何 DOM（无空行/占位高度/悬空分隔符），
      // density 点击因无 DOM 而天然无副作用、不报错。两条路径：①配置层面所有字段都被关闭；
      // ②渲染层面（数据条件导致）原生行/主行/圆环全空。
      // 新宿主原生组不在插件行里渲染（是 Harness 自己的两个按钮），因此不计入「插件底栏是否有内容」；
      // 它们的开关由 documentElement 属性单独生效，底栏整行移除时也照样能隐藏按钮。
      const removalRegistry = nativePills
        ? FIELD_REGISTRY.filter(function (field) { return field.group !== 'native'; })
        : FIELD_REGISTRY;
      // DSH Go 三列卡始终有内容（账户位永不为空），允许加载态先渲染骨架；全部字段关闭仍整体移除。
      if (infoBarShouldRemoveAll(removalRegistry, fieldVisible) || (!useGoCard && (row1 === null && nodes.length === 0 && contextNode === null))) {
        return null;
      }

      // Modern DSH keeps the real native buttons and their dialogs in the host outlet.
      // This row is still the Full/Compact switch: clicking any plugin field toggles the
      // density (the user decision from 2026-10-17), while the native buttons above keep
      // their own click behavior. Nested plugin controls stop propagation themselves.
      // 触屏例外（2026-11-12）：hover 不可用时整栏点击改为展开明细面板，密度切换移到面板按钮上
      // （见模块级 touchDetailsEnabled 注释）；桌面端这条分支不生效。
      // DSH Go 卡（2026-11-13）：Go 皮肤按表面门控、不要求触屏（平板/大窗/鼠标环境也是 Go），
      // 而 Go 卡没有桌面那条双行密度切换——点整栏的语义永远是「展开/收起明细面板」。
      // 所以只要走 Go 卡就展开面板，不能再依赖 touchDetails，否则 hover 可用的 Go 表面上面板永远打不开。
      const barExpandsSheet = useGoCard || touchDetails;
      const onBarActivate = function () {
        if (barExpandsSheet) {
          setDetailsOpen(function (open) { return !open; });
          return;
        }
        props.onToggleDensity();
      };
      const onBarKeyDown = function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (barExpandsSheet) {
            setDetailsOpen(function (open) { return !open; });
            return;
          }
          props.onToggleDensity();
        }
      };
      const animatedRow1 = row1 === null ? null : React.createElement('div', { className: 'bi-density-extra', ref: extraRowRef }, row1);
      const actionNode = React.createElement('span', { id: 'dsh-bottom-info-bar-action', className: 'bi-sr-only' },
        full ? t('ui.pressEnterOrSpaceFor') : t('ui.pressEnterOrSpaceFor.BottomInfoBar'));
      const barProps = {
        className: 'bi-root' + (useGoCard ? ' bi-go-bar' : ''),
        ref: barRef,
        onClick: onBarActivate,
        onKeyDown: onBarKeyDown,
        role: 'button',
        tabIndex: 0,
        'aria-describedby': 'dsh-bottom-info-bar-action',
        'aria-pressed': full,
        // 触屏/Go 卡上的点击语义是「展开明细」，不是「切换密度」：用 aria-expanded 如实表达。
        'aria-expanded': barExpandsSheet ? detailsOpen : undefined,
        'aria-busy': isDensitySaving,
        'aria-disabled': isDensitySaving,
        'data-density': displayDensity,
        'data-density-saving': isDensitySaving,
        // 触屏没有 hover：title 提示没有意义，还会让长按弹出无用提示；桌面端保持原文案。
        title: barExpandsSheet ? undefined : (isDensitySaving ? t('ui.savingView') : t('ui.clickToSwitchFullCompact')),
      };
      const barNode = nativePills
        ? React.createElement('div', Object.assign({}, barProps, {
          'data-native-pills': 'true',
          'aria-labelledby': 'dsh-bottom-info-bar-primary',
        }), goRow2, actionNode)
        : React.createElement('div', Object.assign({}, barProps, {
          'aria-labelledby': nativeRowShown ? 'dsh-bottom-info-bar-native dsh-bottom-info-bar-primary' : 'dsh-bottom-info-bar-primary',
        }), animatedRow1, goRow2, actionNode);

      // DSH Go 展开面板（DESIGN-FINAL §3/§5）：28 圆角、面 low、16 内边距、40vh 内滚；
      // 卡内无分割线（行间 2px、分组 16）；动作行只保留「刷新」（设置无导航 API，隐藏）。
      // 面板底部渐隐只在「下面还有内容」时出现：滚到底就撤掉，
      // 否则最后一行会一直蒙着一层灰，看起来像被裁坏了。
      const goSheetSyncFade = function (el) {
        if (!el) return;
        var more = el.scrollHeight - el.scrollTop - el.clientHeight > 2;
        if (more) el.setAttribute('data-more', '1');
        else el.removeAttribute('data-more');
      };
      const goSheet = !(useGoCard && detailsOpen) ? null : React.createElement('div', {
        className: 'bi-go-sheet',
        role: 'region',
        'aria-label': t('ui.infoDetails'),
      },
        React.createElement('div', { className: 'bi-go-sheet-head' },
          React.createElement('span', { className: 'bi-go-sheet-title' }, t('ui.infoDetails')),
          // 标题行只留「刷新」一个动作（2026-11-13 用户拍板 A）：
          // 信息栏整条本身就能点开/点收，再摆一个「收起」属于重复入口，删掉。
          React.createElement('button', {
            type: 'button',
            className: 'bi-go-act',
            onClick: function () { if (typeof load === 'function') load(); },
          }, t('ui.refresh'))),
        React.createElement('div', {
          className: 'bi-go-sheet-body',
          ref: goSheetSyncFade,
          onScroll: function (e) { goSheetSyncFade(e.currentTarget); },
        },
          goSheetSections.length === 0
            ? React.createElement('div', { className: 'bi-go-empty' }, goPending ? t('ui.loadingInfoBarSettings') : t('ui.unknown'))
            : goSheetSections.map(function (section, sectionIndex) {
              return React.createElement('div', { key: 'gs' + sectionIndex, className: 'bi-go-sec' },
                React.createElement('div', { className: 'bi-go-sec-lbl' }, section.label),
                React.createElement('div', { className: 'bi-go-rows' }, section.rows.map(function (row, rowIndex) {
                  // 带进度条的额度行：整行宽两段式——头行左窗口名、右百分比+倒计时，下面整行宽进度条。
                  // 旧版把条塞进右侧窄列（132px），左半边整片空白，与上面左标签右值的行不成体系。
                  if (row.bar != null) {
                    return React.createElement('div', { key: 'gr' + rowIndex, className: 'bi-go-row bi-go-row--meter' },
                      React.createElement('div', { className: 'bi-go-meter-head' },
                        React.createElement('span', { className: 'bi-go-k' }, row.k),
                        React.createElement('span', { className: 'bi-go-meter-val' },
                          React.createElement('span', { className: 'bi-go-v' + (row.low ? ' bi-go-v--low' : '') }, row.v),
                          row.small ? React.createElement('small', { className: 'bi-go-small' }, row.small) : null)),
                      React.createElement('span', { className: 'bi-go-progress' + (row.low ? ' bi-go-progress--low' : ''), 'aria-hidden': 'true' },
                        React.createElement('span', { className: 'bi-go-progress-fill', style: { width: Math.max(0, Math.min(100, row.bar)) + '%' } })));
                  }
                  return React.createElement('div', { key: 'gr' + rowIndex, className: 'bi-go-row' + (row.small ? ' bi-go-row--sub' : '') },
                    React.createElement('span', { className: 'bi-go-k' }, row.k),
                    React.createElement('span', { className: 'bi-go-v-wrap' },
                      React.createElement('span', { className: 'bi-go-v' + (row.low ? ' bi-go-v--low' : '') }, row.v),
                      row.small ? React.createElement('small', { className: 'bi-go-small' }, row.small) : null));
                })));
            })));

      // 非 DSH Go 手机浏览器：保留上一版的 title 明细面板（桌面端不渲染）。
      const detailsNode = useGoCard ? goSheet : !(touchDetails && detailsOpen) ? null : React.createElement('div', {
        className: 'bi-mobile-details',
        role: 'region',
        'aria-label': t('ui.infoBarSettings'),
      },
        React.createElement('ul', { className: 'bi-mobile-details-list' },
          detailsItems.map(function (item, index) {
            return React.createElement('li', { key: 'md' + index, className: 'bi-mobile-details-item' }, item);
          })),
        React.createElement('div', { className: 'bi-mobile-details-actions' },
          React.createElement('button', {
            key: 'md-density',
            type: 'button',
            className: 'bi-mobile-details-button',
            onClick: function () { props.onToggleDensity(); },
          }, isDensitySaving ? t('ui.savingView') : t('ui.clickToSwitchFullCompact')),
          React.createElement('button', {
            key: 'md-close',
            type: 'button',
            className: 'bi-mobile-details-button',
            onClick: function () { setDetailsOpen(false); },
          }, t('ui.collapse'))));

      // Go 模式：条与明细同属一张卡，展开是这张卡往下长，不是下面再放一张。
      // 容器必须始终存在：页边与宽度都挂在它身上，收起态也不能少。
      if (useGoCard) return React.createElement('div', { className: 'bi-go-card', 'data-open': detailsOpen ? '1' : '0' }, barNode, detailsNode);
      if (detailsNode === null) return barNode;
      return React.createElement(React.Fragment, null, barNode, detailsNode);
    }
  },
};

return module.exports;
} });
