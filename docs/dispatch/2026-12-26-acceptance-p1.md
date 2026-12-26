# Acceptance of pieces Q1 and Q2 (stage P1 and `cache_write_tokens`, release 0.4.0)

**Verdict: accept with changes.** Correct F1 before the tag and the install: the log cleanup does not work. Correct F2 to F4 in the same change if possible. The others can follow.

Reviewer: `claude-opus-5-6`, effort `high`, 2026-12-26. Range: `ef6c0ab` to `f93b5cc`. No live dispatch and no live test ran. No `agy`, `codex` or `claude` program started.
I found no way to make the cleanup delete a file outside its folder. The main defect is the opposite: it never looks in the real folder.

## 1. Oracle

| Command | Exit | Result |
|---|---|---|
| `npm test` | 0 | 254 tests: 245 pass, 0 fail, 9 skipped |
| `npm run check:bundles` | 0 | `bundles are current` |
| `npm run test:quiet` | 0 | 380 bytes, 17 lines |
| `node --test test/docs.test.mjs` | 0 | 3 pass, 0 fail |

The known `exec.test.mjs` race did not show, so the serial run was not necessary. Node was v26.7.0 on Windows 11. Node 22 and POSIX were not tested.

## 2. Findings, by severity

### F1 (high): the log cleanup never runs on the real log folder

- **Where:** `src/dispatch/index.mjs:86`, against `:125` and `defaultDeps()` at `:22`.
- **Claim:** "At the end of each run, `hd` deletes its own log files older than 7 days in that folder" (`CHANGELOG.md`; also `docs/safety.md:66`, `docs/usage.md`, contract section 8, rule 5).
- **Cause:** `defaultDeps()` has no `userKey`. `ensureLogFolder(tmpRoot, undefined)` uses its default, the real user. `logFolderName(undefined)` has no such default and gives `harness-dispatch-user`. The import `defaultUserKey` in `index.mjs:17` is not used.
- **Evidence:** a probe called `dispatch()` with a fake `exec` and a scratch `tmpRoot`, and no `userKey`, as the CLI does:

```
log written to real folder: true
30-day log in real folder still there: true   decoy log still there: false
```

The decoy was in `harness-dispatch-user`.

- **Why the tests pass:** each dispatch test in `test/dispatch/logs.test.mjs` gives `userKey: "tester"` (lines 234, 256, 276 of that file). The default path has no test.
- **Scenario:** logs with private code grow without a limit, while three documents tell the user that they go after 7 days. `HARNESS_DISPATCH_LOG_DAYS` has no effect.
- **Smallest fix:** add `userKey: defaultUserKey(),` to `defaultDeps()`. In a scratch copy, this one line made the probe correct, and the 173 tests of nine dispatch test files passed. Add one test that gives no `userKey`.
- **Better:** let `runTask` return the folder that it used, and clean that one. This also corrects F7.

### F2 (medium): a slow target takes longer than the default shell limit of the caller

- **Where:** `src/dispatch/resolve.mjs` (`PROBE_TIMEOUT_MS`, `probeVersion`, and the `Promise.all` in `diagnose`), `skill/harness-dispatch/SKILL.md:103`.
- **Evidence 1:** the real CLI, `doctor --to codex`, with a stand-in script that never answers: `exit 1 seconds 125.3`, `"probe":"slow"`. `SKILL.md:116` says that the shell tool of Claude Code stops at 120 seconds.
- **Evidence 2:** `doctor` asks the targets one after the other. With all targets slow, the probe limits add up to 360 seconds.
- **Evidence 3:** a `run` to Codex waits for the slowest copy before it starts, each time, because the cache lives in one process only. The old limit was 20 seconds. The new one is 120 seconds. `--timeout` does not include this wait.
- **Scenario:** the agent runs `doctor` with the default limit. Its shell stops `hd` at 120 seconds. The agent never sees `probe: "slow"`, which is the purpose of the change.
- **Normal case:** no problem. A target that answers in 52 seconds takes 52 seconds, with no second try.
- **Smallest fix:** in `SKILL.md`, "Give `doctor` and `list` a shell limit of 400 seconds". Or use a shorter second try (for example 45 seconds), and probe the targets of `doctor` in parallel.

### F3 (medium): the time limit advice cannot be followed with the defaults, and one sentence is false on POSIX

- **Where:** `SKILL.md:115-117`, `docs/usage.md:61`.
- **Claim 1:** set the shell limit above `--timeout`. The same sentence gives a default `--timeout` of 600 and a shell maximum of 600. No value is above 600 and at most 600.
- **Claim 2:** "If you stop `hd`, the target stops too". `docs/safety.md:52` says the opposite for POSIX: "when the caller stops `hd`, the target can keep running (D6)". `src/dispatch` and `bin` have no signal handler. The Windows proof is in `docs/handoffs/2026-11-20-h2-result.md`, D6.
- **Related:** `--out` does not help when the caller stops `hd`, because `hd` writes the file at the end.
- **Scenario:** on POSIX, the agent stops `hd`, believes that the target stopped, and sends the task again. Two targets then edit the same files.
- **Smallest fix:** "In Claude Code, use `--timeout 540` or less with a shell limit of 600, or run `hd` in the background." And: "On Windows the target stops too. On POSIX it can keep running."

### F4 (medium): counts and cost of a resumed Claude run can include the earlier runs

- **Where:** `src/dispatch/harnesses/claude.mjs` (`claudeUsage`), `docs/usage.md:138` ("Use `cost_usd` to compare the price of runs").
- **Evidence:** `modelUsage` and `total_cost_usd` are totals of the session, not of the run. The fixtures `real-ok` and `real-resume` are one session:

| Source | Input | Output | Cache read | Cache write | Cost (USD) |
|---|---|---|---|---|---|
| `real-ok`, `usage` | 2 | 4 | 28,989 | 27,814 | 0.00585489 |
| `real-resume`, `usage` | 2 | 12 | 35,375 | 21,479 | 0.00465575 (calculated) |
| `real-resume`, `modelUsage` | 4 | 16 | 64,364 | 49,293 | 0.01051064 (reported) |

Row 3 is the exact sum of rows 1 and 2, for each count and for the cost.

- **Effect 1 (new):** a resumed run that stops at the cap would take the counts of row 3. I made this case from two fixtures, and the parser gave `[4,16,64364,49293]`. No real output of this case exists.
- **Effect 2 (old, but the documents recommend the field):** `hd usage` adds 0.00585489 and 0.01051064 and gives 0.01636553 USD. The real cost was 0.01051064 USD.
- **Smallest fix:** say in `docs/usage.md` that `cost_usd` of a resumed Claude run is the cost of the whole session, and that `hd usage` then counts the earlier runs again. Say the same for the counts after a stop at the cap.

### F5 (medium): a broken Codex copy wins over a slow one

- **Where:** `src/dispatch/resolve.mjs:260`.
- **Claim:** a slow copy is "unknown", not broken (contract section 7.2, item 4).
- **Evidence:** the `PATH` copy exits with 1, and the Desktop copy is slow. `run` used the `PATH` copy. `doctor` gave exit 3 and `startable: false`.
- **Related 1:** when the newest copy is slow, the older one wins. `doctor` says so, but the envelope of `run` does not (`envelope mentions slow: false`). The contract records that some old copies are refused by the service.
- **Related 2:** the note counts wrong. With two slow copies, `doctor` says "2 other copy of OpenAI Codex CLI ... It was left out", and one of the two is the selected copy. No test covers this note.
- **Smallest fix:** when `best < 0`, take the first candidate with `probe === "slow"`, else `candidates[0]`. Count only the slow copies that are not the selected one, and write "copies".

### F6 (low): `docs/troubleshooting.md` still describes the old log

- **Where:** `docs/troubleshooting.md:59-60`: the folder `harness-dispatch/`, the name `<target>-<random>.log`, and "`hd` does not delete it".
- **Scenario:** a user looks in the wrong folder. The text also contradicts `docs/safety.md`.
- **Smallest fix:** copy the sentence from `docs/usage.md`.

### F7 (low): some logs stay for ever, also after the fix of F1

- **Where:** `src/dispatch/logs.mjs` (`ensureLogFolder`), `src/dispatch/index.mjs:86`, `:126-129`.
- **Evidence 1:** with a file in the place of the folder, 5 calls made 5 random folders. The cleanup looks only at the plain name, so these logs stay.
- **Evidence 2:** the old folder `harness-dispatch/` stays. This machine has 19 files in it. No document tells the user to delete it.
- **By reading, not reproduced:** when `mkdtemp` fails, the `catch` uses the plain name. `writeLog` can then write into the folder or link that the check refused. This contradicts "is not used" in the contract.
- **Smallest fix:** clean the folder that the run used. In the `catch`, return an error instead of the plain name. Add one line to the changelog: "Delete the old folder `harness-dispatch` by hand."

### F8 (low): `--check` can say `current` for a folder that is not equal

- **Where:** `scripts/install-skill.mjs`, `check()`.
- **Evidence:** all four probes used a scratch `--home`.

| Case | Output |
|---|---|
| An extra file `scripts/evil.mjs` in the copy | `current` |
| A marker file with the content `{"tool":"other"}` | `current` |
| The skill folder is a junction to another folder with equal files | `current` |
| The skill folder is a junction to a folder that does not exist | `missing` |

- **Limit:** the help and `docs/install.md` name the two compared files, so the documents are correct. A changed line ending gives `different`, which is correct.
- **Smallest fix:** compare the list of files too, and ignore the marker. The other three cases are acceptable.

### F9 (low): some new behaviour has no test

I changed the source in a scratch copy and ran nine test files. These changes gave 0 failures:

| Change | What the tests miss |
|---|---|
| `userKey` added to `defaultDeps()` | F1: the tests pass with the defect and without it |
| The `slowCopies` note of `doctor` removed | F5, related 2 |
| The `catch` around `unlinkSync` removed | "a cleanup that cannot delete does not fail the run" never reaches a failed delete. Its folder is skipped before that. |
| The owner check (`uid`) removed | POSIX only, and no test names it |
| `entry.isFile()` removed | No defect: the second check (`lstatSync`) stops the same cases |

These changes were found by a test: no retry, no check for a linked folder, a fixed age limit, `--check` with one file only, and `modelUsage` for each run.
The two link tests end with no message when the system refuses a link. They did run here.

### F10 (low): statements that are stronger than the evidence

- `docs/safety.md:52`: D7 is "closed for new runs". The POSIX code has never run: its test is skipped on Windows. Write "corrected, not tested on POSIX". `docs/STATUS.md` still says that D7 is open (the hub owns that file).
- `CHANGELOG.md`: "its own log files ... and nothing else". The test is the name. An old file `codex-build-2024.log` in the folder was deleted. Write "files with the name of an `hd` log".
- `CHANGELOG.md`: "the addition is backward compatible". This is true for a reader that ignores unknown fields, as the contract says. A strict reader (`additionalProperties: false`) fails. Also, `startable` of `list` and `doctor` can now be `null`, with the same schema string. Item 10 of the contract does not name that change.

## 3. Answers to the review questions

**a. Log cleanup.** I called `cleanupLogs` directly.

| Case | Result |
|---|---|
| Foreign file with a log-like name in the folder | deleted (F10) |
| File in the parent, or in a subfolder `run-x` | kept |
| File link, junction, folder with a log name, linked log folder | kept (tests of the repository, run here) |
| 7 days less 2 seconds; exactly 7 days; a time in the future | kept |
| 7 days plus 2 seconds; a read-only file | deleted |
| Hard link | the name is deleted, the other name stays |

`HARNESS_DISPATCH_LOG_DAYS`: `0` and `00` turn it off. `-1`, `1.5`, `abc`, an empty value and `1e9` give 7. A very large integer keeps all. Note: a user who writes `-1` or `1e9` for "keep all" gets 7 days, with no message. `docs/usage.md` says so.

*Race:* no problem found. `hd` writes a log in one step at the end of the run, so its time is new. An old file that another process holds open was deleted without an error.
*Folder name:* it is predictable. On POSIX, a folder of another user is refused, and the run uses a random folder (by reading). The cleanup does not make this owner check, so it looks in the folder that the run refused. The effect is small, because only that user's files are there.
*Mode:* 0700 is applied to an existing folder on POSIX (by reading). On Windows it has no effect, and the documents say so.

**b. Probe.** For the times, see F2. For the wrong copy, see F5. In the repository, no caller compares `startable === false` except `doctor`, which is correct. `doctor` exit 1 for a slow target is in `docs/usage.md` and the contract, and they agree. `SKILL.md` names only `probe: "slow"` and the action, which is sufficient. `run` to a slow target with one copy proceeds without a probe. That is the right choice: the task has its own time limit.

**c. `cache_write_tokens`.** The value is correct in all five Claude fixtures: 27,814; 56,853; 21,479; 25,780; 29,788. Codex gives 0 in the real fixtures and `null` in the old synthetic one. Antigravity gives `null`. There is no sum of `usage` and `modelUsage`. The sum over the models is correct for one run, but see F4 for a resumed run. The key order test is useful: it compares the record with a fixed list. `hd usage` 0.4.0 read a mixed file with an old line (total 50, 0 skipped lines). `hd usage` from `ef6c0ab` read the same file with no error.

**d. `--check`.** See F8. It writes nothing: `check()` has only read calls, and the test compares the folder before and after. Repeated and alias targets give one line. An unknown target gives exit 2. A `different` copy gives exit 1.

**e. Tests.** See F1 and F9. With a scratch temporary folder, `npm test` left only the compile cache of Node there. It also made no use record in the home folder. I found no test that depends on the order. The POSIX mode test is skipped on Windows.
`test/version.test.mjs` compares three places. It does not check the version text in `docs/usage.md` and `AGENTS.md`. Both are correct now.

**f. Documents.** The false statements are in F1, F3, F6 and F10. The ASD-STE100 style is kept, with one exception: `docs/usage.md:61` has a sentence with more than 40 words. `SKILL.md` has 118 lines, with LF. It still has the error codes, the exit codes and the allow-rule note.

**g. Commands.** See section 1.

## 4. Limits of this review

- POSIX behaviour comes from reading only.
- The probes used fake targets. They do not show how long a real first start takes.
- The capped and resumed Claude run of F4 is a constructed case.
- The probe scripts were in a scratch folder outside the repository.
