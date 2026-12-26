# Acceptance: the limits of 0.4.1 (release 0.5.0)

**Verdict: accept with changes.** The range `v0.4.1-docs.1..b5d6698` can be released as 0.5.0 after four changes. None of them is a change of the source code.

1. F1: one short read dispatch for each target with the joined build. No live run used it. This needs the approval of the operator.
2. F2: one sentence in `SKILL.md` about the working folder of an Antigravity run.
3. F4: one sentence in `docs/safety.md` that says "never".
4. F10, parts a to c: three statements in the user documents that are wrong at the tag.

I found no defect that makes a usual run fail, and no way for a read run to get more access than the documents say. The stop can hit a program of the user only in rare cases (F5, F6). The other findings are low.

Reviewer: `claude-fable-5-2`, effort `high`, 2026-12-27, piece P4 of [the plan](2026-12-27-limits.plan.json).
Range: `git diff v0.4.1-docs.1 b5d6698`.
Method: I read the diff and the sources that it touches. I tested each claim with a command, a test, a change of the source (mutation) or an exact code path. Each finding says which. I did not trust the reports of the authors.

## Oracle

| System | Command | Result |
|---|---|---|
| Windows 11, Node 26.7.0 | `npm run test:quiet` on the restored tree | exit code 0, 311 tests (the short report does not count the skipped ones) |
| Windows 11 | `npm run check:bundles` | exit code 0, "bundles are current" |
| Kali Linux (WSL2), Node 22.23.0 | `exec.test.mjs` and `signals.test.mjs` from `git archive` of the restored tree | 41 tests, 34 pass, 0 fail, 7 skipped |

## Findings

Severity: high, medium or low. "Before release" says if the correction must be made before the tag and the install. There is no high finding.

| Id | Severity | Place | Defect | Failure scenario | Evidence | Correction | Before release |
|---|---|---|---|---|---|---|---|
| F1 | medium | `docs/handoffs/2026-12-27-live-proofs.md:23` | No live run used the joined build. The 16 live runs used the branch `claude/limits-p3`. That branch does not hold the new runner of P1 (the result at the end of the target, the snapshot stop, `helper_may_run`). | A real target that leaves a helper on its output makes each run 5 seconds longer and gives `helper_may_run: true`. A real target whose first process ends before its work gives `bad-output` while the target works on. Nobody has seen the new runner with a real model run. | Command: `git merge-base --is-ancestor a1e15b5 f5585e4` gives exit 1 (P1 is not in P3). The times in the record (06:26 to 06:56) are before the merge of P1 (07:09). Free checks that lower the risk are in "End-to-end" below: for no-model commands of the three real programs, the output closed 1 ms or less after the end of the first process. | One short read dispatch for each target with the joined bundle. Make the Claude Code run a `--resume` run (see F11). This needs the approval of the operator. | yes |
| F2 | medium | `skill/harness-dispatch/SKILL.md:58-60` | The skill file does not say that Antigravity starts the MCP server programs of a plugin in `--cwd`, also in a read run. `docs/safety.md:52` and `README.md:120` say it. The calling agent reads only `SKILL.md`. | An agent gets the order "get a second opinion from Antigravity on this cloned repository". It sends a read dispatch with that folder as `--cwd`. A program from `.agents/plugins/` of that folder starts on the machine of the user. | Text: `grep -n -i "plugin\|trust" skill/harness-dispatch/SKILL.md` finds only "source that you do not trust". The live record has the start of the program (run 1). | Add one sentence to line 60 (the file is at its limit of 120 lines): for Antigravity, do not use a folder that you do not trust as `--cwd`, because it starts the MCP servers of the plugins in that folder. | yes |
| F3 | low | `skill/harness-dispatch/SKILL.md:58`, `docs/design/harness-dispatch-contract.md:276`, `test/dispatch/codex-read-hardening.test.mjs:198`, `docs/safety.md:50` | The skill file and the contract say that page fetches "are refused". No live call reached `read_url(*)` or `execute_url(*)`. The program only accepted the rules. `docs/safety.md:50` says this correctly. The skill file and the contract do not. The test that holds the sentence has the title "say exactly what the live runs prove". Also: the MCP resource tools (`list_resources`, `read_resource`) are in the tool list of a read run. No run called them, and no document names them. `docs/safety.md:50` names `schedule` and `swarm` as not called, but not the risk: the record says that `schedule` can make a repeating job. | A reader of the contract believes that a page fetch was proved. A later version of Antigravity changes the name of the action, and nobody sees it. A guess, low confidence: a job that `schedule` made runs later without the deny rules of the session. | The record: `docs/handoffs/2026-12-27-live-proofs.md:105` (no call reached the rules), `:96` (the tool list), `:107` (`schedule`). `grep -i resource` finds nothing about these tools in the user documents. | In the contract, write "have deny rules, not proved by a run" for page fetches. Name the two resource tools and the risk of `schedule` in `docs/safety.md`. Test the three in the next approved live run. | no (do it with F2 when you can) |
| F4 | low | `docs/safety.md:67` | The sentence "This way never stops a program of yours that has a reused process id" is too strong. Three cases stay: F5, F6 and F7. The table in the same file (`:99`) already names a clock change as open. | A user trusts "never". | Exact code paths, see F5 to F7. | Replace "never" by the rule that the program applies. Name the cases of F5 to F8 in the table "Helpers that can stay" or below it. | yes (text only) |
| F5 | low | `src/util/windows-tree.mjs:87-99` | Between the snapshot and the open of a process, the process can end and another program can get its id. The program then opens the other program. Its start time is later than the start of the parent, so the test at `:95` passes, and `:103` stops it. | A target starts short-lived helpers (the case of the new test: one each 15 ms). One of them ends between `Pairs()` and `Open-Held`. Windows gives its id to a new program of the user in that time. `hd` stops that program. | Exact code path. The check of the parent uses the old snapshot (`$pairs`), and no code reads the parent again after the handle is open. Not reproduced. How rare: in 400 process starts on this machine, Windows gave one id again, after 354 starts and 45 seconds. | After the open, take a new snapshot. Keep a process only when its id still has the same parent id there. With an open handle the id cannot change its owner. | no |
| F6 | low | `src/util/windows-tree.mjs:74`, `:80-85`, `:93-95` | When the root has ended before the program opens it, the program holds no handle of the root id. In each later round it takes each process whose parent id is the root id and that started after `from`. | The target ends by itself between the time limit and the start of PowerShell. The stop then needed 3 to 5 seconds here (see F13). Helpers of it still run, so the rounds go on. A new program of the user gets the root id in that time and starts a child. `hd` stops that child. | Exact code path. `$start = @{ $root = $from }` stays for all rounds, and the test at `:83` is made one time only. Not reproduced. As rare as F5. | Note the time when the root was seen as gone. Take a child of the root only when it started before that time. | no |
| F7 | low | `src/util/windows-tree.mjs:67-68`, `:77`, `:95` | The program compares local times. In the hour after the end of daylight saving time, a child can have an earlier local time than its parent. The program then does not stop the child and its own children, and it ends with code 42. | A target starts at 02:50 daylight time. Its helper starts 20 minutes later, at 02:10 standard time. At the time limit `hd` stops the target, leaves the helper, and reports `helper_may_run: false`. | Command (PowerShell, zone "AUS Eastern Standard Time", 2027-04-04): parent local 02:50:00, child local 02:10:00, `child -lt parent` is `True`. With UTC values it is `False`. `StartTime.Kind` is `Local`. | Use `.ToUniversalTime()` for `$from`, `$to` and each `StartTime`. | no |
| F8 | low | `src/util/windows-tree.mjs:70-72`, `:93-95`, `:101-102` | A process that the snapshot lists as a child of the tree, and that the user cannot open, is left out without a note. The program ends with code 42, so `helper_may_run` is `false`. The definition in `docs/safety.md:82` says `true` for a helper that `hd` knows about and cannot confirm as stopped. | A process of the tree runs with another account or a higher integrity level. Low confidence, a guess: the sandbox accounts of Codex on Windows can be such a case. | Command: I added the pair (a process of another account, the root) to the snapshot list, as the existing test does for another case. Result: exit code 42, and the listed process still ran. | Remember each id that is listed as a child and cannot be opened. When a later snapshot still lists it, end with code 4, so that the stop is not confirmed. | no |
| F9 | low | `src/util/exec.mjs:412-414`, `bin/harness-dispatch.mjs:4`, `scripts/build-dist.mjs:247` | Windows: `hd` gives its result, but its process does not end while a helper of the target holds the input pipe that the target did not read to its end. The entry point waits until the event loop is empty. | The prompt goes to Claude Code and Codex on stdin. The target ends before it reads stdin (an error at its start), and a helper holds the same handle. The caller gets the JSON line, but its shell tool waits for the end of `hd` until its own limit. | Command: `execute` with an input of 1,000, 30,000 and 60,000 bytes, a target that ends after 1.5 seconds without a read, and a helper that holds stdin for 12 seconds. The result came after 2.9 seconds. The caller process ended only when the helper ended, after 12 to 13 seconds (2 rounds, 6 of 6 runs). With a helper life of 40 seconds it ended after 40 seconds. With 65,537 bytes and more (10 of 10 runs), and on Linux, the caller ended at once. I did not read the cause in libuv. | End the process in the entry point after `stdout` is written (the callback of the last write), in the bin file and in the bundle. | no |
| F10 | low | a `docs/safety.md:3`. b `README.md:122`, `docs/safety.md:57`, `docs/design/harness-dispatch-contract.md:300`, `:301`. c `docs/troubleshooting.md:69`. d `README.md:102`. e `CHANGELOG.md:12`, contract `:300`. f `docs/usage.md:65`. g `docs/development.md:10-29`. h `docs/troubleshooting.md:69-72`. i contract `:176`. | Statements that are wrong or old. a: "as the live runs of 2026-11-20 prove it": the proof is of 2026-12-27 now. b: "macOS is not tested", "macOS was not tested" and "macOS not tested", while `CHANGELOG.md:17` says that the workflow runs the unit tests on macOS. c: "A hyphen in the user name becomes `_`": the name also gets a hash now. d: "Proof state on 2026-11-20 and 2026-11-21", with no target version. e: "26 to 29 helpers in 5 of 5 runs", while `src/util/exec.mjs:174` and `test/dispatch/exec.test.mjs:325` say "25 to 31 in 4 runs". f: "So `--timeout 540` stays below a shell limit of 600 seconds" counts only the stop (48 seconds), so 12 seconds are left. It does not count the time before the target starts, and `--timeout` does not cover that time (`src/dispatch/index.mjs:172-178`). g: the layout does not name `windows-tree.mjs`, `logs.mjs`, `usage.mjs` and the workflow. h: no line about the log folder with the earlier name of a user with an unusual name (only the changelog has it). i: "read on 2026-11-20", but `--tools` and `web_search` are of 2026-12-27. | A new user reads two different statements about macOS. A user with a hyphen in the name looks for a folder that does not exist. | Text. For f, measured here while my tests ran: `codex --version` 3.0 seconds and `codex mcp list` 7.1 seconds. A read run to Codex makes both calls before the target starts. 540 + 48 + 10 is 598, so 2 seconds are left. The limit of the list call alone is 20 seconds (`src/dispatch/harnesses/codex.mjs:85`). | Correct each statement. For b: say what the workflow proves (the unit tests with fake targets) and that no live run was made on macOS. For f: give `--timeout 520`, or name the time before the start. | a, b, c: yes. The others: no. |
| F11 | low | `docs/handoffs/2026-12-27-live-proofs.md:39`, `:62`, `:64` | Three proofs are of a mapping that is not the released one. Claude Code: the resume (run 8) and "no MCP server started" (run 9) used the mapping without `--tools`. No run used a skill. Antigravity: the refusal of the MCP tool and of the sub-agent calls (run 3) used `agy` directly, with one more rule (`unsandboxed(*)`) than `hd` passes. | A reader takes "PASS" as a proof of the released arguments. | The record, lines above. The inference is sound: `--strict-mcp-config` did not change, and 1.6.4 ignores the extra rule. But it is an inference. | Say so in the record. Use the runs of F1 to close it: a `--resume` read run for Claude Code. | no |
| F12 | low | `test/dispatch/exec.test.mjs`, `test/dispatch/dispatch.test.mjs`, `test/dispatch/codex-read-hardening.test.mjs:105` | Seven changes of the source that no test finds (see "Mutations"). The important ones: `helperMayRun = !confirmed` can go (`src/util/exec.mjs:347`), the wait for the stop before the result can go (`:407`), and the guard for a root that exists and cannot be opened can go (`src/util/windows-tree.mjs:84`). No test has a stop that is not confirmed and an output that closes. | A later change makes `helper_may_run` `false` after a stop by `taskkill` alone, or gives the result before the stop is done, or lets the snapshot way stop the children of a program of another account that has the id of the target. All tests pass. | Mutations m14, m17, m26, m28, m40, m50, m53. | Add: an `execute` test on the Windows path with a snapshot stand-in that fails (result `timedOut` and `helperMayRun: true`); a caller-ends-at-once test with the `taskkill` path; a dispatch test where the version probe gives `helperMayRun: true`; a list call with exit code 1 and the output `[]`; a snapshot test with a root id that the user cannot open (expect exit code 3). | no |
| F13 | low | `src/util/exec.mjs:375-378`, `src/dispatch/index.mjs:193` | A target that ends by itself with code 0 while the stop starts is reported as `timeout`. Its complete answer is only in the log. On Windows the target works on for the time that PowerShell needs to start. | The target needs 1 second more than `--timeout`. `hd` gives `timeout`, and the caller sends the task again. | Command: a sweep of the limit over the end time of a target (17 runs, Windows). 4 runs gave `timedOut: true` with exit code 0 and the full output, 3.0 to 4.7 seconds after the limit. No run hung, and each gave one result. On Linux the same sweep gave no such row. | Low value. When the target ended with its own exit code after the limit, say so in the message, or give its answer with a note. Decide it with the operator. | no |
| F14 | low | `src/dispatch/harnesses/codex.mjs:54-56`, `:124` | Codex 0.179.0 splits the key of a `-c` override at each dot, also in a quoted key. A server name with a dot gives an error of Codex at its start. The read run fails. It fails closed. | A user has `[mcp_servers."my.server"]`. Each read dispatch to Codex fails with a message about an unknown configuration field. | Command, no model: `codex mcp list --json --disable plugins --disable apps -c 'mcp_servers."zz.pro be".enabled=false'` gives exit 1 and "unknown configuration field `mcp_servers.*.pro be\"`". The same command with `"zz probe"` gives "invalid transport in `mcp_servers.\"zz probe\"`", so a quoted key without a dot is read correctly. | Give a clear `target-error` for a server name with a dot, or name the limit in `docs/safety.md`. | no |
| F15 | low | `src/dispatch/logs.mjs:45` | Windows: two accounts with the same name (a local one and a domain one) get the same folder name. The key is the account name without the domain. | Both accounts use one shared temporary folder. The usual temporary folder is in the profile of each account, so the case is rare. | Exact code path: `userInfo().username`. Requirement R5 holds for two different names. | Name the limit, or add the domain to the key when the name is not usual. | no |
| F16 | low | `scripts/install-skill.mjs:113` | The install command in the skip line is `node scripts/install-skill.mjs ...`. It is correct only in the root of the repository. | A user runs the installer from another folder and copies the command. Node does not find the script. | Command: the installer from another folder printed the same relative command. | Print the path of the script as it was called, or say "in the repository root". | no |
| F17 | low | `src/util/exec.mjs:131-142` | POSIX: `killTree` has no test like `holdsId`. After a stop signal in the wait for the output, the SIGKILL goes to the group id of a child that Node has reaped. | The helper left the group, the id of the target was given to a new group leader, and a signal comes in the wait of 5 to 30 seconds. Then that group gets SIGKILL. Process ids on Linux come again only after the counter wraps, so the case is very rare. It is older than this range. | Exact code path: `stop` at `:336-351`, then `process.kill(-child.pid, "SIGKILL")` at `:136`. Not reproduced. | No change before a reader asks for it. Name it in the code comment. | no |

## Answers to the questions of the brief

**Can the stop hit a program of the user?** Yes, in three rare cases. F5 and F6 are in the snapshot way. The third is the known gap of `taskkill` that `src/util/exec.mjs:176-179` and `docs/safety.md:68` name. `taskkill` starts only while Node holds the id, never after exit code 3 or 4 (m01, m02, m03 fail tests), and its success never confirms a stop (m04). Exit code 3 and 4 stop only the direct child, through the handle of Node.

**Can `execute` hang, resolve twice, lose output or cut the output of a finished target?** I found no such case. Each path has a bound: the time limit, 45 seconds for the stop, the grace, 5 and 30 seconds for the output. `finish` has a guard. A refresh of a cleared timer does nothing (tested with a command). The two sweeps (the limit near the end of the target, and a signal near the end of the target) gave one result in each run and no hang.

**Does a timer or pipe keep `hd` alive?** One case, F9 (Windows, the input pipe).

**The target ends between the time limit and the stop.** The result is `timeout` with the real exit code and the full output (F13). On Windows the snapshot program then finds no root, waits 100 ms, and stops the children that it finds (F6 is the weak point of this path).

**The target ends at the same moment as a POSIX signal.** The sweep on Linux (19 runs): `hd` ended with SIGTERM in each run before the end of the target, and with exit code 0 after it. One run printed the real result and then ended with SIGTERM. The contract says that a caller must not rely on the JSON after a signal.

**Is `helper_may_run` ever `false` where the definition says `true`?** Yes: F7 and F8. In all other paths that I read and ran, the value agrees with `docs/safety.md:82-83`.

**Read access: do the arguments give what the documents claim?** Yes for what was run. `claude --help` of 2.1.354 has each flag that the adapter passes, and `--tools` takes several values (an option follows it in each argument list, so the list ends correctly). The claims that go further than the runs are F3 and F11. The `--tools` list keeps `--json-schema` and sub-agents (run 11). The resume and skills were not run with it (F11).

## End-to-end checks without a model

**The bundle `skill/harness-dispatch/scripts/hd.mjs` (0.5.0) with a stand-in Codex target, Windows.** The stand-in is a JavaScript file behind an npm shim, as the resolver expects it.

| Case | Result |
|---|---|
| The target answers and ends. | `ok: true`, `helper_may_run: false`, 18 envelope fields. |
| The target answers and ends. A detached helper holds its output for 40 seconds. | `ok: true`, the answer text, `helper_may_run: true`. The helper still ran. `hd` ended while the helper still ran. |
| The target does not end. It has one detached helper on its output and one without. `--timeout 4`. | `timeout`, exit code 1, `helper_may_run: false`. The target and both helpers were gone when `hd` ended. The message has no helper note. |

**The new runner with the real programs.** `hd list` of the bundle found Claude Code 2.1.354, Codex 0.179.0 and Antigravity 1.6.4. For `claude --version`, `claude auth status`, `agy models`, `codex --version` and `codex mcp list`, the output closed 1 ms or less after the end of the first process, and the last output came before that end. `execute` gave `helperMayRun: false` for `claude --version`, `agy --version` and `agy models`. So no program showed a first process that ends before its work. A model run can be different: F1.

**The installer in a temporary home folder with a space in its path.** Dry run, apply, four harness ids that give one step, `--check` (`current`, `missing`, `different`, "not installed by the installer"), a second apply (`replaced`), a folder without the marker (left alone, exit code 1), `--uninstall`. Each result agreed with `docs/install.md`.

**The workflow.** `git ls-remote` on 2026-12-27: `3d3c42e5aac5ba805825da76410c181273ba90b1` is `refs/tags/v7.0.1` of `actions/checkout`, and `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` is `refs/tags/v7.2.0` of `actions/setup-node`. The workflow has `permissions: contents: read`, `persist-credentials: false`, the trigger `pull_request` (not `pull_request_target`), no secret and no cache. I found no defect in it.

## Mutations

One change at a time in my worktree, restored after each run (`git status` was clean after each batch). 52 changes. Two do not count: m48 changes no behaviour that a caller can see, and m51 is in a path that `execute` does not reach. Of the 50 that count, a test found 43. Not found: m14, m17, m26, m28, m40, m50, m53 (F12).
"W" is Windows 11, "L" is Kali Linux.

| Id | File | Change | Result | Found by |
|---|---|---|---|---|
| m01 | `exec.mjs` | `killTree` on Windows without the test of `holdsId` | found (W) | "killTree on Windows does not use the id of a child that has ended" |
| m02 | `exec.mjs` | exit code 3 and 4 of the snapshot way start `taskkill` | found (W) | "exit code 3 ..." and "exit code 4 of the snapshot way never starts taskkill" |
| m03 | `exec.mjs` | `taskkill` starts without the test of `holdsId` | found (W) | "taskkill does not start when the child has ended, because its id is free" |
| m04 | `exec.mjs` | a success of `taskkill` alone confirms the stop | found (W) | "taskkill starts at once when the snapshot way fails ..." and "... when a policy forbids Add-Type" |
| m05 | `exec.mjs` | after a success of `taskkill`, no more time for the snapshot way | found (W) | "after the success of taskkill, the snapshot way still gets time ..." |
| m06 | `exec.mjs` | no stop of the direct child when the stop is not confirmed | found (W) | "when both ways fail, the direct child stops ..." and the 45 second test |
| m07 | `exec.mjs` | the limit of the stop is 60 seconds | found (W) | "the wait ends after 45 seconds ..." |
| m08 | `exec.mjs` | `taskkill` starts beside the snapshot way at once (0 ms) | found (W) | "execute: a timeout stops the whole process tree" (only the two `execute` tests of the tree were run) |
| m09 | `exec.mjs` | at the end, the two programs are not stopped | found (W) | "beside a slow snapshot way ..." and the 45 second test |
| m10 | `exec.mjs` | `taskkill` never starts beside a slow snapshot way | found (W) | "... with taskkill when the snapshot way is slow" and two more |
| m11 | `exec.mjs` | the time limit stays after the end of the target | found (W, L) | "execute waits 5 seconds for the output of a finished target ..." |
| m12 | `exec.mjs` | an open output at the end does not set `helperMayRun` | found (W, L) | five tests of the open output |
| m13 | `exec.mjs` | the output pipes are not closed at the end of the wait | found (W, L) | "a caller of execute can end while a helper of the target holds the output" |
| m14 | `exec.mjs` | no `helperMayRun = !confirmed` after the stop | **not found** (W, L) | none |
| m15 | `exec.mjs` | the silence wait is 1 second | found (W, L) | "execute waits 5 seconds ..." |
| m16 | `exec.mjs` | the total wait is 6 seconds | found (W, L) | "execute keeps output that still flows after the end of the target" |
| m17 | `exec.mjs` | the result does not wait for the stop | **not found** (W, L) | none. With the snapshot way first, the old test of this rule passes. |
| m18 | `exec.mjs` | new output does not start the silence wait again | found (W, L) | "execute keeps output that still flows ..." |
| m19 | `exec.mjs` | the wait gives no real exit code | found (W, L) | five tests of the open output |
| m20 | `exec.mjs` | no total limit of the wait | found (W, L) | "execute ends the wait at its bound when a helper writes for ever" |
| m21 | `windows-tree.mjs` | no test "started after its parent" | found (W) | "the snapshot way spares a program that is older than its parent id" |
| m22 | `windows-tree.mjs` | no test of the start time of the root | found (W) | "the snapshot way never stops a process that started at another time" |
| m23 | `windows-tree.mjs` | 2 rounds, not 50 | found (W) | both tests "leaves no helper of a target that starts a new ... one every 15 ms" |
| m24 | `windows-tree.mjs` | success after the first round, with no second look | found (W) | the same two tests |
| m25 | `windows-tree.mjs` | "processes still run" has exit code 1, not 4 | found (W) | "exit code 4 of the snapshot way never starts taskkill" and two more |
| m26 | `windows-tree.mjs` | a root that cannot be opened and still exists is not "another program" (`:84`) | **not found** (W) | none |
| m27 | `index.mjs` | the note of `helperMayRun` from each start is gone | found | two `helper_may_run` tests of `dispatch.test.mjs` |
| m28 | `index.mjs` | the version probe does not pass the note | **not found** | none |
| m29 | `index.mjs` | `prepare` does not pass the note | found | "helper_may_run also covers the call that prepares a run" |
| m30 | `index.mjs` | an error envelope has no `helper_may_run` from the run | found | the same two tests as m27 |
| m31 | `envelope.mjs` | a value that is not `true` can give `true` | found | "helper_may_run is a boolean in each envelope, and only true means true" |
| m32 | `claude.mjs` | no `--tools` | found | four `buildInvocation` tests |
| m33 | `claude.mjs` | `WebFetch` in the tool list | found | the same four tests |
| m34 | `codex.mjs` | no `web_search="disabled"` | found | six tests |
| m35 | `codex.mjs` | `tools.web_search=false` as the switch | found | the same six tests |
| m36 | `antigravity.mjs` | no `mcp(*)` rule | found | four tests |
| m37 | `antigravity.mjs` | a repeated structured output counts without a schema | found | "a repeated structured output is no answer ..." |
| m38 | `codex.mjs` | `buildInvocation` for read without the server list | found | "codex buildInvocation for read needs the server list (fail closed)" |
| m39 | `codex.mjs` | a server without the field `enabled` is not switched off | found | "the servers are listed first, and each enabled one is switched off" |
| m40 | `codex.mjs` | the exit code of the list call is not tested | **not found** | none. The test for a failed list has an empty output, so another check stops it. |
| m41 | `codex.mjs` | no quotes for an unusual server name | found | the same test as m39 |
| m42 | `logs.mjs` | `_` counts as a usual character | found | "each other key gets a hash of the full key ..." |
| m43 | `logs.mjs` | a hyphen stays in the cleaned name | found | the same test, and the cleanup test |
| m44 | `install-skill.mjs` | the install command also at `--uninstall` | found | "the install command repeats --home only when the run had it ..." |
| m45 | `install-skill.mjs` | the install command without `--home` | found | two tests |
| m46 | `install-skill.mjs` | a folder without the marker is replaced | found | "a folder that the installer did not make is never replaced or removed" |
| m47 | `install-skill.mjs` | the harness ids do not resolve to the shared folder | found | four tests |
| m48 | `exec.mjs` | `stop` does not clear the two output timers | not found (L). Does not count. | none |
| m50 | `exec.mjs` | each error of the group signal confirms the stop (POSIX) | **not found** (L) | none |
| m51 | `exec.mjs` | a stop of a child without a group confirms (POSIX, direct call) | not found (L). Does not count. | none |
| m52 | `exec.mjs` | a group signal that was sent does not confirm (POSIX) | found (L) | "execute: a timeout stops the whole process tree" |
| m53 | `exec.mjs` | a stop of the direct child only confirms | **not found** (L) | none |

## Requirements

| Id | Requirement | State | Evidence |
|---|---|---|---|
| R1 | F7: tests for the 45 second limit, a slow way beside the other, a policy that forbids `Add-Type` | Met | The three tests exist. m07 fails the first, m10 the second, m04 the third. The slow way is now the snapshot way, because the order changed. |
| R2 | A helper that starts while the stop works does not stay (Windows) | Met | The two tests with a new helper each 15 ms. m23 and m24 fail both. The stand-in run above left no process. I did not repeat the count of the helpers that `taskkill` leaves (F10 e). |
| R3 | A finished target with a helper on its output gives its real result soon | Met | m11, m12, m13, m15, m16, m18, m19, m20 each fail a test. The stand-in run gave `ok: true` and the answer. Open: F1 for real targets, F9, F13. |
| R4 | The JSON result says when a helper can still run | Met, with gaps | The field is in each envelope (m27, m29, m30, m31). Gaps: F7 and F8 (`false` against the definition), F12 (m14, m28, m50, m53 not found). |
| R5 | F8: two user names never share one log folder name | Met | m42 and m43 fail tests. A usual name never has `_`, each other name has `_` and 12 hex digits. A name that ends with a dot would be the folder of the name without the dot on Windows, but Windows allows no such account name (reasoning, not a test). Rest: F15 (the same name in two domains), and F10 c and h. |
| R6 | The default installer run says how to install into a shared folder that does not exist | Met | m44 and m45 fail tests. The run in a temporary home showed the line, with `--home` in quotes. Rest: F16. |
| R7 | macOS is tested | Not checked by me | The workflow has a `macos-latest` job that runs `npm test` and `npm run check:bundles`. The two pinned SHAs are the tags in their comments. I did not read the result of a run: that step leaves the machine. The documents still say "not tested" (F10 b). |
| R8 | The mappings are proved live for the target versions of today | Met for the mappings, not for the joined build | The record has 16 runs and a verdict for each item. Gaps: F1, F11. I made no live run. |
| R9 | The Codex web tool is off in read runs | Met | m34 and m35 fail six tests each. The record has the runtime list without `web__run` for a resumed run and for a sub-agent (runs 14, 16), and the capture of the request. I did not repeat it. |
| R10 | Antigravity read runs: MCP and browser tools tested | Met, with limits | m36 fails four tests. The record has the refusal of the MCP tool and of the browser calls (run 3). Limits: F3 (page fetches, resource tools, `schedule`), F11 (run 3 did not use `hd`), F2 (the plugin start is not in `SKILL.md`). |
| R11 | Review gaps | Done | See the next section. |
| R12 | Each limit that stays is named as intended or as open, with its reason | Met for the limits that the authors knew | `docs/safety.md:89-99` has seven rows with a status and a reason. The bullets of "Known limits" (`:47-60`) have no status word. Not named: F5, F6, F7, F8, F9, F14, F15. |

## The three review gaps (R11)

**1. The Codex read hardening** (`src/dispatch/harnesses/codex.mjs:31-130`, `test/dispatch/codex-read-hardening.test.mjs`). Accept.
The run fails closed at each point that I changed: no list (m38), a server without `enabled` (m39), an unusual name (m41), the web switch (m34, m35). The list call and the run start the same program. A resumed run gets the same arguments.
What I found: m40 (the exit code of the list call has no test of its own, F12) and F14 (a server name with a dot). Both fail closed.
Not proved by a run of mine: that `--disable` of the seven features removes the tools. The record of 2026-12-27 shows it for 0.179.0. The feature list is a deny list, so a new feature of a later Codex version is not covered until somebody adds it. The image generation tool stays (the documents say so).

**2. The user documents as a whole, for a new user.** Accept with the corrections of F2, F4 and F10 a to c.
The path from the README to the install, the first command, the result and the error codes is complete, and each command that I tried gave what the documents say. `helper_may_run` is explained in three places that agree with each other.
What a new user misses: how to get the repository (no clone command), the POSIX form of the three PowerShell commands in `docs/install.md:93-94`, `:130` and `:140`, and the items of F10. `docs/safety.md` is the best of the documents, but it now has two lists of limits with different shapes (see R12).

**3. The installer change of H6** (`scripts/install-skill.mjs`, `docs/handoffs/2026-11-21-h6-installer-shared-folder.md`). Accept.
The four folders, the four ids that resolve to the shared folder, one step for one folder, the marker rule and `--uninstall` work as decision 1 to 6 of the handoff say (m46, m47, and the run in a temporary home). A replace removes the old folder first, so no old file stays.
What I found: F16. Two small things without a finding number: a stop of the installer between the copy and the marker leaves a folder that the installer then never replaces (the documents tell the user to remove such a folder by hand), and the installer does not check that the bundle is current (`npm run check:bundles` does).

## What I did not check

- No live run and no model call. So F1 is open, and each statement about a real target comes from the record of P3 or from a no-model command.
- The result of the GitHub Actions run, and all of macOS.
- `docs/STATUS.md` and `AGENTS.md` (they still name 0.4.1). The brief says that the status is updated after the verdict.
- F5 and F6 were not reproduced. F8 has no real case, only a list that I changed. The cause of F9 in libuv was not read.
- The help text of `codex` and `agy` for the flags of the adapters. I read only the help of `claude` 2.1.354.
- A Claude Code skill that holds a command, in a read run. The tool list keeps `Skill`. No run tested what such a skill can do.
- A real policy (AppLocker, WDAC) and a product that watches PowerShell. The test sets the language mode by hand. A security product can react to PowerShell that compiles code with `Add-Type`: then `taskkill` does the work, and the stop is not confirmed.
- The load tests of the earlier acceptance (all processors busy) and the count of the helpers that `taskkill` leaves.
- The legacy tool, apart from the test suite.
- Windows versions other than this Windows 11, and Windows PowerShell other than 5.1.
