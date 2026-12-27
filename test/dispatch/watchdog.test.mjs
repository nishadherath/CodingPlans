// Watchdog tests: when a caller kills `hd` hard, its target and the helpers of the target stop.
//
// Each test starts a caller of `execute`, or the real entry point, as a process of
// its own, and kills it. The targets are programs of the system with a small Node
// helper. The tests make no model call.
//
// The limits only bound a failure. Each helper ends by itself after five minutes,
// so a failed test leaves nothing for ever.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { taskkillPath } from "../../src/util/exec.mjs";
import { repoRoot } from "./helpers.mjs";

const isWindows = process.platform === "win32";
const bounded = { timeout: 280_000 };
const windowsOnly = { ...bounded, skip: isWindows ? false : "a rule of Windows" };
const START_LIMIT_MS = 150_000;

const node = process.execPath;
const execUrl = pathToFileURL(join(repoRoot, "src", "util", "exec.mjs")).href;
const bin = join(repoRoot, "bin", "harness-dispatch.mjs");
const bundle = join(repoRoot, "skill", "harness-dispatch", "scripts", "hd.mjs");

function alive(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** Wait until `check` gives a true value, and return it. */
async function until(check, what, limitMs = 60_000) {
	const end = Date.now() + limitMs;
	for (;;) {
		const value = check();
		if (value) return value;
		assert.ok(Date.now() < end, `no result in time: ${what}`);
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
}

const gone = (pids, what) => until(() => !pids.some(alive), `${what} (process ids ${pids.join(", ")}) must be gone`);

/** The process id in `<name>.pid`, or 0. */
function readPid(dir, name) {
	const file = join(dir, `${name}.pid`);
	return existsSync(file) ? Number(readFileSync(file, "utf8")) : 0;
}

/** Program text: write the process id to `<name>.pid`, then run `then`. */
const report = (name, then = "") => `require('fs').writeFileSync(${JSON.stringify(`${name}.pid`)}, String(process.pid)); setTimeout(() => process.exit(), 300000); ${then}\n`;

/**
 * A module for `node --import`. It writes one line to `spawned.jsonl` for each process
 * that the caller starts. So a test knows the process id of the target and of the
 * watchdog, and `execute` needs no code for the tests.
 */
const SPY = `import childProcess from "node:child_process";
import { appendFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const real = childProcess.spawn;
childProcess.spawn = (command, args, options) => {
	const child = real(command, args, options);
	const { stdio, detached, windowsHide, cwd } = options;
	appendFileSync(new URL("spawned.jsonl", import.meta.url), JSON.stringify({ pid: child.pid, command, args, stdio, detached, windowsHide, cwd }) + "\\n");
	return child;
};
syncBuiltinESMExports();
`;

/** Each process that the caller started, in order. */
function spawned(dir) {
	const file = join(dir, "spawned.jsonl");
	// A caller can write a line just now, so only complete lines count.
	return existsSync(file) ? readFileSync(file, "utf8").split("\n").slice(0, -1).map((line) => JSON.parse(line)) : [];
}

/** The watchdog is the only program with an input pipe and no output. */
const watchdogs = (dir) => spawned(dir).filter(({ stdio }) => String(stdio) === "pipe,ignore,ignore");

/** A temporary folder with a helper. After the test, stop each process of the test, then delete it. */
function sandbox(t) {
	const dir = mkdtempSync(join(tmpdir(), "hd-watchdog-test-"));
	writeFileSync(join(dir, "helper.cjs"), report("helper"));
	writeFileSync(join(dir, "spy.mjs"), SPY);
	t.after(() => {
		const pids = readdirSync(dir).filter((name) => name.endsWith(".pid")).map((name) => readPid(dir, name.slice(0, -4)));
		for (const pid of [...pids, ...spawned(dir).map((entry) => entry.pid)]) if (pid && alive(pid)) process.kill(pid, "SIGKILL");
		// Windows refuses the delete while a stopped program still leaves.
		rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
	});
	return dir;
}

/** Start a Node program in the folder, with the spy. `ended` gives its exit code, its signal and its output. */
function startNode(t, dir, args, options = {}) {
	const child = spawn(node, ["--import", pathToFileURL(join(dir, "spy.mjs")).href, ...args], { cwd: dir, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, ...options });
	t.after(() => child.kill("SIGKILL"));
	let stdout = "";
	let stderr = "";
	child.stdout.on("data", (text) => (stdout += text));
	child.stderr.on("data", (text) => (stderr += text));
	const ended = new Promise((resolve) => child.on("close", (code, signal) => resolve({ code, signal, stdout, stderr })));
	return { child, ended };
}

/** A native program that starts the helper and waits for it. The relative name needs no quotes in cmd.exe. */
const NATIVE = isWindows ? [join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe"), ["/d", "/c", node, "helper.cjs"]] : ["/bin/sh", ["-c", '"$0" helper.cjs & wait', node]];

/** Start a caller of `execute`. `target` is [command, args], `options` go to `execute`, `then` runs with `result`. */
function startCaller(t, dir, { target = NATIVE, options = {}, before = "", then = "", detached = false } = {}) {
	writeFileSync(join(dir, "caller.mjs"), `const { execute } = await import(${JSON.stringify(execUrl)});
		${before}
		const result = await execute(${JSON.stringify(target[0])}, ${JSON.stringify(target[1])}, ${JSON.stringify({ killTree: true, ...options })});
		console.log(JSON.stringify([result.code, result.stdout.trim(), result.timedOut, result.helperMayRun]));
		${then}`);
	return startNode(t, dir, ["caller.mjs"], { detached });
}

/** Wait until the helper of a target runs. Gives the process ids of the target and the helper. */
async function helperRuns(dir) {
	const helper = await until(() => readPid(dir, "helper"), "the helper starts", START_LIMIT_MS);
	return [spawned(dir).filter(({ stdio }) => String(stdio) === "pipe,pipe,pipe").at(-1).pid, helper];
}

test("a caller that is killed hard leaves no target, no helper and no watchdog", bounded, async (t) => {
	const dir = sandbox(t);
	const caller = startCaller(t, dir);
	const pids = await helperRuns(dir);
	assert.deepEqual(pids.map(alive), [true, true]);

	caller.child.kill("SIGKILL");
	await caller.ended;
	await gone(pids, "the target and its helper");
	assert.equal(watchdogs(dir).length, 1);
	await gone(watchdogs(dir).map(({ pid }) => pid), "the watchdog");
});

const posixOnly = { ...bounded, skip: isWindows ? "a rule of POSIX" : false };

// A shell tool can kill the whole process group of its command.
test("a hard kill of the process group of the caller leaves no target and no helper", posixOnly, async (t) => {
	const dir = sandbox(t);
	const caller = startCaller(t, dir, { detached: true });
	const pids = await helperRuns(dir);
	process.kill(-caller.child.pid, "SIGKILL");
	await gone(pids, "the target and its helper");
	await gone(watchdogs(dir).map(({ pid }) => pid), "the watchdog");
});

// The target and the watchdog are both in the tree of the caller.
test("taskkill /T of the caller stops the target, its helper and the watchdog", windowsOnly, async (t) => {
	const dir = sandbox(t);
	const caller = startCaller(t, dir);
	const pids = await helperRuns(dir);
	const [watchdog] = watchdogs(dir);
	assert.equal(alive(watchdog.pid), true);
	const { status, stdout, stderr } = spawnSync(taskkillPath(), ["/PID", String(caller.child.pid), "/T", "/F"], { encoding: "utf8", windowsHide: true });
	assert.equal(status, 0, stdout + stderr);
	await gone([caller.child.pid, watchdog.pid, ...pids], "the whole tree");
});

const LIMIT_MS = 987_654;
/** Program text for `before`: hold the timer of `ms`, and run its callback when the file `go` exists. */
const holdTimer = (ms) => `const { existsSync } = await import("node:fs");
	const realSetTimeout = globalThis.setTimeout;
	globalThis.setTimeout = (callback, delay, ...rest) => {
		if (delay !== ${ms}) return realSetTimeout(callback, delay, ...rest);
		const poll = setInterval(() => existsSync("go") && (clearInterval(poll), callback()), 20);
		return poll;
	};`;

// The snapshot program of `hd` is in the job of `hd`, so it ends with `hd`.
test("a caller that is killed hard while it stops the tree leaves no helper", windowsOnly, async (t) => {
	const dir = sandbox(t);
	const caller = startCaller(t, dir, { before: holdTimer(LIMIT_MS), options: { timeoutMs: LIMIT_MS } });
	const pids = await helperRuns(dir);
	writeFileSync(join(dir, "go"), "");
	await until(() => spawned(dir).some(({ command }) => command.endsWith("powershell.exe")), "the stop starts");
	caller.child.kill("SIGKILL");
	await gone(pids, "the target and its helper");
	await gone(watchdogs(dir).map(({ pid }) => pid), "the watchdog");
});

/** A native target that ends at once. Its helper runs on and holds the output. */
const LEAVES_HELPER = isWindows ? [NATIVE[0], ["/d", "/c", "start", "/b", node, "helper.cjs"]] : ["/bin/sh", ["-c", '"$0" helper.cjs &', node]];

test("a clean end leaves no watchdog, and the helper of a finished target runs on", bounded, async (t) => {
	const dir = sandbox(t);
	// The caller ends in the same moment as its result, as `hd` does.
	const caller = startCaller(t, dir, { target: LEAVES_HELPER, options: { outputWaitMs: 3000 }, then: "process.exit(0);" });
	const helper = await until(() => readPid(dir, "helper"), "the helper starts", START_LIMIT_MS);
	const { code, stdout, stderr } = await caller.ended;
	assert.deepEqual([code, stdout.trim()], [0, '[0,"",false,true]'], stderr);
	const [watchdog] = watchdogs(dir);
	await gone([watchdog.pid], "the watchdog");
	assert.equal(alive(helper), true, "the helper can be a server that the task had to start");
});

test("the watchdog leaves when the target ends, so a hard kill during the wait for the output spares the helper", bounded, async (t) => {
	const dir = sandbox(t);
	const caller = startCaller(t, dir, { target: LEAVES_HELPER, options: { outputWaitMs: 250_000, outputLimitMs: 250_000 } });
	const helper = await until(() => readPid(dir, "helper"), "the helper starts", START_LIMIT_MS);
	const [watchdog] = await until(() => watchdogs(dir).length && watchdogs(dir), "the watchdog starts");
	await gone([watchdog.pid], "the watchdog");
	assert.equal(alive(caller.child.pid), true, "the caller still waits");
	caller.child.kill("SIGKILL");
	await caller.ended;
	assert.equal(alive(helper), true);
});

test("a run with a watchdog that cannot start gives its usual result", bounded, async (t) => {
	const dir = sandbox(t);
	const caller = startCaller(t, dir, { target: [node, ["-e", "console.log('answer')"]], before: `process.execPath = ${JSON.stringify(join(dir, "no-node"))};` });
	const { code, stdout, stderr } = await caller.ended;
	assert.deepEqual([code, stdout.trim()], [0, '[0,"answer",false,false]'], stderr);
	assert.deepEqual(watchdogs(dir).map(({ pid }) => pid), [undefined], "the start was tried");
});

test("a short probe starts no watchdog, and a probe that runs on gets one after a second", bounded, async (t) => {
	const probe = { before: holdTimer(1000), options: { timeoutMs: 60_000 } };
	const quick = sandbox(t);
	const { stdout, stderr } = await startCaller(t, quick, { ...probe, target: [node, ["--version"]] }).ended;
	assert.equal(JSON.parse(stdout)[1], process.version, stderr);
	assert.deepEqual(watchdogs(quick), []);

	const slow = sandbox(t);
	const caller = startCaller(t, slow, probe);
	const pids = await helperRuns(slow);
	assert.deepEqual(watchdogs(slow), []);
	writeFileSync(join(slow, "go"), "");
	await until(() => watchdogs(slow).length, "the watchdog starts");
	caller.child.kill("SIGKILL");
	await gone(pids, "the target and its helper");
});

/** Start `hd run` with a native program in the place of Codex. */
function startRun(t, dir, entry) {
	let target = NATIVE[0];
	// cmd.exe without /c ignores the arguments of Codex and runs its input, the prompt. It
	// runs only complete lines.
	let prompt = `"${node}" helper.cjs\nexit`;
	if (!isWindows) {
		target = join(dir, "fake-codex");
		prompt = "x";
		writeFileSync(target, `#!/bin/sh\n[ "$1" = --version ] && echo 1.2.3 && exit\n'${node}' helper.cjs &\nwait\n`);
		chmodSync(target, 0o755);
	}
	const env = { ...process.env, HARNESS_DISPATCH_CODEX_PATH: target, HARNESS_DISPATCH_USAGE: "off", HARNESS_DISPATCH_DEPTH: "0", TMPDIR: dir, TEMP: dir, TMP: dir };
	return startNode(t, dir, [entry, "run", "--to", "codex", "--access", "write", "--prompt", prompt, "--cwd", dir], { env });
}

// The harnesses run the bundle. It is one file, so the watchdog cannot be a script beside it.
for (const [name, entry] of [["hd", bin], ["the skill bundle", bundle]]) {
	const stale = entry === bundle && !readFileSync(bundle, "utf8").includes("src/util/watchdog.mjs");
	test(`${name} that is killed hard during a run leaves no target and no helper`, { ...bounded, skip: stale ? "the bundle is older than the watchdog: npm run build:dist" : false }, async (t) => {
		const dir = sandbox(t);
		const run = startRun(t, dir, entry);
		const pids = await helperRuns(dir);
		run.child.kill("SIGKILL");
		await run.ended;
		await gone(pids, "the target and its helper");
		await gone(watchdogs(dir).map(({ pid }) => pid), "the watchdog");
	});
}
