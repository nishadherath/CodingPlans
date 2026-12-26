// Tests for `--max-cost` and for the use record (`hd usage`). No real target
// runs. Each test gives a fake environment, so nothing reaches the real home.

import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";

import { main } from "../../src/dispatch/cli.mjs";
import { dispatch } from "../../src/dispatch/index.mjs";
import claude from "../../src/dispatch/harnesses/claude.mjs";
import { validateRequest } from "../../src/dispatch/request.mjs";
import { fixture, makeCtx, makeRequest, makeResult } from "./helpers.mjs";

const isWindows = process.platform === "win32";

// REAL: captured on 2026-12-26 from a live run of Claude Code 2.1.354 with
// --max-budget-usd 0.0001 on Haiku 5.5. The ids are replaced and the account
// metadata is removed. The run was stopped after it spent 0.0059598 USD.
const BUDGET_STOP = fixture("claude", "real-budget-stop.stdout.json");

// REAL: captured on 2026-12-26, --access write with a cap of 0.012 USD. The
// session made 4 of 8 files and then stopped. The ids are replaced.
const BUDGET_STOP_WRITE = fixture("claude", "real-budget-stop-write.stdout.json");

/** A temp folder with stand-in executables. `env` has its home in that folder. */
function sandbox() {
	const dir = mkdtempSync(join(tmpdir(), "hd-usage-test-"));
	for (const name of ["claude", "codex", "agy"]) {
		const file = join(dir, isWindows ? `${name}.exe` : name);
		writeFileSync(file, "stand-in");
		if (!isWindows) chmodSync(file, 0o755);
	}
	return {
		dir,
		tmpRoot: join(dir, "tmp"),
		env: { PATH: dir, HOME: dir, USERPROFILE: dir },
		record: join(dir, ".harness-dispatch", "usage.jsonl"),
		cleanup: () => rmSync(dir, { recursive: true, force: true }),
	};
}

async function inSandbox(body) {
	const box = sandbox();
	try {
		await body(box);
	} finally {
		box.cleanup();
	}
}

const okResult = () => makeResult({ stdout: fixture("claude", "synthetic-success.json") });
const lines = (file) => readFileSync(file, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
const run = (box, request = {}, { exec = async () => okResult(), env = {} } = {}) =>
	dispatch(makeRequest({ cwd: box.dir, ...request }), { env: { ...box.env, ...env }, exec, tmpRoot: box.tmpRoot });

async function hd(argv, box, { env = {}, exec } = {}) {
	let stdout = "";
	const input = Readable.from([]);
	input.isTTY = false;
	const code = await main(argv, {
		stdout: { write: (text) => (stdout += text) },
		stderr: { write: () => {} },
		stdin: input,
		env: { ...box.env, ...env },
		cwd: box.dir,
		deps: { exec: exec ?? (async () => okResult()), tmpRoot: box.tmpRoot },
	});
	assert.equal(stdout.trimEnd().split("\n").length, 1, "one line");
	return { code, out: JSON.parse(stdout) };
}

// ------------------------------------------------------------- --max-cost

test("--max-cost accepts a positive number only", () => {
	const validate = (maxCost) => validateRequest({ to: "claude", prompt: "x", maxCost }, { targets: ["claude"], cwd: "." });
	assert.equal(validate("2").request.maxCostUsd, 2);
	assert.equal(validate("0.25").request.maxCostUsd, 0.25);
	assert.equal(validate(".5").request.maxCostUsd, 0.5);
	assert.equal(validate(undefined).request.maxCostUsd, null);
	for (const bad of ["0", "0.0", "-1", "abc", "", "1e3", "$1", "Infinity", "1,5", "9".repeat(400)]) {
		assert.equal(validate(bad).error?.code, "usage", `value "${bad}"`);
	}
});

test("claude gets --max-budget-usd, and the read deny list stays last", () => {
	for (const access of ["read", "write"]) {
		const { args } = claude.buildInvocation(makeRequest({ access, maxCostUsd: 0.5 }), makeCtx());
		assert.equal(args[args.indexOf("--max-budget-usd") + 1], "0.5");
		assert.ok(args.includes("-p"), "the flag works only in print mode");
		if (access === "read") assert.deepEqual(args.slice(-4), ["--disallowedTools", "Edit", "Write", "NotebookEdit"]);
	}
	assert.ok(!claude.buildInvocation(makeRequest(), makeCtx()).args.includes("--max-budget-usd"));
});

test("--max-cost on another target is a usage error and starts nothing", async () => {
	await inSandbox(async (box) => {
		for (const to of ["codex", "antigravity"]) {
			const result = await hd(["run", "--to", to, "--prompt", "x", "--max-cost", "1"], box, {
				exec: async () => assert.fail("no program may start"),
			});
			assert.equal(result.code, 2);
			assert.equal(result.out.error.code, "usage");
			assert.match(result.out.error.message, /--max-cost/);
		}
		assert.equal(existsSync(box.record), false);
	});
});

test("a stop at the cap is a failure that names the cap (real output)", async () => {
	await inSandbox(async (box) => {
		for (const code of [1, 0]) {
			const envelope = await run(box, { maxCostUsd: 0.5 }, { exec: async () => makeResult({ code, stdout: BUDGET_STOP }) });
			assert.equal(envelope.ok, false);
			assert.equal(envelope.error.code, "target-error");
			assert.equal(envelope.exit_code, 1);
			assert.match(envelope.error.message, /cost cap of 0\.5 USD \(--max-cost\)/);
			// The program can spend more than the cap before it stops.
			assert.equal(envelope.cost_usd, 0.0059598);
			assert.equal(envelope.session_id, "00000000-0000-4000-8000-000000000001");
		}
	});
});

test("a stop at the cap after file changes: the cap, the cost, and no text (real output)", async () => {
	await inSandbox(async (box) => {
		const envelope = await run(box, { access: "write", maxCostUsd: 0.012 }, { exec: async () => makeResult({ code: 1, stdout: BUDGET_STOP_WRITE }) });
		assert.equal(envelope.error.code, "target-error");
		assert.match(envelope.error.message, /cost cap of 0\.012 USD \(--max-cost\).*stay changed/s);
		assert.equal(envelope.cost_usd.toFixed(8), "0.01229264");
		// Claude Code prints no answer when it stops at the cap.
		assert.equal(envelope.text, "");
	});
});

// ------------------------------------------------------------- use record

test("each started run appends one line with no content", async () => {
	await inSandbox(async (box) => {
		const prompt = "SECRET-PROMPT someone@example.com";
		const envelope = await run(box, { prompt, model: "sonnet", effort: "high" });
		await run(box, { access: "write" }, { exec: async () => makeResult({ code: null, timedOut: true }) });
		const [first, second] = lines(box.record);
		assert.deepEqual(Object.keys(first), ["ts", "target", "model", "effort", "access", "ok", "error", "exit_code", "duration_ms", "usage", "cost_usd"]);
		assert.ok(!Number.isNaN(Date.parse(first.ts)));
		assert.equal(first.target, "claude");
		assert.equal(first.model, envelope.model);
		assert.equal(first.effort, "high");
		assert.equal(first.ok, true);
		assert.equal(first.error, null);
		assert.deepEqual(first.usage, envelope.usage);
		// The order of the usage fields in the record is the order of the envelope.
		assert.deepEqual(Object.keys(first.usage), ["input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "reasoning_tokens", "total_tokens"]);
		assert.equal(first.cost_usd, envelope.cost_usd);
		assert.equal(second.error, "timeout");
		assert.equal(second.exit_code, 1);
		assert.equal(second.access, "write");
		const text = readFileSync(box.record, "utf8");
		for (const leak of [prompt, envelope.text && `"${envelope.text}"`, envelope.session_id, box.dir, "@"].filter(Boolean)) {
			assert.ok(!text.includes(leak), `the record holds ${leak}`);
		}
	});
});

test("a run that started no program writes no line", async () => {
	await inSandbox(async (box) => {
		await run(box, {}, { env: { HARNESS_DISPATCH_DEPTH: "1" } });
		await run(box, { cwd: join(box.dir, "no-such-folder") });
		await run(box, {}, { exec: async () => makeResult({ code: null, spawnError: { code: "ENOENT" } }) });
		assert.equal(existsSync(box.record), false);
	});
});

test("the record file can be moved or switched off", async () => {
	await inSandbox(async (box) => {
		const other = join(box.dir, "elsewhere", "record.jsonl");
		await run(box, {}, { env: { HARNESS_DISPATCH_USAGE_FILE: other } });
		assert.equal(lines(other).length, 1);
		await run(box, {}, { env: { HARNESS_DISPATCH_USAGE: "off" } });
		assert.equal(existsSync(box.record), false);
	});
});

test("an environment with no home folder writes no record", async () => {
	await inSandbox(async (box) => {
		const envelope = await dispatch(makeRequest({ cwd: box.dir }), { env: { PATH: box.dir }, exec: async () => okResult(), tmpRoot: box.tmpRoot });
		assert.equal(envelope.ok, true);
		assert.equal(existsSync(box.record), false);
	});
});

test("a failed write changes neither the result nor the exit code", async () => {
	await inSandbox(async (box) => {
		mkdirSync(box.record, { recursive: true }); // A folder where the file must be.
		const result = await hd(["run", "--to", "claude", "--prompt", "x"], box);
		assert.equal(result.code, 0);
		assert.equal(result.out.ok, true);
	});
});

test("hd usage gives totals by target and model", async () => {
	await inSandbox(async (box) => {
		const empty = await hd(["usage"], box);
		assert.equal(empty.code, 0);
		assert.deepEqual(empty.out.totals, []);

		const entry = (fields) => JSON.stringify({ target: "claude", model: "a", ok: true, duration_ms: 10, usage: { input_tokens: 5, output_tokens: null }, cost_usd: 0.1, ...fields });
		mkdirSync(join(box.dir, ".harness-dispatch"), { recursive: true });
		writeFileSync(box.record, [entry(), entry({ ok: false, cost_usd: 0.2 }), entry({ target: "codex", model: null, cost_usd: null }), "not json", "null", ""].join("\n"));

		const { code, out } = await hd(["usage"], box);
		assert.equal(code, 0);
		assert.equal(out.command, "usage");
		assert.equal(out.file, box.record);
		assert.equal(out.skipped_lines, 2);
		assert.deepEqual(out.totals[0], {
			target: "claude", model: "a", runs: 2, failed: 1, duration_ms: 20,
			input_tokens: 10, output_tokens: null, cache_read_tokens: null, cache_write_tokens: null, reasoning_tokens: null, total_tokens: null,
			cost_usd: 0.3, runs_with_cost: 2,
		});
		assert.equal(out.totals[1].target, "codex");
		assert.equal(out.totals[1].cost_usd, null);
	});
});

test("hd usage reports a record that it cannot read", async () => {
	await inSandbox(async (box) => {
		mkdirSync(box.record, { recursive: true });
		const result = await hd(["usage"], box);
		assert.equal(result.code, 2);
		assert.equal(result.out.ok, false);
		assert.equal((await hd(["usage", "--to", "claude"], box)).code, 2);
	});
});
