# 底部信息栏

[![npm 版本](https://img.shields.io/npm/v/dsh-bottom-info-bar)](https://www.npmjs.com/package/dsh-bottom-info-bar)
[![npm 下载量](https://badgen.net/npm/dt/dsh-bottom-info-bar?label=downloads)](https://www.npmjs.com/package/dsh-bottom-info-bar)
[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)
[![CI](https://github.com/songoao25/dsh-bottom-info-bar/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/songoao25/dsh-bottom-info-bar/actions/workflows/ci.yml)

[English](README.md) | **简体中文**

DeepSeek Harness（DSH）插件：把输入框下面那行统计换成一行信息栏，显示服务商和模型、余额或套餐额度、高峰/空闲时段，以及这个会话花了多少。

![信息栏完整模式](assets/bar-full.zh-CN.webp)

## 安装

在 DSH 插件页点 **添加插件**，填：

```
dsh-bottom-info-bar
```

或者用终端：

```bash
dsh plugin --profile web add dsh-bottom-info-bar
```

装完**重启 DSH**。只刷新页面不行，插件是宿主启动时加载的。

- 想用 `main` 上的最新代码而不是 npm 发布版，就在同一个框里填 `https://github.com/songoao25/dsh-bottom-info-bar`。
- 桌面客户端用 **插件 → 添加插件**，命令行装不进客户端的配置。
- 账本需要 DSH 内置的 Node.js 版本不低于 22.13。
- Windows PowerShell、其他装法和排障见 [docs/INSTALL.md](docs/INSTALL.md)。

## 显示什么

- 当前会话的**服务商和模型**。
- 账户信息按服务商自动选一种，不用手动切：
  - **套餐额度**：每个窗口还剩多少，带重置倒计时。用完的窗口不会消失，显示 0% 并标红。
  - **余额**：服务商接口返回的真实余额。鼠标停上去能看到充值和赠金分开的明细。
  - **云账单**：服务商账单接口的本月花费。
- **花费**：本会话、今天、近 30 天、累计。这是插件自己记的账，从装上那一刻开始算，之前的调用不在里面；鼠标停上去能看到从哪天开始记的。插件没有某个模型的价格时只记 token，金额留空，不显示 0。要准数请看服务商账单。
- 按时段计价的**高峰/空闲**状态。已收录 2026 年国务院放假调休安排，之后的年份等通知出来再补。
- 时间、日期、自定义文字，想要就打开。
- 点信息栏切换完整/简洁。DSH 0.2.2 及以上，完整模式会在插件这行上面显示 Harness 原生的活动和用量两个按钮，两个按钮都能在设置里单独隐藏。
- **DSH Go**（触屏版）也能用，同一个包。桌面上悬停才看到的明细，在 Go 里点一下展开；宽屏窗口多两列：今天和近 30 天花费。

## 支持的服务商

按 Ctrl/Cmd+F 搜你的服务商。名单取自 `src/constants.js` 里的服务商登记表和 [docs/PROVIDER-COMPATIBILITY.md](docs/PROVIDER-COMPATIBILITY.md)：**共 92 家**，套餐额度 43 家、余额 29 家、云账单 13 家、无公开账户数据 7 家。

「凭据」一列是插件读取的变量名，大多就是你在 **DSH → 设置 → 模型** 里已经填过的模型 Key。带 † 的要另外准备：填在 **插件 → bottom-info-bar → 额度凭据**，或 DSH 凭据、同名环境变量里。

### 套餐额度（43）

<details>
<summary>展开全部 44 家</summary>

| 服务商 | 信息栏显示 | 凭据 |
| --- | --- | --- |
| ChatGPT / Codex | 5 小时、周 | Codex CLI 登录（无变量） |
| OpenCode Go | 5 小时、周、月 | `OPENCODE_GO_API_KEY` |
| 智谱 GLM Coding Plan | 5 小时、周；月度 MCP 额度 | `ZAI_API_KEY` / `ZAI_CODING_CN_API_KEY` |
| 小米 MiMo Token Plan（CN / SGP / AMS） | 月度 Credits | `XIAOMI_TOKEN_PLAN_CN_API_KEY`（`_SGP_`、`_AMS_`） |
| Command Code | 5 小时、周、月度 Credits | `COMMAND_CODE_API_KEY` |
| MiniMax（国际 / 国内） | 5 小时、周 | `MINIMAX_API_KEY` / `MINIMAX_CN_API_KEY`（Subscription Key） |
| Kimi For Coding | 5 小时、月总额、月 Code | `KIMI_API_KEY` |
| 阿里 Qwen Token Plan（中国站 / 国际站，个人版 / Team） | 月度 Credits | `ALIBABA_CLOUD_ACCESS_KEY_ID` + `ALIBABA_CLOUD_ACCESS_KEY_SECRET` † |
| 火山方舟 Agent / Coding Plan | 5 小时、周、月 | `VOLC_ACCESS_KEY` + `VOLC_SECRET_KEY` † |
| 腾讯云 Token Plan 个人版 | 月度，两个池合并 | `TENCENTCLOUD_SECRET_ID` + `TENCENTCLOUD_SECRET_KEY` † |
| 阶跃星辰 Step Plan（国内 / 国际） | 月度 Credits；老 Coding Plan 另有 5 小时、周 | `STEP_PLAN_API_KEY` |
| OpenKodo | 5 小时、7 天、月 | `OPENKODO_API_KEY` |
| ClinePass | 5 小时、周、月 | `CLINE_API_KEY` |
| ZenMux | 5 小时、周 | `ZENMUX_MANAGEMENT_API_KEY` † |
| NanoGPT | 周；试用期显示月 | `NANOGPT_API_KEY` |
| Synthetic | 周 | `SYNTHETIC_API_KEY` |
| Morph Ultra | 每日额度 | `MORPH_API_KEY` |
| Ollama Cloud | 5 小时和周，新套餐是月度 Credits | `OLLAMA_API_KEY` |
| Vercel AI Gateway | Token Pass 5 小时和月；没订 Token Pass 显示预付余额 | `AI_GATEWAY_API_KEY` |
| Fireworks Nexus | 5 小时、月（无重置时间） | `NEXUS_DSH_FIREWORKS_API_KEY` 或 `FIREWORKS_API_KEY` |
| Mistral Vibe | 5 小时、周、月 | `MISTRAL_API_KEY` |
| New API / One API / Sub2API 网关 | 你的站点返回什么额度就显示什么 | `CUSTOM_GATEWAY_BASE_URL` + `CUSTOM_GATEWAY_API_KEY` † |
| GitHub Copilot | 本月高级请求额度 | `COPILOT_GITHUB_TOKEN` |
| v0 | 本月包含的 credits | `V0_API_KEY` |
| Qoder | 本月套餐用量 | `QODER_PERSONAL_ACCESS_TOKEN` † |
| Qoder CN | 本月套餐用量 | `QODERCN_PERSONAL_ACCESS_TOKEN` † |
| Cursor | 本月包含用量 | 本机 Cursor 登录，或 `CURSOR_SESSION_TOKEN` † |
| Trae | 本月 credits | Trae CLI 登录，或 `TRAE_SESSION` † |
| CodeBuddy | 本月 credits | 本机登录，或 `CODEBUDDY_ACCESS_TOKEN` † |
| WorkBuddy（国内 / 国际） | 本月 credits | 本机登录，或 `WORKBUDDY_ACCESS_TOKEN` / `WORKBUDDY_GLOBAL_ACCESS_TOKEN` † |
| 国家超算互联网 SCNet Token Plan | 本月 credits | `SCNET_CONSOLE_COOKIE` † |
| 美团 LongCat | 当前资源包 | `LONGCAT_SESSION_COOKIE` † |
| JetBrains AI | 本月 AI credits | 本机 JetBrains IDE 登录 |
| Zed | 当前周期的编辑预测额度 | `ZED_CREDENTIALS` † |
| Devin / Windsurf | 日额度、周额度 | `WINDSURF_SESSION` †，或本机 Windsurf 缓存 |
| Augment | 本月 credits | 本机 Augment 登录，或 `AUGMENT_SESSION_COOKIE` † |
| Antigravity | 5 小时、周 | 登录 `agy` 后执行 `agy usage --json` |
| Perplexity | 本月循环 credits | `PERPLEXITY_SESSION_TOKEN` † |
| Google | Gemini CLI 里最紧的模型额度 | 本机 Gemini CLI 登录 |
| 百度千帆 | Token Plan 个人版用量 | `QIANFAN_CONSOLE_COOKIE` † |
| 商汤 SenseNova | 5 小时和 7 天积分池 | `SENSENOVA_REFRESH_TOKEN` † |
| 百度 Comate | 月度积分 | `COMATE_CONSOLE_COOKIE` † |
| Meta | Muse Code 的 5 小时和周额度 | 本机 Muse Code 登录，或 `muse usage --json` |
| 天翼云 | 当前 Token Plan 已用比例 | `CTYUN_SESSION_COOKIE` † |

- **Codex** 的窗口数据来自 OpenAI 自家 Codex 客户端用的内部接口，没有公开文档，OpenAI 随时可能改或关。不想依赖它，就退出 Codex CLI 登录（或删掉 `~/.codex/auth.json`），信息栏只显示套餐名。
- **GitHub Copilot** 的剩余高级请求来自 VS Code Copilot 官方客户端用的内部接口，没有公开文档，GitHub 随时可能改或关。
- **v0** 读 `GET https://api.v0.dev/v1/user/billing`。没有月度总额，或结转后剩余高于月度总额时，信息栏改显示剩余 credits。官方定价把这些 credits 按美元计。
- **Qoder** 和 **Qoder CN** 走官方 CLI 的流程：先用个人访问令牌换 job token，再读套餐用量。两站账号不通。模型 Key 读不了。
- **Fireworks Nexus** 要把 provider id 设成 `fireworks-nexus` 才显示。默认的 `fireworks` 用同一把 Key，显示的是平台账单。
- **火山方舟** 接受自定义 provider `volcengine-ark`、`ark-agent-plan`、`ark-coding-plan`，官方 `dsh-volcengine-plugin` 的 `volcengine`，以及 ArkCLI 的 `arkcli-agent-plan`、`arkcli-agent-plan-team`、`arkcli-coding-plan`、`arkcli-coding-plan-team`。ArkCLI 的 Agent Plan 与 Coding Plan provider 会直接查询对应套餐的额度接口。
- **网关**包括 PackyCode、AnyRouter、AgentRouter 和自建站点。Key 只发往你填的站点地址。
- **TypeSafe** 用控制台 Cookie 读 `GET https://console.typesafe.ai/api/billing/overview`，显示 `billing.balance` 美元余额。模型 Key 读不了。没带会话时这个接口返回 401。
- **Lovable** 走官方工作区接口。Business 或 Enterprise 的 Key 需要 `workspaces:read`，先列出工作区，再读 `GET /v1/workspaces/{id}/credits/balance` 的 `available_credits`。信息栏显示这些 credits。每日免费 credits 和美元钱包不计入。Key 能看到多个工作区时，不猜用哪一个。
- **Cursor、Trae、CodeBuddy、WorkBuddy、SCNet、LongCat、Zed、Windsurf、Augment 和 Perplexity** 读的是已登录会话。模型 API Key 读不了这些数字。本机应用登录仍是明文时，插件每次刷新都会重新读取。否则在额度凭据里粘贴会话。值只保存在 DSH 凭据里。会话过期后，信息栏保留上一份读数，并提示重新登录。这些接口是官方应用或控制台自己在用的，没有公开文档，厂商随时可能改。
- **JetBrains AI** 读 IDE 在 AI Assistant 用过之后写下的额度文件。**Antigravity** 调用官方 `agy usage --json`。这两家都不需要粘贴 Cookie。
- **Google** 读本机 `~/.gemini/oauth_creds.json` 里的 Gemini CLI 登录，需要时用本机已安装的 Gemini CLI 里的 OAuth 客户端续期 access token，再显示 `retrieveUserQuota` 里最紧的模型额度。插件自己不带这份客户端。Gemini API Key 读不了。Vertex 仍是另一家。
- **百度千帆** 用 `QIANFAN_CONSOLE_COOKIE` 读控制台的 Token Plan 个人版用量。模型 Key 会被转到登录页。响应里可能带套餐 API Key，插件会丢掉。
- **商汤 SenseNova** 用 `SENSENOVA_REFRESH_TOKEN` 换短期控制台令牌，再读默认积分池的 5 小时和 7 天窗口。refresh token 每次会轮换，插件会保存新的。只贴大约 3 小时就过期的 access token 不够。
- **百度 Comate** 用带 `BDUSS` 的 Cookie 读 `GET https://comate.baidu.com/api/user/agent/balance`。信息栏把席位、增购、赠送和独立积分包加在一起。只贴 License 读不到。没带 Cookie 时接口返回 `UNAUTHORIZED`。
- **Meta** 在 DSH 里是 Muse Code 订阅。本机有 `muse usage --json` 时先跑这条命令。否则用本机 Muse 登录去调 `POST https://api.meta.ai/muse-code/key`，只在返回里带了 `subs_usage` 时才显示。缺窗口就空着，不发模型请求。
- **硅基流动国际站** 用控制台 Cookie 读 `GET https://cloud.siliconflow.com/biz-server/api/v1/user/info`，显示美元 `totalBalance`。`GET https://api.siliconflow.com/v1/user/info` 现查返回 410。没带会话时控制台会跳到登录页。
- **豆包** 用火山引擎 `QueryBalanceAcct` 读账户可用余额。模型 Key 读不了。这个数字是火山引擎账户余额，也会付给火山引擎的其他产品。
- **天翼云** 用控制台 Cookie 读 `GET https://ctxirang.ctyun.cn/maas/modelService/programming/plan/order/list` 的 `selfDevUsage.usagePercentage`。没有会话时接口返回登录超时。模型 Key 读不了。

</details>

### 余额（29）

| 服务商 | 信息栏显示 | 凭据 |
| --- | --- | --- |
| DeepSeek | 余额；悬停分充值和赠金 | `DEEPSEEK_API_KEY`，或 DSH 桌面端内置账号 |
| Moonshot / Kimi（国际站 / 中国站） | 余额，两站分开算 | `MOONSHOT_API_KEY` |
| OpenRouter | 剩余 Credits | `OPENROUTER_API_KEY` |
| 阶跃星辰（按量） | 余额 | `STEPFUN_API_KEY` |
| 小米 MiMo（按量） | 余额 | `XIAOMI_API_KEY` |
| PPIO | 余额 | `PPIO_API_KEY` |
| Venice | 美元余额 | `VENICE_API_KEY` |
| Cubence | 美元余额 | `CUBENCE_API_KEY` |
| Radius | 可用美元余额 | `RADIUS_API_KEY` |
| YesCode | 余额；组织 Key 显示当日剩余 | `YESCODE_API_KEY` |
| Kilo Code | 余额 | `KILO_API_KEY` |
| ModelScope 魔搭 | 剩余魔粒，不是人民币 | `MODELSCOPE_API_KEY` |
| Amp | 用量文本里的剩余美元余额 | `AMP_API_KEY` |
| 科大讯飞 Astron | 人民币余额 | `XFYUN_CLI_TOKEN` † |
| 硅基流动中国站 | 中国站控制台的人民币余额 | `SILICONFLOW_CN_SESSION_COOKIE` † |
| TypeSafe | 控制台账单页的美元余额 | `TYPESAFE_SESSION_COOKIE` † |
| Lovable | 工作区剩余 credits，不是美元 | `LOVABLE_API_KEY` † |
| RightCode | 美元账户余额 | `RIGHTCODE_API_KEY` |
| AICodeMirror | 订阅余额加按量余额，人民币 | `AICODEMIRROR_SESSION_COOKIE` † |
| 硅基流动国际站 | 国际站控制台的美元余额 | `SILICONFLOW_SESSION_COOKIE` † |
| 豆包 | 火山引擎账户可用余额，人民币 | `DOUBAO_ACCESS_KEY` + `DOUBAO_SECRET_KEY` †，或火山方舟 AK/SK |
| 华为云 MaaS | 现金余额减去欠费，人民币。不是 Token Plan 剩余 token | `HUAWEICLOUD_ACCESS_KEY` + `HUAWEICLOUD_SECRET_KEY` † |
| 优刻得 UCloud | 账户可用余额，人民币 | `UCLOUD_PUBLIC_KEY` + `UCLOUD_PRIVATE_KEY` † |
| 302.AI | 美元账户余额 | `AI302_REFRESH_TOKEN` † |
| StreamLake | 按量钱包余额 | `STREAMLAKE_SESSION_COOKIE` † |
| 网易有道智云 | 本期套餐剩余额度加加油包余额，人民币 | `YOUDAO_SESSION_COOKIE` † |
| 蚂蚁百灵 | 可用余额，人民币 | `ANTLING_SESSION_COOKIE` † |
| Cerebras | 预付余额，美元 | `CEREBRAS_SESSION_COOKIE` † |
| Atlas Cloud | 美元账户余额。Coding Plan 点数是独立额度，不在余额内 | `ATLASCLOUD_API_KEY` |

### 云账单（13）

| 服务商 | 信息栏显示 | 凭据 |
| --- | --- | --- |
| Together | 本月花费 | `TOGETHER_API_KEY` |
| Fireworks | 本月花费 | `FIREWORKS_API_KEY` |
| Cloudflare AI Gateway / Workers AI | 本月花费 | `CLOUDFLARE_API_KEY` + `CLOUDFLARE_ACCOUNT_ID` |
| Hugging Face | 本月花费 | `HF_TOKEN` |
| AWS Bedrock | 本月花费 | `AWS_ACCESS_KEY_ID` + `AWS_SECRET_ACCESS_KEY` |
| OpenAI | 组织本月花费，来自 OpenAI 官方 Costs API。要用 Admin Key（`sk-admin-…`），普通 API Key 读不了费用 | `OPENAI_ADMIN_KEY` † |
| Anthropic | 本月花费。要用 Admin Key（`sk-ant-admin01-…`）。当天的 UTC 日要等当天结束才计入 | `ANTHROPIC_ADMIN_KEY` † |
| xAI | 本计费周期应付金额，悬停里有预付余额。要用 Management Key | `XAI_MANAGEMENT_KEY` † |
| Baseten | 本月 Model APIs 花费 | `BASETEN_API_KEY` |
| 七牛云 | 当前 Key 的本月花费，按标准价 | `QINIU_API_KEY` |
| Groq | 控制台活动记录里的本月花费 | `GROQ_SESSION_TOKEN` † |
| Replit | 本账期用量成本，未扣 credits。要用 Enterprise Admin 的 `rpl_` Key | `REPLIT_ADMIN_KEY` † |
| Azure OpenAI | Cost Management 里的本月 Azure OpenAI 花费。要用带 Cost Management Reader 的 Entra 服务主体 | `AZURE_TENANT_ID` + `AZURE_CLIENT_ID` + `AZURE_CLIENT_SECRET` + `AZURE_SUBSCRIPTION_ID` † |

### 无公开账户数据（7）

这些服务商插件认得，但没有能稳定读到的用量或余额路径。信息栏显示模型和本地记的花费，并写明「无公开账户数据」，不会显示编出来的 0%。哪家放出只读用量接口，就挪到上面的表里。

<details>
<summary>展开全部 7 家</summary>

| 服务商 | 信息栏显示 | 凭据 |
| --- | --- | --- |
| Google Vertex AI | 模型 + 本地花费 | — |
| NVIDIA NIM | 模型 + 本地花费 | — |
| 京东云 Token Plan | 模型 + 本地花费 | — |
| Compshare | 模型 + 本地花费 | — |
| 快手 KwaiKAT | 模型 + 本地花费 | — |
| OpenDesign | 模型 + 本地花费 | — |
| BytePlus ModelArk | 模型 + 本地花费 | — |

</details>

## 配置

设置在 **插件 → bottom-info-bar**，改了立刻保存。

- **要显示的信息**：每个字段的开关和颜色，分原生信息和插件信息两组，可以搜索。插件信息按计费方式分块，只看你那家对应的一块就行。
- **额度凭据**：上面表里带 † 的 Key 填这里，默认折叠。存进 DSH 的凭据库，不写插件配置。
- **账单数据**：把账本导出成 CSV，或者清空。
- **版本与更新**：默认由本插件自动调度更新，可切到 **DSH 官方更新**（官方插件页手动更新）。默认模式下：npm 安装由本插件自动触发 DSH 的 `updateBundle` 落盘，同时同步 profile/lock；GitHub 分支、链接安装和旧宿主才由本插件自更新引擎替换文件（GitHub 分支自带备份/回滚，但可能被后续 pnpm 重算还原，建议改装 npm）。手动更新方式与本地回滚仍只在自更新引擎路径提供。较大的更新生效后，信息栏会出一句更新说明，点掉就不再出现；以前的说明在更新记录里能翻到。
- 另外还有：时区、额度显示已用还是剩余、显示货币。
- **语言**：默认跟随 DSH，也可以在这里单独选。内置简体中文、繁体中文、英语、日语、韩语、西班牙语、葡萄牙语、法语、德语、意大利语、俄语、印地语和印度尼西亚语，其他语言显示英语。

![要显示的信息：全部显示开关与配色，分组可折叠](assets/settings-plugin.zh-CN.webp)

![时间与日期：只设时区](assets/settings-time.zh-CN.webp)

**数据存在哪。** 每次模型回复记一笔账：token 数乘单价，单价在回复完成时锁定。不记对话内容。账本放在 `~/.dsh/dsh-bottom-info-bar/`（在 `DSH_HOME` 下，可用 `DSH_BOTTOM_INFO_BAR_DATA_DIR` 改位置），卸载插件也不会删。存储和恢复细节见 [docs/LEDGER.md](docs/LEDGER.md)。

Codex 要多说一句：它的数字窗口是通过 Codex 官方客户端使用的内部用量接口读取的，该接口没有公开文档，OpenAI 未来可能调整或关闭。介意的用户可以不登录 Codex CLI（或删除 `~/.codex/auth.json`），届时 Codex 只显示套餐信息。

## 花费与更新

账本需要 DSH 内部运行环境为 Node.js 22.13 或更新版本。账目和历史会话保存在本机磁盘，按需分批读取，导出直接下载。升级会迁移旧账，但保留旧文件供恢复核对；详见 [账本存储与恢复](docs/LEDGER.md)。

## 卸载

在 DSH 插件页移除，或运行 `dsh plugin --profile web remove dsh-bottom-info-bar`，然后重启 DSH，原生统计栏会回来。账本是故意留着的，想删干净就先去 **账单数据** 导出或清空。只想退回上一版的话，用更新区的 **回滚**。

## 常见问题

**信息栏显示「未配置」或「刷新失败」，是坏了吗？**

一般不是。先确认装完重启过 DSH。然后把鼠标停在那个字段上看原因（DSH Go 没有悬停，去设置页看）。刷新失败时信息栏会保留上一次读到的数。

**阿里 Qwen Token Plan 配了 AccessKey 还是「刷新失败」？**

多半是 RAM 用户权限没给全。用主账号做这三步：

1. RAM 控制台里同时授予 `AliyunTokenPlanReadOnlyAccess` 和 `AliyunBSSReadOnlyAccess`。
2. 百炼控制台「账号管理」里给这个 RAM 用户分配管理员或订阅套餐权限。漏了这步照样读不到额度。
3. 个人版要看月度百分比，再加一条自定义策略，允许 `modelstudio:GenerateCLIAccessToken`。

套餐 Key（`sk-sp-…`）只能调模型、读不了额度，所以 AccessKey 是必须的。详细步骤见 [docs/INSTALL.md](docs/INSTALL.md)。

**还是搞不定？** 提 issue，或者扫码进 DeepThinking 微信群。二维码会过期，扫不动了在 issue 里说一声。

<img src="assets/wechat-group.png" width="160" alt="DeepThinking 微信群二维码">

## 开发

- 构建：`npm run build`
- 测试：`node tests/run-all.mjs`
- 贡献：[CONTRIBUTING.md](CONTRIBUTING.md)

## 致谢

<!-- COMMUNITY-CREDITS:START -->

感谢每一位通过代码、报告、测试、建议和有价值的问题帮助项目的人。未直接合并的 PR 也可以获得如实致谢；这不是 Git 提交作者统计。

<a href="https://github.com/5643023"><img src="https://avatars.githubusercontent.com/u/164376427?s=80" width="40" height="40" alt="5643023" title="5643023"></a> <a href="https://github.com/The-Iron-Axe"><img src="https://avatars.githubusercontent.com/u/152763911?s=80" width="40" height="40" alt="The-Iron-Axe" title="The-Iron-Axe"></a> <a href="https://github.com/xuezhaoyu"><img src="https://avatars.githubusercontent.com/u/96915647?s=80" width="40" height="40" alt="xuezhaoyu" title="xuezhaoyu"></a> <a href="https://github.com/hu77baba-del"><img src="https://avatars.githubusercontent.com/u/275758860?s=80" width="40" height="40" alt="hu77baba-del" title="hu77baba-del"></a> <a href="https://github.com/Vergil-long"><img src="https://avatars.githubusercontent.com/u/317571649?s=80" width="40" height="40" alt="Vergil-long" title="Vergil-long"></a> <a href="https://github.com/xiaijiangxue"><img src="https://avatars.githubusercontent.com/u/59012375?s=80" width="40" height="40" alt="xiaijiangxue" title="xiaijiangxue"></a> <a href="https://github.com/xsstomy"><img src="https://avatars.githubusercontent.com/u/8943787?s=80" width="40" height="40" alt="xsstomy" title="xsstomy"></a> <a href="https://github.com/momusticks"><img src="https://avatars.githubusercontent.com/u/216648157?s=80" width="40" height="40" alt="momusticks" title="momusticks"></a> <a href="https://github.com/AUXUWA"><img src="https://avatars.githubusercontent.com/u/175200196?s=80" width="40" height="40" alt="AUXUWA" title="AUXUWA"></a> <a href="https://github.com/time1337qaq-jpg"><img src="https://avatars.githubusercontent.com/u/228891069?s=80" width="40" height="40" alt="time1337qaq-jpg" title="time1337qaq-jpg"></a> <a href="https://github.com/Amor-ai"><img src="https://avatars.githubusercontent.com/u/84435225?s=80" width="40" height="40" alt="Amor-ai" title="Amor-ai"></a> <a href="https://github.com/ddfrcsf-code"><img src="https://avatars.githubusercontent.com/u/343577137?s=80" width="40" height="40" alt="ddfrcsf-code" title="ddfrcsf-code"></a> <a href="https://github.com/PuerJJJ"><img src="https://avatars.githubusercontent.com/u/23412412?s=80" width="40" height="40" alt="PuerJJJ" title="PuerJJJ"></a> <a href="https://github.com/youjieze0"><img src="https://avatars.githubusercontent.com/u/169519206?s=80" width="40" height="40" alt="youjieze0" title="youjieze0"></a> <a href="https://github.com/Superhero-king"><img src="https://avatars.githubusercontent.com/u/55893918?s=80" width="40" height="40" alt="Superhero-king" title="Superhero-king"></a> <a href="https://github.com/x1902016396-cell"><img src="https://avatars.githubusercontent.com/u/350817636?s=80" width="40" height="40" alt="x1902016396-cell" title="x1902016396-cell"></a> <a href="https://github.com/jt-at-home"><img src="https://avatars.githubusercontent.com/u/246660215?s=80" width="40" height="40" alt="jt-at-home" title="jt-at-home"></a> <a href="https://github.com/Chaos-ting"><img src="https://avatars.githubusercontent.com/u/57206775?s=80" width="40" height="40" alt="Chaos-ting" title="Chaos-ting"></a> <a href="https://github.com/seudut"><img src="https://avatars.githubusercontent.com/u/10176521?s=80" width="40" height="40" alt="seudut" title="seudut"></a> <a href="https://github.com/Attack825"><img src="https://avatars.githubusercontent.com/u/68852184?s=80" width="40" height="40" alt="Attack825" title="Attack825"></a> <a href="https://github.com/HisenWeb"><img src="https://avatars.githubusercontent.com/u/26588152?s=80" width="40" height="40" alt="HisenWeb" title="HisenWeb"></a> <a href="https://github.com/koebuta"><img src="https://avatars.githubusercontent.com/u/87073799?s=80" width="40" height="40" alt="koebuta" title="koebuta"></a> <a href="https://github.com/y18791604675-hue"><img src="https://avatars.githubusercontent.com/u/247373385?s=80" width="40" height="40" alt="y18791604675-hue" title="y18791604675-hue"></a> <a href="https://github.com/xyzs996"><img src="https://avatars.githubusercontent.com/u/396284?s=80" width="40" height="40" alt="xyzs996" title="xyzs996"></a> <a href="https://github.com/Guochaoo"><img src="https://avatars.githubusercontent.com/u/151746398?s=80" width="40" height="40" alt="Guochaoo" title="Guochaoo"></a> <a href="https://github.com/ObnubiladO"><img src="https://avatars.githubusercontent.com/u/93034368?s=80" width="40" height="40" alt="ObnubiladO" title="ObnubiladO"></a> <a href="https://github.com/mrxxx66"><img src="https://avatars.githubusercontent.com/u/238341485?s=80" width="40" height="40" alt="mrxxx66" title="mrxxx66"></a> <a href="https://github.com/369962101-netizen"><img src="https://avatars.githubusercontent.com/u/366346925?s=80" width="40" height="40" alt="369962101-netizen" title="369962101-netizen"></a> <a href="https://github.com/derekluo"><img src="https://avatars.githubusercontent.com/u/1260465?s=80" width="40" height="40" alt="derekluo" title="derekluo"></a>

**实现与代码** [koebuta](https://github.com/koebuta) · [ObnubiladO](https://github.com/ObnubiladO) · [369962101-netizen](https://github.com/369962101-netizen) · [derekluo](https://github.com/derekluo)

**技术方案与分析** [xyzs996](https://github.com/xyzs996) · [Guochaoo](https://github.com/Guochaoo) · [mrxxx66](https://github.com/mrxxx66)

**反馈、建议与验证** [5643023](https://github.com/5643023) · [The-Iron-Axe](https://github.com/The-Iron-Axe) · [xuezhaoyu](https://github.com/xuezhaoyu) · [hu77baba-del](https://github.com/hu77baba-del) · [Vergil-long](https://github.com/Vergil-long) · [xiaijiangxue](https://github.com/xiaijiangxue) · [xsstomy](https://github.com/xsstomy) · [momusticks](https://github.com/momusticks) · [AUXUWA](https://github.com/AUXUWA) · [time1337qaq-jpg](https://github.com/time1337qaq-jpg) · [Amor-ai](https://github.com/Amor-ai) · [ddfrcsf-code](https://github.com/ddfrcsf-code) · [PuerJJJ](https://github.com/PuerJJJ) · [youjieze0](https://github.com/youjieze0) · [Superhero-king](https://github.com/Superhero-king) · [x1902016396-cell](https://github.com/x1902016396-cell) · [jt-at-home](https://github.com/jt-at-home) · [Chaos-ting](https://github.com/Chaos-ting) · [seudut](https://github.com/seudut) · [Attack825](https://github.com/Attack825) · [HisenWeb](https://github.com/HisenWeb) · [koebuta](https://github.com/koebuta) · [y18791604675-hue](https://github.com/y18791604675-hue)

[贡献依据与记录](CONTRIBUTORS.md) · [贡献指南及维护者与 Agent 规范](CONTRIBUTING.md#public-contribution-review-and-recognition)

<!-- COMMUNITY-CREDITS:END -->

## 许可证

采用 [MITNC-1.0](LICENSE)（MIT + No Claude）许可：除 Anthropic, PBC 及其关联方外，任何人均可按 MIT 式条款使用。
