# harness-dispatch

`harness-dispatch` is a skill for coding agents. An agent in one harness runs one script and sends a task to a different coding agent CLI. The script returns one JSON result.
The targets are Claude Code, OpenAI Codex, Google Antigravity and ZCode. The script has no dependencies and needs Node 22 or later.
This repository does not install the skill on its own. You run the installer yourself ([Install](#install)).

## Who it is for

It is for a person who has two or more of these coding agent CLIs on one machine, with a sign-in for each, and who wants one agent to use another.
It is not for you if you have one harness only. Its own sub-agents are enough then.
The project has one maintainer and no promise of support. Read [what is proved](#what-is-proved-and-what-is-not) and [the safety document](docs/safety.md) before you rely on it.

## Why it exists

Each harness reaches only the models and the plan quota of its own vendor. You often hold several subscriptions on one machine.
Without this skill, you must copy a task by hand from one tool to the next.
With this skill, the agent in front of you does that work. The answer comes back as a small JSON object, so the agent keeps its context small.
The skill starts each target by its absolute path, with no shell. It is read-only by default. It has a guard that stops dispatch loops.

## What you can do with it

- **A second opinion from a different vendor.** Claude Code writes a change. It sends the diff to Codex and asks for a review. A model of another family finds other defects.
- **A task on a cheaper model.** Your main harness uses a large model. It sends a routine task (a summary, a file search, a test list) to a cheaper model that it does not offer itself.
- **Work on a subscription that has quota left.** One plan is at its limit. The agent sends the task to another plan, and the work continues.
- **A structured answer.** Give a JSON Schema. The answer comes back in the `structured` field.
- **A follow-up.** Give the `session_id` of an earlier result to `--resume`. The target keeps the earlier context.

## How it works

The agent runs `hd.mjs`. The script checks the depth guard, finds the target program, starts it with the right flags, and reads its output.

```
caller agent --(node hd.mjs run --to codex ...)--> hd.mjs --(spawn, no shell)--> target CLI
     ^                                                |                              |
     |                                                +-- depth guard, access flags  |
     +----------- one JSON envelope on stdout <-------+------ raw output in a log <---+
```

## Install

You need Node 22 or later, and at least one target CLI that is signed in. The details are in [docs/install.md](docs/install.md).
The default is a dry run: it prints each step and changes nothing. Add `--apply` to make the changes.

**Without a clone.** This way needs `git`, `npm` and a release tag (`v0.6.0` or later):

```powershell
npx --allow-git=all --yes --package github:nishadherath/CodingPlans#v0.6.0 harness-dispatch-install
npx --allow-git=all --yes --package github:nishadherath/CodingPlans#v0.6.0 harness-dispatch-install --apply
```

`--allow-git=all` is for npm 12 and later, which refuses a `github:` address without it. The flag counts for that one command, and this package has no dependency.
This project is not on the npm registry. Do not run `npx harness-dispatch`: npm then looks in the registry, and what it finds there is not from this project. Always give the `github:` address.

**With a clone.** Use this way when you want to read the code first:

```powershell
git clone --branch v0.6.0 https://github.com/nishadherath/CodingPlans.git
cd CodingPlans
node scripts/install-skill.mjs
node scripts/install-skill.mjs --apply
```

The installer makes one folder, `harness-dispatch`, in the skill folder of each harness that it finds. It never replaces or removes a folder that it did not make.

## How to use it

You talk to one agent. That agent sends a task to a different coding agent on this machine and reads the answer. You do not copy text between tools.

### Method 1: ask your agent

After the install, tell your agent in plain words what to send and where. The agent loads the skill and runs the script.

- "Dispatch this diff to Codex and ask for a review."
- "Get a second opinion from Antigravity on this design."
- "Send this summary task to Claude Code on the Haiku model."

Say "with write access" only when the other agent must change files.

### Method 2: run the script yourself

From this repository the command is `node bin/harness-dispatch.mjs`. From an installed copy it is `node <skill folder>/scripts/hd.mjs`. This document calls this script `hd`.

Step 1. Check the targets. These commands start no model.

```powershell
node bin/harness-dispatch.mjs list
node bin/harness-dispatch.mjs doctor
```

`list` shows each target, its program and its version. `doctor` shows if each target is installed, startable and signed in.

Step 2. Send a task. This command uses your plan quota. Access is `read`, the default.

```powershell
node bin/harness-dispatch.mjs run --to codex --prompt "Review src/dispatch/guard.mjs for defects. Give a list with line numbers."
```

Step 3. Read the result. The script prints one JSON object on `stdout`.

| Field | Meaning |
|---|---|
| `ok` | `true` when the target completed the task |
| `text` | The answer |
| `session_id` | Give this to `--resume` to continue the same conversation |
| `usage` | The tokens that the target used |
| `error` | `null`, or a code and a message |
| `log_file` | The raw output of the target |

### The flags that you will use most

| Flag | Use |
|---|---|
| `--to claude`, `--to codex`, `--to antigravity`, `--to zcode` | Select the target |
| `--prompt "<text>"` or `--prompt-file <path>` | Give the task. With neither flag, the script reads the task from `stdin`. |
| `--model <id>` and `--effort <level>` | Select the model and the effort. `hd models --to antigravity` lists the Antigravity models. |
| `--access write` | Let the target change files. The default is `read`. |
| `--cwd <dir>` | The folder that the target works in |
| `--resume <session_id>` | Continue an earlier conversation |
| `--schema <file>` | Get the answer as JSON that agrees with a JSON Schema |
| `--timeout <seconds>` | The time limit. The default is 600. |

### Rules for good results

1. Write a brief that stands alone. Give the goal, the files, the limits, and the form of the answer.
2. Use read access unless the task must change files.
3. Do not put secrets in a prompt. Do not send content from a source that you do not trust.
4. Check the answer. A dispatched answer is a report, not a proof.
5. If `error.code` is `usage-limit`, do not send to that target again until the limit resets.

The full list of commands, flags, error codes and exit codes is in [docs/usage.md](docs/usage.md).

## What it costs

The skill is free, under the Apache-2.0 licence. It has no server and no account of its own, and it makes no network connection of its own.

- Each `run` uses the plan quota or the credit of the account that the **target** is signed in to. With an API key, you pay for the tokens of that key.
- The target starts with no knowledge of your conversation. It reads the files again, and that costs tokens.
- `list`, `doctor`, `models` and `usage` start no model.
- `cost_usd` is in the result only when the target reports it. Claude Code does. `hd` does not estimate.
- `--max-cost` limits Claude Code only, and it is not a hard limit ([the cost cap](docs/usage.md#the-cost-cap)).
- `hd usage` prints the totals of your past runs on this machine.

## What is proved, and what is not

- **Proved by live runs, on Windows 11 only** (2026-12-27): each target answers a task, resumes a session, returns JSON by a schema (not ZCode), writes with `--access write`, and does not write in a read run. The table below gives the versions.
- **Proved with fake targets only:** the test suite passes on Linux and macOS. No live run was made there.
- **Not proved:** a later version of a target. A vendor update can change what the access flags do. A read mapping failed this way before: versions up to 0.4.1 let an Antigravity read run write files ([changelog](CHANGELOG.md)).
- Read access limits what the target can change. It does not stop a hostile text in a prompt from steering the answer, or from using the web search where the target keeps it.

## Targets and callers

Proof state on 2026-12-27 for the targets (Claude Code 2.1.354, Codex 0.179.0, Antigravity 1.6.4, ZCode 0.18.4) and on 2026-11-21 for the callers. All live runs were on Windows 11.

| Role | Harness | State |
|---|---|---|
| Target | Claude Code | Dispatch, `--resume`, `--schema`, `--access write` and enforced read access: proved by live runs. |
| Target | OpenAI Codex | The same five items: proved. A schema run gave a valid `structured` object, but the cheap test model gave a wrong answer text. |
| Target | Google Antigravity | The same five items: proved. |
| Target | ZCode | Dispatch, `--resume`, `--access write` and enforced read access: proved by live runs. No `--schema`, `--model` or `--effort`: it uses the default model of its own settings. Windows only. |
| Caller | Claude Code desktop | Proved. |
| Caller | Claude Code CLI | Proved. It needs an allow rule for the path of the script ([docs/install.md](docs/install.md#the-allow-rule-for-claude-code-cli)). |
| Caller | Antigravity | Proved. It needs the allow rule `command(node)`. This rule lets each Antigravity session run each Node program. A rule for the path of the script is safer, but its form is not tested. |
| Caller | Codex (Desktop and CLI) | Works when a person approves the launcher. Codex asks for approval of the exact `node .../scripts/hd.mjs` command, because that command must run outside the Codex sandbox. The operator tested this by hand on 2026-11-20. A headless `codex exec` run has nobody to approve: there, `hd list` and `hd doctor` run, and Codex refuses `hd run`. |
| Caller | ZCode, OpenCode, Cline, DeepSeek Harness | Not tested as callers. Each one lists the installed skill. All four read the shared folder `~/.agents/skills`, so they need no folder of their own. The record is in [docs/STATUS.md](docs/STATUS.md). |

The installer has four skill folders. They serve seven harnesses ([docs/install.md](docs/install.md)). Each of them loads the skill, and Claude Code, Codex and Antigravity answered a test dispatch through an installed copy. The record is in [docs/STATUS.md](docs/STATUS.md).

## Known limits

- Antigravity, Claude Code and ZCode read runs keep the web search. Codex read runs keep the image generation tool.
- Antigravity starts the MCP servers of a plugin in the working folder, also in a read run. Do not use a folder that you do not trust.
- An Antigravity read run can read the resources of your MCP servers. No permission rule stops it.
- ZCode with write access can write outside the working folder.
- ZCode loads the first `.env` file in the working folder or in a folder above it, also in a read run and also with `--env base`. That file can change how ZCode works.
- Claude Code in write mode refuses each shell command that needs approval.
- Live runs were made on Windows 11 only. The test suite passes on Linux and macOS too, with fake targets.
- The Codex CLI must be recent. Version 0.154.0 was rejected by the service.

The details are in [docs/safety.md](docs/safety.md).

## Report a fault

- A security fault (for example a read run that writes a file): follow [SECURITY.md](SECURITY.md). Do not open a public issue with the details.
- Each other fault: open an issue at <https://github.com/nishadherath/CodingPlans/issues>. Give the output of `hd --version` and of `hd doctor`, your operating system, and `error.code` and `error.message`. Read a log file before you attach it: it can hold private code.
- To change the code, read [CONTRIBUTING.md](CONTRIBUTING.md).

## Documents

| Document | Content |
|---|---|
| [docs/install.md](docs/install.md) | Requirements, the installer, the folder of each harness, the allow rules. |
| [docs/usage.md](docs/usage.md) | Commands, flags, the result envelope, error codes, how to write a brief. |
| [docs/safety.md](docs/safety.md) | What read and write access mean for each target, and the limits. |
| [docs/troubleshooting.md](docs/troubleshooting.md) | Each error code, with the cause and the action. |
| [docs/development.md](docs/development.md) | Layout, tests, bundles, how to add a target. |
| [docs/legacy-cline-providers.md](docs/legacy-cline-providers.md) | The older Cline provider tool, now on a branch. |
| [CONTRIBUTING.md](CONTRIBUTING.md) | The rules for a change. |
| [SECURITY.md](SECURITY.md) | What counts as a security fault, and how to report it. |
| [docs/README.md](docs/README.md) | Index of all documents, and the project records. |
| [docs/STATUS.md](docs/STATUS.md) | The present state: release, install record, proof state, open work, cost. |
| [docs/analysis/2026-12-06-project-analysis.md](docs/analysis/2026-12-06-project-analysis.md) | The project analysis: deliverables, operation, assessment, status, and the proposed improvements with their order. |
| [docs/analysis/2026-12-19-skills-and-optimization-plan.md](docs/analysis/2026-12-19-skills-and-optimization-plan.md) | The skills that help to work on this project, the model and effort policy, and the plan to lower the cost of the work (stages O0 to O6). |
| [CHANGELOG.md](CHANGELOG.md) | Release notes. |
| [skill/harness-dispatch/SKILL.md](skill/harness-dispatch/SKILL.md) | The instructions that the calling agent reads. |
| [docs/design/harness-dispatch-contract.md](docs/design/harness-dispatch-contract.md) | The specification. |

## Licence

Apache-2.0. See [LICENSE](LICENSE).
