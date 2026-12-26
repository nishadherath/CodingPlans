// The version probe (finding F3): a first start of a target can take longer
// than 20 seconds (`agy --version`: 52 seconds). The probe waits 60 seconds,
// tries once more after a timeout, and a probe that is still too slow gives
// `probe: "slow"`, not "not startable". These tests use an `exec` double. No
// target starts, and no test waits.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { doctor, listTargets } from "../../src/dispatch/index.mjs";
import { PROBE_TIMEOUT_MS, diagnose, readVersion } from "../../src/dispatch/resolve.mjs";
import codex from "../../src/dispatch/harnesses/codex.mjs";
import { makeResult } from "./helpers.mjs";

const found = { command: "/abs/agy", prefixArgs: [] };
const timedOut = () => makeResult({ code: null, timedOut: true });

/** An exec double with one answer for each call. The last answer repeats. */
function sequence(...answers) {
	const calls = [];
	const exec = async (command, args, options) => {
		calls.push({ command, args, options });
		const answer = answers[Math.min(calls.length - 1, answers.length - 1)];
		return typeof answer === "function" ? answer(command, args) : answer;
	};
	exec.calls = calls;
	return exec;
}

test("the probe limit is 60 seconds", async () => {
	assert.equal(PROBE_TIMEOUT_MS, 60_000);
	const exec = sequence(makeResult({ stdout: "1.2.3\n" }));
	await readVersion(found, exec, ["--version"], new Map());
	assert.equal(exec.calls[0].options.timeoutMs, 60_000);
});

test("a first start that answers late: one more try gives the version", async () => {
	const exec = sequence(timedOut(), makeResult({ stdout: "agy 1.2.3\n" }));
	const probe = await readVersion(found, exec, ["--version"], new Map());
	assert.deepEqual(probe, { startable: true, version: "1.2.3", probe: "ok" });
	assert.equal(exec.calls.length, 2);
});

test("a probe that never answers is slow: not startable=false, and exactly two tries", async () => {
	const exec = sequence(timedOut());
	const probe = await readVersion(found, exec, ["--version"], new Map());
	assert.deepEqual(probe, { startable: null, version: null, probe: "slow" });
	assert.equal(exec.calls.length, 2);
});

test("a spawn error is not slow and gets no second try; a failed exit is failed", async () => {
	const spawn = sequence(makeResult({ code: null, spawnError: Object.assign(new Error("x"), { code: "ENOENT" }) }));
	assert.deepEqual(await readVersion(found, spawn, ["--version"], new Map()), { startable: false, version: null, probe: "failed" });
	assert.equal(spawn.calls.length, 1);
	const bad = sequence(makeResult({ code: 2, stderr: "boom" }));
	assert.deepEqual(await readVersion(found, bad, ["--version"], new Map()), { startable: false, version: null, probe: "failed" });
	assert.equal(bad.calls.length, 1);
});

test("the slow result is cached: list and doctor in one process probe once", async () => {
	const cache = new Map();
	const exec = sequence(timedOut());
	await readVersion(found, exec, ["--version"], cache);
	await readVersion(found, exec, ["--version"], cache);
	assert.equal(exec.calls.length, 2, "two tries for the first call, none for the second");
});

/** A folder with a fake `agy` executable, and an environment that finds only it. */
async function withAgy(run) {
	const dir = mkdtempSync(join(tmpdir(), "hd-probe-slow-"));
	try {
		const file = join(dir, process.platform === "win32" ? "agy.exe" : "agy");
		writeFileSync(file, "stand-in", { mode: 0o755 });
		const env = { PATH: dir, HOME: dir, USERPROFILE: dir };
		return await run({ dir, env, file });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("list and doctor say `slow`, and doctor does not report exit code 3", async () => {
	await withAgy(async ({ env }) => {
		const exec = sequence((command, args) => (args[0] === "--version" ? timedOut() : makeResult({ code: 9 })));
		const list = await listTargets({ env, exec, versionCache: new Map() });
		const entry = list.targets.find((target) => target.id === "antigravity");
		assert.equal(entry.installed, true);
		assert.equal(entry.startable, null);
		assert.equal(entry.probe, "slow");

		const report = await doctor("antigravity", { env, exec, versionCache: new Map() });
		const check = report.targets[0];
		assert.equal(check.startable, null);
		assert.equal(check.probe, "slow");
		assert.match(check.notes.join(" "), /within 60 seconds, in two tries/);
		assert.equal(report.ok, false);
		assert.equal(report.exit_code, 1, "unknown, not unavailable (3)");
	});
});

test("list and doctor: a late answer on the second try is a normal, startable target", async () => {
	await withAgy(async ({ env }) => {
		let first = true;
		const exec = sequence((command, args) => {
			if (args[0] !== "--version") return makeResult({ code: 9 });
			if (first) return ((first = false), timedOut());
			return makeResult({ stdout: "3.4.5\n" });
		});
		const list = await listTargets({ env, exec, versionCache: new Map() });
		const entry = list.targets.find((target) => target.id === "antigravity");
		assert.deepEqual([entry.startable, entry.probe, entry.version], [true, "ok", "3.4.5"]);
	});
});

test("diagnose: a slow Codex copy is not compared, and the count shows it", async () => {
	const dir = mkdtempSync(join(tmpdir(), "hd-probe-slow-codex-"));
	try {
		const slow = join(dir, "slow-codex");
		const fast = join(dir, "fast-codex");
		const adapter = { ...codex, candidates: () => [{ command: slow, prefixArgs: [], via: "path" }, { command: fast, prefixArgs: [], via: "path" }] };
		const exec = sequence((command) => (command === slow ? timedOut() : makeResult({ stdout: "0.100.0\n" })));
		const result = await diagnose(adapter, {}, { exec, versionCache: new Map() });
		assert.equal(result.state, "ok");
		assert.equal(result.command, fast, "the copy with a known version wins");
		assert.equal(result.version, "0.100.0");
		assert.equal(result.slowCopies, 1);

		// Every copy slow: the first candidate stays the choice, and the count says why.
		const allSlow = await diagnose(adapter, {}, { exec: sequence(timedOut()), versionCache: new Map() });
		assert.equal(allSlow.command, slow);
		assert.equal(allSlow.slowCopies, 2);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
