# 更新来源与共享更新工具包

这份文档讲清楚底部信息栏的两条更新路径、谁负责什么、怎样切换，以及共享包 `dsh-plugin-update-kit` 的接入方式。

## 两条路：默认本插件全自动，官方更新可选

| 情况 | 谁负责更新 | 本插件做什么 |
| --- | --- | --- |
| 默认：更新来源 = 本插件自动更新（`self`） | 本插件的自更新引擎（vendored `update-kit`） | 启动约 30 秒后查 npm，之后每 6 小时复查；自动方式下校验、备份并替换包内文件；支持手动方式、失败回滚和更新亮点 |
| 用户显式切到 DSH 官方更新（`official`），且宿主能管理当前安装 | DSH 插件管理器：`listVersions` / `updateBundle` | 停掉本插件定时检查，不再替换文件；设置页保留「更新来源」切换和去 DSH 插件页的说明；回滚与恢复由宿主负责 |
| 装了 GitHub 分支 / `link:` / 源码副本 / 旧 DSH | 本插件自更新（`link:` 与源码副本不自动改） | 官方选项不可用，设置页只显示本插件更新并说明原因；GitHub 分支默认后台查 npm |
| DSH 官方页面/API 本身 | 被用户或代码触发 | 官方不会在后台定时轮询，也不会自动安装；**免点击全自动是本插件的默认能力** |

**关键边界**：官方更新只是“把文件和版本管理交给 DSH”的选项，不是自动路径。切到官方后本插件不会冒充官方做自动调度；要自动更新，就用默认的本插件来源。

## 更新来源怎么存、怎么切

- 偏好存在 `DSH_HOME/dsh-bottom-info-bar/update-state.json` 的 `updateSource` 字段：`self`（默认）或 `official`。由共享包 `createSelfUpdater().setUpdateSource()` 持久化，读状态时 `getState().updateSource` 返回。
- 设置页「更新来源」分段控件显示**本插件自动更新**（默认）和 **DSH 官方更新**。官方选项只在 `resolveDshUpdateRoute` 返回 `backend: 'host'` 时出现；否则显示一行说明为什么只有本插件更新。
- RPC `setUpdateSource`：`self` 直接保存；`official` 先问 `detectHostManagedUpdate()`，宿主管不了则仍保存为 `self`，不会进入没人负责的假官方状态。
- 状态 payload 同时给 `updateSource`（生效来源）和 `updateSourceRequested`（存储偏好）。生效来源只有在偏好为 `official` 且宿主可管时才是 `official`，否则回退 `self`。
- 调度器每轮读当前偏好：
  - `self`：直接跑 `selfUpdater.run()`；不因为宿主能原生更新而让位。
  - `official`：先问宿主是否可管。可管则本轮什么都不做（官方页面接手）；不可管则回退跑自更新，避免安装没人管。
- `checkUpdate` / `installUpdate` 只在生效来源为 `self` 时执行自更新引擎；`setUpdateAuto` 在 registry 安装上也照常保存自动/手动偏好；`rollbackUpdate` 只在 `self` 来源下回滚本地备份，官方来源返回 `reason: 'official-managed'`。
- 样式上，切到官方后卡片只保留来源切换和「已交给 DSH 官方更新」说明，不再显示本插件的自动/手动方式、检查/安装和回滚按钮，避免两个入口同时摆着造成误解。DSH 官方版本列表仍在插件详情页下方，点开即可更新。

## 自更新引擎（默认）加固了什么

- 下载与 gzip 解包有字节上限，tar 有文件数/单文件上限；校验 tar 头校验和，拒绝软链/硬链/设备条目和路径逃逸。
- SemVer 2.0 版本比较；默认跳过预发布版本；只升不降；`holdVersion` 防止回滚后的版本被自动装回来。
- 校验 sha512 完整性、包身份、DSH bundle 声明；目标版本改了 `dependencies` / `optionalDependencies` / `peerDependencies` 时直接拒绝（自更新不装依赖）。
- 先备份后写；单文件临时文件 + rename；批量失败回滚；写盘日志 `update-journal.json`，下次 `loadState()` 会把崩溃中断的替换恢复回旧版。
- 跨进程 `update.lock`，避免两个进程同时替换同一包；同一实例按 check / install 两个槽位去重。
- 备份保留按 SemVer 排序（修复 x.9 → x.10 时误删最新备份）。
- 下载后、写入前再次检查设置页是否已打开（避免用户正看设置时包被换掉）。
- 只处理 profile 里的实体包目录；软链包根、`link:`、源码副本不改写。

## 自更新明确不做的事

- 不装依赖、不跑 pnpm/npm、不执行安装脚本、不写 profile 的 `package.json` / `pnpm-lock.yaml`。已发布的新版若需要新依赖，自更新在写入前拒绝；请切官方更新（依赖交给宿主）或整包重装。
- 不改 `link:` / 源码目录；不是 profile 里的实体包目录就停用自更新。
- 不保证新版启动得了。恢复逻辑要等插件下一次成功加载才运行；如果新版直接加载失败，用 DSH 插件页重装/回退，或删除 `DSH_HOME/dsh-bottom-info-bar/update-backup/<版本>` 后重装。
- 不提供跨平台的原子目录交换。多文件替换按单文件原子 + 日志恢复实现；不能在任意进程强杀场景下承诺整个包目录瞬间一致。
- 不改 DSH 官方页面；官方选项是否出现只读宿主路由结果。

## 环境变量

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `DSH_BOTTOM_INFO_BAR_SELF_UPDATE=off` | 开 | 应急/测试隔离：关闭本插件自更新与更新来源设置；DSH 官方页面仍可手动更新 |
| `DSH_BOTTOM_INFO_BAR_SELF_UPDATE_DELAY_MS` | 30000 | 首次自动检查延迟（叠加 0–5 秒抖动，上限 6 小时） |
| `DSH_BOTTOM_INFO_BAR_SELF_UPDATE_INTERVAL_MS` | 21600000 | 周期复查间隔，`0` 关闭周期复查（只做启动那次；叠加 0–5 分钟抖动） |
| `DSH_BOTTOM_INFO_BAR_DATA_DIR` | `DSH_HOME/dsh-bottom-info-bar` | 状态、备份、日志、锁都在这里 |

官方更新的检查/安装日志由 DSH 自己记录；设置页的 `update-log.jsonl` 只记录本插件引擎的事件（`updated`、`update-failed`、`recovered` 等）。

## 共享工具包 `dsh-plugin-update-kit` v0.3.0

- 源码：[songoao25/dsh-plugin-update-kit](https://github.com/songoao25/dsh-plugin-update-kit)，Release v0.3.0 带 tarball。
- 本仓库 `src/update-kit.js` 是 `src/index.js` 的 vendored 副本；`src/self-update.js` 只保留底部信息栏自己的白名单、包名、registry 和旧环境变量名适配。
- 套件默认能力是**全自动自更新**（`createSelfUpdater`），同时提供可选官方桥接（`resolveDshUpdateRoute`、`listDshVersions`、`installDshUpdate`、`autoUpdateThroughDshHost`）。`updateSource` 偏好也由自更新器的状态文件保存。
- `autoUpdateThroughDshHost` 仍保留给别的插件“明确选择官方引擎且要自己定时”时用；底部信息栏的官方手动选项不用它。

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

看共享包的中文或英文 README。默认用 `createSelfUpdater` 做全自动更新；需要给用户「本插件自动更新 / DSH 官方更新」二选一时，再把 `updateSource` 偏好与 `resolveDshUpdateRoute` 接起来：偏好 `self` 就直接跑自更新；偏好 `official` 且宿主可管就停手交给官方，官方不可用则回退自更新并在界面说明。不要把一个只适用于自包含 npm 包的自更新器宣传成能更新所有插件，也不要把官方手动更新说成自动更新。
