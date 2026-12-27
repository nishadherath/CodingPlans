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
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import { taskkillPath } from "../../src/util/exec.mjs";
import { repoRoot } from "./helpers.mjs";

const isWindows = process.platform === "win32";
const bounded = { timeout: 280_000 };
const windowsOnly = { ...bounded, skip: isWindows ? false : "a rule of Windows" };
const START_LIMIT_MS = 150_000;

const node = process.execPath;
const execUrl = pathToFileURL(join(repoRoot, "src", "util", "exec.mjs")).href;
const watchdogUrl = pathToFileURL(join(repoRoot, "src", "util", "watchdog.mjs")).href;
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
async function until(check, what, limitMs = 120_000) {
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

/** Text of a script file: write the process id to `<name>.pid` beside the script, then live for five minutes. */
const report = (name) => `require('fs').writeFileSync(__dirname + '/${name}.pid', String(process.pid)); setTimeout(() => {}, 300000);\n`;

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
	const { stdio, detached, windowsHide, cwd, env } = options;
	appendFileSync(new URL("spawned.jsonl", import.meta.url), JSON.stringify({ pid: child.pid, command, args, stdio, detached, windowsHide, cwd, nodeOptions: env?.NODE_OPTIONS }) + "\\n");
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

/**
 * Wait until the caller has written the line of its watchdog. The helper can run before
 * that line exists: a kill in between leaves a watchdog that works and that no test sees.
 */
const watchdogRuns = (dir) => until(() => watchdogs(dir).length > 0, "the watchdog starts");

/** What `hd` told the watchdog. */
const taskOf = ({ args }) => JSON.parse(args[2]);

/** A temporary folder with a helper. After the test, stop each process of the test, then delete it. */
function sandbox(t) {
	const dir = mkdtempSync(join(tmpdir(), "hd-watchdog-test-"));
	writeFileSync(join(dir, "helper.cjs"), report("helper"));
	writeFileSync(join(dir, "spy.mjs"), SPY);
	t.after(async () => {
		const names = readdirSync(dir).filter((name) => name.endsWith(".pid")).map((name) => name.slice(0, -4));
		// The caller first: a caller that lives can start the next program.
		const pids = [readPid(dir, "caller"), ...names.map((name) => readPid(dir, name)), ...spawned(dir).map(({ pid }) => pid)].filter(Boolean);
		for (const pid of pids) if (alive(pid)) process.kill(pid, "SIGKILL");
		await gone(pids, "each process of the test");
		// Windows refuses the delete while a stopped program still leaves its working directory.
		await until(() => {
			try {
				rmSync(dir, { recursive: true, force: true });
				return true;
			} catch {
				return false;
			}
		}, `the delete of ${dir}`);
	});
	return dir;
}

/** Start a Node program in the folder, with the spy. `ended` gives its exit code, its signal and its output. */
function startNode(t, dir, args, options = {}) {
	const child = spawn(node, ["--import", pathToFileURL(join(dir, "spy.mjs")).href, ...args], { cwd: dir, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, ...options });
	writeFileSync(join(dir, "caller.pid"), String(child.pid));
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
function startCaller(t, dir, { target = NATIVE, options = {}, before = "", then = "", ...program } = {}) {
	writeFileSync(join(dir, "caller.mjs"), `const { execute } = await import(${JSON.stringify(execUrl)});
		${before}
		const result = await execute(${JSON.stringify(target[0])}, ${JSON.stringify(target[1])}, ${JSON.stringify({ killTree: true, ...options })});
		console.log(JSON.stringify([result.code, result.stdout.trim(), result.timedOut, result.helperMayRun]));
		${then}`);
	return startNode(t, dir, ["caller.mjs"], program);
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
	await watchdogRuns(dir);

	caller.child.kill("SIGKILL");
	await caller.ended;
	await gone(pids, "the target and its helper");
	assert.equal(watchdogs(dir).length, 1);
	assert.equal(taskOf(watchdogs(dir)[0]).list, undefined, "a native target needs no list");
	await gone(watchdogs(dir).map(({ pid }) => pid), "the watchdog");
});

const posixOnly = { ...bounded, skip: isWindows ? "a rule of POSIX" : false };

// A shell tool can kill the whole process group of its command.
test("a hard kill of the process group of the caller leaves no target and no helper", posixOnly, async (t) => {
	const dir = sandbox(t);
	const caller = startCaller(t, dir, { detached: true });
	const pids = await helperRuns(dir);
	await watchdogRuns(dir);
	process.kill(-caller.child.pid, "SIGKILL");
	await gone(pids, "the target and its helper");
	await gone(watchdogs(dir).map(({ pid }) => pid), "the watchdog");
});

// The target and the watchdog are both in the tree of the caller.
test("taskkill /T of the caller stops the target, its helper and the watchdog", windowsOnly, async (t) => {
	const dir = sandbox(t);
	const caller = startCaller(t, dir);
	const pids = await helperRuns(dir);
	await watchdogRuns(dir);
	const [watchdog] = watchdogs(dir);
	assert.equal(alive(watchdog.pid), true);
	// Its exit code says nothing here: the caller can end by itself when its target is gone.
	spawnSync(taskkillPath(), ["/PID", String(caller.child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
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

/**
 * Program text for `before`: the stop of the caller itself hangs, so only the watchdog can do
 * the work. The caller also says when it has seen the end of its target.
 */
const HANGING_STOP = `const { default: childProcess } = await import("node:child_process");
	const { syncBuiltinESMExports } = await import("node:module");
	const start = childProcess.spawn;
	childProcess.spawn = (command, args, options) => {
		if (command.endsWith("powershell.exe")) return start(process.execPath, ["-e", "'stop'; setTimeout(() => {}, 300000)"], options);
		const child = start(command, args, options);
		if (command.endsWith("cmd.exe")) child.on("exit", () => setImmediate(() => console.log("the target ended")));
		return child;
	};
	syncBuiltinESMExports();`;

// The stop program of the caller is in the job of the caller, so it ends with the caller. In the
// second case, the process id of the target is free long before the caller is killed.
for (const ended of [false, true]) {
	test(`a caller that is killed hard while it stops the tree leaves no helper${ended ? ", also when the target ended before" : ""}`, windowsOnly, async (t) => {
		const dir = sandbox(t);
		const caller = startCaller(t, dir, { before: holdTimer(LIMIT_MS) + HANGING_STOP, options: { timeoutMs: LIMIT_MS } });
		const pids = await helperRuns(dir);
		writeFileSync(join(dir, "go"), "");
		await until(() => spawned(dir).some(({ args }) => args[1]?.startsWith("'stop'")), "the stop starts");
		if (ended) {
			const seen = new Promise((resolve) => caller.child.stdout.once("data", resolve));
			process.kill(pids[0], "SIGKILL");
			await seen;
		}
		assert.equal(alive(pids[1]), true);
		caller.child.kill("SIGKILL");
		await gone(pids, "the target and its helper");
		await gone(watchdogs(dir).map(({ pid }) => pid), "the watchdog");
	});
}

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

// The pipe of a watchdog must have one holder only. A helper that got a copy of it, for example a
// server of a later target, would keep it open for ever.
test("a helper of another target that runs on does not keep the watchdog waiting", bounded, async (t) => {
	const dir = sandbox(t);
	writeFileSync(join(dir, "server.cjs"), report("server"));
	const [command, args] = LEAVES_HELPER;
	const server = [command, args.map((arg) => arg.replace("helper.cjs", "server.cjs"))];
	// The timer runs after the start of the first target.
	const caller = startCaller(t, dir, { before: `setTimeout(() => execute(${JSON.stringify(server[0])}, ${JSON.stringify(server[1])}, { killTree: true }), 0);` });
	const helper = await until(() => readPid(dir, "helper"), "the helper starts", START_LIMIT_MS);
	const other = await until(() => readPid(dir, "server"), "the server starts", START_LIMIT_MS);
	await until(() => watchdogs(dir).length === 2 && !alive(watchdogs(dir)[1].pid), "the watchdog of the finished target leaves");
	caller.child.kill("SIGKILL");
	await gone([helper, ...watchdogs(dir).map(({ pid }) => pid)], "the helper and both watchdogs");
	assert.equal(alive(other), true);
});

// ----------------------------------------------- a target that is a Node program

/** Program text for `before`: change the list program of the watchdog. `change` is an expression with `text`. */
const changeList = (change) => `const { default: childProcess } = await import("node:child_process");
	const { syncBuiltinESMExports } = await import("node:module");
	const start = childProcess.spawn;
	childProcess.spawn = (command, args, options) => {
		if (String(options.stdio) === "pipe,ignore,ignore") {
			const task = JSON.parse(args[2]);
			const text = task.list.args.pop();
			task.list.args.push(${change});
			args = [...args.slice(0, 2), JSON.stringify(task)];
		}
		return start(command, args, options);
	};
	syncBuiltinESMExports();`;
/** PowerShell text: write the process id of the list program to `list.pid`. */
const listPid = (dir) => `[IO.File]::WriteAllText('${join(dir, "list.pid")}', "$PID"); `;

// Codex from npm. The job of Node ends the launcher with the caller, and the native program with the
// launcher. Then no living process leads to the helper.
test("a caller that is killed hard leaves no helper behind a Node launcher", windowsOnly, async (t) => {
	const dir = sandbox(t);
	writeFileSync(join(dir, "launcher.cjs"), `const child = require('child_process').spawn(${JSON.stringify(NATIVE[0])}, ${JSON.stringify(NATIVE[1])}, { stdio: 'inherit', windowsHide: true }); require('fs').writeFileSync('native.pid', String(child.pid));`);
	const caller = startCaller(t, dir, { target: [node, ["launcher.cjs"]], before: changeList(`text.replace("exit 42", ${JSON.stringify(`${listPid(dir)}exit 42`)})`) });
	const pids = [...await helperRuns(dir), readPid(dir, "native")];
	const list = await until(() => readPid(dir, "list"), "the list is made", START_LIMIT_MS);
	// The list is in the pipe of the watchdog before this program ends.
	await gone([list], "the list program");
	assert.deepEqual(pids.map(alive), [true, true, true]);
	caller.child.kill("SIGKILL");
	await gone(pids, "the launcher, the native program and its helper");
	await gone(watchdogs(dir).map(({ pid }) => pid), "the watchdog");
});

for (const end of ["the target ends", "the caller is killed hard"]) {
	test(`the list program of a JavaScript target with no native child ends when ${end}`, windowsOnly, async (t) => {
		const dir = sandbox(t);
		// The program would look again after 10 minutes, so it cannot end by itself during the test.
		const caller = startCaller(t, dir, { target: [node, ["helper.cjs"]], before: changeList(`text.replace("$waits = @(5,20)", ${JSON.stringify(`$waits = @(600); ${listPid(dir)}`)})`) });
		const [target] = await helperRuns(dir);
		const list = await until(() => readPid(dir, "list"), "the list program runs", START_LIMIT_MS);
		const watchdog = watchdogs(dir)[0].pid;
		assert.deepEqual([watchdog, list].map(alive), [true, true]);
		if (end === "the target ends") process.kill(target, "SIGKILL");
		else caller.child.kill("SIGKILL");
		await gone([target, list, watchdog], "the target, the list program and the watchdog");
	});
}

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

// ------------------------------------------------------- the watchdog by itself

/** Start a caller that starts a watchdog for a program that exists already. `run` is program text with `watchdog`. */
function startWatcher(t, dir, { pid, command = "", from = Date.now(), lifeMs = 280_000, snapshot = "", run = "" }) {
	writeFileSync(join(dir, "caller.mjs"), `const { startWatchdog } = await import(${JSON.stringify(watchdogUrl)});
		const watchdog = startWatchdog({ pid: ${pid} }, { command: ${JSON.stringify(command)}, started: { from: ${from}, to: ${from} }, lifeMs: ${lifeMs}, ${snapshot} });
		${run}
		setTimeout(() => {}, 300000);`);
	return startNode(t, dir, ["caller.mjs"]);
}

/** A stand-in for the program of Windows. It writes the given end of the root to a file, and lives. */
function fakeStop(dir) {
	const program = join(dir, "stop.cjs");
	writeFileSync(program, `require('fs').writeFileSync(__dirname + '/root-end', process.env.HD_ROOT_END + '.' + process.env.HD_ROOTS + '.'); ${report("stop")}`);
	return `platform: "win32", snapshot: () => ({ command: process.execPath, args: [${JSON.stringify(program)}], env: process.env })`;
}

/** What the watchdog gave to its stop program: the end of the target, and the text of the other roots. */
const roots = (dir) => until(() => existsSync(join(dir, "root-end")) && /^(\d+)\.(.*)\.$/.exec(readFileSync(join(dir, "root-end"), "utf8")), "the stop program starts").then(([, end, others]) => ({ end: Number(end), others }));
const rootEnd = async (dir) => (await roots(dir)).end;

/** A program that the watchdog must not stop. */
function startOther(t) {
	const other = spawn(node, ["-e", "setTimeout(() => {}, 300000)"], { stdio: "ignore", detached: !isWindows, windowsHide: true });
	t.after(() => other.kill("SIGKILL"));
	return other.pid;
}

// A shell tool waits until each holder of the output of its command has ended.
test("the output of a killed caller closes while the watchdog still works", bounded, async (t) => {
	const dir = sandbox(t);
	const caller = startWatcher(t, dir, { pid: 999_999, snapshot: fakeStop(dir) });
	await until(() => watchdogs(dir).length, "the watchdog starts", START_LIMIT_MS);
	const killedAt = Date.now();
	caller.child.kill("SIGKILL");
	await caller.ended;
	const end = await rootEnd(dir);
	assert.ok(end >= killedAt && end <= Date.now(), "without a report, the root ended with the caller at the latest");
	await until(() => readPid(dir, "stop"), "the stop program runs");
	assert.equal(alive(watchdogs(dir)[0].pid), true);
});

test("the watchdog uses the reported end of the target, because the id can have a new owner since then", bounded, async (t) => {
	const dir = sandbox(t);
	const caller = startWatcher(t, dir, { pid: 999_999, snapshot: fakeStop(dir), run: 'watchdog.ended(12345); console.log("sent");' });
	await new Promise((resolve) => caller.child.stdout.once("data", resolve));
	caller.child.kill("SIGKILL");
	assert.equal(await rootEnd(dir), 12345);
});

// The id of a listed child that ended can have a new owner. The owner's children are not of the target.
test("the watchdog gives a listed child its latest possible end", bounded, async (t) => {
	// The watchdog looks each second. On a very busy machine it can need longer.
	for (const waitMs of [3000, 15_000, 60_000]) {
		const dir = sandbox(t);
		const [lives, ends] = [startOther(t), startOther(t)];
		// The third id has no process.
		writeFileSync(join(dir, "list.cjs"), `${report("list")} process.stdout.write('${lives} 11\\n${ends} 22\\n999999 33\\n', () => process.exit());`);
		const children = `children: () => ({ command: process.execPath, args: [${JSON.stringify(join(dir, "list.cjs"))}] })`;
		const caller = startWatcher(t, dir, { pid: 999_999, command: node, snapshot: `${fakeStop(dir)}, ${children}` });
		await gone([await until(() => readPid(dir, "list"), "the list program starts", START_LIMIT_MS)], "the list program");
		process.kill(ends, "SIGKILL");
		const endedAt = Date.now();
		await new Promise((resolve) => setTimeout(resolve, waitMs));
		const killedAt = Date.now();
		caller.child.kill("SIGKILL");
		const others = (await roots(dir)).others.split(";").map((text) => text.split(":").map(Number));
		assert.deepEqual(others.map(([id, start]) => [id, start]), [[lives, 11], [ends, 22]]);
		assert.ok(others[0][2] >= killedAt, "a child that lived at the last look ended with the caller at the latest");
		if (others[1][2] <= endedAt) return;
	}
	assert.fail("the watchdog did not see the end of the child");
});

test("the watchdog leaves at the end of its life and stops nothing, also when the pipe is open", bounded, async (t) => {
	const dir = sandbox(t);
	const other = startOther(t);
	const caller = startWatcher(t, dir, { pid: other, lifeMs: 1 });
	await until(() => watchdogs(dir).length, "the watchdog starts", START_LIMIT_MS);
	await gone(watchdogs(dir).map(({ pid }) => pid), "the watchdog");
	assert.deepEqual([caller.child.pid, other].map(alive), [true, true]);
});

test("the watchdog spares a program that has the process id of the target now", windowsOnly, async (t) => {
	const dir = sandbox(t);
	const other = startOther(t);
	// The target started an hour ago, and the program with its id is new.
	const caller = startWatcher(t, dir, { pid: other, from: Date.now() - 3_600_000 });
	await until(() => watchdogs(dir).length, "the watchdog starts", START_LIMIT_MS);
	caller.child.kill("SIGKILL");
	await gone(watchdogs(dir).map(({ pid }) => pid), "the watchdog");
	assert.equal(alive(other), true);
});

test("the watchdog has no console window, no folder of the target and no Node options of the user", bounded, async (t) => {
	const dir = sandbox(t);
	const caller = startCaller(t, dir, { target: [node, ["--version"]], env: { ...process.env, NODE_OPTIONS: "--no-warnings" } });
	const { stdout, stderr } = await caller.ended;
	assert.equal(JSON.parse(stdout)[0], 0, stderr);
	const [{ detached, windowsHide, cwd, nodeOptions }] = watchdogs(dir);
	assert.deepEqual({ detached, windowsHide, cwd, nodeOptions }, { detached: true, windowsHide: true, cwd: dirname(node), nodeOptions: undefined });
	assert.equal(spawned(dir)[0].nodeOptions, "--no-warnings", "the target keeps them");
	assert.equal(Boolean(taskOf(watchdogs(dir)[0]).list), isWindows, "on Windows, a Node target gets a list of its native children");
});
