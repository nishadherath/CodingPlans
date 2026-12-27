# harness-dispatch: contract, version 1

| Item | Value |
|---|---|
| Date | 2026-11-20 |
| Author | Stage 0 session (`claude-fable-5-2`) |
| Status | Implemented. This contract is kept current: each change of behaviour changes it. The skill version is in `package.json`. |
| Replaces | The staged plan in `docs/analysis/2026-11-20-project-assessment.md`, section 7 |

## 1. Goal

The operator uses many coding agent harnesses on one machine. An agent in one harness must be able to send a task to a different harness and get the result.

This repository becomes a **skill** named `harness-dispatch`. The skill is one instruction file and one script with no dependencies. The operator installs the same skill in each harness.

- Dispatch targets in version 1: Claude Code (`claude`), OpenAI Codex (`codex`), Google Antigravity (`agy`). Since 0.6.0 also ZCode (`zcode.cjs` in the desktop app, Windows).
- Dispatch targets later: GLM ZCode, OpenCode, Cline.
- Harnesses that can hold the skill: Claude Code, Codex, Antigravity, ZCode, OpenCode, Cline, DeepSeek Harness, and others that read a `SKILL.md` folder.
- The installer changes a harness folder only with `--apply`. The operator approves each such run.

## 2. Principles

1. One command in, one JSON object out. The calling agent gets the final answer and the token usage only. This keeps the caller's context small.
2. The script starts a target only by absolute executable path, with no shell. This is the lesson of this repository (Windows shims do not start by bare name).
3. The default access is read-only. Write access is an explicit option. Version 1 has no option that removes all permission checks.
4. A dispatched agent does not dispatch again by default. A depth guard stops loops between harnesses. The guard is one environment variable: it stops an accident, not an intention (section 8, rule 1).
5. No model id is fixed in code. `--model` goes to the target unchanged.
6. Each wait has a time limit. A timeout stops the full process tree.
7. A new target is one new adapter file and one registry line.

## 3. Repository layout

```
skill/harness-dispatch/SKILL.md          instructions for the calling agent
skill/harness-dispatch/scripts/hd.mjs    generated single-file bundle (committed)
src/dispatch/cli.mjs                     argument parser, exports main(argv, io)
src/dispatch/index.mjs                   dispatch(request, deps) orchestration
src/dispatch/request.mjs                 validation and defaults
src/dispatch/envelope.mjs                result envelope
src/dispatch/guard.mjs                   depth guard
src/dispatch/usage.mjs                   use record and `hd usage`
src/dispatch/logs.mjs                    log folder and cleanup of old logs
src/dispatch/resolve.mjs                 executable resolution
src/dispatch/harnesses/index.mjs         registry
src/dispatch/harnesses/claude.mjs
src/dispatch/harnesses/codex.mjs
src/dispatch/harnesses/antigravity.mjs
src/dispatch/harnesses/zcode.mjs
bin/harness-dispatch.mjs                 three lines: import main, run it
scripts/install-skill.mjs                installer, dry run by default
test/dispatch/*.test.mjs
test/fixtures/<harness>/*                captured or synthetic target output
```

Reuse `src/util/exec.mjs` and `src/detect/cli.mjs`. Change them where this contract requires it.

The older tool `coding-plans` is on the branch `legacy-cline-providers`.

## 4. Command line

```
hd run --to <claude|codex|antigravity|zcode>
       [--prompt <text> | --prompt-file <path>]      default: read the prompt from stdin
       [--model <id>] [--effort <low|medium|high|xhigh|max>]
       [--access <read|write>]                       default: read
       [--cwd <dir>]                                 default: current directory
       [--resume <session_id>]
       [--schema <path to JSON Schema file>]
       [--timeout <seconds>]                         default: 600
       [--max-chars <n>]                             default: 20000
       [--max-cost <usd>]                            claude only; default: no cap
       [--out <file>]                                also write the envelope to this file
hd list                      targets: id, installed, startable, probe, executable path, version. No model call.
hd doctor [--to <id>] [--env <value>]
                             installed, startable, probe, authenticated, proof. No model call.
hd models --to <id>          model ids, where the target CLI can list them
hd usage                     totals of the use record. No model call.
hd help | hd --version
```

Rules:

1. `stdout` holds exactly one JSON object and one newline. Diagnostics go to `stderr`.
2. An unknown flag, a missing value, or an unknown target gives exit code 2.
3. `bin/harness-dispatch.mjs` and the bundle `hd.mjs` have the same behaviour.
4. `--max-cost` takes a positive decimal number (at most 6 digits before and after the point). A target without `capabilities.maxCost` gives `usage`, and no program starts. A cap that is silently ignored is worse than none.
5. `--env` takes `all`, or `base` with optional names after commas. Another value gives `usage`. The message never repeats an item, because a caller can type a value by mistake. `base` applies to each start of the target program in the command.

Exit codes:

| Code | Meaning | `error.code` values |
|---|---|---|
| 0 | The target completed the task | none |
| 1 | The target started and failed | `target-error`, `timeout`, `bad-output`, `not-authenticated`, `permission-denied`, `usage-limit` |
| 2 | Bad usage | `usage`, `prompt-too-long` |
| 3 | The target is not available | `not-installed`, `not-startable` |
| 4 | The depth guard refused | `depth-exceeded` |

Two codes need a decision from the caller:

- `permission-denied`: the target needed a permission that its headless mode cannot ask for. The message names the denied actions. The operator can add an allow rule in the settings of the target. Do not try again with a bypass flag.
- `usage-limit`: the target reported a usage or rate limit. Do not dispatch again to that target until the limit resets. The message can hold the reset time.

Environment variable `HARNESS_DISPATCH_<ID>_PATH` (for example `HARNESS_DISPATCH_CODEX_PATH`; `<ID>` is the upper-case target id): an absolute path to the executable of that target. It wins over the search of section 7. A relative value gives `usage` (exit 2). A path that does not exist gives `not-installed` (exit 3). The override is not compared by version.

`hd doctor` has the field `proof` for each target: `{ version, date, matches }`, from `src/dispatch/proved.mjs`. `matches` is `true`, `false` or `null` (installed version not known). A target with no entry has `version` and `date` `null` and `matches` `false`. The field changes neither `ok` nor `exit_code`. It is an addition, so `schema` stays `harness-dispatch/1`.

## 5. Result envelope

```json
{
  "schema": "harness-dispatch/1",
  "ok": true,
  "harness": "codex",
  "model": null,
  "effort": null,
  "access": "read",
  "session_id": "string or null",
  "text": "final answer of the target",
  "structured": null,
  "truncated": false,
  "usage": { "input_tokens": 0, "output_tokens": 0, "cache_read_tokens": 0, "cache_write_tokens": 0, "reasoning_tokens": 0, "total_tokens": 0 },
  "cost_usd": null,
  "duration_ms": 0,
  "exit_code": 0,
  "error": null,
  "denied_actions": [],
  "helper_may_run": false,
  "log_file": "path"
}
```

1. `model` and `effort` are the requested values, or the values that the target reports. Use `null` when neither exists.
2. A usage field that the target does not report is `null`. Do not estimate.
3. `cost_usd` is set only when the target reports a cost.
4. `text` longer than `--max-chars` is cut. Then `truncated` is `true`. The full output is in `log_file`.
5. `log_file` holds the raw `stdout` and `stderr` of the target. Write it under the OS temporary directory, in the per-user folder `harness-dispatch-<user id or name>/` (section 8, rule 5).
6. `error` is `null` or `{ "code": "...", "message": "..." }`. Do not put an account email or raw authentication text in the envelope.
7. `denied_actions` is an array of strings such as `"command: Bash"`: the actions that the target denied during the run. It is `[]` when there are none, and for each target that does not report them. A run with an answer and a denied action is still `ok`. A run with no answer and a denied action is `permission-denied`.
8. `exit_code` is the exit code of `hd`, from the table in section 4. The raw exit code of the target is in `log_file`.
9. `usage.cache_write_tokens` is the number of input tokens that the target wrote to its prompt cache. It is `null` when the target does not report it. Reason: Claude Code counts these tokens apart from `input_tokens`, so a run could show 2 input tokens while 56,000 were written (acceptance finding F2). Source for each target:
   - Claude Code: `usage.cache_creation_input_tokens`. When `usage` has no positive count and `modelUsage` has one (a run that stops at the cost cap prints a `usage` of zeros: fixture `real-budget-stop`), the four counts (`input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`) are the sums over the models of `modelUsage` (`inputTokens`, `outputTokens`, `cacheReadInputTokens`, `cacheCreationInputTokens`). A run that `usage` reports with a positive count keeps the numbers of `usage`, so no existing field changes its meaning.
   - Codex: `usage.cache_write_input_tokens` of the `turn.completed` event. Newer versions print it (always 0 in the real fixtures). An older version does not: `null`.
   - Antigravity: the `usage` object has no cache write count (real fixtures). Always `null`.
10. Schema version. Field 9 is an addition to the envelope and to the use record. It is backward compatible: a reader that ignores unknown fields still works, and no field was removed or changed. So `schema` stays `harness-dispatch/1`. A line of the use record from an earlier version has no `cache_write_tokens`; `hd usage` counts it as not reported. Field 11 is an addition of the same kind, to the envelope only.
11. `helper_may_run` is a boolean and always present. It is `true` when `hd` cannot confirm that each helper of the target that it knows about has stopped: something still held the output of the target when `hd` gave the result, or the stop of the tree after a timeout was not confirmed. Only the snapshot way of Windows and the group signal of POSIX confirm a stop. `taskkill` does not: it reports success also when helpers stay. Else it is `false`. `false` is not a proof: a helper that left the tree and holds no output is not visible. The value covers each start of the target program in the run (version probe, `prepare`, the run). It changes neither `ok` nor `exit_code`.

### Use record

After each `run` that started a target program, `hd` appends one JSON line to `~/.harness-dispatch/usage.jsonl`.

1. Fields: `ts`, `target`, `model`, `effort`, `access`, `ok`, `error` (code or `null`), `exit_code`, `duration_ms`, `usage`, `cost_usd`. The values are those of the envelope. `usage` has the six fields of the envelope, in the same order.
2. No prompt, answer, file path, session id or e-mail address goes into the line. `model` is stored only when it is a short id (`[other]` otherwise).
3. `HARNESS_DISPATCH_USAGE_FILE` sets another path. `HARNESS_DISPATCH_USAGE=off` stops the record.
4. The home folder comes from `USERPROFILE` or `HOME` of the environment. Without both, no line is written.
5. A failure to write changes neither the envelope nor the exit code.
6. `hd usage` prints one JSON object: `file`, `recording`, `skipped_lines` and `totals[]` by target and model (the token totals include `cache_write_tokens`). A total is `null` when no run reported the value. A record that exists and cannot be read gives `usage` (exit 2).

## 6. Adapter interface

Each file in `src/dispatch/harnesses/` exports one object:

```js
export default {
  id, name, cli,                      // "codex", "OpenAI Codex CLI", "codex"
  capabilities: { resume, schema, maxCost, models, efforts: [...] },
  resolve(env),                       // -> { command, prefixArgs } with an absolute command, or undefined
  candidates(env),                    // optional: every { command, prefixArgs, via }. diagnose() takes the highest version.
  prepare(request, { command, prefixArgs, exec }),  // optional, async: a no-model call before the run. Its result goes into ctx. A DispatchError stops the run.
  buildInvocation(request, ctx),      // -> { args, stdin, tempFiles }   pure, no I/O except ctx.tempFile()
  parseOutput(result, ctx),           // -> { ok, text, session_id, usage, structured, cost_usd, model, denied_actions, error }  pure
  authCheck: { args, parse },         // optional, no model call
  listModels: { args, parse },        // optional
};
```

`buildInvocation` and `parseOutput` must be pure functions. The tests call them with tables and fixtures.

## 7. Target mappings

All flags below come from the `--help` text of the installed versions, read on 2026-11-20 (`--tools` and `web_search` on 2026-12-27). Read the help text again before you write each adapter.

### 7.1 Claude Code (`claude` 2.1.316)

| Request | Arguments |
|---|---|
| Base | `-p --output-format json --permission-prompts none` |
| Prompt | `stdin` |
| `--model`, `--effort` | `--model <id>`, `--effort <level>` |
| `--access read` | `--permission-mode manual --restricted --strict-mcp-config --tools Read,Glob,Grep,WebSearch,Agent,Skill`, and `--disallowedTools Edit Write NotebookEdit` as the LAST option (three separate values) |
| `--access write` | `--permission-mode acceptEdits` |
| `--resume` | `--resume <session_id>` |
| `--schema` | `--json-schema <schema text>` |
| `--cwd` | Process working directory |
| `--max-cost` | `--max-budget-usd <usd>` (`claude --help` 2.1.354, read on 2026-12-26: only with `--print`, which `-p` is) |

Output: one JSON object. Fields confirmed by live runs (2026-11-20): `result`, `is_error`, `session_id`, `total_cost_usd`, `usage` (`input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`), `modelUsage` (one key: the model id), `structured_output` (with `--json-schema`) and `permission_denials` (an array of `{ tool_name, tool_use_id, tool_input }`, empty when none). Each `tool_name` goes to `denied_actions`. A run with an answer and denials stays `ok`.

Read access (correction of defect D9). Live evidence, scratch repository with allow rules for `Bash(*)`, `Edit` and `Write`:

- `--permission-mode manual --permission-prompts none` alone ran `npm test` and wrote a file. An allow rule beats the mode. (Claude Code ignores the allow rules of a workspace that is not trusted, so the defect shows in a trusted workspace or with a user rule.)
- `--restricted` removes the shell tools and ignores the settings files, but a rule that arrives by `--settings` still let `Write` work.
- `--restricted --disallowedTools Edit Write NotebookEdit` wrote nothing. A deny rule wins over an allow rule.
- `--strict-mcp-config` keeps MCP servers out, and a read question is still answered.
- Live runs of 2026-12-27 (2.1.354): the flags without `--tools` wrote nothing, but the init event listed 22 tools, `EnterWorktree` and `Artifact` included. With `--tools`, only the named tools are present, also for a sub-agent. `StructuredOutput` comes in addition with `--json-schema`.

So a read run has no shell tools, no edit tools, no MCP servers (the config files are ignored and `--strict-mcp-config` is set), and no hooks from the user, project or local settings. Managed settings and `--settings` still apply (`claude --help`). Side effect seen in every run without `--restricted`: the hooks of the operator ran.

Write access refuses each shell command that needs approval, because nobody can answer a prompt (`--permission-prompts none`). A task that must run tests can fail with `--access write`.

Cost cap. A result with `subtype` `error_max_budget_usd` maps to `ok` false, `target-error`, and a message that names the cap. It does not map to `usage-limit`, because the target stays usable. Proved by one live run on 2026-12-26 (Claude Code 2.1.354, Haiku 5.5, cap 0.0001 USD): the program had spent 0.0059598 USD when it stopped, so the cost can be above the cap. Fixture: `real-budget-stop.stdout.json`. Live runs on 2026-12-26 also proved the cap with `--resume`, a stop before any file change, and a stop after file changes (fixture `real-budget-stop-write`). At a stop, `text` is empty, because Claude Code prints no answer. In the write run, `usage` left out the last model call and `cost_usd` included it.

### 7.2 OpenAI Codex (`codex` 0.154.0, 0.167.0-alpha.4.1 and 0.179.0)

| Request | Arguments |
|---|---|
| Base | `exec --json --skip-git-repo-check -o <temp file>` |
| Prompt | `-` as the prompt argument, text on `stdin` |
| `--model` | `-m <id>` |
| `--effort` | `-c model_reasoning_effort="<level>"`. All five levels (`low`, `medium`, `high`, `xhigh`, `max`) are passed on. The service decides what a model accepts. |
| `--access read` | `-c sandbox_mode="read-only"` |
| `--access write` | `-c sandbox_mode="workspace-write"` |
| Approval, both modes | `-c approval_policy="never"` on `exec` and on `exec resume` |
| Hardening, `--access read` only | `--disable plugins --disable apps --disable computer_use --disable browser_use --disable browser_use_external --disable in_app_browser --disable hooks -c web_search="disabled"`, and `-c mcp_servers.<name>.enabled=false` for each enabled MCP server (a quoted TOML key when the name has a character outside `A-Za-z0-9_-`). On `exec` and on `exec resume`. |
| Server list, `--access read` only | One call before the run: `<codex> mcp list --json --disable plugins --disable apps` (no model call, limit 20 s, tree kill). Output: a JSON array of `{ name, enabled, disabled_reason, transport, startup_timeout_sec, tool_timeout_sec, auth_status }`. |
| `--resume` | `exec resume <session_id> -` with the same options. `resume` has no `-s` and no `-C` flag. |
| `--schema` | `--output-schema <file>` |
| `--cwd` | `-C <dir>` on a new session. Process working directory on `resume`. |

Output: JSON Lines. Take the final answer from the `-o` file, else from the LAST `agent_message` item (a run can have several; a real schema run had two). Take the session id and usage from the events. Events confirmed by live runs (2026-11-20): `thread.started` with `thread_id`, `item.completed` with `item.type` `agent_message` (or `error`, a warning, or `command_execution`), `turn.completed` with `usage` (`input_tokens`, `cached_input_tokens`, `cache_write_input_tokens`, `output_tokens`, `reasoning_output_tokens`), `error`, `turn.failed`. `total_tokens` is not reported: it stays `null`.

Approval policy. Live evidence: with the operator's `approval_policy = "on-request"`, `-s read-only` still let `Set-Content` write a file. With `-c approval_policy="never"` the same command got "Access to the path ... is denied". So every run passes `approval_policy="never"`. It is right for write access too: nobody can answer an approval in headless mode.

Read hardening. The sandbox covers shell commands and file writes only. Live evidence (2026-11-20, Codex 0.167.0, `codex mcp list --json`, no model call):

| Flags | Servers listed as enabled |
|---|---|
| none | `cua_repl`, `node_repl`, `trail` |
| `--disable computer_use`, or four `plugins."<name>".enabled=false` | the same three |
| `--disable plugins` | `node_repl`, `trail` |
| `--disable plugins` and `-c mcp_servers={}` | `node_repl`, `trail` (the override does not remove them) |
| `--disable plugins` and `-c mcp_servers.<name>.enabled=false` for each | none |

An override for a server that the user config does not define fails ("invalid transport"). Codex 0.179.0 splits the key at each dot, also inside quotes. So a server that is on and has a dot in its name stops the read run with `target-error`. So `hd` lists the servers first and switches off only the ones that exist. Two live runs with the flags above: a forced prompt saw no computer-use tool, no connected-app tool and no MCP server tool, and a file write was refused; a read question was answered. **Fail closed:** if the list call fails, times out, is not a JSON array, or holds a server without a name, the read run does not start (`target-error`, "The MCP servers could not be listed"). A write run keeps the plugins and servers of the user and makes no list call. `--ignore-user-config` is not used: it makes every command fail on Windows.

Tools that remain in a hardened read run: `exec_command` and `write_stdin` (sandboxed), `apply_patch` (refused by the sandbox), `view_image`, image generation, the goal tools, the multi-agent tools and the MCP resource list tools. The built-in web tool is off with `-c web_search="disabled"` (live, 0.179.0, 2026-12-27). `tools.web_search=false` does not remove it.

Failure events were confirmed by live runs (2026-11-20): `error` and `turn.failed` carry the message (a JSON document, or text), and `item.completed` with `item.type` `error` is a warning. A usage limit arrives as `error` and `turn.failed` with the text "You've hit your usage limit ... try again at 12:10 PM". It maps to `usage-limit`.

Choice of the program. One machine can hold several copies of `codex`, with different versions. The service can refuse a model for an old copy (live evidence: 0.154.0 refused `gpt-6.2-astra` and `gpt-5.5` for a ChatGPT account; the Codex Desktop copy 0.167.0-alpha.4.1 accepted the model). So `resolve` collects all candidates and takes the highest version:

1. The override `HARNESS_DISPATCH_CODEX_PATH`, when set. It ends the search.
2. Each real `codex.exe` on `PATH`; the entry file of each npm `codex.cmd` shim on `PATH` (start `process.execPath` with that file: the official launcher, no copy needed); the folders `~/.local/bin` and `%LOCALAPPDATA%\Programs\codex`; and, on Windows, `%LOCALAPPDATA%\OpenAI\Codex\bin\*\codex.exe` (the Codex Desktop app).
3. Each candidate runs `--version` one time for each process. The numbers are compared as numbers. A pre-release is lower than the same release (`0.167.0-alpha.4.1` is lower than `0.167.0`, and higher than `0.154.0`). A candidate that cannot answer is skipped. A candidate that is too slow (the probe rule below) has no version, so it is also left out of the comparison. It is not hidden: `diagnose` returns `slowCopies` (the number of slow copies) and `hd doctor` names the count in a note. When no copy answers, the first candidate stays the choice. A tie goes to the candidate that comes first in the list above.
4. The probe. One `--version` run has a limit of 60 seconds. Reason: a first start of `agy` took 52 seconds in a live check (finding F3), and the earlier limit of 20 seconds made it look broken. After a timeout, the probe runs one more time. A probe that times out twice gives `probe: "slow"` and `startable: null`: the state is unknown, and it is not "not startable". A spawn error or a non-zero exit gives `probe: "failed"` and `startable: false`. An answer gives `probe: "ok"`. `hd list` and `hd doctor` show `probe` for each target. `hd doctor` adds a note for a slow target, sets `ok` to `false`, and uses exit code 1 (not 3). The envelope of `run` is not changed: a `run` does not need the probe for a single candidate.
5. With one candidate, no probe runs in `dispatch`. `list` and `doctor` probe the targets in parallel, and the output keeps the target order. `hd list` shows the selected path (`executable`), how it was found (`via`) and its `version`.

Other targets use the same override and a one-candidate list.

### 7.3 Google Antigravity (`agy` 1.6.4)

| Request | Arguments |
|---|---|
| Base | `-p <prompt> --output-format json --print-timeout <seconds>s` |
| Prompt | One line on stdin: `{"event":"user","message":{"content":"<prompt>"}}`. No limit of `hd`. Needs version 1.1.15 or later. |
| `--model`, `--effort` | `--model <slug>`, `--effort <level>` |
| `--access read` | `--mode plan --settings {"permissions":{"deny":["command(*)","write_file(*)","mcp(*)","execute_url(*)","read_url(*)"]}}` (the JSON is one argument) |
| `--access write` | `--mode accept-edits` |
| `--resume` | `--conversation <id>` |
| `--schema` | `--json-schema <path>` |
| `--cwd` | Process working directory |
| Models | `agy models` prints `<slug><TAB><label>` lines after one status line |

Read access. Live evidence (2026-11-20, a scratch repository whose `npm test` writes a file, and settings that allow `command(npm test)`):

- `--mode plan` alone is advice to the model. A forceful prompt made `agy` run `npm test`, and the command wrote a file.
- `--mode plan --sandbox` does not enforce read access. The first call failed in the sandbox (EPERM). The agent called the command again, and it ran unsandboxed with exit 0. The allow rule also grants the `unsandboxed(...)` permission. So `--sandbox` is not used.
- `--settings {"permissions":{"deny":["command(*)"]}}` works. The command tool answered "Permission denied for unsandboxed(npm test). Matches user-configured deny rule." No file was written. A deny rule wins over an allow rule. The pattern `command` without `(*)` does not match: the command ran.
- In 1.5.13 a hook of plan mode refused `write_file`. In 1.6.4 it does not: the agent and a sub-agent wrote files (2026-12-27). An MCP tool with an allow rule ran too. So the deny list covers these actions. `unsandboxed(*)` is not used: 1.6.4 ignores it as invalid, and `command(*)` covers it.

So read access is `--mode plan` plus the session deny rules. `--settings` is for the session only and is never saved. **A read dispatch to Antigravity can read and search files. It cannot run any shell command and cannot write files.** MCP tools and the browser are refused. Page fetches have deny rules, but the agent has no tool for them, so no live call reached the rules. `mcp(*)` does not refuse `list_resources` (live, 1.6.4, 2026-12-27). `search_web` stays. A call that a deny rule refuses is not in `denied_actions`. A task that needs a command (a test run, `git log`) needs `--access write`. If the agent reports a denial in its answer, the run is still `ok`: the agent answered. Write access is `--mode accept-edits` with no deny rule. Also: `--mode plan` puts `/plan ` in front of the prompt that the model sees.

Output: one JSON object with `conversation_id`, `status`, `response`, `error`, `duration_seconds`, `num_turns`, `structured_output`, `usage` (`input_tokens`, `output_tokens`, `thinking_tokens`, `cache_read_tokens`, `total_tokens`), and `denied_actions` (array of `{ action, display_name }`). The run is good only when the exit code is 0 and `status` is `SUCCESS`. Exit code 1 is a general failure or an unknown model.

Denied actions. In headless mode `agy` cannot ask for a permission. It denies the tool call, prints `denied_actions`, and a line on `stderr` that names the missing permission. The run can still have `status` `SUCCESS` and an empty `response`. When `response` is empty and `denied_actions` is not empty, `hd` reports `ok` false, `error.code` `permission-denied` (exit 1), and a message that names the denied actions and says that the operator can add an allow rule under `permissions.allow` in the `agy` settings. The message does not repeat the bypass flag that the `stderr` text suggests. `denied_actions` of the envelope holds one string for each record, such as `"command: Bash"`.

A caller that runs `hd` itself under `agy` needs an allow rule for `node` (`command(node)`), or the shell call is denied. That rule lets each Antigravity session run each Node program.

Live checks (2026-11-20): `-p <prompt>`, `--conversation`, `--json-schema` (fills `structured_output`) and `--mode accept-edits` (writes a file) all work.

`agy` is a real executable at `%LOCALAPPDATA%\agy\bin\agy.exe`. A shell that started before the install does not have it on `PATH`. Check that location when `PATH` does not have it.

`read_resource` reads a resource of an MCP server of the user although `mcp(*)` is denied (live, 1.6.4). There is no rule for it. `toolPermission` `strict` refuses `read_file` too, so it is not used.
Output: one JSON event for each line (`init`, `step_update`, `result`). The `result` of the last `result` event has the fields above. A stream without a `result` event is `bad-output`.
Later work, not in version 1: warm sessions, and `agy acp`.

### 7.4 ZCode (`zcode.cjs` 0.18.4)

| Request | Arguments |
|---|---|
| Start | `node --import=data:<module> <zcode.cjs>`. The module sets `ZCODE_BUILTIN_PROVIDER_CONFIG_FILE` and `ZCODE_MODEL_RETRY_MAX_RETRIES=3`, when the user did not set them. |
| Base | `--json --workflow-mode disabled` |
| Prompt | `--prompt=<text>`, at most 24,000 characters. A prompt that starts with `/` gets `Task: ` in front, or ZCode runs it as a command. |
| `--access read` | `--mode plan --disallowed-tools=<list>` (list: `READ_REMOVED_TOOLS` in `zcode.mjs`) |
| `--access write` | `--mode edit --disallowed-tools=AskUserQuestion,EnterPlanMode,ExitPlanMode` |
| `--resume` | `--resume <sess_id>` |
| `--model`, `--effort`, `--schema`, `--max-cost` | `usage` |

The command line has no allow list of tools. So the first barrier is plan mode, which refuses each tool that is not read-only, also a new one. The list of removed tools is the second barrier. `--mode` is always passed, because the default for `--prompt` is `yolo`. Output: one JSON object with `sessionId`, `response` and `usage`. A failure has text on stderr only. `hd` keeps only its error lines, because the text holds a device id.

## 8. Safety rules

1. **Depth guard.** Read `HARNESS_DISPATCH_DEPTH` (default 0). Refuse `run` when the depth is equal to or more than `HARNESS_DISPATCH_MAX_DEPTH` (default 1). Start the target with the depth plus 1. The guard is one environment variable. It stops an accident (a loop between harnesses), not an intention: a dispatched agent that unsets the variable or raises the maximum in its own shell can dispatch again. It is a safety net, not a security limit. Live evidence (2026-12-27): `depth-exceeded` from inside Codex (read), Antigravity (write) and Claude Code (write arguments, with an allow rule for the session). Record: `docs/handoffs/2026-12-27-prove.md`.
2. **No bypass flags.** Do not pass `--dangerously-skip-permissions`, `--dangerously-bypass-approvals-and-sandbox`, or `bypassPermissions`.
3. **No shell.** Use `spawn` with an argument array and an absolute command.
4. **Timeout.** Stop the process tree. On POSIX start the child in its own process group and signal the group. Do not give the result before the stop is done: a caller ends when it has the result, the direct child ends with it, and then nothing leads to the rest of the tree. Measured on 2026-12-26 at full CPU load: without the wait, a grandchild survived in 14 of 18 runs. With the wait, in 0 of 12.
   **The stop on Windows.** The snapshot way goes first (`src/util/windows-tree.mjs`: Toolhelp process snapshots from Windows PowerShell, in rounds until no process of the tree is left). `%SystemRoot%\System32\taskkill.exe /PID <pid> /T /F` is the fallback. Reason: `taskkill` makes one process list and kills later, so a helper that starts in between stays. It also reads WMI, and WMI cancels the query after about 30 seconds on a very loaded machine. `taskkill` starts at once when the snapshot way fails, and beside it after 5 seconds. Measured on 2026-12-27 with all processors busy, 8 runs each: the snapshot way 1.8 to 2.7 seconds, `taskkill` 0.6 to 1.2 seconds. After a success of `taskkill`, the snapshot way gets 5 more seconds. The whole stop has a limit of 45 seconds.
   **Process ids.** Windows uses process ids again. The snapshot way checks the start time (UTC) of each process, holds its handle, and then reads the parent again in a second snapshot. A child that the user cannot open gives exit code 4. `taskkill` knows only the id. So it starts only while Node has not seen the end of the child (Node then holds a handle, and the id stays), and never after exit code 3 (the id belongs to another program) or 4 (processes refuse to stop) of the snapshot way.
   **A finished target with an open output.** After the end of the child, wait for the output until it is silent for 5 seconds, and for at most 30 seconds. `--timeout` does not count then. Give the real exit code and output. Do not stop the helper that holds the output.
   **Stop signals (POSIX).** When the entry point gets SIGTERM, SIGINT or SIGHUP, it sends SIGKILL to the group of each running child (to the child itself, when it has no group of its own). It starts no new child. It lets the run end for at most 2 seconds, so that the log and the use record are written and the temporary files are deleted. Then it raises the same signal again. A second signal changes nothing. With no running child it ends at once. An import of a module installs no handler. The caller must not rely on a JSON result after a stop signal. SIGKILL cannot be handled: the watchdog stops the target then.
   **The watchdog (hard kill).** `execute` with `killTree` starts a second process (`src/util/watchdog.mjs`): `node -e` with the program as text, because the skill is one file. It is detached, holds no output, opens no window, and gets no `NODE_OPTIONS`. It holds a pipe of `hd`. `hd` sends a goodbye when the target ends, or when the stop after a timeout is done. When the pipe closes without a goodbye, the watchdog sends SIGKILL to the process group (POSIX) or runs the snapshot program (Windows, at most 120 seconds). It never runs `taskkill`: nothing holds the process id of the target then. It gives the snapshot program the latest possible end of the target, and a process that started later is not a child of the target. For a Node target on Windows (the command is `process.execPath` or its name is `node`), the watchdog lists the direct native children of the target 2 seconds after its own start, and again after 5 and 20 more seconds only while there is none. It keeps the id, the exact start and the last time at which each one was seen. After a hard kill they are roots beside the target, with the same id rules. A listed id with a new owner is left out. A call with a limit of more than 60 seconds gets its watchdog at once, and each other call after 1 second, so a short probe needs none. The watchdog leaves at the latest 105 seconds after the time limit of the call, and then it stops nothing. A watchdog that cannot start does not change the result. Proof: `test/dispatch/watchdog.test.mjs` on Windows 11 and on Kali Linux (WSL2), 2026-12-27, with fake targets.
   Proof: `test/dispatch/exec.test.mjs` and `test/dispatch/signals.test.mjs` on Kali Linux (WSL2, Node 22.23.0), 2026-12-26 and 2026-12-27, with fake targets. The Windows stop: `test/dispatch/exec.test.mjs` on Windows 11, 2026-12-27, where the order with `taskkill` first left 26 to 29 helpers in 5 of 5 runs, and the new order none in 5 runs. The POSIX tests also pass on macOS (GitHub machines, Apple silicon and Intel, 2026-12-27). Windows has no stop signals between processes, so no handler is installed there. A job object stops the direct child when `hd` ends, and the watchdog stops its helpers. The list of the helpers that can stay, with the reason for each, is in `docs/safety.md`.
5. **Temporary files and logs.** Delete the temporary files after the run. Keep the log file. The log and the temporary files are in one per-user folder, `<tmpdir>/harness-dispatch-<user id or name>`, made with mode 0700 on POSIX (on Windows the mode has no effect). A folder that exists and is a link, a file, or (POSIX) of another user is not used: a new folder `<name>-XXXXXX` is made. When no safe folder can be made, the result is `target-error`, and the target does not start. A user key with a character outside `A-Za-z0-9.`, or longer than 64 characters, is cleaned and cut, and gets `_` and 12 hex digits of its sha256. So two keys never share a name, and no name looks like a `-XXXXXX` folder of another user. Proved on Kali Linux (WSL2) on 2026-12-26 with a folder of a real second user id. That proof was not made on macOS. The log file has mode 0600. At each `run`, `hd` cleans the per-user folder and each folder `<name>-XXXXXX` that is a real folder and (POSIX) of this user. It deletes only a regular file (not a link) with the exact name of an `hd` log (`<target id>-<time>-<random>.log`) that is older than 7 days. It removes a `-XXXXXX` folder only when it is empty, older than the limit, and not the folder of this run. `HARNESS_DISPATCH_LOG_DAYS` sets the days (`0` turns all of this off). A failure of the cleanup never fails a run.
6. **Environment.** Give the target the caller's environment plus the depth variable. With `--env base`, give it only the names of the base list (`src/dispatch/guard.mjs`) and the names of the caller. Do not print the environment.

## 9. The skill file

`skill/harness-dispatch/SKILL.md` requirements:

1. Front matter with `name: harness-dispatch` and this description:
   `Send a self-contained task to a different coding agent CLI on this machine (Claude Code, OpenAI Codex, Google Antigravity, ZCode) and get one JSON result back. Use when the operator asks to dispatch, delegate or hand work to another harness or model family, to get a second opinion from a different vendor's model, or to run a task on a cheaper model that this harness does not offer. Do not use for work that a sub-agent of the current harness can do.`
2. Not more than 120 lines. Plain Markdown. No tool name that only one harness has.
3. It tells the agent to run `node "<folder of this file>/scripts/hd.mjs" ...`.
4. It contains: when to use it and when not, the `run` command with one example for each target, the envelope fields that matter, the exit codes, and the rules below.
5. Rules for the calling agent:
   - Write a brief that stands alone: goal, files, constraints, the test that proves completion, and the shape of the answer.
   - Use `--access read` unless the operator approved a write for this task.
   - Do not put secrets in a prompt.
   - Run `hd doctor --to <id>` one time before the first dispatch to a target.
   - Check the result yourself. A dispatched answer is a report, not a proof.
   - After a failure, do not dispatch the same task more than one more time.
   - Tell the operator which target and model did the work, and the usage.
6. ASD-STE100 writing style.

## 10. The installer

`scripts/install-skill.mjs` copies `skill/harness-dispatch/` into harness skill folders.

| Target id | Folder (proved on this machine on 2026-11-21, stage H5) | Harnesses that read it |
|---|---|---|
| `claude` | `~/.claude/skills/harness-dispatch` | Claude Code |
| `codex` | `~/.codex/skills/harness-dispatch` | Codex |
| `antigravity` | `~/.gemini/config/skills/harness-dispatch` | Antigravity (it does not read the shared folder) |
| `agents` | `~/.agents/skills/harness-dispatch` | ZCode, OpenCode, Cline, DeepSeek Harness |

The ids `zcode`, `opencode`, `cline` and `deepseek` are aliases of the target `agents`. These harnesses have no folder of their own in the installer: a second copy only makes the harness find the skill two times. No target is "unsupported". The installer has no code for the old folders.

1. The default is a dry run that prints each planned copy. A copy needs `--apply`.
2. `--target <id>` selects targets or aliases. It can occur more than one time. One folder gets one step: `--target zcode --target cline` gives one step, for `~/.agents/skills/harness-dispatch`. Without `--target`, the plan has at most four steps (`claude`, `codex`, `antigravity`, `agents`), and each step is skipped when the harness home folder does not exist. The plan names the harnesses that read each folder. An unknown id gives exit code 2. `--home <dir>` replaces the home directory, for tests.
3. `--uninstall` removes only folders that the installer made. A marker file `.harness-dispatch-install.json` proves this.
4. **No session runs the installer with `--apply` on the real home directory.** The operator does that.
5. `bin/harness-dispatch-install.mjs` runs the same installer with `npx`. The default is a dry run.

## 11. Build

`scripts/build-dist.mjs` builds one bundle, `skill/harness-dispatch/scripts/hd.mjs`, from `src/dispatch/cli.mjs`. The bundle runs `runScript` when Node starts it as a script.

## 12. Tests and definition of done

No test calls a model. No test writes to the real home directory or to a real `PATH` directory. A test of `run` gives an environment whose home is a temporary folder, or has no home.

1. `buildInvocation`: a table of requests for each adapter, with the exact expected argument array.
2. `parseOutput`: fixtures in `test/fixtures/<harness>/`. Name a fixture `synthetic-*` when it does not come from a real run.
3. `dispatch()` with an injected spawn function: success, non-zero exit, timeout, output that is not JSON, depth guard, target not installed.
4. CLI: usage errors give exit code 2, and `stdout` is one JSON line in each case.
5. Bundle smoke test: `node skill/harness-dispatch/scripts/hd.mjs list` gives exit code 0 and valid JSON.
6. Installer: dry run and `--apply` against a temporary `--home`; the default plan; each alias; one step for one folder; `--uninstall`; an unknown id.

Done means: `npm test` passes, `npm run build:dist` leaves no difference in the committed bundles, and the handoff note lists each deviation from this contract with its reason.

## 13. Not verified, and gates

1. The JSON field names of `claude` and `codex` output in sections 7.1 and 7.2 were confirmed by live runs (2026-11-20 and 2026-12-26). The real fixtures in `test/fixtures/claude/` and `test/fixtures/codex/` (`real-*`) are the proof. A new version of a target can change them: a live probe uses model quota, so the operator must approve it.
2. Read access was tested live for all four targets (section 7). Claude Code: the old mapping was disproved and replaced (7.1). Codex: the sandbox plus `approval_policy="never"` holds for files and shell; the features and servers switched off in a read run remove computer-use, connected apps and MCP tools; the built-in web tool is off (7.2). For `agy`, `--mode plan` alone was shown NOT to enforce read access (section 7.3); `--mode plan` plus session deny rules for commands, file writes, MCP tools and URLs is the mapping (`--sandbox` was shown not to enforce it).
3. `hd doctor` authentication checks for `agy`: no status command is known. Report `unknown` if there is none.
4. Gates for every session: a live dispatch, an installer run with `--apply`, `git push`, a release, and a message to an external party.
