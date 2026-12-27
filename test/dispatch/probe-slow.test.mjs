// The version probe (finding F3): a first start of a target can take longer
// than 20 seconds (`agy --version`: 52 seconds). The probe waits 60 seconds,
// tries once more after a timeout, and a probe that is still too slow gives
// `probe: "slow"`, not "not startable". These tests use an `exec` double. No
// target starts, and no test waits.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";

import { doctor, listTargets } from "../../src/dispatch/index.mjs";
import { PROBE_RETRY_TIMEOUT_MS, PROBE_TIMEOUT_MS, diagnose, readVersion } from "../../src/dispatch/resolve.mjs";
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

test("the probe limit is 60 seconds, and the second try is 45 seconds", async () => {
	assert.equal(PROBE_TIMEOUT_MS, 60_000);
	assert.equal(PROBE_RETRY_TIMEOUT_MS, 45_000);
	const late = sequence(timedOut(), makeResult({ stdout: "1.2.3\n" }));
	await readVersion(found, late, ["--version"], new Map());
	assert.deepEqual(late.calls.map((call) => call.options.timeoutMs), [60_000, 45_000]);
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
		assert.equal(allSlow.slowCopies, 1, "the chosen copy is not left out");

		// One copy failed (exit 1) and one is slow: the slow copy is unknown, so it wins over the broken one.
		const brokenAndSlow = { ...codex, candidates: () => [{ command: fast, prefixArgs: [], via: "path" }, { command: slow, prefixArgs: [], via: "path" }] };
		const mixed = await diagnose(brokenAndSlow, {}, { exec: sequence((command) => (command === slow ? timedOut() : makeResult({ code: 1, stderr: "broken" }))), versionCache: new Map() });
		assert.equal(mixed.command, slow);
		assert.equal(mixed.slowCopies, 0);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

// ------------------------------------------------- the targets are probed in parallel

/** A folder with a stand-in for each target, and an environment that finds only them. */
async function withAllTargets(run) {
	const dir = mkdtempSync(join(tmpdir(), "hd-probe-all-"));
	try {
		for (const name of ["claude", "codex", "agy"]) writeFileSync(join(dir, process.platform === "win32" ? `${name}.exe` : name), "stand-in", { mode: 0o755 });
		return await run({ PATH: dir, HOME: dir, USERPROFILE: dir });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const targetOf = (command) => command.split(/[\\/]/).pop().replace(/\.exe$/, "");

/**
 * An exec double that waits some turns of the event loop, and records each
 * start and end. It uses no clock, so the result does not depend on the load.
 */
function waiting(turns = () => 3) {
	const events = [];
	const exec = async (command, args) => {
		const name = targetOf(command);
		if (args[0] !== "--version") return makeResult({ code: 9 });
		events.push(`start ${name}`);
		for (let i = 0; i < turns(name); i++) await new Promise((done) => setImmediate(done));
		events.push(`end ${name}`);
		return makeResult({ stdout: "1.0.0\n" });
	};
	exec.events = events;
	return exec;
}

for (const [label, call] of [
	["list", (env, exec) => listTargets({ env, exec, versionCache: new Map() })],
	["doctor", (env, exec) => doctor(null, { env, exec, versionCache: new Map() })],
]) {
	test(`${label}: every target starts its probe before the first one ends`, async () => {
		await withAllTargets(async (env) => {
			const exec = waiting();
			await call(env, exec);
			const firstEnd = exec.events.findIndex((event) => event.startsWith("end "));
			assert.deepEqual(exec.events.slice(0, firstEnd).sort(), ["start agy", "start claude", "start codex"]);
		});
	});

	test(`${label}: the order of the targets stays when the first one is the slowest`, async () => {
		await withAllTargets(async (env) => {
			const exec = waiting((name) => (name === "claude" ? 9 : name === "codex" ? 5 : 1));
			const report = await call(env, exec);
			assert.equal(exec.events.at(-1), "end claude", "the first target answered last");
			assert.deepEqual(report.targets.map((target) => target.id), ["claude", "codex", "antigravity", "zcode"]);
		});
	});
}

// ------------------------------------------------- the note about slow copies

test("doctor: the note counts the slow copies that were left out, singular and plural", async () => {
	const root = mkdtempSync(join(tmpdir(), "hd-slow-note-"));
	try {
		const folders = ["a", "b", "c"].map((name) => join(root, name));
		for (const folder of folders) {
			mkdirSync(folder);
			writeFileSync(join(folder, process.platform === "win32" ? "codex.exe" : "codex"), "stand-in", { mode: 0o755 });
		}
		// The copy in the first folder answers. Every other copy is too slow.
		const exec = async (command, args) => {
			if (args[0] !== "--version") return makeResult();
			return command.startsWith(folders[0]) ? makeResult({ stdout: "0.100.0\n" }) : timedOut();
		};
		const notes = async (count) => {
			const env = { PATH: folders.slice(0, count).join(delimiter), HOME: root, USERPROFILE: root };
			const report = await doctor("codex", { env, exec, versionCache: new Map() });
			return report.targets[0].notes.join(" ");
		};
		assert.match(await notes(2), /1 other copy of .* did not answer --version in time\. It was left out/);
		assert.match(await notes(3), /2 other copies of .* did not answer --version in time\. They were left out/);
		assert.doesNotMatch(await notes(1), /left out/);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
