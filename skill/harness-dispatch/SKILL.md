---
name: harness-dispatch
description: Send a self-contained task to a different coding agent CLI on this machine (Claude Code, OpenAI Codex, Google Antigravity, ZCode) and get one JSON result back. Use when the operator asks to dispatch, delegate or hand work to another harness or model family, to get a second opinion from a different vendor's model, or to run a task on a cheaper model that this harness does not offer. Do not use for work that a sub-agent of the current harness can do.
---

# harness-dispatch

This skill sends one task to another coding agent CLI. The other agent works alone and returns one JSON object.
You get the final answer and the token usage. You do not get the steps in between. This keeps your context small.

## Use it

Run the script with Node 22 or later. Use the folder that holds this file:

```
node "<folder of this file>/scripts/hd.mjs" <command> [options]
```

If you do not know the folder of this file, find `harness-dispatch/scripts/hd.mjs` in one of these folders:
`~/.claude/skills`, `~/.codex/skills`, `~/.gemini/config/skills`, `~/.agents/skills` (shared: ZCode, OpenCode, Cline and DeepSeek Harness read it).

Use it when the operator asks you to dispatch or delegate, you need a second opinion from another vendor's model, or a cheaper model that this harness does not offer can do the work.
Do not use it when a sub-agent of your own harness can do the work, or when the task needs a person to answer questions.

## Commands

| Command | Purpose |
|---|---|
| `run --to <claude\|codex\|antigravity\|zcode>` | Send a task. Prompt: `--prompt <text>`, `--prompt-file <path>` or stdin. |
| `list` | Show each target, its executable and its version. No model call. |
| `doctor [--to <id>]` | Check: installed, startable, signed in, and if the read access was proved with this version (`proof`). No model call. |
| `models --to <id>` | List model ids (Antigravity only). No model call. |

Options of `run`: `--model <id>`, `--effort <low|medium|high|xhigh|max>`, `--access <read|write>`,
`--cwd <dir>`, `--resume <session_id>`, `--schema <JSON Schema file>`, `--timeout <seconds>` (default 600),
`--max-chars <n>` (default 20000), `--max-cost <usd>` (claude only), `--out <file>`, `--env base[,NAME...]` (the target gets only basic variables and the names you add).

Examples. Put the brief in a file and use `--prompt-file`. Use stdin only when you pipe the text yourself:

```
node "<folder of this file>/scripts/hd.mjs" run --to claude --prompt-file brief.md --model sonnet --effort high
node "<folder of this file>/scripts/hd.mjs" run --to codex --prompt-file brief.md --cwd ./repo --schema answer.schema.json
node "<folder of this file>/scripts/hd.mjs" run --to antigravity --prompt-file brief.md --model gemini-4-neon-high
node "<folder of this file>/scripts/hd.mjs" run --to codex --resume <session_id> --prompt "Now check the tests too."
```

ZCode takes no `--model`, `--effort` or `--schema`, and at most 24,000 prompt characters. For the others, `--model` goes to the target unchanged (Antigravity ids: `models --to antigravity`).
`hd` picks the newest installed `codex` program. `list` shows the one it picked.
To force a program, set `HARNESS_DISPATCH_<ID>_PATH` to an absolute path, for example `HARNESS_DISPATCH_CODEX_PATH`.

What access `read` means for each target:

| Target | Read access |
|---|---|
| Claude Code | No shell tools, no edit tools, no MCP servers, no user, project or local settings, no hooks from them. Managed settings still apply. Only the tools for file read, file search, web search, sub-agents and skills are on. |
| Codex | Shell commands run in a read-only sandbox with no approval. File writes are refused. Plugins, connected apps, computer-use, browser features, hooks and configured MCP servers are off. The built-in web tool is off. |
| Antigravity | Shell commands, file writes, MCP tools, the browser and page fetches are refused by deny rules for the session. The web search stays available. The agent can read resources of your MCP servers. Do not use a folder that you do not trust as `--cwd`: Antigravity starts the MCP servers of the plugins in it. |
| ZCode | Plan mode of the program, and no tools for shell, file writes, page fetches, sub-agents or other sessions. Each MCP call is refused, but your MCP servers start. The web search stays available. ZCode loads the first `.env` file in `--cwd` or in a folder above it. Do not use a folder that you do not trust as `--cwd`, and no folder below one. |

For all targets: do not put content from a source that you do not trust into a dispatch.

Access `write` for Claude Code still refuses each shell command that needs approval. A task that must run tests can fail.

## Write the brief

The other agent knows nothing about your conversation. Write a brief that stands alone:
1. The goal, and the reason for it.
2. The files and folders to read, with paths.
3. The limits: what it must not change.
4. The test that proves completion.
5. The shape of the answer, for example "Reply with a list of defects, one line each."

Do not put secrets in a prompt. The target keeps its own session history, and `hd` keeps the target output in a log file.

## Read the result

`stdout` holds one JSON object. Read these fields first:

| Field | Meaning |
|---|---|
| `ok` | `true` when the target finished the task. |
| `text` | The final answer. It is cut at `--max-chars`; then `truncated` is `true`. |
| `structured` | The parsed answer when you used `--schema`. Else `null`. |
| `session_id` | Use it with `--resume` to continue. |
| `usage`, `cost_usd` | Tokens and cost as the target reports them. `null` means not reported. |
| `model`, `harness`, `access` | What did the work. |
| `error` | `null`, or `{ code, message }`. |
| `denied_actions` | Actions that the target denied, such as `"command: Bash"`. `[]` when none. |
| `helper_may_run` | `true`: a process that the target started can still run. Tell the operator. |
| `log_file` | The raw output of the target. Read it when `text` is cut or `error` is unclear. |

Exit codes: 0 done. 1 the target failed (`target-error`, `timeout`, `bad-output`, `not-authenticated`,
`permission-denied`, `usage-limit`). 2 bad usage (`usage`, `prompt-too-long`).
3 the target is not available (`not-installed`, `not-startable`). 4 the depth guard refused (`depth-exceeded`).

- `usage-limit`: the target hit a usage or rate limit. Do not dispatch to that target again until it resets.
  Tell the operator, with the reset time from `error.message`. Use another target, or wait.
- `permission-denied`: the target needed a permission that it cannot ask for in headless mode. `denied_actions`
  names it. Tell the operator. The operator can add an allow rule in the settings of the target. Do not retry.

## Rules

- Use `--access read` unless the operator approved a write for this task. Access `write` lets the target edit files in `--cwd`.
- Run `doctor --to <id>` one time before the first dispatch to a target, with a shell limit of 240 seconds. `probe: "slow"` means a slow first start: run it again.
  If it says `authenticated: false`, tell the operator. Do not try to sign in for them. If `proof.matches` is `false`, tell the operator before you rely on read access.
- The variable `HARNESS_DISPATCH_DEPTH` stops an accidental dispatch loop. You write the command, so you could change it. Do not change it.
- A harness whose shell needs an allow rule cannot run `hd` in headless mode without it. Antigravity needs
  `command(node)` under `permissions.allow` in its settings. Without it the call is denied. The rule covers each Node program: only the operator decides to add it.
  Claude Code CLI needs an allow rule for the script path only (docs/install.md), not for all of `node`.
- In Codex Desktop and CLI on Windows, qualify the launcher with the absolute skill path. The child CLI may need to write to its own home directory.
  If the sandbox blocks the launch or those writes, request approval for that exact `node .../scripts/hd.mjs` command.
  In Codex tool calls, use `sandbox_permissions: "require_escalated"` with a short justification. Keep the target's requested `--access`.
  If the session cannot request approval, report the restriction and show the exact command for the operator to run.
- Check the result yourself. A dispatched answer is a report, not a proof. Run the test that the brief names.
- After a failure, do not send the same task more than one more time. Read `error` and `log_file` first.
- A dispatch can take minutes. Your shell tool stops a command at its own limit (Claude Code: 120 seconds, at most 600).
  Raise that limit, use `--timeout 500` or less, or run `hd` in the background, and add `--out <file>`. If you stop `hd`,
  the target stops too, the work is lost and the quota is used. On POSIX use SIGTERM: then `hd` also writes the log and deletes its temporary files.
  After a hard kill, a second process of `hd` stops the target. On Windows, some helpers of a Codex from npm can keep running then.
- Tell the operator which target and model did the work, and the usage.
