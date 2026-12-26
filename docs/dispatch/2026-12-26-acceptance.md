# Acceptance of pieces P1 and P2 (stages O2 and O5)

**Verdict: accept with changes.** Correct F1 to F4 before the merge to `main`. The others can follow.

Reviewer: `claude-opus-5-6`, effort `high`, 2026-12-26. Range: `ac5e062` to `21bfb2f`. No live dispatch and no live test ran.
The code does what the tests say, and no finding breaks a dispatch. The defects are gates with holes, totals that mislead, and statements that are too strong.

## 1. Oracle

| Command | Exit | Result |
|---|---|---|
| `npm test` | 0 | 215 tests: 207 pass, 0 fail, 8 skipped (the opt-in live tests) |
| `npm run check:bundles` | 0 | `bundles are current` |
| `npm run test:quiet` | 0 | 339 bytes, 15 lines. A failing test still prints its name and error (checked with a scratch test). |
| `node --test test/docs.test.mjs` | 0 | 3 pass, 0 fail |

Node was v26.7.0 on Windows 11. Node 22 was not tested. The suites ran with an empty scratch home, and no file appeared in it. So no test writes a record to the home folder.

## 2. Findings, by severity

### F1 (high): the `ask` rules miss named gates and usual command forms

- **Where:** `.claude/settings.json:4-29`, against `AGENTS.md` section 6.4.
- **Claim:** the rules cover the gates of section 6.4.
- **Evidence:** I ran each command through a small matcher that follows the documented grammar. It is a simulation, not the real matcher.

| Gate | Command with no matching rule |
|---|---|
| Live test (`verify`, `setup` are named in 6.4) | `node bin/coding-plans.mjs verify`, `... setup`, and the same with `dist/cli.mjs` |
| Live dispatch | `node "<skill folder>/scripts/hd.mjs" run ...`: the quote stands between `hd.mjs` and `run`. **`SKILL.md:45-48` teaches this quoted form.** |
| Live dispatch | `node ./bin/harness-dispatch.mjs run`, an absolute path, `node bin\harness-dispatch.mjs run`, `npm run hd run`, `npm run -s hd -- run` |
| `PATH` write, global install | `node dist/cli.mjs fix`, `npm install -g x`, `npm i -g x` |
| Release | `gh release create` |
| Message to an outside party | `gh pr comment`, `gh pr merge`, `gh issue comment`, `gh api -X POST` |
| Push, publish | `git -C x push`, `git -c a=b push`, `npm --prefix . publish` |
| Skill install | `node ./scripts/install-skill.mjs --apply`, `node scripts\install-skill.mjs --apply` |

- **Scenario:** an agent follows `SKILL.md` and starts a dispatch with a quoted path. No rule matches. In a mode that approves commands, plan quota is spent with no question.
- **Not verified:** whether Claude Code removes the quotes before it matches. If it does, that one row is not a defect.
- **Smallest fix:** for `Bash` and `PowerShell`, add `*coding-plans.mjs* verify*`, `*coding-plans.mjs* setup*`, `*dist*cli.mjs* fix*` (also `verify`, `setup`), `*hd.mjs* run *`, `*harness-dispatch.mjs* run *`, `npm run *hd* run *`, `*install-skill.mjs*`, `git * push`, `git * push *`, `npm * publish`, `npm install -g *`, `npm i -g *`, `gh release *`, `gh pr *`, `gh issue *`, `gh api *`. Keep the present `git push *` and `npm publish *`. In the simulation the first eight patterns match the forms in the table.

### F2 (medium): `hd usage` hides most of the Claude input tokens

- **Where:** `src/dispatch/usage.mjs:15`, `src/dispatch/harnesses/claude.mjs:92-98`, `docs/usage.md:165`.
- **Claim:** `hd usage` gives the token totals by target and model.
- **Evidence:** the real fixtures of the repository. `hd` does not read `cache_creation_input_tokens`.

| Fixture | `input_tokens` | Cache read | Cache write (not recorded) |
|---|---|---|---|
| `real-ok` | 2 | 28,989 | 27,814 |
| `real-schema` | 2 | 0 | 56,853 |
| `real-budget-stop` | 0 | 0 | 0 in `usage`, but 29,788 in `modelUsage` |

- **Second effect:** a stop at the cap records 0 tokens beside a real cost. My probe gave `input_tokens: 0, output_tokens: 0, cost_usd: 0.035759` for 6 runs. `modelUsage` has the true counts (2 input, 4 output).
- **Scenario:** the operator compares targets by tokens. `real-schema` counts as 2 input tokens, not 56,855. The decision is wrong. `cost_usd` is correct.
- **Old or new:** the envelope had this gap before. The new totals make it a number for decisions.
- **Smallest fix:** say in `docs/usage.md` that Claude cache writes are not in the token fields, and that `cost_usd` is the figure to use. Better: add `cache_write_tokens`, and read `modelUsage` when `usage` is all zero.

### F3 (medium): the record can hold a path, free text, a session id or a secret, through `model`

- **Where:** `src/dispatch/usage.mjs:6-8` and `:37`. The absolute claim is also in `docs/usage.md:152`, `docs/safety.md:61` and the contract, line 140.
- **Claim:** "It never holds prompt or answer text, a file path, a session id or an account name."
- **Evidence:** `run --to codex --access write --model <value>` with a fake target that fails. The `model` field of the line was:

| `--model` value | In the record |
|---|---|
| `D:\clients\acme\secret.txt` | the same path |
| `please fix the login bug in acme` | the same text |
| a session UUID | the same UUID |
| an `AKIA...` key, a `ghp_...` token | the same value |
| an e-mail address, an `sk-ant-...` key | `[email]`, `[secret]` (correct) |

The key of `modelUsage` in the target output also goes in without a check (`C:/from/target/output` was stored).

- **Scenario:** a calling agent puts a wrong value after `--model`. The run fails, and the value stays in a permanent file.
- **What limits it:** the caller must make a mistake. The prompt, `cwd`, `text`, `error.message` and `session_id` have no route to the file, because `entryFor` copies named fields.
- **Smallest fix:** in `entryFor`, store the model only when it matches `/^[A-Za-z0-9][\w.:\[\]-]{0,63}$/`, else `"[other]"`. This stops paths and sentences. It does not stop a UUID or a token, so also change "never holds" to "`model` is the text of `--model`".

### F4 (medium): `docs/usage.md` calls the cap a maximum, and the proof shows that it is not

- **Where:** `docs/usage.md:59`: "`--max-cost <usd>` sets the most that one run can spend."
- **Evidence:** lines 65 and 66 of the same document: cap 0.0001 USD, spent 0.0059598 USD. That is 60 times the cap.
- **Scenario:** a reader uses the cap as a hard limit. One model call with a large context can pass a small cap many times over.
- **Smallest fix:** "`hd` asks Claude Code to stop when the run has spent this amount. The run can cost more, because the test comes between model calls." Put the same warning in `SKILL.md:40`, or link to it.

### F5 (medium): "The task is not complete" is not proved, and it can cause a second run

- **Where:** `src/dispatch/harnesses/claude.mjs:102-110`, `docs/usage.md:63`.
- **Evidence:** the real fixture has `stop_reason: "end_turn"`, `num_turns: 1` and 4 output tokens. The model ended its turn, and then the program reported the cap. The object has no `result`, so `hd` has no answer to return.
- **Related behaviour:** if a stopped result did carry text, `hd` drops it. With `result: "PARTIAL ANSWER"` and a `structured_output` added to the fixture, the envelope had `text: ""`, `structured: null`, `ok: false`, `exit_code: 1`. The text is then only in `log_file`. No real output with both was seen.
- **Scenario:** with `--access write`, the edits can be complete or half done. The caller reads "not complete", runs the task again, and pays and edits twice. No document says that changed files stay.
- **Smallest fix:** the message "Claude Code stopped at the cost cap of X USD. The task can be incomplete. Files that it changed stay changed." Pass `answer` as `text` when it exists.

### F6 (low): the hook command depends on the current folder

- **Where:** `.claude/settings.json:38`: `node scripts/ensure-lf.mjs`.
- **Evidence:** from `docs/`, the command gives `Cannot find module '...docs/scripts/ensure-lf.mjs'`, exit 1. The hooks page says that a command hook runs in the current directory.
- **Scenario:** the session changes to a subfolder. Each edit then reports a hook error, and CRLF stays.
- **Smallest fix:** `node "$CLAUDE_PROJECT_DIR/scripts/ensure-lf.mjs"`. The hooks page documents this variable. Test it on Windows.

### F7 (low): the `.git` exclusion is case-sensitive on Windows

- **Where:** `scripts/ensure-lf.mjs:34`.
- **Evidence:** `<project>/.git/config2` gave `outside project`. `<project>/.GIT/config2`, the same file, gave `converted`.
- **Scenario:** an edit through the path `.GIT`. This is improbable, and the effect is CRLF to LF only.
- **Smallest fix:** compare `part.toLowerCase() === ".git"`. Also, `rel.startsWith("..")` skips a project file with a name such as `..x.txt`. Compare the first path part with `..`.

### F8 (low): a very large file can pass the hook time limit during the write

- **Where:** `scripts/ensure-lf.mjs:58`, `timeout: 10` in `.claude/settings.json:39`.
- **Evidence:** 200 MB took 13.0 seconds. 600 MB threw `ERR_STRING_TOO_LONG`, and the file did not change.
- **Scenario (not reproduced):** the harness stops the hook during `writeFileSync`, and the file is cut. The edit tools do not usually write such files.
- **Smallest fix:** skip a file of more than 20 MB.

### F9 (low): one model can appear in more than one total

- **Where:** `src/dispatch/index.mjs` (`parsed.model ?? request.model`), `src/dispatch/harnesses/claude.mjs:90`.
- **Evidence:** a run with two keys in `modelUsage` gave `model: null` in the record. By reading: a timeout with `--model sonnet` records `sonnet`, and a success records the full id.
- **Scenario:** the totals for one model are divided between `sonnet`, the full id and `null`.
- **Smallest fix:** say so in `docs/usage.md`.

### F10 (low): the switch and the path of the record accept wrong values silently

- **Where:** `src/dispatch/usage.mjs:25`, `:30`, `:70`.
- **Evidence:** `HARNESS_DISPATCH_USAGE` with `0`, `false` or `no` leaves `recording: true`. A path on a drive that does not exist also gives `recording: true`, although no line is ever written. A path to an existing JSON file gets a record line added to it, which makes that file invalid.
- **Scenario:** a user sets `HARNESS_DISPATCH_USAGE=0` and believes that the record is off.
- **Smallest fix:** also accept `0`, `false` and `no`. Say in `docs/usage.md` that `recording` shows the setting and does not prove a write.

### F11 (low): records and version text that the change made wrong

- `AGENTS.md:96` says to use `npm test` "on a single failing file". It cannot do that: `npm test -- test/ensure-lf.test.mjs` ran all 215 tests. Fix: `node --test <file>`.
- `CHANGELOG.md` has no entry for `--max-cost`, `hd usage` or the use record.
- The version is still 0.2.3 (`src/dispatch/envelope.mjs`, `package.json`). The installed copies are also 0.2.3 and do not have the new functions. `hd --version` cannot tell them apart. Fix: a new version before the tag.
- `docs/STATUS.md:43` says that the installed copies are identical to the repository. The line "198 tests, 190 pass" is also old. The hub owns this file.
- No document describes `.claude/settings.json`. Add one line to `AGENTS.md` section 8: the `ask` rules are a safety net, not a boundary.

## 3. Answers to the review questions

**a. Privacy.** The only route into the record that I found is `model` (F3).
File mode: the code asks for 0700 and 0600 at creation. Windows ignores these modes (`stat` gave 666), and the access list of the user folder applies. On POSIX the mode applies only to a new file or folder, so an existing folder keeps its mode. POSIX was not run, because this machine has no usable Node in WSL.
`HARNESS_DISPATCH_USAGE_FILE` comes only from the environment of the `hd` process. No flag, prompt or target output can set it. A calling agent with a shell can set it, but that agent can already write files. A relative value resolves against the current folder of `hd`.

**b. `--max-cost`.** Parsing is correct. These values give exit 2 and start nothing: `0`, `0.0`, `1e3`, `-1`, `+1`, `NaN`, `Infinity`, `0x10`, an empty value, `9999999`, `0.0000001`, a repeated flag, a missing value. `0.000001` and `999999.999999` reach Claude Code as plain decimals. The flag works before `--to`. Codex and Antigravity give exit 2 with no start. `--resume` with `--access write` gives the right arguments. The effect of the cap in those two modes is not proved, and the documents say so. A stop gives `ok: false`, `exit_code: 1`, `target-error`, for target exit codes 0 and 1. For a partial answer see F5.

**c. Side effect.** Confirmed: a missing drive, an invalid name, a NUL character and a folder as the file all left exit code 0 and `ok: true`. Four processes with 2,000 lines each gave 8,000 good lines and 0 skipped (Windows, local disk). `hd usage` skips and counts corrupt lines, with exit 0. A cut last line also destroys the next good line, because the two join: 2 good runs and 1 cut line gave `runs: 1, skipped_lines: 1`. That is acceptable for a side record.

**d. Hook.** No damage in these cases: UTF-16 with ASCII text (skipped as binary), a lone CR (stays), a UTF-8 BOM (stays), invalid UTF-8 (other bytes stay), a path with spaces, a `..` path, a symlink and a junction that lead outside (skipped), a read-only file (EPERM, no change), a notebook path. One exotic case is damaged: UTF-16BE with no zero byte and the character U+0D0A. The file is written in place, so the mode should stay (by reading, not run on POSIX). `npm test` includes the hook test: `test/ensure-lf.test.mjs` is in the output.

**e. Settings.** These points agree with the official permissions page, which a documentation agent read for this review:

- A `*` can be at the start, in the middle or at the end. `Bash(git push *)` matches `git push` with no arguments.
- An `ask` rule matches a part after `&&`, `;` or a pipe, and it matches past `NAME=value` before the command.
- `git -C . push` does not match `Bash(git push *)`.
- `PowerShell(...)` rules are valid and ignore case.
- `ask` rules also apply in auto mode and in bypass mode. With `-p`, a call that needs approval is refused.

Not verified: quotes in a pattern match, `& node ...` in PowerShell, `env NAME=value cmd`, and whether an edit after the hook changed the file needs a new read.
**These rules are a safety net, not a boundary.** The official page says that such patterns are fragile. A script, an alias or a different path form passes them.

**f. Documents.** The false or too strong statements are in F3, F4, F5 and F11. The "proved" and "not proved" statements about the cap agree with the fixture: `error_max_budget_usd`, 0.0059598 USD, `--resume` and write mode open. The ASD-STE100 style is kept. One exception: contract line 197 puts the whole cap topic in one paragraph.

**g. Commands.** See section 1.

## 4. Limits of this review

- The rule results come from a simulation of the documented grammar.
- The probes used a fake target. They do not prove what Claude Code does at the cap in write mode or with `--resume`.
- The probe scripts were in a scratch folder outside the repository.
