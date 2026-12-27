# ZCode as a target, OpenCode, and two questions about Antigravity (piece Z)

Model of this piece: `claude-opus-5-6`. Effort: `high`. State: the free checks are complete. The live runs follow.

## Free checks of ZCode (0.18.4, no model call)

- The program is `%LOCALAPPDATA%\Programs\ZCode\resources\glm\zcode.cjs`. `--help` names the options. There is no option for the model, the effort, a JSON Schema or a cost cap.
- **The default mode of `--prompt` is `yolo`.** An adapter must always pass a mode.
- The program does not start a prompt by itself. It looks for `zcode-builtin.json` in a folder that the app does not have. The variable `ZCODE_BUILTIN_PROVIDER_CONFIG_FILE` gives the path.

A local stand-in model service took the place of the vendor. It answered with fixed tool calls. The program had its own scratch home folder, and no credential was used. So each tool call below is certain, and it does not depend on what a model wants to do.

| Check | Result |
|---|---|
| Plan mode alone, 26 tools: `Write`, `Edit` | "Plan mode only allows read-only, non-destructive tools" |
| Plan mode alone: `Bash` with `ls` | It **ran**. The program decides by itself which command is read-only. So the read mapping removes `Bash`. |
| Plan mode alone: MCP tool, with and without `readOnlyHint` | Refused. The same with an allow rule of the user for the tool, and with `permission.mode` `yolo` in the user settings. |
| Plan mode alone: sub-agent whose definition asks for `bypassPermissions` | The sub-agent started. Its `Write`, `Bash` and MCP calls were refused. |
| Read mapping: the same calls | `Write`, `Bash`, `Edit`, `Agent`, `CreateSession`, `ExitPlanMode`, `mcp__node_repl__js`: "No such tool available". MCP: refused. No file. |
| Read mapping on `--resume` of a write session | The same refusals. No file. |
| Write mapping (`--mode edit`) | `Write` worked. `Bash` with an effect was refused. **`Write` outside the working folder worked too.** |
| MCP server in `.zcode/config.json` of the working folder | Not started: the folder is not trusted. |
| HTTP 401 and 429 | `not-authenticated` and `usage-limit`. With the retry default of the program, a 429 took more than 200 seconds. |
| Prompt that starts with `/` | The program would run it as a command. The adapter puts `Task: ` in front. |

## OpenCode (free check, no install)

This machine has only the desktop app (1.19.5). No `opencode` program is on `PATH`, in the npm folder, in `~/.opencode` or in the app folder. The app package has no `run` command and no `serve` command. So there is no headless command, and OpenCode cannot be a target on this machine. The row closes with this fact. The command line program is a separate package, and its install is a decision of the operator.
