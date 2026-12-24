# Bottom Info Bar

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)
[![npm version](https://img.shields.io/npm/v/dsh-bottom-info-bar)](https://www.npmjs.com/package/dsh-bottom-info-bar)
[![npm downloads](https://badgen.net/npm/dt/dsh-bottom-info-bar?label=downloads)](https://www.npmjs.com/package/dsh-bottom-info-bar)
[![npm monthly downloads](https://badgen.net/npm/dm/dsh-bottom-info-bar?label=downloads%2Fmonth)](https://www.npmjs.com/package/dsh-bottom-info-bar)
[![GitHub stars](https://img.shields.io/github/stars/songoao25/dsh-bottom-info-bar)](https://github.com/songoao25/dsh-bottom-info-bar/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/songoao25/dsh-bottom-info-bar)](https://github.com/songoao25/dsh-bottom-info-bar/forks)
[![Last commit](https://img.shields.io/github/last-commit/songoao25/dsh-bottom-info-bar)](https://github.com/songoao25/dsh-bottom-info-bar/commits)
[![Issues](https://img.shields.io/github/issues/songoao25/dsh-bottom-info-bar)](https://github.com/songoao25/dsh-bottom-info-bar/issues)

**English** | [简体中文](README.zh-CN.md)

A DeepSeek Harness plugin that adds an account information row under the composer: provider and model, real balance or subscription quota, peak/off-peak pricing, and what this session has cost.

![Bottom Info Bar in full mode](assets/bar-full.webp)

## Supported providers

**Is your provider supported? Press Ctrl/Cmd+F and search this page.** 21 subscription plans show real quota windows, 6 providers show a real (or clearly labelled estimated) balance, and 5 show this month's cloud bill. Providers the plugin recognizes but whose official quota cannot be read with a normal credential are listed at the end — they still get model display and the local spend ledger, with an explicit "no public account data" hint instead of a fake 0%.

### Subscription quota windows (21)

| Provider | What the bar shows | Credential |
| --- | --- | --- |
| ChatGPT / Codex | Plan quota windows + reset countdown | Local Codex sign-in |
| OpenCode Go | Quota windows + reset countdown | `OPENCODE_GO_API_KEY` |
| Zhipu GLM Coding Plan (`zai` / `zai-coding-cn`) | Quota windows + reset countdown | `ZAI_API_KEY` / `ZAI_CODING_CN_API_KEY` |
| Xiaomi MiMo Token Plan (CN / SGP / AMS) | Plan quota windows, per region | `XIAOMI_TOKEN_PLAN_CN_API_KEY` / `_SGP_` / `_AMS_` |
| Command Code | Quota windows + reset countdown | `COMMAND_CODE_API_KEY` |
| MiniMax / MiniMax CN (Subscription Key) | Interval + weekly windows | `MINIMAX_API_KEY` / `MINIMAX_CN_API_KEY` |
| Kimi For Coding | 5-hour, monthly total and monthly Code windows | `KIMI_API_KEY` |
| Alibaba Qwen Token Plan (CN / intl / Team) | Monthly Credits usage + reset | Alibaba AccessKey: `ALIBABA_CLOUD_ACCESS_KEY_ID` / `_SECRET` † |
| Volcengine Ark Agent / Coding Plan | 5-hour / weekly / monthly windows | `VOLC_ACCESS_KEY` / `VOLC_SECRET_KEY` † |
| Tencent Token Plan (personal) | Monthly window (pools merged by credits) + expiry | `TENCENTCLOUD_SECRET_ID` / `TENCENTCLOUD_SECRET_KEY` † |
| StepFun Step Plan (CN / intl) | Monthly Credit window + reset/expiry | `STEP_PLAN_API_KEY` |
| OpenKodo | 5-hour / 7-day / monthly windows | `OPENKODO_API_KEY` |
| ClinePass | 5-hour / weekly / monthly windows | `CLINE_API_KEY` |
| ZenMux | 5-hour + weekly windows | `ZENMUX_MANAGEMENT_API_KEY` † |
| NanoGPT | Weekly window (+ trial monthly window) | `NANOGPT_API_KEY` |
| Synthetic | Weekly window | `SYNTHETIC_API_KEY` |
| Ollama Cloud | Session + weekly, or monthly credits | `OLLAMA_API_KEY` |
| Vercel AI Gateway Token Pass | 5-hour + monthly windows; prepaid balance without Token Pass | `AI_GATEWAY_API_KEY` |
| Fireworks Nexus (`fireworks-nexus`) | 5-hour rolling + monthly windows | `FIREWORKS_API_KEY` |
| Mistral Vibe | 5-hour / weekly / monthly windows; API allowance in hover detail | `MISTRAL_API_KEY` |
| Custom gateways: New API / One API / Sub2API (incl. PackyCode, PackyAPI, AnyRouter, AgentRouter and self-hosted sites) | Quota pool / windows reported by your site | `CUSTOM_GATEWAY_BASE_URL` + `CUSTOM_GATEWAY_API_KEY` † |

† Extra credential beyond the model key: fill it under **Plugins → bottom-info-bar → Quota credentials**, or as a DSH credential / environment variable of the same name. Everything else reuses the sign-in or model key already configured in DSH.

### Balance (6)

| Provider | What the bar shows | Credential |
| --- | --- | --- |
| DeepSeek | Real balance (topped-up / granted split on hover) | Key in DSH Settings → Models |
| Moonshot / Kimi (intl + CN, separate buckets) | Real balance | `MOONSHOT_API_KEY` |
| OpenRouter | Real credit balance | `OPENROUTER_API_KEY` |
| StepFun (pay-as-you-go) | Real balance | `STEPFUN_API_KEY` |
| Xiaomi MiMo (pay-as-you-go) | Real balance | `XIAOMI_API_KEY` |
| OpenAI | Estimated balance, labelled as an estimate | Key in DSH Settings → Models |

### Cloud billing (5)

| Provider | What the bar shows | Credential |
| --- | --- | --- |
| Together | This month's spend | `TOGETHER_API_KEY` |
| Fireworks (platform) | This month's spend | `FIREWORKS_API_KEY` |
| Cloudflare AI Gateway / Workers AI | This month's spend | `CLOUDFLARE_API_KEY` + `CLOUDFLARE_ACCOUNT_ID` |
| Hugging Face | This month's spend | `HF_TOKEN` |
| AWS Bedrock | This month's spend | `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` |

<details>
<summary><b>Recognized, no public account data (model + local ledger only)</b></summary>

Ant Ling, Anthropic Claude, Azure OpenAI, Baseten, Cerebras, GitHub Copilot, Google Gemini, Google Vertex AI, Groq, NVIDIA, xAI, Baidu Qianfan, iFlytek Astron, SenseTime SenseNova, JD Cloud Token Plan, Huawei Cloud MaaS, China Telecom Tianyi Cloud, Qiniu, Youdao Zhiyun, UCloud / Compshare, Doubao, Trae, CodeBuddy, WorkBuddy (CN + global), Qoder / Qoder CN, Baidu Comate, Cubence, RightCode, YesCode, AICodeMirror, Cursor, Antigravity, Devin / Windsurf, Augment, JetBrains AI, Zed, Replit, Lovable, v0, Perplexity, Amp, Kilo, Venice, SiliconFlow (intl + CN), PPIO, 302.AI, Radius, TypeSafe, Meta, SCNet Token Plan, Meituan LongCat, ModelScope, KwaiKAT / StreamLake.

These have no official quota/balance endpoint readable with a regular inference credential, so the plugin shows the model, keeps the local ledger, and says so plainly. When a provider opens a read-only usage API, it moves up into the tables above. Full per-provider notes: [docs/PROVIDER-COMPATIBILITY.md](docs/PROVIDER-COMPATIBILITY.md).

</details>

## What it shows

The bar follows the active session and picks one of three readings per provider (mutually exclusive, nothing to switch by hand): **balance** shows the real balance from the provider's own API, **subscription quota** shows each quota window's remaining allowance with its reset countdown (an exhausted window stays visible at 0% instead of disappearing, flagged low), and **cloud billing** shows this month's real spend from the official billing API. On top of that come four spend tallies — this session, today, last 30 days, all time — plus extras such as time and custom text. All four come from the plugin's own ledger, which **starts counting when the plugin first runs**: calls made before that (or before you cleared the ledger) are not included, and hovering the spend writes out the exact start of the count. For the authoritative figure for a whole session, use the provider's own balance or bill. In balance mode, hovering the balance expands it into topped-up and granted balances, so gifted credit is never conflated with the money you paid in.

On **DSH 0.2.2 with the native activity/usage buttons**, the native line sits on top and the plugin's account information on the line below. Clicking any plugin field still switches between **Full** and **Compact** with the same height/fade animation: Full shows the native line, Compact collapses it. The native buttons keep their own click behavior and open Harness's details dialogs. Each of the two native buttons can be hidden separately from the plugin's settings page. The context ring keeps its existing details and plugin settings.

On **older hosts**, clicking the bar still switches between **Full** and **Compact**: Full keeps the legacy statistics row, Compact collapses it. Plugin fields remain identical in both modes. Compatibility is detected from the host's live extension entries, rather than a version string.

## Install

Recommended: open the DSH plugin page, choose **Add plugin**, and enter the npm package name — DSH fetches the published package from npm, with no commands and no build:

```
dsh-bottom-info-bar
```

Prefer the terminal? The same install from the command line:

```bash
dsh plugin --profile web add dsh-bottom-info-bar
```

To run the newest code from the default branch instead of the latest release, paste the repository URL into the same field:

```
https://github.com/songoao25/dsh-bottom-info-bar
```

Then **restart DSH** — plugins are composed when the host starts, so a page refresh is not enough. In the desktop app, use **Plugins → Add plugin**; its profile is managed by the app and cannot be installed into through the CLI. Other install methods (including Windows PowerShell) and troubleshooting: [docs/INSTALL.md](docs/INSTALL.md).

The context usage ring keeps the native hover tooltip and opens a statistics panel when clicked. Both overlays render outside the bottom bar so they do not change its contents.

## Settings

Plugin settings live under **Plugins → bottom-info-bar** and save as you change them. The page is built on the same card system DSH 0.2.2 uses elsewhere: every section is one card with a title and a one-line summary, separated by whitespace instead of dividers. **Information to show** holds every field switch and color, grouped into native information and plugin information — both collapsible, with search across all rows. Notices render on the bar as soft pills and no longer have switches. **Quota credentials** stays collapsed by default, **billing data** covers export and clear, and **version & updates** holds the update mode with rollback. Resetting fields or colors does not change Harness's native button preferences.

![Information to show: every field switch and color, grouped and collapsible](assets/settings-plugin.webp)

Plugin information is further grouped by billing mode — read only the block that matches your provider; each block's heading says which items carry data for it. Time and date, subscription window percentage direction, quota credentials and billing data are separate cards:

![Time and date: time zones only](assets/settings-time.webp)

API keys go in DSH under **Settings → Models**; subscriptions (Codex, OpenCode, Xiaomi Token Plan, Command Code, MiniMax, Zhipu GLM, Kimi For Coding, OpenKodo, ClinePass, StepFun Step Plan, NanoGPT, Synthetic, Ollama Cloud, Vercel Token Pass, Fireworks Nexus, Mistral Vibe) read the local sign-in or the model key already configured in DSH (MiniMax's needs to be a Subscription Key). Unused plans never show up, and nothing needs to be typed on the plugin page. The exceptions are Alibaba Token Plan (China and international sites, including Team), Volcengine Ark Agent/Coding Plan, Tencent Token Plan, ZenMux and custom New API / One API / Sub2API gateways: set an Alibaba Cloud AccessKey (`ALIBABA_CLOUD_ACCESS_KEY_ID` / `ALIBABA_CLOUD_ACCESS_KEY_SECRET`, a RAM user is enough), a Volcengine AccessKey (`VOLC_ACCESS_KEY` / `VOLC_SECRET_KEY`, an IAM sub-user with `ArkReadOnlyAccess` is enough), a Tencent Cloud SecretId/SecretKey (`TENCENTCLOUD_SECRET_ID` / `TENCENTCLOUD_SECRET_KEY`, a sub-user with TokenHub read-only permission is enough), a ZenMux Management API Key (`ZENMUX_MANAGEMENT_API_KEY`), or the gateway site URL and API key (`CUSTOM_GATEWAY_BASE_URL` / `CUSTOM_GATEWAY_API_KEY`) under **Quota credentials** in the plugin settings (collapsed by default), or in DSH's credentials / same-named environment variables. A gateway key is sent only to the site URL you enter. Vercel AI Gateway shows its Token Pass 5-hour and monthly windows when subscribed (remaining credit and the separate prepaid balance are in the hover detail; Token Pass Plus, which has no 5-hour window, shows the remaining credit), and its prepaid credit balance when there is no Token Pass. Fireworks Nexus shows its 5-hour rolling and monthly plan windows under provider id `fireworks-nexus` (the default `fireworks` id keeps the platform billing view, since both share the same key). Mistral Vibe shows its 5-hour, weekly and monthly Vibe windows (the separate API allowance remaining is in the hover detail). Recognized providers without a public quota API show an explicit no-public-account-data hint instead of borrowed numbers or a fake 0%.

One caveat for Codex: its numeric windows are read through an internal usage endpoint used by OpenAI's own Codex client. That endpoint is not publicly documented, and OpenAI may change or close it at any time. If you would rather not rely on it, do not sign in to Codex CLI (or delete `~/.codex/auth.json`) and Codex will show plan information only.

## DSH Go

Since v1.25.0, the bar and its settings page also adapt to **DSH Go**, the touch host for DeepSeek Harness — same package, no separate build, detected from the host's live layout signals rather than a version string. On the Go surface the account row becomes a card matched to the composer's material, the whole bar is a single touch target, and the details the desktop shows as hover tooltips open as an expandable details card instead, because touch has no hover. Wide Go windows gain two extra spend columns: today and the last 30 days.

## Spend and updates

The ledger requires a DSH runtime with Node.js 22.13 or newer. It keeps records and historical session indexes in a local disk database, reads bounded batches, and streams exports. Existing ledger files are migrated once and retained for recovery; see [Ledger storage and recovery](docs/LEDGER.md).

Every model response records one entry (usage × unit price, locked the moment the response completes) and survives restarts. The plugin checks npm once per DSH start: **automatic updates** (default) download in the background and take effect after you restart, **manual updates** only notify; a bad release can be rolled back from settings. After a new-provider or major update takes effect, the info bar shows a one-line highlight you can dismiss for good; past highlights stay under Update history in settings. The ledger stores tokens and amounts, never conversation content; data stays under this end's `DSH_HOME` in `dsh-bottom-info-bar/` (default `~/.dsh/dsh-bottom-info-bar/`, overridable via `DSH_BOTTOM_INFO_BAR_DATA_DIR`) and survives uninstall — export or clear it from Billing data if you want a clean slate.

## Uninstall and roll back

Remove the plugin on the DSH plugin page (or `dsh plugin --profile web remove dsh-bottom-info-bar`) and restart DSH: the native stats row comes back by itself and no plugin files are left behind. The ledger is kept on purpose — export or clear it from **Billing data** before removing the plugin if you want a clean slate. To go back a version instead, the update section offers **roll back to the previous version** while a newer build is waiting for a restart, and after a failed update. Details: [docs/INSTALL.md](docs/INSTALL.md).

## FAQ

**The bar shows "not configured" or "Refresh failed" — is it broken?**

No. When it can't read data, the bar keeps the last good snapshot and never shows a fake 0%. First make sure you **restarted DSH** after installing (a page refresh is not enough). Hover the affected field to see the reason; touch hosts (DSH Go) have no hover, so check the plugin settings page instead. Per-provider credential setup is in [docs/INSTALL.md](docs/INSTALL.md).

**I configured an AccessKey for Alibaba Token Plan as documented, but it still says "Refresh failed".**

Usually the authorization is incomplete — `AliyunTokenPlanReadOnlyAccess` alone is not enough. Have the primary account do the following for that RAM user:

1. In the RAM console, grant **both** system policies `AliyunTokenPlanReadOnlyAccess` and `AliyunBSSReadOnlyAccess`;
2. In the Bailian console's **Account Management**, assign the RAM user admin or Subscription Package permission — granting only the system policies and skipping this assignment still leaves quota unreadable (the bar reports Refresh failed);
3. Personal-plan monthly percentages use the console path, which also needs a custom policy granting `modelstudio:GenerateCLIAccessToken`.

Also, inference plan keys (`sk-sp-…`) can only run inference and cannot read quota — you must use an Alibaba Cloud AccessKey (`ALIBABA_CLOUD_ACCESS_KEY_ID` / `ALIBABA_CLOUD_ACCESS_KEY_SECRET`), entered under **Quota credentials** in the plugin settings (collapsed by default), or in DSH credentials / same-named environment variables. The bar's hover only gives a generic "reauthorize" hint; the full authorization checklist above also appears in the settings **Quota credentials** card, with step-by-step details in [docs/INSTALL.md](docs/INSTALL.md).

## Languages

The plugin includes English, Simplified and Traditional Chinese, Japanese, Korean, Spanish, Portuguese, French, German, Italian, Russian, Hindi and Indonesian. It follows DSH’s language by default. Choose **Language** on this plugin’s settings page to use a different language independently; the choice is saved in this browser. Regional variants such as Spanish (Mexico) and Portuguese (Brazil) use the corresponding built-in language. Unsupported languages fall back to English.

## Development

- Build: `npm run build`
- Test: `node tests/run-all.mjs`
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)

## Community

### Join the DeepThinking beta group

<img src="assets/wechat-group.png" width="200" alt="WeChat group DeepThinking QR code">

Bugs, questions and feature requests get answered fastest in the group — scan the code, say what you hit or what you want next, and it moves up the queue. The QR code expires periodically; open an issue if it has stopped working.

## Thanks

Thanks to everyone who contributed code or reported issues.

<a href="https://github.com/ObnubiladO"><img src="https://github.com/ObnubiladO.png?size=80" width="40" alt="ObnubiladO" title="ObnubiladO"></a> <a href="https://github.com/Guochaoo"><img src="https://github.com/Guochaoo.png?size=80" width="40" alt="Guochaoo" title="Guochaoo"></a> <a href="https://github.com/mrxxx66"><img src="https://github.com/mrxxx66.png?size=80" width="40" alt="mrxxx66" title="mrxxx66"></a> <a href="https://github.com/xyzs996"><img src="https://github.com/xyzs996.png?size=80" width="40" alt="xyzs996" title="xyzs996"></a> <a href="https://github.com/5643023"><img src="https://github.com/5643023.png?size=80" width="40" alt="5643023" title="5643023"></a> <a href="https://github.com/AUXUWA"><img src="https://github.com/AUXUWA.png?size=80" width="40" alt="AUXUWA" title="AUXUWA"></a> <a href="https://github.com/Amor-ai"><img src="https://github.com/Amor-ai.png?size=80" width="40" alt="Amor-ai" title="Amor-ai"></a> <a href="https://github.com/Attack825"><img src="https://github.com/Attack825.png?size=80" width="40" alt="Attack825" title="Attack825"></a> <a href="https://github.com/Chaos-ting"><img src="https://github.com/Chaos-ting.png?size=80" width="40" alt="Chaos-ting" title="Chaos-ting"></a> <a href="https://github.com/HisenWeb"><img src="https://github.com/HisenWeb.png?size=80" width="40" alt="HisenWeb" title="HisenWeb"></a> <a href="https://github.com/PuerJJJ"><img src="https://github.com/PuerJJJ.png?size=80" width="40" alt="PuerJJJ" title="PuerJJJ"></a> <a href="https://github.com/Superhero-king"><img src="https://github.com/Superhero-king.png?size=80" width="40" alt="Superhero-king" title="Superhero-king"></a> <a href="https://github.com/The-Iron-Axe"><img src="https://github.com/The-Iron-Axe.png?size=80" width="40" alt="The-Iron-Axe" title="The-Iron-Axe"></a> <a href="https://github.com/Vergil-long"><img src="https://github.com/Vergil-long.png?size=80" width="40" alt="Vergil-long" title="Vergil-long"></a> <a href="https://github.com/ddfrcsf-code"><img src="https://github.com/ddfrcsf-code.png?size=80" width="40" alt="ddfrcsf-code" title="ddfrcsf-code"></a> <a href="https://github.com/hu77baba-del"><img src="https://github.com/hu77baba-del.png?size=80" width="40" alt="hu77baba-del" title="hu77baba-del"></a> <a href="https://github.com/jt-at-home"><img src="https://github.com/jt-at-home.png?size=80" width="40" alt="jt-at-home" title="jt-at-home"></a> <a href="https://github.com/momusticks"><img src="https://github.com/momusticks.png?size=80" width="40" alt="momusticks" title="momusticks"></a> <a href="https://github.com/seudut"><img src="https://github.com/seudut.png?size=80" width="40" alt="seudut" title="seudut"></a> <a href="https://github.com/time1337qaq-jpg"><img src="https://github.com/time1337qaq-jpg.png?size=80" width="40" alt="time1337qaq-jpg" title="time1337qaq-jpg"></a> <a href="https://github.com/x1902016396-cell"><img src="https://github.com/x1902016396-cell.png?size=80" width="40" alt="x1902016396-cell" title="x1902016396-cell"></a> <a href="https://github.com/xiaijiangxue"><img src="https://github.com/xiaijiangxue.png?size=80" width="40" alt="xiaijiangxue" title="xiaijiangxue"></a> <a href="https://github.com/xsstomy"><img src="https://github.com/xsstomy.png?size=80" width="40" alt="xsstomy" title="xsstomy"></a> <a href="https://github.com/xuezhaoyu"><img src="https://github.com/xuezhaoyu.png?size=80" width="40" alt="xuezhaoyu" title="xuezhaoyu"></a> <a href="https://github.com/youjieze0"><img src="https://github.com/youjieze0.png?size=80" width="40" alt="youjieze0" title="youjieze0"></a> <a href="https://github.com/koebuta"><img src="https://github.com/koebuta.png?size=80" width="40" alt="koebuta" title="koebuta"></a> <a href="https://github.com/369962101-netizen"><img src="https://github.com/369962101-netizen.png?size=80" width="40" alt="369962101-netizen" title="369962101-netizen"></a>

**Code** [@ObnubiladO](https://github.com/ObnubiladO) [@Guochaoo](https://github.com/Guochaoo) [@mrxxx66](https://github.com/mrxxx66) [@xyzs996](https://github.com/xyzs996) [@koebuta](https://github.com/koebuta) [@369962101-netizen](https://github.com/369962101-netizen)

**Feedback** [@5643023](https://github.com/5643023) [@AUXUWA](https://github.com/AUXUWA) [@Amor-ai](https://github.com/Amor-ai) [@Attack825](https://github.com/Attack825) [@Chaos-ting](https://github.com/Chaos-ting) [@HisenWeb](https://github.com/HisenWeb) [@PuerJJJ](https://github.com/PuerJJJ) [@Superhero-king](https://github.com/Superhero-king) [@The-Iron-Axe](https://github.com/The-Iron-Axe) [@Vergil-long](https://github.com/Vergil-long) [@ddfrcsf-code](https://github.com/ddfrcsf-code) [@hu77baba-del](https://github.com/hu77baba-del) [@jt-at-home](https://github.com/jt-at-home) [@momusticks](https://github.com/momusticks) [@seudut](https://github.com/seudut) [@time1337qaq-jpg](https://github.com/time1337qaq-jpg) [@x1902016396-cell](https://github.com/x1902016396-cell) [@xiaijiangxue](https://github.com/xiaijiangxue) [@xsstomy](https://github.com/xsstomy) [@xuezhaoyu](https://github.com/xuezhaoyu) [@youjieze0](https://github.com/youjieze0) [@koebuta](https://github.com/koebuta)

## License

This project, like all of the author's open-source projects, is licensed under [MITNC-1.0 (MIT + No Claude)](LICENSE).

[MIT](LICENSE) © 2026 songoao25

Holiday pricing includes the official 2026 Chinese holiday leave ranges. Later calendars must be updated after the annual State Council notice; unlisted years use the weekday/weekend rule. Make-up working weekends remain off-peak. Frozen historical costs are unchanged.
