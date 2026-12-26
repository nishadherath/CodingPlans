// The use record limits `model` (a free-text field from --model) and reads the off switch.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { recordUse } from "../../src/dispatch/usage.mjs";

const envelope = (model) => ({ harness: "claude", model, effort: "low", access: "read", ok: true, error: null, exit_code: 0, duration_ms: 1, usage: {}, cost_usd: 0 });

function record(env, model) {
	const dir = mkdtempSync(join(tmpdir(), "hd-usage-model-"));
	const file = join(dir, "usage.jsonl");
	try {
		recordUse({ ...env, HARNESS_DISPATCH_USAGE_FILE: file }, envelope(model), 0);
		try {
			return readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
		} catch {
			return [];
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("a model id is stored; a path, a sentence or a null is not leaked", () => {
	assert.equal(record({}, "claude-haiku-5-5")[0].model, "claude-haiku-5-5");
	assert.equal(record({}, "sonnet[1m]")[0].model, "sonnet[1m]");
	assert.equal(record({}, null)[0].model, null);
	for (const bad of ["D:\\clients\\acme\\secret.txt", "please fix the login bug in acme", "a".repeat(80), "-x"]) {
		assert.equal(record({}, bad)[0].model, "[other]", bad);
	}
});

test("off, 0, false and no turn the record off", () => {
	for (const value of ["off", "OFF", "0", "false", "no"]) assert.equal(record({ HARNESS_DISPATCH_USAGE: value }, "x").length, 0, value);
	assert.equal(record({ HARNESS_DISPATCH_USAGE: "on" }, "x").length, 1);
});
