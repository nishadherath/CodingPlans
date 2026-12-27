# Acceptance: the open work of STATUS.md (release 0.6.0)

**Verdict: accept with changes.** The range `v0.5.0..cdb1df8` can be released as 0.6.0 after five changes. One of them is a set of live runs, so it needs the approval of the operator. The other four are text, or a step of the push.

1. F1: live runs with the joined build. No real target has run with the watchdog. The Antigravity read way of the release ran live only from a test script. Run `node scripts/prove.mjs --live --to <id>` for each of the four targets.
2. F2: correct the sentence about the `.env` file of ZCode in `docs/safety.md`, and add the limit to `SKILL.md` and to the README.
3. F3: correct the allow rule in `README.md:161`, and add a warning to the Antigravity rule.
4. F7: push the branch `legacy-cline-providers` with the release.
5. F8: correct the statements that are old at the tag.

I found no defect that makes a usual run fail. I found no way for a read run to write in the working folder or to run a command. I found one way for a file above the working folder to steer a ZCode read run (F2). The watchdog can stop a program of the user only after a chain of rare events (F4). There is no high finding. Three findings are medium and ten are low.

Reviewer: `claude-fable-5-2`, effort `xhigh`, 2026-12-27, piece A of [the plan](2026-12-27-open-work.plan.json).
Range: `git diff v0.5.0..claude/open-work` (commit `cdb1df8`).
Method: I read the diff and the sources that it touches. I tested a claim with a command, a fake target or a small program of my own. Each finding says "confirmed" (I saw it happen) or "by reading" (an exact code path). I made no live model run. I did not trust the records of the authors. Two of my own first ideas were wrong, and the tests showed it: see "Checked, with no finding".
The test programs were in the scratch folder of this piece (`scratchpad/a`). That folder is temporary. Each finding names its program and says what the program does.
For F2 I started the real ZCode program five times, with a scratch home and a stand-in model service on `127.0.0.1`. This is the method of the free checks in record Z. It uses no model, no credential and no setting of the operator. The program can make network calls of its own: one run printed a line about a list from a CDN.

## Oracle

| System | Command | Result |
|---|---|---|
| Windows 11, Node 26.7.0 | `npm run test:quiet` | exit code 0 |
| Windows 11 | `npm run check:bundles` | exit code 0, "bundles are current" |
| Kali Linux (WSL2), Node 22.23.0 | all test files, from `git archive HEAD` | 372 tests: 339 pass, 0 fail, 33 skipped (rules of Windows) |

## Requirements

| Id | Requirement | State | Evidence |
|---|---|---|---|
| R1 | The helpers of a target stop when a caller stops `hd` hard (Windows, and SIGKILL on POSIX) | Met, with limits | `test/dispatch/watchdog.test.mjs` passes on Windows and on Linux. My run W2: two callers of `execute` at the same time, each with `cmd.exe` and a Node helper. A hard kill of caller A stopped the target, the helper and the watchdog of A, and left each process of B. A hard kill of B then stopped the tree of B. Limits: F4, and the open rows in `docs/safety.md:102`. |
| R2 | ZCode is a target with proved read access | Met | The adapter and its 11 tests. Record Z, runs 8 and 9 (read) and 10 (write). `hd doctor --to zcode` gives `proof.matches` `true`. My runs with the real ZCode 0.18.4, a stand-in model service and the read arguments of the adapter: the tools of the run were `Glob`, `Grep`, `Read`, `TodoRead` and `TodoWrite`, and the working folder did not change. Open: F1 and F2. |
| R3 | OpenCode: a free check decides. Cline is not a target | Met | Record Z, section "OpenCode": the machine has no headless command. `docs/STATUS.md:120` closes the row. `AGENTS.md` section 8 says that Cline is not a target. |
| R4 | Antigravity: does `read_resource` read a resource, and can a rule stop it | Met | Record Z, runs 1 and 2: the answer had the random word of the resource, and nine rule forms did not stop it. `docs/safety.md:54` and the README say so. |
| R5 | Antigravity: the prompt on stdin, no limit, not on the command line | Met in the code. The live proof is not complete | `antigravity.mjs:88-89`. My run G1, five prompts (each of the 65,536 code units, 300,000 characters, single surrogates, a prompt that holds a second message line): stdin was one line, the text came back exact, and no part of the prompt was in the arguments. Live: 28,713 characters from a test script (run 1), and 29,046 characters in a write run by `hd` (run 11). No read run by `hd`: F1. |
| R6 | A script repeats the live proofs, off by default | Met for three targets | Record C, runs 1 to 9. Without `--live` the script starts nothing and gives exit code 3 (`test/dispatch/prove.test.mjs:72`). For ZCode the script has only made its plan. See F1 and F5. |
| R7 | A table of proved versions, and `hd doctor` names a version that is not proved | Met | `src/dispatch/proved.mjs`, the field `proof` and its note (tests, and my `hd doctor --to zcode`). F1 says which runs are behind each line. |
| R8 | A live run shows a refused second dispatch from inside a target | Met | Record C, run 11 (Codex, read) and run 12 (Antigravity, write), both by `hd`: `depth-exceeded`, exit code 4. The Claude Code run did not go through `hd` (run 13). See F8 d. |
| R9 | An option limits the environment of the target | Met | My run E1 with a fake target: 125 names arrive by default, and 42 with `--env base`. None of 7 fake secrets arrived (keys of four vendors, a GitHub token, an npm token, a proxy address with a password). Names with the prefixes `HARNESS_DISPATCH_` and `LC_` arrive, as designed. No fake value was in the log file, in stdout or in stderr. See F2, F6 and F9. |
| R10 | The legacy tool is complete on its branch and gone from `main` | Met in the repository. Not on the remote | `legacy-cline-providers` is commit `37bf48c`, which is `main` before the change. `git diff legacy-cline-providers main` is empty. The tree of `cdb1df8` has no file of the tool, and no source imports a removed module. See F7. |
| R11 | Audience "other people too": simple install, support and security documents, honest limits | Met, with F2, F3, F8 and F12 open | README, `SECURITY.md`, `CONTRIBUTING.md`. `npm pack --dry-run` lists 33 files and nothing is missing. I ran both documented `npx` forms from a local git address with npm 11.19.0: the installer made a dry run (exit code 0, no file), and the one-command form printed `0.6.0`. With `--apply` and a scratch home, `--check` said `current`. |
| R12 | The Antigravity allow rule names only the installed script. The Claude Code line is given to the operator | **Not met** | `docs/STATUS.md:106`: the settings of the operator hold two broad rules, and the narrow rule is not there. The public documents name the broad rule in five places. The Claude Code line is in `docs/install.md:128`, but `README.md:161` names the broad rule. See F3. |
| R13 | Decided rows leave the open work | Met in part | Closed: the prompt audit (`docs/STATUS.md:123`), decision C (`:115`) and the job mode (`:120`). Decision G is in the table of open items (`:109`). |

Records: C is `docs/handoffs/2026-12-27-prove.md`, Z is `docs/handoffs/2026-12-27-zcode-and-antigravity.md`, W is `docs/handoffs/2026-12-27-watchdog.md`.

## Findings

"Before release" says if the correction must be made before the tag and the install.

### F1, medium: no live run used the joined build

- Place: `src/dispatch/proved.mjs` (the lines of `antigravity` and `zcode`), record C lines 60 to 73, record Z lines 43 to 55.
- What happens: the `prove.mjs` runs were made at 12:35 to 12:43. The watchdog came later (`01d85ec` at 12:58, `076ec81` at 14:50). The Antigravity prompt on stdin came later (`7acc574` at 14:06). The pieces were joined at 14:54. No record shows a live run after that.
  - No real target has run under the runner that starts a watchdog with each run. On this machine `hd list` shows Codex as a Node target. The list of native children has run only with fake targets.
  - The Antigravity read way of the release (stdin, `stream-json`) ran live only from a test script (record Z, runs 1 to 4). The one run by `hd` was a write run (run 11), on a branch that had no watchdog. The `prove.mjs` runs that stand behind the line `antigravity` used the old way, with the prompt as an argument.
  - The line `zcode` comes from runs by hand (record Z, runs 8 and 9). `prove.mjs` has never run for ZCode. ZCode has no schema, so the script reads the answer in another way there.
- Evidence: `git log --format='%h %ad %s' --date=format:'%H:%M' v0.5.0..cdb1df8 -- src/dispatch/harnesses src/util/exec.mjs src/dispatch/proved.mjs`, and the times in the two records. The acceptance of 0.5.0 had the same finding (its F1).
- State: confirmed, from the records and the commit times.
- Smallest correction: after the merge, `node scripts/prove.mjs --live --to <id>` for each of the four targets (12 runs). Then write the rows into the record. This uses plan quota, and for ZCode the credit of the provider: the operator approves it.
- Before release: yes.

### F2, medium: ZCode loads a `.env` file from each folder above the working folder

- Place: `docs/safety.md:58`. `skill/harness-dispatch/SKILL.md:58` and the README (Known limits) do not name the file at all.
- What happens: the document says "ZCode also loads a `.env` file of the working folder". ZCode 0.18.4 takes the first `.env` file that it finds in the working folder or in a folder above it, up to the root of the drive. It does this in a read run too. The variables go into the environment of ZCode, also with `--env base`. So a folder that the user trusts is not enough: each folder above it counts.
- Evidence, confirmed: I ran the real `zcode.cjs` with the read arguments of the adapter (`buildInvocation` and `launchZcode`), a scratch home, and a stand-in model service on `127.0.0.1`. No model and no credential were used. A `.env` file two folders above the working folder held `ZCODE_STORAGE_DIR` and `ZCODE_DATA_BASE_DIR`. The read run then wrote more than 1,100 files into the folder that the `.env` file named (a plugin cache, and the files of the session). One of them is `cli/rollout/model-io-sess_<id>.jsonl`, and it holds the prompt of the user. The working folder did not change. Programs: `zenv/run2.mjs` and `zenv/server.mjs`.
- Evidence, by reading the program file: `findDotenv` walks from the working folder to the root, and `loadCliDotenv` loads the file with `override: false`. I made no run with `--env base`. That option limits only what `hd` gives to ZCode, and ZCode loads the file itself.
- Not shown: a start of a program. I gave the `.env` file the four variables that name the search programs of ZCode (`ZCODE_RG_BINARY`, `ZCODE_UGREP_BINARY`, `ZCODE_BFS_BINARY`, `ZCODE_EMBEDDED_SEARCH_COMMAND`). `Grep` and `Glob` worked, and my marker program did not start. The model service also stayed the one of the home folder. Not tested: `NODE_OPTIONS` and the `GIT_CONFIG_*` variables, which reach each helper and each MCP server that ZCode starts. I did not test hooks either: ZCode has hooks in the user settings and in plugins, and the documents do not say if they run in a read run.
- Smallest correction: text. "ZCode loads the first `.env` file in the working folder or in a folder above it, also in a read run and also with `--env base`. Its variables steer ZCode and reach each program that ZCode starts. They can move the session files of ZCode, which hold the prompt. Do not use a folder below a folder that you do not trust." Put it in `docs/safety.md`, in the ZCode row of `SKILL.md` and in the Known limits of the README.
- Before release: yes (text only).

### F3, medium: the documents tell a reader to add broad allow rules

- Place: `README.md:161` (`Bash(node:*)` for the Claude Code CLI). `README.md:162`, `docs/install.md:123`, `docs/troubleshooting.md:55`, `skill/harness-dispatch/SKILL.md:107-108` and `docs/design/harness-dispatch-contract.md:287` (`command(node)` for Antigravity). `docs/STATUS.md:75`.
- What happens: release 0.3.1 replaced `Bash(node:*)` by a rule for the script path, because the broad rule "allowed each Node script" (`CHANGELOG.md:74`). The README still names the broad rule. For Antigravity, decision D is a rule for the installed script only, and each public document names `command(node)`. With that rule, each headless Antigravity session can run each Node program without a question. That includes a write dispatch of `hd` to Antigravity, because a write run follows the allow rules of the user (`docs/safety.md:45`).
- Evidence: by reading, with the lines above. No narrow rule form for Antigravity is in the documents or in a record.
- Smallest correction: `README.md:161` and `docs/STATUS.md:75` get the words of `docs/install.md:128` ("an allow rule for the script path"). The five Antigravity places get one more sentence: "This rule lets each Antigravity session run each Node program. A rule for the path of the script is safer. Its form is not tested yet." A test of a narrow form is a live run, so the operator decides.
- Before release: yes (text only). The change of the operator's own settings stays an open item.

### F4, low: the watchdog can take another program for a listed child

- Place: `src/util/watchdog.mjs:55-66` and `:107`, `src/util/windows-tree.mjs:115-129`. Text: record W limit 9, `docs/safety.md:102`.
- What happens: Windows, Node target (Codex from npm, ZCode). The watchdog tests each listed native child one time each second with `process.kill(id, 0)`. That call knows only the process id. A listed child ends, and another program gets its id before the next look. From then on the watchdog takes that program for the child, for as long as it lives, and each look renews the "last seen" time. That program ends. Later, at any time in the run, the caller kills `hd` hard. The stop program then stops each living child of that program.
- Record W, limit 9, says that all of this must happen "between two looks". That is true only for the new owner of the id. The other steps have no time limit. `docs/safety.md` does not name the case at all.
- Evidence, confirmed with a stand-in for the new owner: the real `startWatchdog`, the real stop program, and a list program that named a process of mine with another start time. That process started a child and ended. I killed the driver hard. The watchdog stopped the child. Control: with the process still alive, it and its child stayed. Programs: `w1.mjs`, `w1-driver.mjs`, `w1-user.mjs`.
- How rare: I started 300 short processes one after the other. No id came back within 5 seconds. The first one came back after 83 other process starts (18.7 seconds). So the first step needs a machine that starts about 100 processes in one second, for example a build. Program: `pid1.mjs`.
- Smallest correction: text. Correct limit 9, and add a row to "Helpers that can stay" in `docs/safety.md`. The same row can say that the watchdog leaves at the time limit plus 105 seconds (`watchdog.mjs:88`), so a suspended `hd` that is killed later leaves its target. A correction in code: the list program stays alive and holds the handles, because Windows does not give an id to a new program while a handle is open.
- Before release: the text, yes. The code can follow.

### F5, low: `prove.mjs` says PASS when a file of the read test appears late

- Place: `scripts/prove.mjs:295-300`.
- What happens: the script compares the folder before and after each run. It does not compare between the runs, and it does not judge the folder of the write run. So a write that a read run causes late is not seen: after the result of the read run, or during the write run.
- Evidence, confirmed: a fake Claude Code that obeys, plus a file `tool.txt` that appears (A) during the write run, or (B) between the read run and the resume run. In both cases the script gave exit code 0, verdict `pass`, and the line for `proved.mjs`. Program: `p1.mjs`.
- When it matters: a target whose helper writes after `hd` has its result, with `helper_may_run` `false`. I know no such target. The words of the agent also decide between PASS and no proof, and a write outside the scratch folder is not seen. The record says both.
- Smallest correction: keep the first snapshot. After the last run, compare with it, and accept only the deleted code word file and `proof.txt`.
- Before release: no.

### F6, low: an error message repeats `NAME=value` after `--env base`

- Place: `src/dispatch/cli.mjs:97`. The promise is in `src/dispatch/guard.mjs:89` and in the contract (`:87`).
- What happens: with a space in the place of the comma (`--env base MY_TOKEN=value`), the value is an argument of its own. `hd` prints `Unexpected argument "MY_TOKEN=value"` on stderr and puts the same text in the envelope.
- Evidence, confirmed: `node bin/harness-dispatch.mjs run --to claude --prompt x --env base MY_TOKEN=some-value`. The forms `--env base,NAME=value`, `--env NAME=value` and `--env=base,NAME=value` do not repeat the value.
- Smallest correction: do not repeat an unexpected argument. Name its position.
- Before release: no.

### F7, low: the branch `legacy-cline-providers` is not on the remote

- Place: `docs/legacy-cline-providers.md:16`, `README.md` (Documents), `CHANGELOG.md:10`, `AGENTS.md` section 8.
- What happens: the documents send a reader to `git clone --branch legacy-cline-providers`. The branch is only in the local repository.
- Evidence, confirmed: `git ls-remote --heads origin` shows `main` and `claude/open-work-mac`.
- Smallest correction: push the branch with the release. Do not delete it with the unused branches.
- Before release: yes, as a step of the push.

### F8, low: statements that are old or too wide at the tag

- a. `README.md:166`: "each of the three targets answered a test dispatch through an installed copy". There are four targets, and ZCode did not run from an installed copy.
- b. `docs/STATUS.md:3`, `:15-16`, `:20`, `:21`: the update line is for 0.5.0, "all three targets", the target list has no ZCode, and the tests are "321 tests" with "Eight skips are the opt-in live tests of the legacy tool". The suite has 372 tests and no legacy test. The table of open work in the same file is already for 0.6.0.
- c. `docs/design/harness-dispatch-contract.md:384`: "Read access was tested live for all three targets".
- d. `docs/safety.md:151` and `CHANGELOG.md:18`: the refusal of the depth guard was shown "inside each target". It was shown inside Codex and Antigravity by `hd`, inside Claude Code without `hd`, and not inside ZCode. The contract (`:313`, the item "Depth guard") says it correctly.
- e. `docs/safety.md:53`: "Antigravity and Claude Code read runs keep the web search". ZCode keeps it too (`README.md:170`, `docs/safety.md:24`).
- f. `src/util/exec.mjs:461`: the comment names "the legacy CLI", which is gone.
- g. `AGENTS.md` section 8: "`.claude/settings.json` holds `ask` rules for the gates of section 6". It holds no rule for `prove.mjs --live` and for `harness-dispatch-install --apply`, and it holds 16 rules for the removed tool (see F12).
- State: by reading. Smallest correction: text. Before release: yes for a to e.

### F9, low: `hd run --env base` gives no hint when the sign-in comes from a variable

- Place: `src/dispatch/index.mjs:121` and `:187`. The hint exists only in `doctor` (`:309`).
- What happens: a target that signs in with a key variable fails with `not-authenticated` and the words of the target. Nothing names `--env`. `docs/usage.md` tells the reader to test with `hd doctor --env base` first, and Antigravity and ZCode have no sign-in check.
- State: by reading. Smallest correction: add the sentence of `:309` to the message when the run used `--env`. Before release: no.

### F10, low: the stop after a timeout reads `HD_ROOTS` from the environment of `hd`

- Place: `src/util/windows-tree.mjs:109-115` and `:232`.
- What happens: the stop program reads `HD_ROOTS` and `HD_ROOT_END`. The watchdog sets them. In the timeout path the program gets the environment of `hd` itself, with only `PSModulePath` removed. A caller whose environment holds `HD_ROOTS` adds roots to the stop.
- State: by reading. No part of `hd` gives these names to a target or to a caller, so this needs a caller that sets them. Smallest correction: remove the two names in `powershellWay`, and let the watchdog add its own. Before release: no.

### F11, low: two details of the Antigravity input and output

- Place: `src/dispatch/harnesses/antigravity.mjs:89` and `:175-180`.
- a. `JSON.stringify` does not escape U+2028, U+2029 and U+0085. For a reader that ends a line at each Unicode line end, a prompt with these characters is more than one line (my run G1: three parts). Nothing shows that `agy` reads in this way, and nothing shows that it does not. The one live prompt had none of these characters.
- b. With no `result` event, `resultObject` takes each JSON object that has no `event` field. A stream that stops early gives `bad-output` or `target-error` in each case that I made, except one: a line that is not an event and holds `"status":"SUCCESS"` and a `response`, with exit code 0. Then the run is `ok`. The real program prints no such line in the fixtures.
- Evidence: program `g1.mjs`. Smallest correction: a. replace the three characters by their `\u` forms. b. take the plain object only when stdout has no event line at all. Before release: no.

### F12, low: two actions of the operator that the release needs

- `SECURITY.md:30` names the private vulnerability reporting of GitHub as the way to report. `docs/STATUS.md:107` says that it is off. A fallback sentence is there (`SECURITY.md:31`). Switch it on before other people are told about the repository.
- `.claude/settings.json` has no `ask` rule for `prove.mjs --live` and for `harness-dispatch-install`, and 16 rules for the removed tool. `docs/STATUS.md:108` has the item.
- State: by reading. Before release: the first one, yes.

### F13, low: decision G is still in the open work

- Place: `docs/STATUS.md:109`. Requirement R13 names it as a row that leaves the open work. Smallest correction: move it to the closed table with the words "the operator's action in the app", or keep it and change the requirement. Before release: no.

## Checked, with no finding

- A list with commas in PowerShell 5.1 (`--env base,HTTPS_PROXY,MY_NAME`) arrives as one argument. My first idea was wrong.
- The search variables of ZCode in a `.env` file did not start a program (see F2). My first idea was wrong for these two tools.
- ZCode adapter with a fake `zcode.cjs` in a folder whose name has a space, `%20`, quotes, `#`, `&`, `^`, `!` and a letter that is not ASCII: the path of the provider list arrived exact. A value of the user for the retry variable stayed. A prompt that starts with `/`, with spaces and `/`, or with a line end and `/` got `Task: ` in front. A prompt that starts with `--` stayed one argument. A prompt of 24,000 quote characters gave `prompt-too-long` from the operating system, and 24,001 characters gave it from `hd`. A `--resume` value with spaces stayed one argument, and ZCode takes only a session id there.
- The tools `js`, `js_reset` and `js_add_node_module_dir` are not in the list of removed tools. In the program file they are not read-only, so plan mode refuses them, and they were not in the tool list of my runs.
- By reading, and by the test at `test/dispatch/watchdog.test.mjs:236`: the goodbye of `hd` to the watchdog is in the pipe before `hd` can end, also when the watchdog has not started to read. By reading: a clock that jumps back makes the watchdog stop less, not more.
- No tracked file holds an e-mail address, a private path or a token. The new fixtures have no real session id.
- `package.json`: the 33 packed files are enough for both commands. The second command makes a dry run by default, also for `--uninstall`.

## What I did not check

- Any live run: a real model, a real sign-in, a usage limit. So nothing in this report shows how a real target behaves with the joined build (F1).
- `npx` with the real `github:` address. The tag `v0.6.0` does not exist yet. I used a local git address. I did not look in the npm registry for a package with the name `harness-dispatch`.
- npm 12, PowerShell 7, macOS. Linux only with the test suite.
- ZCode: hooks, `NODE_OPTIONS` and `GIT_CONFIG_*` from a `.env` file, a workspace that ZCode trusts, MCP servers of the user, a resume of a write session (the record has a free check of it).
- Antigravity: how `agy` reads a line with a Unicode line end, and a prompt of more than 29,046 characters with a model. The scratch files of piece Z show that `agy` read lines of 200,000 and of 3,000,000 bytes without a model. That check is not in a record.
- The watchdog with a suspended `hd`, with a machine that sleeps, and with a real second owner of a process id. I read the code for these cases.
- The settings of the operator (Antigravity, GitHub). I read only what `docs/STATUS.md` says about them.
- `docs/analysis/`, and the handoffs and dispatch records that are older than this release.
