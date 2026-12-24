# 底部信息栏

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)
[![npm 版本](https://img.shields.io/npm/v/dsh-bottom-info-bar)](https://www.npmjs.com/package/dsh-bottom-info-bar)
[![npm 下载量](https://badgen.net/npm/dt/dsh-bottom-info-bar?label=downloads)](https://www.npmjs.com/package/dsh-bottom-info-bar)
[![npm 月下载量](https://badgen.net/npm/dm/dsh-bottom-info-bar?label=downloads%2Fmonth)](https://www.npmjs.com/package/dsh-bottom-info-bar)
[![GitHub stars](https://img.shields.io/github/stars/songoao25/dsh-bottom-info-bar)](https://github.com/songoao25/dsh-bottom-info-bar/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/songoao25/dsh-bottom-info-bar)](https://github.com/songoao25/dsh-bottom-info-bar/forks)
[![Last commit](https://img.shields.io/github/last-commit/songoao25/dsh-bottom-info-bar)](https://github.com/songoao25/dsh-bottom-info-bar/commits)
[![Issues](https://img.shields.io/github/issues/songoao25/dsh-bottom-info-bar)](https://github.com/songoao25/dsh-bottom-info-bar/issues)

[English](README.md) | **简体中文**

DeepSeek Harness 插件：把输入框下方那行统计栏换成一行信息栏——服务商与模型、真实余额或订阅额度、高峰/空闲定价，以及本会话已经花了多少。

![信息栏完整模式](assets/bar-full.zh-CN.webp)

## 支持的服务商

**你的服务商在不在名单里？按 Ctrl/Cmd+F 在本页搜名字。** 21 个订阅套餐显示真实额度窗口，6 家显示真实余额（OpenAI 为明确标注的估算），5 家显示本月云账单。插件认得出、但官方没放可用常规凭据读取的额度接口的，列在最后——照样显示模型、记本地账本，并明确提示无公开账户数据，不显示假 0%。

### 订阅额度窗口（21）

| 服务商 | 信息栏显示什么 | 凭据 |
| --- | --- | --- |
| ChatGPT / Codex | 套餐额度窗口＋重置倒计时 | 本机 Codex 登录态 |
| OpenCode Go | 额度窗口＋重置倒计时 | `OPENCODE_GO_API_KEY` |
| 智谱 GLM Coding Plan（`zai` / `zai-coding-cn`） | 额度窗口＋重置倒计时 | `ZAI_API_KEY` / `ZAI_CODING_CN_API_KEY` |
| 小米 MiMo Token Plan（中国/新加坡/阿姆斯特丹三区） | 套餐额度窗口，三区独立 | `XIAOMI_TOKEN_PLAN_CN_API_KEY` / `_SGP_` / `_AMS_` |
| Command Code | 额度窗口＋重置倒计时 | `COMMAND_CODE_API_KEY` |
| MiniMax / MiniMax 中国站（Subscription Key） | 区间＋周窗口 | `MINIMAX_API_KEY` / `MINIMAX_CN_API_KEY` |
| Kimi For Coding | 5 小时、月总额、月 Code 三窗口 | `KIMI_API_KEY` |
| 阿里 Qwen Token Plan（中国站/国际站/Team） | 月度 Credits 已用＋重置 | 阿里云 AccessKey：`ALIBABA_CLOUD_ACCESS_KEY_ID` / `_SECRET` † |
| 火山方舟 Agent / Coding Plan | 5 小时/周/月三窗口 | `VOLC_ACCESS_KEY` / `VOLC_SECRET_KEY` † |
| 腾讯云 Token Plan 个人版 | 月窗口（双池按积分合并）＋到期 | `TENCENTCLOUD_SECRET_ID` / `TENCENTCLOUD_SECRET_KEY` † |
| 阶跃星辰 Step Plan（国内站/国际站） | 月度 Credit 窗口＋重置/到期 | `STEP_PLAN_API_KEY` |
| OpenKodo | 5 小时/7 天/月度三窗口 | `OPENKODO_API_KEY` |
| ClinePass | 5 小时/周/月三窗口 | `CLINE_API_KEY` |
| ZenMux | 5 小时＋周窗口 | `ZENMUX_MANAGEMENT_API_KEY` † |
| NanoGPT | 周窗口（有试用额度时加月窗口） | `NANOGPT_API_KEY` |
| Synthetic | 周窗口 | `SYNTHETIC_API_KEY` |
| Ollama Cloud | session＋周窗口，或月度 credits | `OLLAMA_API_KEY` |
| Vercel AI Gateway Token Pass | 5 小时＋月度窗口；没订 Token Pass 显示预付余额 | `AI_GATEWAY_API_KEY` |
| Fireworks Nexus（`fireworks-nexus`） | 5 小时滚动窗＋月窗 | `FIREWORKS_API_KEY` |
| Mistral Vibe | 5 小时/周/月窗口；API allowance 在悬停明细 | `MISTRAL_API_KEY` |
| 自建网关 New API / One API / Sub2API（含 PackyCode、PackyAPI、AnyRouter、AgentRouter 及自建站） | 站点上报的额度池/窗口 | `CUSTOM_GATEWAY_BASE_URL`＋`CUSTOM_GATEWAY_API_KEY` † |

† 需要模型 Key 之外的额外凭据：在**插件 → bottom-info-bar → 额度凭据**里填，或填 DSH 凭据 / 同名环境变量。其余全部复用 DSH 里已有的登录态或推理 Key。

### 余额（6）

| 服务商 | 信息栏显示什么 | 凭据 |
| --- | --- | --- |
| DeepSeek | 真实余额（悬停展开充值/赠金） | DSH 设置 → 模型里的 Key |
| Moonshot / Kimi（国际站＋中国站，分账） | 真实余额 | `MOONSHOT_API_KEY` |
| OpenRouter | 真实 credits 余额 | `OPENROUTER_API_KEY` |
| 阶跃星辰 StepFun（按量） | 真实余额 | `STEPFUN_API_KEY` |
| 小米 MiMo（按量） | 真实余额 | `XIAOMI_API_KEY` |
| OpenAI | 估算余额，明确标注为估算 | DSH 设置 → 模型里的 Key |

### 云账单（5）

| 服务商 | 信息栏显示什么 | 凭据 |
| --- | --- | --- |
| Together | 本月花费 | `TOGETHER_API_KEY` |
| Fireworks（平台按量） | 本月花费 | `FIREWORKS_API_KEY` |
| Cloudflare AI Gateway / Workers AI | 本月花费 | `CLOUDFLARE_API_KEY`＋`CLOUDFLARE_ACCOUNT_ID` |
| Hugging Face | 本月花费 | `HF_TOKEN` |
| AWS Bedrock | 本月花费 | `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` |

<details>
<summary><b>已识别、无公开账户数据（只显示模型＋本地账本）</b></summary>

Ant Ling、Anthropic Claude、Azure OpenAI、Baseten、Cerebras、GitHub Copilot、Google Gemini、Google Vertex AI、Groq、NVIDIA、xAI、百度千帆、科大讯飞 Astron、商汤 SenseNova、京东云 Token Plan、华为云 MaaS、天翼云星辰、七牛云、网易有道智云、优刻得 UCloud / Compshare、豆包、Trae、CodeBuddy、WorkBuddy（国内＋国际）、Qoder / Qoder CN、百度 Comate、Cubence、RightCode、YesCode、AICodeMirror、Cursor、Antigravity、Devin / Windsurf、Augment、JetBrains AI、Zed、Replit、Lovable、v0、Perplexity、Amp、Kilo、Venice、硅基流动（国际＋中国）、PPIO、302.AI、Radius、TypeSafe、Meta、国家超算互联网 SCNet Token Plan、美团 LongCat、ModelScope 魔搭、快手 KwaiKAT / StreamLake。

这些家没有可由常规推理凭据安全读取的官方额度/余额接口，插件显示模型、记本地账本，并把话说清楚；官方放出只读用量接口后就升进上面三张表。逐家说明见 [docs/PROVIDER-COMPATIBILITY.md](docs/PROVIDER-COMPATIBILITY.md)。

</details>

## 它显示什么

信息栏跟随当前会话，按服务商自动选择三种口径之一（互斥，不用手动切）：**余额制**显示官方接口的真实余额，**订阅制**显示各额度窗口剩余额度与重置倒计时（额度用尽时窗口仍显示 0%，不会从信息栏消失，并标红提示「低」），**云账单制**显示官方账单接口的本月真实花费。之外还有本会话/今天/近 30 天/累计四档花费，以及时间、自定义文字等通用项。这四档都来自插件自己的账本，**从插件开始运行那一刻起记账**：装上之前（或清除账单之后）已经发生的调用不在其中，把鼠标停在花费上会写明统计起点；要整场会话的权威数字，请以服务商的余额或账单为准。余额制下把鼠标停在余额上，会展开「充值余额 / 赠金余额」两行明细，赠送的那部分不再是糊涂账。

**DSH 0.2.2 起提供新版原生统计按钮**：原生那一行在上、插件账户信息在下。点击插件信息行的任意字段仍可切换**完整/简洁**，保留原来的高度收合与淡出动画：完整显示原生行，简洁把它收起。原生两个按钮保留自己的点击行为，点开是 Harness 的明细弹窗；也可以在插件设置页分别隐藏这两个原生按钮。上下文圆环继续保留现有明细和插件设置。

**旧宿主**仍保留点击信息栏切换**完整/简洁**：完整显示旧统计行，简洁收起它；插件字段在两种模式下一致。兼容方式通过实际扩展入口判断，不依赖版本号猜测。

## 安装

最推荐：打开 DSH 的插件页 → **添加插件**，在「包名或地址」里填 npm 包名——DSH 会直接从 npm 下载已发布的版本，不用敲命令，也不用构建：

```
dsh-bottom-info-bar
```

习惯用终端？命令行装的是同一个包：

```bash
dsh plugin --profile web add dsh-bottom-info-bar
```

想跑默认分支上的最新代码而不是已发布的版本，就在同一个输入框里填仓库地址：

```
https://github.com/songoao25/dsh-bottom-info-bar
```

然后**重启 DSH**（插件在宿主启动时组合，只刷新页面不够）。桌面客户端请使用**插件 → 添加插件**；它的配置由客户端管理，不能通过命令行安装。其他装法（含 Windows PowerShell）与排障见 [docs/INSTALL.md](docs/INSTALL.md)。

上下文占用圆环保留原生悬浮提示，点击可打开统计面板。提示和面板都显示在底栏外层，避免出现时改动底栏内部。

## 设置

插件设置都在**插件 → bottom-info-bar**，改完自动保存。整页沿用 DSH 0.2.2 的卡片体系：每个区块一张卡，带标题和一句话摘要，卡与卡之间用留白分隔，没有分隔线。**要显示的信息**收纳所有显示开关与配色，按原生信息 / 插件信息分组、各自可折叠，并支持整页搜索；提醒信息直接以软底胶囊显示在信息栏上，不再有开关。**额度凭据**默认折叠，**账单数据**负责导出与清除，**版本与更新**提供更新方式与回滚。重置显示项或颜色不会改动 Harness 原生按钮的偏好。

![要显示的信息：全部显示开关与配色，分组可折叠](assets/settings-plugin.zh-CN.webp)

「插件信息」里再按计费方式分块——你用哪种服务，就只看哪一块，哪几项有数据的说明写在块标题旁。时间与日期、订阅窗口百分比方向、额度凭据、账单数据是独立的卡片：

![时间与日期：只设时区](assets/settings-time.zh-CN.webp)

API 密钥填在 DSH 的**设置 → 模型**；订阅类（Codex、OpenCode、小米 Token Plan、Command Code、MiniMax、智谱、Kimi For Coding、OpenKodo、ClinePass、阶跃星辰 Step Plan、NanoGPT、Synthetic、Ollama Cloud、Vercel Token Pass、Fireworks Nexus、Mistral Vibe）读本机登录或 DSH 里配的推理 Key 直接查额度（MiniMax 那把需是 Subscription Key），不在用的套餐不会出现在信息栏，也不用再在插件页填任何东西。只有阿里 Token Plan（中国站/国际站，含 Team 版）、火山方舟 Agent/Coding Plan、腾讯云 Token Plan、ZenMux 与自建 New API / One API / Sub2API 网关例外：要另配阿里云 AccessKey——`ALIBABA_CLOUD_ACCESS_KEY_ID` / `ALIBABA_CLOUD_ACCESS_KEY_SECRET`（RAM 用户即可），或火山引擎 AccessKey——`VOLC_ACCESS_KEY` / `VOLC_SECRET_KEY`（IAM 子用户授 `ArkReadOnlyAccess` 即可），或腾讯云 SecretId/SecretKey——`TENCENTCLOUD_SECRET_ID` / `TENCENTCLOUD_SECRET_KEY`（子用户授 TokenHub 只读权限即可），或 ZenMux Management API Key——`ZENMUX_MANAGEMENT_API_KEY`，或网关站点地址与 API Key——`CUSTOM_GATEWAY_BASE_URL` / `CUSTOM_GATEWAY_API_KEY`，在**插件设置页的「额度凭据」**里填（默认折叠），也可以填在 DSH 凭据或同名环境变量里。网关 Key 只发往你填的站点地址。Vercel AI Gateway 订了 Token Pass 时显示 5 小时与月度窗口（剩余额度与独立的预付余额在悬停明细里；无 5 小时窗的 Token Pass Plus 显示剩余额度），没订时显示预付 credits 余额。Fireworks Nexus 在 provider id `fireworks-nexus` 下显示 5 小时滚动窗与月窗（默认 `fireworks` id 与平台账单同 Key，保持账单口径）。Mistral Vibe 显示 5 小时、周与月度 Vibe 窗口（独立的 API allowance 剩余在悬停明细里）。已识别但官方没放用量接口的服务商会明确提示无公开账户数据，绝不借用别家的数据，也不显示假 0%。

Codex 要多说一句：它的数字窗口是通过 Codex 官方客户端使用的内部用量接口读取的，该接口没有公开文档，OpenAI 未来可能调整或关闭。介意的用户可以不登录 Codex CLI（或删除 `~/.codex/auth.json`），届时 Codex 只显示套餐信息。

## DSH Go

v1.25.0 起，信息栏与设置页同样适配 **DSH Go**（DeepSeek Harness 的触屏宿主）——还是同一个包，不用另装，靠宿主的实时布局信号识别，不看版本号。在 Go 里，账户信息行变成与输入框同材质的卡片，整条栏是一个触控目标；桌面端靠悬停提示展示的明细，在触屏上改为点开一张可展开的明细卡，因为触屏没有悬停。Go 宽屏窗口还会多出两列花费：今天与近 30 天。

## 花费与更新

账本需要 DSH 内部运行环境为 Node.js 22.13 或更新版本。账目和历史会话保存在本机磁盘，按需分批读取，导出直接下载。升级会迁移旧账，但保留旧文件供恢复核对；详见 [账本存储与恢复](docs/LEDGER.md)。

每次模型响应记一条（用量 × 单价，单价在响应完成时锁定），重启不丢。插件每次随 DSH 启动检查一次新版本：**全自动更新**（默认）下载好等你重启生效，**手动更新**只提示不下载；新版有问题可以在设置页回滚到上一版。新服务商适配或大版本更新生效后，信息栏会多一句更新亮点，点 × 关闭不再出现；历次亮点在设置页「版本与更新」的更新记录里可查。账本只记 token 与金额，不记对话内容；数据存放在本端 `DSH_HOME` 下的 `dsh-bottom-info-bar/` 目录（默认 `~/.dsh/dsh-bottom-info-bar/`，可用 `DSH_BOTTOM_INFO_BAR_DATA_DIR` 覆盖），卸载不删——要清零去设置页的账单数据里导出或清除。

## 卸载与回退

在 DSH 插件页移除（或 `dsh plugin --profile web remove dsh-bottom-info-bar`）后**重启 DSH**：原生统计栏会自动恢复，插件代码不留残留。账本是有意保留的——想彻底清零，先在设置页「账单数据」里导出或清除，再卸载。只想退回上一版的话，在有新版本等待重启时、以及更新失败后，设置页的更新区会给出**回滚到上一版**。细节见 [docs/INSTALL.md](docs/INSTALL.md)。

## 常见问题

**信息栏显示「未配置」或「刷新失败」，是坏了吗？**

不是。读不到数据时信息栏会保留上一份成功快照，绝不显示假的 0%。先确认装好后**重启过 DSH**（只刷新页面不够）。把鼠标停在出问题的字段上能看到原因；触屏宿主（DSH Go）没有悬停，改看插件设置页。各服务商的凭据配置见 [docs/INSTALL.md](docs/INSTALL.md)。

**阿里 Token Plan 照文档配了 AccessKey，还是「刷新失败」？**

多半是授权没配全——只授 `AliyunTokenPlanReadOnlyAccess` 不够。请由主账号为该 RAM 用户完成：

1. 在 RAM 控制台**同时**授予系统策略 `AliyunTokenPlanReadOnlyAccess` 与 `AliyunBSSReadOnlyAccess`；
2. 到百炼控制台「账号管理」给该 RAM 用户分配管理员或订阅套餐权限——只授系统策略、漏掉这步分配，额度照样读不到（信息栏就会报刷新失败）；
3. 个人版的月度百分比走控制台链路，还需一个自定义策略授予 `modelstudio:GenerateCLIAccessToken`。

另外，推理套餐 Key（`sk-sp-…`）只能推理、读不到额度，必须改用阿里云 AccessKey（`ALIBABA_CLOUD_ACCESS_KEY_ID` / `ALIBABA_CLOUD_ACCESS_KEY_SECRET`），填在插件设置页「额度凭据」（默认折叠），或 DSH 凭据 / 同名环境变量。信息栏悬停只给笼统的「重新授权」提示，上面这份完整授权清单在设置页「额度凭据」卡片里也能看到；逐步说明见 [docs/INSTALL.md](docs/INSTALL.md)。

## 语言

插件内置简体中文、繁体中文、英语、日语、韩语、西班牙语、葡萄牙语、法语、德语、意大利语、俄语、印地语和印度尼西亚语。默认跟随 DSH 的语言；也可以在本插件设置页的**语言**中单独选择，选择会保存在当前浏览器。墨西哥西班牙语、巴西葡萄牙语等地区变体使用对应的内置语言；不支持的语言显示英语。

## 开发

- 构建：`npm run build`
- 测试：`node tests/run-all.mjs`
- 贡献：[CONTRIBUTING.md](CONTRIBUTING.md)

## 社区

### 加入内测群 DeepThinking

<img src="assets/wechat-group.png" width="200" alt="微信群 DeepThinking 二维码">

问题和需求群里反馈解决得最快——扫码进内测群，直接说遇到的问题或者想要的功能，我们会优先安排。二维码有有效期，扫不动了就在 issue 里说一声。

## 致谢

感谢每一位提交代码、反馈问题的朋友。

<a href="https://github.com/ObnubiladO"><img src="https://github.com/ObnubiladO.png?size=80" width="40" alt="ObnubiladO" title="ObnubiladO"></a> <a href="https://github.com/Guochaoo"><img src="https://github.com/Guochaoo.png?size=80" width="40" alt="Guochaoo" title="Guochaoo"></a> <a href="https://github.com/mrxxx66"><img src="https://github.com/mrxxx66.png?size=80" width="40" alt="mrxxx66" title="mrxxx66"></a> <a href="https://github.com/xyzs996"><img src="https://github.com/xyzs996.png?size=80" width="40" alt="xyzs996" title="xyzs996"></a> <a href="https://github.com/5643023"><img src="https://github.com/5643023.png?size=80" width="40" alt="5643023" title="5643023"></a> <a href="https://github.com/AUXUWA"><img src="https://github.com/AUXUWA.png?size=80" width="40" alt="AUXUWA" title="AUXUWA"></a> <a href="https://github.com/Amor-ai"><img src="https://github.com/Amor-ai.png?size=80" width="40" alt="Amor-ai" title="Amor-ai"></a> <a href="https://github.com/Attack825"><img src="https://github.com/Attack825.png?size=80" width="40" alt="Attack825" title="Attack825"></a> <a href="https://github.com/Chaos-ting"><img src="https://github.com/Chaos-ting.png?size=80" width="40" alt="Chaos-ting" title="Chaos-ting"></a> <a href="https://github.com/HisenWeb"><img src="https://github.com/HisenWeb.png?size=80" width="40" alt="HisenWeb" title="HisenWeb"></a> <a href="https://github.com/PuerJJJ"><img src="https://github.com/PuerJJJ.png?size=80" width="40" alt="PuerJJJ" title="PuerJJJ"></a> <a href="https://github.com/Superhero-king"><img src="https://github.com/Superhero-king.png?size=80" width="40" alt="Superhero-king" title="Superhero-king"></a> <a href="https://github.com/The-Iron-Axe"><img src="https://github.com/The-Iron-Axe.png?size=80" width="40" alt="The-Iron-Axe" title="The-Iron-Axe"></a> <a href="https://github.com/Vergil-long"><img src="https://github.com/Vergil-long.png?size=80" width="40" alt="Vergil-long" title="Vergil-long"></a> <a href="https://github.com/ddfrcsf-code"><img src="https://github.com/ddfrcsf-code.png?size=80" width="40" alt="ddfrcsf-code" title="ddfrcsf-code"></a> <a href="https://github.com/hu77baba-del"><img src="https://github.com/hu77baba-del.png?size=80" width="40" alt="hu77baba-del" title="hu77baba-del"></a> <a href="https://github.com/jt-at-home"><img src="https://github.com/jt-at-home.png?size=80" width="40" alt="jt-at-home" title="jt-at-home"></a> <a href="https://github.com/momusticks"><img src="https://github.com/momusticks.png?size=80" width="40" alt="momusticks" title="momusticks"></a> <a href="https://github.com/seudut"><img src="https://github.com/seudut.png?size=80" width="40" alt="seudut" title="seudut"></a> <a href="https://github.com/time1337qaq-jpg"><img src="https://github.com/time1337qaq-jpg.png?size=80" width="40" alt="time1337qaq-jpg" title="time1337qaq-jpg"></a> <a href="https://github.com/x1902016396-cell"><img src="https://github.com/x1902016396-cell.png?size=80" width="40" alt="x1902016396-cell" title="x1902016396-cell"></a> <a href="https://github.com/xiaijiangxue"><img src="https://github.com/xiaijiangxue.png?size=80" width="40" alt="xiaijiangxue" title="xiaijiangxue"></a> <a href="https://github.com/xsstomy"><img src="https://github.com/xsstomy.png?size=80" width="40" alt="xsstomy" title="xsstomy"></a> <a href="https://github.com/xuezhaoyu"><img src="https://github.com/xuezhaoyu.png?size=80" width="40" alt="xuezhaoyu" title="xuezhaoyu"></a> <a href="https://github.com/youjieze0"><img src="https://github.com/youjieze0.png?size=80" width="40" alt="youjieze0" title="youjieze0"></a> <a href="https://github.com/koebuta"><img src="https://github.com/koebuta.png?size=80" width="40" alt="koebuta" title="koebuta"></a> <a href="https://github.com/369962101-netizen"><img src="https://github.com/369962101-netizen.png?size=80" width="40" alt="369962101-netizen" title="369962101-netizen"></a>

**代码** [@ObnubiladO](https://github.com/ObnubiladO) [@Guochaoo](https://github.com/Guochaoo) [@mrxxx66](https://github.com/mrxxx66) [@xyzs996](https://github.com/xyzs996) [@koebuta](https://github.com/koebuta) [@369962101-netizen](https://github.com/369962101-netizen)

**反馈** [@5643023](https://github.com/5643023) [@AUXUWA](https://github.com/AUXUWA) [@Amor-ai](https://github.com/Amor-ai) [@Attack825](https://github.com/Attack825) [@Chaos-ting](https://github.com/Chaos-ting) [@HisenWeb](https://github.com/HisenWeb) [@PuerJJJ](https://github.com/PuerJJJ) [@Superhero-king](https://github.com/Superhero-king) [@The-Iron-Axe](https://github.com/The-Iron-Axe) [@Vergil-long](https://github.com/Vergil-long) [@ddfrcsf-code](https://github.com/ddfrcsf-code) [@hu77baba-del](https://github.com/hu77baba-del) [@jt-at-home](https://github.com/jt-at-home) [@momusticks](https://github.com/momusticks) [@seudut](https://github.com/seudut) [@time1337qaq-jpg](https://github.com/time1337qaq-jpg) [@x1902016396-cell](https://github.com/x1902016396-cell) [@xiaijiangxue](https://github.com/xiaijiangxue) [@xsstomy](https://github.com/xsstomy) [@xuezhaoyu](https://github.com/xuezhaoyu) [@youjieze0](https://github.com/youjieze0) [@koebuta](https://github.com/koebuta)

## 许可证

本项目及作者个人全部开源项目均采用 [MITNC-1.0（MIT + No Claude）](LICENSE) 许可证。

[MIT](LICENSE) © 2026 songoao25

节假日计价已覆盖国务院公布的 2026 年中国放假调休日期。后续年份需在年度通知公布后更新日历；未收录年份使用周一至周五/周末规则。调休上班的周末仍为空闲价，已冻结的历史费用保持不变。
