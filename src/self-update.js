// Bottom Info Bar — thin adapter over the shared dsh-plugin-update-kit engine.
//
// 本文件只保留底部信息栏自己的策略：包名、npm registry、可替换文件白名单、旧环境变量名。
// 通用能力（压缩/包大小上限、语义化版本、依赖变更拒绝、进程锁、崩溃日志恢复等）全部在
// update-kit.js 中维护，其他 DSH 插件可直接复用同一个模块，见 docs/UPDATE-KIT.md。
import { PACKAGE_NAME, UPDATE_REGISTRY_ORIGIN, compareSemver, parseSemver } from './version.js'
import * as kit from './update-kit.js'

// 下游（测试）从本模块取旧版本 API：名字与行为保持兼容。
export { PACKAGE_NAME, compareSemver, parseSemver }

export const SELF_UPDATE_DEFAULT_DELAY_MS = kit.SELF_UPDATE_DEFAULT_DELAY_MS
export const SELF_UPDATE_JITTER_MS = kit.SELF_UPDATE_JITTER_MS
export const SELF_UPDATE_MAX_DELAY_MS = kit.SELF_UPDATE_MAX_DELAY_MS
export const UPDATE_ERROR_KINDS = kit.UPDATE_ERROR_KINDS
export const SELF_UPDATE_DEFAULT_RETRY_MS = kit.SELF_UPDATE_DEFAULT_RETRY_MS
export const resolveDshUpdateRoute = kit.resolveDshUpdateRoute
export const autoUpdateThroughDshHost = kit.autoUpdateThroughDshHost
export const describeUpdateError = kit.describeUpdateError
export const classifyRestart = kit.classifyRestart
export const parseTar = kit.parseTar
export const extractPackageFiles = kit.extractPackageFiles
export const resolveSafePath = kit.resolveSafePath

// 启动后第一次自动检查/安装的等待时间（保留本插件自己的环境变量名）。
export function selfUpdateDelayMs(env, random) {
  return kit.selfUpdateDelayMs(env, random, { envVar: 'DSH_BOTTOM_INFO_BAR_SELF_UPDATE_DELAY_MS' })
}

// 长期运行时的重复检查间隔；0 = 只启动检查一次（兼容旧行为，可用环境变量覆盖）。
export function selfUpdateIntervalMs(env, random) {
  return kit.selfUpdateIntervalMs(env, random, { envVar: 'DSH_BOTTOM_INFO_BAR_SELF_UPDATE_INTERVAL_MS' })
}

// 允许被自更新替换的路径：正好是 package.json 的 files 字段声明的分发内容。
// 白名单而非黑名单——新增一种分发内容时必须显式加进来，不允许"顺手"写到别处。
const PAYLOAD_ROOTS = ['lib/', 'locale/', 'docs/']
const PAYLOAD_FILES = ['package.json', 'cordis.patch.yml', 'LICENSE', 'README.md', 'README.zh-CN.md']

export function isAllowedPayloadPath(relative) {
  if (typeof relative !== 'string' || relative.length === 0) return false
  return PAYLOAD_FILES.includes(relative) || PAYLOAD_ROOTS.some((root) => relative.startsWith(root))
}

export function verifyPayload(files, options) {
  return kit.verifyPayload(files, Object.assign({ packageName: PACKAGE_NAME, allowPath: isAllowedPayloadPath }, options))
}

export function applyPayload(files, context) {
  const options = context || {}
  return kit.applyPayload(files, Object.assign({}, options, { allowPath: options.allowPath || isAllowedPayloadPath }))
}

export function rollbackPayload(context) {
  const options = context || {}
  return kit.rollbackPayload(Object.assign({}, options, { allowPath: options.allowPath || isAllowedPayloadPath }))
}

export function createSelfUpdater(options) {
  const opts = options || {}
  return kit.createSelfUpdater(Object.assign({
    packageName: PACKAGE_NAME,
    registry: UPDATE_REGISTRY_ORIGIN,
    allowPath: isAllowedPayloadPath,
    requireDshBundle: 'preserve',
  }, opts))
}
