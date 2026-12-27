# Changelog

Back to the [README](README.md).

## 0.6.0 (2026-12-27)

- **New target: ZCode** (`--to zcode`), from the desktop app on Windows. Live runs proved read access. ZCode uses the default model of its settings. It has no `--model`, `--effort` or `--schema`.
- Antigravity: the prompt goes to the program on stdin. The limit of 24,000 characters is gone, and the prompt is not in the process list. Needs Antigravity 1.1.15 or later.
- Known limit: an Antigravity read run can read the resources of your MCP servers. No permission rule stops it.
- **`main` holds one product.** The older tool `coding-plans`, the folder `dist/` and the package API are gone. The branch `legacy-cline-providers` has them.
- New command `harness-dispatch-install`: install from a release tag with `npx`, without a clone ([install](docs/install.md)). There is no `npm publish`.
- Fixed: the installer did nothing, with exit code 0, when it ran through a linked folder.
- New: [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).
- Fixed: a hard kill of `hd` (SIGKILL, or a stop on Windows) left the target (POSIX) or the helpers of a native target (Windows) running. A small second process now stops them. It needs no native code. It uses about 60 MB of memory during a run, and short probes do not start it. For a Node target on Windows (for example Codex from npm) it also lists the native programs that the target started, some seconds after the start. The limits are in `docs/safety.md`.
- New: `node scripts/prove.mjs` repeats the live proofs of the access modes. It is off by default. It judges the files and not the words of the agent. A usage limit or a timeout is "no proof".
- New: `hd doctor` has the field `proof`, and a note when the installed version of a target is not the proved one. The exit code does not change. It is an addition: a reader that rejects unknown fields fails.
- New: `--env base[,NAME...]` for `run` and `doctor` limits the environment of the target (finding F7). The default does not change.
- The depth guard was shown live from inside Codex, Antigravity and Claude Code (finding F6). For Claude Code, `hd` did not start the session.
- The access modes were proved again on 2026-12-27 with the script: Claude Code 2.1.354, Codex 0.179.0, Antigravity 1.6.4.

## 0.5.0 (2026-12-27)

- **Fixed (security): with Antigravity 1.6.4, a read run could write files.** Plan mode does not refuse `write_file` any more. An MCP tool that an allow rule of the user names could also run. Read runs now deny commands, file writes, MCP tools, the browser and page fetches. Versions up to 0.4.1 have this fault. Install this version.
- Codex read runs: the built-in web tool is off (`web_search="disabled"`).
- Claude Code read runs: `--tools` names the allowed tools (file read and search, web search, sub-agents, skills). Tools such as `EnterWorktree` and `Artifact` are not available any more.
- The access mappings were proved again with 16 live runs on Claude Code 2.1.354, Codex 0.179.0 and Antigravity 1.6.4 ([record](docs/handoffs/2026-12-27-live-proofs.md)).
- New envelope field `helper_may_run`: `true` when `hd` cannot confirm that each helper that it knows about has stopped. It is an addition, and the schema string stays `harness-dispatch/1`. A reader that rejects unknown fields fails.
- Fixed (Windows): after a timeout, a helper that the target starts while the stop works does not stay any more. `hd` now uses process snapshots first and `taskkill` as the fallback. With a target that starts a helper every 15 ms, the old order left 26 to 29 helpers in 5 of 5 runs, and the new order none in 5 runs.
- Fixed: a target that finished while a helper still holds its output gives its real result after 5 to 30 seconds, not `timeout`. The helper keeps running, and `helper_may_run` is `true`. The legacy commands behave the same.
- Fixed (Windows): the check that a process belongs to the target is stricter. A second process list, made while `hd` holds the process, must show the same parent. The times are UTC, so the end of daylight saving time does not hide a helper. A helper that your user cannot open gives `helper_may_run: true`.
- Fixed (Windows): `hd` ends when its result is written. Before, a helper that held the unread input of the target kept the `hd` process alive.
- A `timeout` message says when the target ended by itself during the stop. Its complete answer can be in the log file.
- Codex read runs: an MCP server that is on and has a dot in its name stops the run with a clear message. Codex cannot switch off such a server for one run.
- Advice: use `--timeout 500` with a shell limit of 600 seconds (before: 540). `hd` needs some seconds before the target starts.
- Fixed: `structured` is `null` when the request has no `--schema`. Antigravity repeats the value of an earlier turn after a resume.
- Logs (finding F8): a user name with a character other than A-Z, a-z, 0-9 and dot, or with more than 64 characters, gets a log folder that ends with a hash of the name. So two users never share a folder name. For such a user, the folder with the earlier name stays, and `hd` does not clean it. Delete it by hand.
- The installer names the install command for each folder that it skips because the harness folder does not exist. The command is correct for the folder that you are in.
- Tests: the 45 second limit of the stop, one slow way beside the other, and a policy that forbids `Add-Type` (finding F7). A GitHub Actions workflow runs the unit tests on Linux, macOS and Windows. The suite passes on macOS (Apple silicon and Intel) for the first time, with fake targets.
- The limits that stay are in `docs/safety.md`, each with its status and its reason.

## 0.4.1 (2026-12-26)

- `hd list` and `hd doctor` probe the targets in parallel. The output keeps the target order. One slow target no longer adds its time to the others (acceptance finding F2 of 0.4.0).
- Fixed (Windows): after a timeout, `hd` waits for the stop of the process tree (at most 45 seconds) before it gives the result. Before, `hd` could end first, and then a helper process of the target kept running. Measured at full CPU load: 14 of 18 runs left a process before the correction, 0 of 12 after it.
- Fixed (Windows): on a very loaded machine `taskkill /T` fails after about 30 seconds ("Call cancelled") and stops nothing. `hd` then stopped only the target, and its helpers ran on. Now a second way without WMI starts when `taskkill` fails or needs more than 3 seconds (`src/util/windows-tree.mjs`). It compares the start time of each process with that of its parent and holds a handle, so it does not stop an older program with a reused process id. The dispatcher found this fault after the acceptance, when other work loaded the machine. A second review by `claude-fable-5-2` said "accept with changes"; its findings F1, F2, F3 and F5 are corrected, and the limits are in `docs/safety.md`.
- Fixed (Windows): when the target ended before the time limit and a helper kept its output open, `hd` called `taskkill` with the old process id. Windows can give that id to another program. Now `hd` does not call it (acceptance finding F2; the fault is older than 0.4.0).
- Fixed (POSIX, defect D6): SIGTERM, SIGINT and SIGHUP to `hd` stop the target and its helpers. `hd` writes the log and the use record, deletes the temporary files, and ends with the same signal.
- Fixed: the race of the test `execute: a timeout stops the whole process tree`. The test now waits until the grandchild runs, and it leaves no process. Old test under load: 13 of 24 runs failed. New tests under the same load: 0 of 54 file runs failed. The advice to use `--test-concurrency=1` is not necessary any more.
- POSIX: the test suite ran on Linux for the first time (Kali in WSL2, Node 22.23.0). D7 is proved there with a folder of a real second user. The last changes of this release, for Windows only, came after the last Linux run. macOS is not tested.
- Documented: the limits of the tree stop (`docs/safety.md`, "When `hd` stops before the target"). A process that the target starts while `taskkill` works can keep running. When `hd` is killed on Windows, a helper of a native target can keep running. The earlier text said that everything stops.
- Logs (finding F7): the cleanup also looks in the folders `harness-dispatch-<user>-XXXXXX` that `hd` makes when the usual name is taken, and it removes the empty old ones. On POSIX it touches only folders of this user. When `hd` cannot make a safe log folder, the result is `target-error` and the target does not start.
- A hyphen in the user name becomes `_` in the name of the log folder. If your user name has a hyphen, delete the old folder `harness-dispatch-<name>` by hand.
- `install-skill.mjs --check` compares all files (finding F8). An extra file, a missing file or a link gives `different`. The installer copies only the two files of the skill, so a file that Git ignores does not go to a harness.
- Added the missing tests of finding F9: the note about slow copies, a delete that fails, and the owner check. A link test that the system refuses is now a skip with its reason.
- Cost cap: a live run on 2026-12-26 (Claude Code, Haiku 5.5, write access, cap 0.012 USD) stopped after it wrote 4 of 8 files. The files stayed, and the cost was 0.01229 USD. Claude Code prints no answer text at the cap, so `text` is empty. That is a limit of Claude Code, not of `hd`.
- Acceptance by `claude-fable-5-2` at `xhigh` ([report](docs/dispatch/2026-12-26-acceptance-open-items.md)): "accept with changes". All seven open items are closed. F1, F2, F4, F5 and F6 are corrected before the tag. F7 is corrected in part: no test covers the 45 second limit of the stop. F3 is the intended behaviour. F8 stays open.
- Records: plan [docs/dispatch/2026-12-26-open-items.plan.json](docs/dispatch/2026-12-26-open-items.plan.json) and handoff [docs/handoffs/2026-12-26-open-items.md](docs/handoffs/2026-12-26-open-items.md).

## 0.4.0 (2026-12-26)

- Added `usage.cache_write_tokens` to the result envelope, to the use record and to `hd usage`. It is `null` when the target does not report it. For Claude Code, `hd` reads `modelUsage` when `usage` is all zero, so a run that stopped at the cost cap now shows its real counts. Codex reports it (0 in the proofs). Antigravity prints no such count. The schema string stays `harness-dispatch/1`. The addition is backward compatible for a reader that ignores unknown fields. A reader that rejects unknown fields fails. `startable` of `list` and `doctor` can also be `null` now.
- Added the field `probe` (`ok`, `slow` or `failed`) to `hd list` and `hd doctor`. The version probe now waits 60 seconds and tries once more, for 45 seconds, after a timeout (105 seconds at most, under the 120 seconds of a usual shell tool). A slow first start gives `probe: "slow"` and `startable: null`, not "not startable" (finding F3). `doctor` then exits with 1, not 3. For Codex, a slow copy is left out of the version comparison, and `doctor` names the count of slow copies.
- Logs (finding F8): they go to a folder for each user (`harness-dispatch-<user>` in the temporary folder, mode 0700 on POSIX; Windows ignores the mode). At the end of each run, `hd` deletes files in that folder that have the name of an `hd` log (`<target>-<time>-<random>.log`) and are older than 7 days, and nothing else. Delete the old folder `harness-dispatch` of earlier versions by hand. `HARNESS_DISPATCH_LOG_DAYS` sets the days, and `0` turns the cleanup off.
- Added `node scripts/install-skill.mjs --check`: it compares the installed `SKILL.md` and `scripts/hd.mjs` with the repository and prints `current`, `different`, `missing` or `not installed by the installer` for each folder (exit 0, 1 or 2). It writes nothing.
- Added `test/version.test.mjs`: `package.json`, `src/dispatch/envelope.mjs` and the skill bundle must give the same version (finding F12).
- `SKILL.md`: the caller must set the time limit of its shell tool above `--timeout` and use `--out`; stopping `hd` stops the target (finding F4). The depth guard is described as protection against an accident, not an intention (finding F6; `docs/safety.md`, the contract and `docs/usage.md` agree). `SKILL.md` has 118 lines.
- Corrected stale statements in the contract and in the H3 record (finding F12). Open: the contract heading of section 7.1 names Claude Code 2.1.316 while a line cites 2.1.354.
- `AGENTS.md`: the UI/UX sentence of section 1 is removed (audit finding A7, operator decision of 2026-12-26).
- Acceptance by `claude-opus-5-6` at `high` ([report](docs/dispatch/2026-12-26-acceptance-p1.md)): "accept with changes", 1 high, 4 medium and 5 low findings. Fixed before the tag: the log cleanup used another folder than the log writer (F1, test added and proved to fail without the fix); the second probe try is 45 seconds (F2); the shell limit advice can be followed and says that the target can keep running on POSIX (F3); the cost and counts of a resumed Claude run are session totals (F4, documented); a slow Codex copy now wins over a broken one, and the slow-copy note counts only the other copies (F5); the troubleshooting text and two strong statements (F6, F10). Not fixed: logs can stay when the private folder cannot be made (F7); `--check` ignores extra files in an installed copy (F8); a few tests are missing (F9); `doctor` probes targets one after the other (F2).
- Records: plan [docs/dispatch/2026-12-26-p1-f2.plan.json](docs/dispatch/2026-12-26-p1-f2.plan.json) and handoff [docs/handoffs/2026-12-26-p1-f2.md](docs/handoffs/2026-12-26-p1-f2.md).

## 0.3.1 (2026-12-26)

- `SKILL.md`, `docs/install.md` and `docs/troubleshooting.md`: the advice for Claude Code CLI is now an allow rule for the script path, not `Bash(node:*)`, which allowed each Node script. Tested with headless runs (see `docs/install.md`): a literal path rule works in `Bash` and in `PowerShell`; a wildcard in the middle matched in `Bash` only; a quoted backslash path did not match.
- Proved by live runs on 2026-12-26 (Claude Code 2.1.354, Haiku 5.5): the cost cap stops a run in write mode (no file was created) and a resumed run. A stopped run returns no answer text. Not tested: a cap that stops a run after it has changed files.
- `AGENTS.md`: the hub role and rules 1, 2 and 5 of section 6 are for the hub session, and the gates for each session; a handoff is for a new session or a sub-agent that changes files; the current model table is linked; one emphasis sentence is removed. Section 1 is unchanged.
- The operator approved the install of 0.3.1 on 2026-12-26. The four installed copies are version 0.3.1.
- Known: the test `execute: a timeout stops the whole process tree` fails when the machine is at 100 percent CPU and the test files run in parallel. It passes alone. Run `node --test --test-concurrency=1` on a loaded machine.

## 0.3.0 (2026-12-26)

- Added `hd run --max-cost <usd>`: a cost cap for Claude Code (`--max-budget-usd`). Another target refuses the flag with `usage` (exit 2), because a cap that nothing enforces is worse than none. When Claude Code stops at the cap, the result is `ok` false with `target-error`, and the message names the cap. A live run on Haiku 5.5 with a cap of 0.0001 USD proved the stop on 2026-12-26: the program had spent 0.0059598 USD, so the cost can be above the cap. The test uses the real output (`test/fixtures/claude/real-budget-stop.stdout.json`). Not proved: the cap with `--resume`, and the cap in write mode.
- Added a local use record: one JSON line for each run that started a target program, in `~/.harness-dispatch/usage.jsonl`. It holds counts and settings only, never prompt or answer text. `HARNESS_DISPATCH_USAGE=off` turns it off. `HARNESS_DISPATCH_USAGE_FILE` moves it. A failure to write never changes the result. Added `hd usage`, which prints the totals by target and model.
- Project configuration (not part of the skill): `.claude/settings.json` asks before the gated commands of `AGENTS.md` section 6.4 (a safety net, not a boundary) and runs a hook that changes CRLF to LF after each edit (`scripts/ensure-lf.mjs`). New script `npm run test:quiet` prints 226 bytes for a passing run, against about 14,600 bytes for `npm test`.
- Records: [the results of stages O1, O3, O4 and O6](docs/analysis/2026-12-26-o-stage-results.md) (baseline, prompt audit, listing cost, model and effort table) and the plan file of this work in `docs/dispatch/`.
- Acceptance by `claude-opus-5-6` at `high` ([report](docs/dispatch/2026-12-26-acceptance.md)): verdict "accept with changes", 1 high, 4 medium and 6 low findings. Fixed before the tag: the `ask` rules now cover `verify`, `setup`, `fix`, global installs, `gh` messages and releases, the quoted skill path and `git -C x push` (the rules stay a safety net, not a boundary); `model` in the use record is limited to a short id; `0`, `false` and `no` also turn the record off; the cap text no longer says "maximum" and warns that the run can cost more; the stop message says that changed files stay changed; the hook skips `.GIT` in any case and files over 20 MB, and falls back to the project folder when `CLAUDE_PROJECT_DIR` is not set.
- Known and not fixed: the token fields of a Claude run do not count tokens written to its cache, so use `cost_usd` to compare runs. A stop at the cap with a partial answer drops that text. The quoted-path rule match, and the cap with `--resume` or in write mode, are not proved.
- The operator approved the install on 2026-12-26. The four installed copies are version 0.3.0.

## Documentation update (2026-12-06, no tag)

- New document: `docs/analysis/2026-12-06-project-analysis.md`. It describes the deliverables, the operation, the assessment, the status and the proposed improvements with their order. It supersedes `docs/analysis/2026-11-20-project-assessment.md`, which stays as the record of the legacy defects.
- `AGENTS.md` section 8 records the role that the operator set: product manager, chief architect, lead developer and primary maintainer.
- `README.md`, `docs/README.md` and `docs/STATUS.md` link to the analysis. `docs/STATUS.md` records that Antigravity is now version 1.5.23, and that its read mapping is proved for version 1.5.13 only.
- The skill and its version are unchanged from 0.2.3. The installed copies need no update.

## Documentation update (2026-11-21, tag `v0.2.3-docs.3`)

- The public repository was replaced by a new one with the same name. It holds only the clean history. The first repository is private. The new repository does not serve the old commit ids.
- The record of stage H7 and the status file state this. The skill and its version are unchanged from 0.2.3.

## Documentation update (2026-11-21, tag `v0.2.3-docs.2`)

- The repository is public. A scan of all files and of the full history found no credential and no e-mail address.
- The history was written again to remove three private items: a stray capture file, a Windows account name in an old version of a handoff file, and details of a different project in an incident record. 65 commits became 63. All commit ids after the second commit are new, and all release tags were created again. A clone from before this date cannot merge with the new history: make a new clone.
- `LICENSE`: the copyright line names the owner of this repository.
- The record is `docs/handoffs/2026-11-21-h7-public-repository-check.md`. The skill and its version are unchanged from 0.2.3.

## Documentation update (2026-11-21, tag `v0.2.3-docs.1`)

- The operator approved the install of version 0.2.3. The four skill folders now hold version 0.2.3, identical to the repository.
- `docs/STATUS.md` records the install. The skill and its version are unchanged from 0.2.3.

## 0.2.3 (2026-11-21)

- Installer: four skill folders for seven harnesses. The folders are `.claude/skills`, `.codex/skills`, `.gemini/config/skills` and the shared folder `.agents/skills`. ZCode, OpenCode, Cline and DeepSeek Harness read the shared folder. The ids `zcode`, `opencode`, `cline` and the new id `deepseek` select it. A run with more than one of these ids gives one step. The plan names the harnesses that read each folder.
- Installer: the own folders of ZCode (`.zcode/skills`) and OpenCode (`.config/opencode/skill`) are removed from the target list, because a second copy only made these harnesses find the skill two times. The target `cline` is no longer "not supported".
- Result of stage H5 (2026-11-21): all five harnesses that were not checked before load the skill. They are ZCode, Antigravity, Cline, OpenCode and DeepSeek Harness. Each proof is output of the harness itself. Antigravity does not read the shared folder. The record is in `docs/STATUS.md`.
- On the operator's machine, the two old copies in `~/.zcode/skills` and `~/.config/opencode/skill` were removed on 2026-11-21 with the old installer.
- `SKILL.md`: the list of skill folders has four entries and names the harnesses of the shared folder. The rule for Codex is unchanged.
- Note for a machine with the old copies: remove the folders `~/.zcode/skills/harness-dispatch` and `~/.config/opencode/skill/harness-dispatch` by hand. The new installer does not touch them.
- Documents: the folder list, the proof state and the version number agree with these facts.

## Documentation update (2026-11-20, tag `v0.2.2-docs.1`)

- `docs/STATUS.md` is written again from the present state: release, install record, proof state, known limits, open work, history and measured cost. The old stage lists are removed.
- New result: each of the three targets answered a test dispatch through an installed copy of the skill.
- `README.md` links to the status file. `AGENTS.md` states that the skill is installed.
- The skill and its version are unchanged from 0.2.2. The installed copies need no update.

## 0.2.2 (2026-11-20)

- `SKILL.md`: a rule for Codex Desktop and CLI on Windows, written by the operator. Codex uses the absolute path of the launcher and asks for approval of the exact `node .../scripts/hd.mjs` command when its sandbox blocks the launch or the writes of the target.
- The skill works from inside OpenAI Codex. The operator tested this by hand. The documents no longer say that Codex as the caller fails.
- Headless test by the hub: `codex exec` loaded the skill and ran `hd doctor`. Its automatic review refused `hd run`, because nobody could approve it, and Codex reported the restriction as the new rule instructs.
- No change in the script. The skill is installed again in the six harness folders, so each copy holds the new rule.

## Documentation update (2026-11-20, tag `v0.2.1-docs.1`)

- `README.md` now has the usage instructions: the two methods, the result fields, the common flags and the rules for good results.
- `docs/usage.md` has a short section on the two methods.
- The skill and its version are unchanged from 0.2.1. The installed copies need no update.

## 0.2.1 (2026-11-20)

- No change in behaviour. The version number changes so that the installed copies and the tag agree.
- The skill was installed for the first time on the operator's machine, in six harness folders. `docs/STATUS.md` records the install.

## 0.2.0 (2026-11-20)

The repository is now the skill `harness-dispatch`.

- Added the skill `harness-dispatch`: one script, `hd.mjs`, with no dependencies. An agent in one harness sends a task to another and gets one JSON result.
- Added three targets: Claude Code, OpenAI Codex and Google Antigravity. Dispatch, `--resume`, `--schema`, `--access write` and enforced read access were proved by live runs on Windows 11.
- Added the commands `run`, `list`, `doctor` and `models`, the depth guard, and the path override `HARNESS_DISPATCH_<ID>_PATH`.
- Added the installer `scripts/install-skill.mjs`. It makes a dry run by default and writes a marker file in each folder that it makes.
- Repaired the legacy `coding-plans` command so that it starts (defects D1 and D2 of the assessment).
- Added the user documents in `docs/`.
- Renamed the package to `harness-dispatch` and marked it `private`.
- Known limits: Codex read runs keep the built-in web tool. Antigravity read runs did not test MCP and browser tools. Codex as the caller failed in its Windows sandbox. POSIX is not tested, and two POSIX defects are open (D6, D7).

## 0.1.0

The first Cline provider tool, `coding-plans`: it checks and repairs the Cline providers `claude-code` and `openai-codex-cli`. See [docs/legacy-cline-providers.md](docs/legacy-cline-providers.md).
