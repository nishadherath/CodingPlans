# Live status

Last update: 2026-12-27, for release 0.6.0 (the open work of this file), by the maintainer session (`claude-opus-5-6`).

The hub session updates this file at each handoff and at each gate. Section 6 of `AGENTS.md` gives the rules.

## Goal

This repository holds the skill `harness-dispatch`. An agent in one coding harness runs one script and sends a task to a different coding agent CLI (Claude Code, OpenAI Codex, Google Antigravity, ZCode). The script returns one JSON result. The operator set this goal on 2026-11-20.

Start with the [README](../README.md). The specification is [design/harness-dispatch-contract.md](design/harness-dispatch-contract.md).

## Current state

- **Release:** `0.6.0` on `main`, tag `v0.6.0` (2026-12-27). The tags `v0.5.0`, `v0.4.1`, `v0.4.0`, `v0.3.1` and `v0.3.0` are the releases before it. Tags with `-docs` in the name change documents only. The repository is public since 2026-11-21. The history was written again on that day, so all commit ids after the second commit are new. **Versions up to 0.4.1 have a security fault with Antigravity 1.6.4: a read run can write files.**
- **Skill:** built, reviewed, documented, and proved by live runs on four targets: Claude Code, Codex, Antigravity and ZCode. All seven harnesses load it. The install record below names the version of the installed copies.
- **Work in progress:** none. Release 0.6.0 is done ([plan](dispatch/2026-12-27-open-work.plan.json), [handoff](handoffs/2026-12-27-open-work.md), [acceptance](dispatch/2026-12-27-acceptance-open-work.md)).
- **Analysis:** [analysis/2026-12-06-project-analysis.md](analysis/2026-12-06-project-analysis.md) is the current analysis of the project. It has 15 findings and a proposed order of work. The stages are closed (see "Open work").
- **Optimization plan:** [analysis/2026-12-19-skills-and-optimization-plan.md](analysis/2026-12-19-skills-and-optimization-plan.md) names the skills that lower the cost of the work, gives a model and effort policy, and proposes the stages O0 to O6. The operator approved its stages on 2026-12-26. Results: [analysis/2026-12-26-o-stage-results.md](analysis/2026-12-26-o-stage-results.md) (baseline, prompt audit, listing cost, model and effort table). The acceptance review is [dispatch/2026-12-26-acceptance.md](dispatch/2026-12-26-acceptance.md).
- **Targets on 2026-12-27:** Claude Code 2.1.354, Codex 0.179.0, Antigravity 1.6.4 and ZCode 0.18.4. These are the versions of the proof.
- **Tests:** 378 tests. Windows 11 and Windows on GitHub: 368 pass, 0 fail, 10 skipped. Linux (Kali in WSL2, GitHub) and macOS (GitHub machines, Apple silicon and Intel): 345 pass, 0 fail, 33 skipped on each. Node 22, commit `61a8073`. The skipped tests need the other system. The workflow `.github/workflows/test.yml` runs the tests at each push to `main` and at each pull request. `npm run test:quiet` prints about 300 bytes for a passing run.

## Install record

Four skill folders serve seven harnesses. Each copy has `SKILL.md` and `scripts/hd.mjs`.

| Skill folder | Copy | Harnesses that read it | Does each harness load the skill? |
|---|---|---|---|
| `~/.claude/skills/harness-dispatch` | Version 0.6.0 | Claude Code. OpenCode reads it too. | Yes. Claude Code desktop lists the skill and used it for the test dispatches. |
| `~/.codex/skills/harness-dispatch` | Version 0.6.0 | Codex | Yes. A headless `codex exec` run read the skill and followed it. |
| `~/.gemini/config/skills/harness-dispatch` | Version 0.6.0 | Antigravity | Yes. On 2026-11-21 an `agy` session listed its skills, and the list names `harness-dispatch`. Antigravity does not read the shared folder. |
| `~/.agents/skills/harness-dispatch` (the shared folder) | Version 0.6.0 | ZCode, OpenCode, Cline, DeepSeek Harness | Yes, for each of the four. ZCode: its command-line program (version 0.17.1) lists the skill one time. OpenCode: the log of the desktop app (version 1.19.5) names the skill. Cline: a headless session (CLI 3.0.65) listed 51 skills, and `harness-dispatch` is one of them. DeepSeek Harness: the slash menu of the desktop app lists the skill under "Skills". |

Each "Yes" comes from output of the harness itself. The sources and the check commands are in [handoffs/2026-11-20-h5-skill-loading-check.md](handoffs/2026-11-20-h5-skill-loading-check.md).

History of the installs:

- 2026-11-20: the operator approved the first install. The command was `node scripts/install-skill.mjs --apply`. It wrote six folders. The install was repeated for version 0.2.2 on the same day.
- 2026-11-21: the operator decided to remove the own copies of ZCode and OpenCode, because these harnesses also read the shared folder and found the skill two times. The command was `node scripts/install-skill.mjs --uninstall --target zcode --target opencode --apply`, with the installer of version 0.2.2. Four folders remain.
- 2026-11-21: the operator approved the install of version 0.2.3. The command was `node scripts/install-skill.mjs --apply`. It replaced the copy in each of the four folders.
- 2026-12-26: the operator approved the install of version 0.3.0, after the push of tag `v0.3.0`. The command was `node scripts/install-skill.mjs --apply`. It replaced the copy in each of the four folders.
- 2026-12-26: the operator approved the install of version 0.3.1 (the narrow allow rule). The same command replaced the copy in each of the four folders again.
- 2026-12-26: the operator approved the install of version 0.4.0 (with the approval of stage P1). The same command replaced the copy in each of the four folders. `--check` said `different` before and `current` after, for each folder.
- 2026-12-26: the operator approved the install of version 0.4.1, after the push of tag `v0.4.1`. The same command replaced the copy in each of the four folders.
- 2026-12-27: the operator approved the install of version 0.5.0, after the push of tag `v0.5.0`. The same command replaced the copy in each of the four folders.
- 2026-12-27: the operator approved the install of version 0.6.0, after the push of tag `v0.6.0`. The same command replaced the copy in each of the four folders.
- 2026-12-27: the public command (`npx` with `github:nishadherath/CodingPlans#v0.6.0`) installed into a temporary home folder on Windows. The copy was identical.

The four installed copies are version 0.6.0 and were identical to release 0.6.0 (checked with `install-skill.mjs --check` on 2026-12-27, and `hd --version` prints 0.6.0). The proofs in the table are from version 0.2.2. Version 0.3.0 adds `--max-cost` and `hd usage`; no harness has loaded the new copy in a live session yet. Version 0.2.3 changes one sentence of `SKILL.md` and the version number, and the script behaves the same. After the install, ZCode still lists the skill one time, and `hd list` runs from the shared folder.

OpenCode reads the shared folder and the Claude Code folder. It thus finds the skill two times, writes one warning about the duplicate name, and uses one copy. The copies are identical.

The installed copies do not follow the repository. Run the installer again after each change to `skill/harness-dispatch/`.

This project added no allow rule for `node` to any harness. On 2026-12-27 the Antigravity settings of the operator already had two broad rules for `node`. The Claude Code CLI needs a rule before it can run the script as a caller. See [install.md](install.md).

## Proof state

All live runs were on Windows 11. The first five rows were proved again on 2026-12-27 with 22 runs on Claude Code 2.1.354, Codex 0.179.0 and Antigravity 1.6.4: [handoffs/2026-12-27-live-proofs.md](handoffs/2026-12-27-live-proofs.md). The first proof was on 2026-11-20: [handoffs/2026-11-20-h3-live-verification.md](handoffs/2026-11-20-h3-live-verification.md). The last row is from 2026-11-20 and 2026-11-21.

Release 0.6.0 used 30 live runs. The last five used the final build with the watchdog: `prove.mjs` for Antigravity (3 runs), and one read run each for Codex and ZCode. All passed ([record](handoffs/2026-12-27-prove.md#live-runs-with-the-final-build)). Claude Code passed `prove.mjs` on the same day, before the watchdog was joined. It has had no live run with the final build.

ZCode is not in the table. For it, dispatch, `--resume`, `--access write` and enforced read access are proved ([record](handoffs/2026-12-27-zcode-and-antigravity.md)). It has no `--schema`.

| Item | Claude Code | Codex | Antigravity |
|---|---|---|---|
| Dispatch through `hd run` | Proved | Proved | Proved |
| `--resume` | Proved | Proved | Proved |
| `--schema` | Proved | Proved | Proved |
| `--access write` | Proved | Proved | Proved |
| Read access is enforced (a forced write wrote no file) | Proved. Only the tools on the allow list are present. | Proved for files, shell and the web tool. | Proved with the deny rules of 0.5.0. The mapping of 0.4.1 failed. |
| Test dispatch through an **installed** copy of the skill | Proved (version 0.2.2, `claude-haiku-5-5`) | Proved (version 0.2.1, `gpt-5.6-luna`) | Proved (version 0.2.1, default model) |

In each test dispatch through an installed copy, the target read two files and gave the exact three lines that the repository holds. No file changed.

Callers:

| Caller | State |
|---|---|
| Claude Code desktop | Proved. All hub dispatches came from it. |
| Claude Code CLI | Proved. It needs an allow rule for the path of the script. |
| Antigravity | Proved. It needs the allow rule `command(node)`, which covers each Node program. |
| Codex Desktop and CLI | Works when a person approves the launcher command. The operator tested this by hand. |
| Codex, headless `codex exec` | `hd list` and `hd doctor` run. Codex refused `hd run`, because nobody could approve it (hub test). |
| ZCode, OpenCode, Cline, DeepSeek Harness | Not tested as callers. The install record shows if each one loads the skill. |

## Known limits

The user document for these limits is [safety.md](safety.md).

- Antigravity, Claude Code and ZCode read runs keep the web search. Codex read runs keep the image generation tool.
- Antigravity starts the MCP servers of a plugin in the working folder, also in a read run. Do not use a folder that you do not trust. A read run can read the resources of your MCP servers.
- Claude Code in write mode refuses each shell command that needs approval.
- Codex as the caller runs the launcher outside the Codex sandbox, after approval.
- Live runs were made on Windows 11 only. The test suite passes on Linux and macOS too, with fake targets.
- A helper process of a target can keep running in some cases. [safety.md](safety.md#helpers-that-can-stay) names each case, its status (intended or open) and its reason. The field `helper_may_run` of the result says when `hd` cannot confirm the stop.
- The Codex CLI must be recent. Version 0.154.0 was rejected by the service. The skill selects the newest `codex` program that it finds.
- OpenCode finds the skill in two folders and writes one warning about the duplicate name.
- The default installer run skips the shared folder when `~/.agents` does not exist. The skip line names the command that installs there.
- The public repository was replaced on 2026-11-21 by a new one that holds only the clean history. A clone from before that day holds the old data and cannot merge with the new history. See [handoffs/2026-11-21-h7-public-repository-check.md](handoffs/2026-11-21-h7-public-repository-check.md).
- The live proofs are for the target versions of 2026-12-27. `hd doctor` says when the installed version is another one. `scripts/prove.mjs` repeats the proof for file writes.
- Two rare cases of the watchdog on Windows stay by decision: a program that gets the process id of a listed child within one second ([safety.md](safety.md#a-program-that-can-be-stopped-by-mistake)), and a busy machine that makes `helper_may_run` `true` without need.
- ZCode: no option for the model, the prompt is on the command line, write access can write outside the working folder, and refused calls are not reported.
- Four small limits from the acceptance of 0.5.0 stay by decision ([report](dispatch/2026-12-27-acceptance-limits.md)). F13: a target that ends by itself during the stop is a `timeout`, and the message says that the log can have the answer. F14: Codex cannot switch off an MCP server with a dot in its name, so the read run does not start. F15: a local and a domain account with one name share a log folder name. F17 (POSIX): a stop signal in the wait for output can reach a new owner of the process group id, after all ids were used one time.

## Open work

Release 0.6.0 closed the earlier list. The table below the open items says how each item ended.

| Open item | Needs |
|---|---|
| One live run of Claude Code with the final build of 0.6.0 (`prove.mjs --live --to claude`, 3 runs) | The operator: approval of the runs |
| Live proofs on macOS and Linux | A machine with a signed-in account for each target. `scripts/prove.mjs` makes the runs. |
| Antigravity settings of the operator: the broad rules `command(node)` and `command(regex:node .*)` are there. A rule for the path of the installed script is safer. | The operator: it changes permission settings |
| GitHub private vulnerability reporting is off. `SECURITY.md` names it as the way to report. | The operator: a setting of the repository |
| `ask` rules in `.claude/settings.json` for `prove.mjs --live` and `harness-dispatch-install`. The rules for the legacy tool have no use now. | The operator: it changes permission rules |

| Closed item | How |
|---|---|
| Decision A, the audience | Other people too (operator, 2026-12-27). Install with `npx` from a tag, `CONTRIBUTING.md`, `SECURITY.md`. No `npm publish`. |
| Decision B, the legacy tool | On the branch `legacy-cline-providers`, not on `main` (operator, 2026-12-27). Its repair is not planned. |
| Decision C, live checks that repeat | Option 2: `scripts/prove.mjs`. The operator approves each use. |
| Decision D, allow rules for `node` | The operator approved a narrow rule for Antigravity. The broad rules were already there, so a narrow one changes nothing until they go. See the open item. |
| Stage P2, workflow and POSIX | Done in 0.5.0 |
| Stage P3, a proof that does not decay | Done: `prove.mjs`, `proof` in `hd doctor`, the depth guard seen live in three targets |
| Stage P4, the product shape | Done with decision B |
| Stage P5 | ZCode is a target. Cline is not (operator). OpenCode has no headless command on this machine. `--env` limits the environment. Antigravity takes the prompt on stdin. A job mode is not planned: `--out` with a background shell does the same, and a job mode changes principle 1 of the contract. Warm sessions are not planned. |
| Antigravity and MCP resources | Tested: a read run can read them, and no rule stops it. A documented limit. |
| Windows: helpers of a native target when a caller stops `hd` | Corrected with a watchdog process. The cases that stay are in [safety.md](safety.md#helpers-that-can-stay). |
| Decision G: switch off the connectors that no stage uses, for this folder | Decided. It is an action of the operator in the app (`/mcp`), not work of this project. |
| Prompt audit findings A6, A8, A9, A10 | Decided by the operator on 2026-12-26 |

## Gates that always need the operator

A live dispatch or live test, an installer run with `--apply`, a run of `prove.mjs --live`, `git push`, a release, and each message to an external party.

## History

| Stage | Result | Record |
|---|---|---|
| 0. Assessment | Five defects that stopped the legacy tool, and a staged plan | [analysis/2026-11-20-project-assessment.md](analysis/2026-11-20-project-assessment.md) |
| 0. Contract | Version 1 specification of the skill | [design/harness-dispatch-contract.md](design/harness-dispatch-contract.md) |
| H1. Build | Engine, three adapters, CLI, bundle, skill file, installer | [handoffs/2026-11-20-h1-result.md](handoffs/2026-11-20-h1-result.md) |
| H2. Acceptance | Accepted with listed defects. 13 defects found in two reviews, 11 corrected. D6 and D7 (POSIX) are open. | [handoffs/2026-11-20-h2-result.md](handoffs/2026-11-20-h2-result.md), [handoffs/2026-11-20-h2-result-part2.md](handoffs/2026-11-20-h2-result-part2.md) |
| H3. Live verification | The first read mappings were not enforced on any target. All three were corrected and proved. | [handoffs/2026-11-20-h3-live-verification.md](handoffs/2026-11-20-h3-live-verification.md) |
| H4. Documentation and tidy | The user documents, the link test, release `0.2.0` | [handoffs/2026-11-20-h4-docs-and-tidy.md](handoffs/2026-11-20-h4-docs-and-tidy.md) |
| Install | Six harness folders, release `0.2.1` | This file |
| Codex as the caller | The operator's rule in `SKILL.md`, release `0.2.2` | [CHANGELOG](../CHANGELOG.md) |
| H5. Skill loading check | All five harnesses load the skill: ZCode, Antigravity, Cline, OpenCode and DeepSeek Harness. Each proof is output of the harness itself. One wrong prompt was sent to OpenCode and stopped. | [handoffs/2026-11-20-h5-skill-loading-check.md](handoffs/2026-11-20-h5-skill-loading-check.md) |
| H6. Shared skill folder | The installer has four folders for seven harnesses. The own copies of ZCode and OpenCode are removed. Cline and DeepSeek Harness are installer ids. Release `0.2.3`. | [handoffs/2026-11-21-h6-installer-shared-folder.md](handoffs/2026-11-21-h6-installer-shared-folder.md) |
| H7. Check of the public repository | No credential and no e-mail address was public. The operator decided 15 items. Three private items were removed with a history rewrite: 65 commits became 63. The licence line names the operator. | [handoffs/2026-11-21-h7-public-repository-check.md](handoffs/2026-11-21-h7-public-repository-check.md) |
| Analysis, 2026-12-06 | 15 findings, four decisions for the operator, six proposed stages. It supersedes the first assessment. The operator set the role of the maintainer session. No source code changed. The cost of this session is not measured here. | [analysis/2026-12-06-project-analysis.md](analysis/2026-12-06-project-analysis.md) |
| Skills and optimization plan, 2026-12-19 | The skills that help, what each does, a model and effort policy, and 7 stages (O0 to O6) with 4 decisions for the operator. A test run puts 14,642 bytes into the context with the default reporter and 208 bytes with the `dot` reporter. No source code changed. | [analysis/2026-12-19-skills-and-optimization-plan.md](analysis/2026-12-19-skills-and-optimization-plan.md) |
| Optimization stages O0 to O6, 2026-12-26 | Four pieces by the dispatch plan, merged with `--no-ff`. P2: `--max-cost` and the use record, proved by a live Haiku 5.5 run (the cap stopped the run at 0.0059598 USD). P1: quiet tests, `ask` rules, line-ending hook. P3: baseline (99.62 USD over the project's sessions, the hub 71 percent), prompt audit, listing cost, model table. P4: acceptance by Opus 5.6 at `high`, "accept with changes"; the findings F1 to F11 are fixed or listed. Version 0.3.0, tag `v0.3.0`. | [dispatch/2026-12-26-optimization.plan.json](dispatch/2026-12-26-optimization.plan.json), [handoffs/2026-12-26-o-stages.md](handoffs/2026-12-26-o-stages.md) |
| Decisions of the operator, 2026-12-26, release 0.3.1 | Applied: findings A1, A2, A4, A5 in `AGENTS.md`. The advice for Claude Code CLI is now a rule for the script path, tested with headless runs. Live proof: the cap stops write mode and a resumed run. Decision G (switch off unused connectors) is the operator's action in the app: `/mcp`, then measure with `/context`. | [CHANGELOG.md](../CHANGELOG.md) |
| Release 0.4.0, 2026-12-26 | Stage P1 and `cache_write_tokens` by the dispatch plan (pieces Q1 source, Q2 skill and installer, Q3 acceptance by Opus 5.6 at `high`). Probe retry and the state `slow`, logs in a folder for each user with a cleanup, `usage.cache_write_tokens`, `install-skill.mjs --check`, a version test, honest depth-guard text, stale statements corrected. The acceptance found that the log cleanup used another folder than the writer (fixed, with a test). The operator also removed the UI/UX sentence of `AGENTS.md`. | [dispatch/2026-12-26-p1-f2.plan.json](dispatch/2026-12-26-p1-f2.plan.json), [handoffs/2026-12-26-p1-f2.md](handoffs/2026-12-26-p1-f2.md), [CHANGELOG.md](../CHANGELOG.md) |
| Release 0.4.1, 2026-12-26 | The seven open items of 0.4.0 by the dispatch plan (S1 `doctor`, logs, `--check` and tests; S2 the process stop, POSIX signals and the race; S3 acceptance by `claude-fable-5-2` at `xhigh`). One live run proved the cost cap after file changes. D6 and D7 are corrected and proved on Linux. The race hid a product fault: `hd` could end before `taskkill`. A second fault was found after the acceptance: `taskkill` can fail on a very loaded machine, so a second way to stop the tree was added and reviewed by `claude-fable-5-2`. | [dispatch/2026-12-26-open-items.plan.json](dispatch/2026-12-26-open-items.plan.json), [handoffs/2026-12-26-open-items.md](handoffs/2026-12-26-open-items.md), [CHANGELOG.md](../CHANGELOG.md) |
| Release 0.5.0, 2026-12-27 | The test gaps and known limits of 0.4.1 by the dispatch plan (P1 the stop on Windows and `helper_may_run`; P2 log folder names, installer, GitHub workflow; P3 live proofs and the read mappings; P4 acceptance by `claude-fable-5-2` at `high`). P3 found the security fault of 0.4.1 with Antigravity 1.6.4. The acceptance gave 17 findings (0 high, 2 medium, 15 low): 13 are corrected, and F13, F14, F15 and F17 stay as limits with a message, a check or a text. It also reviewed the three parts of the old review gap. 22 live runs in total. The last six were made with the final build, one of them with the installed copy, and prove all three targets. macOS passes for the first time. |
| Release 0.6.0, 2026-12-27 | The open work by the dispatch plan (W the watchdog; C `prove.mjs`, `proof` and `--env`; Z the target ZCode and the Antigravity prompt on stdin; L the move of the legacy tool and the documents for other people; A acceptance by `claude-fable-5-2` at `xhigh`). The acceptance gave 13 findings (0 high, 3 medium, 10 low). Corrected: F2, F3, F5 to F11 and F13. F1 is closed for Codex, Antigravity and ZCode. F4 stays as a documented limit. F12 is with the operator. | [acceptance](dispatch/2026-12-27-acceptance-open-work.md) |

## Measured cost

API list price, `session-dispatch` price table `2026-11-20`, measured with `session-cost.mjs` on each session transcript. The operator uses a subscription plan, so the figures show relative cost and not an invoice.

| Session | Model | Calls | USD |
|---|---|---|---|
| H1 build and corrections | `claude-sonnet-5-5` | 160 | 8.57 |
| H2 acceptance and review | `claude-opus-5-5` | 83 | 6.99 |
| H4 documentation and tidy | `claude-sonnet-5-5` | 49 | 1.66 |
| H5 skill loading check (sub-agent) | `claude-sonnet-5-5` | 61 | 1.18 |
| H6 installer and documents (sub-agent) | `claude-sonnet-5-5` | 39 | 1.03 |
| H7 scan of the public repository (sub-agent) | `claude-sonnet-5-5` | 70 | 2.51 |
| Hub, to this update | `claude-fable-5-2` | 289 | 64.02 |

Total: 85.96 USD. The hub is 74 percent. Desktop control used 32 hub calls and about 5.8 USD. The wait for the operator's approval of the live checks was longer than the cache lifetime of 1 hour, so the hub wrote its whole context to the cache again one time (about 3 USD). Every live run and every outward step (install, merge, push) had to be in the hub session, and that session has the largest context. A new project must start a new hub session after the design stage to lower this share.

Release 0.6.0, same method, the price table in force on 2026-12-27: L `claude-sonnet-5-6` 3.75 USD (67 calls), C `claude-opus-5-6` 5.03 (33), Z `claude-opus-5-6` 10.09 (84), W `claude-opus-5-6` 10.44 (84), A `claude-fable-5-2` 28.87 (167). Total of the five pieces: 58.17 USD. The hub session is not in this figure. The acceptance is half of it.

The dispatched test tasks used the quota of the target plans. Claude Code reported 0.0065 USD for its test task.
