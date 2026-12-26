// Signal tests (defect D6): when a signal stops `hd`, its targets stop too.
//
// The tests start the real entry point, or a small script that uses the same
// function (`withStopSignals`), with a fake target. They make no model call.
// Windows has no stop signals between processes: `process.kill` ends the
// process at once and no handler runs. So these tests are for POSIX only.
//
// Each fake program ends by itself after one minute. A failed test leaves
// nothing behind for ever.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { withStopSignals } from "../../src/util/exec.mjs";
import { repoRoot } from "./helpers.mjs";

const isWindows = process.platform === "win32";
const posixOnly = { skip: isWindows ? "Windows has no stop signals between processes" : false, timeout: 120_000 };
const STOP_SIGNALS = ["SIGTERM", "SIGINT", "SIGHUP"];

const node = process.execPath;
const bin = join(repoRoot, "bin", "harness-dispatch.mjs");
const bundle = join(repoRoot, "skill", "harness-dispatch", "scripts", "hd.mjs");
const execUrl = pathToFileURL(join(repoRoot, "src", "util", "exec.mjs")).href;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function alive(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** Wait until `check` gives a true value. The limit is long: a loaded machine starts Node slowly. */
async function until(check, what, limitMs = 30_000) {
	const end = Date.now() + limitMs;
	for (;;) {
		const value = check();
		if (value) return value;
		assert.ok(Date.now() < end, `no result in time: ${what}`);
		await sleep(20);
	}
}

/** The process ids `<name>.pid` of the folder, when each file has one. */
function readPids(dir, names) {
	const pids = names.map((name) => {
		const file = join(dir, `${name}.pid`);
		return existsSync(file) ? Number(readFileSync(file, "utf8")) : 0;
	});
	return pids.every((pid) => pid > 0) ? pids : null;
}

/** Program text: write the process id to `<name>.pid`, then live for one minute. */
const live = (dir, name) => `require('fs').writeFileSync(${JSON.stringify(join(dir, `${name}.pid`))}, String(process.pid)); setTimeout(() => {}, 60000);`;

/** The same, with a grandchild `<name>-helper`. */
const liveWithHelper = (dir, name) => `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(live(dir, `${name}-helper`))}], { stdio: 'ignore' }); ${live(dir, name)}`;

/** A temporary folder. After the test, stop each process that wrote its id there, then delete it. */
function sandbox(t) {
	const dir = mkdtempSync(join(tmpdir(), "hd-signal-test-"));
	t.after(() => {
		for (const file of readdirSync(dir).filter((name) => name.endsWith(".pid"))) {
			const pid = Number(readFileSync(join(dir, file), "utf8"));
			if (pid > 0 && alive(pid)) process.kill(pid, "SIGKILL");
		}
		rmSync(dir, { recursive: true, force: true });
	});
	return dir;
}

/** Start a program. `ended` gives its exit code, its signal and its output. */
function start(t, command, args, options = {}) {
	const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], ...options });
	t.after(() => child.kill("SIGKILL"));
	let stdout = "";
	let stderr = "";
	child.stdout.on("data", (text) => (stdout += text));
	child.stderr.on("data", (text) => (stderr += text));
	const ended = new Promise((resolve) => child.on("close", (code, signal) => resolve({ code, signal, stdout, stderr })));
	return { child, ended };
}

/** Start `hd run` with a fake Codex that has a helper process. A write run needs no MCP list call. */
function startRun(t, dir, { command = node, prefix = [], entry = bin } = {}) {
	const target = join(dir, "fake-codex");
	writeFileSync(target, `#!${node}\n${liveWithHelper(dir, "target")}\n`);
	chmodSync(target, 0o755);
	const tmp = join(dir, "tmp");
	mkdirSync(tmp);
	const usage = join(dir, "usage.jsonl");
	const env = { ...process.env, HARNESS_DISPATCH_CODEX_PATH: target, HARNESS_DISPATCH_USAGE_FILE: usage, HARNESS_DISPATCH_USAGE: "on", HARNESS_DISPATCH_DEPTH: "0", TMPDIR: tmp };
	const run = start(t, command, [...prefix, entry, "run", "--to", "codex", "--access", "write", "--prompt", "x", "--cwd", dir], { env });
	const files = () => readdirSync(tmp, { recursive: true }).map(String);
	return { ...run, usage, files };
}

for (const signal of STOP_SIGNALS) {
	test(`${signal} to hd stops the target and its helper, then ends hd with ${signal}`, posixOnly, async (t) => {
		const dir = sandbox(t);
		const run = startRun(t, dir);
		const pids = await until(() => readPids(dir, ["target", "target-helper"]), "the target and its helper start");
		assert.ok(run.files().some((name) => /run-[^/]+$/.test(name)), "the run folder exists during the run");

		run.child.kill(signal);
		const result = await run.ended;
		assert.equal(result.signal, signal, result.stderr);
		await until(() => !pids.some(alive), "the target and its helper are gone", 5000);

		// The run ends in order: no private temporary file stays, the log and the use record exist.
		assert.deepEqual(run.files().filter((name) => name.includes("run-")), []);
		assert.equal(run.files().filter((name) => name.endsWith(".log")).length, 1);
		assert.equal(readFileSync(run.usage, "utf8").trim().split("\n").length, 1);
	});
}

// The harnesses run the bundle, not `bin/`. The bundle must install the handlers too.
test("SIGTERM to the skill bundle stops the target and its helper", posixOnly, async (t) => {
	const dir = sandbox(t);
	const run = startRun(t, dir, { entry: bundle });
	const pids = await until(() => readPids(dir, ["target", "target-helper"]), "the target and its helper start");
	run.child.kill("SIGTERM");
	const result = await run.ended;
	assert.equal(result.signal, "SIGTERM", result.stderr);
	await until(() => !pids.some(alive), "the target and its helper are gone", 5000);
});

test("a signal stops several children, in their own groups and not, and no new child starts", posixOnly, async (t) => {
	const dir = sandbox(t);
	const late = join(dir, "late");
	// The last promise never ends: `hd` must end also when the task does not.
	const script = `
		const { execute, withStopSignals } = await import(${JSON.stringify(execUrl)});
		const node = process.execPath;
		await withStopSignals(() => Promise.all([
			execute(node, ["-e", ${JSON.stringify(liveWithHelper(dir, "a"))}], { killTree: true }),
			execute(node, ["-e", ${JSON.stringify(liveWithHelper(dir, "b"))}], { killTree: true }),
			execute(node, ["-e", ${JSON.stringify(live(dir, "plain"))}])
				.then(() => execute(node, ["-e", ${JSON.stringify(`require('fs').writeFileSync(${JSON.stringify(late)}, '')`)}]))
				.then((result) => console.log(result.spawnError?.code)),
			new Promise(() => {}),
		]));`;
	const run = start(t, node, ["--input-type=module", "-e", script]);
	const pids = await until(() => readPids(dir, ["a", "a-helper", "b", "b-helper", "plain"]), "the children start");

	run.child.kill("SIGTERM");
	// A second signal must not cut the end short, and must not change its result.
	await sleep(50);
	run.child.kill("SIGINT");
	const result = await run.ended;
	assert.equal(result.signal, "SIGTERM", result.stderr);
	await until(() => !pids.some(alive), "all children are gone", 5000);
	assert.equal(result.stdout.trim(), "ECANCELED");
	assert.equal(existsSync(late), false);
});

// The target has ended, and `execute` waits for the output that a helper holds.
test("a signal during the wait for the output stops the helper in the group and ends hd", posixOnly, async (t) => {
	const dir = sandbox(t);
	const target = `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(live(dir, "helper"))}], { stdio: ['ignore', 'inherit', 'inherit'] }).unref(); require('fs').writeFileSync(${JSON.stringify(join(dir, "target.pid"))}, String(process.pid));`;
	const script = `
		const { execute, withStopSignals } = await import(${JSON.stringify(execUrl)});
		await withStopSignals(async () => {
			const result = await execute(process.execPath, ["-e", ${JSON.stringify(target)}], { killTree: true, outputWaitMs: 60000, outputLimitMs: 60000 });
			console.log(result.code, result.timedOut);
		});`;
	const run = start(t, node, ["--input-type=module", "-e", script]);
	const [targetPid, helperPid] = await until(() => readPids(dir, ["target", "helper"]), "the target and its helper start");
	await until(() => !alive(targetPid), "the target ends");
	assert.equal(alive(helperPid), true);
	run.child.kill("SIGTERM");
	const result = await run.ended;
	assert.equal(result.signal, "SIGTERM", result.stderr);
	assert.equal(result.stdout.trim(), "0 false", "the target finished with its own code");
	await until(() => !alive(helperPid), "the helper is gone", 5000);
});

test("a signal ends hd at once when no child runs", posixOnly, async (t) => {
	const dir = sandbox(t);
	// `withStopSignals` has its handlers when the task starts. The task waits for ever, as a read of stdin can.
	const script = `
		const { withStopSignals } = await import(${JSON.stringify(execUrl)});
		await withStopSignals(() => { console.log("ready"); return new Promise(() => setTimeout(() => {}, 60000)); });`;
	const run = start(t, node, ["--input-type=module", "-e", script], { cwd: dir });
	await new Promise((resolve) => run.child.stdout.once("data", resolve));
	const sent = Date.now();
	run.child.kill("SIGTERM");
	assert.equal((await run.ended).signal, "SIGTERM");
	// With the end limit of 2 seconds in place of an end at once, this fails.
	assert.ok(Date.now() - sent < 1900, "hd must not wait for its end limit");
});

test("a shell sees the exit code 128 + the signal number", posixOnly, async (t) => {
	const dir = sandbox(t);
	const run = startRun(t, dir, { command: "/bin/sh", prefix: ["-c", `"$0" "$@" & echo $! > '${join(dir, "hd.pid")}'; wait $!; echo "code $?"`, node] });
	await until(() => readPids(dir, ["target", "target-helper"]), "the target and its helper start");
	const [hdPid] = await until(() => readPids(dir, ["hd"]), "the shell writes the process id");
	process.kill(hdPid, "SIGTERM");
	assert.match((await run.ended).stdout, new RegExp(`code ${128 + constants.signals.SIGTERM}$`, "m"));
});

test("the handlers exist only while the task of the entry point runs", async () => {
	const count = () => STOP_SIGNALS.map((name) => process.listenerCount(name));
	const before = count(); // The modules are loaded here: an import adds no handler.
	const imported = spawnSync(node, ["--input-type=module", "-e", `
		await import(${JSON.stringify(execUrl)});
		await import(${JSON.stringify(pathToFileURL(join(repoRoot, "src", "dispatch", "cli.mjs")).href)});
		await import(${JSON.stringify(pathToFileURL(join(repoRoot, "src", "index.mjs")).href)});
		console.log(${JSON.stringify(STOP_SIGNALS)}.map((name) => process.listenerCount(name)).join());`], { encoding: "utf8" });
	assert.equal(imported.stdout.trim(), "0,0,0", imported.stderr);

	let during;
	assert.equal(await withStopSignals(async () => ((during = count()), 7)), 7);
	if (isWindows) assert.deepEqual(during, before, "Windows gets no handler");
	else assert.equal(during[0], before[0] + 1);
	await assert.rejects(withStopSignals(async () => Promise.reject(new Error("task"))), /task/);
	assert.deepEqual(count(), before);
});
