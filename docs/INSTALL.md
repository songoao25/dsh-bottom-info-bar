# 安装 / 卸载 / 故障恢复

## 前置条件

- 已安装 DeepSeek Harness（网页端命令行安装需要 `dsh` CLI 在 PATH 中）
- 已安装 [pnpm](https://pnpm.io/)
- 网页端用 `dsh web` 启动。桌面客户端通过**插件 → 添加插件**安装；`desktop` 配置由客户端管理，命令行不允许修改。以下脚本和命令适用于 CLI 的网页端配置。

## 安装

### 方式一：在 DSH 插件页里添加（推荐）

**插件 → 添加插件**，「包名或地址」填 npm 包名：

```
dsh-bottom-info-bar
```

装的是 npm 上已发布的版本，与方式二完全相同，只是不用敲命令。

那一栏也可以直接填仓库地址 —— 包就在仓库根目录，所以填地址装的是默认分支的最新代码：

```
https://github.com/songoao25/dsh-bottom-info-bar
```

这种方式不跑构建（`lib/` 已入库），也不需要额外授权。更新就是再执行一次同样的命令。

### 方式二：命令行 NPM 安装

```bash
dsh plugin --profile web add dsh-bottom-info-bar
```

装的是已发布的版本，更新提醒给出的也是这条命令。

### 方式三：一键脚本（产生 `link:` 安装）

macOS / Linux：

```bash
git clone https://github.com/songoao25/dsh-bottom-info-bar.git
cd dsh-bottom-info-bar
./install.sh
# 默认安装到 web profile
```

Windows（PowerShell，原生，无需 Git Bash）：

```powershell
git clone https://github.com/songoao25/dsh-bottom-info-bar.git
cd dsh-bottom-info-bar
.\install.ps1

```

卸载对应为 `./uninstall.sh` / `.\uninstall.ps1`（同样支持 `--profile` / `-Profile`）。

### 方式四：从本地代码安装（产生 `link:` 安装）

```bash
git clone https://github.com/songoao25/dsh-bottom-info-bar.git
cd dsh-bottom-info-bar
node scripts/build.mjs
dsh plugin --profile web add /path/to/dsh-bottom-info-bar
```

> 1.15.0 及更早的版本里，插件包放在仓库的 `plugin/` 子目录，安装路径末尾写的是 `/plugin`。仓库里保留了 `plugin/` 软链指向仓库根，所以旧路径依然可用、不必重装；万一不生效（例如用 ZIP 下载仓库时软链会变成普通文件），先 `dsh plugin --profile web remove dsh-bottom-info-bar`，再用上面的命令装一次。

### 安装原理

`dsh plugin add` 会：

1. 用 pnpm 把插件包安装到 profile 目录（本端 `DSH_HOME` 下的 `profiles/<name>/`，默认 `~/.dsh/profiles/<name>/`）；
2. 检测到包声明了 `dsh.bundle`（仓库根的 `cordis.patch.yml`），自动把包名加入 profile 的 bundle 层列表（`dsh.profile.bundles`）；
3. 下次启动 `dsh` 时，插件随 profile 自动加载——host 注册 HTTP 路由、client 注入页面信息栏。

**注意：安装后需要重启 DSH（网页端即重启 `dsh web`）才会生效**——宿主进程在启动时组合插件。刷新页面不足以加载 host 端。

### 验证安装成功

```bash
dsh --profile web --dump-config | grep -A2 dsh-bottom-info-bar
# 应看到 dsh-bottom-info-bar 行（bundle 层已生效）
```

重启后页面底部输入框下方出现信息栏即安装成功。

## 配置余额

在 **设置 → 模型** 中配置 DeepSeek API Key（环境变量名 `DEEPSEEK_API_KEY`）。
未配置时信息栏显示引导文案，其余功能（统计/定价/记账）不受影响。

## 配置订阅额度（可选，v1.1.0）

**最省事的方式**：插件设置页里有「额度凭据」区（默认折叠），只收录需要单独额度凭据的服务商——目前是阿里云、火山引擎、腾讯云、ZenMux、自建 New API / One API / Sub2API 网关、OpenAI、Anthropic、xAI、Qoder、Qoder CN 与讯飞星辰：阿里云 AccessKey ID / Secret、火山引擎 AccessKey ID / Secret、腾讯云 SecretId / SecretKey、ZenMux Management API Key、网关站点地址与 API Key、OpenAI Admin Key、Anthropic Admin Key、xAI Management Key、Qoder / Qoder CN 个人访问令牌、讯飞 CLI 令牌。其余服务商直接复用 DSH「设置 → 模型」里配的推理 Key，不用在插件页重复填写，也没在用的套餐不会出现在信息栏；切换过去时信息栏会提示去哪里配。粘贴后点保存即可——值会写进 DSH 凭据存储（本机 `.credentials.yaml`，权限 0600），不写插件配置文件，也不用重启 DSH，保存后信息栏会立即重查一次。下面也保留环境变量的配置方式，适合不想在界面里填的人。

信息栏按当前服务商自动选择三种口径之一（互斥，无需手动切换）：**余额制**（DeepSeek 等）显示官方接口的真实余额，**订阅制**（Codex、OpenCode、小米 Token Plan、Command Code、MiniMax、智谱、阿里 Token Plan、Kimi For Coding、OpenKodo、火山方舟 Agent/Coding Plan、ClinePass、腾讯云 Token Plan、阶跃星辰 Step Plan、ZenMux、NanoGPT、Synthetic、Ollama Cloud、Vercel Token Pass、自建 New API / One API / Sub2API 网关）显示各额度窗口剩余额度与重置倒计时，**云账单制**（Together、Fireworks、OpenAI 等）显示官方账单的本月真实花费；OpenAI 的费用接口只认组织 Admin Key（`sk-admin-…`，`OPENAI_ADMIN_KEY`），普通推理 Key 读不了。订阅额度数据源：

- **Codex / ChatGPT**：信息栏**只读** `~/.codex/auth.json` 中的登录令牌，解析真实套餐与到期信息；token 仅在本机内存中使用，不落盘、不记录、不续期、不写回。令牌的**绑定 / 续期**由独立插件 [**dsh-chatgpt-sub**](https://github.com/songoao25/dsh-chatgpt-sub)（独立仓库）负责——安装并绑定后，本信息栏即可显示订阅信息；令牌缺失时信息栏显示「未绑定」引导，相关字段缺失时只保留服务商和模型。
- **OpenCode Go**：在 **设置 → 模型** 配置 `OPENCODE_GO_API_KEY`（或先用 opencode CLI 登录其订阅，写入平台共享目录 `opencode/auth.json` 的 `opencode-go` 条目：macOS/Linux 为 `~/.local/share/opencode/auth.json`，Windows 为 `%LOCALAPPDATA%\opencode\auth.json`）。使用 [dsh-opencode-go](https://github.com/Duskriver/dsh-opencode-go) 插件时，底栏把它的 `dsh-opencode-go` provider 当作 OpenCode Go 订阅，优先用该插件注册的 `opencodeGoUsage` 服务读取当前账号的额度（多账号与插件配置的 baseURL/代理随之生效）；此时无需重复填写 `OPENCODE_GO_API_KEY`，服务不可用时仍回退到 `OPENCODE_GO_API_KEY` / `OPENCODE_API_KEY` 或上面的 auth 文件。未配置时信息栏显示"未配置 OpenCode Go"引导，不报错。
- **阿里 Token Plan（百炼，中国站 / 国际站）**：额度接口不认推理套餐 Key（`sk-sp-…` 只能推理），要另配阿里云 AccessKey——`ALIBABA_CLOUD_ACCESS_KEY_ID` 与 `ALIBABA_CLOUD_ACCESS_KEY_SECRET`（RAM 用户即可），配置给 DSH 凭据或设为同名环境变量（插件先读 DSH 凭据，再读环境变量）。授权（由主账号为该 RAM 用户完成）：在 RAM 控制台同时授予系统策略 `AliyunTokenPlanReadOnlyAccess`（覆盖官方 OpenAPI `GetSubscriptionStats`）与 `AliyunBSSReadOnlyAccess`，再到百炼控制台「账号管理」给该 RAM 用户分配管理员或订阅套餐权限——只授系统策略、漏掉这步分配，额度照样读不到（信息栏会报刷新失败）。个人版月度百分比走官方 CLI 同款的控制台链路，还需一个自定义策略授予 `modelstudio:GenerateCLIAccessToken`。两条链路都只读、不读浏览器 Cookie；未配置、权限不足或未订阅时信息栏给明确提示并保留上一份额度，不显示 0%。
- **OpenKodo**：在 **设置 → 模型** 配置 `OPENKODO_API_KEY`（推理 Key `ok_live_…` 本身即可查额度，也可以设同名环境变量）。信息栏以 Bearer 调官方 `GET https://api.openkodo.dev/api/plugin/usage`，显示 5 小时、7 天与月度套餐三个窗口的已用百分比与重置倒计时；套餐不是美元余额，只显示百分比。账户没有生效套餐时给明确提示，不显示 0%。
- **火山方舟 Agent Plan / Coding Plan**：用量在控制面 OpenAPI，套餐推理 Key 查不到，要另配火山引擎 AccessKey——`VOLC_ACCESS_KEY` / `VOLC_SECRET_KEY`（IAM 子用户授 `ArkReadOnlyAccess` 只读即可），在插件设置页「额度凭据」里填，或配置给 DSH 凭据 / 同名环境变量。信息栏以 AK/SK 签名调 `GetAFPUsage`（Agent Plan）/ `GetCodingPlanUsage`（Coding Plan），显示 5 小时、周、月三窗口已用百分比与重置倒计时；provider 用 `ark-agent-plan` / `ark-coding-plan` 时只查对应套餐，通用 `volcengine-ark` 先查 Agent、无套餐再查 Coding；官方 `dsh-volcengine-plugin` 的 provider `volcengine` 也按通用口径识别；ArkCLI 的 DSH 接入会注册 `arkcli-agent-plan` / `arkcli-agent-plan-team` / `arkcli-coding-plan` / `arkcli-coding-plan-team`，前两者只查 Agent Plan、后两者只查 Coding Plan。未配置、权限不足或未订阅时给明确提示，不显示 0%。
- **ClinePass**：在 **设置 → 模型** 配置 `CLINE_API_KEY`（或 `CLINEBOT_API_KEY`，也可以设同名环境变量）。信息栏以 Bearer 调 `GET https://api.cline.bot/api/v1/users/me/plan/usage-limits`，显示 5 小时、周、月三窗口已用百分比与重置倒计时；只显示百分比，不换算金额。账户没有生效套餐时给明确提示，不显示 0%。
- **腾讯云 Token Plan 个人版**：用量在腾讯云控制面 API，套餐推理 Key（`sk-tp-…`）查不到，要另配腾讯云 SecretId/SecretKey——`TENCENTCLOUD_SECRET_ID` / `TENCENTCLOUD_SECRET_KEY`（子用户授 TokenHub 只读权限即可），在插件设置页「额度凭据」里填，或配置给 DSH 凭据 / 同名环境变量。信息栏以 TC3 签名调 `DescribeTokenPlanPersonalPackage`，通用版与 Hy 版两池可同时持有、按积分加权合并显示一个月窗口已用百分比与周期到期倒计时；provider 用 `tokenhub-plan`（DSH 导入向导登记名）或 `tencent-tokenplan`。未配置、权限不足或未订阅时给明确提示，不显示 0%。
- **阶跃星辰 Step Plan**：在 **设置 → 模型** 配置 `STEP_PLAN_API_KEY`（或 `STEPFUN_PLAN_API_KEY`，也可以设同名环境变量）；provider 国内站用 `stepfun-plan`、国际站用 `stepfun-plan-intl`，两站账号互不相通。信息栏以套餐 Key Bearer 调官方 `GET /step_plan/v1/usage`（国内 `api.stepfun.com` / 国际 `api.stepfun.ai`），订阅 Credit 与加油包按总量加权合并显示一个月窗口已用百分比与重置/到期倒计时，旧 Coding Plan 的 5 小时/周窗口一并显示；只显示百分比，不换算金额。按量计费的 `stepfun` 仍走余额。账户没有生效套餐时给明确提示，不显示 0%。
- **Kimi For Coding**：配订阅专属 API Key `KIMI_API_KEY`（DSH 里 kimi-coding 的凭据名；回退 `KIMI_CODING_API_KEY` / `MOONSHOT_API_KEY`），配置给 DSH 凭据或设为同名环境变量；信息栏用 Bearer 调 `GET https://api.kimi.com/coding/v1/usages`，国内站不通时自动试国际站 `https://api.kimi.ai/coding/v1/usages`，显示 5 小时与周窗口；新会员取消周窗口后，顶层月总额按月窗口显示。这个端点没有官方公开文档，可能随上游变化；读不到时保留上一份额度。
- **ZenMux**：普通推理 Key 查不了订阅额度，要在 ZenMux 控制台创建 Management API Key，填到插件设置页「额度凭据」（`ZENMUX_MANAGEMENT_API_KEY`，也可以设同名环境变量）。信息栏调官方 `GET https://zenmux.ai/api/v1/management/subscription/detail`，显示 5 小时与周窗口已用百分比和重置倒计时；官方月度字段只有上限、没有实时已用，所以不编造月窗口。免费档或无生效套餐时明确提示，不显示 0%。
- **NanoGPT**：在 **设置 → 模型** 配置 `NANOGPT_API_KEY`（推理 Key 本身即可，也可以设同名环境变量）。信息栏调官方 `GET https://nano-gpt.com/api/subscription/v1/usage`，显示周窗口已用百分比与重置倒计时；试用额度存在时按月窗口显示。官方返回 degraded（计数暂不可用）时保留上一份快照，不显示假 0%。
- **Synthetic**：在 **设置 → 模型** 配置 `SYNTHETIC_API_KEY`（也可以设同名环境变量）。信息栏调官方 `GET https://api.synthetic.new/v2/quotas`，按官方已核字段显示周窗口已用百分比与续订倒计时；响应形态无法识别时保留上一份快照。
- **Ollama Cloud**：在 **设置 → 模型** 配置 `OLLAMA_API_KEY`（也可以设同名环境变量）。信息栏调官方 `GET https://ollama.com/api/balance`：旧套餐显示 session（按 5 小时位）与周窗口，新套餐显示月度 credits 已用百分比与周期倒计时。
- **自建 New API / One API / Sub2API 网关（含 PackyCode / PackyAPI / AnyRouter / AgentRouter 等同类站）**：插件拿不到 DSH 自定义 provider 的站点地址，所以在插件设置页「额度凭据」填站点地址（`CUSTOM_GATEWAY_BASE_URL`，如 `https://www.packyapi.com`，不要带 `/v1`）与该站 API Key（`CUSTOM_GATEWAY_API_KEY`），也可以设同名环境变量。Key 只发往你填的站点，依次识别 Sub2API `GET /v1/usage`、New API `GET /api/usage/token`、New API 计费兼容接口，显示 5 小时/周/月窗口或单额度池百分比；401/403 立即停探并提示凭据问题。地址只接受 http/https 且不接受内嵌账号密码。
- **Vercel AI Gateway**：在 **设置 → 模型** 配置 `AI_GATEWAY_API_KEY`（推理 Key 本身即可，也可以设同名环境变量）。信息栏调官方 `GET https://ai-gateway.vercel.sh/v1/credits`：订了 Token Pass 时显示 5 小时与月度窗口已用百分比和重置倒计时，剩余额度与独立的预付 credits 余额在悬停明细里分开显示；Token Pass Plus 无 5 小时窗，只显示剩余额度；没订 Token Pass 时显示预付 credits 余额。剩余额度暂时读不到时保留上一份快照，不把预付余额冒充套餐额度。
- **v0**：在 **设置 → 模型** 配置 `V0_API_KEY`（也可以设同名环境变量）。信息栏调官方 `GET https://api.v0.dev/v1/user/billing`。有月度总额且剩余不超过总额时显示月窗口已用百分比和周期结束倒计时；否则显示剩余 credits。官方定价把这些 credits 按美元计。
- **Qoder / Qoder CN**：模型 Key 查不了套餐用量。在插件设置页「额度凭据」分别填 `QODER_PERSONAL_ACCESS_TOKEN` 或 `QODERCN_PERSONAL_ACCESS_TOKEN`，也可以设同名环境变量。信息栏按官方 CLI 先换 job token，再读 `/api/v2/quota/usage`，显示一个月窗口已用百分比和到期倒计时。两站令牌不能混用。
- **Amp**：在 **设置 → 模型** 配置 `AMP_API_KEY`。信息栏按官方 CLI 调 `POST https://ampcode.com/api/internal` 的 `userDisplayBalanceInfo`，只显示返回文本里的美元余额。只有百分比、没有金额时不显示数字。这条路径没有公开文档。
- **科大讯飞 Astron**：MaaS 推理 Key 查不了余额。在插件设置页「额度凭据」填讯飞 CLI 令牌 `XFYUN_CLI_TOKEN`。信息栏按官方 CLI 读余额，金额从分换成元。
- **会话或本机登录**：Cursor、Trae、CodeBuddy、WorkBuddy、SCNet Token Plan、LongCat、Zed、Windsurf、Augment、Perplexity、硅基流动中国站、Groq、TypeSafe、百度千帆和 AICodeMirror，要在插件设置页「额度凭据」粘贴仍有效的会话，或先在本机对应应用里登录。JetBrains AI 读本机 IDE 额度文件，Antigravity 调用官方 `agy usage --json`，Google 读本机 Gemini CLI 登录，续期时读取本机已安装的 Gemini CLI。会话过期后保留上一份读数，并提示重新登录，不显示 0。
- **Lovable**：Business 或 Enterprise 工作区的 `LOVABLE_API_KEY`（`lov_…`，需要 `workspaces:read`）填在「额度凭据」。信息栏显示官方接口返回的剩余 credits，不换算成美元。
- **商汤 SenseNova**：在「额度凭据」填控制台 refresh token `SENSENOVA_REFRESH_TOKEN`，不要填大约 3 小时就过期的 access token。插件换短期令牌，并把轮换后的 refresh token 写回凭据。
- **RightCode**：复用模型 Key，或同名 `RIGHTCODE_API_KEY`。信息栏读账户美元余额。
- **Azure OpenAI**：在「额度凭据」填 Entra 服务主体的 `AZURE_TENANT_ID`、`AZURE_CLIENT_ID`、`AZURE_CLIENT_SECRET` 和 `AZURE_SUBSCRIPTION_ID`。服务主体需要该订阅的 Cost Management Reader。信息栏显示 Cost Management 里本月 Azure OpenAI 花费。对不上 Azure OpenAI 标签、或本月还没有花费行时，不显示 0。模型 Key 读不了。
- **已识别但暂无公开用量接口**：京东云 Token Plan、Compshare、KwaiKAT、NVIDIA、Vertex 已登记显示名与账本币种，信息栏明确提示无公开账户数据；等有能稳定读到的只读路径后再适配，不猜接口、不编数。华为云、UCloud、302.AI、StreamLake、有道、天翼云、蚂蚁百灵、Cerebras、Azure OpenAI 的读法见 README。

不习惯在设置页填的话，也可以用同名环境变量（示例值换成自己的凭据，别提交到仓库）：

```bash
export ALIBABA_CLOUD_ACCESS_KEY_ID="<your-access-key-id>"
export ALIBABA_CLOUD_ACCESS_KEY_SECRET="<your-access-key-secret>"
export KIMI_API_KEY="sk-..."
```

火山方舟同理可用 `VOLC_ACCESS_KEY` / `VOLC_SECRET_KEY` 环境变量，腾讯云同理可用 `TENCENTCLOUD_SECRET_ID` / `TENCENTCLOUD_SECRET_KEY` 环境变量。这些都不需要额外插件。会话类凭据也可以用同名环境变量。凭据只用于只读查询额度，不参与推理请求，也不会写进日志。

## 更新版本

设置页 **版本与更新 → 更新来源** 有两条路：**本插件自动更新**（默认）和 **DSH 官方更新**（可选，只有 DSH 能管理当前安装时出现）。

### 默认：本插件自动更新（按安装来源选择安全的落盘方式）

- **npm / registry 安装**（profile 与 pnpm-lock 管理）：本插件负责定时调度与状态展示；实际安装由本插件调用 DSH 的 `updateBundle` 完成。DSH 负责更新 profile 的 `package.json` / `pnpm-lock.yaml`、校验 `engines.dsh`、处理依赖与失败恢复。**不会再直接改 node_modules 文件**——1.47.0 曾这样做，结果下一次安装任何别的插件时，pnpm 会按 lockfile 把底栏静默还原成旧版（已实测）。
- **GitHub 分支 / 旧宿主**：由本插件的自更新引擎查 npm、校验发布包、备份并替换自己的文件；自动（默认）/手动方式与本地回滚都在这里提供。自更新只改插件自己的文件，不动 profile/lock，也不碰依赖树；如果新版改了运行时依赖会拒绝，请整包重装或切到 npm 安装。GitHub 分支安装若被 pnpm 重算，仍可能按旧 commit 还原——长期使用建议改装 npm 版本。
- **`link:` / 源码副本**：不会被自动改写，按下面的手动方式更新。
- 启动约 30 秒（另有 0–5 秒抖动）后检查一次，之后每 6 小时复查；检查失败 15 分钟重试。可用 `DSH_BOTTOM_INFO_BAR_SELF_UPDATE_INTERVAL_MS=0` 关掉周期复查，只保留启动检查一次。`DSH_BOTTOM_INFO_BAR_SELF_UPDATE=off` 可整体关闭本插件的自动调度与来源设置（官方页仍可手动更新）。
- 只要本次启动后进入过设置页，本轮自动安装就留到下次重启，避免用户正看设置时包被换掉；切回「本插件自动更新」或点「检查更新」可立即检查/恢复。
- registry 自动模式下，设置页只展示状态，不提供本地「安装/回滚」按钮；失败回滚由 DSH 负责。需要手动指定版本时切到「DSH 官方更新」页操作。

### 可选：DSH 官方更新（手动）

只有 DSH 能管理当前安装时（DSH 0.2.2-rc.1 起，npm registry 或固定到完整 commit 的 Git 安装），设置页才出现「更新来源」两个选项。

切到 **DSH 官方更新** 后：

- 本插件的定时器停止检查，也不再触发宿主安装或替换文件；本地「自动/手动」方式、检查/安装/回滚入口全部收起，只保留更新来源切换和说明。
- 打开 **DSH 插件页 → Bottom Info Bar 详情 → Versions**，查看官方兼容版本，点 Update 并确认。依赖安装、`engines.dsh` 检查、卸载重装和失败恢复由 DSH 负责。
- **官方页面和 API 不会在后台自动检查或自动安装**；要免点击自动更新，用默认的「本插件自动更新」。
- 切回「本插件自动更新」后，本插件会立即唤醒并恢复自动调度，不再需要重启。
- 当前是固定到完整 commit 的 Git 安装时，DSH 不提供版本列表；本插件也不直接抢写文件，请在 DSH 插件页按插件索引更新，或改装 npm 版本。

### 更新亮点与状态

- **更新亮点**：新服务商适配或大版本更新生效后第一次启动，信息栏尾部多一句亮点（如「新增 Fireworks Nexus 用量」），再点 × 关掉就不再出现，7 天未关自动收起；小修小补不提醒。历次亮点在设置页**版本与更新**的「更新记录」里可查，手动更新时装之前也能看到新版会新增什么。
- 设置页卡片从上到下是：更新来源、状态（结论 + 运行中版本 / 最新版本 / 上次检查时间）、更新方式（仅自更新引擎路径有）、以及按需出现的回滚或暂缓解除按钮。官方更新模式与 registry 自动模式下只显示来源切换和状态/说明。
- 更新失败时会用一句人话讲清原因，原始事件留在 `DSH_HOME` 下 `dsh-bottom-info-bar/update-log.jsonl`（默认 `~/.dsh/dsh-bottom-info-bar/update-log.jsonl`）；宿主更新事件带 `"backend":"host"`（`host-updated` / `host-update-failed` / `host-check-failed` / `host-update-available`）。
- 长期不重启 DSH 也会每 6 小时复查；新版本装好本来就要重启才生效，所以「上次检查」的时间仍是判断本插件有没有在干活的依据。

自更新引擎替换前会校验 sha512 完整性、包身份、DSH bundle 声明、依赖元数据是否变化、tar 路径是否逃逸/带软链/超限；任何一步失败都不落盘。写入前先备份，单文件原子替换，批量写入失败会回滚；进程中途被杀时下一次加载会按日志恢复。registry 安装不走这条路径，所以不会再出现「自更新成功、pnpm 又还原」的抢写。

**边界**：本插件自动调度只在「更新来源 = 本插件自动更新」时运行；registry 命令由宿主执行，自更新引擎只处理 profile 里宿主管不了的实体安装目录。`link:` 与源码副本不会被改写；registry 依赖即使宿主 API 临时不可用，也只短重试等待，不会回退为直接改文件。

手动更新时，按当初的安装方式二选一：

如果最初使用 NPM 安装：

```bash
dsh plugin --profile web add dsh-bottom-info-bar@latest
# 重启 DSH
```

如果最初填的是 GitHub 地址（方式一），更新就是再执行一次同样的命令：

```bash
dsh plugin --profile web add https://github.com/songoao25/dsh-bottom-info-bar
# 重启 DSH
```

如果最初使用本地代码 / symlink 安装（方式三、方式四），要**三步一起做**：拉代码 → 切到默认分支 → 重新构建：

```bash
cd dsh-bottom-info-bar
git fetch origin && git checkout main && git merge --ff-only origin/main
node scripts/build.mjs
# 重启 DSH
```

- **别只用 `git pull`**：分支没推到远端时它会直接失败（`no such ref was fetched`）——开发分支就是这种状态；而且 `link:` 安装加载的是构建产物 `lib/`，本地副本可能改过 `src/` 却没重建，只拉代码不重建，重启后跑的还是旧代码。
- 停在功能分支上时，更新前要先切回默认分支：信息栏加载的就是这份副本，快进一个功能分支不会改变任何东西。
- 三条命令都是 `--ff-only` / 非破坏性的：工作区不干净或分支上有本地提交时，git 会拒绝执行，而不是覆盖你的改动。

本地 symlink 安装**不会**被 NPM 更新命令替换；想迁移到 NPM，先移除旧安装，再执行 NPM 安装命令。

> 无论哪种方式，**更新后都必须重启 DSH** 才会生效。

首次升级到 v1.19.0 时自更新还没装在机器上（这套流程本身就在 v1.19.0 里），所以那一次仍需按上表手动更新；之后的版本不必再管。

## 信息栏出现「重启生效」/「更新失败」怎么办

这两枚短标记只作提示，**不需要点击**（插件没有打开设置页的能力，点它不会有反应）：

- **重启生效**：新版已经下载并替换到磁盘，内存里跑的还是旧代码。重启 DSH 即可，标记随之消失。
- **更新失败**：上次自动更新没成功（网络、校验或写入失败）。插件不会破坏现有安装，失败会自动回滚。到设置页的**版本与更新**里点「检查更新」重试；反复失败时按上一节手动更新一次。

两枚标记各自在设置页的**提醒信息**分组里有开关，不想要可以单独关掉；它们与「简洁 / 完整」模式无关，两种模式下都一样受开关控制。

如果想让 Agent 代劳排查，可以把下面这句话发给它：

> 我的 DSH 底部信息栏显示「更新失败」，请帮我看看本端 DSH_HOME 下 `dsh-bottom-info-bar/update-log.jsonl`（默认 `~/.dsh/dsh-bottom-info-bar/update-log.jsonl`）里的失败原因，再判断是重试还是手动更新。不要删除 `dsh-bottom-info-bar/usage-records.json`，不要覆盖未提交代码，更新后提醒我重启 DSH。

普通网页聊天如果没有本机终端权限，不能直接完成更新；Agent 仍应在执行删除、覆盖或迁移安装前先征得用户确认。

## 卸载

```bash
cd dsh-bottom-info-bar
./uninstall.sh
# Windows PowerShell：.\uninstall.ps1
# 或手动：
dsh plugin --profile web remove dsh-bottom-info-bar
```

重启后原生统计栏自动恢复（插件 unload 时槽位自动退位，这是 DSH 插槽特性）。插件代码无残留；记账数据会保留，不会被卸载操作删除。如需清空统计，请在「插件页（插件 → bottom-info-bar）→ 账单数据」中先导出，再确认清除。

## 故障排查

| 现象 | 原因与处理 |
|---|---|
| 信息栏不出现 | ① 没重启：需重启 DSH（网页端即重启 `dsh web`）；② 装错 profile：确认启动用的 profile 与安装目标一致（CLI 网页端通常为 `web`；桌面端请在应用的插件页检查）；③ `dsh --profile <name> --dump-config` 里没有 dsh-bottom-info-bar：重新执行安装 |
| 安装报 `pnpm not found` | 安装 pnpm：`npm i -g pnpm` 或 `corepack enable` |
| 安装报 `dsh-bottom-info-bar` 找不到 | 确认包名拼写；本地目录安装时路径要指向**仓库根**（包在仓库根，不是子目录） |
| 插件页报「这个包没有声明组合包」（英文界面：declares no bundle） | 装到的是一个「仓库根不是包」的仓库——那是包移到仓库根之前的本仓库。插件页里改填包名 `dsh-bottom-info-bar`，或用包含该修复的版本上的仓库地址 |
| 插件页提示「待批准的构建脚本」 | 装的是 1.15.0 及更早的仓库地址（旧清单带 `prepack`）。改用包名安装，或装包含修复的版本 |
| 余额显示未配置/刷新失败 | 见 README「常见问题」 |
| 桌面端启动约 10 秒后宿主不再响应新连接（余额、插件市场、新建会话全失效，退出被 SIGKILL） | 这是 issue #260 的宿主侧现象。新版本已把 sqlite 账本整体移出宿主主线程（worker 线程 + 首次使用时才打开），先升级再复测；若仍复现，按下方「启动诊断」做 `DSH_BOTTOM_INFO_BAR_LEDGER=off` 对照并把日志发到 issue #260 |
| 想彻底回到原生状态 | 卸载 + 重启，系统统计栏自动恢复 |


### 启动诊断（issue #260）

无法复现「宿主启动后不再接受新连接」时，用下面两组环境变量拿对照数据；它们只影响本插件，**不改宿主持久化数据**：

| 环境变量 | 作用 |
|---|---|
| `DSH_BOTTOM_INFO_BAR_SELF_UPDATE=off` | 完全关闭自更新（含启动检查）。用来对照「自更新完全不是触发点」 |
| `DSH_BOTTOM_INFO_BAR_STARTUP_TRACE=1` | 打开启动采样：apply 之后 2/8/15/30/60 秒各打一行 `[dsh-bottom-info-bar] startup-trace {...}`，含 pid、已打开 fd 数（仅 Linux）、活动 handle 数、距 apply 的毫秒数；事件循环滞后 ≥200ms 时额外打一行 `event-loop-lag`。只写 stderr，不落盘、不联网 |
| `DSH_BOTTOM_INFO_BAR_SELF_UPDATE_DELAY_MS=<毫秒>` | 覆盖自更新首次检查的基准延迟（默认 30000；只用于诊断/测试，会被钳到 0–6 小时） |
| `DSH_BOTTOM_INFO_BAR_LEDGER=off` | 完全关闭账本（花费统计不可用，余额/价目/信息栏照常）。用于对照「卡死是否与 sqlite 有关」：关掉后仍卡 → 与账本无关 |

启动方式：在启动 DSH 之前把变量放进环境（例如 `DSH_BOTTOM_INFO_BAR_STARTUP_TRACE=1 dsh web --profile web`；桌面端请通过桌面应用的启动脚本或系统服务环境注入）。按 `t+8000` 前后几行是否出现 `event-loop-lag`、`fds` 是否单调上涨，即可区分「插件同步阻塞主线程」「插件 fd 泄漏」「宿主自身 IO 停摆」三种情况。

新版本默认把账本放在 worker 线程里、首次用到时才打开，宿主主线程不再有同步 sqlite 调用；`startup-trace` 一路正常但仍卡，说明问题在宿主/桌面壳侧，请把日志发到 issue #260，插件侧会带着这些数据去对应的桌面壳仓库跟进。


## Ledger compatibility and recovery

The disk-backed ledger requires Node.js 22.13 or newer in the DSH host. Older
runtimes keep the rest of the plugin available but report the ledger as unavailable;
they do not silently fall back to the history-sized in-memory implementation.

Legacy JSON snapshots, journals and summaries are imported once with transactional
rollback. The original files remain in the same local data directory. New writes
use the database; running an older plugin against these retained files will not
show records written after migration. Export the current ledger before any manual
data downgrade. See [Ledger storage and recovery](LEDGER.md).
