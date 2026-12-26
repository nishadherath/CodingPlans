// Adapter: Claude Code (`claude`).
//
// Flags come from `claude --help` (2.1.316), read on 2026-11-20, and
// `--max-budget-usd` from 2.1.354, read on 2026-12-26:
//   -p                          print mode: one run, no screen
//   --output-format json        one JSON object on stdout
//   --permission-prompts none   nobody answers a prompt: it is denied
//   --permission-mode           manual (read) | acceptEdits (write)
//   --restricted, --strict-mcp-config, --tools, --disallowedTools   read access (below)
//   --max-budget-usd            the cost cap. It works with -p only.
// The prompt goes on stdin, so it has no size limit and no quoting problem.
//
// Safety: no bypass flag is ever passed (contract section 8, rule 2).
// The field names of the JSON object were confirmed by live runs (fixtures
// `real-*`). `synthetic-*` fixtures hold shapes that no live run produced.

import { DispatchError } from "../envelope.mjs";
import { deniedActions, failureCode, parseJsonLoose, pickNumber, pickString, tailText } from "../parse.mjs";
import { EFFORTS } from "../request.mjs";
import { resolveNamed } from "../resolve.mjs";

// Read access (live runs of 2026-11-20, scratch repository with allow rules for
// Bash, Edit and Write):
//  - "--permission-mode manual --permission-prompts none" alone ran `npm test`
//    and wrote a file (defect D9): an allow rule beats the mode.
//  - "--restricted" removes the shell tools and ignores the settings files, but
//    a rule that came by "--settings" still let Write work.
//  - "--disallowedTools Edit Write NotebookEdit" on top wrote nothing. A deny
//    rule wins over an allow rule.
//  - "--strict-mcp-config" keeps MCP servers out (a read question still works).
// Live runs with 2.1.354 on 2026-12-27:
//  - These flags still wrote nothing in a forced run. But the init event listed 22
//    built-in tools, and some of them act outside a read task: `EnterWorktree`
//    makes a worktree and a branch, `Artifact` publishes a page. `EnterWorktree`
//    was refused only because the folder was not trusted.
//  - A deny list misses each new tool. "--tools" is an allow list: with it the init
//    event listed only the tools below, and a sub-agent had no write tool.
// So a read run has the file read and search tools, the web search, sub-agents and
// skills. The deny list stays as a second barrier. It takes several values, so
// it is the LAST option (the prompt is on stdin).
const READ_TOOLS = "Read,Glob,Grep,WebSearch,Agent,Skill";
const READ_ARGS = ["--permission-mode", "manual", "--restricted", "--strict-mcp-config", "--tools", READ_TOOLS];
const READ_DENY_ARGS = ["--disallowedTools", "Edit", "Write", "NotebookEdit"];
const WRITE_ARGS = ["--permission-mode", "acceptEdits"];

/** Compact JSON text for `--json-schema`. Falls back to the text as given. */
function schemaText(schema) {
	try {
		return JSON.stringify(JSON.parse(schema.text));
	} catch {
		return schema.text;
	}
}

const adapter = {
	id: "claude",
	name: "Claude Code",
	cli: "claude",
	capabilities: { resume: true, schema: true, maxCost: true, models: false, efforts: [...EFFORTS] },

	resolve(env) {
		return resolveNamed("claude", env);
	},

	buildInvocation(request) {
		if (request.access !== "read" && request.access !== "write") {
			throw new DispatchError("usage", `Unknown access mode "${request.access}".`);
		}
		const reading = request.access === "read";
		const args = ["-p", "--output-format", "json", "--permission-prompts", "none", ...(reading ? READ_ARGS : WRITE_ARGS)];
		if (request.model) args.push("--model", request.model);
		if (request.effort) args.push("--effort", request.effort);
		if (request.resume) args.push("--resume", request.resume);
		if (request.schema) args.push("--json-schema", schemaText(request.schema));
		if (request.maxCostUsd) args.push("--max-budget-usd", String(request.maxCostUsd));
		if (reading) args.push(...READ_DENY_ARGS);
		return { args, stdin: request.prompt, tempFiles: [] };
	},

	parseOutput(result, ctx) {
		const parsed = parseJsonLoose(result.stdout);
		// Some versions print an array of messages. The last "result" one counts.
		const object = Array.isArray(parsed) ? parsed.findLast((item) => item?.type === "result") : parsed;

		if (!object || typeof object !== "object") {
			const text = `${result.stderr}\n${result.stdout}`;
			if (result.code !== 0) {
				return failure(failureCode(text), `Claude Code exited with code ${result.code}. ${tailText(text)}`);
			}
			return failure("bad-output", "Claude Code did not print one JSON object on stdout.");
		}

		const usage = claudeUsage(object);
		const models = Object.keys(object.modelUsage ?? {});
		const common = {
			// Each denied tool call of the run: `{ tool_name, tool_use_id, tool_input }`.
			denied_actions: deniedActions(object.permission_denials),
			session_id: pickString(object.session_id),
			model: models.length === 1 ? models[0] : null,
			cost_usd: pickNumber(object.total_cost_usd),
			usage: {
				input_tokens: usage.input,
				output_tokens: usage.output,
				cache_read_tokens: usage.cacheRead,
				cache_write_tokens: usage.cacheWrite,
				reasoning_tokens: null,
				total_tokens: null,
			},
		};

		// The stop at the cost cap. Check it first: the run has no answer, and
		// the general paths below would not name the cause. This is not
		// `usage-limit`, which tells the caller to stop using the target.
		// Proved by a live run on 2026-12-26 (fixture real-budget-stop). The program
		// tests the cap between model calls, so the cost can be above the cap.
		if (object.subtype === "error_max_budget_usd") {
			const cap = ctx?.request?.maxCostUsd;
			const name = cap ? `the cost cap of ${cap} USD (--max-cost)` : "a cost cap";
			return { ...failure("target-error", `Claude Code stopped at ${name}. The task can be incomplete. Files that it changed stay changed.`), ...common };
		}

		const answer = pickString(object.result);
		if (object.is_error === true || result.code !== 0) {
			const detail = `${answer ?? ""}\n${result.stderr}`;
			const code = failureCode(detail);
			return { ...failure(code, `Claude Code reported an error. ${tailText(detail)}`), ...common };
		}
		const structured = object.structured_output ?? null;
		if (answer === null && structured === null) {
			return { ...failure("bad-output", "The Claude Code result has no text and no structured output."), ...common };
		}
		return { ok: true, text: (answer ?? "").trimEnd(), structured, error: null, ...common };
	},

	authCheck: {
		args: ["auth", "status", "--json"],
		// Only the `loggedIn` flag is read. The output has an account name.
		parse(result) {
			const object = parseJsonLoose(result.stdout);
			return typeof object?.loggedIn === "boolean" ? object.loggedIn : null;
		},
	},
};

/**
 * The token counts of a Claude result.
 *
 * The normal source is `usage`. A run that stops at the cost cap prints `usage`
 * with only zeros, and the real counts are in `modelUsage` (live proof:
 * fixture real-budget-stop, 29,788 cache write tokens). So when `usage` has no
 * positive count and `modelUsage` has one, the counts are the sums over the
 * models of `modelUsage`. A run that `usage` reports correctly keeps its
 * numbers: `usage` of a resumed run is the last turn only, `modelUsage` the
 * whole run, and the meaning of the field does not change.
 */
function claudeUsage(object) {
	const usage = object.usage ?? {};
	const own = {
		input: pickNumber(usage.input_tokens),
		output: pickNumber(usage.output_tokens),
		cacheRead: pickNumber(usage.cache_read_input_tokens),
		cacheWrite: pickNumber(usage.cache_creation_input_tokens),
	};
	const positive = (value) => typeof value === "number" && value > 0;
	if (Object.values(own).some(positive)) return own;

	const perModel = Object.values(object.modelUsage ?? {}).filter((entry) => entry && typeof entry === "object");
	// A sum stays null when no model reports the field.
	const sum = (key) =>
		perModel.reduce((total, entry) => {
			const value = pickNumber(entry[key]);
			return value === null ? total : (total ?? 0) + value;
		}, null);
	const fromModels = { input: sum("inputTokens"), output: sum("outputTokens"), cacheRead: sum("cacheReadInputTokens"), cacheWrite: sum("cacheCreationInputTokens") };
	return Object.values(fromModels).some(positive) ? fromModels : own;
}

function failure(code, message) {
	return { ok: false, text: "", session_id: null, usage: null, structured: null, cost_usd: null, model: null, error: { code, message } };
}

export default adapter;
