// The field `usage.cache_write_tokens` (finding F2 of the acceptance report).
// Claude counts the cache write tokens apart from the input tokens, so a run
// could show 2 input tokens while 56,000 were written. These tests use the real
// fixtures. No process starts.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { normalizeUsage } from "../../src/dispatch/envelope.mjs";
import antigravity from "../../src/dispatch/harnesses/antigravity.mjs";
import claude from "../../src/dispatch/harnesses/claude.mjs";
import codex from "../../src/dispatch/harnesses/codex.mjs";
import { recordUse, summarizeUsage } from "../../src/dispatch/usage.mjs";
import { fixture, makeCtx, makeResult } from "./helpers.mjs";

const claudeUsage = (name) => claude.parseOutput(makeResult({ stdout: fixture("claude", name) }), makeCtx()).usage;

test("claude: runs that `usage` reports correctly keep the old fields and add the write count", () => {
	// Each row: input, output, cache read (the old fields, unchanged), cache write (new).
	const rows = {
		"real-ok.stdout.json": [2, 4, 28989, 27814],
		"real-schema.stdout.json": [2, 85, 0, 56853],
		// A resumed run: `usage` is the last turn only. `modelUsage` has the whole run.
		// The field keeps its meaning: it must not switch to the larger `modelUsage` numbers.
		"real-resume.stdout.json": [2, 12, 35375, 21479],
		"real-permission-denials.stdout.json": [6, 599, 135793, 25780],
	};
	for (const [name, [input, output, read, write]] of Object.entries(rows)) {
		assert.deepEqual(
			claudeUsage(name),
			{ input_tokens: input, output_tokens: output, cache_read_tokens: read, cache_write_tokens: write, reasoning_tokens: null, total_tokens: null },
			name,
		);
	}
});

test("claude: a stop at the cost cap has a `usage` of zeros, so the counts come from modelUsage", () => {
	assert.deepEqual(claudeUsage("real-budget-stop.stdout.json"), {
		input_tokens: 2, output_tokens: 4, cache_read_tokens: 0, cache_write_tokens: 29788, reasoning_tokens: null, total_tokens: null,
	});
});

test("claude: a stop after file changes keeps `usage`, which leaves out the last model call", () => {
	// `modelUsage` of the same run has 43,774 cache write tokens. The cost includes them.
	assert.deepEqual(claudeUsage("real-budget-stop-write.stdout.json"), {
		input_tokens: 8, output_tokens: 859, cache_read_tokens: 234040, cache_write_tokens: 43412, reasoning_tokens: null, total_tokens: null,
	});
});

test("claude: modelUsage is summed over the models", () => {
	const stdout = JSON.stringify({
		type: "result", subtype: "success", is_error: false, result: "OK",
		usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
		modelUsage: {
			a: { inputTokens: 1, outputTokens: 2, cacheReadInputTokens: 3, cacheCreationInputTokens: 4 },
			b: { inputTokens: 10, outputTokens: 20, cacheReadInputTokens: 30, cacheCreationInputTokens: 40 },
		},
	});
	const parsed = claude.parseOutput(makeResult({ stdout }), makeCtx());
	assert.deepEqual(parsed.usage, { input_tokens: 11, output_tokens: 22, cache_read_tokens: 33, cache_write_tokens: 44, reasoning_tokens: null, total_tokens: null });
});

test("claude: zeros in `usage` with no counts in modelUsage stay zeros; no usage at all stays null", () => {
	const zeros = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
	const parse = (extra) => claude.parseOutput(makeResult({ stdout: JSON.stringify({ type: "result", is_error: false, result: "OK", ...extra }) }), makeCtx()).usage;
	assert.equal(parse({ usage: zeros, modelUsage: { a: { inputTokens: 0 } } }).cache_write_tokens, 0);
	assert.equal(parse({ usage: zeros }).input_tokens, 0);
	const none = parse({});
	assert.deepEqual([none.input_tokens, none.cache_write_tokens], [null, null]);
});

test("claude: a usage that has no cache_creation_input_tokens gives a null write count", () => {
	const stdout = JSON.stringify({ type: "result", is_error: false, result: "OK", usage: { input_tokens: 3, output_tokens: 4 } });
	assert.equal(claude.parseOutput(makeResult({ stdout }), makeCtx()).usage.cache_write_tokens, null);
});

test("codex: the count is the one that the target prints, else null", () => {
	const parse = (name) => codex.parseOutput(makeResult({ stdout: fixture("codex", name) }), makeCtx({ tempFile: () => "NONE" })).usage;
	assert.equal(parse("real-ok.stdout.jsonl").cache_write_tokens, 0);
	assert.equal(parse("synthetic-events.jsonl").cache_write_tokens, null);
});

test("antigravity: the target prints no write count, so the field is null", () => {
	for (const name of ["real-ok.stdout.json", "real-schema.stdout.json"]) {
		const parsed = antigravity.parseOutput(makeResult({ stdout: fixture("antigravity", name) }), makeCtx());
		assert.equal(parsed.usage.cache_write_tokens, null, name);
	}
});

test("the envelope usage has the field after cache_read_tokens; a non-number is null", () => {
	assert.deepEqual(Object.keys(normalizeUsage({})), ["input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "reasoning_tokens", "total_tokens"]);
	assert.equal(normalizeUsage({ cache_write_tokens: "5" }).cache_write_tokens, null);
	assert.equal(normalizeUsage({ cache_write_tokens: 5 }).cache_write_tokens, 5);
});

test("hd usage sums cache_write_tokens; an old record line without it adds nothing", () => {
	const dir = mkdtempSync(join(tmpdir(), "hd-cache-tokens-"));
	try {
		const env = { HARNESS_DISPATCH_USAGE_FILE: join(dir, "usage.jsonl") };
		const envelope = (usage) => ({ harness: "claude", model: "m", effort: null, access: "read", ok: true, error: null, exit_code: 0, duration_ms: 1, usage, cost_usd: null });
		recordUse(env, envelope(normalizeUsage({ input_tokens: 2, cache_write_tokens: 100 })), 0);
		recordUse(env, envelope(normalizeUsage({ cache_write_tokens: 50 })), 0);
		recordUse(env, envelope({ input_tokens: 1 }), 0); // a line of the format before this field
		const total = summarizeUsage(env).totals[0];
		assert.equal(total.runs, 3);
		assert.equal(total.cache_write_tokens, 150);
		assert.deepEqual(Object.keys(total).slice(5, 10), ["input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "reasoning_tokens"]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
