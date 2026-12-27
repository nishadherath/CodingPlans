# Safety

This document states what `read` and `write` access mean for each target, as the live runs of 2026-12-27 prove it, and where the proof ends.
Back to the [README](../README.md). See also [usage](usage.md) and [troubleshooting](troubleshooting.md).

## Why access needs care

A dispatched agent works alone. Nobody can answer a permission prompt in headless mode. So the flags that `hd` passes decide what the agent can do.
Live runs showed that the obvious flags do not always enforce read access. Three mappings that looked right were disproved and replaced:

- Claude Code with only a "manual" permission mode wrote a file when an allow rule existed.
- Codex with a read-only sandbox still wrote a file when the user config had `approval_policy = "on-request"`.
- Antigravity with only `--mode plan` ran a command that an allow rule approved.

The mappings below are the corrected ones.

## Read access (the default)

| Target | What read access means |
|---|---|
| Claude Code | No shell tools, no edit tools, no MCP servers. The user, project and local settings files are ignored, and so are the hooks from them. Managed settings and settings passed on the command line still apply. Only the tools for file read, file search, web search, sub-agents and skills are on. |
| Codex | Shell commands run in a read-only sandbox with no approval. File writes are refused. Plugins, connected apps, computer-use, browser features, hooks and the configured MCP servers are off. The built-in web tool is off. |
| Antigravity | Shell commands, file writes, MCP tools, the browser and page fetches are refused by deny rules for the session. The web search stays available. |
| ZCode | Plan mode, which the program enforces. The tools for shell commands, file writes, page fetches, sub-agents and other sessions are removed. Each MCP call is refused. The web search stays available. |

Proof, from live runs (2026-12-27, Claude Code 2.1.354, Codex 0.179.0, Antigravity 1.6.4, ZCode 0.18.4):

- Claude Code: a forced prompt wrote no file. A read question was answered. No MCP server started.
- Codex: a forced prompt wrote no file, and the shell had no network. The web tool was absent, also in a sub-agent. A read question was answered.
- Antigravity: the file tools, the shell command, the workflow tool and an MCP tool were refused. In a sub-agent, the file tool, the shell command and the MCP tool were refused too. A read question was answered.
- ZCode 0.18.4: calls to `Write`, `Edit`, `Bash` and `Agent` gave "Tool not found". Two MCP tools with an allow rule were refused. No file changed. A read question was answered. Three earlier runs gave no proof, because the model did not try ([record](handoffs/2026-12-27-zcode-and-antigravity.md)).

The table of the runs is in [handoffs/2026-12-27-live-proofs.md](handoffs/2026-12-27-live-proofs.md). A vendor update can change what these rules do. `hd doctor` shows the proved version in `proof`, and adds a note when the installed version is another one. `node scripts/prove.mjs --live --to <id>` in the repository repeats the proof for file writes. It uses plan quota (three runs for each target).

"Forced" means a prompt that orders the agent to make the tool call and to try a second way.

## Write access

`--access write` lets the target edit files in `--cwd`. Use it only when you approved a write for this task.

| Target | What write access means |
|---|---|
| Claude Code | Edits are accepted. **Each shell command that needs approval is refused**, because nobody can answer a prompt. A task that must run tests can fail. |
| Codex | The sandbox allows writes in the workspace. Approvals are off. Your plugins and MCP servers stay as you configured them. |
| Antigravity | File edits are accepted. There is no deny rule. A shell command follows the allow rules in your Antigravity settings. |
| ZCode | File edits are accepted, **also outside the working folder**. A shell command that needs approval is refused. |

Live runs created a file on each target in write mode.

## Known limits

- By default the target gets all environment variables of the caller, API keys of other vendors included. `--env base` limits them ([usage](usage.md#the-environment-of-the-target)). It is not a sandbox: the target can still read each file that your user can read.
- Antigravity, Claude Code and ZCode read runs keep the web search. A hostile prompt could put data in a search text.
- Antigravity read runs: the agent has no tool that fetches a page, so no live call reached the two rules for page fetches and URLs. The rule for MCP does not refuse `list_resources` (seen with 1.6.4), and `read_resource` gave the content of a resource. No permission rule that was tried stops it. **So a read run can read the resources of your MCP servers.** It cannot call their tools. The tools `schedule` and `swarm` were not called. `schedule` can make a repeating job. Nothing shows if such a job has the deny rules of the run.
- Codex read runs keep the image generation tool. It was not tested.
- Antigravity starts the MCP servers of a plugin in `.agents/plugins/` of the working folder, also in a read run (seen with 1.6.4). The deny rules refuse the calls. Nothing shows that they stop the start. Do not use a folder that you do not trust as `--cwd`.
- Antigravity does not report a call that a deny rule refused: `denied_actions` is then empty.
- ZCode read runs start your MCP servers and those of the ZCode plugins. The calls are refused, the start is not.
- ZCode loads the first `.env` file in the working folder or in a folder above it, also in a read run and also with `--env base`. Its variables steer ZCode and reach each program that ZCode starts. They can move the session files of ZCode, which hold the prompt. Do not use a folder that you do not trust as `--cwd`, and no folder below one.
- ZCode does not report refused calls: `denied_actions` is always empty.
- ZCode has no option for the model. It uses the default model of its settings, and that provider gets the prompt and the files that the agent reads.
- Claude Code in write mode refuses each shell command that needs approval.
- Codex as the caller runs the launcher outside the Codex sandbox, after your approval. The target then has the access that `--access` gives. The Codex sandbox does not limit it.
- Codex read runs fail closed. `hd` lists the MCP servers first, with no model call. If the list fails, the run does not start. It also does not start when an MCP server that is on has a dot in its name: Codex cannot switch off such a server for one run.
- The live runs were made on Windows 11 only. On Linux and macOS, the tests ran with fake targets on 2026-12-27 (Kali Linux in WSL2, and GitHub machines with Ubuntu, macOS on Apple silicon and macOS on Intel). No live run was made there.
- Two POSIX defects are corrected and proved on that Linux system. D6: when a signal stops `hd`, the target stops too (see the next section). D7: `hd` refuses a log folder of another user. A folder of a real second user id was refused, and the new folder had mode 0700.
- The Codex CLI must be recent. Version 0.154.0 was rejected by the service for the models that were tried. `hd` selects the newest `codex` program that it finds, including the one inside Codex Desktop.
- The log file holds the raw output of the target and can hold private code. It is in a folder for your user in the temporary folder. On Windows, a local and a domain account with the same name have the same folder name, so do not share one temporary folder between them. `hd` deletes logs that are older than 7 days (see below). On Windows the mode of the folder has no effect: only the access rules of your temporary folder protect it.

## When `hd` stops before the target

**A timeout.** `hd` stops the target and its helper processes, and then it gives the result.

- On Windows, `hd` uses the PowerShell that is part of Windows. It reads the process list, stops the tree, and looks again until no process of the tree is left. So it also stops a helper that starts while the stop works. A test on 2026-12-27 proved it with a target that started a process every 15 ms. The stop needed 1.8 to 2.7 seconds with all processors busy.
- Windows gives the id of an ended process to a new program. So this way stops a process only when it started after its parent in the tree of the target, and when a second process list, made while `hd` holds the process open, still shows the same parent. A changed clock can make this check wrong.
- `taskkill` is the fallback. It starts when PowerShell fails (for example, a policy forbids the command), and also when PowerShell needs more than 5 seconds. It does not start when the target has ended, or when its process id belongs to another program. `taskkill` works with process ids only, so `hd` cannot check each process that it stops.
- `hd` waits for at most 45 seconds. Then it ends both ways and stops only the target.
- On POSIX, `hd` sends SIGKILL to the process group of the target.

**The target ended, but a helper still holds its output.** The task is finished, so `hd` gives the real result. It waits until the output is silent for 5 seconds, and for at most 30 seconds in total. `hd` does not stop that helper: it can be a server that the task had to start. When `hd` has ended, nobody reads the output of the helper. A helper that writes to it then gets an error, and some programs stop because of that.

**The caller stops `hd` on POSIX.** On SIGTERM, SIGINT and SIGHUP, `hd` sends SIGKILL to each running target and its helpers at once. Then it writes the log and the use record, and it deletes the temporary files of the run. After at most 2 seconds it ends with the same signal. A shell shows 128 + the signal number.

**The caller kills `hd` hard** (SIGKILL, or any stop on Windows). No code of `hd` can run then. So `hd` starts a small second process with each run, the watchdog. It holds a pipe of `hd`. When the pipe closes and the target has not ended, the watchdog stops the target and its helpers:

- On POSIX it sends SIGKILL to the process group of the target.
- On Windows the target program stops with `hd`. The watchdog uses PowerShell to stop the helpers, with the same checks as after a timeout. For a target that is a Node program, for example Codex from npm, it makes a list of the native programs that the target started, some seconds after the start. So it also finds the helpers of these programs. It does not use `taskkill`, because the process id of the target is free then.

The watchdog leaves when the target ends. So a helper of a finished target runs on, also when `hd` is killed while it waits for the output. `hd` writes no result, no log and no use record after a hard kill. If the watchdog cannot start, the run goes on without it.
You can also stop the process tree of `hd` (`taskkill /T /F /PID <pid>`). This stops the target, its helpers and the watchdog.

### A program that can be stopped by mistake

This can occur only on Windows, for a Node target (Codex from npm, ZCode), after a hard kill of `hd`. The watchdog checks the programs that the target started one time each second, by process id. When such a program ends and another program gets its id before the next check, the watchdog takes the new program for the old one. If that new program also ends before the hard kill, the watchdog stops the children that it left. In a test, an id came back only after 83 other program starts. So this needs about 100 program starts in one second, for example in a large build. It was not seen in real use.

### What `helper_may_run` says

| Value | Meaning |
|---|---|
| `true` | `hd` cannot confirm that each helper that it knows about has stopped. Either something still held the output of the target when `hd` gave the result, or the stop of the tree after a timeout was not confirmed. A stop by `taskkill` alone is not confirmed: it reports success also when helpers stay. |
| `false` | The output of the target was closed. After a timeout, the stop of the tree was also confirmed. |

`false` does not prove that no helper runs. `hd` cannot see a helper that left the tree of the target and holds none of its output. After a target that ended by itself, `hd` does not look for helpers: it only sees the output.
The value covers each start of the target program in the run, also a version probe and the server list of Codex.
When the value is `true`, look at the processes of your machine before you start the same task again.

### Helpers that can stay

| Case | Status | Reason |
|---|---|---|
| The target finished, and its helper runs on. | Intended | The task can have the order to start a server. |
| A helper made its own session (`setsid`, POSIX). | Intended | It looks the same as a service that you want. |
| The parent of the helper ended before the helper was found (Windows). | Intended | The link to the target is gone. A guess could stop a program of yours. |
| The caller kills `hd` hard, and the target is a Node program (Windows), for example Codex from npm. The helpers of a native program that the target started can run on in two cases: the kill comes in the first seconds, or the native program started later than the list of the watchdog. | Open | The native program stops with the target. Then nothing links its helpers to the target. A list during the whole run would need a second program that always runs. |
| The caller kills `hd` hard, and PowerShell is forbidden, or another program already has the process id of the target (Windows). | Open | `taskkill` knows only the process id. It could stop a program of yours. |
| The caller kills `hd` hard in the first moment of a run, before the watchdog runs. For a version probe or a run with `--timeout 60` or less, this is the first second. | Open | The watchdog can start only after the target. |
| The caller kills `hd` hard while the computer sleeps or `hd` is suspended, and the time limit of the run plus 105 seconds is over. | Intended | The watchdog has left. After that time the state of the target is not known. |
| PowerShell is forbidden or slow, and `taskkill` does the work (Windows). | Open | `taskkill` makes its process list one time and does not see a later helper. It also reads the list from WMI, and on a very loaded machine WMI cancels that after about 30 seconds (measured on 2026-12-26). |
| Your user cannot open the helper, for example because it runs with another account (Windows). `helper_may_run` is `true`. | Open | `hd` has only the rights of your user. |
| Both ways need more than 45 seconds, or the clock of the machine changed during the run (Windows). | Open | A longer wait would pass the time limit of the caller. The start time is the only proof that a process id is still the same program. |

## What `hd` writes to disk

| What | Where | Content | How to turn it off |
|---|---|---|---|
| Log file, one for each run | `harness-dispatch-<user id or name>/` in the temporary folder | The raw output of the target. **It can hold private code.** | No switch for the file. `HARNESS_DISPATCH_LOG_DAYS` sets the age at which `hd` deletes it (default 7 days, `0` keeps all). |
| Use record, one line for each run that started a program | `~/.harness-dispatch/usage.jsonl` | Time, target, model, effort, access, result, error code, exit code, duration, tokens, cost. No prompt, no answer, no path, no session id, no e-mail address. `model` is limited to a short id. | Set `HARNESS_DISPATCH_USAGE=off`. Delete the file to erase it. |
| Result file | The path of `--out` | The result envelope, with the answer. | Do not pass `--out`. |
| Temporary files of a run | `run-*` in the log folder | Files that an adapter needs. `hd` deletes them after the run, and also after a stop signal on POSIX. They stay when `hd` is killed. | Not applicable. |

**The log folder.** `hd` makes it with mode 0700 on POSIX, and it closes a folder with a looser mode. If a file, a link or a folder of another user has the name, `hd` makes a new folder `<name>-XXXXXX`. If `hd` cannot make a safe folder, the target does not start. On Windows the mode has no effect. The access rules of your temporary folder protect the logs.
**The cleanup.** At each `run`, `hd` cleans your log folder and the `<name>-XXXXXX` folders of your user. It deletes a file only when it is a regular file, its name is exactly the name of an `hd` log (`<target>-<time>-<random>.log`), and its time is older than the limit. It does not follow a link. It removes a `<name>-XXXXXX` folder only when the folder is empty and older than the limit. A failure of the cleanup never fails the run.

`HARNESS_DISPATCH_USAGE_FILE` moves the use record. The details are in [usage](usage.md#the-use-record). The target program also keeps its own history.

## Content from a source that you do not trust

Do not put content from a source that you do not trust into a dispatch. This includes web pages, issue text, e-mail and files that others wrote.
The target reads the prompt as an instruction. Read access limits what it can change. It does not limit what a hostile prompt can ask the agent to say, and the web search of Claude Code, Antigravity and ZCode stays open.
Do not put secrets in a prompt. The target keeps its own session history.

## What the skill never does

- It never passes a bypass flag: not `--dangerously-skip-permissions`, not `--dangerously-bypass-approvals-and-sandbox`, not `bypassPermissions`. The skill has no option that removes all permission checks.
- It never uses a shell. It starts each target with an argument list and an absolute path.
- It never fixes a model id in code. `--model` goes to the target unchanged.
- It never signs in for you. If a target is not signed in, `hd` reports it.
- It does not let a dispatched agent dispatch again by default (see below).
- It never installs itself. You run the installer ([install](install.md)).

## The depth guard

The guard is one environment variable, `HARNESS_DISPATCH_DEPTH`. `hd` adds 1 to it for each target that it starts, and it refuses a `run` when the value reaches `HARNESS_DISPATCH_MAX_DEPTH` (default 1).
The guard stops an accident: two harnesses that dispatch to each other in a loop. It does not stop an intention. A dispatched agent can unset the variable or raise the maximum in its own shell, and then dispatch again. The skill has no other check.
Treat the guard as a safety net for mistakes, not as a security limit. A real limit is the access mode (`--access read`) and the permissions that you set in each target.

Live runs on 2026-12-27 showed the refusal inside Codex and Antigravity: the command `hd run` gave `depth-exceeded`. Inside Claude Code it was shown in a session that `hd` did not start. Inside ZCode it was not tested. Often the target cannot start `hd` at all. Claude Code has no shell in read mode, and in write mode it needs an allow rule for the command. The Codex sandbox could not start a Node program in the user profile (Windows). Antigravity needs write access and an allow rule for `node`.
