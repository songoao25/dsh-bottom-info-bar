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
| `openai` | 是 | 估算余额 | OpenAI 没有通用公开余额端点；估算值会明确标注 |
| `openai-codex`、`opencode`、`opencode-go`、`dsh-opencode-go`、`zai`、`zai-coding-cn`、`xiaomi-token-plan-*`、`minimax`、`minimax-cn`、`qwen-token-plan`、`qwen-token-plan-cn`、`qwen-token-plan-individual`、`qwen-token-plan-individual-cn`、`kimi-coding` | 是 | 真实订阅/套餐数据 | 走各自已适配的额度来源；`dsh-opencode-go` 复用 `opencode-go` 订阅源并优先读取该插件的 `opencodeGoUsage` 服务；阿里 Token Plan 与 Kimi For Coding 的验证边界见文末小节 |
| `together`、`fireworks`、`amazon-bedrock`、`cloudflare-ai-gateway`、`cloudflare-workers-ai` | 是 | 真实本月账单 | 走服务商/云账户账单接口 |
| `ant-ling`、`anthropic`、`azure-openai-responses`、`baseten`、`cerebras`、`github-copilot`、`google`、`google-vertex`、`groq`、`huggingface`、`mistral`、`nvidia`、`vercel-ai-gateway`、`xai` | 是 | 明确降级 | 当前没有可由 DSH 常规推理凭据安全、稳定读取的统一余额/配额接口；仍显示模型并保持本地账本 |

## 为什么不直接把所有管理接口都接上

“有一个管理 API”不等于“可拿当前模型 API Key 去读”。例如 Anthropic、Mistral 和 xAI 的用量/账单 API 都可能要求单独的组织管理员或管理密钥，有的还要求 team/workspace id；把普通推理密钥发送到这些端点既会失败，也会误导用户配置凭据。插件目前不自动猜测团队标识、不提升权限、不读取网页 Cookie，也不调用写操作。

后续为某一服务商增加账户数据适配前，必须同时满足：官方稳定文档、只读端点、明确的最小权限凭据、可测试的响应样本、币种/时间范围语义，以及失败时不覆盖旧快照。否则维持“模型与账本 + 明确降级”。

## 维护约束

`src/constants.js` 中的 `CREDENTIAL_CATALOG` 是额度数据源的单一生源：host 的可写凭据白名单、设置页「额度凭据」区、测试的覆盖守卫都从它派生；新增一个来源只改这张表 + fetch/parse，不要在别处再硬编码凭据名。适配新服务商的选型顺序、凭据规则与验收清单见 [CONTRIBUTING.md 的 “Quota data source adapters”](../CONTRIBUTING.md#quota-data-source-adapters)。

`src/constants.js` 中的 `DSH_PRESET_PROVIDERS` 是测试锁定的宿主兼容性基线。DSH 增加预置 provider 时，必须先为它在 `PROVIDER_IDENTITY` 指定账户归属和在需要时指定默认账本币种；测试不允许它悄悄退化为未知服务商。

### Volcengine Ark

Custom provider `volcengine-ark` plus plan lanes `ark-agent-plan` / `ark-coding-plan`. Built-in pricing covers `deepseek-v4-1-flash-economy-261017` and `deepseek-v4-1-flash-261017`, using Beijing weekday peak windows (09:00–12:00, 14:00–18:00) at request completion. Prices verified against [Ark pricing](https://www.volcengine.com/docs/ark/model-pricing) on 2026-10-29. Cache storage fees are excluded. Previously unpriced records are not backfilled. Other custom provider IDs and model aliases require separate pricing entries.

订阅额度：用量在控制面 OpenAPI，套餐推理 Key 调不动，必须另配火山引擎 AK/SK（`VOLC_ACCESS_KEY` / `VOLC_SECRET_KEY`，IAM 子用户授 `ArkReadOnlyAccess` 只读即可，插件设置页「额度凭据」可填），以 HMAC-SHA256 V4 签名调 `POST https://open.volcengineapi.com/?Action=GetAFPUsage|GetCodingPlanUsage&Region=cn-beijing&Version=2024-01-01`。Agent Plan 显示 5 小时/周/月三窗口（`Result.AFPFiveHour/AFPWeekly/AFPMonthly`，Quota/Used/Percent），Coding Plan 显示 session/周/月三窗口（`Result.QuotaUsage[]`，只给 Percent 已用百分比）；`ark-agent-plan` / `ark-coding-plan` 只查对应套餐（同账号可双订，不互相回落），通用 `volcengine-ark` 先查 Agent、无套餐再查 Coding。未配置、签名/权限失败、无套餐、无法识别都给明确提示并保留上一份快照，不显示 0%。Action 与字段契约来自官方 ark-cli 与多份社区实现一致口径（官方未公开逐字段文档）；签名有已知向量单测，解析有单测与属性检查，未用真实 AK/SK 端到端实测。

### 阿里 Token Plan（百炼 Credits 订阅）

Provider id `qwen-token-plan`、`qwen-token-plan-individual`（国际站 `ap-southeast-1`）与 `qwen-token-plan-cn`、`qwen-token-plan-individual-cn`（中国站 `cn-beijing`，后者为个人版），信息栏显示名统一为 Qwen Token Plan；两个站点的额度快照各自独立，不串账。额度没有 API Key 数据面端点：推理套餐 Key（`sk-sp-…`）只能推理，读不到额度，所以改用阿里云 AccessKey（`ALIBABA_CLOUD_ACCESS_KEY_ID` / `ALIBABA_CLOUD_ACCESS_KEY_SECRET`，RAM 用户即可），走两条只读链路——一是官方 OpenAPI `GetSubscriptionStats`（按席位汇总总/剩余 Credits），二是官方 CLI 同款链路（AK/SK 换控制台临时令牌，再从控制台网关取月度已用百分比与重置时间）。RAM 用户需由主账号在 RAM 控制台同时授予系统策略 `AliyunTokenPlanReadOnlyAccess` 与 `AliyunBSSReadOnlyAccess`，并在百炼控制台「账号管理」分配管理员或订阅套餐权限（只授系统策略、漏掉这步分配，额度仍读不到）；控制台链路还需额外自定义策略授予 `modelstudio:GenerateCLIAccessToken`。任一链路成功即显示对应窗口；都失败时按“未配置 / 凭据或权限不足 / 未订阅 / 无法识别”给可操作提示，并保留上一份成功快照，不显示 0%。凭据可以在插件设置页的「额度凭据」里直接填（写入 DSH 凭据存储，不写插件配置），也可以走环境变量。两条链路都只读，不读浏览器 Cookie，也不写远端状态。验证程度：签名与解析按官方文档、官方 CLI 源码实现并有单测覆盖，但尚未用真实订阅账号做端到端实测——个人版 `GetSubscriptionStats` 的返回形态与国际站网关组合以实机为准。

### Kimi For Coding

Provider id `kimi-coding`，凭据是订阅的专属 API Key（`KIMI_API_KEY`，DSH 里 kimi-coding 的凭据名；回退 `KIMI_CODING_API_KEY` / `MOONSHOT_API_KEY`），以 Bearer 调 `GET https://api.kimi.com/coding/v1/usages`，国内站失败时自动回退国际站 `https://api.kimi.ai/coding/v1/usages`；显示 5 小时与周两个窗口，401/403 按凭据失效提示，不显示 0%。Key 同样可以在插件设置页的「额度凭据」里填。Kimi 没有公开的官方文档，端点与字段来自三份独立社区实现的一致口径，属于非官方文档接口，可能随上游变化；解析失败时保留上一份快照并提示无法识别。验证程度：解析层有单测覆盖，端点本身未在本机用真实 Key 实测。

### OpenKodo

Custom provider `openkodo`（非 DSH 预置目录成员），凭据是推理 API Key 本身（`OPENKODO_API_KEY`，`ok_live_…`，DSH 凭据或同名环境变量），以 Bearer 调官方只读接口 `GET https://api.openkodo.dev/api/plugin/usage`；显示 5 小时、7 天与月度套餐三个窗口的已用百分比与重置倒计时。字段口径对齐官方插件 OpenKodo/OpenKodo-magpie-plugin：百分比字段优先、micros 推算兜底、旧服务端块起点推算重置；按官方口径套餐不是美元余额，只显示百分比，不换算金额。无套餐、401/403、无法识别的响应都给明确提示并保留上一份快照，不显示 0%。验证程度：按官方文档与官方插件源码实现，解析层有单测与属性检查覆盖，未用真实 Key 端到端实测。

### ClinePass

Provider id `clinebot`（DSH 生态插件登记名）/ `clinepass` / `cline-pass`，凭据是推理 API Key 本身（`CLINE_API_KEY`，回退 `CLINEBOT_API_KEY`，DSH 凭据或同名环境变量），以 Bearer 调 `GET https://api.cline.bot/api/v1/users/me/plan/usage-limits`；显示 5 小时、周、月三窗口已用百分比与重置倒计时（`data.limits[]` 的 `type`/`percentUsed`/`resetsAt`）。官方文档只公布三窗口口径、不公布数值上限，只显示百分比不换算金额。无套餐（404 或空 limits）、401/403、无法识别都给明确提示并保留上一份快照，不显示 0%。端点字段来自多份社区实现一致口径（dsh-clinebot 等，真实订阅验证过），属于非官方文档接口，可能随上游变化。验证程度：解析层有单测与属性检查覆盖，未用真实 Key 端到端实测。

### 腾讯云 Token Plan 个人版

Provider id `tokenhub-plan`（DSH 模型导入向导登记名）/ `tencent-tokenplan`（OpenClaw 官方插件名）/ `tencent-token-plan`；通用 `tokenhub` 是按量计费，不进订阅集合。额度在腾讯云控制面 API，套餐推理 Key（`sk-tp-…`）调不动，必须另配腾讯云 SecretId/SecretKey（`TENCENTCLOUD_SECRET_ID` / `TENCENTCLOUD_SECRET_KEY`，子用户授 TokenHub 只读权限即可，插件设置页「额度凭据」可填），以 TC3-HMAC-SHA256 签名调 `POST https://tokenhub.tencentcloudapi.com/`（Action=`DescribeTokenPlanPersonalPackage`，Version=`2026-03-22`，Region=`ap-guangzhou`）。通用版（ProductType=`personal`）与 Hy 版（`personal-hunyuan`）两池可同时持有，信息栏按积分加权合并显示一个月窗口已用百分比（`TotalUsed`/`TotalCredits`，缺失时回退 `CycleCredits`）与较早的周期到期日（`PeriodEndDate`）；`PackageStatus=used_up` 恒显示 100%，未购买/欠费隔离/已终止给无套餐提示，不显示 0%。字段契约来自腾讯云官方管控面 API 文档（2026-11-17 新增接口）与社区已验证实现一致口径；签名有已知向量单测，解析有单测与属性检查，未用真实 SecretId/SecretKey 端到端实测。

### 阶跃星辰 Step Plan

Provider id `stepfun-plan` / `step-plan`（国内站 `api.stepfun.com`）、`stepfun-plan-intl`（国际站 `api.stepfun.ai`），两站各成独立源、账号与套餐互不相通；按量计费的 `stepfun` 保持余额制。凭据是套餐 Key 本身（`STEP_PLAN_API_KEY`，回退 `STEPFUN_PLAN_API_KEY`，DSH 凭据或同名环境变量；按量 Key 在套餐端点会被拒，不登记冒充），以 Bearer 调官方 `GET /step_plan/v1/usage`。字段口径以官方文档（platform.stepfun.com/docs/zh/step-plan/usage）为准：`plan.name`/`plan.subscription.expires_at_ms` 与 `quota.credit_buckets[]`（`type`/`total`/`remaining` 整数字符串/`used_percent`/`resets_at_ms`）；订阅桶与加油包桶按 Credit 总量加权合并为一个月窗口，重置取订阅桶 `resets_at_ms`、缺失回退订阅到期。旧 Coding Plan 的 5 小时/周窗口在 `quota.windows[]`（官方未给窗口字段形态，按 `used_percent`/`resets_at_ms` 与 type/name 识别，社区实现 yetone/magpie 同口径），识别不了的窗口跳过。无生效套餐（`plan.family=none` 或 `quota.reason=no_active_subscription`）、401/403、无法识别都给明确提示并保留上一份快照，不显示 0%。Credits 只显示百分比不换算金额。验证程度：官方文档字段 + 解析单测与属性检查，未用真实 Key 端到端实测。
