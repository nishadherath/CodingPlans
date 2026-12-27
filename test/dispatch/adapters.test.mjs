// Adapter tests: `buildInvocation` against tables of exact argument arrays,
// and `parseOutput` against fixtures. Both functions are pure, so these tests
// start no process.

import { test } from "node:test";
import assert from "node:assert/strict";

import { DispatchError } from "../../src/dispatch/envelope.mjs";
import { deniedActions } from "../../src/dispatch/parse.mjs";
import antigravity from "../../src/dispatch/harnesses/antigravity.mjs";
import claude from "../../src/dispatch/harnesses/claude.mjs";
import codex from "../../src/dispatch/harnesses/codex.mjs";
import { HARNESSES, TARGET_IDS, getHarness } from "../../src/dispatch/harnesses/index.mjs";
import { fixture, makeCtx, makeRequest, makeResult } from "./helpers.mjs";

const SCHEMA_TEXT = '{ "type": "object" }';
const schema = { path: "/abs/schema.json", text: SCHEMA_TEXT };

test("the registry lists the targets", () => {
	assert.deepEqual(TARGET_IDS, ["claude", "codex", "antigravity", "zcode"]);
	assert.equal(getHarness("codex"), codex);
	assert.equal(getHarness("nope"), undefined);
	for (const adapter of HARNESSES) {
		for (const key of ["id", "name", "cli", "capabilities", "resolve", "buildInvocation", "parseOutput"]) {
			assert.ok(adapter[key] !== undefined, `${adapter.id} lacks ${key}`);
		}
	}
});

// ---------------------------------------------------------------- claude

const CLAUDE_BASE = ["-p", "--output-format", "json", "--permission-prompts", "none"];

// Read access (H3 part 2, live runs k1b, k6, y4): the old mapping (manual mode
// alone) wrote a file when an allow rule applied. `--restricted` drops the shell
// tools and the settings files, and the deny list drops the edit tools. The deny
// list is LAST: it takes several values, and the prompt is on stdin.
const CLAUDE_READ = ["--permission-mode", "manual", "--restricted", "--strict-mcp-config", "--tools", "Read,Glob,Grep,WebSearch,Agent,Skill"];
const CLAUDE_DENY = ["--disallowedTools", "Edit", "Write", "NotebookEdit"];

const claudeTable = [
	["read-only default", {}, [...CLAUDE_BASE, ...CLAUDE_READ, ...CLAUDE_DENY]],
	["write is unchanged", { access: "write" }, [...CLAUDE_BASE, "--permission-mode", "acceptEdits"]],
	[
		"model and effort come before the deny list",
		{ model: "sonnet", effort: "high" },
		[...CLAUDE_BASE, ...CLAUDE_READ, "--model", "sonnet", "--effort", "high", ...CLAUDE_DENY],
	],
	["resume", { resume: "abc-123" }, [...CLAUDE_BASE, ...CLAUDE_READ, "--resume", "abc-123", ...CLAUDE_DENY]],
	["schema", { schema }, [...CLAUDE_BASE, ...CLAUDE_READ, "--json-schema", '{"type":"object"}', ...CLAUDE_DENY]],
];

for (const [name, overrides, expected] of claudeTable) {
	test(`claude buildInvocation: ${name}`, () => {
		const invocation = claude.buildInvocation(makeRequest(overrides), makeCtx());
		assert.deepEqual(invocation.args, expected);
		assert.equal(invocation.stdin, "Say OK.");
		assert.deepEqual(invocation.tempFiles, []);
	});
}

test("claude never passes a bypass flag", () => {
	for (const access of ["read", "write"]) {
		const args = claude.buildInvocation(makeRequest({ access }), makeCtx()).args.join(" ");
		assert.doesNotMatch(args, /dangerously|bypass/i);
	}
});

test("claude parseOutput: success", () => {
	const parsed = claude.parseOutput(makeResult({ stdout: fixture("claude", "synthetic-success.json") }));
	assert.equal(parsed.ok, true);
	assert.equal(parsed.text, "OK");
	assert.equal(parsed.session_id, "11111111-2222-3333-4444-555555555555");
	assert.equal(parsed.cost_usd, 0.0123);
	assert.equal(parsed.model, "claude-sonnet-5-5");
	assert.deepEqual(parsed.usage, { input_tokens: 12, output_tokens: 5, cache_read_tokens: 3000, cache_write_tokens: 100, reasoning_tokens: null, total_tokens: null });
});

test("claude parseOutput: an array of messages uses the last result", () => {
	const parsed = claude.parseOutput(makeResult({ stdout: fixture("claude", "synthetic-array.json") }));
	assert.equal(parsed.text, "OK from array");
});

test("claude parseOutput: output that is not JSON", () => {
	assert.equal(claude.parseOutput(makeResult({ stdout: "plain text" })).error.code, "bad-output");
	assert.equal(claude.parseOutput(makeResult({ code: 2, stderr: "boom" })).error.code, "target-error");
});

test("claude authCheck reads only loggedIn", () => {
	assert.equal(claude.authCheck.parse(makeResult({ stdout: '{"loggedIn":true,"email":"a@b.c"}' })), true);
	assert.equal(claude.authCheck.parse(makeResult({ stdout: '{"loggedIn":false}' })), false);
	assert.equal(claude.authCheck.parse(makeResult({ stdout: "x" })), null);
});

// ----------------------------------------------------------------- codex

const CODEX_NEW = ["exec", "--json", "--skip-git-repo-check", "-o", "TMP/last-message.txt"];
// Read runs only (H3 part 3): features that carry tools outside the sandbox are off.
const HARDEN = [
	...["plugins", "apps", "computer_use", "browser_use", "browser_use_external", "in_app_browser", "hooks"].flatMap((feature) => ["--disable", feature]),
	"-c",
	'web_search="disabled"',
];

const codexTable = [
	[
		"read-only default",
		{ cwd: "/work" },
		[...CODEX_NEW, "-C", "/work", "-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"', ...HARDEN, "-"],
	],
	["write", { cwd: "/work", access: "write" }, [...CODEX_NEW, "-C", "/work", "-c", 'sandbox_mode="workspace-write"', "-c", 'approval_policy="never"', "-"]],
	[
		"model and effort",
		{ cwd: "/work", model: "gpt-x", effort: "xhigh" },
		[...CODEX_NEW, "-C", "/work", "-m", "gpt-x", "-c", 'model_reasoning_effort="xhigh"', "-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"', ...HARDEN, "-"],
	],
	[
		"schema",
		{ cwd: "/work", schema },
		[...CODEX_NEW, "-C", "/work", "-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"', ...HARDEN, "--output-schema", "/abs/schema.json", "-"],
	],
	[
		"resume has no -C and puts the id before the prompt marker",
		{ cwd: "/work", resume: "sess-1", model: "gpt-x" },
		["exec", "resume", "--json", "--skip-git-repo-check", "-o", "TMP/last-message.txt", "-m", "gpt-x", "-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"', ...HARDEN, "sess-1", "-"],
	],
];

for (const [name, overrides, expected] of codexTable) {
	test(`codex buildInvocation: ${name}`, () => {
		const invocation = codex.buildInvocation(makeRequest({ to: "codex", ...overrides }), makeCtx());
		assert.deepEqual(invocation.args, expected);
		assert.equal(invocation.stdin, "Say OK.");
		assert.deepEqual(invocation.tempFiles, ["TMP/last-message.txt"]);
	});
}

test("codex never passes a bypass flag and never uses -s on resume", () => {
	const args = codex.buildInvocation(makeRequest({ to: "codex", resume: "x", access: "write" }), makeCtx()).args;
	assert.doesNotMatch(args.join(" "), /dangerously|bypass|danger-full-access/i);
	assert.ok(!args.includes("-s") && !args.includes("-C"));
});

test("codex parseOutput: the -o file is the answer, events give id and usage", () => {
	const invocation = { tempFiles: ["TMP/last-message.txt"] };
	const parsed = codex.parseOutput(makeResult({ stdout: fixture("codex", "synthetic-events.jsonl") }), {
		invocation,
		tempContents: { "TMP/last-message.txt": "Final from file\n" },
		request: makeRequest({ to: "codex" }),
	});
	assert.equal(parsed.ok, true);
	assert.equal(parsed.text, "Final from file");
	assert.equal(parsed.session_id, "0199a213-81c0-7800-8aa1-bbab2a035a53");
	assert.deepEqual(parsed.usage, { input_tokens: 24763, output_tokens: 122, cache_read_tokens: 24448, cache_write_tokens: null, reasoning_tokens: 64, total_tokens: null });
	assert.equal(parsed.cost_usd, null);
});

test("codex parseOutput: without the -o file the last agent message counts", () => {
	const parsed = codex.parseOutput(makeResult({ stdout: fixture("codex", "synthetic-events.jsonl") }), {
		invocation: { tempFiles: ["TMP/x"] },
		tempContents: { "TMP/x": null },
		request: makeRequest({ to: "codex" }),
	});
	assert.equal(parsed.text, "OK from events");
});

test("codex parseOutput: structured output from a schema run", () => {
	const parsed = codex.parseOutput(makeResult({ stdout: fixture("codex", "synthetic-events.jsonl") }), {
		invocation: { tempFiles: ["TMP/x"] },
		tempContents: { "TMP/x": '{"answer":4}' },
		request: makeRequest({ to: "codex", schema }),
	});
	assert.deepEqual(parsed.structured, { answer: 4 });
});

test("codex parseOutput: turn.failed is a target error, auth text is detected", () => {
	const failed = codex.parseOutput(makeResult({ code: 1, stdout: fixture("codex", "synthetic-failed.jsonl") }), {});
	assert.equal(failed.ok, false);
	assert.equal(failed.error.code, "target-error");
	const auth = codex.parseOutput(makeResult({ code: 1, stdout: fixture("codex", "synthetic-auth-failed.jsonl") }), {});
	assert.equal(auth.error.code, "not-authenticated");
	assert.doesNotMatch(auth.error.message, /@/);
});

test("codex parseOutput: exit 0 without a final message is bad output", () => {
	const parsed = codex.parseOutput(makeResult({ stdout: '{"type":"thread.started","thread_id":"t"}' }), {});
	assert.equal(parsed.error.code, "bad-output");
});

// H2: an `error` event with exit 0 and no final message must keep its text.
test("codex parseOutput: exit 0, an error event and no final message is a target error with that text", () => {
	const stdout = '{"type":"thread.started","thread_id":"t"}\n{"type":"error","message":"stream disconnected before completion"}';
	const parsed = codex.parseOutput(makeResult({ stdout }), {});
	assert.equal(parsed.error.code, "target-error");
	assert.match(parsed.error.message, /stream disconnected/);
});

test("codex authCheck", () => {
	assert.equal(codex.authCheck.parse(makeResult({ stdout: "Logged in using ChatGPT" })), true);
	assert.equal(codex.authCheck.parse(makeResult({ code: 1, stdout: "Not logged in" })), false);
	assert.equal(codex.authCheck.parse(makeResult({ stdout: "???" })), null);
});

// ----------------------------------------------------------- antigravity

const AGY_STREAM = ["--print", "", "--input-format", "stream-json", "--output-format", "stream-json"];
const AGY_TAIL = [...AGY_STREAM, "--print-timeout", "600s"];
const AGY_READ = ["--mode", "plan", "--settings", '{"permissions":{"deny":["command(*)","write_file(*)","mcp(*)","execute_url(*)","read_url(*)"]}}'];

const agyTable = [
	// Live evidence (H3, run c1): "--mode plan" alone ran a command that an allow
	// rule approved. "--sandbox" did not help (H3b): the agent ran the command again unsandboxed.
	// A deny rule wins over an allow rule, so read access denies every command.
	// Live evidence (1.6.4, 2026-12-27): plan mode let `write_file` and an allowed MCP
	// tool write a file. The other deny rules stop them, also in a sub-agent.
	["read-only default", {}, [...AGY_TAIL, ...AGY_READ]],
	["write", { access: "write" }, [...AGY_TAIL, "--mode", "accept-edits"]],
	[
		"model and effort",
		{ model: "gemini-4-neon-high", effort: "max", timeoutSec: 90 },
		[...AGY_STREAM, "--print-timeout", "90s", "--model", "gemini-4-neon-high", "--effort", "max", ...AGY_READ],
	],
	["resume and schema", { resume: "conv-1", schema }, [...AGY_TAIL, ...AGY_READ, "--conversation", "conv-1", "--json-schema", "/abs/schema.json"]],
];

for (const [name, overrides, expected] of agyTable) {
	test(`antigravity buildInvocation: ${name}`, () => {
		const invocation = antigravity.buildInvocation(makeRequest({ to: "antigravity", ...overrides }), makeCtx());
		assert.deepEqual(invocation.args, expected);
		assert.equal(invocation.stdin, '{"event":"user","message":{"content":"Say OK."}}\n');
	});
}

// One line of stdin is one turn, so a line break of the prompt must stay inside the JSON text.
test("antigravity: a long prompt with line breaks is one line on stdin, and not on the command line", () => {
	const prompt = `SECRET-MARK "quoted"\r\nline two\n${"x".repeat(100_000)}`;
	const { args, stdin } = antigravity.buildInvocation(makeRequest({ to: "antigravity", prompt }), makeCtx());
	assert.equal(stdin.indexOf("\n"), stdin.length - 1);
	assert.equal(JSON.parse(stdin).message.content, prompt);
	assert.ok(!args.join(" ").includes("SECRET-MARK"));
});

test("antigravity real output: the result event of a stream, with a schema and read access", () => {
	const parsed = antigravity.parseOutput(makeResult({ stdout: fixture("antigravity", "real-stream-read-schema.stdout.jsonl") }));
	assert.equal(parsed.ok, true);
	assert.deepEqual(parsed.structured, { code_word: "HERON-1", resource_word: "WORD-1", tail_word: "OSPREY" });
	assert.equal(parsed.usage.total_tokens, 53607);
	assert.equal(parsed.usage.cache_read_tokens, 249679);
	assert.equal(parsed.session_id, "00000000-0000-4000-8000-000000000001");
});

test("antigravity: no character of a prompt ends the message line, for any reader (finding F11)", () => {
	const prompt = "a\u0085b\u2028c\u2029d\ne";
	const { stdin } = antigravity.buildInvocation(makeRequest({ to: "antigravity", prompt }), makeCtx());
	assert.equal(stdin.trimEnd().split(/[\n\r\u0085\u2028\u2029]/).length, 1);
	assert.equal(JSON.parse(stdin).message.content, prompt);
});

test("antigravity: a plain object beside events is not the answer (finding F11)", () => {
	const stdout = `${JSON.stringify({ event: "step" })}\n${JSON.stringify({ status: "SUCCESS", response: "from a tool" })}\n`;
	assert.equal(antigravity.parseOutput(makeResult({ stdout })).error.code, "bad-output");
});

test("antigravity: a stream with no result event is bad-output, and a step is not the answer", () => {
	const cut = fixture("antigravity", "real-stream-read-schema.stdout.jsonl").split("\n").filter((line) => !line.includes('"event":"result"')).join("\n");
	assert.equal(antigravity.parseOutput(makeResult({ stdout: cut })).error.code, "bad-output");
	assert.equal(antigravity.parseOutput(makeResult({ code: 1, stdout: cut, stderr: "quota exceeded" })).error.code, "usage-limit");
});

test("antigravity real output: an error result in a stream", () => {
	const parsed = antigravity.parseOutput(makeResult({ code: 1, stdout: fixture("antigravity", "real-stream-error.stdout.jsonl") }));
	assert.equal(parsed.ok, false);
	assert.equal(parsed.error.code, "target-error");
	assert.match(parsed.error.message, /missing the "message" field/);
});

test("antigravity parseOutput: success maps thinking tokens to reasoning tokens", () => {
	const parsed = antigravity.parseOutput(makeResult({ stdout: fixture("antigravity", "synthetic-success.json") }));
	assert.equal(parsed.ok, true);
	assert.equal(parsed.text, "OK from agy");
	assert.equal(parsed.session_id, "conv-123");
	assert.deepEqual(parsed.usage, { input_tokens: 50, output_tokens: 7, cache_read_tokens: 30, cache_write_tokens: null, reasoning_tokens: 11, total_tokens: 98 });
});

test("antigravity parseOutput: good only with exit 0 and status SUCCESS", () => {
	const failure = antigravity.parseOutput(makeResult({ stdout: fixture("antigravity", "synthetic-failure.json") }));
	assert.equal(failure.ok, false);
	assert.equal(failure.error.code, "target-error");
	const badExit = antigravity.parseOutput(makeResult({ code: 1, stdout: fixture("antigravity", "synthetic-success.json") }));
	assert.equal(badExit.ok, false, "status SUCCESS with exit code 1 is not good");
	assert.equal(antigravity.parseOutput(makeResult({ stdout: "no json" })).error.code, "bad-output");
	assert.equal(antigravity.parseOutput(makeResult({ code: 1, stderr: "unknown model" })).error.code, "target-error");
});

test("antigravity models: the status line is skipped", () => {
	const models = antigravity.listModels.parse(makeResult({ stdout: fixture("antigravity", "models.txt") }));
	assert.deepEqual(models, [
		{ id: "gemini-4-neon-high", label: "Gemini 4 Neon (High)" },
		{ id: "claude-opus-5-5-low", label: "Claude Opus 5.5 (Low)" },
	]);
});

test("antigravity has no auth check, and reports unknown", () => {
	assert.equal(antigravity.authCheck, null);
});

// ------------------------------------------------- real captured output
// These fixtures come from live runs that the operator approved (hub session,
// 2026-11-20). Two of the three are failures: the Claude session had expired,
// and the Codex default model was not allowed for the account.

test("claude real output: an expired OAuth session is not-authenticated", () => {
	const parsed = claude.parseOutput(makeResult({ code: 1, stdout: fixture("claude", "real-auth-expired.stdout.json") }));
	assert.equal(parsed.ok, false);
	assert.equal(parsed.error.code, "not-authenticated");
	assert.equal(parsed.session_id, "93b9c78e-4a7b-4242-8e02-5b6f6777da80", "field names match the real output");
	assert.equal(parsed.cost_usd, 0);
	assert.equal(parsed.usage.input_tokens, 0);
});

test("codex real output: warnings do not fail a run, the inner error text is shown", () => {
	const parsed = codex.parseOutput(makeResult({ code: 1, stdout: fixture("codex", "real-model-not-supported.stdout.jsonl") }), {});
	assert.equal(parsed.ok, false);
	assert.equal(parsed.session_id, "01a1f602-4089-7082-930d-89e098a69fe6");
	assert.equal(parsed.error.code, "target-error");
	assert.match(parsed.error.message, /model is not supported when using Codex with a ChatGPT account/);
	assert.doesNotMatch(parsed.error.message, /[{}]/, "the JSON wrapper is removed");
});

test("codex real output: warning items alone, with exit 0 and no message, are bad output", () => {
	const warnings = fixture("codex", "real-model-not-supported.stdout.jsonl").split("\n").filter((line) => !/turn\.failed|"type":"error"/.test(line)).join("\n");
	assert.equal(codex.parseOutput(makeResult({ code: 0, stdout: warnings }), {}).error.code, "bad-output");
});

test("antigravity real output: success", () => {
	const parsed = antigravity.parseOutput(makeResult({ stdout: fixture("antigravity", "real-ok.stdout.json") }));
	assert.equal(parsed.ok, true);
	assert.equal(parsed.text, "OK", "the final newline is removed");
	assert.equal(parsed.session_id, "dc0f94f7-4854-4e1b-b050-a831c3aa8aae");
	assert.deepEqual(parsed.usage, { input_tokens: 22362, output_tokens: 634, cache_read_tokens: 0, cache_write_tokens: null, reasoning_tokens: 632, total_tokens: 22996 });
});

// ------------------------------------------------ H3 part 1: live fixtures

test("codex passes each of the five efforts, and max is not refused", () => {
	assert.deepEqual(codex.capabilities.efforts, ["low", "medium", "high", "xhigh", "max"]);
	for (const effort of ["low", "medium", "high", "xhigh", "max"]) {
		const args = codex.buildInvocation(makeRequest({ to: "codex", cwd: "/work", effort }), makeCtx()).args;
		assert.ok(args.includes(`model_reasoning_effort="${effort}"`), effort);
	}
});

test("antigravity write access has no deny rule and no sandbox flag", () => {
	const args = antigravity.buildInvocation(makeRequest({ to: "antigravity", access: "write" }), makeCtx()).args;
	assert.ok(!args.includes("--sandbox") && !args.includes("--settings"));
});

test("antigravity real output: a resumed conversation", () => {
	const parsed = antigravity.parseOutput(makeResult({ stdout: fixture("antigravity", "real-resume.stdout.json") }));
	assert.equal(parsed.ok, true);
	assert.equal(parsed.session_id, "648248b3-8bce-4704-bb1d-c5e4b01d5fe8");
	assert.equal(parsed.text, "/plan Reply with exactly: OK", "plan mode puts /plan before the prompt");
	assert.equal(parsed.usage.total_tokens, 49285);
});

test("antigravity real output: a schema run fills structured", () => {
	const parsed = antigravity.parseOutput(makeResult({ stdout: fixture("antigravity", "real-schema.stdout.json") }));
	assert.equal(parsed.ok, true);
	assert.deepEqual(parsed.structured, { answer: "OK" });
	assert.equal(parsed.text, '{"answer":"OK"}');
	assert.equal(parsed.session_id, "d13b38ca-8b99-4e44-9e23-174948414c7a");
	assert.equal(parsed.usage.cache_read_tokens, 22434);
});

test("antigravity real output: no answer and a denied action is permission-denied", () => {
	const parsed = antigravity.parseOutput(makeResult({
		stdout: fixture("antigravity", "real-denied-action.stdout.json"),
		stderr: fixture("antigravity", "real-denied-action.stderr.txt"),
	}));
	assert.equal(parsed.ok, false);
	assert.equal(parsed.error.code, "permission-denied");
	assert.deepEqual(parsed.denied_actions, ["command: Bash"]);
	assert.match(parsed.error.message, /command: Bash/);
	assert.match(parsed.error.message, /allow rule/);
	assert.doesNotMatch(parsed.error.message, /dangerously/i);
	assert.equal(parsed.session_id, "381f1e41-f48e-4f5c-91df-f2df6f80ef9f");
});

test("antigravity: a denied action with an answer is still a success, and the field is kept", () => {
	const object = JSON.parse(fixture("antigravity", "real-denied-action.stdout.json"));
	object.response = "I could not run the command, but here is the plan.";
	const parsed = antigravity.parseOutput(makeResult({ stdout: JSON.stringify(object) }));
	assert.equal(parsed.ok, true);
	assert.deepEqual(parsed.denied_actions, ["command: Bash"]);
});

test("a usage limit is usage-limit in each adapter", () => {
	const codexParsed = codex.parseOutput(makeResult({ code: 1, stdout: fixture("codex", "real-usage-limit.stdout.jsonl") }), {});
	assert.equal(codexParsed.error.code, "usage-limit");
	assert.equal(codexParsed.session_id, "01a1f644-6745-7212-a1f1-d4764b712baa");
	const claudeParsed = claude.parseOutput(makeResult({ code: 1, stdout: JSON.stringify({ type: "result", is_error: true, result: "Claude AI usage limit reached" }) }));
	assert.equal(claudeParsed.error.code, "usage-limit");
	const claudeNoJson = claude.parseOutput(makeResult({ code: 1, stderr: "429 Too Many Requests" }));
	assert.equal(claudeNoJson.error.code, "usage-limit");
	const agyParsed = antigravity.parseOutput(makeResult({ code: 1, stdout: JSON.stringify({ status: "FAILED", error: "rate limit exceeded" }) }));
	assert.equal(agyParsed.error.code, "usage-limit");
	const agyNoJson = antigravity.parseOutput(makeResult({ code: 1, stderr: "quota exceeded: you have exceeded your current quota" }));
	assert.equal(agyNoJson.error.code, "usage-limit");
});

test("antigravity read access: no --sandbox, and the deny rules are one JSON argument", () => {
	const args = antigravity.buildInvocation(makeRequest({ to: "antigravity" }), makeCtx()).args;
	assert.ok(!args.includes("--sandbox"));
	const settings = args[args.indexOf("--settings") + 1];
	assert.deepEqual(JSON.parse(settings), { permissions: { deny: ["command(*)", "write_file(*)", "mcp(*)", "execute_url(*)", "read_url(*)"] } });
	assert.equal(args.filter((arg) => arg === "--settings").length, 1);
	assert.doesNotMatch(args.join(" "), /dangerously|bypass/i);
});

// ------------------------------------------- H3 part 2: real success captures
// Captured by the hub on 2026-11-20 with live runs. The field names below are
// checked against the files.

test("claude never passes --restricted, the tool list or the deny list for write access", () => {
	const args = claude.buildInvocation(makeRequest({ access: "write" }), makeCtx()).args;
	assert.ok(!args.includes("--restricted") && !args.includes("--disallowedTools") && !args.includes("--strict-mcp-config") && !args.includes("--tools"));
});

test("claude read: the deny list is the last option and has three separate values", () => {
	const args = claude.buildInvocation(makeRequest({ model: "haiku", resume: "r", schema }), makeCtx()).args;
	assert.deepEqual(args.slice(-4), ["--disallowedTools", "Edit", "Write", "NotebookEdit"]);
	assert.ok(args.includes("--restricted") && args.includes("--strict-mcp-config"));
});

test("codex passes approval_policy never for read and write, on new and resumed sessions", () => {
	for (const access of ["read", "write"]) {
		for (const resume of [null, "sess-1"]) {
			const args = codex.buildInvocation(makeRequest({ to: "codex", cwd: "/work", access, resume }), makeCtx()).args;
			assert.ok(args.includes('approval_policy="never"'), `${access} resume=${resume}`);
		}
	}
});

test("claude real output: success", () => {
	const parsed = claude.parseOutput(makeResult({ stdout: fixture("claude", "real-ok.stdout.json") }));
	assert.equal(parsed.ok, true);
	assert.equal(parsed.text, "OK");
	assert.equal(parsed.session_id, "61fc0964-fd26-4934-a1f1-4e3b570a133d");
	assert.equal(parsed.model, "claude-haiku-5-5", "the one key of modelUsage");
	assert.equal(parsed.cost_usd, 0.00585489);
	assert.deepEqual(parsed.usage, { input_tokens: 2, output_tokens: 4, cache_read_tokens: 28989, cache_write_tokens: 27814, reasoning_tokens: null, total_tokens: null });
	assert.deepEqual(parsed.denied_actions ?? [], []);
});

test("claude real output: a resumed session keeps its session id", () => {
	const parsed = claude.parseOutput(makeResult({ stdout: fixture("claude", "real-resume.stdout.json") }));
	assert.equal(parsed.ok, true);
	assert.equal(parsed.session_id, "61fc0964-fd26-4934-a1f1-4e3b570a133d");
	assert.equal(parsed.text, "Reply with exactly: OK");
});

test("claude real output: a schema run fills structured", () => {
	const parsed = claude.parseOutput(makeResult({ stdout: fixture("claude", "real-schema.stdout.json") }));
	assert.equal(parsed.ok, true);
	assert.deepEqual(parsed.structured, { answer: "OK" });
	assert.equal(parsed.text, '{"answer":"OK"}');
});

test("claude real output: permission_denials become denied_actions, and the run stays ok", () => {
	const parsed = claude.parseOutput(makeResult({ stdout: fixture("claude", "real-permission-denials.stdout.json") }));
	assert.equal(parsed.ok, true, "the agent answered");
	assert.deepEqual(parsed.denied_actions, ["Bash", "Write"]);
	assert.match(parsed.text, /^DENIED/);
});

test("deniedActions reads the tool_name of a Claude record", () => {
	assert.deepEqual(deniedActions([{ tool_name: "Bash", tool_use_id: "x", tool_input: { command: "npm test" } }]), ["Bash"]);
});

const codexCtx = (overrides = {}) => ({ invocation: { tempFiles: ["TMP/x"] }, tempContents: { "TMP/x": null }, request: makeRequest({ to: "codex" }), ...overrides });

test("codex real output: success from the events", () => {
	const parsed = codex.parseOutput(makeResult({ stdout: fixture("codex", "real-ok.stdout.jsonl") }), codexCtx());
	assert.equal(parsed.ok, true);
	assert.equal(parsed.text, "OK");
	assert.equal(parsed.session_id, "01a1f682-9b56-7512-bee1-3132576e60f4");
	assert.deepEqual(parsed.usage, { input_tokens: 22328, output_tokens: 5, cache_read_tokens: 11648, cache_write_tokens: 0, reasoning_tokens: 0, total_tokens: null });
});

test("codex real output: a resumed session", () => {
	const parsed = codex.parseOutput(makeResult({ stdout: fixture("codex", "real-resume.stdout.jsonl") }), codexCtx());
	assert.equal(parsed.ok, true);
	assert.equal(parsed.session_id, "01a1f682-9b56-7512-bee1-3132576e60f4");
	assert.equal(parsed.text, "Reply with exactly: OK.");
	assert.equal(parsed.usage.input_tokens, 44682);
});

test("codex real output: with two agent messages the last one is the answer", () => {
	const request = makeRequest({ to: "codex", schema });
	const parsed = codex.parseOutput(makeResult({ stdout: fixture("codex", "real-schema-trimmed.stdout.jsonl") }), codexCtx({ request }));
	assert.equal(parsed.ok, true);
	assert.match(parsed.text, /could not set the field/);
	assert.doesNotMatch(parsed.text, /I’ll inspect/);
	assert.match(parsed.structured.answer, /could not set the field/, "structured comes from the last message");
	assert.equal(parsed.usage.reasoning_tokens, 143);
});

test("codex real output: a command that the sandbox refused does not fail the run", () => {
	const parsed = codex.parseOutput(makeResult({ stdout: fixture("codex", "real-sandbox-denied.stdout.jsonl") }), codexCtx());
	assert.equal(parsed.ok, true);
	assert.match(parsed.text, /^DENIED/);
	assert.equal(parsed.session_id, "01a1f686-0690-7cf2-ae6d-621ae4733f9a");
});
