// Adapter: Google Antigravity (`agy`).
//
// Flags come from `agy --help` (1.5.13 and 1.6.4), read on 2026-11-20 and 2026-12-27:
//   --print ""             print mode. The text is empty: the prompt is on stdin
//   --input-format stream-json   one JSON message for each line of stdin, one turn
//                          for each message. It needs the output format below
//   --output-format stream-json  one event for each line. The last one is `result`
//   --print-timeout <d>    time limit of the run, a Go duration such as 600s
//   --mode                 plan (advice only) | accept-edits (write)
//   --settings <json|path> settings for this session only, never saved
//   --conversation <id>    continue a conversation
//   --json-schema <path>   JSON Schema (a path or the schema text)
// The prompt is on stdin and not an argument of `-p`. So other programs do not see
// it in the process list, and the command line length of Windows does not limit it.
// `stream-json` input needs version 1.1.15 or later (change log of the program).
//
// Verified by live runs: `--conversation` resumes, `--json-schema` fills
// `structured_output`, and `--mode accept-edits` writes (H3). With the prompt on
// stdin, read access, resume and schema gave the same result object, and a prompt
// of 28,713 characters arrived complete (1.6.4, 2026-12-27).
//
// `agy` installs to %LOCALAPPDATA%\agy\bin and may be missing from PATH in a
// shell that started before the install.

import { join } from "node:path";
import { DispatchError } from "../envelope.mjs";
import { deniedActions, failureCode, parseJsonLines, parseJsonLoose, pickNumber, pickString, tailText } from "../parse.mjs";
import { EFFORTS } from "../request.mjs";
import { resolveNamed } from "../resolve.mjs";

// Read access is "--mode plan" plus session deny rules for each action that can
// change or send something. Live evidence (H3, version 1.5.13, 2026-11-20):
//  - Plan mode alone is advice to the model. A forceful prompt ran `npm test`
//    (an allow rule approved it), and the command wrote a file.
//  - "--sandbox" does not enforce read access. The first command failed in the
//    sandbox, the agent called it again, and the second call ran unsandboxed.
//    The allow rule also grants the "unsandboxed(...)" permission.
//  - A deny rule wins over an allow rule: "command(*)" gave "Permission denied
//    ... Matches user-configured deny rule". The pattern "command" without
//    "(*)" does not match.
// Live evidence (version 1.6.4, 2026-12-27):
//  - Plan mode does not refuse `write_file` any more. With only "command(*)"
//    denied, the agent and a sub-agent each wrote a file. So "write_file(*)" is
//    a rule here, and it covers `edit_file` too.
//  - An allow rule of the user for an MCP server stays in force in plan mode, and
//    an MCP tool wrote a file. "mcp(*)" stops the MCP tools. It also stops the
//    browser sub-agent, which works through an MCP server of the program.
//  - With these rules each file, MCP and command call gave "Matches
//    user-configured deny rule", also in a sub-agent, and the MCP call also when
//    an allow rule named the server.
//  - "execute_url(*)" (the browser opens a page) and "read_url(*)" (a page is
//    fetched) are the documented actions that can send data out in a URL. No live
//    call reached these two rules: the MCP rule stopped the browser before.
//  - "unsandboxed(*)" is not here: the program ignores it as an invalid rule, and
//    "command(*)" covers it.
//  - NOT covered: the tools `list_resources` and `read_resource` read a resource of
//    an MCP server of the user, and "mcp(*)" does not stop them. No rule name that
//    was tried does. `toolPermission: "strict"` does not help: it refuses
//    `read_file` too, also with an allow rule. See docs/safety.md.
// So a read run can read and search files. It cannot run a command, write a file
// or call an MCP tool. The `search_web` tool stays: no permission action covers it.
// "--settings" is for the session only and is not saved.
export const READ_SETTINGS = JSON.stringify({
	permissions: { deny: ["command(*)", "write_file(*)", "mcp(*)", "execute_url(*)", "read_url(*)"] },
});
const MODE_ARGS = { read: ["--mode", "plan", "--settings", READ_SETTINGS], write: ["--mode", "accept-edits"] };

const adapter = {
	id: "antigravity",
	name: "Google Antigravity",
	cli: "agy",
	capabilities: { resume: true, schema: true, maxCost: false, models: true, efforts: [...EFFORTS] },

	resolve(env) {
		const extraDirs = env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, "agy", "bin")] : [];
		return resolveNamed("agy", env, { extraDirs });
	},

	buildInvocation(request) {
		const modeArgs = MODE_ARGS[request.access];
		if (!modeArgs) throw new DispatchError("usage", `Unknown access mode "${request.access}".`);
		const args = ["--print", "", "--input-format", "stream-json", "--output-format", "stream-json", "--print-timeout", `${request.timeoutSec}s`];
		if (request.model) args.push("--model", request.model);
		if (request.effort) args.push("--effort", request.effort);
		args.push(...modeArgs);
		if (request.resume) args.push("--conversation", request.resume);
		if (request.schema) args.push("--json-schema", request.schema.path);
		const message = { event: "user", message: { content: request.prompt } };
		// JSON leaves these three line ends raw. A reader that splits at each Unicode line end would see more than one message.
		const line = JSON.stringify(message).replace(/[\u0085\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
		return { args, stdin: `${line}\n`, tempFiles: [] };
	},

	parseOutput(result, ctx) {
		const object = resultObject(result.stdout);
		if (!object) {
			const text = `${result.stderr}\n${result.stdout}`;
			if (result.code !== 0) {
				return failure(failureCode(text), `Antigravity exited with code ${result.code}. ${tailText(text)}`);
			}
			return failure("bad-output", "Antigravity did not print a result on stdout.");
		}

		// After a resume, the program repeats the structured output of an earlier turn
		// (1.6.4, 2026-12-27). In a run without a schema it is not an answer.
		const structured = ctx?.request && !ctx.request.schema ? null : object.structured_output ?? null;
		const usage = object.usage ?? {};
		const denied = deniedActions(object.denied_actions);
		const common = {
			session_id: pickString(object.conversation_id),
			model: null,
			cost_usd: null,
			denied_actions: denied,
			usage: {
				input_tokens: pickNumber(usage.input_tokens),
				output_tokens: pickNumber(usage.output_tokens),
				cache_read_tokens: pickNumber(usage.cache_read_tokens),
				// Antigravity prints no cache write count (checked in the real fixtures).
				cache_write_tokens: null,
				reasoning_tokens: pickNumber(usage.thinking_tokens),
				total_tokens: pickNumber(usage.total_tokens),
			},
		};

		// Headless mode cannot ask for a permission. The tool call is denied, the
		// run ends with status SUCCESS and an empty answer, and `denied_actions`
		// names what was needed. That is a failure of the task, not an answer.
		// The stderr text suggests a bypass flag. It is not copied to the message.
		if (denied.length > 0 && pickString(object.response) === null && structured === null) {
			return {
				...failure(
					"permission-denied",
					`Antigravity made no answer. It needed permission for: ${denied.join(", ")}. It runs headless and cannot ask. The operator can add an allow rule in the permissions.allow list of the Antigravity settings, for example command(<program>).`,
				),
				...common,
			};
		}

		// Good only with exit code 0 and status SUCCESS (contract section 7.3).
		if (result.code !== 0 || object.status !== "SUCCESS") {
			const reported = typeof object.error === "string" ? object.error : pickString(object.error?.message) ?? "";
			const detail = `${reported}\n${result.stderr}`;
			const code = failureCode(detail);
			const status = pickString(object.status) ?? "unknown";
			return { ...failure(code, `Antigravity failed. Exit code ${result.code}, status ${status}. ${tailText(detail)}`), ...common };
		}
		const text = pickString(object.response);
		if (text === null && structured === null) {
			return { ...failure("bad-output", "The Antigravity result has no response and no structured output."), ...common };
		}
		// A real run answered "OK\n". The final newline is not part of the answer.
		return { ok: true, text: (text ?? "").trimEnd(), structured, error: null, ...common };
	},

	// `agy --help` shows no sign-in status command. `hd doctor` reports "unknown".
	authCheck: null,

	listModels: {
		args: ["models"],
		/** Lines are `<slug><TAB><label>`. A status line comes first. */
		parse(result) {
			const models = [];
			for (const line of result.stdout.split(/\r?\n/)) {
				const [id, label] = line.split("\t");
				if (id && label && !/\s/.test(id.trim())) models.push({ id: id.trim(), label: label.trim() });
			}
			return models;
		},
	},
};

/**
 * The result of a run: the `result` of the last `result` event. The same object
 * without an event around it is the output of `--output-format json`.
 * A stream that stopped early has no result. Then no other event may take its place.
 */
function resultObject(stdout) {
	const events = parseJsonLines(stdout).filter((line) => line.event);
	if (events.length > 0) return events.findLast((line) => line.event === "result")?.result ?? null;
	const object = parseJsonLoose(stdout);
	return object && !Array.isArray(object) && !object.event ? object : null;
}

function failure(code, message) {
	return { ok: false, text: "", session_id: null, usage: null, structured: null, cost_usd: null, model: null, error: { code, message } };
}

export default adapter;
