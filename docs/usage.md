# Usage

This document lists each command and flag of `hd`, the result envelope, and the error codes.
Back to the [README](../README.md). Install first: [install](install.md). Safety: [safety](safety.md).

In this document, `hd` means one of these commands. They behave the same.

```powershell
node bin/harness-dispatch.mjs <command> ...                       # in this repository
node <skill folder>/scripts/hd.mjs <command> ...                  # the installed skill
npx --allow-git=all --yes github:nishadherath/CodingPlans#v0.6.0 <command> ...   # without a clone
```

`stdout` holds one JSON object and one newline. Diagnostics go to `stderr`.

## Two ways to use the skill

1. **Ask your agent.** After the install, tell your agent in plain words what to send and where, for example "Dispatch this diff to Codex and ask for a review". The agent loads the skill, reads `SKILL.md` and runs the script. Say "with write access" only when the other agent must change files.
2. **Run the script yourself.** Use the commands in this document. The short guide is in the [README](../README.md#how-to-use-it).

## Commands

| Command | Purpose | Model call |
|---|---|---|
| `hd run --to <id> ...` | Send a task to a target. | Yes |
| `hd list` | Each target, its program, how it was found, its version. | No |
| `hd doctor [--to <id>] [--env <value>]` | Installed, startable, signed in, version proved. | No |
| `hd models --to <id>` | Model ids. Only Antigravity can list them. For the others the result says so. | No |
| `hd help` | Print the help. | No |
| `hd --version` | Print the version (`0.6.0`). | No |
| `hd usage` | Totals of past runs, by target and model. See [the use record](#the-use-record). | No |

Target ids: `claude`, `codex`, `antigravity`, `zcode`.

`doctor` sets `authenticated` to `true`, `false` or `null`. `null` means that the target has no sign-in check. Antigravity and ZCode have none, so their value is `null`.
`proof` says if a live run proved the read access of the installed version: `{ "version", "date", "matches" }`. `matches` is `true` for the same version, `false` for another version or a target with no proof, and `null` when the installed version is not known. A `false` adds a note. It does not change `ok` or the exit code. It is not an error: it means that nobody tested this version.
The exit code of `doctor` follows the worst target: 3 when a target is not available, 1 when a target is not signed in or too slow to answer, else 0.

`hd list` and `hd doctor` ask each target for its version. They ask all targets at the same time. A first start of a target can be slow (52 seconds were seen for `agy`). So `hd` waits up to 60 seconds, and tries one more time after a timeout. A target that does not answer in time on both tries is `"probe": "slow"` with `"startable": null` (unknown). It is not "not startable". Run the command again: the second run is usually fast. `probe` is `"ok"` or `"failed"` for a target that answered. When a second copy of Codex is too slow, `doctor` says that it was left out of the version comparison.

## Flags of `run`

| Flag | Meaning | Default |
|---|---|---|
| `--to <id>` | The target. Required. | none |
| `--prompt <text>` | The prompt as text. | none |
| `--prompt-file <path>` | The prompt from a file. | none |
| `--model <id>` | Model id. It goes to the target unchanged. It cannot start with `-`. | the target default |
| `--effort <level>` | `low`, `medium`, `high`, `xhigh` or `max`. The target decides what it accepts. | the target default |
| `--access <read\|write>` | `read` or `write`. See [safety](safety.md). | `read` |
| `--cwd <dir>` | The working directory of the target. | the current directory |
| `--resume <session_id>` | Continue an earlier session. | new session |
| `--schema <file>` | A JSON Schema file. The answer goes to `structured`. | none |
| `--timeout <seconds>` | A whole number from 1 to 86400. | 600 |
| `--max-chars <n>` | Cut `text` to this length. | 20000 |
| `--out <file>` | Also write the envelope to this file. | none |
| `--max-cost <usd>` | Cost cap for Claude Code only. See [the cost cap](#the-cost-cap). | no cap |
| `--env <all\|base[,NAME...]>` | The environment of the target. See [the environment of the target](#the-environment-of-the-target). | `all` |

A flag can be given one time only. `--flag=value` is accepted.

## The time limit of the caller

Your shell tool stops a command at its own limit. In Claude Code the default is 120 seconds and the maximum is 600. The default `--timeout` of `hd` is 600 seconds, so no shell limit is above it. Use one of these: raise the shell limit and use `--timeout 540` or less, or run `hd` in the background.
Also use `--out <file>`, so that a long run leaves its result on disk. Note that `hd` writes that file at the end of the run.
If the caller stops `hd`, the target stops too, but the work is lost and the plan quota is used. This is also true for a hard kill (SIGKILL, or a stop on Windows): a small second process of `hd` then stops the target and its helpers. On Windows, some helpers of a Node target (for example Codex from npm) can keep running, above all after a kill in the first seconds. The details are in [safety](safety.md#when-hd-stops-before-the-target).
`hd doctor` probes the targets in parallel. With a slow first start on a loaded machine it can need more than 200 seconds. Give it a shell limit of 240 seconds.
After a timeout, `hd` needs about 3 seconds to stop the target, and at most about 48 seconds on a very loaded machine. When the target ends but a helper holds its output, `hd` waits for 5 to 30 seconds more. Before the target starts, `hd` can need 10 seconds, and more on a loaded machine: a Codex read run asks for the version and the server list. `--timeout` does not count that time. So use `--timeout 500` with a shell limit of 600 seconds.

## The cost cap

`--max-cost <usd>` asks Claude Code to stop when the run has spent this amount. The value is a positive decimal number, for example `0.5`.
`hd` passes it to Claude Code as `--max-budget-usd`. The run can cost more than the cap, because Claude Code tests the cap between model calls. Do not use the cap as a hard limit.
Codex, Antigravity and ZCode have no such control. `--max-cost` with one of them is `usage` (exit 2), and no program starts.
When Claude Code stops at the cap, `ok` is `false`, `error.code` is `target-error`, and the message names the cap.
Claude Code prints no answer text when it stops at the cap. So `text` is empty.
The task can be incomplete. With `--access write`, files that the run changed stay changed: look at them before you run the task again. Raise the cap, or make the task smaller.

Proof: on 2026-12-26 a live run on Haiku 5.5 with `--max-cost 0.0001` stopped with the result type `error_max_budget_usd`. It had spent 0.0059598 USD.
Claude Code tests the cap between model calls, so `cost_usd` can be more than the cap.
Live runs on 2026-12-26 also proved the cap with `--resume`, a stop before any file change, and a stop after file changes (write mode).
In the run with file changes, `usage` left out the last model call, but `cost_usd` included it. `usage` had 43,412 cache write tokens, and `modelUsage` had 43,774.

## Give the prompt

Use one of three ways. Do not combine `--prompt` and `--prompt-file`.

1. `--prompt <text>` for a short prompt.
2. `--prompt-file <path>` for a brief. This is the best way for a long text.
3. Stdin, when you give neither flag and pipe text to `hd`.

With no flag and no piped text, `hd` stops with `usage`. An empty prompt is also `usage`.
`hd` gives the prompt to Claude Code, Codex and Antigravity on stdin. ZCode takes the prompt as a command line argument, so other programs of your user can see it. `hd` limits the prompt for ZCode to 24,000 characters. A longer prompt gives `prompt-too-long`.

ZCode has no option for the model, the effort or a JSON Schema. `--model`, `--effort` and `--schema` with it are `usage` (exit 2), and no program starts. ZCode uses the default model of its own settings. That can be a provider with an API key that you pay for each token. Look at the default model in the ZCode app before the first dispatch.
A very long prompt or schema can also exceed the command line limit of the operating system. That gives `prompt-too-long` too.

## One example for each target

These commands use your plan quota. Run them yourself.

```powershell
node bin/harness-dispatch.mjs run --to claude --prompt-file brief.md --model sonnet --effort high
node bin/harness-dispatch.mjs run --to codex --prompt-file brief.md --cwd ./repo --schema answer.schema.json
node bin/harness-dispatch.mjs models --to antigravity
node bin/harness-dispatch.mjs run --to antigravity --prompt-file brief.md --model <id from models>
node bin/harness-dispatch.mjs run --to codex --resume <session_id> --prompt "Now check the tests too."
```

A model id must exist for your account. Use `hd models --to antigravity` to see the ids of Antigravity.

## The result envelope

Each `run` prints the same fields, for a success and for a failure.

| Field | Meaning |
|---|---|
| `schema` | Always `harness-dispatch/1`. |
| `ok` | `true` when the target finished the task. |
| `harness` | The target id. |
| `model`, `effort` | The requested values, or the values that the target reports. `null` when neither exists. |
| `access` | `read` or `write`. |
| `session_id` | Use it with `--resume`. `null` when the target gave none. |
| `text` | The final answer. |
| `structured` | The parsed answer when you used `--schema`. Else `null`. |
| `truncated` | `true` when `text` was cut at `--max-chars`. |
| `usage` | `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`, `reasoning_tokens`, `total_tokens`. A field that the target does not report is `null`. `hd` does not estimate. See [Token counts](#token-counts). |
| `cost_usd` | The cost, only when the target reports it. Else `null`. |
| `duration_ms` | Time of the run. |
| `exit_code` | The exit code of `hd`. |
| `error` | `null`, or `{ "code", "message" }`. |
| `denied_actions` | Actions that the target denied, for example `"command: Bash"`. `[]` when none. |
| `helper_may_run` | `true` when a helper process of the target can still run, as far as `hd` can see. `false` is not a proof that none runs. See [safety](safety.md#what-helper_may_run-says). |
| `log_file` | The raw `stdout` and `stderr` of the target. `null` when no file was written. |

The log file is in a folder for your user in the temporary folder of the operating system: `harness-dispatch-<user id or name>/`. A name with a character other than A-Z, a-z, 0-9 and dot, or with more than 64 characters, is cleaned and cut, and gets `_` and 12 characters of its hash. The file can hold private code.
When a file, a link or a folder of another user has that name, `hd` uses a new folder `harness-dispatch-<user id or name>-XXXXXX`. When `hd` cannot make a safe folder, the result is `target-error`, and the target does not start.
At each `run`, `hd` deletes the logs that are older than 7 days, in your folder and in those new folders. It removes a new folder when it is empty and older than 7 days. See [safety](safety.md#what-hd-writes-to-disk).
The envelope holds no account email and no raw authentication text.

A run that has an answer and a denied action is still `ok`. A run with no answer and a denied action is `permission-denied`.

### Token counts

Each count is `null` when the target does not report it.

- Claude Code counts the tokens that it writes to the prompt cache apart from `input_tokens`. So `input_tokens` can be 2 while 56,000 tokens were written. `cache_write_tokens` is that count (`usage.cache_creation_input_tokens` of the Claude result). Add `input_tokens`, `cache_read_tokens` and `cache_write_tokens` to get the whole input of a run.
- A Claude run that stops at the cost cap can print a `usage` of zeros. Then `hd` takes the counts from `modelUsage`, and sums them over the models. A run that `usage` reports with a positive count keeps those numbers.
- Codex reports `cache_write_input_tokens` in newer versions. `hd` copies it. For an older version the field is `null`.
- Antigravity reports no cache write count. The field is always `null`.

The use record and `hd usage` use the same field names. A line that an earlier version wrote has no `cache_write_tokens`. It adds nothing to that total.
Use `cost_usd` to compare the price of runs. It is set only for Claude Code.
A resumed Claude run (`--resume`) reports the cost and the `modelUsage` counts of the whole session. So its `cost_usd` includes the earlier runs of that session, and `hd usage` counts those earlier runs again. When a resumed run stops at the cost cap and its `usage` is zeros, its counts come from `modelUsage`. Then they are session totals as well.

## Exit codes and error codes

| Exit code | Meaning | `error.code` values |
|---|---|---|
| 0 | The target finished the task. | none |
| 1 | The target started and failed. | `target-error`, `timeout`, `bad-output`, `not-authenticated`, `permission-denied`, `usage-limit` |
| 2 | Bad usage. | `usage`, `prompt-too-long` |
| 3 | The target is not available. | `not-installed`, `not-startable` |
| 4 | The depth guard refused. | `depth-exceeded` |

The cause and the action for each code are in [troubleshooting](troubleshooting.md).

## `--resume`, `--schema`, `--access`

- `--resume <session_id>` continues a session. Use the `session_id` of an earlier result, with the same `--to`.
- `--schema <file>` passes a JSON Schema to the target. The parsed answer is in `structured`. The file must be valid JSON, or `hd` stops with `usage`.
- `--access read` is the default. `--access write` lets the target edit files in `--cwd`. Read [safety](safety.md) before you use it.

## The depth guard

A dispatched agent can have this skill too. Without a guard, it could dispatch back, with no person at a prompt.
`hd` passes `HARNESS_DISPATCH_DEPTH` plus 1 to the target. A `run` is refused with `depth-exceeded` (exit 4) when the depth is equal to or more than `HARNESS_DISPATCH_MAX_DEPTH`.
The default maximum is 1. So a dispatched agent cannot dispatch. A depth that is not a number counts as the maximum.
The guard is one environment variable. It stops an accident, such as a loop between two harnesses. It does not stop an intention: a caller that sets the variable can dispatch again. See [safety](safety.md#the-depth-guard).

## The use record

After each `run` that started a target program, `hd` adds one JSON line to a file on your machine.
The file is `~/.harness-dispatch/usage.jsonl`.

A line holds: `ts`, `target`, `model`, `effort`, `access`, `ok`, `error` (the error code or `null`), `exit_code`, `duration_ms`, `usage` (with `cache_write_tokens`) and `cost_usd`.
It holds no prompt, no answer, no file path, no session id and no e-mail address. The one free-text field is `model`, the text of `--model`: a value that is not a short model id is stored as `[other]`.
One model can appear in more than one total: a run that names `sonnet`, and a run that reports the full id, are counted apart.
A run that started no program (bad usage, depth guard, target not available) adds no line.
If `hd` cannot write the file, the result and the exit code do not change.

`hd usage` prints one JSON object with the totals by target and model:

| Field | Meaning |
|---|---|
| `file` | The record file. |
| `recording` | `false` when the record is off. |
| `skipped_lines` | Lines that `hd` could not read. |
| `totals[]` | `target`, `model`, `runs`, `failed`, `duration_ms`, the token fields, `cost_usd`, `runs_with_cost`. |

A token or cost total is `null` when no run reported that value. `cost_usd` adds only the runs that reported a cost. `runs_with_cost` gives their number.
To turn the record off, or to move it, use the [environment variables](#environment-variables). To erase it, delete the file.

## The environment of the target

By default the target gets each environment variable of the caller. This includes API keys of other vendors and the session variables of the calling harness.
`--env base` gives the target only what a program needs to start and to find its sign-in: system folders, the user profile, locale, terminal, certificate paths, `CLAUDE_CONFIG_DIR`, `CODEX_HOME` and the `HARNESS_DISPATCH_*` variables.
`--env base,HTTPS_PROXY,MY_NAME` adds names. Give names only, with no value. A name that does not exist is ignored.
Add the proxy variables on a machine behind a proxy. Add the key variable when a target signs in with a key, for example `ANTHROPIC_API_KEY`.
Test it first, with no model call: `hd doctor --to <id> --env base`. Antigravity and ZCode have no sign-in check: use a short task.

## Environment variables

| Variable | Meaning |
|---|---|
| `HARNESS_DISPATCH_<ID>_PATH` | An absolute path to the program of a target, for example `HARNESS_DISPATCH_CODEX_PATH`. `<ID>` is the upper-case target id. It wins over the search. A relative path or a path with quotes gives `usage`. A path that does not exist gives `not-installed`. |
| `HARNESS_DISPATCH_DEPTH` | The current depth. `hd` sets it for the target. Do not change it. |
| `HARNESS_DISPATCH_MAX_DEPTH` | The maximum depth. Default 1. |
| `HARNESS_DISPATCH_USAGE` | `off`, `0`, `false` or `no` stops the use record. |
| `HARNESS_DISPATCH_USAGE_FILE` | The path of the use record. Default `~/.harness-dispatch/usage.jsonl`. |
| `HARNESS_DISPATCH_LOG_DAYS` | Age limit of log files in days. Default 7. `0` turns the cleanup off. A positive integer sets the days. Any other value gives the default. |

Without the path variable, `hd` finds the program on `PATH` and in known folders. For `codex` it takes the highest version among all copies that it finds. `hd list` shows the one that it chose.

## Write a good brief

The other agent knows nothing about your conversation. Write a brief that stands alone.

1. The goal, and the reason for it.
2. The files and folders to read, with paths.
3. The limits: what the agent must not change.
4. The test that proves completion.
5. The shape of the answer, for example "Reply with a list of defects, one line each."

Do not put secrets in a brief. Do not put content from a source that you do not trust in a brief. Check the answer yourself: it is a report, not a proof.
