# Bottom Info Bar

[![npm version](https://img.shields.io/npm/v/dsh-bottom-info-bar)](https://www.npmjs.com/package/dsh-bottom-info-bar)
[![npm downloads](https://badgen.net/npm/dt/dsh-bottom-info-bar?label=downloads)](https://www.npmjs.com/package/dsh-bottom-info-bar)
[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)
[![CI](https://github.com/songoao25/dsh-bottom-info-bar/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/songoao25/dsh-bottom-info-bar/actions/workflows/ci.yml)

**English** | [简体中文](README.zh-CN.md)

A DeepSeek Harness (DSH) plugin that replaces the stats row under the composer with one line: provider and model, balance or plan quota, peak/off-peak price, and what this session has cost so far.

![Bottom Info Bar in full mode](assets/bar-full.webp)

## Install

In DSH, open the plugin page, click **Add plugin**, and enter:

```
dsh-bottom-info-bar
```

Or from a terminal:

```bash
dsh plugin --profile web add dsh-bottom-info-bar
```

Then restart DSH. Refreshing the page is not enough, because plugins load when the host starts.

- To run the latest `main` instead of the npm release, enter `https://github.com/songoao25/dsh-bottom-info-bar` in the same box.
- In the desktop app, use **Plugins → Add plugin**. The CLI can't install into the desktop app's profile.
- The spend ledger needs Node.js 22.13 or newer inside DSH.
- Windows PowerShell, other install methods and troubleshooting: [docs/INSTALL.md](docs/INSTALL.md).

## What it shows

- The current session's **provider and model**.
- One account reading, chosen by provider. You don't switch it yourself:
  - **Plan quota**: what's left in each window, with a reset countdown. A used-up window stays on screen at 0% in red.
  - **Balance**: the real balance from the provider's API. Hover it to see paid and granted credit separately.
  - **Cloud bill**: this month's spend from the provider's billing API.
- **Spend** for this session, today, the last 30 days and all time. The plugin counts this itself, starting when you install it, so older calls aren't included. Hover to see when counting started. If the plugin has no price for a model, it counts tokens only and leaves the money blank instead of showing 0. For an exact number, check your provider's bill.
- The **peak / off-peak** period for time-of-day pricing. 2026 Chinese public holidays are included. Later years get added once the State Council publishes the calendar.
- Time, date and your own text, if you turn them on.
- Click the bar to switch between Full and Compact. On DSH 0.2.2+, Full also shows Harness's own activity and usage buttons above the plugin line. You can hide either button in settings.
- It works in **DSH Go** (the touch app) with the same package. Hover details open as a card you tap, and wide windows get two extra spend columns: today and last 30 days.

## Supported providers

Search this page for your provider (Ctrl/Cmd+F). The list comes from the provider registry in `src/constants.js` and [docs/PROVIDER-COMPATIBILITY.md](docs/PROVIDER-COMPATIBILITY.md): **92 providers**, of which 43 show plan quota, 29 show a balance, 13 show a cloud bill, and 7 have no public account data.

The credential column is the variable name the plugin reads. Most of them are the model key you already set in **DSH → Settings → Models**. Keys marked † are extra: put them in **Plugins → bottom-info-bar → Quota credentials**, in DSH's credentials, or in an environment variable with the same name.

### Plan quota (43)

<details>
<summary>Show all 44</summary>

| Provider | Bar shows | Credential |
| --- | --- | --- |
| ChatGPT / Codex | 5-hour, weekly | Codex CLI sign-in (no variable) |
| OpenCode Go | 5-hour, weekly, monthly | `OPENCODE_GO_API_KEY` |
| Zhipu GLM Coding Plan | 5-hour, weekly; monthly MCP quota | `ZAI_API_KEY` / `ZAI_CODING_CN_API_KEY` |
| Xiaomi MiMo Token Plan (CN / SGP / AMS) | Monthly credits | `XIAOMI_TOKEN_PLAN_CN_API_KEY` (`_SGP_`, `_AMS_`) |
| Command Code | 5-hour, weekly, monthly credits | `COMMAND_CODE_API_KEY` |
| MiniMax (Global / CN) | 5-hour, weekly | `MINIMAX_API_KEY` / `MINIMAX_CN_API_KEY` (Subscription Key) |
| Kimi For Coding | 5-hour, monthly total, monthly Code | `KIMI_API_KEY` |
| Qwen Token Plan (Alibaba; CN / intl, Personal / Team) | Monthly credits | `ALIBABA_CLOUD_ACCESS_KEY_ID` + `ALIBABA_CLOUD_ACCESS_KEY_SECRET` † |
| Volcengine Ark Agent / Coding Plan | 5-hour, weekly, monthly | `VOLC_ACCESS_KEY` + `VOLC_SECRET_KEY` † |
| Tencent Cloud Token Plan (personal) | Monthly, both pools combined | `TENCENTCLOUD_SECRET_ID` + `TENCENTCLOUD_SECRET_KEY` † |
| StepFun Step Plan (CN / intl) | Monthly credits; 5-hour and weekly on the old Coding Plan | `STEP_PLAN_API_KEY` |
| OpenKodo | 5-hour, 7-day, monthly | `OPENKODO_API_KEY` |
| ClinePass | 5-hour, weekly, monthly | `CLINE_API_KEY` |
| ZenMux | 5-hour, weekly | `ZENMUX_MANAGEMENT_API_KEY` † |
| NanoGPT | Weekly; monthly during a trial | `NANOGPT_API_KEY` |
| Synthetic | Weekly | `SYNTHETIC_API_KEY` |
| Morph Ultra | Daily allowance | `MORPH_API_KEY` |
| Ollama Cloud | 5-hour and weekly, or monthly credits on newer plans | `OLLAMA_API_KEY` |
| Vercel AI Gateway | Token Pass 5-hour and monthly; prepaid balance if you have no Token Pass | `AI_GATEWAY_API_KEY` |
| Fireworks Nexus | 5-hour, monthly (no reset time) | `NEXUS_DSH_FIREWORKS_API_KEY` or `FIREWORKS_API_KEY` |
| Mistral Vibe | 5-hour, weekly, monthly | `MISTRAL_API_KEY` |
| New API / One API / Sub2API gateways | Whatever quota your site reports | `CUSTOM_GATEWAY_BASE_URL` + `CUSTOM_GATEWAY_API_KEY` † |
| GitHub Copilot | Monthly premium-request quota | `COPILOT_GITHUB_TOKEN` |
| v0 | Monthly included credits | `V0_API_KEY` |
| Qoder | Monthly plan usage | `QODER_PERSONAL_ACCESS_TOKEN` † |
| Qoder CN | Monthly plan usage | `QODERCN_PERSONAL_ACCESS_TOKEN` † |
| Cursor | Monthly included usage | Cursor sign-in on this machine, or `CURSOR_SESSION_TOKEN` † |
| Trae | Monthly credits | Trae CLI sign-in, or `TRAE_SESSION` † |
| CodeBuddy | Monthly credits | Local sign-in, or `CODEBUDDY_ACCESS_TOKEN` † |
| WorkBuddy (CN / global) | Monthly credits | Local sign-in, or `WORKBUDDY_ACCESS_TOKEN` / `WORKBUDDY_GLOBAL_ACCESS_TOKEN` † |
| SCNet Token Plan | Monthly credits | `SCNET_CONSOLE_COOKIE` † |
| Meituan LongCat | Current token pack | `LONGCAT_SESSION_COOKIE` † |
| JetBrains AI | Monthly AI credits | JetBrains IDE sign-in on this machine |
| Zed | Edit-prediction quota for the current cycle | `ZED_CREDENTIALS` † |
| Devin / Windsurf | Daily and weekly quota | `WINDSURF_SESSION` †, or the local Windsurf cache |
| Augment | Monthly credits | Local Augment session, or `AUGMENT_SESSION_COOKIE` † |
| Antigravity | 5-hour and weekly | `agy usage --json` after `agy` sign-in |
| Perplexity | Monthly recurring credits | `PERPLEXITY_SESSION_TOKEN` † |
| Google | Tightest Gemini CLI model quota | Gemini CLI sign-in on this machine |
| Baidu Qianfan | Token Plan personal usage | `QIANFAN_CONSOLE_COOKIE` † |
| SenseNova | 5-hour and 7-day credit pools | `SENSENOVA_REFRESH_TOKEN` † |
| Baidu Comate | Monthly points | `COMATE_CONSOLE_COOKIE` † |
| Meta | 5-hour and weekly Muse Code allowance | Muse Code login, or `muse usage --json` |
| CTYun | Current Token Plan used share | `CTYUN_SESSION_COOKIE` † |

- **Codex** windows come from an undocumented endpoint that OpenAI's own Codex client uses, and OpenAI could change or close it. If you'd rather not rely on that, sign out of Codex CLI (or delete `~/.codex/auth.json`) and the bar shows only your plan.
- **GitHub Copilot** remaining premium requests come from an undocumented endpoint that the official VS Code Copilot client uses. GitHub could change or close it.
- **v0** reads `GET https://api.v0.dev/v1/user/billing`. When the monthly total is missing, or the carried balance is above that total, the bar shows the remaining credits. v0 prices those credits in dollars.
- **Qoder** and **Qoder CN** use the official CLI flow: exchange a personal access token for a job token, then read quota usage. The two sites do not share accounts. The model key cannot read this.
- **Fireworks Nexus** shows up under provider id `fireworks-nexus`. The default `fireworks` id shares the same key and shows the platform bill instead.
- **Volcengine Ark** accepts the custom provider IDs `volcengine-ark`, `ark-agent-plan` and `ark-coding-plan`, the official `dsh-volcengine-plugin` provider `volcengine`, and ArkCLI's `arkcli-agent-plan` / `arkcli-agent-plan-team` / `arkcli-coding-plan` / `arkcli-coding-plan-team`. ArkCLI's Agent Plan and Coding Plan IDs query their matching quota endpoint directly.
- **Gateways** include PackyCode, AnyRouter, AgentRouter and self-hosted sites. Your key is only sent to the site URL you enter.
- **TypeSafe** reads `GET https://console.typesafe.ai/api/billing/overview` with the console Cookie and shows `billing.balance` in dollars. A model key cannot read it. Without a session the endpoint returns 401.
- **Lovable** uses the official workspace API. A Business or Enterprise key with `workspaces:read` lists the workspace, then `GET /v1/workspaces/{id}/credits/balance` returns `available_credits`. The bar shows those credits. Daily free credits and dollar wallets are not included. If the key can see more than one workspace, the bar does not guess.
- **Cursor, Trae, CodeBuddy, WorkBuddy, SCNet, LongCat, Zed, Windsurf, Augment and Perplexity** read a signed-in session. A model API key cannot read these numbers. The plugin re-reads a local app login on each refresh when that login is still plain text. Otherwise paste the session under Quota credentials. The value stays in DSH credentials. When the session expires, the bar keeps the last reading and asks you to sign in again. These endpoints are the ones the official apps or consoles use. They are not public API docs, and the vendor can change them.
- **JetBrains AI** reads the quota file the IDE writes after AI Assistant runs. **Antigravity** runs the official `agy usage --json` command. Neither one uses a pasted cookie.
- **Google** reads the Gemini CLI login in `~/.gemini/oauth_creds.json`, renews the access token with the OAuth client from the Gemini CLI installed on this machine, and shows the tightest model quota from `retrieveUserQuota`. The plugin does not ship that client. A Gemini API key cannot read this. Vertex stays separate.
- **Baidu Qianfan** reads Token Plan personal usage from the console with `QIANFAN_CONSOLE_COOKIE`. The model key is redirected to the login page. The response can include the plan API key; the plugin drops it.
- **SenseNova** exchanges `SENSENOVA_REFRESH_TOKEN` for a short-lived console token, then reads the default pool's 5-hour and 7-day windows. The refresh token rotates, so the plugin saves the new one. A 3-hour access token is not enough.
- **Baidu Comate** reads `GET https://comate.baidu.com/api/user/agent/balance` with a Cookie that includes `BDUSS`. The bar adds seat, addon, gift, and standalone points. A License alone cannot read this. Without a Cookie the endpoint returns `UNAUTHORIZED`.
- **Meta** is the Muse Code subscription in DSH. The plugin runs `muse usage --json` when that command exists. Otherwise it uses the local Muse login and `POST https://api.meta.ai/muse-code/key`, and reads `subs_usage` only when Meta returns it. A missing window is left blank. It does not send a model prompt.
- **SiliconFlow international** reads `GET https://cloud.siliconflow.com/biz-server/api/v1/user/info` with the console Cookie and shows `totalBalance` in dollars. `GET https://api.siliconflow.com/v1/user/info` returns 410. Without a session the console redirects to the login page.
- **Doubao** reads the Volcengine account balance with `QueryBalanceAcct`. The model key cannot do this. The number is the cloud account's available balance, which also pays for other Volcengine products.
- **CTYun** reads `GET https://ctxirang.ctyun.cn/maas/modelService/programming/plan/order/list` with the console Cookie and shows `selfDevUsage.usagePercentage`. Without a session the endpoint returns login timeout. A model key cannot read this.

</details>

### Balance (29)

| Provider | Bar shows | Credential |
| --- | --- | --- |
| DeepSeek | Balance; paid and granted on hover | `DEEPSEEK_API_KEY`, or the DSH desktop account |
| Moonshot / Kimi (intl / CN) | Balance, kept separate per site | `MOONSHOT_API_KEY` |
| OpenRouter | Credits left | `OPENROUTER_API_KEY` |
| StepFun (pay-as-you-go) | Balance | `STEPFUN_API_KEY` |
| Xiaomi MiMo (pay-as-you-go) | Balance | `XIAOMI_API_KEY` |
| PPIO | Balance | `PPIO_API_KEY` |
| Venice | USD balance | `VENICE_API_KEY` |
| Cubence | USD balance | `CUBENCE_API_KEY` |
| Radius | Available USD balance | `RADIUS_API_KEY` |
| YesCode | Balance, or the daily remainder on an organization key | `YESCODE_API_KEY` |
| Kilo Code | Balance | `KILO_API_KEY` |
| ModelScope | Remaining 魔粒, not yuan | `MODELSCOPE_API_KEY` |
| Amp | Remaining dollar balance from the usage text | `AMP_API_KEY` |
| iFLYTEK Astron | Balance in yuan | `XFYUN_CLI_TOKEN` † |
| SiliconFlow CN | Balance in yuan from the China console | `SILICONFLOW_CN_SESSION_COOKIE` † |
| TypeSafe | USD balance from the console billing page | `TYPESAFE_SESSION_COOKIE` † |
| Lovable | Remaining workspace credits, not dollars | `LOVABLE_API_KEY` † |
| RightCode | USD account balance | `RIGHTCODE_API_KEY` |
| AICodeMirror | Subscription plus pay-as-you-go balance, in yuan | `AICODEMIRROR_SESSION_COOKIE` † |
| SiliconFlow international | USD balance from the international console | `SILICONFLOW_SESSION_COOKIE` † |
| Doubao | Volcengine account available balance, in yuan | `DOUBAO_ACCESS_KEY` + `DOUBAO_SECRET_KEY` †, or the Ark AK/SK |
| Huawei Cloud MaaS | Cash balance minus arrears, in yuan. Not Token Plan remaining tokens | `HUAWEICLOUD_ACCESS_KEY` + `HUAWEICLOUD_SECRET_KEY` † |
| UCloud | Account available balance, in yuan | `UCLOUD_PUBLIC_KEY` + `UCLOUD_PRIVATE_KEY` † |
| 302.AI | Account balance in dollars | `AI302_REFRESH_TOKEN` † |
| StreamLake | Pay-as-you-go wallet balance | `STREAMLAKE_SESSION_COOKIE` † |
| Youdao Zhiyun | This period's remaining plan quota plus booster balance, in yuan | `YOUDAO_SESSION_COOKIE` † |
| Ant Ling | Available balance, in yuan | `ANTLING_SESSION_COOKIE` † |
| Cerebras | Prepaid credit balance, in dollars | `CEREBRAS_SESSION_COOKIE` † |
| Atlas Cloud | Account balance in dollars. Coding Plan points are a separate allowance and are not part of it | `ATLASCLOUD_API_KEY` |

### Cloud bill (13)

| Provider | Bar shows | Credential |
| --- | --- | --- |
| Together | This month's spend | `TOGETHER_API_KEY` |
| Fireworks | This month's spend | `FIREWORKS_API_KEY` |
| Cloudflare AI Gateway / Workers AI | This month's spend | `CLOUDFLARE_API_KEY` + `CLOUDFLARE_ACCOUNT_ID` |
| Hugging Face | This month's spend | `HF_TOKEN` |
| AWS Bedrock | This month's spend | `AWS_ACCESS_KEY_ID` + `AWS_SECRET_ACCESS_KEY` |
| OpenAI | This month's spend for the organization, from OpenAI's Costs API. Needs an Admin key (`sk-admin-…`); a normal API key can't read costs | `OPENAI_ADMIN_KEY` † |
| Anthropic | This month's spend. Needs an Admin key (`sk-ant-admin01-…`). Today's UTC day is added after the day ends | `ANTHROPIC_ADMIN_KEY` † |
| xAI | This billing period's amount due, with the prepaid balance on hover. Needs a Management key | `XAI_MANAGEMENT_KEY` † |
| Baseten | This month's Model APIs spend | `BASETEN_API_KEY` |
| Qiniu | This month's spend for this key, at list price | `QINIU_API_KEY` |
| Groq | This month's spend from the console activity log | `GROQ_SESSION_TOKEN` † |
| Replit | This billing period's usage cost, before credits. Needs an Enterprise Admin `rpl_` key | `REPLIT_ADMIN_KEY` † |
| Azure OpenAI | This month's Azure OpenAI spend from Cost Management. Needs an Entra service principal with Cost Management Reader | `AZURE_TENANT_ID` + `AZURE_CLIENT_ID` + `AZURE_CLIENT_SECRET` + `AZURE_SUBSCRIPTION_ID` † |

### No public account data (7)

The plugin recognizes these, but they have no usage or balance path that can be read stably. The bar shows the model and your local spend, and says "no public account data". It never shows a made-up 0%. If one of them publishes a read-only usage API, it moves up into the tables above.

<details>
<summary>Show all 7</summary>

| Provider | Bar shows | Credential |
| --- | --- | --- |
| Google Vertex AI | Model + local spend | — |
| NVIDIA NIM | Model + local spend | — |
| JD Cloud Token Plan | Model + local spend | — |
| Compshare | Model + local spend | — |
| KwaiKAT | Model + local spend | — |
| OpenDesign | Model + local spend | — |
| BytePlus ModelArk | Model + local spend | — |

</details>

## Configuration

Settings are under **Plugins → bottom-info-bar** and save as you change them.

- **Information to show**: a switch and color for every field, split into native and plugin fields, with search. Plugin fields are grouped by billing type, so you only need the block that matches your provider.
- **Quota credentials**: where the † keys from the tables go. Collapsed by default. Values are saved to DSH's credential store, not the plugin config.
- **Billing data**: export the ledger as CSV, or clear it.
- **Version & updates**: automatic updates are scheduled by this plugin by default; **DSH official updates** (manual, on the DSH Plugins page) is the explicit alternative. In the default mode, npm installs are updated by this plugin automatically triggering DSH `updateBundle`, keeping profile and lockfile in sync. Only GitHub-branch, linked and legacy installs use this plugin's own file-replacing updater (with backup/rollback; but a later pnpm reconcile may restore a pinned branch commit, so migrating to npm is recommended). Manual mode and local rollback belong to the self-updater path only. After a bigger update the bar shows a one-line note you can dismiss; older notes stay in the update history.
- Also here: time zones, whether quota shows as used or left, and display currency.
- **Language**: follows DSH by default, or pick one here. Built in: English, Simplified and Traditional Chinese, Japanese, Korean, Spanish, Portuguese, French, German, Italian, Russian, Hindi and Indonesian. Anything else falls back to English.

![Information to show: every field switch and color, grouped and collapsible](assets/settings-plugin.webp)

![Time and date: time zones only](assets/settings-time.webp)

**Where your data goes.** Each model response adds one ledger entry: tokens times unit price, with the price fixed when the response finishes. No conversation text is stored. The ledger lives in `~/.dsh/dsh-bottom-info-bar/` (under `DSH_HOME`; set `DSH_BOTTOM_INFO_BAR_DATA_DIR` to move it) and is kept when you uninstall. Storage and recovery details: [docs/LEDGER.md](docs/LEDGER.md).

## Uninstall

Remove the plugin on the DSH plugin page, or run `dsh plugin --profile web remove dsh-bottom-info-bar`, then restart DSH. The native stats row comes back. The ledger stays on purpose, so export or clear it from **Billing data** first if you want it gone. To go back one version instead, use **Roll back** in the update section.

## FAQ

**The bar says "Not configured" or "Refresh failed". Is it broken?**

Usually not. First make sure you restarted DSH after installing. Then hover the field to see the reason (in DSH Go, check the settings page). When a refresh fails the bar keeps the last good numbers.

**I set an AccessKey for Qwen Token Plan and it still says "Refresh failed".**

The RAM user is usually missing a permission. From the main account:

1. In the RAM console, grant both `AliyunTokenPlanReadOnlyAccess` and `AliyunBSSReadOnlyAccess`.
2. In the Bailian console under **Account Management**, give that RAM user admin or Subscription Package permission. Without this step quota still can't be read.
3. For monthly percentages on the Personal plan, add a custom policy that allows `modelstudio:GenerateCLIAccessToken`.

Plan keys (`sk-sp-…`) can only run models and can't read quota, so you do need the AccessKey. Step-by-step: [docs/INSTALL.md](docs/INSTALL.md).

**Still stuck?** Open an issue, or join the DeepThinking WeChat group. The QR code expires now and then; if it stops working, say so in an issue.

<img src="assets/wechat-group.png" width="160" alt="DeepThinking WeChat group QR code">

## Development

- Build: `npm run build`
- Test: `node tests/run-all.mjs`
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)

## Thanks

<!-- COMMUNITY-CREDITS:START -->

Thank you to everyone who has helped through code, reports, testing, ideas and thoughtful questions. Useful work can be recognized even when the original PR was not merged; these are not Git commit-author statistics.

<a href="https://github.com/5643023"><img src="https://avatars.githubusercontent.com/u/164376427?s=80" width="40" height="40" alt="5643023" title="5643023"></a> <a href="https://github.com/The-Iron-Axe"><img src="https://avatars.githubusercontent.com/u/152763911?s=80" width="40" height="40" alt="The-Iron-Axe" title="The-Iron-Axe"></a> <a href="https://github.com/xuezhaoyu"><img src="https://avatars.githubusercontent.com/u/96915647?s=80" width="40" height="40" alt="xuezhaoyu" title="xuezhaoyu"></a> <a href="https://github.com/hu77baba-del"><img src="https://avatars.githubusercontent.com/u/275758860?s=80" width="40" height="40" alt="hu77baba-del" title="hu77baba-del"></a> <a href="https://github.com/Vergil-long"><img src="https://avatars.githubusercontent.com/u/317571649?s=80" width="40" height="40" alt="Vergil-long" title="Vergil-long"></a> <a href="https://github.com/xiaijiangxue"><img src="https://avatars.githubusercontent.com/u/59012375?s=80" width="40" height="40" alt="xiaijiangxue" title="xiaijiangxue"></a> <a href="https://github.com/xsstomy"><img src="https://avatars.githubusercontent.com/u/8943787?s=80" width="40" height="40" alt="xsstomy" title="xsstomy"></a> <a href="https://github.com/momusticks"><img src="https://avatars.githubusercontent.com/u/216648157?s=80" width="40" height="40" alt="momusticks" title="momusticks"></a> <a href="https://github.com/AUXUWA"><img src="https://avatars.githubusercontent.com/u/175200196?s=80" width="40" height="40" alt="AUXUWA" title="AUXUWA"></a> <a href="https://github.com/time1337qaq-jpg"><img src="https://avatars.githubusercontent.com/u/228891069?s=80" width="40" height="40" alt="time1337qaq-jpg" title="time1337qaq-jpg"></a> <a href="https://github.com/Amor-ai"><img src="https://avatars.githubusercontent.com/u/84435225?s=80" width="40" height="40" alt="Amor-ai" title="Amor-ai"></a> <a href="https://github.com/ddfrcsf-code"><img src="https://avatars.githubusercontent.com/u/343577137?s=80" width="40" height="40" alt="ddfrcsf-code" title="ddfrcsf-code"></a> <a href="https://github.com/PuerJJJ"><img src="https://avatars.githubusercontent.com/u/23412412?s=80" width="40" height="40" alt="PuerJJJ" title="PuerJJJ"></a> <a href="https://github.com/youjieze0"><img src="https://avatars.githubusercontent.com/u/169519206?s=80" width="40" height="40" alt="youjieze0" title="youjieze0"></a> <a href="https://github.com/Superhero-king"><img src="https://avatars.githubusercontent.com/u/55893918?s=80" width="40" height="40" alt="Superhero-king" title="Superhero-king"></a> <a href="https://github.com/x1902016396-cell"><img src="https://avatars.githubusercontent.com/u/350817636?s=80" width="40" height="40" alt="x1902016396-cell" title="x1902016396-cell"></a> <a href="https://github.com/jt-at-home"><img src="https://avatars.githubusercontent.com/u/246660215?s=80" width="40" height="40" alt="jt-at-home" title="jt-at-home"></a> <a href="https://github.com/Chaos-ting"><img src="https://avatars.githubusercontent.com/u/57206775?s=80" width="40" height="40" alt="Chaos-ting" title="Chaos-ting"></a> <a href="https://github.com/seudut"><img src="https://avatars.githubusercontent.com/u/10176521?s=80" width="40" height="40" alt="seudut" title="seudut"></a> <a href="https://github.com/Attack825"><img src="https://avatars.githubusercontent.com/u/68852184?s=80" width="40" height="40" alt="Attack825" title="Attack825"></a> <a href="https://github.com/HisenWeb"><img src="https://avatars.githubusercontent.com/u/26588152?s=80" width="40" height="40" alt="HisenWeb" title="HisenWeb"></a> <a href="https://github.com/koebuta"><img src="https://avatars.githubusercontent.com/u/87073799?s=80" width="40" height="40" alt="koebuta" title="koebuta"></a> <a href="https://github.com/y18791604675-hue"><img src="https://avatars.githubusercontent.com/u/247373385?s=80" width="40" height="40" alt="y18791604675-hue" title="y18791604675-hue"></a> <a href="https://github.com/xyzs996"><img src="https://avatars.githubusercontent.com/u/396284?s=80" width="40" height="40" alt="xyzs996" title="xyzs996"></a> <a href="https://github.com/Guochaoo"><img src="https://avatars.githubusercontent.com/u/151746398?s=80" width="40" height="40" alt="Guochaoo" title="Guochaoo"></a> <a href="https://github.com/ObnubiladO"><img src="https://avatars.githubusercontent.com/u/93034368?s=80" width="40" height="40" alt="ObnubiladO" title="ObnubiladO"></a> <a href="https://github.com/mrxxx66"><img src="https://avatars.githubusercontent.com/u/238341485?s=80" width="40" height="40" alt="mrxxx66" title="mrxxx66"></a> <a href="https://github.com/369962101-netizen"><img src="https://avatars.githubusercontent.com/u/366346925?s=80" width="40" height="40" alt="369962101-netizen" title="369962101-netizen"></a> <a href="https://github.com/derekluo"><img src="https://avatars.githubusercontent.com/u/1260465?s=80" width="40" height="40" alt="derekluo" title="derekluo"></a>

**Implementation & code** [koebuta](https://github.com/koebuta) · [ObnubiladO](https://github.com/ObnubiladO) · [369962101-netizen](https://github.com/369962101-netizen) · [derekluo](https://github.com/derekluo)

**Technical proposals & analysis** [xyzs996](https://github.com/xyzs996) · [Guochaoo](https://github.com/Guochaoo) · [mrxxx66](https://github.com/mrxxx66)

**Feedback, ideas & testing** [5643023](https://github.com/5643023) · [The-Iron-Axe](https://github.com/The-Iron-Axe) · [xuezhaoyu](https://github.com/xuezhaoyu) · [hu77baba-del](https://github.com/hu77baba-del) · [Vergil-long](https://github.com/Vergil-long) · [xiaijiangxue](https://github.com/xiaijiangxue) · [xsstomy](https://github.com/xsstomy) · [momusticks](https://github.com/momusticks) · [AUXUWA](https://github.com/AUXUWA) · [time1337qaq-jpg](https://github.com/time1337qaq-jpg) · [Amor-ai](https://github.com/Amor-ai) · [ddfrcsf-code](https://github.com/ddfrcsf-code) · [PuerJJJ](https://github.com/PuerJJJ) · [youjieze0](https://github.com/youjieze0) · [Superhero-king](https://github.com/Superhero-king) · [x1902016396-cell](https://github.com/x1902016396-cell) · [jt-at-home](https://github.com/jt-at-home) · [Chaos-ting](https://github.com/Chaos-ting) · [seudut](https://github.com/seudut) · [Attack825](https://github.com/Attack825) · [HisenWeb](https://github.com/HisenWeb) · [koebuta](https://github.com/koebuta) · [y18791604675-hue](https://github.com/y18791604675-hue)

[Contribution records & evidence](CONTRIBUTORS.md) · [Contributing guide & maintainer/agent rules](CONTRIBUTING.md#public-contribution-review-and-recognition)

<!-- COMMUNITY-CREDITS:END -->

## License

Licensed under [MITNC-1.0](LICENSE) (MIT + No Claude): MIT-style terms for everyone except Anthropic, PBC and its affiliates.
