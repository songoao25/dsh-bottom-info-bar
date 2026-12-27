// Bottom Info Bar — shared constants (single source of truth)
// 订阅制 provider 集合：这些 provider 走"额度窗口"显示而非余额
// v1.7：新增小米 MiMo Token Plan 三集群（月度 Credits 额度窗）
// v1.16.0：新增 MiniMax（海螺）Token Plan 双站点（Global minimax / CN minimax-cn，5 小时 + 周窗口）
// v1.22.0：新增阿里 Token Plan 中国站/国际站（百炼 Credits 订阅，月度窗口）与 Kimi For Coding（5 小时 + 周窗口）
export const SUBSCRIPTION_PROVIDERS = ['codex', 'chatgpt', 'chatgpt-siwc', 'opencode-go', 'opencode', 'dsh-opencode-go', 'openai-codex', 'zai', 'zai-coding-cn', 'xiaomi-token-plan-cn', 'xiaomi-token-plan-sgp', 'xiaomi-token-plan-ams', 'command', 'command-code', 'minimax', 'minimax-cn', 'qwen-token-plan-cn', 'qwen-token-plan', 'qwen-token-plan-individual', 'qwen-token-plan-individual-cn', 'qwen-token-plan-team', 'qwen-token-plan-team-cn', 'kimi-coding', 'openkodo', 'volcengine', 'volcengine-ark', 'ark-agent-plan', 'ark-coding-plan', 'arkcli-agent-plan', 'arkcli-agent-plan-team', 'arkcli-coding-plan', 'arkcli-coding-plan-team', 'clinebot', 'clinepass', 'cline-pass', 'tokenhub-plan', 'tencent-tokenplan', 'tencent-token-plan', 'stepfun-plan', 'step-plan', 'stepfun-plan-intl', 'zenmux', 'nanogpt', 'synthetic', 'morph', 'morphllm', 'ollama-cloud', 'ollama', 'new-api', 'one-api', 'sub2api', 'packycode', 'packyapi', 'anyrouter', 'agentrouter', 'vercel-ai-gateway', 'fireworks-nexus', 'nexus', 'mistral', 'github-copilot', 'v0', 'qoder', 'qoder-cn', 'cursor', 'trae', 'codebuddy', 'workbuddy', 'workbuddy-global', 'scnet', 'scnet-token-plan', 'longcat', 'jetbrains-ai', 'zed', 'windsurf', 'devin', 'augment', 'antigravity', 'perplexity', 'google', 'qianfan', 'baidu-qianfan', 'sensenova-token-plan', 'comate', 'meta', 'ctyun']
// 云账单 provider 集合：这些 provider 走"账单型"显示（本月真实花费 / 预算%），与余额型/额度型互斥（FR-14）
export const BILLING_PROVIDERS = ['together', 'fireworks', 'amazon-bedrock', 'cloudflare-ai-gateway', 'cloudflare-workers-ai', 'huggingface', 'openai', 'anthropic', 'xai', 'baseten', 'qiniu', 'groq', 'replit', 'azure-openai-responses']

// ---------- v1.24.0：额度数据源凭据目录（单一生源） ----------
// 为什么要有这张表：插件支持的额度来源越来越多，凭据名、官方渠道、验证程度如果散落在
// host 的 fetch 函数里，新人/未来的自己能加的只有"再写一个 if"。这张表是唯一清单：
//   · host 用它派生「设置页可写入的凭据白名单」（只认同表里的 ref，写进 DSH 凭据存储）；
//   · 设置页用它渲染「额度凭据」区（内联的 = 需要用户额外准备的凭据）；
//   · 测试用它锁「已适配服务商 ↔ 凭据 ↔ 官方渠道 ↔ 验证程度」不漂移；
//   · 文档（docs/PROVIDER-COMPATIBILITY.md 与 CONTRIBUTING 的适配规范）以它为同一口径。
// 新增一个额度来源 = 这里加一条 + host 的 fetch/parse + 测试；不要在其他地方再硬编码凭据名。
// 字段约定：
//   id            稳定短 id（测试/文档引用；不要随文案改）
//   labelKey      显示名（已有品牌字典键；没有就用 label 原文字面量，品牌名不翻译）
//   mode          subscription | balance | billing（与信息栏三种口径一致）
//   providers     关联的 DSH provider id（用于一致性测试与排障；成本类 provider 可留空）
//   credentials   [{ ref, labelKey?, hintKey?, inline }]，inline=true 表示需要用户在本插件设置页
//                 额外准备（DSH 设置 → 模型 里通常没有这一项）；inline=false 只在目录里登记。
//                 2026-11-12 收紧口径：推理 Key 能复用的一律 inline=false —— 用户在 DSH 设置 → 模型
//                 里填过一次就能直接查额度，插件设置页不再提供第二遍输入（不做重复入口）。
//   detectRefs    可选：目录登记的「DSH 设置 → 模型 里可能已有的推理 Key」。host 逐个查已配置状态，
//                 命中即视为「已绑定」——设置页折叠卡摘要与信息栏引导态都按它判定，不在别处硬编码。
//   oauthRecord   可选：宿主已有的登录态凭据记录（llm-pi-ai/<provider>），插件只读复用
//   official      true=官方文档/官方接口；false=社区逆向或半官方端点
//   verification  live=有官方文档且被真实账号验证过；third-party=按官方文档/官方源码/多份社区实现实现；
//                 unverified=仅按文档实现、未用真实账号端到端验证
export const CREDENTIAL_CATALOG = [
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
    providers: ['volcengine-ark', 'ark-agent-plan', 'ark-coding-plan', 'volcengine', 'arkcli-agent-plan', 'arkcli-agent-plan-team', 'arkcli-coding-plan', 'arkcli-coding-plan-team'],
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
    id: 'morph',
    label: 'Morph',
    mode: 'subscription',
    providers: ['morph', 'morphllm'],
    official: true,
    verification: 'third-party',
    // Morph Ultra 订阅（$200/月，日额度窗口）：官方只读用量接口
    // GET api.morphllm.com/api/v1/account/usage（docs.morphllm.com，
    // 2026-12-02 更新）以 Bearer 推理 Key 读 ultraDailyAllowance
    // {date,limit,spent,resetsAt}（USD，API 标价口径）；Ultra 不覆盖
    // 该 Key 或无日限额时为 null，按无套餐明确提示。推理 Key 本身可查，
    // 不重复输入。
    credentials: [
      { ref: 'MORPH_API_KEY', inline: false },
    ],
    detectRefs: ['MORPH_API_KEY'],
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
    id: 'atlascloud',
    label: 'Atlas Cloud',
    mode: 'balance',
    providers: ['atlascloud', 'atlas-cloud'],
    official: true,
    verification: 'third-party',
    // 官方 Billing Public API（GET api.atlascloud.ai/public/v1/balance）只接受
    // 模型 API Key（apikey-…），management key 不接受；复用 DSH 设置 → 模型
    // 里配的那把，不重复输入。显示的是账户余额：Coding Plan 点数是独立额度、
    // 不在账户余额内，官方无只读接口读周/月点数，不编造。
    credentials: [{ ref: 'ATLASCLOUD_API_KEY', inline: false }],
    detectRefs: ['ATLASCLOUD_API_KEY'],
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
    id: 'cursor',
    label: 'Cursor',
    mode: 'subscription',
    providers: ['cursor'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'CURSOR_SESSION_TOKEN', labelKey: 'ui.credentialCursorSessionLabel', hintKey: 'ui.credentialCursorSessionHint', inline: true, session: true },
    ],
  },
  {
    id: 'trae',
    label: 'Trae',
    mode: 'subscription',
    providers: ['trae'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'TRAE_SESSION', labelKey: 'ui.credentialTraeSessionLabel', hintKey: 'ui.credentialTraeSessionHint', inline: true, session: true },
    ],
  },
  {
    id: 'codebuddy',
    label: 'CodeBuddy',
    mode: 'subscription',
    providers: ['codebuddy'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'CODEBUDDY_ACCESS_TOKEN', labelKey: 'ui.credentialCodebuddyTokenLabel', hintKey: 'ui.credentialCodebuddyTokenHint', inline: true, session: true },
    ],
  },
  {
    id: 'workbuddy',
    label: 'WorkBuddy',
    mode: 'subscription',
    providers: ['workbuddy'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'WORKBUDDY_ACCESS_TOKEN', labelKey: 'ui.credentialWorkbuddyTokenLabel', hintKey: 'ui.credentialWorkbuddyTokenHint', inline: true, session: true },
    ],
  },
  {
    id: 'workbuddy-global',
    label: 'WorkBuddy Global',
    mode: 'subscription',
    providers: ['workbuddy-global'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'WORKBUDDY_GLOBAL_ACCESS_TOKEN', labelKey: 'ui.credentialWorkbuddyGlobalTokenLabel', hintKey: 'ui.credentialWorkbuddyGlobalTokenHint', inline: true, session: true },
    ],
  },
  {
    id: 'scnet-token-plan',
    label: 'SCNet Token Plan',
    mode: 'subscription',
    providers: ['scnet', 'scnet-token-plan'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'SCNET_CONSOLE_COOKIE', labelKey: 'ui.credentialScnetCookieLabel', hintKey: 'ui.credentialScnetCookieHint', inline: true, session: true },
    ],
  },
  {
    id: 'longcat',
    label: 'LongCat',
    mode: 'subscription',
    providers: ['longcat'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'LONGCAT_SESSION_COOKIE', labelKey: 'ui.credentialLongcatCookieLabel', hintKey: 'ui.credentialLongcatCookieHint', inline: true, session: true },
    ],
  },
  {
    id: 'jetbrains-ai',
    label: 'JetBrains AI',
    mode: 'subscription',
    providers: ['jetbrains-ai'],
    official: false,
    verification: 'third-party',
    credentials: [],
  },
  {
    id: 'zed',
    label: 'Zed',
    mode: 'subscription',
    providers: ['zed'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'ZED_CREDENTIALS', labelKey: 'ui.credentialZedLabel', hintKey: 'ui.credentialZedHint', inline: true, session: true },
    ],
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    mode: 'subscription',
    providers: ['windsurf', 'devin'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'WINDSURF_SESSION', labelKey: 'ui.credentialWindsurfSessionLabel', hintKey: 'ui.credentialWindsurfSessionHint', inline: true, session: true },
    ],
  },
  {
    id: 'augment',
    label: 'Augment',
    mode: 'subscription',
    providers: ['augment'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'AUGMENT_SESSION_COOKIE', labelKey: 'ui.credentialAugmentCookieLabel', hintKey: 'ui.credentialAugmentCookieHint', inline: true, session: true },
    ],
  },
  {
    id: 'antigravity',
    label: 'Antigravity',
    mode: 'subscription',
    providers: ['antigravity'],
    official: true,
    verification: 'third-party',
    credentials: [],
  },
  {
    id: 'perplexity',
    label: 'Perplexity',
    mode: 'subscription',
    providers: ['perplexity'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'PERPLEXITY_SESSION_TOKEN', labelKey: 'ui.credentialPerplexitySessionLabel', hintKey: 'ui.credentialPerplexitySessionHint', inline: true, session: true },
    ],
  },
  {
    id: 'siliconflow-cn',
    label: 'SiliconFlow CN',
    mode: 'balance',
    providers: ['siliconflow-cn'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'SILICONFLOW_CN_SESSION_COOKIE', labelKey: 'ui.credentialSiliconflowCnCookieLabel', hintKey: 'ui.credentialSiliconflowCnCookieHint', inline: true, session: true },
    ],
  },
  {
    id: 'groq',
    label: 'Groq',
    mode: 'billing',
    providers: ['groq'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'GROQ_SESSION_TOKEN', labelKey: 'ui.credentialGroqSessionLabel', hintKey: 'ui.credentialGroqSessionHint', inline: true, session: true },
    ],
  },
  {
    id: 'typesafe',
    label: 'TypeSafe',
    mode: 'balance',
    providers: ['typesafe'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'TYPESAFE_SESSION_COOKIE', labelKey: 'ui.credentialTypesafeCookieLabel', hintKey: 'ui.credentialTypesafeCookieHint', inline: true, session: true },
    ],
  },
  {
    id: 'lovable',
    label: 'Lovable',
    mode: 'balance',
    providers: ['lovable'],
    official: true,
    verification: 'third-party',
    credentials: [
      { ref: 'LOVABLE_API_KEY', labelKey: 'ui.credentialLovableKeyLabel', hintKey: 'ui.credentialLovableKeyHint', inline: true },
    ],
  },
  {
    id: 'google',
    label: 'Google',
    mode: 'subscription',
    providers: ['google'],
    official: false,
    verification: 'third-party',
    credentials: [],
  },
  {
    id: 'qianfan',
    label: 'Baidu Qianfan',
    mode: 'subscription',
    providers: ['qianfan', 'baidu-qianfan'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'QIANFAN_CONSOLE_COOKIE', labelKey: 'ui.credentialQianfanCookieLabel', hintKey: 'ui.credentialQianfanCookieHint', inline: true, session: true },
    ],
  },
  {
    id: 'sensenova',
    label: 'SenseNova',
    mode: 'subscription',
    providers: ['sensenova-token-plan'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'SENSENOVA_REFRESH_TOKEN', labelKey: 'ui.credentialSensenovaRefreshLabel', hintKey: 'ui.credentialSensenovaRefreshHint', inline: true, session: true },
    ],
  },
  {
    id: 'rightcode',
    label: 'RightCode',
    mode: 'balance',
    providers: ['rightcode'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'RIGHTCODE_API_KEY', inline: false },
    ],
  },
  {
    id: 'aicodemirror',
    label: 'AICodeMirror',
    mode: 'balance',
    providers: ['aicodemirror'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'AICODEMIRROR_SESSION_COOKIE', labelKey: 'ui.credentialAicodemirrorCookieLabel', hintKey: 'ui.credentialAicodemirrorCookieHint', inline: true, session: true },
    ],
  },
  {
    id: 'comate',
    label: 'Baidu Comate',
    mode: 'subscription',
    providers: ['comate'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'COMATE_CONSOLE_COOKIE', labelKey: 'ui.credentialComateCookieLabel', hintKey: 'ui.credentialComateCookieHint', inline: true, session: true },
    ],
  },
  {
    id: 'meta',
    label: 'Meta',
    mode: 'subscription',
    providers: ['meta'],
    official: false,
    verification: 'third-party',
    credentials: [],
  },
  {
    id: 'siliconflow',
    label: 'SiliconFlow',
    mode: 'balance',
    providers: ['siliconflow'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'SILICONFLOW_SESSION_COOKIE', labelKey: 'ui.credentialSiliconflowCookieLabel', hintKey: 'ui.credentialSiliconflowCookieHint', inline: true, session: true },
    ],
  },
  {
    id: 'doubao',
    label: 'Doubao',
    mode: 'balance',
    providers: ['doubao'],
    official: true,
    verification: 'third-party',
    credentials: [
      { ref: 'DOUBAO_ACCESS_KEY', labelKey: 'ui.credentialVolcengineIdLabel', hintKey: 'ui.credentialDoubaoKeyHint', inline: true },
      { ref: 'DOUBAO_SECRET_KEY', labelKey: 'ui.credentialVolcengineSecretLabel', hintKey: 'ui.credentialDoubaoKeyHint', inline: true },
    ],
  },
  {
    id: 'replit',
    label: 'Replit',
    mode: 'billing',
    providers: ['replit'],
    official: true,
    verification: 'third-party',
    credentials: [
      { ref: 'REPLIT_ADMIN_KEY', labelKey: 'ui.credentialReplitAdminLabel', hintKey: 'ui.credentialReplitAdminHint', inline: true },
    ],
  },
  {
    id: 'huaweicloud-maas',
    label: 'Huawei Cloud MaaS',
    mode: 'balance',
    providers: ['huaweicloud-maas'],
    official: true,
    verification: 'third-party',
    credentials: [
      { ref: 'HUAWEICLOUD_ACCESS_KEY', labelKey: 'ui.credentialHuaweiIdLabel', hintKey: 'ui.credentialHuaweiKeyHint', inline: true },
      { ref: 'HUAWEICLOUD_SECRET_KEY', labelKey: 'ui.credentialHuaweiSecretLabel', hintKey: 'ui.credentialHuaweiKeyHint', inline: true },
    ],
  },
  {
    id: 'ucloud',
    label: 'UCloud',
    mode: 'balance',
    providers: ['ucloud'],
    official: true,
    verification: 'third-party',
    credentials: [
      { ref: 'UCLOUD_PUBLIC_KEY', labelKey: 'ui.credentialUcloudPublicLabel', hintKey: 'ui.credentialUcloudKeyHint', inline: true },
      { ref: 'UCLOUD_PRIVATE_KEY', labelKey: 'ui.credentialUcloudPrivateLabel', hintKey: 'ui.credentialUcloudKeyHint', inline: true },
    ],
  },
  {
    id: '302ai',
    label: '302.AI',
    mode: 'balance',
    providers: ['302ai'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'AI302_REFRESH_TOKEN', labelKey: 'ui.credentialAi302RefreshLabel', hintKey: 'ui.credentialAi302RefreshHint', inline: true, session: true },
    ],
  },
  {
    id: 'streamlake',
    label: 'StreamLake',
    mode: 'balance',
    providers: ['streamlake'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'STREAMLAKE_SESSION_COOKIE', labelKey: 'ui.credentialStreamlakeCookieLabel', hintKey: 'ui.credentialStreamlakeCookieHint', inline: true, session: true },
    ],
  },
  {
    id: 'youdao-zhiyun',
    label: 'Youdao Zhiyun',
    mode: 'balance',
    providers: ['youdao-zhiyun-token-plan'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'YOUDAO_SESSION_COOKIE', labelKey: 'ui.credentialYoudaoCookieLabel', hintKey: 'ui.credentialYoudaoCookieHint', inline: true, session: true },
    ],
  },
  {
    id: 'ctyun',
    label: 'CTYun',
    mode: 'subscription',
    providers: ['ctyun'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'CTYUN_SESSION_COOKIE', labelKey: 'ui.credentialCtyunCookieLabel', hintKey: 'ui.credentialCtyunCookieHint', inline: true, session: true },
    ],
  },
  {
    id: 'ant-ling',
    label: 'Ant Ling',
    mode: 'balance',
    providers: ['ant-ling'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'ANTLING_SESSION_COOKIE', labelKey: 'ui.credentialAntLingCookieLabel', hintKey: 'ui.credentialAntLingCookieHint', inline: true, session: true },
    ],
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    mode: 'balance',
    providers: ['cerebras'],
    official: false,
    verification: 'third-party',
    credentials: [
      { ref: 'CEREBRAS_SESSION_COOKIE', labelKey: 'ui.credentialCerebrasCookieLabel', hintKey: 'ui.credentialCerebrasCookieHint', inline: true, session: true },
    ],
  },
  {
    id: 'azure-openai',
    label: 'Azure OpenAI',
    mode: 'billing',
    providers: ['azure-openai-responses'],
    official: true,
    verification: 'third-party',
    credentials: [
      { ref: 'AZURE_TENANT_ID', labelKey: 'ui.credentialAzureTenantLabel', hintKey: 'ui.credentialAzureHint', inline: true },
      { ref: 'AZURE_CLIENT_ID', labelKey: 'ui.credentialAzureClientIdLabel', hintKey: 'ui.credentialAzureHint', inline: true },
      { ref: 'AZURE_CLIENT_SECRET', labelKey: 'ui.credentialAzureClientSecretLabel', hintKey: 'ui.credentialAzureHint', inline: true },
      { ref: 'AZURE_SUBSCRIPTION_ID', labelKey: 'ui.credentialAzureSubscriptionLabel', hintKey: 'ui.credentialAzureHint', inline: true },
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
]

// DeepSeek Harness 当前内置的 pi-ai 服务商目录（2026-09-26 从桌面端 app.asar 核对）。
// 这不是一份“建议支持”的清单，而是兼容性基线：每一个预置 id 都必须在
// PROVIDER_IDENTITY 里有明确归属；新增 DSH 预置服务商时，测试会要求显式决定其
// 账户数据能力，不能再悄悄落进未知服务商的错误提示。
export const DSH_PRESET_PROVIDERS = [
  'amazon-bedrock', 'ant-ling', 'anthropic', 'azure-openai-responses', 'baseten', 'cerebras',
  'cloudflare-ai-gateway', 'cloudflare-workers-ai', 'deepseek', 'fireworks', 'github-copilot',
  'google', 'google-vertex', 'groq', 'huggingface', 'kimi-coding', 'minimax', 'minimax-cn',
  'mistral', 'moonshotai', 'moonshotai-cn', 'nvidia', 'openai', 'openai-codex', 'opencode',
  'opencode-go', 'openrouter', 'qwen-token-plan', 'qwen-token-plan-cn', 'qwen-token-plan-individual', 'qwen-token-plan-individual-cn',
  'together', 'vercel-ai-gateway', 'xai', 'xiaomi', 'xiaomi-token-plan-ams',
  'xiaomi-token-plan-cn', 'xiaomi-token-plan-sgp', 'zai', 'zai-coding-cn',
]

// 价目表和宿主上报金额尚未覆盖时的保守币种。它只决定本地 token 账本的分币种
// 汇总，绝不把不同币种换算或伪装为账户余额。跨区同名模型必须在此处显式分开。
export const PROVIDER_DEFAULT_CURRENCY = {
  'deepseek': 'CNY', 'deepseek-official': 'CNY', 'moonshotai-cn': 'CNY', 'stepfun': 'CNY',
  'xiaomi': 'CNY', 'xiaomi-token-plan-cn': 'CNY', 'qwen-token-plan-cn': 'CNY', 'qwen-token-plan-individual-cn': 'CNY', 'minimax-cn': 'CNY',
  'volcengine': 'CNY', 'volcengine-ark': 'CNY', 'ark-agent-plan': 'CNY', 'ark-coding-plan': 'CNY',
  'arkcli-agent-plan': 'CNY', 'arkcli-agent-plan-team': 'CNY', 'arkcli-coding-plan': 'CNY', 'arkcli-coding-plan-team': 'CNY',
  'tokenhub-plan': 'CNY', 'tencent-tokenplan': 'CNY', 'tencent-token-plan': 'CNY',
  'stepfun-plan': 'CNY', 'step-plan': 'CNY',
  'ant-ling': 'USD', 'anthropic': 'USD', 'amazon-bedrock': 'USD', 'azure-openai-responses': 'USD',
  'baseten': 'USD', 'cerebras': 'USD', 'cloudflare-ai-gateway': 'USD', 'cloudflare-workers-ai': 'USD',
  'fireworks': 'USD', 'github-copilot': 'USD', 'google': 'USD', 'google-vertex': 'USD', 'groq': 'USD',
  'huggingface': 'USD', 'kimi-coding': 'USD', 'mistral': 'USD', 'moonshotai': 'USD', 'nvidia': 'USD', 'openai': 'USD',
  'openai-codex': 'USD', 'chatgpt': 'USD', 'chatgpt-siwc': 'USD', 'codex': 'USD', 'openrouter': 'USD',
  'qwen-token-plan': 'USD', 'qwen-token-plan-individual': 'USD', 'together': 'USD', 'openkodo': 'USD',
  'clinebot': 'USD', 'clinepass': 'USD', 'cline-pass': 'USD', 'stepfun-plan-intl': 'USD',
  'vercel-ai-gateway': 'USD', 'xai': 'USD', 'fireworks-nexus': 'USD', 'nexus': 'USD',
  'zenmux': 'USD', 'nanogpt': 'USD', 'synthetic': 'USD', 'morph': 'USD', 'morphllm': 'USD', 'ollama-cloud': 'USD', 'ollama': 'USD',
  'new-api': 'USD', 'one-api': 'USD', 'sub2api': 'USD', 'packycode': 'CNY', 'packyapi': 'CNY',
  'anyrouter': 'USD', 'agentrouter': 'USD',
  'qianfan': 'CNY', 'baidu-qianfan': 'CNY', 'xfyun-coding': 'CNY', 'xfyun-token': 'CNY',
  'sensenova-token-plan': 'CNY', 'jdcloud-token-plan': 'CNY', 'huaweicloud-maas': 'CNY',
  'ctyun': 'CNY', 'qiniu': 'CNY', 'youdao-zhiyun-token-plan': 'CNY', 'ucloud': 'CNY',
  'compshare': 'CNY', 'doubao': 'CNY', 'trae': 'CNY', 'codebuddy': 'CNY', 'workbuddy': 'CNY',
  'workbuddy-global': 'USD', 'qoder': 'USD', 'qoder-cn': 'CNY', 'comate': 'CNY',
  'cubence': 'CNY', 'rightcode': 'CNY', 'yescode': 'USD', 'aicodemirror': 'CNY',
  'cursor': 'USD', 'antigravity': 'USD', 'devin': 'USD', 'windsurf': 'USD', 'augment': 'USD',
  'jetbrains-ai': 'USD', 'zed': 'USD', 'replit': 'USD', 'lovable': 'USD', 'v0': 'USD',
  'perplexity': 'USD', 'amp': 'USD', 'kilo': 'USD', 'venice': 'USD',
  'siliconflow': 'USD', 'siliconflow-cn': 'CNY', 'ppio': 'CNY', '302ai': 'USD',
  'radius': 'USD', 'typesafe': 'USD', 'meta': 'USD',
  'scnet': 'CNY', 'scnet-token-plan': 'CNY', 'longcat': 'CNY', 'modelscope': 'CNY',
  'kwaikat': 'USD', 'streamlake': 'USD',
  'atlascloud': 'USD', 'atlas-cloud': 'USD', 'opendesign': 'USD', 'open-design': 'USD',
  'byteplus': 'USD', 'byteplus-modelark': 'USD',
  'qwen-token-plan-team': 'USD', 'qwen-token-plan-team-cn': 'CNY',
}

// ---------- 显示货币（issue #317）：设置页「显示货币」的可选值与换算表 ----------
// 账本只产 CNY / USD 两种原生币种（见 accounting.js 价目表），余额则跟账户币种走，
// 所以会话 ¥、余额 $ 这种错位是原生币种不同造成的，不是算错。显示层要统一币种
// 只能换算：本表是唯一的换算来源，USD 为枢纽，perUsd = 1 美元兑多少该币种。
// 汇率是内置近似值（非实时）：2026-11-26 取数，Fed H.10 2026-11-20 正午价为
// 主源（CNY 6.6770 / EUR 0.9107 / GBP 0.7631 / JPY 158.76 / HKD 7.8370 /
// KRW 1342.41），再与 11-26 当日市场价交叉核对后取整到 3 位有效数字。换算过的
// 金额在界面上带 ~ 前缀，账本与导出永远保留原生币种，绝不把换算值写回账本。
// 币种集合只收主流显示币种：原生 CNY/USD + 国际用户最常用的 EUR/GBP/JPY/HKD/KRW，
// 不堆冷门币种。symbol 一律前缀、无空格（与现有 $/¥ 写法一致）；HKD 用 HK$ 与 $ 区分；
// JPY/KRW 按惯例 0 位小数，其余 2 位。
// 本表保留字面量（构建直接提取注入客户端，派生写法提不出来），与上面两个集合同规。
// 汇率不做实时拉取（issue #317 第二阶段结论）：
// 显示换算本就是近似值（界面以 ~ 明示），汇率日波幅通常 < 1%，实时源反而引入新的网络依赖
// 与失败面；本表随每次发版复核更新，取数日期见 DISPLAY_FX_AS_OF。自动更新的是价目表
// （模型单价，远程目录 6 小时刷新），不是汇率——两者别混淆。
export const DISPLAY_FX_AS_OF = '2026-11-26'
export const DISPLAY_CURRENCY_META = {
  'USD': { symbol: '$', decimals: 2, perUsd: 1 },
  'CNY': { symbol: '¥', decimals: 2, perUsd: 6.67 },
  'EUR': { symbol: '€', decimals: 2, perUsd: 0.91 },
  'GBP': { symbol: '£', decimals: 2, perUsd: 0.763 },
  'JPY': { symbol: '¥', decimals: 0, perUsd: 159 },
  'HKD': { symbol: 'HK$', decimals: 2, perUsd: 7.84 },
  'KRW': { symbol: '₩', decimals: 0, perUsd: 1343 },
}
// 'auto' = 历史行为：每笔金额按其原生计费币种显示，不换算。其余逐项即目标币种。
export const DISPLAY_CURRENCIES = ['auto', 'USD', 'CNY', 'EUR', 'GBP', 'JPY', 'HKD', 'KRW']
export const DEFAULT_DISPLAY_CURRENCY = 'auto'

// ---------- provider 身份总表（新增服务商只改这里 + 上面两个集合） ----------
// 一个 DSH provider id 一行：account 花费记在哪个账户（分账轴）；subscription / billing
// 快照源键（无→null）。以前这是三条 if-else 链（accountForProvider / subscriptionSourceFor /
// billingSourceFor），加一个服务商要改三处，必然漏改；现在三函数只查这张表。
// 上面两个集合保留字面量（构建直接正则提取注入客户端，派生写法提不出来）；
// tests/test-subscription-providers-consistency.cjs 锁死「表 ↔ 集合」双向一致，漂移即红。
// 不在这张表里的：余额来源例外（PLATFORM_BALANCE_PROVIDERS，另一条轴）、上报币种
// （PROVIDER_REPORTED_CURRENCY，不同语义）、显示名（PROVIDER_DISPLAY，目录驱动+翻译）。
export const PROVIDER_IDENTITY = {
  'deepseek': { account: 'deepseek', subscription: null, billing: null },
  'deepseek-official': { account: 'deepseek', subscription: null, billing: null },
  // OpenAI 没有余额接口；本月真实花费走官方 Costs API（GET /v1/organization/costs，只接受 Admin Key）。
  'openai': { account: 'openai', subscription: null, billing: 'openai' },
  // Moonshot 的国际站与中国站是不同端点、不同结算币种，不能共用账户桶。
  'moonshotai': { account: 'moonshotai', subscription: null, billing: null },
  'moonshotai-cn': { account: 'moonshotai-cn', subscription: null, billing: null },
  // v1.22.0：Kimi For Coding 订阅额度（GET /coding/v1/usages，API Key 数据面）
  'kimi-coding': { account: 'kimi-coding', subscription: 'kimi-coding', billing: null },
  'openrouter': { account: 'openrouter', subscription: null, billing: null },
  'stepfun': { account: 'stepfun', subscription: null, billing: null },
  'codex': { account: 'codex', subscription: 'codex', billing: null },
  'chatgpt': { account: 'codex', subscription: 'codex', billing: null },
  'openai-codex': { account: 'codex', subscription: 'codex', billing: null },
  'chatgpt-siwc': { account: 'codex', subscription: 'codex', billing: null },
  'opencode-go': { account: 'opencode-go', subscription: 'opencode-go', billing: null },
  'opencode': { account: 'opencode-go', subscription: 'opencode-go', billing: null },
  // dsh-opencode-go 插件提供的模型 provider（0.7.3 的 PROVIDER_ID 是 dsh-opencode-go）。
  // 花费账户并入 opencode-go；订阅源独立成 dsh-opencode-go——该插件的多账号可能与
  // 内置 opencode-go 不是同一账号，共用快照会串额度（与小米三地区分源同一先例）。
  'dsh-opencode-go': { account: 'opencode-go', subscription: 'dsh-opencode-go', billing: null },
  'zai': { account: 'zai', subscription: 'zai', billing: null },
  'zai-coding-cn': { account: 'zai', subscription: 'zai', billing: null },
  'xiaomi': { account: 'xiaomi', subscription: null, billing: null },
  'xiaomi-token-plan-cn': { account: 'xiaomi-token-plan', subscription: 'xiaomi-cn', billing: null },
  'xiaomi-token-plan-sgp': { account: 'xiaomi-token-plan', subscription: 'xiaomi-sgp', billing: null },
  'xiaomi-token-plan-ams': { account: 'xiaomi-token-plan', subscription: 'xiaomi-ams', billing: null },
  'command': { account: 'command-code', subscription: 'command-code', billing: null },
  'command-code': { account: 'command-code', subscription: 'command-code', billing: null },
  'minimax': { account: 'minimax', subscription: 'minimax', billing: null },
  'minimax-cn': { account: 'minimax', subscription: 'minimax-cn', billing: null },
  'together': { account: 'together', subscription: null, billing: 'together' },
  'fireworks': { account: 'fireworks', subscription: null, billing: 'fireworks' },
  'amazon-bedrock': { account: 'amazon-bedrock', subscription: null, billing: 'amazon-bedrock' },
  'cloudflare-ai-gateway': { account: 'cloudflare', subscription: null, billing: 'cloudflare' },
  'cloudflare-workers-ai': { account: 'cloudflare', subscription: null, billing: 'cloudflare' },
  'ant-ling': { account: 'ant-ling', subscription: null, billing: null },
  'anthropic': { account: 'anthropic', subscription: null, billing: 'anthropic' },
  'azure-openai-responses': { account: 'azure-openai-responses', subscription: null, billing: 'azure-openai-responses' },
  'baseten': { account: 'baseten', subscription: null, billing: 'baseten' },
  'cerebras': { account: 'cerebras', subscription: null, billing: null },
  'github-copilot': { account: 'github-copilot', subscription: 'github-copilot', billing: null },
  'google': { account: 'google', subscription: 'google', billing: null },
  'google-vertex': { account: 'google-vertex', subscription: null, billing: null },
  'groq': { account: 'groq', subscription: null, billing: 'groq' },
  'huggingface': { account: 'huggingface', subscription: null, billing: 'huggingface' },
  // Mistral Vibe 订阅（Pro/Max/Team，Vibe 5h/周/月窗口 + API 月度 allowance）：
  // 官方 Beta Billing 文档 + 官方开源 Vibe CLI 源码核对，推理 Key 可读自己座位预算。
  'mistral': { account: 'mistral', subscription: 'mistral', billing: null },
  'nvidia': { account: 'nvidia', subscription: null, billing: null },
  // v1.22.0：阿里 Token Plan 中国站/国际站各成独立源（地区隔离，快照互不串）；两个国际站 id 共用国际源
  'qwen-token-plan': { account: 'qwen-token-plan', subscription: 'alibaba-intl', billing: null },
  'qwen-token-plan-cn': { account: 'qwen-token-plan-cn', subscription: 'alibaba-cn', billing: null },
  'qwen-token-plan-individual': { account: 'qwen-token-plan-individual', subscription: 'alibaba-intl', billing: null },
  'qwen-token-plan-individual-cn': { account: 'qwen-token-plan-individual-cn', subscription: 'alibaba-cn', billing: null },
  // OpenKodo 订阅网关（官方用量接口 GET /api/plugin/usage，5 小时 / 7 天 / 月度三窗口）
  'openkodo': { account: 'openkodo', subscription: 'openkodo', billing: null },
  // 火山方舟双套餐各成独立源（同账号可双订，查哪个由 provider 定，不互相回落）；
  // 通用 volcengine-ark 不知订的哪套，走 auto 源（先 Agent、无套餐再 Coding）。
  // dsh-volcengine-plugin（官方方舟插件）只注册 provider id `volcengine`；该插件可用
  // Agent/Coding Plan 两种套餐，所以与通用 provider 一样走 auto 源。
  'volcengine': { account: 'volcengine-ark', subscription: 'volcengine-ark', billing: null },
  'volcengine-ark': { account: 'volcengine-ark', subscription: 'volcengine-ark', billing: null },
  'ark-agent-plan': { account: 'volcengine-ark', subscription: 'volcengine-agent', billing: null },
  'ark-coding-plan': { account: 'volcengine-ark', subscription: 'volcengine-coding', billing: null },
  // ArkCLI 的 DSH 接入按套餐类型生成独立 provider（arkcli-<planType>，见 helper configure
  // deepseek-harness）：Agent Plan 两种席位查 GetAFPUsage，Coding Plan 两种席位查
  // GetCodingPlanUsage；与同套餐的 ark-agent-plan / ark-coding-plan 共用对应订阅源。
  'arkcli-agent-plan': { account: 'volcengine-ark', subscription: 'volcengine-agent', billing: null },
  'arkcli-agent-plan-team': { account: 'volcengine-ark', subscription: 'volcengine-agent', billing: null },
  'arkcli-coding-plan': { account: 'volcengine-ark', subscription: 'volcengine-coding', billing: null },
  'arkcli-coding-plan-team': { account: 'volcengine-ark', subscription: 'volcengine-coding', billing: null },
  // ClinePass 订阅（clinebot 是 DSH 生态插件登记的 provider id，clinepass/cline-pass 为手写别名）
  'clinebot': { account: 'clinepass', subscription: 'clinepass', billing: null },
  'clinepass': { account: 'clinepass', subscription: 'clinepass', billing: null },
  'cline-pass': { account: 'clinepass', subscription: 'clinepass', billing: null },
  // 腾讯云 Token Plan 个人版（tokenhub-plan 是 DSH 导入向导登记名，tencent-tokenplan 是
  // OpenClaw 官方插件名；通用 tokenhub 是按量计费，不进订阅集合）。通用版与 Hy 版可同时
  // 持有，额度源合并两池按积分加权显示一个月窗口。
  'tokenhub-plan': { account: 'tencent-token-plan', subscription: 'tencent-token-plan', billing: null },
  'tencent-tokenplan': { account: 'tencent-token-plan', subscription: 'tencent-token-plan', billing: null },
  'tencent-token-plan': { account: 'tencent-token-plan', subscription: 'tencent-token-plan', billing: null },
  // 阶跃星辰 Step Plan 双站各成独立源（国内 api.stepfun.com / 国际 api.stepfun.ai，
  // 两站账号与套餐互不相通）；按量计费的 stepfun 保持余额制，不进订阅集合。
  'stepfun-plan': { account: 'stepfun-plan', subscription: 'stepfun-plan', billing: null },
  'step-plan': { account: 'stepfun-plan', subscription: 'stepfun-plan', billing: null },
  'stepfun-plan-intl': { account: 'stepfun-plan-intl', subscription: 'stepfun-plan-intl', billing: null },
  'qwen-token-plan-team': { account: 'qwen-token-plan-team', subscription: 'alibaba-intl', billing: null },
  'qwen-token-plan-team-cn': { account: 'qwen-token-plan-team-cn', subscription: 'alibaba-cn', billing: null },
  // 2026-12-19 全量清仓新增订阅源：ZenMux（Management Key 查官方订阅详情）、
  // NanoGPT / Synthetic / Ollama Cloud（推理 Key 查官方用量/余额接口）、
  // 通用网关 New API / One API / Sub2API 家族（PackyCode 等同底座站点共用一源，
  // 站点地址与 Key 在插件设置页「额度凭据」填）。
  'zenmux': { account: 'zenmux', subscription: 'zenmux', billing: null },
  'nanogpt': { account: 'nanogpt', subscription: 'nanogpt', billing: null },
  'synthetic': { account: 'synthetic', subscription: 'synthetic', billing: null },
  // Morph Ultra：官方 account/usage 接口读日额度窗口（ultraDailyAllowance），
  // morphllm 为手写别名，归同一账户与订阅源。
  'morph': { account: 'morph', subscription: 'morph', billing: null },
  'morphllm': { account: 'morph', subscription: 'morph', billing: null },
  'ollama-cloud': { account: 'ollama-cloud', subscription: 'ollama-cloud', billing: null },
  'ollama': { account: 'ollama-cloud', subscription: 'ollama-cloud', billing: null },
  'new-api': { account: 'custom-gateway', subscription: 'custom-gateway', billing: null },
  'one-api': { account: 'custom-gateway', subscription: 'custom-gateway', billing: null },
  'sub2api': { account: 'custom-gateway', subscription: 'custom-gateway', billing: null },
  'packycode': { account: 'custom-gateway', subscription: 'custom-gateway', billing: null },
  'packyapi': { account: 'custom-gateway', subscription: 'custom-gateway', billing: null },
  'anyrouter': { account: 'custom-gateway', subscription: 'custom-gateway', billing: null },
  'agentrouter': { account: 'custom-gateway', subscription: 'custom-gateway', billing: null },
  // 认得出但查不了（2026-12-19 全量清仓 B 档）：规模达标、用户真在用，但官方
  // 没有可由常规凭据安全读取的用量/余额接口。登记身份后信息栏显示明确的
  // 「无公开账户数据」降级与本地账本，而不是「未适配」；绝不猜接口、不编数。
  // 官方放出用量接口后，把 subscription/billing 改成对应源即可升级。
  'qianfan': { account: 'qianfan', subscription: 'qianfan', billing: null },
  'baidu-qianfan': { account: 'qianfan', subscription: 'qianfan', billing: null },
  'xfyun-coding': { account: 'xfyun', subscription: null, billing: null },
  'xfyun-token': { account: 'xfyun', subscription: null, billing: null },
  'sensenova-token-plan': { account: 'sensenova', subscription: 'sensenova', billing: null },
  'jdcloud-token-plan': { account: 'jdcloud', subscription: null, billing: null },
  'huaweicloud-maas': { account: 'huaweicloud-maas', subscription: null, billing: null },
  'ctyun': { account: 'ctyun', subscription: 'ctyun', billing: null },
  'qiniu': { account: 'qiniu', subscription: null, billing: 'qiniu' },
  'youdao-zhiyun-token-plan': { account: 'youdao-zhiyun', subscription: null, billing: null },
  'ucloud': { account: 'ucloud', subscription: null, billing: null },
  'compshare': { account: 'ucloud', subscription: null, billing: null },
  'doubao': { account: 'doubao', subscription: null, billing: null },
  'trae': { account: 'trae', subscription: 'trae', billing: null },
  'codebuddy': { account: 'codebuddy', subscription: 'codebuddy', billing: null },
  'workbuddy': { account: 'workbuddy', subscription: 'workbuddy', billing: null },
  'workbuddy-global': { account: 'workbuddy-global', subscription: 'workbuddy-global', billing: null },
  'qoder': { account: 'qoder', subscription: 'qoder', billing: null },
  'qoder-cn': { account: 'qoder-cn', subscription: 'qoder-cn', billing: null },
  'comate': { account: 'comate', subscription: 'comate', billing: null },
  'cubence': { account: 'cubence', subscription: null, billing: null },
  'rightcode': { account: 'rightcode', subscription: null, billing: null },
  'yescode': { account: 'yescode', subscription: null, billing: null },
  'aicodemirror': { account: 'aicodemirror', subscription: null, billing: null },
  'cursor': { account: 'cursor', subscription: 'cursor', billing: null },
  'antigravity': { account: 'antigravity', subscription: 'antigravity', billing: null },
  'devin': { account: 'devin', subscription: 'windsurf', billing: null },
  'windsurf': { account: 'devin', subscription: 'windsurf', billing: null },
  'augment': { account: 'augment', subscription: 'augment', billing: null },
  'jetbrains-ai': { account: 'jetbrains-ai', subscription: 'jetbrains-ai', billing: null },
  'zed': { account: 'zed', subscription: 'zed', billing: null },
  'replit': { account: 'replit', subscription: null, billing: 'replit' },
  'lovable': { account: 'lovable', subscription: null, billing: null },
  'v0': { account: 'v0', subscription: 'v0', billing: null },
  'perplexity': { account: 'perplexity', subscription: 'perplexity', billing: null },
  'amp': { account: 'amp', subscription: null, billing: null },
  'kilo': { account: 'kilo', subscription: null, billing: null },
  'venice': { account: 'venice', subscription: null, billing: null },
  'siliconflow': { account: 'siliconflow', subscription: null, billing: null },
  'siliconflow-cn': { account: 'siliconflow-cn', subscription: null, billing: null },
  'ppio': { account: 'ppio', subscription: null, billing: null },
  '302ai': { account: '302ai', subscription: null, billing: null },
  'radius': { account: 'radius', subscription: null, billing: null },
  'typesafe': { account: 'typesafe', subscription: null, billing: null },
  'meta': { account: 'meta', subscription: 'meta', billing: null },
  // SCNet Token Plan 与美团 LongCat 的余量用控制台会话读取。快手 KwaiKAT
  // Coding Plan 无公开用量接口；ModelScope 只有免费魔方额度、无付费订阅。
  'scnet': { account: 'scnet', subscription: 'scnet-token-plan', billing: null },
  'scnet-token-plan': { account: 'scnet', subscription: 'scnet-token-plan', billing: null },
  'longcat': { account: 'longcat', subscription: 'longcat', billing: null },
  'modelscope': { account: 'modelscope', subscription: null, billing: null },
  'kwaikat': { account: 'streamlake', subscription: null, billing: null },
  'streamlake': { account: 'streamlake', subscription: null, billing: null },
  // 2026-12-25 每日扫描：Atlas Cloud 账户余额（官方 Billing Public API，
  // GET /public/v1/balance，模型 API Key 可读）。余额模式判定靠账户键命中
  // host 的 PROVIDERS 表（atlascloud），不进订阅/账单集合。Coding Plan 点数
  // 是独立额度、不在账户余额内，官方无只读接口，不编造点数窗口。
  'atlascloud': { account: 'atlascloud', subscription: null, billing: null },
  'atlas-cloud': { account: 'atlascloud', subscription: null, billing: null },
  // 2026-12-25 每日扫描 B 档诚实降级：OpenDesign Go 订阅有 5h/7d/月窗，但
  // 用量只在 Cloud 控制台，控制面需登录产生的 vela_ctrl 控制钥、推理 Key 被
  // 官方拒绝读账单——不接会话类凭据，只登记身份显示无公开账户数据。
  'opendesign': { account: 'opendesign', subscription: null, billing: null },
  'open-design': { account: 'opendesign', subscription: null, billing: null },
  // 2026-12-25 每日扫描 B 档诚实降级：BytePlus ModelArk（字节国际站）Coding
  // Plan Lite/Pro 有 5h/周/月请求额度，但用量只在控制台 Activation
  // Management 页，无公开只读用量接口；与国内火山方舟 ark 源不串。
  'byteplus': { account: 'byteplus', subscription: null, billing: null },
  'byteplus-modelark': { account: 'byteplus', subscription: null, billing: null },
  // Vercel AI Gateway：同一 credits 接口含 Token Pass 订阅窗口与预付余额，
  // 走订阅源（有 Token Pass 显示窗口、无则显示预付余额，与智谱同型）。
  'vercel-ai-gateway': { account: 'vercel-ai-gateway', subscription: 'vercel-ai-gateway', billing: null },
  // Fireworks Nexus 订阅：官方 CLI 在 DSH 里写 provider id `fireworks`，与平台
  // 按量账单同 id——`fireworks` 保持账单口径不变；订阅窗口走手写 id
  // fireworks-nexus / nexus（花费账户并入 fireworks，不另开账本桶）。
  'fireworks-nexus': { account: 'fireworks', subscription: 'fireworks-nexus', billing: null },
  'nexus': { account: 'fireworks', subscription: 'fireworks-nexus', billing: null },
  'xai': { account: 'xai', subscription: null, billing: 'xai' },
}

// ============================================================================================
// 显示模型（唯一一套逻辑，2026-09-26 用户拍板定型 —— 动任何显示相关的代码前先读完这一段）
// ============================================================================================
// 一个字段「出现还是不出现」只由两件事决定，没有第三件：
//   ① 字段开关（settings.json 的 fields.<id>）—— 用户唯一要管的东西，开=出现、关=消失；
//   ② 数据条件（当前 provider 有没有这项数据）—— 由 provider 决定，用户在设置页看不到。
//
// 字段「属于谁」（group）只决定它出现在哪里、列在设置页哪个列表里：
//   native  原生信息：DSH 原生底栏原有的信息 → 旧宿主渲染进「原生统计行」，新宿主是两个原生按钮 → **只在完整模式可见**
//   plugin  插件信息：本插件新增的字段（含接管过来的上下文圆环）→ 渲染进主行 → **两种模式都可见**
//   notice  提醒信息：一次性提醒 → 渲染在**主行右端** → **两种模式都可见**，只在真有事时出现
//
// 模式（简洁 / 完整）的全部职责只有一条：**原生那一行显示不显示**。
// 它绝不参与任何字段的显隐判定 —— 因此「这个字段在简洁模式下能不能出现」不是独立问题，看 group 就够了。
//   group = native → 旧宿主进原生统计行（.bi-native-row），新宿主是 Harness 自己的两个按钮行；
//                    两种形态都随 data-density 收合到 0 高度（新宿主由 [data-composer-stat] 的 CSS 收合）
//   group = plugin / notice → 进主行（.bi-row2），门控只有 fieldVisible(id) 一条
//
// 2026-10-17 用户拍板（新宿主适配第二版）：两个原生按钮（activity / usage）恢复各自的字段开关，
// 但插件**不复制**按钮本身，只通过样式隐藏/显示 Harness 注册的那两个入口；原生按钮自己的明细弹窗、
// 注入状态和 Harness 设置全部保持宿主所有。旧宿主仍然渲染旧统计行与旧的七个开关（宿主没有这两个入口）。
//
// 反面教训（严禁复发）：2026-09 曾出现 11 处 `if (full) …` / `full && fieldVisible(…)` 的散落门控，
// 等于给插件字段偷偷加了第二套规则 —— 开关明明开着、简洁模式下却整块消失。用户报的
// 「自定义文字打开了却在简洁模式看不到」就是这么来的。tests/test-density-toggle.cjs 里有硬断言：
// 源码中不允许再出现 `if (full` 分支或 `full && fieldVisible` 门控。
//
// 字段对象的键：
// - id：settings.json fields/colors 的键（稳定英文 id，宿主白名单校验来源）
// - label：设置页显示文案的字典键
// - group：见上（native | plugin | notice）
// - section：**只**决定它列在设置页「插件信息」里的哪一小节（见 FIELD_SECTIONS）。
//   与 group 的分工写清楚：group 管「住在信息栏哪一行」，section 管「列在设置页哪一块」，
//   两者互不读写、互不影响显隐。native / notice 两个组不设小节（它们本来就只有一块）。
// - defaultOff：新装默认关闭（默认缺省=开启）。只有"用户不主动打开就不该出现"的字段才标它。
// - note：设置页每行的小字说明（只讲"这是什么/什么条件下有数据"，不讲模式 —— 模式已由 group 表达）
// - suggestKeep：错误/提醒类字段，页面标注「建议保留」（用户拍板：允许关闭但劝留）
// - anchor：身份锚点语义标记（服务商/模型标识）。D6 用户拍板：锚点与其他字段同等可隐藏（无恒开/禁用逻辑），
//   仅用于设置页说明文字与颜色语义（provider 色回退）。
// - colorKind：颜色回退语义（客户端生成 CSS 用）：inherit 继承正文色 | alert 警示红 | period 峰红/谷绿 |
//   provider 锚点组（正文 + 服务商名主色）| muted 弱提示灰 | meter 原生圆环类（回退原生同款弱提示色 --bi-separator）。
//   未自定义颜色时回退这些原语义色，默认外观零变化。
// - noColor：该字段由宿主渲染、插件改不了它的颜色，因此设置页不显示颜色控件（只留显隐开关）。
//   目前只有新宿主两个原生按钮用；给它们一个可以点、却没有任何效果的色块，等于提供假控件。
//
// 关于「计费形态」（余额制 balance / 订阅制 subscription / 账单制 billing）：它由 provider 决定，
// 不是字段属性，因此不写进注册表 —— 一个字段属于哪种计费形态，看它在 src/client-bundle.js 里由哪个
// push*Groups 函数渲染即可（pushBalanceGroups / pushSubscriptionGroups / pushBillingGroups），
// 不存在第二份需要手工同步的清单。section 借用了同一套名字，那只是"列在设置页哪一块"的阅读分组。
// ============================================================================================
export const FIELD_REGISTRY = [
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
  { id: 'subWindowDay', label: "field.subWindowDay.label", group: 'plugin', section: 'subscription', colorKind: 'inherit', note: "field.subWindowDay.note" },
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
]

// 字段分组在设置页的展示顺序与标题（经构建注入客户端）。
// 顺序与信息栏的实际版式一致：原生行在上、主行在下。
// 提醒信息不再有开关（2026-11-12 用户拍板）：提醒只由数据条件触发
// （真有事才出现，没事零占位），不需要也不应该提供「关掉提醒」的入口。
export const FIELD_GROUP_ORDER = ['native', 'plugin']
export const FIELD_GROUP_LABELS = {
  native: "group.native",
  plugin: "group.plugin",
}

// ---------- 设置页小节（只影响设置页的阅读分组，不影响信息栏里的任何东西） ----------
// 为什么需要它：「插件信息」这一组里有 20 个字段，但它们分属三种**互斥**的计费形态 ——
// 一个用 ChatGPT 订阅的人，看到「余额」「本月用量」「预算使用情况」只会更困惑：那是什么？
// 什么时候会有数？小节把同一形态的字段放在一块，并用一句话说明「什么时候属于这一组」。
//
// 三件事互不越界，读代码时先分清：
//   group    → 字段住在信息栏哪一行（native 原生行 / plugin 主行 / notice 主行右端）
//   section  → 字段列在设置页哪一小节（**只有阅读顺序作用**）
//   开关     → 字段显不显示（唯一裁判）
// 顺序即数组顺序：先「身份」，再三种互斥的计费形态，最后与形态无关的通用项。
// 字段自报家门（FIELD_REGISTRY[].section），所以不存在第二份需要手工同步的清单；
// tests/test-field-sections.cjs 会拦住漏标、错标与空小节。
export const FIELD_SECTIONS = [
  { id: 'identity', label: "section.identity.label", desc: "section.identity.desc" },
  { id: 'balance', label: "section.balance.label", desc: "section.balance.desc" },
  { id: 'subscription', label: "section.subscription.label", desc: "section.subscription.desc" },
  { id: 'billing', label: "section.billing.label", desc: "section.billing.desc" },
  { id: 'common', label: "section.common.label", desc: "section.common.desc" },
]

// ---------- 字段在信息栏的归属（位置 + 门控的机器可读版） ----------
// 每个模式列出它可能渲染的字段 id（按渲染顺序）；公共尾部（提醒 + 圆环）三种模式共用。
// 注意这张表只管「谁可能出现在哪一行」，不管显隐——显隐永远只由字段开关决定，
// 数据条件（provider 有没有这项数据）由各字段自己的构建分支判定。两者都满足才出现。
// tests/test-display-model.cjs 双向锁死：表里的每个 id 必须在对应渲染分支有门控，
// 渲染分支里的每个门控 id 必须在这张表里；渲染出的实际顺序由渲染级断言覆盖。
// 订阅窗口三字段走 WINDOW_META 间接门控（windowFieldVisible），锚点三字段走 anchorId 参数门控，
// 见表下注释与测试里的机制说明——三者都是 fieldVisible，只是写法不同。
export const FIELD_MODES = {
  // 前两个是新宿主 Harness 自己注册的按钮（整行两种开关）；后七个是旧宿主统计行的字段。
  // 两组不会同时渲染：原生入口探测结果决定用哪一组（见 client-bundle 的 nativePills）。
  native: ['nativeActivity', 'nativeUsage', 'turnsSteps', 'llmTime', 'toolTime', 'avgTTFT', 'outputSpeed', 'cacheHit', 'tokensIO'],
  balance: ['customText', 'anchorGroup', 'mainTime', 'worldTime', 'unmapped', 'noKeyHint', 'balance', 'balanceError', 'period', 'countdown', 'sessionCost', 'todaySpend', 'last30dSpend', 'usageError'],
  subscription: ['customText', 'subServiceGroup', 'mainTime', 'worldTime', 'expiry', 'subWindow5h', 'subWindowDay', 'subWindowWeek', 'subWindowMonth', 'resetCountdown', 'subBalance', 'sessionCost', 'todaySpend', 'last30dSpend'],
  billing: ['customText', 'billingServiceGroup', 'mainTime', 'worldTime', 'billingSpend', 'budget', 'freeQuota'],
  // 公共尾部（提醒 + 圆环）三种模式共用。提醒（refreshFailure/persistWarning/updateNotice/
  // updateFailure）没有用户开关 —— 显隐只由各自的数据条件决定（2026-11-12 起移除提醒开关组）。
  trailing: ['refreshFailure', 'persistWarning', 'updateNotice', 'updateFailure', 'contextUsage'],
}

// ---------- v1.9.0 PR2：预设色板（语义色名） ----------
// 客户端按「浅色默认 → 深色覆盖 → 增强对比」三套配对定义 --bi-palette-<name>；
// 宿主只校验名字白名单；'default'（恢复默认）不进白名单——它等价于 null，不入库。
export const PRESET_COLOR_NAMES = ['red', 'green', 'blue', 'purple', 'orange', 'neutral']
