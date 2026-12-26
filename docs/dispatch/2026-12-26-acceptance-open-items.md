# Acceptance: the open items of 0.4.0 (release 0.4.1)

**Verdict: accept with changes.** The range `de1e080..776065d` can be released as 0.4.1 after the correction of F1 (documents only).
No finding in the changed source blocks the tag. F2 is older than this range. It does not block 0.4.1, but it can hurt a user: correct it next.

Reviewer: `claude-fable-5-2`, effort `xhigh`, 2026-12-26, piece S3 of [the plan](2026-12-26-open-items.plan.json).
Method: I read the diff, tested each claim with a command, and ran 27 changes of the source (mutations) against the tests in scratch copies. I did not trust the reports of the authors.

## Oracle

| System | Command | Result |
|---|---|---|
| Windows 11, Node 26.7.0 | `npm test` | 278 tests, 263 pass, 0 fail, 15 skipped |
| Windows 11 | `npm run check:bundles` | `bundles are current`, exit 0 |
| Kali Linux (WSL2), Node 22.23.0 | the whole suite from `git archive 776065d` | 278 tests, 264 pass, 0 fail, 14 skipped |
| Both systems at the same time, 6 load programs added | the whole suite | the same counts, 0 fail |

The skips are: 8 opt-in live tests, 6 signal tests and 1 mode test (Windows), 6 Windows rules (Linux). The link tests ran on both systems. No skip hides a defect.

## The seven items

| # | Item | State | Evidence |
|---|---|---|---|
| 1 | `doctor` probes in series | Closed | `src/dispatch/index.mjs:230`, `:253`. A serial `doctor` or `list` (M01, M02) fails 2 tests each, on both systems. The order stays. Real `hd list`, 3 runs each: 3.4 to 3.7 s (0.4.0), 2.9 to 4.1 s (0.4.1). So fast targets gain nothing and lose nothing. |
| 2 | Logs stay when the private folder cannot be made | Closed | The `-XXXXXX` folders are cleaned (M04 to M06 found). No folder: the run stops before the target (M08 found, and F3). What stays: the old folder of a user name with a hyphen (in the changelog). |
| 3 | `--check` ignores extra files | Closed | An extra file and a link give `different` (M09, M10b found). A fresh `--apply` of all four targets on a scratch home gives `current` four times. See F4. |
| 4 | Missing tests (F9) | Closed | No owner check (M03), a delete error that stops the cleanup (M20), a wrong slow-copy note (M21): each fails a test. A refused link is now a skip with its reason. |
| 5 | Cost cap after file changes | Closed, live proof not repeated | The fixture has no account data. Its `total_cost_usd` equals `modelUsage.costUSD` (0.01229264), and `modelUsage` has the counts of the last model call. Without the cap mapping (M22), 2 tests fail. |
| 6 | POSIX was only read | Closed for Linux. macOS is open (the documents say so). | The suite passes on Linux. I sent signals to the bundle `hd.mjs` with fake targets (S1 to S6 and S9 below). A folder of root with the name `harness-dispatch-1000` was refused: the new folder had mode 700 and uid 1000. |
| 7 | Race of `exec.test.mjs` | Closed | The tests have no fixed start limit now. Under load: the two new tree tests passed in 33 of 33 file runs, and the old test failed in 1 of 88. The old grace order (M25) fails the new test. See "Limits". |

**Signals on Linux, bundle `hd.mjs`.** S1 SIGTERM in a run: `hd` ended with SIGTERM after 138 ms, target and helper gone, 1 log, 1 use record, no `run-*` folder. S2 SIGINT in `doctor`: 67 ms, 3 probes gone, no new start.
S3 SIGTERM in the Codex list call: 137 ms, the run did not start. S4 SIGHUP while `hd` waits for stdin: 26 ms. S5 a helper with its own session: `hd` ended after 1048 ms, the helper ran on (documented). S6 `nohup` gives no protection (documented). S9 two SIGTERM 30 ms apart: the shell printed `code 143`.
**Windows, bundle `hd.mjs`, fake target.** `--timeout 6`: `timeout`, `duration_ms: 6635`, target, helper and detached helper gone at the result. A kill of `hd`: target and normal helper gone, the detached helper ran on (documented).
**The product fault.** A caller that ends at once after a timeout result (grace 1 ms): 0.4.0 left the grandchild in 2 of 2 runs, 0.4.1 in 0 of 2.
**Legacy tool.** `node bin/coding-plans.mjs doctor` gives exit 0 and the same 17 lines in 0.4.0 and in 0.4.1 (times apart). The output was compared and not printed.

## Mutations

27 valid changes, 23 found by a test. Not found: M11, M12, M16, M28 (see F7). Two more changes were not valid (M10, M26) and do not count.
The changes: M01, M02 serial `doctor` and `list`. M03 no owner check. M04 no cleanup of the `-XXXXXX` folders. M05 no `keep`. M06 no age check of the folder. M07 the hyphen kept. M08 the plain folder after an error. M09 `--check` ignores extra files. M10b `--check` follows a link. M11 `close` does not wait for `taskkill`. M12 `taskkill` not detached. M13 no handlers. M14 a new child after a signal. M15 no 2 second limit. M16 no end at once without a child. M17 an exit code and not the signal. M18 no tree stop on a signal. M19 no group kill. M20 a delete error stops the cleanup. M21 the slow-copy note always plural. M22 no cap mapping. M23 a second signal ends `hd`. M24 the handlers stay. M25 the grace starts before `taskkill` ends. M27 no `chmod` of a loose folder. M28 the `taskkill` limit never resolves.
A change that stops the tree kill makes each tree test fail after its wait of 60 seconds (M25: 76 s for the file). For that reason M19 passed the 100 second limit of the Linux runner. No test waits without a limit (by reading: waits of 60 s, test limits of 120 and 170 s). After each load run, 0 test processes stayed.

## Findings

### F1 (medium, documents): the README and the status contradict the release. Correct before the tag.

- **Where:** `README.md:122`, `docs/STATUS.md:15` and `:138`, `CHANGELOG.md:5-17`.
- **Claim:** `README.md:122`: "Only Windows 11 was tested. Two POSIX defects are open." `docs/STATUS.md:15`: "`0.4.1` on `main`, tag `v0.4.1`".
- **Evidence:** `docs/safety.md:53` says "Two POSIX defects are corrected and proved". `git tag -l v0.4.1` prints nothing. `git branch -a --contains 776065d` prints `claude/open-items` and this branch, not `main`. The 0.4.1 section of the changelog has no line about this acceptance. The 0.4.0 section has one.
- **Scenario:** a reader of the public README does not use `hd` on Linux. A reader of the status looks for a tag that does not exist.
- **Smallest fix:** put the text of `docs/STATUS.md:87-88` in `README.md:122`. Make the tag after the corrections. Add the acceptance line to the changelog.

### F2 (medium, Windows, older than this range): at the time limit, `hd` can call `taskkill` with the process id of a target that ended earlier

- **Where:** `src/util/exec.mjs:182-188` (`stop`), `:86-88` (`killTree` reads `child.pid`), `:239-244` (the result waits for `close`).
- **Claim:** `docs/safety.md:59`: "`hd` stops the target and its helper processes, and then it gives the result."
- **Evidence:** a script target printed its answer, started a detached helper that kept its `stdout`, and ended after 0.3 s. I called `execute(..., { timeoutMs: 6000, killTree: true })`, with the `taskkill` call recorded and replaced by a harmless command. Output: `targetGoneAtMs 677`, `taskkill ["/PID","39776","/T","/F"] at 6071 ms`, `resultAtMs 9349`, `timedOut true`, `stdout {"answer":"done"}`, `helperAlive true`. Version 0.4.0 gives the same. A second command shows `child._handle` is `null` after `exit`: Node does not hold the process, so Windows can give the id to a new process.
- **Scenario:** a target ends and leaves a helper that holds its output pipe. `hd` waits for the full `--timeout`, reports `timeout` for a task that is done, and runs `taskkill /T /F` on the old id. If Windows gave that id to another program of the user in that time, `hd` kills that program and its tree. I guess that this is rare: I saw no real target that leaves such a helper.
- **Smallest fix:** in `stop`, on Windows, when `child.exitCode !== null || child.signalCode !== null`, do not call `killTree`. Close the pipes and finish. Add this case as a test. Not necessary for the tag.

### F3 (low): a run with a temporary folder that cannot be used worked in 0.4.0 and fails in 0.4.1

- **Where:** `src/dispatch/index.mjs:131-137`. **Claim:** `CHANGELOG.md:13`: the result is `target-error` and the target does not start.
- **Evidence:** Linux, a fake Claude that prints `real-ok.stdout.json`, `TMPDIR` with mode 555. 0.4.0: `exit 0, ok true, log_file null`. 0.4.1: `exit 1, target-error, "hd cannot make a private log folder ... (EACCES)"`, 0 starts. Windows, `TEMP=Q:\no-such-drive\tmp`: the same difference (`ENOENT`).
- **Scenario:** a caller with a read-only or full temporary folder loses the `claude` and `antigravity` runs that worked without a log. The code means "the target failed", so the caller can try the next target and fail again.
- **Smallest fix:** none for the tag: the message is clear, the change is safe and it is in the changelog. `target-error` is the nearest code of the contract. Later: name this case in the "do not retry" text of `SKILL.md`.

### F4 (low): `--check` says `different` for each copy when the source folder holds a file that git ignores

- **Where:** `scripts/install-skill.mjs:143-155` (`fileList` of the source), `:198` (`cpSync`). **Claim:** `docs/install.md:65`: run `--apply` to update a `different` copy.
- **Evidence:** a scratch copy of the repository with `skill/harness-dispatch/.DS_Store` and `scripts/debug.log` (both in `.gitignore`), and a scratch `--home` with four fresh copies. `--check` printed `different` four times, exit 1. `--apply` then put both files in the harness folder. A CRLF copy of `SKILL.md` gives `different`, which is correct.
- **Scenario:** Finder or a tool leaves a file in the skill folder. Each check then tells the operator to install again, and the install puts that file in each harness.
- **Smallest fix:** take the wanted list from the two shipped files (`SKILL.md`, `scripts/hd.mjs`), and copy only those.

### F5 (low): at full CPU load the time advice has less margin than the documents say

- **Where:** `skill/harness-dispatch/SKILL.md:103`, `:116`, `docs/usage.md:61`, `:64`, `src/dispatch/resolve.mjs:293`.
- **Claim:** `--timeout 540` fits a shell limit of 600 seconds. `doctor` fits 180 seconds. The comment: "60 + 45 = 105 seconds, under the 120 seconds".
- **Evidence:** after a timeout, the result now waits for `taskkill`: at most 30 s (`KILL_LIMIT_MS`) and then 3 s (`graceMs`). Measured here (about 8 of 12 cores busy): 0.6 to 1.2 s in 4 runs. So the usual case is good. Worst case by the code: a run gives its result 573 s after the start of the target, plus the start time. `doctor` needs 60 + 45 + 20 s and three stops: 128 s on an idle machine, up to 224 s.
- **Scenario:** at full load, the shell stops `hd` before the `timeout` envelope. The caller gets no result and no `--out` file.
- **Smallest fix:** write `--timeout 500` in the two documents, and correct the comment at `resolve.mjs:293`.

### F6 (low): the `timeout` message says "The process tree was stopped." when `hd` did not confirm the stop

- **Where:** `src/dispatch/index.mjs:185`, `src/util/exec.mjs:99-119`.
- **Evidence:** with `SystemRoot` set to a folder without `taskkill.exe`: result after 113 ms, `timedOut true`, the grandchild ran on. With `KILL_LIMIT_MS` set to 300 in a scratch copy and a caller that ends at once: result after 483 ms, the grandchild ran on. `killTree` has both facts (`done(false)`, the limit) and drops them.
- **Scenario:** the caller believes the message and starts the task again, while a helper of the first run still writes files.
- **Smallest fix:** let `killTree` resolve to `true` or `false`. In the other case write "The stop of the process tree was not confirmed."

### F7 (low, tests): four changes of the source that no test finds

- **Evidence:** M11: `close` does not wait for `taskkill` (`exec.mjs:242`). M12: `taskkill` is not detached (`:110`). M16: no end at once without a child (`:302`): the test at `signals.test.mjs:153` also passes when the end comes after 2 s. M28: the 30 second limit never resolves (`:116-119`): no test reaches the limit. No test sends a signal to the bundle. I did that by hand (S1 to S6, S9).
- **Smallest fix:** one test with a slow fake `taskkill.exe` through `SystemRoot`, and a time bound in the test at `:153`.

### F8 (low): two Windows users can get one folder name, and the hyphen change leaves old logs

- **Where:** `src/dispatch/logs.mjs:58-61`.
- **Evidence:** `logFolderName` gives `harness-dispatch-a_b` for `a-b` and for `a_b`, `harness-dispatch-Jos_` for `José` and `Josè`, and `harness-dispatch-__` for each name of two CJK characters.
- **Scenario:** only when two users share one `TEMP`, which is not the default. Windows has no owner check, so each user then cleans the old logs of the other. Version 0.4.0 kept the hyphen. The old folder of a user name with a hyphen is not cleaned (the changelog says: delete it by hand).
- **Smallest fix:** none for the tag. Later: add a short hash of the full name when a character was replaced.

## Documents

- `SKILL.md` has 119 lines (limit 120). `git ls-files --eol` gives `i/lf w/lf` for the changed documents.
- `docs/STATUS.md:18` (test counts) agrees with my runs. The cache write counts of `docs/usage.md` (43,412 and 43,774) agree with the fixture.
- `docs/safety.md:62` and `:70` name tests of 2026-12-26 that are not in the repository. I repeated the Node part of `:70` (see above). I did not repeat the `cmd.exe` part and the "every 15 ms" part.
- The changelog numbers "14 of 18", "0 of 12", "13 of 24" and "0 of 54" are from the load of the authors. The repository has no command that repeats them. My numbers are in item 7.

## Limits of this review

- No live run and no model call. The live proof of the cost cap was not repeated. `hd list` ran 12 times on the real targets (version probes only).
- macOS was not tested. The Windows runs used Node 26.7.0, not Node 22.
- The load of the authors (100 percent CPU from other jobs) was not there. My load: about 8 busy cores of 12, 6 load programs, and up to 21 test workers. I could not make `taskkill` slow, so the 30 second limit was tested only with a changed constant.
- The cleanup against logs of a real second user was not run. Only the folder refusal was. The owner check has the injected `uid` test (M03 found on both systems).
- Side effects: `--check` on the real home, read only (four copies are `different`: they are 0.4.0). One test wrote two log files to `C:\tmp\claude\`, because Git Bash changed `TEMP`. I removed that folder, which my test had made. Root in WSL made and removed one folder in `/tmp`.
