# 自更新与共享更新工具包

这份文档讲清楚底部信息栏的更新从哪里来、哪些事情由 DSH 自己做、哪些由插件兜底，以及怎样接入/升级共享包。

## 两条路，先宿主后兜底

| 情况 | 谁负责更新 | 本插件做什么 |
| --- | --- | --- |
| DSH 0.2.2-rc.1+，插件从 npm registry 安装（或固定到完整 commit 的 Git 安装） | DSH 插件管理器：`pluginManager.listVersions` / `updateBundle` | 启动时问 `resolveDshUpdateRoute`；返回 `host` 就完全不改包文件，设置页隐藏「版本与更新」卡片。registry 安装由本插件的定时器调用 `autoUpdateThroughDshHost`，在宿主自己的引擎里检查并安装；DSH 插件页也保留官方版本列表，可手动更新 |
| DSH 0.2.2-rc.1+，插件从 GitHub 分支地址安装（如 `github:songoao25/dsh-bottom-info-bar`） | 本插件的兜底自更新（如果包在 npm 发布了版本） | 30 秒后检查，每 6 小时复查；保留设置页里的自动/手动方式与回滚 |
| 旧 DSH，没有 `pluginManager` 更新 API | 本插件的兜底自更新 | 同上；只处理 profile 里的实体安装目录 |
| DSH 原生更新 API（0.2.2-rc.1+），用户从未修改过自动更新设置且为 registry 安装 | 自动：本插件定时器触发宿主 `listVersions` → `updateBundle` | 默认全自动；HMR 可用时宿主当场应用并重载，否则提示重启 |

**关键边界**：DSH 的官方更新页/API 是「用户或代码触发」的，不会在后台自己轮询。定时器属于本插件的自动适配层；真正列出兼容版本、卸载重装、检查依赖和失败恢复的是宿主。Git 副本的官方更新需要插件索引固定到 commit 的 spec，不能靠 `listVersions` 自动列出，因此自动路径只处理 `registry` 策略。
| `link:` / `file:` 本地源码安装 | 用户自己的 git / 构建流程 | 不改用户工作副本；`link:` 不在兜底范围 |

`resolveDshUpdateRoute` 与 `autoUpdateThroughDshHost` 来自共享包 `dsh-plugin-update-kit`（源码在 [songoao25/dsh-plugin-update-kit](https://github.com/songoao25/dsh-plugin-update-kit) v0.2.0）。本仓库的 `src/update-kit.js` 是它 `src/index.js` 的 vendored 副本；`src/self-update.js` 只保留底部信息栏自己的白名单、包名、registry 和旧环境变量名适配。

## 兜底引擎比旧实现加固了什么

- 下载与 gzip 解包有字节上限，tar 有文件数/单文件上限；校验 tar 头校验和，拒绝软链/硬链/设备条目和路径逃逸。
- SemVer 2.0 版本比较；默认跳过预发布版本；只升不降；`holdVersion` 防止回滚后的版本被自动装回来。
- 校验 sha512 完整性、包身份、DSH bundle 声明；目标版本改了 `dependencies` / `optionalDependencies` / `peerDependencies` 时直接拒绝（兜底不能装依赖）。
- 先备份后写；单文件临时文件 + rename；批量失败回滚；新增写盘日志 `update-journal.json`，下次 `loadState()` 会把崩溃中断的替换恢复回旧版。
- 跨进程 `update.lock`，避免两个进程同时替换同一包；同一实例仍按 check / install 两个槽位去重。
- 备份保留按 SemVer 排序（修复 x.9 → x.10 时误删最新备份）。
- 下载后、写入前再次检查设置页是否已打开（避免用户正在看设置页时包被换掉）。
- 主路径优先让位给 DSH 原生更新；服务未就绪时不会永久缓存「旧宿主」结论，下次探测再判断。
- 适配层（v1.46.0 起）在宿主托管 registry 时：自动更新开启就由定时器调用 `autoUpdateThroughDshHost`，把检查、安装和恢复全部交给宿主；自动更新关闭时只检查不安装，手动入口保留在 DSH 插件页。

## 兜底明确不做的事

- 不装依赖、不跑 pnpm/npm、不执行安装脚本、不写 profile 的 `package.json` / lockfile。
- 不改 `link:` / 源码目录；不是实体 profile 包目录就应停用兜底。
- 不保证新版启动得了。恢复逻辑要等插件下一次成功加载才能运行；如果新版直接加载失败，用 DSH 插件页重装/回退，或删除 `DSH_HOME/dsh-bottom-info-bar/update-backup/<版本>` 后重装。
- 不提供跨平台的原子目录交换。多文件替换按单文件原子 + 日志恢复实现；不能在任意进程强杀场景下承诺整个包目录瞬间一致。

## 环境变量

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `DSH_BOTTOM_INFO_BAR_SELF_UPDATE=off` | 开 | 关闭本插件全部自动更新调度（含宿主自动更新适配；测试隔离也用它） |
| `DSH_BOTTOM_INFO_BAR_SELF_UPDATE_DELAY_MS` | 30000 | 首次检查延迟（宿主自动更新也用它；叠加 0–5 秒抖动，上限 6 小时） |
| `DSH_BOTTOM_INFO_BAR_SELF_UPDATE_INTERVAL_MS` | 21600000 | 周期复查间隔，`0` 关闭（宿主自动更新也用它；叠加 0–5 分钟抖动） |
| `DSH_BOTTOM_INFO_BAR_DATA_DIR` | `DSH_HOME/dsh-bottom-info-bar` | 状态、备份、日志、锁都在这里；宿主自动更新写入 `update-log.jsonl` 的 `host-updated` / `host-update-failed` / `host-check-failed` 事件 |

## 维护这个 vendored 文件

1. 在 `dsh-plugin-update-kit` 仓库改 `src/index.js`、跑完 `npm test` 并打新 tag。
2. 在本仓库同步 `src/update-kit.js`（第一行保留来源说明），再运行 `node scripts/build.mjs` 更新 `lib/update-kit.js`。
3. 跑 `npm test`；`tests/test-self-update.mjs` 会验证旧 API 兼容、宿主路由、周期检查与源码守卫。

`scripts/sync-update-kit.mjs` 可做第 2 步的复制与来源头写入，例如：

```sh
node scripts/sync-update-kit.mjs ../dsh-plugin-update-kit/src/index.js
npm run build
```

## 其他插件直接接入

看共享包的中文或英文 README。最短路径：新宿主上先调用 `resolveDshUpdateRoute`，是 `host` 就用 `listDshVersions` / `installDshUpdate`（要自动轮询就每轮调用 `autoUpdateThroughDshHost`）；是 `self` 才使用 `createSelfUpdater`；是 `none` 就什么都不做。不要把一个只适用于自包含 npm 包的兜底引擎宣传成能更新所有插件。
