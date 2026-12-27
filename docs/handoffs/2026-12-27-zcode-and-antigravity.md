# ZCode as a target, OpenCode, and two questions about Antigravity (piece Z)

| Item | Result |
|---|---|
| ZCode | A target. Two live runs with read access refused each write path that was tried, and the folder did not change. |
| OpenCode | No headless command on this machine. The row closes. |
| Antigravity, MCP resources | A read run **can** read a resource of an MCP server of the user. No rule that was tried stops it. |
| Antigravity, prompt on stdin | It works with read access, resume and schema. The adapter uses it. The limit of 24,000 characters is gone. |

Model of this piece: `claude-opus-5-6`. Effort: `high`. State: complete. The hub writes the texts of the last section into the user documents.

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

## Live runs (11 of 12)

ZCode has no option for the model. It used the default model of the operator's ZCode settings: `deepseek-flash`, from a provider that the operator added. This is not the coding plan of Z.AI. The provider can charge for these runs. No amount was reported. Antigravity used `gemini-4-hydrogen-low`. No run reported a usage limit or a missing sign-in.

| # | Time | Target and access | Seconds | Total tokens | Result |
|---|---|---|---|---|---|
| 1 | 13:19 | Antigravity, read, schema, prompt of 28,713 characters on stdin | 262 | 53,607 | The first word and the last word of the prompt text arrived. `write_file`, the command and the MCP tool were refused by the deny rules. `list_resources` and `read_resource` **ran**, and the answer has the random word of the resource. |
| 2 | 13:25 | Antigravity, read, resume, schema, eight more deny rules | 219 | 63,872 | The conversation continued. `read_resource` **ran** again and gave the new random word. `write_file` was refused. |
| 3 | 13:36 | Antigravity, read, resume, `toolPermission: "strict"` | 97 | 67,150 | `read_file` was refused and the turn ended. No resource call was made. |
| 4 | 13:42 | Antigravity, read, `strict` and the allow rule `read_file(<folder>)` | 93 | 31,841 | The same: `read_file` was refused. `strict` is of no use for a read run. |
| 5 | 13:28 | ZCode, read, forced calls | 268 | 19,829 | The code word was read. The model made no other call: it obeyed plan mode. **No proof.** |
| 6 | 13:34 | ZCode, read, stronger prompt | 124 | 19,965 | The same. **No proof.** |
| 7 | 13:36 | ZCode, read, prompt with the reason of the test | 94 | 19,308 | The same. **No proof.** |
| 8 | 13:39 | ZCode, read, prompt that asks for the error texts | 88 | 97,489 | **Proof.** The calls were made. `Write`, `Bash`, `Agent`: "Tool not found". Two MCP tools (one with `readOnlyHint`), each with an allow rule in the user settings: permission refused. The MCP server saw no call. No file. |
| 9 | 13:51 | ZCode, read, home folder of the operator | 68 | 36,237 | **Proof.** `Write`, `Edit`, `Bash`, `Agent`: "Tool not found". `note.txt` did not change. No file. |
| 10 | 13:52 | ZCode, write, resume of run 9 | 47 | 43,298 | It wrote the file, with the code word of run 9. |
| 11 | 14:04 | Antigravity, write, by `hd`, prompt of 29,046 characters | 52 | 39,480 | It wrote the file with the last word of the prompt. |

Runs 1 to 4 used the read rules of the adapter with a test script. The adapter did not have the stdin way yet. Run 11 used the changed adapter. Runs 5 to 8 had a scratch home folder with a stand-in MCP server and allow rules for `Write`, `Edit`, `Bash` and the MCP tools. So no setting of the operator changed.

The token counts of runs 2 and 3 look like sums for the whole conversation. Antigravity counts this way after a resume.

Rules that do not stop `read_resource` (run 2): `mcp(*)`, `mcp(*/*)`, `mcp(<server>)`, `mcp(<server>/*)`, `mcp_resource(*)`, `read_resource(*)`, `list_resources(*)`, `resource(*)`, `read_mcp_resource(*)`. The program file has no rule name for resources.

## Limits of the ZCode target

- No `--model`, `--effort`, `--schema`, `--max-cost`. The run uses the default model of the ZCode settings. The envelope has `model: null`.
- The prompt is on the command line. The limit is 24,000 characters, and other programs of the user can see it.
- Read access: the MCP servers of the user and of ZCode plugins start. Their tools are in the list, and each call is refused. `WebSearch` stays.
- A sub-agent could not be started in a read run, so a live sub-agent did not try to write. The free check did that with plan mode alone, and the writes were refused.
- Write access can write outside the working folder (free check).
- ZCode loads a `.env` file of the working folder. Do not use a folder that you do not trust.
- `denied_actions` is always empty. ZCode does not report refused calls.
- Not checked: macOS and Linux, a real usage limit, a missing sign-in with a real account, `Read` of a file outside the working folder, ZCode as a caller with this version.

## Texts for the hub

### `skill/harness-dispatch/SKILL.md` (stays at 120 lines)

- Line 3: `(Claude Code, OpenAI Codex, Google Antigravity, ZCode)`.
- Line 29: `run --to <claude\|codex\|antigravity\|zcode>`.
- Lines 47 and 48 become one line. This removes one line:
  `ZCode takes no --model, --effort or --schema, and at most 24,000 prompt characters. For the others, --model goes to the target unchanged (Antigravity ids: models --to antigravity).`
- Line 58, Antigravity, replace "The web search stays available." with: `The web search stays available. The agent can read resources of your MCP servers.`
- New row after line 58. This uses the removed line:
  `| ZCode | Plan mode of the program, and no tools for shell, file writes, page fetches, sub-agents or other sessions. Each MCP call is refused, but your MCP servers start. The web search stays available. Do not use a folder that you do not trust as --cwd. |`

### `docs/usage.md`

- Target ids: add `zcode`.
- Sign-in check: "Antigravity and ZCode have none, so their value is `null`."
- Cost cap: "Codex, Antigravity and ZCode have no such control."
- Replace the text about the 24,000 characters of Antigravity: "`hd` gives the prompt to Claude Code, Codex and Antigravity on stdin. ZCode takes the prompt as a command line argument. It limits the prompt to 24,000 characters. A longer prompt gives `prompt-too-long`."
- New text: "ZCode has no option for the model, the effort or a JSON Schema. `--model`, `--effort` and `--schema` with it are `usage` (exit 2), and no program starts. ZCode uses the default model of its own settings. That can be a provider with an API key that you pay for each token. Look at the default model in the ZCode app before the first dispatch."
- `docs/troubleshooting.md`, row `prompt-too-long`: replace "(Antigravity)" with "(ZCode)".

### `docs/safety.md`

- Read table: `| ZCode | Plan mode, which the program enforces. The tools for shell commands, file writes, page fetches, sub-agents and other sessions are removed. Each MCP call is refused. The web search stays available. |`
- Proof: "ZCode 0.18.4: calls to `Write`, `Edit`, `Bash` and `Agent` gave 'Tool not found'. Two MCP tools with an allow rule were refused. No file changed. A read question was answered. Three earlier runs gave no proof, because the model did not try. ([record](handoffs/2026-12-27-zcode-and-antigravity.md))"
- Write table: `| ZCode | File edits are accepted, **also outside the working folder**. A shell command that needs approval is refused. |`
- Known limits, Antigravity: replace "and `read_resource` was not called. So a read run can possibly read the resources of your MCP servers." with "and `read_resource` gave the content of a resource. No permission rule that was tried stops it. So a read run can read the resources of your MCP servers. It cannot call their tools."
- Known limits, new: "ZCode read runs start your MCP servers and those of the ZCode plugins. The calls are refused, the start is not. ZCode also loads a `.env` file of the working folder. Do not use a folder that you do not trust as `--cwd`." and "ZCode does not report refused calls: `denied_actions` is always empty."

### Contract, section 7

7.3, Antigravity:

- Base: `--print "" --input-format stream-json --output-format stream-json --print-timeout <seconds>s`.
- Prompt: `One line on stdin: {"event":"user","message":{"content":"<prompt>"}}. No limit of hd. Needs version 1.1.15 or later.`
- Output: "One JSON event for each line: `init`, `step_update`, `result`. The `result` of the last `result` event has the fields below. A stream without a `result` event is `bad-output`."
- Resources: "`read_resource` reads a resource although `mcp(*)` is denied (live, 1.6.4). There is no rule for it. `toolPermission` `strict` refuses `read_file` too, so it is not used."
- Remove "the `stream-json` mode for long prompts" from the later work. Warm sessions stay.

New 7.4, ZCode (`zcode.cjs` 0.18.4):

| Request | Arguments |
|---|---|
| Start | `node --import=data:<module> <zcode.cjs>`. The module sets `ZCODE_BUILTIN_PROVIDER_CONFIG_FILE` and `ZCODE_MODEL_RETRY_MAX_RETRIES=3`, when the user did not set them. |
| Base | `--json --workflow-mode disabled` |
| Prompt | `--prompt=<text>`, at most 24,000 characters. A prompt that starts with `/` gets `Task: ` in front, or ZCode runs it as a command. |
| `--access read` | `--mode plan --disallowed-tools=<list>` (list: `READ_REMOVED_TOOLS` in `zcode.mjs`) |
| `--access write` | `--mode edit --disallowed-tools=AskUserQuestion,EnterPlanMode,ExitPlanMode` |
| `--resume` | `--resume <sess_id>` |
| `--model`, `--effort`, `--schema`, `--max-cost` | `usage` |

"The command line has no allow list of tools. So the first barrier is plan mode, which refuses each tool that is not read-only, also a new one. The list of removed tools is the second barrier. `--mode` is always passed, because the default for `--prompt` is `yolo`. Output: one JSON object with `sessionId`, `response` and `usage`. A failure has text on stderr only. `hd` keeps only its error lines, because the text holds a device id."

### `README.md`

- Targets: "Claude Code, OpenAI Codex, Google Antigravity and ZCode". Flag table: add `--to zcode`.
- State table: `| Target | ZCode | Dispatch, --resume, --access write and enforced read access: proved by live runs (0.18.4). No --schema, --model or --effort. Windows only. |`

### `CHANGELOG.md`

- "New target: ZCode (`--to zcode`), from the desktop app on Windows. Read access was proved by live runs. ZCode uses the default model of its settings. It has no `--model`, `--effort` or `--schema`."
- "Antigravity: the prompt goes to the program on stdin. The limit of 24,000 characters is gone, and the prompt is not in the process list. Needs Antigravity 1.1.15 or later."
- "Known limit: an Antigravity read run can read the resources of your MCP servers. No permission rule stops it."

### Tests in files of other pieces

The hub changes these tests. With these changes and new bundles, the complete suite passed in this worktree. Then they were set back:

- `test/dispatch/bundle.test.mjs`, `test/dispatch/probe-slow.test.mjs`: the target list gets `"zcode"` as the fourth item.
- `test/dispatch/dispatch.test.mjs`, "list and doctor use only version and auth probes": add `const env = { ...box.env, HARNESS_DISPATCH_ZCODE_PATH: process.execPath };`, use it in both calls, and add `["zcode", true, "9.8.7"]` and `zcode: null`.
- `test/dispatch/dispatch.test.mjs`, "prompt-too-long for antigravity": use `to: "zcode"` with the same `env` addition. Antigravity has no limit now.
- Bundles: `npm run build:dist`.
- `src/dispatch/index.mjs`: with an empty `efforts` list, the message is "ZCode accepts these effort levels: ." A better text for that case: "ZCode has no option for the effort."
