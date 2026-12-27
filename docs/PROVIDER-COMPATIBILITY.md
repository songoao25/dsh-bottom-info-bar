# DSH 预置服务商兼容性

本表的“支持”按可验证能力划分，而不是把没有数据的服务商显示成 `¥0`、`$0` 或“未适配”。

- **模型与账本**：识别 DSH 当前会话的服务商/模型；记录该会话的输入、缓存和输出 token，并按明确的币种分账。没有已核验定价或宿主上报金额时，金额保持未定价，不猜测。
- **账户数据**：读取真实余额、配额或本月账单。只有接口、凭据种类和返回语义都已确认时才启用。
- **明确降级**：服务商已支持模型和本地账本，但不能安全读取账户数据时显示“无公开账户数据”，而不是“未适配”。

## 当前 DSH 桌面端预置目录（2026-09-26）

| 服务商 id | 模型与账本 | 账户数据形态 | 说明 |
| --- | --- | --- | --- |
| `deepseek` | 是 | 真实余额 | API Key 或桌面内置账号通道 |
| `moonshotai` | 是 | 真实余额 | 国际站，美元账户桶 |
| `moonshotai-cn` | 是 | 真实余额 | 中国站，人民币账户桶；不与国际站串账 |
| `openrouter`、`stepfun`、`xiaomi` | 是 | 真实余额 | 已核验的服务商账户端点 |
| `openai-codex`、`opencode`、`opencode-go`、`dsh-opencode-go`、`zai`、`zai-coding-cn`、`xiaomi-token-plan-*`、`minimax`、`minimax-cn`、`qwen-token-plan`、`qwen-token-plan-cn`、`qwen-token-plan-individual`、`qwen-token-plan-individual-cn`、`qwen-token-plan-team`、`qwen-token-plan-team-cn`、`kimi-coding`、`vercel-ai-gateway`、`mistral` | 是 | 真实订阅/套餐数据 | 走各自已适配的额度来源；`dsh-opencode-go` 复用 `opencode-go` 订阅源并优先读取该插件的 `opencodeGoUsage` 服务；阿里 Token Plan 与 Kimi For Coding 的验证边界见文末小节 |
| `together`、`fireworks`、`amazon-bedrock`、`cloudflare-ai-gateway`、`cloudflare-workers-ai`、`huggingface`、`openai`、`anthropic`、`xai`、`baseten` | 是 | 真实本月账单 | 走服务商账单接口；OpenAI、Anthropic、xAI 需另配管理密钥，见文末小节 |
| `github-copilot` | 是 | 真实订阅/套餐数据 | 月度高级请求剩余比例；接口来自 VS Code Copilot 官方客户端，没有公开文档 |
| `groq` | 是 | 真实本月账单 | 控制台长效会话 `stytch_session` 换成短期 JWT 后，读本月活动花费 |
| `google` | 是 | 真实订阅/套餐数据 | 读本机 Gemini CLI 登录，显示最紧的模型额度；Gemini API Key 不能读 |
| `meta` | 是 | 真实订阅/套餐数据 | Muse Code 的 5 小时和周额度。优先 `muse usage --json`，否则用本机登录调 `/muse-code/key`，只在返回 `subs_usage` 时显示 |
| `ant-ling` | 是 | 真实余额 | 控制台 Cookie 读 `GET /api/recharge/balance` 的可用余额，人民币 |
| `cerebras` | 是 | 真实余额 | 控制台会话读预付余额，美元。模型 Key 不能读 |
| `azure-openai-responses` | 是 | 真实本月账单 | Entra 服务主体读 Cost Management，按 Service tier / MeterSubCategory 汇总 Azure OpenAI 花费。模型 Key 读不了 |
| `google-vertex`、`nvidia` | 是 | 明确降级 | 当前没有可由 DSH 常规推理凭据安全、稳定读取的统一余额/配额接口；仍显示模型并保持本地账本 |

非 DSH 预置、但已适配订阅额度的自定义 provider：`openkodo`、`volcengine`（官方 `dsh-volcengine-plugin` 的 provider，按通用 auto 源识别）/ `volcengine-ark` / `ark-agent-plan` / `ark-coding-plan`、ArkCLI 的 `arkcli-agent-plan` / `arkcli-agent-plan-team` / `arkcli-coding-plan` / `arkcli-coding-plan-team`、`clinebot` / `clinepass` / `cline-pass`、`tokenhub-plan` / `tencent-tokenplan` / `tencent-token-plan`、`stepfun-plan` / `step-plan` / `stepfun-plan-intl`、`zenmux`、`nanogpt`、`synthetic`、`morph` / `morphllm`、`ollama-cloud` / `ollama`、`fireworks-nexus` / `nexus`，以及通用网关 `new-api` / `one-api` / `sub2api` / `packycode` / `packyapi` / `anyrouter` / `agentrouter`（站点地址与 Key 在插件设置页「额度凭据」填）。非 DSH 预置、但已适配余额的自定义 provider：`atlascloud` / `atlas-cloud`（账户余额，见文末小节）。

已登记身份、明确降级（没有能稳定读到的账户数据，不猜接口、不编数）的 provider 还包括：京东云 Token Plan、Compshare、快手 KwaiKAT Coding Plan、OpenDesign（Go 用量只在 Cloud 控制台，控制面需登录控制钥）、BytePlus ModelArk（Coding Plan 用量只在控制台，无公开只读接口）等。已接上账户数据的自定义 provider：PPIO、Venice、Cubence、Radius、YesCode、Kilo、ModelScope（魔粒）、七牛云、v0、Qoder、Qoder CN、Amp、科大讯飞 Astron、Cursor、Trae、CodeBuddy、WorkBuddy、SCNet Token Plan、LongCat、JetBrains AI、Zed、Devin/Windsurf、Augment、Antigravity、Perplexity、硅基流动中国站、硅基流动国际站、Groq、TypeSafe、Lovable、百度千帆、商汤 SenseNova、RightCode、AICodeMirror、百度 Comate、豆包、Replit、华为云 MaaS、优刻得、302.AI、StreamLake、网易有道智云、天翼云 Token Plan、蚂蚁百灵、Cerebras、Azure OpenAI。完整登记见 `src/constants.js` 的 `PROVIDER_IDENTITY`。

## 为什么不直接把所有管理接口都接上

“有一个管理 API”不等于“可拿当前模型 API Key 去读”。Anthropic 和 xAI 的账单接口要求单独的 Admin Key 或 Management Key；xAI 的团队 id 由 Management Key 的校验接口取得，不用用户另填。普通推理密钥不会被发到这些端点。能用本机登录或用户粘贴的长效会话稳定读到真实账户数据时，插件只读该会话，不调用写操作，也不把会话写进日志。

后续为某一服务商增加账户数据适配前，必须同时满足：官方稳定文档、只读端点、明确的最小权限凭据、可测试的响应样本、币种/时间范围语义，以及失败时不覆盖旧快照。否则维持“模型与账本 + 明确降级”。

## 维护约束

`src/constants.js` 中的 `CREDENTIAL_CATALOG` 是额度数据源的单一生源：host 的可写凭据白名单、设置页「额度凭据」区、测试的覆盖守卫都从它派生；新增一个来源只改这张表 + fetch/parse，不要在别处再硬编码凭据名。适配新服务商的选型顺序、凭据规则与验收清单见 [CONTRIBUTING.md 的 “Quota data source adapters”](../CONTRIBUTING.md#quota-data-source-adapters)。

`src/constants.js` 中的 `DSH_PRESET_PROVIDERS` 是测试锁定的宿主兼容性基线。DSH 增加预置 provider 时，必须先为它在 `PROVIDER_IDENTITY` 指定账户归属和在需要时指定默认账本币种；测试不允许它悄悄退化为未知服务商。

### Volcengine Ark

Custom provider `volcengine-ark` plus plan lanes `ark-agent-plan` / `ark-coding-plan`. The official `dsh-volcengine-plugin` registers its model provider as `volcengine`; it is mapped to the same auto quota source (try Agent Plan first, then Coding Plan). ArkCLI's DSH helper registers plan providers as `arkcli-<planType>`; `arkcli-agent-plan` / `arkcli-agent-plan-team` use the Agent Plan source and `arkcli-coding-plan` / `arkcli-coding-plan-team` use the Coding Plan source. Built-in pricing covers `deepseek-v4-1-flash-economy-261017` and `deepseek-v4-1-flash-261017`, using Beijing weekday peak windows (09:00–12:00, 14:00–18:00) at request completion. Prices verified against [Ark pricing](https://www.volcengine.com/docs/ark/model-pricing) on 2026-10-29. Cache storage fees are excluded. Previously unpriced records are not backfilled. Other custom provider IDs and model aliases require separate pricing entries.

订阅额度：用量在控制面 OpenAPI，套餐推理 Key 调不动，必须另配火山引擎 AK/SK（`VOLC_ACCESS_KEY` / `VOLC_SECRET_KEY`，IAM 子用户授 `ArkReadOnlyAccess` 只读即可，插件设置页「额度凭据」可填），以 HMAC-SHA256 V4 签名调 `POST https://open.volcengineapi.com/?Action=GetAFPUsage|GetCodingPlanUsage&Region=cn-beijing&Version=2024-01-01`。Agent Plan 显示 5 小时/周/月三窗口（`Result.AFPFiveHour/AFPWeekly/AFPMonthly`，Quota/Used/Percent），Coding Plan 显示 session/周/月三窗口（`Result.QuotaUsage[]`，只给 Percent 已用百分比）；`ark-agent-plan` / `ark-coding-plan` 只查对应套餐（同账号可双订，不互相回落），通用 `volcengine-ark` 与官方插件的 `volcengine` 先查 Agent、无套餐再查 Coding。官方插件的 PayGo / Agent Plan / Coding Plan 共用 `volcengine` 一个 provider id 且不对外暴露当前模式，PayGo 会话查不到套餐时走无套餐提示，不显示假余额。ArkCLI 的 DSH helper 按 `arkcli-<planType>` 注册 provider：`arkcli-agent-plan` / `arkcli-agent-plan-team` 只查 Agent Plan，`arkcli-coding-plan` / `arkcli-coding-plan-team` 只查 Coding Plan；`arkcli-agent-plan` 已用真实 AK/SK 跑通 RPC 到 GetAFPUsage（2026-12-27），其余三个 ID 由桩响应测试覆盖。未配置、签名/权限失败、无套餐、无法识别都给明确提示并保留上一份快照，不显示 0%。Action 与字段契约来自官方 ark-cli 与多份社区实现一致口径（官方未公开逐字段文档）；签名有已知向量单测，解析有单测与属性检查，Agent Plan 已用真实 AK/SK 端到端实测（2026-12-27，PR #424 作者），Coding Plan 回落有桩响应回归覆盖。

### 阿里 Token Plan（百炼 Credits 订阅）

Provider id `qwen-token-plan`、`qwen-token-plan-individual`（国际站 `ap-southeast-1`）与 `qwen-token-plan-cn`、`qwen-token-plan-individual-cn`（中国站 `cn-beijing`，后者为个人版），信息栏显示名统一为 Qwen Token Plan；两个站点的额度快照各自独立，不串账。额度没有 API Key 数据面端点：推理套餐 Key（`sk-sp-…`）只能推理，读不到额度，所以改用阿里云 AccessKey（`ALIBABA_CLOUD_ACCESS_KEY_ID` / `ALIBABA_CLOUD_ACCESS_KEY_SECRET`，RAM 用户即可），走两条只读链路——一是官方 OpenAPI `GetSubscriptionStats`（按席位汇总总/剩余 Credits），二是官方 CLI 同款链路（AK/SK 换控制台临时令牌，再从控制台网关取月度已用百分比与重置时间）。RAM 用户需由主账号在 RAM 控制台同时授予系统策略 `AliyunTokenPlanReadOnlyAccess` 与 `AliyunBSSReadOnlyAccess`，并在百炼控制台「账号管理」分配管理员或订阅套餐权限（只授系统策略、漏掉这步分配，额度仍读不到）；控制台链路还需额外自定义策略授予 `modelstudio:GenerateCLIAccessToken`。任一链路成功即显示对应窗口；都失败时按“未配置 / 凭据或权限不足 / 未订阅 / 无法识别”给可操作提示，并保留上一份成功快照，不显示 0%。凭据可以在插件设置页的「额度凭据」里直接填（写入 DSH 凭据存储，不写插件配置），也可以走环境变量。两条链路都只读，不读浏览器 Cookie，也不写远端状态。验证程度：签名与解析按官方文档、官方 CLI 源码实现并有单测覆盖，但尚未用真实订阅账号做端到端实测——个人版 `GetSubscriptionStats` 的返回形态与国际站网关组合以实机为准。

### Kimi For Coding

Provider id `kimi-coding`，凭据是订阅的专属 API Key（`KIMI_API_KEY`，DSH 里 kimi-coding 的凭据名；回退 `KIMI_CODING_API_KEY` / `MOONSHOT_API_KEY`），以 Bearer 调 `GET https://api.kimi.com/coding/v1/usages`，国内站失败时自动回退国际站 `https://api.kimi.ai/coding/v1/usages`。2026-12-23 官方取消老套餐周额度限制，服务端切新结构 `usages` 对象（`limit_5h` / `limit_month_total` 月度共享总额 / `limit_month_code` 月编码子池，每条 `used_ratio` 0–1 与 `reset_time`），信息栏显示 5 小时、月总额与月 Code 三个窗口；顶层 `usage` 与 `limits[]` 退化为固定 100/100 的兼容残留，新结构可读时不再渲染（不显示假周窗口/假 0%），无新结构的旧形态仍按原口径解析。401/403 按凭据失效提示，不显示 0%。Key 同样可以在插件设置页的「额度凭据」里填。Kimi 没有公开的官方文档，端点与字段来自三份独立社区实现的一致口径，属于非官方文档接口，可能随上游变化；解析失败时保留上一份快照并提示无法识别。验证程度：解析层有单测覆盖，端点本身未在本机用真实 Key 实测。

### OpenKodo

Custom provider `openkodo`（非 DSH 预置目录成员），凭据是推理 API Key 本身（`OPENKODO_API_KEY`，`ok_live_…`，DSH 凭据或同名环境变量），以 Bearer 调官方只读接口 `GET https://api.openkodo.dev/api/plugin/usage`；显示 5 小时、7 天与月度套餐三个窗口的已用百分比与重置倒计时。字段口径对齐官方插件 OpenKodo/OpenKodo-magpie-plugin：百分比字段优先、micros 推算兜底、旧服务端块起点推算重置；按官方口径套餐不是美元余额，只显示百分比，不换算金额。无套餐、401/403、无法识别的响应都给明确提示并保留上一份快照，不显示 0%。验证程度：按官方文档与官方插件源码实现，解析层有单测与属性检查覆盖，未用真实 Key 端到端实测。

### ClinePass

Provider id `clinebot`（DSH 生态插件登记名）/ `clinepass` / `cline-pass`，凭据是推理 API Key 本身（`CLINE_API_KEY`，回退 `CLINEBOT_API_KEY`，DSH 凭据或同名环境变量），以 Bearer 调 `GET https://api.cline.bot/api/v1/users/me/plan/usage-limits`；显示 5 小时、周、月三窗口已用百分比与重置倒计时（`data.limits[]` 的 `type`/`percentUsed`/`resetsAt`）。官方文档只公布三窗口口径、不公布数值上限，只显示百分比不换算金额。无套餐（404 或空 limits）、401/403、无法识别都给明确提示并保留上一份快照，不显示 0%。端点字段来自多份社区实现一致口径（dsh-clinebot 等，真实订阅验证过），属于非官方文档接口，可能随上游变化。验证程度：解析层有单测与属性检查覆盖，未用真实 Key 端到端实测。

### 腾讯云 Token Plan 个人版

Provider id `tokenhub-plan`（DSH 模型导入向导登记名）/ `tencent-tokenplan`（OpenClaw 官方插件名）/ `tencent-token-plan`；通用 `tokenhub` 是按量计费，不进订阅集合。额度在腾讯云控制面 API，套餐推理 Key（`sk-tp-…`）调不动，必须另配腾讯云 SecretId/SecretKey（`TENCENTCLOUD_SECRET_ID` / `TENCENTCLOUD_SECRET_KEY`，子用户授 TokenHub 只读权限即可，插件设置页「额度凭据」可填），以 TC3-HMAC-SHA256 签名调 `POST https://tokenhub.tencentcloudapi.com/`（Action=`DescribeTokenPlanPersonalPackage`，Version=`2026-03-22`，Region=`ap-guangzhou`）。通用版（ProductType=`personal`）与 Hy 版（`personal-hunyuan`）两池可同时持有，信息栏按积分加权合并显示一个月窗口已用百分比（`TotalUsed`/`TotalCredits`，缺失时回退 `CycleCredits`）与较早的周期到期日（`PeriodEndDate`）；`PackageStatus=used_up` 恒显示 100%，未购买/欠费隔离/已终止给无套餐提示，不显示 0%。字段契约来自腾讯云官方管控面 API 文档（2026-11-17 新增接口）与社区已验证实现一致口径；签名有已知向量单测，解析有单测与属性检查，未用真实 SecretId/SecretKey 端到端实测。

### 阶跃星辰 Step Plan

Provider id `stepfun-plan` / `step-plan`（国内站 `api.stepfun.com`）、`stepfun-plan-intl`（国际站 `api.stepfun.ai`），两站各成独立源、账号与套餐互不相通；按量计费的 `stepfun` 保持余额制。凭据是套餐 Key 本身（`STEP_PLAN_API_KEY`，回退 `STEPFUN_PLAN_API_KEY`，DSH 凭据或同名环境变量；按量 Key 在套餐端点会被拒，不登记冒充），以 Bearer 调官方 `GET /step_plan/v1/usage`。字段口径以官方文档（platform.stepfun.com/docs/zh/step-plan/usage）为准：`plan.name`/`plan.subscription.expires_at_ms` 与 `quota.credit_buckets[]`（`type`/`total`/`remaining` 整数字符串/`used_percent`/`resets_at_ms`）；订阅桶与加油包桶按 Credit 总量加权合并为一个月窗口，重置取订阅桶 `resets_at_ms`、缺失回退订阅到期。旧 Coding Plan 的 5 小时/周窗口在 `quota.windows[]`（官方未给窗口字段形态，按 `used_percent`/`resets_at_ms` 与 type/name 识别，社区实现 yetone/magpie 同口径），识别不了的窗口跳过。无生效套餐（`plan.family=none` 或 `quota.reason=no_active_subscription`）、401/403、无法识别都给明确提示并保留上一份快照，不显示 0%。Credits 只显示百分比不换算金额。验证程度：官方文档字段 + 解析单测与属性检查，未用真实 Key 端到端实测。

### ZenMux / NanoGPT / Synthetic / Ollama Cloud（2026-12-19 全量清仓）

- **ZenMux**（`zenmux`）：官方管理接口 `GET https://zenmux.ai/api/v1/management/subscription/detail` 只接受 Management API Key（`ZENMUX_MANAGEMENT_API_KEY`，插件设置页「额度凭据」可填），普通推理 Key 读不了。按官方字段显示 5 小时与周窗口（`data.quota_5_hour` / `data.quota_7_day` 的 `usage_percentage` 为 0–1 分数、`resets_at`）；`data.quota_monthly` 只有上限没有实时已用，不编造月窗口。免费档/无套餐、401/403、无法识别都明确提示并保留上一份快照。
- **NanoGPT**（`nanogpt`）：推理 Key `NANOGPT_API_KEY` 调官方 `GET https://nano-gpt.com/api/subscription/v1/usage`，显示周窗口（`weeklyInputTokens.percentUsed` / `resetAt`）；日窗口信息栏无对应位置，不硬塞；试用额度存在时按月窗口显示；`degraded: true` 时计数不可用，保留上一份快照而不是显示假 0%。
- **Synthetic**（`synthetic`）：`SYNTHETIC_API_KEY` 调官方 `GET https://api.synthetic.new/v2/quotas`，只按已核官方示例字段 `subscription.limit` / `requests` / `renewsAt` 解析为周窗口；形态无法识别时保留上一份快照。
- **Ollama Cloud**（`ollama-cloud` / `ollama`）：`OLLAMA_API_KEY` 调官方 `GET https://ollama.com/api/balance`。旧套餐 `included.session` / `included.weekly` 的 `remaining_percent` 反推已用（session 按 5 小时位）；新套餐按月度 credits 余额/额度显示月窗口。官方限流 10 req/min，插件常规刷新节奏远低于此。

### 通用网关 New API / One API / Sub2API

Provider id `new-api` / `one-api` / `sub2api` / `packycode` / `packyapi` / `anyrouter` / `agentrouter` 共用一个通用网关源。DSH 宿主不向插件暴露自定义 provider 的 baseURL，所以站点地址与 Key 在插件设置页「额度凭据」填（`CUSTOM_GATEWAY_BASE_URL` / `CUSTOM_GATEWAY_API_KEY`，或同名环境变量）；Key 只发往用户填写的站点，不存储到插件配置、不进错误信息。地址只接受 http/https、拒绝内嵌凭据，并剥掉尾部 `/v1`。依次探测三种已核形态：Sub2API `GET {base}/v1/usage`（`rate_limits[]` 5h/7d、`subscription.*_usage_usd` / `*_limit_usd`、`quota.limit` / `used`）、New API `GET {base}/api/usage/token`（官方字段 `data.total_granted` / `total_used` / `total_available` / `unlimited_quota` / `expires_at`）、New API 计费兼容 `GET {base}/v1/dashboard/billing/subscription` + `/usage`（`hard_limit_usd`、`total_usage` 为 cents）。401/403 立即停止下探并提示凭据问题；单额度池记月窗口位；无限额度不编造百分比。

### Vercel AI Gateway Token Pass 与已适配变更同步

`vercel-ai-gateway` 用 `AI_GATEWAY_API_KEY` 调官方 `GET https://ai-gateway.vercel.sh/v1/credits`（容忍 decimal string）。官方 REST 文档（2026-12-17 更新）同一响应含预付 `balance`（不含 Token Pass）与 `token_pass`：无生效 Token Pass 时为 `null`，信息栏显示预付余额；有则 `token_pass.remaining` / `resets_at` 为月度剩余额度与重置时刻，`token_pass.window` 为 $5 档固定 5 小时窗（`limit` 为月授予额的 20%、`used` / `resets_at`），信息栏显示 5 小时与月度双窗口（月授予额由 `limit × 5` 反推），剩余额度与预付余额在悬停明细分开显示。Token Pass Plus / legacy 无 5 小时窗（`window: null`），只显示剩余额度、不编月百分比；`remaining` 暂时读不到（`null`）且无窗时保留上一份快照，不拿预付余额冒充套餐。OpenRouter 余额按官方 `GET /api/v1/credits` 的 `data.total_credits - data.total_usage` 计算（保留旧形态兜底）。MiniMax M Plan 新形态（`current_interval_used_percent` 字符串百分比、`current_interval_status` 1 正常 / 2 用尽 / 3 无限制，周窗口同理）与 Kimi 新会员月总额窗口已同步解析。阿里 Qwen Token Plan Team 变体（`qwen-token-plan-team` / `qwen-token-plan-team-cn`）并入既有阿里订阅源。

以上新增源的验证程度一致：官方文档字段逐项核对 + 解析单测与属性检查（百分比恒在 [0,100]、单调），未用真实 Key 端到端实测；无 Key、凭据失效、无套餐、响应无法识别都给明确提示并保留上一份快照，不显示假 0%。

### Fireworks Nexus（2026-12-23 每日扫描）

Provider id `fireworks-nexus` / `nexus`。Fireworks Nexus 是独立于平台按量计费的订阅（Pro $8/月含 $40 开源模型用量，另有 Max/Ultra/Team），含用量按 5 小时滚动窗 + 月窗重置。官方 Nexus CLI 在 DSH 里默认写 provider id `fireworks`，与平台账单同 id 同 `FIREWORKS_API_KEY`，信息栏三态互斥下 `fireworks` 保持账单口径；把 provider id 改成 `fireworks-nexus` 即显示订阅窗口（花费账户仍记在 fireworks）。字段口径来自官方开源 Nexus CLI（fw-ai-external/nexus-cli）credit-standing 源码逐项核对：`GET https://api.fireworks.ai/verifyApiKey` 从响应头 `x-fireworks-account-id` / `x-fireworks-developer-email` 定位账号与邮箱，`GET /v1/accounts/{a}/users?filter=email="…"` 定位座位，再 `GET /v1/accounts/{a}/users/{u}/nexusPlanUsage` 读 `rollingWindow.usedPercent`（5 小时窗）与 `monthly.usedPercent`（月窗），均为 0–100 已用百分比；官方解析不含重置时间，信息栏不编造重置倒计时。凭据复用推理 Key（`NEXUS_DSH_FIREWORKS_API_KEY` 优先、回退 `FIREWORKS_API_KEY`），只发往 `api.fireworks.ai`、不存储，邮箱只用于本次座位查询、不进错误信息。无 Key、401/403、无座位（服务账号 Key 无邮箱等）、404 无套餐、双窗读不到都明确提示并保留上一份快照，不显示假 0%。验证程度：官方 CLI 源码字段 + 解析单测与属性检查，未用真实 Key 端到端实测。

### Mistral Vibe（2026-12-24 每日扫描）

Provider id `mistral`（DSH 预置）。Mistral Vibe 订阅（Pro $14.99/月、Max $74.99/月为 Pro 的 5 倍用量、Team $24.99/席/月，2026-12-23 新增 Max 档）含 Vibe 用量与 API 月度 allowance 两池，Vibe 池另有周限（Pro/Max）与 5 小时窗。字段口径来自官方 Beta Billing 文档（docs.mistral.ai/api/endpoint/beta/billing）与官方开源 Vibe CLI（mistralai/mistral-vibe）`vibe/app_server/_billing.py` 逐项核对：`GET https://api.mistral.ai/v1/billing/budget` 返回 `vibe_budget` / `api_budget` 两池（`usage_percentage` 0–100、`initial_budget`、`currency`、`reset_at`、`windows[{name: month|seat_month|week|5h、counts_for、usage_percentage、resets_at}]`，官方 CLI 另读 `included` 判定 Vibe 额度、缺失时以 `initial_budget > 0` 判定，`initial_budget` 官方宣布 2027-01-15 移除）；`GET /v1/billing/subscription` 的 `plan_name`（FREE/INDIVIDUAL/EDU/TEAM，不区分 Pro/Max）只作套餐名。信息栏主显 Vibe 5 小时/周/月窗口（同名多窗按 `counts_for` 取用户自己，未知窗口名跳过不猜，窗口未开始 `resets_at: null` 不编倒计时）；API 池剩余金额在悬停明细，无 Vibe 额度时 API 池月百分比作月窗主显。凭据复用推理 Key `MISTRAL_API_KEY`，只发往 `api.mistral.ai`、不存储；官方文档写明无组织用量权限时返回用户自己座位的预算，无座位/座位月未生效返回 403（按无套餐提示），401 按凭据失效，404（平台不提供 billing）按无法识别保留上一份快照，双池无额度明确提示，不显示假 0%。验证程度：官方文档 + 官方 CLI 源码字段逐项核对、解析单测与属性检查，未用真实 Key 端到端实测。

### OpenAI（2026-12-24）

Provider id `openai`（DSH 预置）。OpenAI 没有余额接口，旧版在余额位放的是“$20 减本地记账”的估算值，和账户真实情况无关，已删除。现在按云账单制显示组织本月真实花费：官方 Costs API `GET https://api.openai.com/v1/organization/costs?start_time=<本月 1 日 00:00 UTC>&bucket_width=1d&limit=31`，按 `data[].results[].amount.value` 求和（`currency` 必须为 `usd`），`has_more` 时按 `next_page` 续翻，最多 3 页。该接口只接受组织 Admin Key（`sk-admin-…`，在 platform.openai.com 的 Admin keys 页创建），普通推理 Key 读不了费用，所以单独登记为 `OPENAI_ADMIN_KEY`，在插件设置页「额度凭据」可填，也可以设同名环境变量；Key 只发往 `api.openai.com`、不存储到插件配置、不进错误信息。未配置时信息栏明确提示去哪里填，不显示假 0；401/403/5xx、非 usd 币种、金额非数字、响应无法识别、超出页数都给明确错误并保留上一份成功快照。Costs API 按 UTC 日分桶，月初边界以 UTC 为准，数据可能比控制台晚几分钟。验证程度：按官方 API 参考的字段实现，有端到端桩测试（请求形态、求和、续翻、错误矩阵、保留快照、密钥不泄漏），未用真实 Admin Key 实测。

### 2026-12-24 新接的账户数据

- **Anthropic**：`GET https://api.anthropic.com/v1/organizations/cost_report`，Admin Key，金额是美分，按 UTC 日统计，当天要等日终才出现。
- **xAI**：Management Key 先校验并取得团队 id，再读预付余额和本周期账单预览，金额是美分。
- **Baseten**：`GET /v1/billing/usage_summary`，显示 Model APIs 本月花费。
- **七牛云**：`GET /v4/stat/usage/apikey/cost?type=month`，当前 `sk-` Key 的本月标准价花费，人民币。
- **PPIO**：`GET /openapi/v1/billing/balance/detail`，`availableBalance` 单位 1/10000 元。
- **Venice**：`GET /api/v1/api_keys/rate_limits` 的 `balances.USD`。
- **Cubence**：`GET /api/v1/user/subscription-info` 的 `normal_balance.amount_dollar`。
- **Radius**：先列组织，再读 `billing/balance` 的 `available`，美元。Key 需要 Billing 权限。
- **YesCode**：官方安装脚本使用的 `X-API-Key` 余额接口；组织 Key 读当日剩余。
- **Kilo Code**：官方客户端使用的 `/api/profile/balance`，界面按美元显示。该路径没有单独的公开文档。
- **ModelScope**：官方 OpenAPI 魔粒余额，信息栏显示魔粒，不换算成人民币。
- **GitHub Copilot**：VS Code Copilot 客户端使用的 `copilot_internal/user`，显示高级请求月窗口。没有公开文档。
- **v0**：`GET https://api.v0.dev/v1/user/billing`，复用 `V0_API_KEY`。官方定价把包含的 credits 按美元计。有月度总额且剩余不超过总额时显示月窗口；否则显示剩余 credits。
- **Qoder / Qoder CN**：官方 CLI 先 `POST /api/v1/jobToken/exchange`，再 `GET /api/v2/quota/usage`。国际站 `openapi.qoder.sh`，中国站 `openapi.qoder.com.cn`。要另配个人访问令牌。`totalUsagePercentage` 按官方 CLI 的规则：0–1 先乘 100。
- **Amp**：官方 CLI 的 `POST https://ampcode.com/api/internal`，method `userDisplayBalanceInfo`。只认返回文本里的美元余额；只有百分比、没有金额时不显示。这条路径没有公开文档。
- **科大讯飞 Astron**：官方 CLI `GET https://maas.xfyun.cn/api/v1/gpt-finetune/cli/v1/maas/balance`，CLI 令牌。上游金额单位是分，按 CLI 除以 100 显示为元。推理 Key 读不了。

- **Cursor**：本机 Cursor 登录仍是明文 JWT 时读取；否则用粘贴的 `WorkosCursorSessionToken`。`GET https://cursor.com/api/usage-summary` 显示本月已用百分比。加密后的本地令牌读不了。
- **Trae**：本机 CLI 登录，或粘贴 Cookie 后先换短期令牌，再读 credits 用量。
- **CodeBuddy / WorkBuddy**：本机仍是明文的登录文件，或粘贴令牌 / Cookie。国内站和国际站分开。
- **SCNet Token Plan / LongCat**：粘贴控制台 Cookie，读套餐余量。
- **JetBrains AI**：读本机 IDE 的额度文件，不联网。
- **Zed**：粘贴用户 id 和访问令牌，读编辑预测额度。不读系统钥匙串。
- **Devin / Windsurf**：粘贴会话 JSON；没有会话时才读本机缓存，缓存可能滞后。
- **Augment**：本机 `~/.augment/session.json`，或粘贴 Cookie / 令牌。
- **Antigravity**：官方 `agy usage --json`。API Key 登录读不到这份用量。
- **Perplexity**：粘贴会话 Cookie。部分网络会被网站防护拦住。
- **硅基流动中国站**：粘贴控制台 Cookie，余额按 10^-12 元换算。
- **硅基流动国际站**：粘贴 `cloud.siliconflow.com` 的 Cookie，读 `GET /biz-server/api/v1/user/info` 的 `totalBalance`，美元。公开接口 `GET https://api.siliconflow.com/v1/user/info` 现查返回 410。无会话时控制台 307 到登录页。
- **百度 Comate**：粘贴含 `BDUSS` 的 Cookie，读 `GET https://comate.baidu.com/api/user/agent/balance` 的四桶积分。无 Cookie 时返回 `UNAUTHORIZED`。License 不能读积分。
- **豆包**：火山引擎 AK/SK 签名调用 `QueryBalanceAcct`，显示 `AvailableBalance`，人民币。这是火山引擎账户余额。
- **Meta**：`muse usage --json`，或本机 `~/.config/muse/auth.json` 的登录去调 `POST https://api.meta.ai/muse-code/key`。没有 `subs_usage` 时不显示额度。
- **Replit**：Enterprise Admin 的 `rpl_` Key 读 `GET https://api.replit.com/v1/usage` 的 `totalCostUsd`。这是当前账期的用量成本，不是剩余 credits。无 Key 时该接口返回 401。
- **华为云 MaaS**：AK/SK 签名读 `GET https://bss.myhuaweicloud.com/v2/accounts/customer-accounts/balances`。显示现金账户金额减去欠费，人民币。这是按量账户余额，不是 Token Plan 剩余 token。没有现金账户时不显示 0。
- **优刻得**：PublicKey/PrivateKey 签名读 `GetBalance`。优先 `AmountAvailable`，没有该字段时才用 `Amount`。Compshare 的套餐次数不走这个余额。
- **302.AI**：粘贴 refresh token，先 `POST /api/v1/auth/refresh`，再读 `GET /user/info` 的 `data.balance`，美元。官方文档里的 `/dashboard/balance` 现查返回 404。刷新失败不显示 0。
- **StreamLake**：粘贴含 `sl-csrf` 的控制台 Cookie，读 `DescribeWalletBalance` 的 `available`。国际站美元，中国站人民币。KwaiKAT 套餐余量不走这个钱包。
- **网易有道智云**：粘贴含 `thinkflow-session-token` 的 Cookie，读 `/subscription/current` 的 `remainAmount` 和 `/account/overview` 的 `walletBalance`，两者相加，人民币。无会话时返回 403。
- **天翼云**：粘贴控制台 Cookie，读 `GET /maas/modelService/programming/plan/order/list` 的 `selfDevUsage.usagePercentage`。无会话时返回登录超时。
- **蚂蚁百灵**：粘贴 `chat.ant-ling.com` 的控制台 Cookie，读 `GET /api/recharge/balance`。优先 `availableBalance`，没有该字段时才用 `balance`，人民币。无会话时返回 `USER_NOT_LOGIN`。模型 Key 读不了。
- **Cerebras**：粘贴含 `authjs.session-token` 的 Cookie，或只粘贴该 token。先 `ListMyOrganizations` 取唯一的 `PERSONAL` 组织，再读控制台 `getCreditBalanceSummary` 的 `data.available`。这个字段是美分，显示时换成美元。无会话时 GraphQL 返回必须登录。缺 `available` 不显示 0。模型 Key 读不了。
- **Azure OpenAI**：Entra 服务主体换管理令牌，再 `POST` Cost Management Query，按 `ServiceTier` 和 `MeterSubCategory` 分组。官方文档写明门户用 Service tier = Azure OpenAI 隔离这项花费。只合计这两列里带 Azure OpenAI / Azure Open AI 的行，金额用 `PreTaxCost`，币种用返回的 `Currency`。只写模型名的行（例如 `gpt-5`）不计入，避免把别的 Foundry 模型算进来。204、没有行、或有行但对不上标签时，不显示 0。模型 Key 读不了。
- **Groq**：粘贴约 30 天有效的 `stytch_session`，每次刷新换成短期 JWT，再合计本月活动花费。不要贴 5 分钟就过期的 JWT。
- **TypeSafe**：粘贴 `console.typesafe.ai` 的 Cookie，读 `GET /api/billing/overview` 的 `billing.balance`，美元。无会话时该接口返回 401。
- **Lovable**：官方 `GET /v1/workspaces` 与 `GET /v1/workspaces/{id}/credits/balance`。Key 需要 Business 或 Enterprise，以及 `workspaces:read`。显示 `available_credits`，单位是 credits，不是美元。
- **Google**：读 `~/.gemini/oauth_creds.json`，必要时用本机已安装的 Gemini CLI 里的 OAuth 客户端和 refresh token 换 access token，再调 `loadCodeAssist` 与 `retrieveUserQuota`。显示剩余比例最低的模型额度。插件源码不保存这份客户端。
- **百度千帆**：控制台 Cookie 读 `GET https://console.bce.baidu.com/api/qianfan/charge/tokenPlanPersonal/resource`。无会话时该接口 302 到登录页。
- **商汤 SenseNova**：`POST https://signin.sensecore.cn/oauth2/token` 用 refresh token 换短期令牌，再读 `GET https://platform.sensenova.cn/lite/console/v1/tokenplan/pool-usage`。无令牌时该接口返回 401。
- **RightCode**：模型 Key 读 `GET https://www.rightapi.ai/account/summary` 的 `balance`，美元。无效 Key 现查返回 401。
- **AICodeMirror**：控制台 Cookie 读 `GET https://www.aicodemirror.com/api/wallet`。`balance` 与 `bonusBalance` 单位是厘。无会话时返回 401。

以上都有桩测试。没有用真实账号逐家实测。302.AI 官方文档里的 `/dashboard/balance` 现查返回 404，改读控制台 refresh token 和 `/user/info`。Replit 个人账号的 GraphQL 要求 persisted query，没有核对到可用的查询，所以个人账号不接；Enterprise Admin API 已接。DashScope 的配额路径存在，但官方文档没有给出可用普通 Key 读取的余额样本，所以不接。华为云 Token Plan 的剩余 token 仍只在控制台，已接的是按量现金余额。

仍降级的五家，这次按官方文档、控制台前端和同类工具又核了一遍：

- **Google Vertex AI**：促销额度只在控制台 Credits 页。Cloud Billing 的 credits 路径现查返回 404。`generateInsights` 要登录，而且是自然语言分析，不是稳定的花费字段。Cloud Monitoring 的配额是速率上限，不是余额。
- **NVIDIA NIM**：官方已说明 build.nvidia.com 不再使用 credits，试用按未公开的速率限制。NVCF OpenAPI 没有剩余额度接口。
- **京东云 Token Plan**：官方写明剩余 Credits 只在控制台「用量统计」。`DescribeAccountAmount` 是云账户现金，不是 Token Plan 剩余额度。JoyBuilder SDK 的接口列表里没有 Token Plan 余量接口。控制台未登录会跳到登录页，前端包拿不到。
- **Compshare**：官方写明剩余调用次数只在控制台「套餐管理」。UCompShare API 索引没有套餐余量 Action。`cp.compshare.cn` 上任意 `/v1/` 路径在无效 Key 时都返回 401，不能据此认定存在用量接口。MiniMax 积分包不是 Agent Plan 调用次数。
- **KwaiKAT**：控制台前端能确认的是钱包 `DescribeWalletBalance` 和 `FetchBillingMode`，用量接口给的是 token 明细，不是 Coding Plan 剩余额度。钱包现金不显示成套餐余量。
### Atlas Cloud（2026-12-25 每日扫描）

Provider id `atlascloud` / `atlas-cloud`（非 DSH 预置）。凭据是模型 API Key 本身（`ATLASCLOUD_API_KEY`，`apikey-…`，DSH 凭据或同名环境变量；官方 Billing Public API 不接受 management key），以 Bearer 调官方只读接口 `GET https://api.atlascloud.ai/public/v1/balance`，Key 只发往 `api.atlascloud.ai`、不存储。官方示例响应字段逐项：`{object:"balance", scope:"account", account:{id,name,type}, available:{value:"125.500000",currency:"usd"}, cash:{value,currency}, bonus:{value,currency}, subscription_bonus:{value,currency}, frozen:{value,currency}, credit_grant:{status,granted,used,remaining_overdraft,overdrawn}, request_id}`，金额为六位小数字符串。信息栏显示账户余额 `available.value`（容忍 number/string），悬停明细的赠金为 `bonus + subscription_bonus`（缺失按 0）、充值余额为 `cash`；`available` 缺失、为负数或币种不是 `usd` 时返回无法识别并保留上一份快照，不拿异币种冒充 USD，也不显示假 0。边界：官方明说 Coding Plan 点数是独立额度、不在账户余额内，且无只读接口读周/月点数——显示的是账户余额，不编造点数窗口。无 Key、401/403 按凭据问题提示。验证程度：官方文档字段逐项核对 + 解析单测与属性检查，未用真实 Key 端到端实测。

### Morph Ultra（2026-12-26 每日扫描）

Provider id `morph` / `morphllm`（非 DSH 预置）。凭据是 Morph API Key 本身（`MORPH_API_KEY`，DSH 凭据或同名环境变量），以 Bearer 调官方只读接口 `GET https://api.morphllm.com/api/v1/account/usage`，Key 只发往 `api.morphllm.com`、不存储。官方文档（docs.morphllm.com，2026-12-02 更新）响应字段逐项：`account`（personal/organization）、`currency:"USD"`、`start`/`end`、`total{spend,requests,inputTokens,cachedInputTokens,outputTokens}`、`days[]`、`models[]`、`ultraDailyAllowance{date,limit,spent,resetsAt}`。信息栏显示 Ultra 日额度窗口：已用百分比 = `spent/limit`（钳制 0–100，`spent` 超过 `limit` 显示 100 不溢出），重置时间用官方 `resetsAt`（次日 00:00 UTC，缺失不编倒计时），悬停明细带剩余金额 `limit-spent`（下限 0，USD、API 标价口径；日限额以接口 `limit` 为准，不硬编码官方当前 $70/天）。`ultraDailyAllowance` 为 null（Ultra 不覆盖该 Key 或无日限额）按无套餐明确提示，不显示假 0%；`currency` 非 USD、`limit<=0`/缺失/非数字、`spent` 缺失/负数/非数字或形态对不上时返回无法识别并保留上一份快照。无 Key、401/403 按凭据问题提示。验证程度：官方文档字段逐项核对 + 解析单测与属性检查，未用真实 Key 端到端实测。
