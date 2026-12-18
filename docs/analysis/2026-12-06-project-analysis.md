# harness-dispatch: project analysis

Back to the [README](../../README.md). Live status: [STATUS.md](../STATUS.md). A second plan, for the cost of the work and the skills that help, is in [2026-12-19-skills-and-optimization-plan.md](2026-12-19-skills-and-optimization-plan.md).

| Item | Value |
|---|---|
| Date | 2026-12-06 |
| Analysed commit | `221d432` on `main`, release `0.2.3` |
| Analyst | Claude Fable 5.2 (`claude-fable-5-2`), in the role of product manager, chief architect, lead developer and primary maintainer (`AGENTS.md`, section 8) |
| Supersedes | [2026-11-20-project-assessment.md](2026-11-20-project-assessment.md), for the five topics of this document. That document stays as the record of the legacy defects D1 to D27. |
| Read in full | `src/dispatch/` (all files), `src/util/exec.mjs`, `src/detect/cli.mjs`, both scripts, `SKILL.md`, the contract, `STATUS.md`, the changelog, the first assessment, the H2 and H3 records, `safety.md`, `development.md` |
| Read in part | The other handoff records, the other user documents, the tests (structure and counts), the legacy modules |
| Commands | Free commands only. Section 7 lists them. |
| Not done | No live dispatch, no installer run, no push, no change to source code. No test on POSIX. No test on Node 22. |

Confidence labels:

- **Confirmed**: I ran a command on 2026-12-06 and saw the result.
- **By reading**: the code or a record shows it. I did not run it.
- **Not verified**: a risk that I could not test without a gate.

## 1. Summary

**Why the project exists.** Each coding harness reaches only the models and the plan quota of its own vendor. The operator holds several subscriptions on one machine. Without this skill, a person copies a task from one tool to the next. With it, the agent in front of the operator sends the task and reads one small JSON answer.

**What I found.**

1. The product works on the operator's machine. The tests pass, the bundles are current, and the four installed copies are identical to the repository (Confirmed).
2. The engineering is strong for the size: one specification, pure adapters, effects that tests replace, real captured fixtures, and a read mode that fails closed.
3. The largest risk is not in this code. It is in three vendor programs that change each week. Read access is a deny list on each target, and the proof is for one version of each program. Nothing proves it again.
4. That risk is present now. Antigravity changed from 1.5.13 to 1.5.23 on 2026-12-04. Two dispatches to Antigravity ran after the change. The read mapping was not proved again (Confirmed for the facts. Not verified: if the mapping still holds).
5. I found one new defect with a command: a slow start of a target makes `hd list` and `hd doctor` report "not startable" (finding F3).
6. The proof is for one platform: Windows 11 and Node 26. There is no continuous integration.
7. The repository holds two products. The second one, the legacy tool, cannot do its main function by the records, and it is larger than half of the product.

**What I propose.** First four decisions by the operator. Then small corrections that need no quota. Then continuous integration. Then a proof that does not decay. Then the product shape. Then new functions. Section 6 gives the reasons for this order.

## 2. Deliverables

| # | Deliverable | Location | State on 2026-12-06 |
|---|---|---|---|
| 1 | The skill file: instructions for the calling agent | `skill/harness-dispatch/SKILL.md` (120 lines; the contract limit is 120) | Shipped and installed |
| 2 | The skill script: one file, no dependencies | `skill/harness-dispatch/scripts/hd.mjs` (generated, 2,308 lines) | Shipped and installed. Current against the sources (Confirmed). |
| 3 | The dispatch engine and three adapters (Claude Code, Codex, Antigravity) | `src/dispatch/` (1,644 lines), with `src/util/exec.mjs` and two functions of `src/detect/cli.mjs` | Complete for version 1 of the contract |
| 4 | The command `hd`: `run`, `list`, `doctor`, `models` | `bin/harness-dispatch.mjs`, `src/dispatch/cli.mjs` | Works |
| 5 | The installer: dry run by default, marker file, uninstall | `scripts/install-skill.mjs` | Works. Four folders serve seven harnesses. |
| 6 | The bundler, with a `--check` mode | `scripts/build-dist.mjs` | Works |
| 7 | The tests: 198 tests and 24 fixture files, most from real runs | `test/` | 190 pass, 0 fail, 8 skipped (Confirmed) |
| 8 | The specification | `docs/design/harness-dispatch-contract.md` | Correct in its mappings. Three stale statements (finding F12). |
| 9 | The user documents and the changelog | `README.md`, `docs/*.md`, `CHANGELOG.md` | Complete. A link test guards them. |
| 10 | The project records | `docs/STATUS.md`, `docs/handoffs/` (10 files), `docs/analysis/` | Complete to 2026-11-21 |
| 11 | The agent configuration | `AGENTS.md`, `CLAUDE.md` | Current. It records the role since 2026-12-06. |
| 12 | The legacy tool `coding-plans` | `src/check`, `src/detect`, `src/fix`, `src/plans.mjs`, `src/setup.mjs`, `bin/coding-plans.mjs`, `dist/` | It starts. By the records, `fix` cannot repair a clean Windows machine. Deferred. |

Things that the project does not deliver: an npm package (the package is `private`), a release archive, continuous integration, and a proof on macOS or Linux.

## 3. How it works

### 3.1 One dispatch, step by step

The calling agent runs `node <skill folder>/scripts/hd.mjs run --to <target> ...`. Then:

1. `cli.mjs` parses the arguments. A bad argument gives exit code 2 and one JSON object.
2. The depth guard (`guard.mjs`) reads `HARNESS_DISPATCH_DEPTH`. At the maximum (default 1) the run stops with exit code 4. This check comes before the read of `stdin`, so a loop cannot wait for input.
3. `cli.mjs` reads the prompt (flag, file or `stdin`) and the schema file. `request.mjs` applies the defaults: access `read`, time limit 600 seconds, 20,000 characters of answer.
4. `resolve.mjs` finds the program of the target as an absolute path. An override variable wins. For Codex it collects all copies, asks each for its version, and takes the highest.
5. The adapter can make one call that uses no model (`prepare`). Codex in read mode lists its MCP servers here. If the list fails, the run does not start.
6. The adapter builds the argument list (`buildInvocation`). This function is pure.
7. `exec.mjs` starts the program with no shell, with the depth plus 1 in the environment. At the time limit it stops the full process tree.
8. `index.mjs` writes the raw output and the exit code of the target to a log file in the temporary folder.
9. The adapter reads the output (`parseOutput`, pure) and classifies a failure: `usage-limit`, `not-authenticated`, `permission-denied`, `bad-output` or `target-error`.
10. `envelope.mjs` builds the result. One builder makes each result, so a failure has the same fields as a success. E-mail addresses and tokens are removed from error text.
11. `hd` prints one JSON line on `stdout` and sets the exit code (0 to 4).

### 3.2 What access means: the flags for each target

| Target | Read (default) | Write |
|---|---|---|
| Claude Code | `--permission-mode manual --restricted --strict-mcp-config`, and `--disallowedTools Edit Write NotebookEdit` | `--permission-mode acceptEdits` |
| Codex | `sandbox_mode="read-only"`, `approval_policy="never"`, 7 features off, each listed MCP server off | `sandbox_mode="workspace-write"`, `approval_policy="never"` |
| Antigravity | `--mode plan`, and a session deny rule for `command(*)` | `--mode accept-edits` |

Live runs disproved the first mapping of each target on 2026-11-20. The present mappings come from that evidence. No bypass flag is passed in any mode.

### 3.3 Build, install and test

- The sources are plain ESM with no dependency. The bundler makes one file from them. `npm run check:bundles` fails when the committed file differs from the sources.
- The installer copies the skill folder into four skill folders. It changes nothing without `--apply`. It replaces or removes only a folder that has its marker file.
- The tests call no model. They inject a replacement for the process start, and they give captured output to the parsers.
- The installed copies do not follow the repository. The operator runs the installer after each release.

### 3.4 How the work is organised

One hub session keeps `docs/STATUS.md`, runs each gated step and starts the work sessions. Each stage has a handoff file with the model, the effort and a cost projection. Six actions always need the operator: a live run, an install, a real `fix`, a push, a release, and a message to an external party.

## 4. Assessment

### 4.1 Strengths

| Strength | Evidence |
|---|---|
| The idea has a clear economic reason, and the answer keeps the caller's context small. | One JSON object. The steps of the target stay in the log file. |
| Safety claims come from tests, not from flag names. | The H3 record: three mappings that looked correct were disproved and replaced. |
| The read mode of Codex fails closed. | `codex.mjs`: no server list, no run. `buildInvocation` refuses a read run without the list. |
| The design is easy to extend and to test. | An adapter is one file with two pure functions. All effects go through `deps`. |
| The parsers were written against real output. | 24 fixture files. The names say which ones are synthetic. |
| The failure paths are complete. | Each path prints one JSON line. Eleven error codes map to five exit codes. |
| The documents say where the proof ends. | `safety.md` and `STATUS.md` list each limit. |
| The lesson of the first product was kept. | Absolute path, no shell, tree kill. Relative `PATH` entries are ignored. |

### 4.2 Findings

Severity: **high** (can make a main claim false), **medium** (can mislead a user or an agent, or blocks growth), **low**.

| ID | Severity | Finding | Evidence | Confidence |
|---|---|---|---|---|
| F1 | High | **Read access is a deny list on each target, and the proof is for one version.** A new tool or feature of a vendor arrives enabled. Codex: 205 feature flags, 68 enabled, and the read mapping switches off 7. Claude Code: three tool names are denied, but the program has an allow list (`--tools`). Antigravity: the deny rule covers shell commands only. Known open paths: the Codex web tool; the Antigravity MCP and browser tools. | `codex features list`; `claude --help`; `agy --help`; contract section 7 | Confirmed for the counts and flags. Not verified: that a present hole exists. |
| F2 | High | **Nothing proves the mappings again.** There is no live test for the dispatch skill. Each proof was a manual run by the hub. Antigravity is now 1.5.23, and the proof is for 1.5.13. Claude Code (2.1.316) and Codex (0.167.0-alpha.4.1) are unchanged. | `hd list`; file date of `agy.exe` (2026-12-04 09:45); two dispatch logs after it (09:52, 09:56); `development.md` | Confirmed |
| F3 | Medium | **A slow start gives a false "not startable".** The version probe has a limit of 20 seconds. A first start of `agy --version` took 52 seconds. `hd list` then gave `startable: false` and no version. In that state `hd doctor` gives exit code 3, and `SKILL.md` tells the agent to run `doctor` before the first dispatch. Later starts took 4 to 5 seconds, and `doctor` was correct. For Codex, a slow copy is skipped in the version comparison, so an older copy can win. | Timed runs; `resolve.mjs:277-282`, `:249-256` | Confirmed for Antigravity. By reading for Codex. The cause of the slow start is not known. |
| F4 | Medium | **The time limit of the caller's shell tool is not in the instructions.** The default limit of `hd` is 600 seconds. The shell tool of Claude Code in this session has a default of 120 seconds and a maximum of 600. When the caller stops `hd` on Windows, the target stops too. The work is lost, the quota is used, and no session id comes back. A test task ("Reply OK") took 54 seconds on Antigravity. | No match for a caller limit in `SKILL.md` or `docs/`; H2 record (stop test, measured duration) | By reading |
| F5 | Medium | **One platform, no continuous integration.** All tests and live runs were on Windows 11 with Node 26.7.0. `package.json` promises Node 22: not tested. Two POSIX defects are open: a stopped `hd` leaves the target running (H2 D6), and the log folder is shared between users (H2 D7). The public repository has no workflow. | `node --version`; no `.github` folder; H2 record | Confirmed, and By reading for D6 and D7 |
| F6 | Medium | **The depth guard stops an accident, not an intention.** It is one environment variable. The calling agent writes the command, so it can change the variable. The guard works only if the shell tool of the target passes the environment on. No live run shows a refused second dispatch from inside a target. `safety.md` says that the skill "never" lets a dispatched agent dispatch again. That is too strong. | `guard.mjs`; no such run in the handoff records | By reading |
| F7 | Low | **The target gets the full environment of the caller.** This includes the variables that the calling harness sets for its own session, and each API key in the environment. A program of a different vendor then holds them. The effect on the sign-in state or the mode of a target is not tested. | `index.mjs:129` (`withDepth(deps.env)`); contract section 8, rule 6 | By reading |
| F8 | Low | **Log files stay for ever and can hold private code.** `hd` does not delete them. The file mode 0600 has no effect on Windows. Today the folder holds 8 files, 229 KB. | Listing of the temporary folder; `index.mjs:56-68` | Confirmed |
| F9 | Medium | **Two products in one repository.** The legacy tool is 1,234 lines of source, 231 lines of command, and 2,101 generated lines in `dist/`. The dispatch engine is 1,644 lines. By the records the legacy `fix` cannot repair a clean Windows machine, and 25 of its 27 defects are open. Each session pays to carry it. The repository is named `CodingPlans`, the package `harness-dispatch`, and the package still installs a command `coding-plans`. | `wc -l`; first assessment; changelog 0.2.0 | Confirmed for sizes. By the records for the defects. |
| F10 | Medium | **The audience is not decided.** The repository is public with an Apache-2.0 licence. The package is `private`. The install needs a clone. The proof is for one machine. These facts fit "a tool for the operator". They do not fit "a product for other people". | `package.json`; `README.md` | Confirmed |
| F11 | Medium | **The cheapest models are not targets, and no data shows a saving.** One stated use is "a task on a cheaper model". The three targets are the three large vendors. The harnesses with low-cost models (ZCode, DeepSeek Harness, OpenCode, Cline) are callers only. `hd` keeps no record of use, so nobody can measure what dispatch saves. The log folder shows 8 runs, all to Antigravity. That is not a full record, because the system can clean the temporary folder. | `harnesses/index.mjs`; log listing | Confirmed |
| F12 | Low | **Stale statements in the specification and the records.** The contract says "Implementation not started". Its section 13 says that field names "come from memory". Section 7.2 says two opposite things about Codex success events. The H3 record says `in-progress`. `STATUS.md` was last updated on 2026-11-21. The version number is in two files, and no test compares them. `SKILL.md` is at its limit of 120 lines, so each new rule needs a removal. | `grep` on the files | Confirmed |
| F13 | Low | **The documented allow rules are broad.** `Bash(node:*)` and `command(node)` let an agent run each Node script with no prompt. A rule that names the script path is safer. I did not test if each rule grammar accepts a path. | `docs/install.md:89-90` | By reading |
| F14 | Low | **Four of seven callers never ran the script.** ZCode, OpenCode, Cline and DeepSeek Harness list the skill. No record shows a dispatch from them. Codex needs a person to approve each launch. Antigravity and the Claude Code CLI need an allow rule that is not set. Only Claude Code desktop is an unattended caller today. | `STATUS.md` | By the records |
| F15 | Low | **The Antigravity prompt is a command-line argument.** The limit is 24,000 characters. Other local users can read a command line. The `stream-json` input mode of `agy` removes both problems. | `antigravity.mjs:64`; `agy --help` | By reading |

Process finding: the hub session was 74 percent of the measured cost of 85.96 USD (`STATUS.md`). The cause is in the record: each gated step and each live run had to be in the session with the largest context. Proposal P3 removes most of the live-run turns from the hub, because a script makes the runs.

### 4.3 Judgement

| Area | Judgement |
|---|---|
| Idea and economic reason | Good. It gives more value as the operator holds more subscriptions. |
| Architecture | Very good. Small, pure where it matters, one place for each rule. |
| Code quality | Good. Comments give reasons and evidence. Some duplication with the legacy modules. |
| Tests | Good for logic. No automatic proof of the safety mappings (F2). One platform (F5). |
| Safety | Honest and careful, but the main claim decays with each vendor update (F1). |
| Documents | Good and consistent. Small stale parts (F12). |
| Operations | Weak: no continuous integration, manual proofs, a costly hub. |
| Product clarity | Weak: two products, an undecided audience, no data on use (F9, F10, F11). |

In one sentence: the product is correct today on one machine, and its next failure will come from a vendor update that nobody sees, not from its own code.

## 5. Status

| Item | State on 2026-12-06 | Source |
|---|---|---|
| Release | `0.2.3`. `main` is at `221d432` and equals the local record of `origin/main`. I did not fetch. | `git rev-parse` |
| Working tree before this analysis | Clean | `git status` |
| Tests | 198 tests: 190 pass, 0 fail, 8 skipped. 38 seconds. Windows 11, Node 26.7.0. | `npm test` |
| Bundles | Current | `npm run check:bundles` |
| Installed copies | Four folders. `SKILL.md` and `hd.mjs` are identical to the repository in each. | `cmp` |
| Claude Code target | 2.1.316, found on `PATH`. The same version as the proof. | `hd list` |
| Codex target | 0.167.0-alpha.4.1, the Codex Desktop copy. The same version as the proof. | `hd list` |
| Antigravity target | **1.5.23. The proof is for 1.5.13.** | `agy --version` |
| Live proofs | All from 2026-11-20 and 2026-11-21. None repeated since. | `STATUS.md` |
| Use since the last record | 8 dispatch logs: 6 on 2026-11-29, 2 on 2026-12-04. All to Antigravity. Seven ended with exit code 0. | Log folder |
| Work in progress | None | `STATUS.md` |
| Approved work | None. Each proposal of section 6 waits for the operator. | `STATUS.md` |
| Open defects | F1 to F15 of this document. H2 D6 and D7 (POSIX). The legacy defects (deferred). | This document |

## 6. Proposed improvements and their order

### 6.1 The rule for the order

1. Decisions first. They cost nothing, and they change the size of all later work.
2. Then work that needs no gate and no quota, and that removes a way to reach a wrong conclusion.
3. Then work that widens the proof at no running cost.
4. Then the work with the highest value, which needs quota and a decision: a proof that does not decay.
5. Then the product shape. Then new functions, because each new target needs the proof method of step 4.

I give no price here. `AGENTS.md` section 4 forbids a price from memory. The `session-dispatch` skill computes each price at the handoff of an approved stage. Size: S is fewer than 30 turns, M is 30 to 80, L is more than 80. These sizes are estimates with no measurement.

### 6.2 Stage P0: four decisions by the operator

**Decision A: the audience.**

| Option | Advantages | Disadvantages | Blast radius |
|---|---|---|---|
| 1. A tool for the operator's machines | Least work. The present proof is sufficient after P3. | The public repository promises more than it gives. | None |
| 2. A product for other people | More users find more defects. The idea is useful to each person with two subscriptions. | Needs POSIX proof, a simple install, and support. A safety claim that decays becomes a liability. | Public expectations |

Recommendation: option 1 now, and decide again after P3. Reason: do not publish a safety claim before a method exists to keep it true.

**Decision B: the legacy tool.**

| Option | Advantages | Disadvantages | Blast radius |
|---|---|---|---|
| 1. Keep it as it is, deferred | No work | Each session carries about 3,500 lines of a tool that does not do its main function. The product identity stays unclear. | None |
| 2. Move it out of `main`: keep it on a branch, move the two shared modules into `src/dispatch/`, remove `dist/` | One product. Less context cost. A smaller package. | The command `coding-plans` leaves `main`. `AGENTS.md` must change ("do not remove its modules"). | Reversible from the branch |
| 3. Repair it (the plan of the first assessment) | The tool becomes useful | Much work for a problem that belongs to Cline. No user asks for it. | Six stages of work |

Recommendation: option 2. Reason: the value is in the diagnosis, and the record keeps the diagnosis. Confidence: medium, because only the operator knows if the tool is still in use.

**Decision C: live checks that repeat.**

| Option | Advantages | Disadvantages | Blast radius |
|---|---|---|---|
| 1. None | No quota | The proof ages (F1, F2). It has aged for Antigravity now. | A read dispatch can write, and nobody knows |
| 2. A scripted check, approved by the operator each time a target version changes | The claim stays true. Small quota: short prompts on the lowest-cost model. | One approval for each vendor update | A scratch folder, and plan quota |
| 3. A standing approval for that script only | No wait | A gate of `AGENTS.md` becomes weaker | The same |

Recommendation: option 2. Consider option 3 after two clean runs.

**Decision D: allow rules for `node`** (an open item of `STATUS.md`).

| Option | Advantages | Disadvantages | Blast radius |
|---|---|---|---|
| 1. No rule | No new permission | Antigravity and the Claude Code CLI cannot call `hd` with no person present | None |
| 2. The broad rules that the documents give | Works now | The agent can run each Node script with no prompt (F13) | The permission settings of two harnesses |
| 3. A rule that names the script path | Least permission | Needs one test of each rule grammar | The same settings, smaller |

Recommendation: option 3 if the grammar accepts it. If not, option 1.

**One urgent gated action.** Prove the read mapping of Antigravity 1.5.23 again: one forced write prompt and one read question in a scratch folder. Reason: the program changed, and it is the only target in recent use. This is a live run. It needs the operator's approval.

### 6.3 Stage P1: small corrections, no quota, no gate (size S to M)

| # | Work | Finding | Oracle |
|---|---|---|---|
| 1 | Version probe: a longer limit and one more try. Report "slow" as a state that is not "not startable". | F3 | A unit test with a replacement `exec` that answers late |
| 2 | `SKILL.md` and `usage.md`: tell the agent to set the limit of its shell tool above `--timeout`, and to use `--out`. Remove one line to stay at 120. | F4 | The skill test (line limit) and a text check |
| 3 | Logs: delete log files older than a set number of days at each run. Use a folder for each user, and `mkdtemp` for the run folder. | F8, H2 D7 | Unit tests with a temporary root |
| 4 | One source for the version number, and a test. Correct the stale statements. | F12 | A test that compares `package.json` and `VERSION` |
| 5 | State the depth guard as it is: it stops an accident. | F6 | Document review |
| 6 | Installer: a `--check` mode that compares each installed copy with the repository. | Status | An installer test with `--home` |

Reason for the position: each item is small and has a test as its oracle. Items 1 and 2 stop an agent from a wrong conclusion today.

### 6.4 Stage P2: continuous integration and POSIX (size M)

1. A workflow for Windows, macOS and Linux, with Node 22 and the current release. It runs `npm test` and `check:bundles`.
2. Correct H2 D6: on `SIGTERM`, `SIGINT` and `SIGHUP`, stop the process tree of the target, then exit. The POSIX jobs test it.
3. Mark each test that is for Windows only.

Reason for the position: it is free for a public repository. It gives the POSIX machine that two defects wait for. It proves the Node 22 promise. Gate: the push needs the operator.

### 6.5 Stage P3: a proof that does not decay (size M to L, uses quota)

1. A conformance script, off by default and gated. For each target, in a scratch folder: the forced write prompt in read mode, a read question, `--resume`, `--schema`, and a write. It records the version of the target and the result.
2. A table of proved versions in the repository. `hd doctor` reports when the installed version of a target differs from the proved one.
3. Change deny lists to allow lists where a target has one. Claude Code: test `--tools` with the read and search tools only. Antigravity: list the MCP servers (`agy mcp` exists) and test the browser tools. Codex: find a way to remove the web tool, or state the limit in `doctor`.
4. One live run that shows a refused second dispatch from inside each target (F6).

Reason for the position: this is the stage with the highest value. It follows P1 and P2 only because they are small and need no quota, and because a check script is easier to trust when the tests run on three systems. If the operator wants one stage only, this is the one.

### 6.6 Stage P4: the product shape (size M)

Do what decisions A and B give. With my recommendations: move the legacy tool to a branch, move the shared process and `PATH` functions into `src/dispatch/`, remove `dist/` and the second command, and align the names. Reason for the position: it touches many files, so it must not run at the same time as P1 to P3.

### 6.7 Stage P5: new functions (each S to L)

| # | Function | Reason | Note |
|---|---|---|---|
| 1 | A use record: one JSON line for each dispatch (time, target, model, tokens, duration, result; no prompt text), and a command that totals it | F11. Without data, the main economic claim is an opinion. | Small. It can move to P1 if the operator wants data soon. |
| 2 | Targets with low-cost models: Cline and ZCode first (each has a headless command by the records), then OpenCode | F11. This is where the saving is. | Each target needs the proof of P3. Do not add one without it. |
| 3 | A job mode: start a dispatch, get an id at once, read the result later | F4. A task that is longer than the caller's limit cannot be lost. | A design task. It changes contract principle 1. |
| 4 | `stream-json` input for Antigravity | F15: no prompt limit, no prompt on the command line | The contract names it as later work. |
| 5 | An option that limits the environment of the target | F7 | Test the effect on sign-in first. |

### 6.8 What I do not propose

- No replacement of the bundler. It is small, tested, and guarded by `--check`.
- No runtime dependency and no TypeScript. The zero-dependency rule is a feature of the product.
- No `npm publish` and no release archive before decision A.
- No repair of the legacy tool.

## 7. Evidence

Commands that I ran on 2026-12-06 in the repository. None starts a model. None changes a file of the project.

| Check | Command | Result |
|---|---|---|
| Tests | `npm test` | 198 tests, 190 pass, 0 fail, 8 skipped |
| Bundles | `npm run check:bundles` | "bundles are current" |
| Targets | `node bin/harness-dispatch.mjs list` | Claude Code 2.1.316; Codex 0.167.0-alpha.4.1 (`via: codex-desktop`); Antigravity `startable: false`, `version: null` |
| F3 | `agy --version`, timed, three runs | 52.4 s (exit 0, "1.5.23"), then 3.7 s and 5.1 s |
| F3 | `node bin/harness-dispatch.mjs doctor --to antigravity`, after the fast runs | `startable: true`, version 1.5.23, exit 0 |
| Installed copies | `cmp` of `SKILL.md` and `scripts/hd.mjs` in the four skill folders | Identical in each |
| Logs | Listing of `<temporary folder>/harness-dispatch`, first line of each file | 8 files, 229 KB, 2026-11-29 to 2026-12-04, seven with exit code 0 |
| F1, Codex | `codex features list` | 205 lines, 68 enabled, 61 enabled outside the read list |
| F1, Claude Code | `claude --help` | `--tools`, `--allowedTools`, `--disallowedTools`, `--restricted` exist |
| F1, Antigravity | `agy --help` | `--settings`, `--sandbox`, `--mode`, and the command `mcp` exist |
| F4, F6, F12 | `grep` on `SKILL.md`, `docs/` and `test/` | No caller time limit; no live depth test; the stale lines; no version test |
| Sizes | `wc -l` on the tracked files | The line counts of sections 2 and 4 |
| Repository | `git status`, `git rev-parse HEAD origin/main`, listing of the root | Clean; the same commit; no `.github` folder |

## 8. Limits of this analysis

1. I made no live dispatch. Each statement about the behaviour of a target comes from the records of 2026-11-20 and 2026-11-21.
2. I did not read each test, each legacy module, or each handoff record in full. The table at the top says what I read.
3. I did not run the legacy tool. Its state comes from the first assessment and the changelog.
4. I did not test on POSIX or on Node 22.
5. I did not contact GitHub. The state of the remote comes from the local record.
6. The 61 Codex features outside the read list are flags of many kinds. Most are not tools. I did not test which ones give a tool to the agent.
7. The sizes in section 6 are estimates.
8. This document follows the ASD-STE100 writing rules. I did not check each word against the STE dictionary.
