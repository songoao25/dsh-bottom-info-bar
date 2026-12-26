# 更新来源与共享更新工具包

这份文档讲清楚底部信息栏的两条更新路径、谁负责什么、怎样切换，以及共享包 `dsh-plugin-update-kit` 的接入方式。

## 结论：默认自动由本插件调度，但落盘引擎按安装来源选

1.47.1 起，**「本插件自动更新」不再等于「无论怎么装都直接替换文件」**。原因是一次真实故障：registry 安装的包由 profile 的 `package.json` / `pnpm-lock.yaml` 管理，直接改 `node_modules` 后，只要用户再安装/卸载/更新任何插件，pnpm 就会按 lockfile 把底栏静默还原成旧版；配置页的更新记录却仍显示成功。

| 情况 | 谁负责安装 | 本插件自动模式做什么 |
| --- | --- | --- |
| registry 安装（profile 依赖 + 锁文件管理） | DSH 的 `updateBundle`（底层 pnpm） | 本插件定时器调用 `listVersions → updateBundle`，同步 profile/lock；写 `host-updated` 等日志；本地不自称有备份/回滚 |
| GitHub 分支 / 旧宿主（宿主管不了） | 本插件的自更新引擎（vendored `update-kit`） | 启动约 30 秒后查 npm，之后每 6 小时复查；自动/手动方式、校验、备份、失败回滚、更新亮点 |
| `link:` / 源码副本 | 用户手动 | 不改写；设置页说明官方不可用、按手动方式更新 |
| 固定到完整 commit 的 Git 安装 | DSH 插件索引 / 官方页（宿主不提供版本列表） | 本插件不抢写文件，提示去插件索引更新或改装 npm |
| 用户显式选择「DSH 官方更新」且宿主可管 | DSH 插件页 | 停掉本插件定时检查与自动安装，只保留来源切换和说明；**官方页是手动更新，不后台轮询** |

**关键边界**：两条路的区别是「自动由本插件调度」与「官方页手动更新」，而不是两个互相打架的文件写入器。registry 安装的自动路径必然落到 DSH 的包管理器上，否则 profile/lock 不可能保持一致。

## 更新来源怎么存、怎么切

- 偏好保存在 `DSH_HOME/dsh-bottom-info-bar/update-state.json` 的 `updateSource` 字段：`self`（默认，本插件自动更新）或 `official`（DSH 官方手动更新）。由共享包 `createSelfUpdater().setUpdateSource()` 持久化，读状态时 `getState().updateSource` 返回。
- 设置页「更新来源」分段控件显示**本插件自动更新**（默认）和 **DSH 官方更新**。官方选项只在 `resolveDshUpdateRoute` 返回 `backend: 'host'` 时出现；否则显示一行说明为什么只有本插件更新。
- RPC `setUpdateSource`：`self` 直接保存并唤醒调度器；`official` 先问 `detectHostManagedUpdate()`，宿主管不了则仍保存为 `self`，不会进入没人负责的假官方状态。
- 状态 payload 同时给 `updateSource`（生效来源）、`updateSourceRequested`（存储偏好）、`hostAuto`（当前由本插件调度宿主更新）、`hostManagedGit`（固定 commit Git，只读提示）。
- 调度器每轮读当前偏好与路由：
  - `official`：本轮不检查/不安装，只维持定时器；用户切回 `self` 时 `wakeUpdateScheduler` 立即唤醒。
  - `self` + 宿主返回 `host + registry`：执行 `runHostAutoUpdateCycle()`，调用 `autoUpdateThroughDshHost`，把结果写入 `hostAutoState` 与 `update-log.jsonl`。
  - `self` + 宿主返回 `host + git`：不写文件、不自动安装。
  - `self` + 宿主不可管（GitHub 分支 / 旧宿主）：只有当 profile 里的依赖 spec 不是 registry 管理时才跑 `selfUpdater.run()`；若是 registry spec 但宿主 API 临时不可用，则短重试等待，绝不回退为直接改文件。
- `selfUpdater.autoInstallAllowed` 在写盘前再查一次：来源已切到 `official`、本次启动访问过设置页、或当前 registry spec 由包管理器管理 → 拒绝写入。
- `checkUpdate` / `installUpdate`：`hostAuto` 下走宿主桥（registry 的 `autoUpdateThroughDshHost`）；`hostManagedGit` 下不动手；自更新路径才调用 `selfUpdater.run()`。`rollbackUpdate` 只在自更新路径回滚本地备份；官方或宿主托管返回 `official-managed` / `host-managed`。
- 样式上：registry 自动模式与官方模式只有来源切换 + 状态/说明，不再显示本插件的自动/手动方式、检查/安装和回滚按钮。自更新路径仍保留自动/手动、检查/安装、回滚和暂缓解除。

## 自更新引擎（非托管安装）加固了什么

- 下载与 gzip 解包有字节上限，tar 有文件数/单文件上限；校验 tar 头校验和，拒绝软链/硬链/设备条目和路径逃逸。
- SemVer 2.0 版本比较；默认跳过预发布版本；只升不降；`holdVersion` 防止回滚后的版本被自动装回来。
- 校验 sha512 完整性、包身份、DSH bundle 声明；目标版本改了 `dependencies` / `optionalDependencies` / `peerDependencies` 时直接拒绝（自更新不装依赖）。
- 先备份后写；单文件临时文件 + rename；批量失败回滚；写盘日志 `update-journal.json`，下次 `loadState()` 会把崩溃中断的替换恢复回旧版。
- 跨进程 `update.lock`，避免两个进程同时替换同一包；同一实例按 check / install 两个槽位去重。
- 备份保留按 SemVer 排序（修复 x.9 → x.10 时误删最新备份）。
- 下载后、写入前再次检查设置页是否已打开（避免用户正看设置时包被换掉）。
- 只处理 profile 里的实体包目录；软链包根、`link:`、源码副本不改写。

## 已知边界与后续加固（审计已列，不在 1.47.1 内）

以下问题来自独立审计，尚未在本补丁修复，接入方不要当成已解决：

- 崩溃恢复 `loadState()` 目前先恢复再检查进程锁，另一进程活着时也可能被回滚；应改为先抢锁、活锁只延迟。
- 状态文件仍是整对象覆盖写；两个实例（如不同 profile）会互相覆盖 `updateSource`/`autoUpdate`；后续应做锁内读-改-写。
- 备份/锁/状态目前共用 `DSH_HOME/dsh-bottom-info-bar`，多 profile 同版本可能互相覆盖备份；后续按 profile/packageDir 分命名空间。
- 自更新不校验 `engines.dsh`；新版若不兼容当前宿主，可能装上后加载失败，需要宿主页重装或用 npm 安装。

## 明确不做的事

- 不装依赖、不跑 pnpm/npm、不执行安装脚本、不写 profile 的 `package.json` / `pnpm-lock.yaml`（registry 路径由 DSH 的 `updateBundle` 做）。
- 不改 `link:` / 源码目录；不是 profile 里的实体包目录就停用自更新。
- 不保证新版启动得了。恢复逻辑要等插件下一次成功加载才运行；如果新版直接加载失败，用 DSH 插件页重装/回退，或删除 `DSH_HOME/dsh-bottom-info-bar/update-backup/<版本>` 后重装。
- 不提供跨平台的原子目录交换。多文件替换按单文件原子 + 日志恢复实现；不能在任意进程强杀场景下承诺整个包目录瞬间一致。
- 不改 DSH 官方页面；官方选项是否出现只读宿主路由结果。

## 环境变量

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `DSH_BOTTOM_INFO_BAR_SELF_UPDATE=off` | 开 | 应急/测试隔离：关闭本插件的自动调度与更新来源设置；DSH 官方页仍可手动更新 |
| `DSH_BOTTOM_INFO_BAR_SELF_UPDATE_DELAY_MS` | 30000 | 首次自动检查延迟（叠加 0–5 秒抖动，上限 6 小时） |
| `DSH_BOTTOM_INFO_BAR_SELF_UPDATE_INTERVAL_MS` | 21600000 | 周期复查间隔，`0` 关闭周期复查（只做启动那次；叠加 0–5 分钟抖动） |
| `DSH_BOTTOM_INFO_BAR_DATA_DIR` | `DSH_HOME/dsh-bottom-info-bar` | 状态、备份、日志、锁都在这里 |

设置页的 `update-log.jsonl` 记录宿主托管事件（带 `backend: 'host'`：`host-updated`、`host-update-failed`、`host-check-failed`、`host-update-available`）与自更新事件（`updated`、`update-failed`、`recovered` 等）。

## 共享工具包 `dsh-plugin-update-kit` v0.3.0

- 源码：[songoao25/dsh-plugin-update-kit](https://github.com/songoao25/dsh-plugin-update-kit)，Release v0.3.0 带 tarball。
- 本仓库 `src/update-kit.js` 是 `src/index.js` 的 vendored 副本；`src/self-update.js` 只保留底部信息栏自己的白名单、包名、registry 和旧环境变量名适配。
- 套件提供自更新器（`createSelfUpdater`）与官方桥接（`resolveDshUpdateRoute`、`listDshVersions`、`installDshUpdate`、`autoUpdateThroughDshHost`）。`updateSource` 偏好由自更新器的状态文件保存。
- 接入方应把「本插件自动」实现为**按安装来源选引擎的调度器**：registry/宿主可管 → 官方桥自动落盘；宿主不可管 → 自更新器。不要像 1.47.0 那样在 registry 安装上无条件跑自更新器。

## 维护这个 vendored 文件

1. 在 `dsh-plugin-update-kit` 仓库改 `src/index.js`、跑完 `npm test` 并打新 tag。
2. 在本仓库同步 `src/update-kit.js`（第一行保留来源说明），再运行 `npm run build` 更新 `lib/update-kit.js` 等产物。
3. 跑 `npm test`；`tests/test-self-update.mjs` 验证旧 API 兼容、双通道路由/切换、周期检查与源码守卫。

`scripts/sync-update-kit.mjs` 可做第 2 步的复制与来源头写入，例如：

```sh
node scripts/sync-update-kit.mjs ../dsh-plugin-update-kit/src/index.js
npm run build
```

## 其他插件直接接入

看共享包的中文或英文 README；本次审计同时指出共享套件缺少 `install-owner`（pinned source / 精确版本 / dist-tag）判断，其他插件在接入前应先补该保护或参考 `dsh-chatgpt-sub/src/install-owner.js`：profile spec 钉死来源时，自更新必须让位。registry/宿主可管的安装优先走宿主桥；只有宿主管不了的安装才用自更新器，并明确提示用户 GitHub 分支也可能被 pnpm 按锁定 commit 还原。
