# Contributing

Report reproducible bugs in [Issues](https://github.com/songoao25/dsh-bottom-info-bar/issues). Include DSH and plugin versions, operating system, installation method, steps, expected behavior and actual behavior. Discuss substantial features before implementing them.

For security vulnerabilities, follow [SECURITY.md](SECURITY.md) rather than opening a public issue. Never attach credentials, sign-in files, conversation content or personal account data.

## Structure

- `src/host.js`: provider data, usage accounting and RPC.
- `src/accounting.js`: pricing table, peak/off-peak calendar, currency and account mapping shared by the host and the ledger worker.
- `src/ledger-client.js` / `src/ledger-worker.js`: the async bridge that keeps the synchronous SQLite ledger off the host main thread (issue #260).
- `src/client-bundle.js`: the info bar and plugin configuration page.
- `src/locales.js` and `src/host-locale.js`: translated copy and host presentation.
- `scripts/build.mjs`: generates the host and client bundles in `lib/`.
- `locale/`: plugin display-name and description dictionaries.
- `tests/`: behavior and packaging checks.
- `docs/INSTALL.md`: installation, updates and troubleshooting.
- `docs/UI-STYLE.md`: the settings-page style contract shared with [dsh-chatgpt-sub](https://github.com/songoao25/dsh-chatgpt-sub) (values read from the host's plugin-detail page).

The repository root is the installable package. Generated `lib/` files are committed so a repository-address installation requires no build approval. Edit source files and rebuild; do not edit generated files directly.

## Checks

```bash
npm run build
node tests/run-all.mjs
git diff --check
npm pack --dry-run
```

Use existing dependencies. Keep tests isolated from real accounts, credentials and user files. Declare host services through injection before reading them; unavailable services must not make the configuration page disappear. Keep `prepublishOnly` as the publishing hook; do not add installation lifecycle scripts such as `prepare`, `prepack` or `postinstall`.

Provider credentials belong in DSH settings or the existing local sign-in stores. Keep the info bar read-only with respect to subscription sign-in files. Stored usage records contain token counts and costs, not conversation content. Do not alter provider identifiers or historical costs while translating presentation text.

## Pull requests and releases

Use a focused branch and [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/). Describe the user-visible change, checks performed and remaining verification gaps. External contributions need maintainer review.

Release Please manages versions and release notes. Do not manually change package or manifest version fields outside the established release process. Owner PRs — release PRs included — auto-merge once the required checks pass, so the chain runs without a human step (2026-10-14: check, approval, merge and publish are all automatic, and branch protection requires no approving review). What used to be the maintainer's confirmation is now the machine guards in `tests/test-source-guards.mjs`: a normal PR cannot touch version metadata, and a release PR may only touch the four version files and must keep `package.json` and the manifest in agreement. Tags trigger npm publication. Verify the public registry, `latest` tag, downloadable archive and integrity after publication; a successful workflow alone does not establish availability.

README.md is the English entry point; README.zh-CN.md mirrors it in Chinese. Keep installation claims aligned with published packages and DSH's actual supported installation paths. Public repository files are for users and contributors; exclude private instructions, session records, account data and internal audits.

## Quota data source adapters

Every provider whose quota this plugin displays is described by one entry in
`CREDENTIAL_CATALOG` (`src/constants.js`). That table is the single source of truth: the host
derives the writable credential whitelist from it, the plugin settings page renders the
"Quota credentials" rows from it, and the tests lock it against drift. Adding or changing a
provider means changing that table plus a fetch/parse function — never adding another
credential name in a second place.

Pick the best channel in this order, and stop at the first one the provider actually documents:

1. **API-key data-plane endpoint** (read-only, same key used for inference or a subscription
   key). Cheapest for users and the most stable. Examples: Kimi For Coding, MiniMax.
2. **Official OpenAPI with AccessKey/secret** (signed, read-only). Requires the smallest
   documented RAM/IAM policy. Example: Alibaba Token Plan `GetSubscriptionStats`.
3. **Official CLI protocol** (for example exchanging an AccessKey for a short-lived console
   token, then calling the console gateway read-only API). User needs an extra permission;
   document it explicitly.
4. **Local app login or a long-lived pasted session** — ship this only when the reading stays
   valid across refreshes. Prefer a local login the official app renews, or a long-lived token
   that can mint a short-lived JWT. A session that expires in a few minutes is not enough.
   Store the value in DSH credentials, never in logs, docs, or screenshots. On expiry, keep the
   previous snapshot and ask the user to sign in again. A provider with no stable read path
   stays in the explicit "no account data" column of `docs/PROVIDER-COMPATIBILITY.md`.

Rules that are not negotiable:

- Read-only only. No provider quotas, seats, keys or balances are ever changed by this plugin.
- Credentials live in DSH's credential store (`$DSH_HOME/.credentials.yaml`, mode 0600) or in
  same-named environment variables. Plugin `settings.json` never stores secrets, and the settings
  page never echoes a stored value back.
- A missing credential, missing permission, missing subscription and an unrecognized payload are
  four different states with their own copy. Never render a fake `0%` or `0`.
- Failed refreshes keep the previous snapshot and show a degraded marker; they never clear data.
- Every new parser ships with unit tests, a sample payload, and an explicit `official` +
  `verification` value in the catalog (`live`, `third-party`, `unverified`). Docs must state the
  same verification level — do not upgrade a claim the tests cannot support.
- Region variants (China/international) get separate subscription sources so snapshots cannot
  cross-contaminate, and separate credential refs when the provider issues separate keys.

Checklist for a new adapter:

1. Add one `CREDENTIAL_CATALOG` entry (id, labelKey, mode, providers, credentials with `inline`
   flags, `official`, `verification`).
2. Add the parse function and the fetch function in `src/host.js`; register the source in
   `SUBSCRIPTION_SOURCES` / `BALANCE` / `BILLING` as appropriate.
3. Map the provider id(s) in `PROVIDER_IDENTITY` and `SUBSCRIPTION_PROVIDERS` if it is a
   subscription source.
4. Add the brand label to the client subscription/billing service-name switch.
5. Add dictionary keys in all bundled languages (`src/locales.js`).
6. Add a focused test file, register it in `tests/run-all.mjs`, and run the full suite plus
   `npm run build`.
7. Update `docs/PROVIDER-COMPATIBILITY.md` (move the provider out of the degraded row only when
   a real read-only channel exists) and, if user setup is needed, `docs/INSTALL.md`.

Update the catalog's `verification` field and the docs together whenever a real account has been
used end to end. Until then the docs say it has not.

## Repository framework status

This repository follows the personal GitHub project standard: one workflow per responsibility
(`ci`, `codeql`, `release-please`, `publish-npm`, `verify-npm-release`, `auto-merge-own`),
a seven-section README with a Chinese mirror, SemVer with tags created only by the release bot,
npm publishing through Trusted Publishing (OIDC) with no long-lived token, and a fully automatic
release chain — release PRs auto-merge, with the machine guards in `tests/test-source-guards.mjs`
standing in for the human confirmation the standard required before 2026-10-14.

Release secrets (GitHub shows no expiry through its API — read the date on the token page and
record the renewal here):

| Name | Purpose | Referenced by | Expires | Last renewed |
| --- | --- | --- | --- | --- |
| `RELEASE_PLEASE_TOKEN` | Let the release bot open release PRs, and let the tag it creates trigger publishing | `release-please.yml`, `auto-merge-own.yml` | see the GitHub token page | 2026-09-11 |

Known deviations (checked 2026-10-13):

- No `.github/ISSUE_TEMPLATE/` yet; issues stay free-form until a bug-report form is added.
- The read-back sentinel no longer repairs a stale `latest` dist-tag, because that needs
  credentials. If npm drops `latest` again (v1.20.10 did), the sentinel fails loudly and a
  maintainer runs `npm dist-tag add dsh-bottom-info-bar@<version> latest` by hand.
- Published versions once skipped numbers (`1.10.12` → `1.10.18`). That history is not rewritten;
  from here on versions increment one by one and are changed only by the release bot.

Any deviation from the standard belongs in this section with a reason and a date.

## Conduct and license

Follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Contributions are licensed under [MITNC-1.0](LICENSE).

<!-- COMMUNITY-REVIEW:START -->
## Review and contributor recognition / 审查与贡献者致谢

Thank you for helping improve this project. Substantive bug reports, reproducible tests, useful questions, design suggestions, documentation and PRs all matter; a code merge is not the only kind of contribution.

We independently review proposals against the project's engineering, security and test requirements. Reading the proposed code and rerunning its original tests alone are insufficient. We seek counterexamples and verify applicable invalid inputs, edge cases, compatibility, failure recovery, security and permissions, and performance independently. We reproduce failures and verify corrections where possible; critical changes receive a second independent review when applicable. Required unverified checks remain blockers. We record the exact revision, checks, observed results and evidence, distinguish pre-existing defects, and never claim perfection. A PR may be merged, revised, or superseded by a separate implementation. If a different implementation is chosen, we will link the relevant work and explain what was adopted and what changed; we do not promise to merge every PR. We preserve actual authorship and applicable notices for incorporated material and recognize useful findings even when the original PR is not merged.

The reviewed public credits and their evidence are in [CONTRIBUTORS.md](CONTRIBUTORS.md). If a credit is missing, inaccurate, or you prefer not to appear, please open an issue. Do not post credentials, private data, or confidential reports to request credit. Opening an issue or PR by itself is not an automatic qualification, and a credit is not a claim of commit authorship.

感谢每一位帮助项目变得更好的朋友。代码、可复现的错误报告、验证、建议、文档与有价值的问题都值得认真对待。所有 PR 都经过独立审查和真实测试；不仅阅读代码或复跑原测试，还要独立构造反例，按适用范围验证异常输入、边界、兼容性、故障恢复、安全与权限和性能，复现失败并证实修复。关键变更在适用时由另一独立审查者复审，未完成必要检查不得合并；旧缺陷另行记录，以具体版本、真实结果和证据链接为准，不声称完美。必要时我们会另行实现更可靠的方案，并说明取舍及实际验证结果。被采纳的代码保留真实作者与许可证署名，未直接合并但有实际价值的建议也可在 [贡献记录](CONTRIBUTORS.md) 获得致谢。如有遗漏、错误或希望移除公开致谢，欢迎通过 Issue 告知；请勿在公开内容中提交隐私或凭据。

<!-- COMMUNITY-REVIEW:END -->

<!-- COMMUNITY-MAINTENANCE:START -->
## Public contribution review and recognition

These rules supplement, not replace, repository-specific engineering, security, release, and test requirements.

- **People first.** When a real community member opens an issue, submits a PR, tests a fix, or asks a substantive question, thank them specifically and respond in their language where practical. Explain the actual finding, what was checked, what changed and what remains unverified. Do not use stock replies, promise a merge, imply a fix shipped without evidence, or expose personal data. Internal agent-to-agent handoffs can be terse: state evidence, owner, next action and remaining risks.
- **Independent review.** Treat external PRs as proposals, not trusted code. Inspect their exact revision and integration risks independently; reading the diff and rerunning the submitter's tests are not sufficient. Construct independent counterexamples or regressions, testing invalid inputs, boundaries, supported platform/version compatibility, failure and recovery, security/permissions and performance where relevant. Reproduce actual failure cases before confirming fixes; record the test conditions, expected and observed results, exact revision and evidence links, and explicitly mark untested areas. Critical changes require a second independent review when applicable (for example account/auth, security, payment, data migration, release or broad compatibility changes). If that review or a required check is unavailable, keep the PR unmerged and state the blocker. Record pre-existing unrelated defects separately; do not claim perfection. When a proposal is incomplete, request changes or implement a focused correction independently under the project's standards. Merge only when the change meets the quality gates. Preserve the original proposal's link; explain why a different implementation was chosen. Close a superseded report with the actual replacement PR/commit and verified outcome; do not call it fixed while merely planned.
- **Real authorship.** If submitted code or other authored material is incorporated, preserve original commit authorship where possible and any required copyright/licence notices. Use `Co-authored-by` only for actual co-authorship and with a contributor-approved GitHub-associated address (their chosen no-reply address is fine). Do not manufacture authorship or attach an email to an independent rewrite. Credit independently implemented ideas, reproductions, code review and useful findings in [CONTRIBUTORS.md](CONTRIBUTORS.md), even when the original PR is not merged.
- **Maintain the credit record.** Review substantive public contributions individually. Keep one entry per verified public GitHub account, with contribution type, public evidence link and accurate disposition; distinguish merged/adapted code from reports, suggestions, test results and research. Update the English and Chinese README avatar blocks together from the reviewed record. Never add accounts merely for opening an issue/PR, starring, forking, spam, duplicate/no-substance activity, automation, or private interactions without consent. Existing historical credits should be preserved with their original basis, not silently removed. Accept requests to correct or remove a public credit; avoid guessing a person's identity or publishing non-public contact information.
- **Evidence before release.** Follow the existing branch and release gates, test through the real entry point where available, and report exact checks rather than claiming everything passed. Do not weaken the repository's test, security, or approval rules. The public contributor acknowledgement is separate from Git commit statistics and does not change any applicable licence.

<!-- COMMUNITY-MAINTENANCE:END -->
