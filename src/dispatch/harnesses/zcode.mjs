// Adapter: ZCode (Z.AI). The program is `zcode.cjs` inside the desktop app.
//
// Flags come from `zcode --help` (0.18.4), read on 2026-12-27, and from the
// program file of that version:
//   --prompt <text>        one prompt, one run, no screen
//   --json                 one JSON object on stdout, only after a good run
//   --mode                 plan | build | edit | yolo | guarded. The default of
//                          --prompt is YOLO, so the mode is always passed.
//   --disallowed-tools     whole tools that this run does not have
//   --workflow-mode        disabled | onDemand | alwaysOn
//   --resume <sess_...>    continue a session
// There is no flag for the model, the effort, a JSON Schema or a cost cap. ZCode
// uses the default model of its own settings.
//
// The prompt is an argument, so it is limited in length, like Antigravity.

import { DispatchError } from "../envelope.mjs";
import { failureCode, parseJsonLoose, pickNumber, pickString, tailText } from "../parse.mjs";
import { launchZcode, resolveZcode } from "../resolve.mjs";

export const MAX_PROMPT_CHARS = 24000;

// Read access has two barriers. ZCode has no allow list of tools on the command line.
//  1. "--mode plan" is a rule of the program and not advice to the model: it
//     refuses each tool that does not declare itself read-only, also a new tool of
//     a later version. An allow rule of the user or the project does not change
//     that. An MCP tool asks for permission, nobody answers, and it is refused,
//     also when the server declares the tool read-only.
//  2. The tools below are removed, because plan mode alone leaves too much:
//     - Bash stays, for commands that the program classifies as read-only. A
//       classifier can be wrong. Without Bash, ZCode gives Glob and Grep instead.
//     - Agent stays. The sub-agent has plan mode too (tested with a definition that
//       asks for `bypassPermissions`), but a task for a read run needs none.
//     - WebFetch can send data out in a URL.
//     - The session tools read other sessions of the user, and can start one.
//     - ExitPlanMode and AskUserQuestion wait for a person. A headless run ends
//       there with no answer.
//     - Skill loads instructions that name the removed tools.
// The names come from the tool list of a real request, and from the program file.
// A name that does not exist is ignored, so an old name does no harm.
export const READ_REMOVED_TOOLS = [
	"Bash", "Write", "Edit", "ApplyPatch",
	"Agent", "Task", "Skill", "WebFetch",
	"AskUserQuestion", "EnterPlanMode", "ExitPlanMode",
	"SendMessage", "TaskStop", "TaskOutput",
	"ListSessions", "ReadSession", "ReadSessionContext", "CreateSession", "ForkSession", "SendToSession", "WaitSessions", "InterruptSession", "RenameSession",
	"ListModels", "SearchPlugins", "SuggestPluginInstall", "DeferredToolCall",
	"mcp__node_repl__js", "mcp__node_repl__js_reset", "mcp__node_repl__js_add_node_module_dir",
];

// Write access is "edit": file edits work, and a call that needs approval (a shell
// command with an effect) is refused, because nobody can answer. "yolo" and
// "guarded" skip the approvals, so they are bypass modes and are never passed.
const MODE_ARGS = {
	read: ["--mode", "plan", `--disallowed-tools=${READ_REMOVED_TOOLS.join(",")}`],
	write: ["--mode", "edit", "--disallowed-tools=AskUserQuestion,EnterPlanMode,ExitPlanMode"],
};

const adapter = {
	id: "zcode",
	name: "ZCode",
	cli: "zcode",
	capabilities: { resume: true, schema: false, maxCost: false, models: false, efforts: [] },

	resolve(env) {
		return resolveZcode(env);
	},

	// The override names `zcode.cjs`, which is a script and not an executable.
	launch: launchZcode,

	buildInvocation(request) {
		const modeArgs = MODE_ARGS[request.access];
		if (!modeArgs) throw new DispatchError("usage", `Unknown access mode "${request.access}".`);
		// A model that is silently ignored is worse than none.
		if (request.model) {
			throw new DispatchError("usage", "ZCode has no option for the model of one run. Remove --model. ZCode uses the default model of its settings.");
		}
		if (request.prompt.length > MAX_PROMPT_CHARS) {
			throw new DispatchError(
				"prompt-too-long",
				`The prompt has ${request.prompt.length} characters. The limit for ZCode is ${MAX_PROMPT_CHARS}. Write a shorter brief and name files to read.`,
			);
		}
		// ZCode runs a prompt that starts with "/" as a command (/logout, /skill). A
		// prompt of `hd` is text for the model, so a word goes in front of it.
		const prompt = /^\s*\//.test(request.prompt) ? `Task: ${request.prompt}` : request.prompt;
		// "disabled" is the default today. It is passed because a headless run
		// approves a workflow by itself, and the agents of a workflow run in "yolo".
		const args = ["--json", "--workflow-mode", "disabled", ...modeArgs];
		if (request.resume) args.push("--resume", request.resume);
		// One argument with "=": a prompt that starts with "-" is then not an option.
		args.push(`--prompt=${prompt}`);
		return { args, stdin: null, tempFiles: [] };
	},

	parseOutput(result) {
		const object = parseJsonLoose(result.stdout);
		// A failed run prints `Error: ...` on stderr, exit code 1, and no JSON.
		if (result.code !== 0 || !object || Array.isArray(object)) {
			if (result.code !== 0) {
				const text = errorText(result.stderr);
				// Without an account and without a model service, ZCode has no model to use.
				if (/Select a model before/i.test(text)) {
					return failure("not-authenticated", "ZCode has no model to use. Sign in to the ZCode app, or choose a default model there.");
				}
				return failure(failureCode(text), `ZCode exited with code ${result.code}. ${tailText(text)}`);
			}
			return failure("bad-output", "ZCode did not print one JSON object on stdout.");
		}
		const usage = object.usage ?? {};
		const common = {
			session_id: pickString(object.sessionId),
			model: null,
			cost_usd: null,
			usage: {
				input_tokens: pickNumber(usage.inputTokens),
				output_tokens: pickNumber(usage.outputTokens),
				cache_read_tokens: pickNumber(usage.cacheReadTokens),
				cache_write_tokens: pickNumber(usage.cacheWriteTokens),
				reasoning_tokens: pickNumber(usage.reasoningTokens),
				total_tokens: pickNumber(usage.totalTokens),
			},
		};
		const text = pickString(object.response);
		if (text === null) return { ...failure("bad-output", "The ZCode result has no response."), ...common };
		return { ok: true, text: text.trimEnd(), structured: null, error: null, ...common };
	},

	// `zcode --help` shows no sign-in status command. `hd doctor` reports "unknown".
	authCheck: null,
};

/**
 * The lines of stderr that say why a run failed.
 *
 * For a refused model request, ZCode prints a dump of the whole error object. The
 * dump holds a device id and stack lines, so only the first line of the error, the
 * HTTP status and the final `Error:` line go on. Without them, the text stays whole.
 */
function errorText(stderr) {
	const lines = String(stderr ?? "").split(/\r?\n/);
	const kept = lines.filter((line) => /^\w*Error\b[^:]*: /.test(line) || /^\s+statusCode: \d+/.test(line));
	return kept.length > 0 ? [...new Set(kept)].join("\n") : lines.join("\n");
}

function failure(code, message) {
	return { ok: false, text: "", session_id: null, usage: null, structured: null, cost_usd: null, model: null, error: { code, message } };
}

export default adapter;
