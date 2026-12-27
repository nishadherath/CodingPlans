// Process tests for `execute`: output, stdin, timeout, and the tree kill.
//
// These tests start Node child processes (the current Node program). They make
// no model call.

import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";

import { execute, killTree, run } from "../../src/util/exec.mjs";
import { nativeChildren, powershellPath, snapshotStop } from "../../src/util/windows-tree.mjs";

const node = process.execPath;

function alive(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** Wait until `check` gives a true value, at most `limitMs`. The limit only bounds a failure. */
async function waitFor(check, limitMs = 60_000) {
	const end = Date.now() + limitMs;
	while (Date.now() < end) {
		if (check()) return true;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	return false;
}

test("execute captures stdout, stderr and the exit code", async () => {
	const result = await execute(node, ["-e", "console.log('out'); console.error('err'); process.exit(3)"]);
	assert.equal(result.code, 3);
	assert.equal(result.stdout.trim(), "out");
	assert.equal(result.stderr.trim(), "err");
	assert.equal(result.timedOut, false);
	assert.equal(result.spawnError, null);
});

test("execute sends stdin and decodes UTF-8", async () => {
	const result = await execute(node, ["-e", "process.stdin.pipe(process.stdout)"], { input: "héllo ✓" });
	assert.equal(result.stdout, "héllo ✓");
});

test("execute does not crash when the child never reads stdin", async () => {
	const big = "x".repeat(5_000_000);
	const result = await execute(node, ["-e", "process.exit(0)"], { input: big });
	assert.equal(result.code, 0);
});

test("execute reports a missing program in spawnError and does not reject", async () => {
	const result = await execute(join(tmpdir(), "hd-no-such-program-xyz"), []);
	assert.ok(result.spawnError);
	assert.equal(result.spawnError.code, "ENOENT");
	assert.equal(result.code, null);
});

// The next two tests hold the time limit of `execute` until the grandchild runs.
// Reason: the limit starts with the child. On a loaded machine Node needs some
// seconds to start, so a fixed limit fires before there is a tree to stop.

const LIMIT_MS = 987_654;

/**
 * Call `start` and hold the timer of exactly `ms` that it sets. `fire` runs its
 * callback now. `timer` is what the code under test holds.
 */
function holdTimer(ms, start) {
	const realSetTimeout = globalThis.setTimeout;
	const timer = {};
	let held;
	globalThis.setTimeout = (callback, delay, ...rest) => {
		if (delay !== ms) return realSetTimeout(callback, delay, ...rest);
		held = callback;
		return timer;
	};
	try {
		return { pending: start(), fire: () => held(), timer };
	} finally {
		globalThis.setTimeout = realSetTimeout;
	}
}

/** The longest wait for the two Node programs of a tree. On a very loaded machine one start needed more than 60 seconds. */
const START_LIMIT_MS = 150_000;

/**
 * Program text: a child that starts a grandchild. Each writes its process id,
 * and each ends by itself after five minutes, so nothing stays for ever.
 *
 * On Windows, Node puts a Node parent and its normal children in one
 * kill-on-close job, so a normal grandchild dies with its parent and proves
 * nothing. A detached grandchild leaves that job. Only `taskkill /T` finds
 * it, by the parent process id. On POSIX a normal grandchild is in the
 * process group of the child, and a signal to the group reaches it.
 */
function treeProgram(dir) {
	const live = (name) => `require('fs').writeFileSync(${JSON.stringify(join(dir, `${name}.pid`))}, String(process.pid)); setTimeout(() => {}, 300000);`;
	return `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(live("grandchild"))}], { stdio: 'ignore', detached: ${process.platform === "win32"} }); ${live("child")}`;
}

/** The process id in `<name>.pid`, or 0. */
function readPid(dir, name) {
	const file = join(dir, `${name}.pid`);
	return existsSync(file) ? Number(readFileSync(file, "utf8")) : 0;
}

/** A temporary folder. After the test, stop each process that wrote its id there, then delete it. */
function treeFolder(t) {
	const dir = mkdtempSync(join(tmpdir(), "hd-exec-test-"));
	t.after(async () => {
		for (const file of readdirSync(dir).filter((name) => name.endsWith(".pid"))) {
			const pid = readPid(dir, file.slice(0, -4));
			if (pid && alive(pid)) process.kill(pid, "SIGKILL");
		}
		// Windows refuses the delete while a stopped program still leaves.
		rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
	});
	return dir;
}

/**
 * Wait until the processes are gone. This is usually immediate. The limit only
 * bounds a failure, and it is shorter than the life of the test programs.
 */
async function assertGone(pids) {
	await waitFor(() => !pids.some(alive));
	assert.deepEqual(pids.filter(alive), [], "a process is still running: the tree was not killed");
}

test("execute: a timeout stops the whole process tree", { timeout: 280_000 }, async (t) => {
	const dir = treeFolder(t);
	const { pending, fire } = holdTimer(LIMIT_MS, () => execute(node, ["-e", treeProgram(dir)], { timeoutMs: LIMIT_MS, killTree: true }));
	assert.ok(await waitFor(() => readPid(dir, "child") && readPid(dir, "grandchild"), START_LIMIT_MS), "the grandchild must have started");
	const pids = [readPid(dir, "child"), readPid(dir, "grandchild")];
	assert.deepEqual(pids.map(alive), [true, true]);

	fire();
	const result = await pending;
	assert.equal(result.timedOut, true);
	assert.equal(result.helperMayRun, false, "the stop of the whole tree is confirmed");
	await assertGone(pids);
});

// `hd` ends as soon as it has the result. On Windows a taskkill that still works
// then ends with it (the job of Node), and the grandchild runs on. With a grace
// of 1 ms the pipes give no extra time, so `execute` itself must wait.
test("execute: the tree is stopped when the caller ends at once after a timeout", { timeout: 280_000 }, async (t) => {
	const dir = treeFolder(t);
	const caller = `
		import { readFileSync } from "node:fs";
		const { execute } = await import(${JSON.stringify(new URL("../../src/util/exec.mjs", import.meta.url).href)});
		const realSetTimeout = globalThis.setTimeout;
		let fireLimit;
		globalThis.setTimeout = (callback, ms, ...rest) => (ms === ${LIMIT_MS} ? ((fireLimit = callback), undefined) : realSetTimeout(callback, ms, ...rest));
		const pending = execute(process.execPath, ["-e", ${JSON.stringify(treeProgram(dir))}], { timeoutMs: ${LIMIT_MS}, killTree: true, graceMs: 1 });
		const ready = () => { try { return ["child", "grandchild"].every((name) => Number(readFileSync(${JSON.stringify(dir)} + "/" + name + ".pid", "utf8")) > 0); } catch { return false; } };
		while (!ready()) await new Promise((resolve) => realSetTimeout(resolve, 20));
		fireLimit();
		const result = await pending;
		process.stdout.write(String(result.timedOut), () => process.exit(0));`;
	const result = await execute(node, ["--input-type=module", "-e", caller], { timeoutMs: 90_000 });
	assert.equal(result.stdout, "true", result.stderr);
	await assertGone([readPid(dir, "child"), readPid(dir, "grandchild")]);
});

const windowsOnly = { skip: process.platform === "win32" ? false : "taskkill and the snapshot are Windows rules", timeout: 280_000 };

/** Start the tree of `treeProgram` and wait until both processes run. */
async function startTree(dir) {
	const from = Date.now();
	const child = spawn(node, ["-e", treeProgram(dir)], { stdio: "ignore" });
	const started = { from, to: Date.now() };
	assert.ok(await waitFor(() => readPid(dir, "child") && readPid(dir, "grandchild"), START_LIMIT_MS), "the grandchild must have started");
	return { child, started, pids: [readPid(dir, "child"), readPid(dir, "grandchild")] };
}

// ------------------------------------------- the two ways of the Windows stop
//
// These tests replace the two programs by small Node programs, so they run on
// each system (`platform: "win32"` selects the Windows code).

/** A stand-in for one way. It writes its process id to `<name>.pid`, then runs `program`. */
const fakeWay = (dir, name, program, done) => () => ({
	command: node,
	args: ["-e", `const fs = require('fs'); fs.writeFileSync(${JSON.stringify(join(dir, `${name}.pid`))}, String(process.pid)); ${program}`],
	env: process.env,
	detached: false,
	done,
});
const snapshotEnds = (dir, code) => fakeWay(dir, "snapshot", `process.exit(${code})`, 42);
const taskkillEnds = (dir, code) => fakeWay(dir, "taskkill", `process.exit(${code})`, 0);
const LIVE = "setTimeout(() => {}, 200000)";
/** A delay that no test reaches: only an event can then start the second way. */
const NEVER_MS = 250_000;

/** A child that lives, for the stand-ins. */
function startChild(t) {
	const child = spawn(node, ["-e", LIVE], { stdio: "ignore" });
	t.after(() => child.kill("SIGKILL"));
	const now = Date.now();
	return { child, options: { platform: "win32", started: { from: now, to: now } } };
}

const bounded = { timeout: 280_000 };

test("Windows stop: the snapshot way goes first, and its success needs no taskkill", bounded, async (t) => {
	const dir = treeFolder(t);
	const { child, options } = startChild(t);
	const confirmed = await killTree(child, { ...options, snapshot: snapshotEnds(dir, 42), taskkill: taskkillEnds(dir, 0), aloneMs: NEVER_MS });
	assert.equal(confirmed, true);
	assert.equal(readPid(dir, "taskkill"), 0, "taskkill did not start");
	assert.equal(alive(child.pid), true, "the direct child is left to the way that reported success");
});

// taskkill reports success also when helpers stay. So its success alone is never a confirmed stop.
test("Windows stop: taskkill starts at once when the snapshot way fails, and its success is not confirmed", bounded, async (t) => {
	const dir = treeFolder(t);
	const { child, options } = startChild(t);
	const confirmed = await killTree(child, { ...options, snapshot: snapshotEnds(dir, 1), taskkill: taskkillEnds(dir, 0), aloneMs: NEVER_MS });
	assert.equal(confirmed, false);
	assert.ok(readPid(dir, "snapshot") && readPid(dir, "taskkill"), "both ways ran");
});

test("Windows stop: when both ways fail, the direct child stops and the result is not confirmed", bounded, async (t) => {
	const dir = treeFolder(t);
	const { child, options } = startChild(t);
	const confirmed = await killTree(child, { ...options, snapshot: snapshotEnds(dir, 1), taskkill: taskkillEnds(dir, 128), aloneMs: NEVER_MS });
	assert.equal(confirmed, false);
	assert.ok(await waitFor(() => child.exitCode !== null || child.signalCode !== null), "the direct child is stopped");
});

// Exit code 3: the id of the target belongs to another program now. taskkill knows only the id.
// Exit code 4: processes of the tree refuse to stop. taskkill has no more rights than the snapshot way.
for (const code of [3, 4]) {
	test(`Windows stop: exit code ${code} of the snapshot way never starts taskkill`, bounded, async (t) => {
		const dir = treeFolder(t);
		const { child, options } = startChild(t);
		const confirmed = await killTree(child, { ...options, snapshot: snapshotEnds(dir, code), taskkill: taskkillEnds(dir, 0), aloneMs: NEVER_MS });
		assert.equal(confirmed, false);
		assert.equal(readPid(dir, "taskkill"), 0, "taskkill did not start");
	});
}

test("Windows stop: taskkill does not start when the child has ended, because its id is free", bounded, async (t) => {
	const dir = treeFolder(t);
	const child = { pid: 999_999, exitCode: null, signalCode: null, kill() {} };
	const now = Date.now();
	const snapshot = () => ((child.exitCode = 0), snapshotEnds(dir, 1)());
	const confirmed = await killTree(child, { platform: "win32", started: { from: now, to: now }, snapshot, taskkill: taskkillEnds(dir, 0), aloneMs: 1 });
	assert.equal(confirmed, false);
	assert.equal(readPid(dir, "taskkill"), 0, "taskkill did not start");
});

test("Windows stop: beside a slow snapshot way, the success of taskkill ends the wait", bounded, async (t) => {
	const dir = treeFolder(t);
	const { child, options } = startChild(t);
	// taskkill reports success only when the slow way runs, so the test sees the end of both.
	const slow = JSON.stringify(join(dir, "snapshot.pid"));
	const taskkill = fakeWay(dir, "taskkill", `setInterval(() => { if (fs.existsSync(${slow}) && fs.readFileSync(${slow}, 'utf8')) process.exit(0); }, 20)`, 0);
	const confirmed = await killTree(child, { ...options, snapshot: fakeWay(dir, "snapshot", LIVE, 42), taskkill, aloneMs: 100 });
	assert.equal(confirmed, false);
	await assertGone([readPid(dir, "snapshot")]);
});

test("Windows stop: after the success of taskkill, the snapshot way still gets time to find new helpers", bounded, async (t) => {
	const dir = treeFolder(t);
	const { child, options } = startChild(t);
	// The snapshot way ends some time after taskkill, and it says that no process is left.
	const done = JSON.stringify(join(dir, "taskkill.pid"));
	const snapshot = fakeWay(dir, "snapshot", `setInterval(() => { if (fs.existsSync(${done})) setTimeout(() => process.exit(42), 300); }, 20)`, 42);
	// `aloneMs` is also the time that the snapshot way gets after a success of taskkill.
	assert.equal(await killTree(child, { ...options, snapshot, taskkill: taskkillEnds(dir, 0), aloneMs: 5000 }), true, "the later and better knowledge wins");
});

test("Windows stop: the wait ends after 45 seconds, both ways are stopped, and the result is not confirmed", bounded, async (t) => {
	const dir = treeFolder(t);
	const { child, options } = startChild(t);
	// The held timer has the default limit, so the test also proves its value.
	const { pending, fire } = holdTimer(45_000, () => killTree(child, { ...options, snapshot: fakeWay(dir, "snapshot", LIVE, 42), taskkill: fakeWay(dir, "taskkill", LIVE, 0), aloneMs: 100 }));
	assert.ok(await waitFor(() => readPid(dir, "snapshot") && readPid(dir, "taskkill"), START_LIMIT_MS), "both ways run");
	fire();
	assert.equal(await pending, false);
	await assertGone([readPid(dir, "snapshot"), readPid(dir, "taskkill")]);
	assert.ok(await waitFor(() => child.exitCode !== null || child.signalCode !== null), "the direct child is stopped");
});

// ------------------------------------------------- the real programs of Windows

test("killTree on Windows stops the tree with the snapshot way while taskkill fails beside it", windowsOnly, async (t) => {
	const dir = treeFolder(t);
	const { child, started, pids } = await startTree(dir);
	assert.equal(await killTree(child, { started, taskkill: taskkillEnds(dir, 1), aloneMs: 0 }), true);
	await assertGone(pids);
});

test("killTree on Windows stops the tree with taskkill when a policy forbids Add-Type", windowsOnly, async (t) => {
	const { child, started, pids } = await startTree(treeFolder(t));
	let code;
	const snapshot = (...given) => {
		const way = snapshotStop(...given);
		// An application control policy (AppLocker, WDAC) puts PowerShell in this language mode.
		way.args.push(`$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'\n${way.args.pop()}`);
		code = spawnSync(way.command, way.args, { env: way.env, windowsHide: true }).status;
		return way;
	};
	assert.equal(await killTree(child, { started, snapshot, aloneMs: NEVER_MS }), false, "taskkill does not confirm");
	assert.equal(code, 1, "the policy stops the program, and no code of its own says so");
	await assertGone(pids);
});

test("killTree on Windows stops the tree with taskkill when the snapshot way is slow", windowsOnly, async (t) => {
	const dir = treeFolder(t);
	const { child, started, pids } = await startTree(dir);
	assert.equal(await killTree(child, { started, snapshot: fakeWay(dir, "snapshot", LIVE, 42), aloneMs: 0 }), false, "taskkill does not confirm");
	await assertGone(pids);
});

// taskkill makes one process list and kills later. With taskkill first, 25 to 31 of the long-lived
// helpers stayed, and taskkill reported success (4 runs, 2026-12-27). A helper that ends by itself
// during the stop makes taskkill report an error, so the mixed case takes another path.
for (const [kind, seconds] of [["long-lived", "'60'"], ["short-lived and long-lived", "count % 2 ? '2' : '60'"]]) test(`killTree on Windows leaves no helper of a target that starts a new ${kind} one every 15 ms`, windowsOnly, async (t) => {
	const dir = treeFolder(t);
	// A copy of a small Windows program, with a name of its own: the name finds each process of
	// this test and no other one. Each ends by itself, after 1 second or after 1 minute.
	const name = `hd-burst-${process.pid}-${seconds.length}`;
	const program = join(dir, `${name}.exe`);
	copyFileSync(join(process.env.SystemRoot, "System32", "PING.EXE"), program);
	const list = () => {
		const found = spawnSync(powershellPath(), ["-NoProfile", "-Command", `"ids"; Get-Process -Name ${name} -ErrorAction SilentlyContinue | Where-Object { -not $_.HasExited } | ForEach-Object Id`], { encoding: "utf8", windowsHide: true });
		const [head, ...ids] = found.stdout.trim().split(/\s+/);
		assert.equal(head, "ids", found.stderr);
		return ids.map(Number);
	};
	t.after(() => {
		for (const pid of list()) process.kill(pid, "SIGKILL");
	});
	const burst = `let count = 0; const timer = setInterval(() => {
		if (count === 300) return clearInterval(timer);
		require('child_process').spawn(${JSON.stringify(program)}, ['-n', ${seconds}, '127.0.0.1'], { stdio: 'ignore', detached: true });
		if (++count === 5) require('fs').writeFileSync(${JSON.stringify(join(dir, "child.pid"))}, String(process.pid));
	}, 15); setTimeout(() => {}, 200000);`;
	const from = Date.now();
	const child = spawn(node, ["-e", burst], { stdio: "ignore" });
	const started = { from, to: Date.now() };
	assert.ok(await waitFor(() => readPid(dir, "child"), START_LIMIT_MS), "the target must have started");
	// The load of the machine must not decide which way does the work.
	assert.equal(await killTree(child, { started, aloneMs: NEVER_MS, limitMs: NEVER_MS }), true);
	assert.deepEqual(list(), [], "a helper is still running");
});

test("the snapshot way never stops a process that started at another time", windowsOnly, async (t) => {
	const { child, started, pids } = await startTree(treeFolder(t));
	const hour = 3_600_000;
	// The id of the child, with a start time one hour away: this is what a reused id looks like.
	// Both at the same time: PowerShell can need more than a minute to start on a loaded machine.
	const codes = await Promise.all([-hour, hour].map(async (shift) => {
		const { command, args, env } = snapshotStop(child.pid, { from: started.from + shift, to: started.to + shift });
		return (await execute(command, args, { timeoutMs: 120_000, env })).code;
	}));
	assert.deepEqual(codes, [3, 3]);
	assert.deepEqual(pids.map(alive), [true, true]);
});

const LIST = "[Hd.Snapshot]::Pairs()";
/** Program text: the process list, with `parent` as the parent of `pid`. */
const listWith = (pid, parent) => `(& { param($p) for ($j = 0; $j -lt $p.Length; $j += 2) { if ($p[$j] -eq ${pid}) { $p[$j + 1] = ${parent} } }; , $p } (${LIST}))`;

// Windows keeps the id of a parent that is gone. When a new process of the tree gets
// that id, an older program looks like its child. The test puts such a pair in the list.
test("the snapshot way spares a program that is older than its parent id", windowsOnly, async (t) => {
	const old = spawn(node, ["-e", "setTimeout(() => {}, 300000)"], { stdio: "ignore" });
	t.after(() => old.kill());
	const { child, started, pids } = await startTree(treeFolder(t));
	const { command, args, env, done } = snapshotStop(child.pid, started);
	const program = args.pop();
	assert.equal(program.split(LIST).length, 3, "one list to find processes, and one to check them");
	args.push(program.replaceAll(LIST, () => listWith(old.pid, child.pid)));
	const result = await execute(command, args, { timeoutMs: 200_000, env });
	assert.equal(result.code, done, result.stderr);
	await assertGone(pids);
	assert.equal(alive(old.pid), true);
});

/** Start a program of "the user" that is younger than the tree, and run the snapshot way with a changed text. */
async function snapshotWithYoung(t, root, started, change, more = {}) {
	const young = spawn(node, ["-e", "setTimeout(() => {}, 300000)"], { stdio: "ignore" });
	t.after(() => young.kill());
	const { command, args, env } = snapshotStop(root, started);
	const program = args.pop();
	const changed = change(program, young.pid);
	assert.notEqual(changed, program);
	const result = await execute(command, [...args, changed], { timeoutMs: 200_000, env: { ...env, ...more } });
	return { code: result.code, stderr: result.stderr, young };
}

// A process of the tree ends after the first list, and a new program gets its id. The first list
// then says "child of the tree" about a program of the user. The second list knows the truth.
test("the snapshot way spares a program that got the id of a tree process after the list", windowsOnly, async (t) => {
	const { child, started, pids } = await startTree(treeFolder(t));
	const { code, stderr, young } = await snapshotWithYoung(t, child.pid, started, (program, pid) => program.replace(LIST, () => listWith(pid, child.pid)));
	assert.equal(code, 42, stderr);
	await assertGone(pids);
	assert.equal(alive(young.pid), true);
});

// The root is gone, so its id can have a new owner with children of its own.
test("the snapshot way spares a child of a later owner of the root id", windowsOnly, async (t) => {
	const from = Date.now();
	const root = spawn(node, ["-e", ""], { stdio: "ignore" });
	const started = { from, to: Date.now() };
	await new Promise((resolve) => root.on("close", resolve));
	const { code, stderr, young } = await snapshotWithYoung(t, root.pid, started, (program, pid) =>
		program.replaceAll(LIST, () => listWith(pid, root.pid)).replace("$rootEnd = [DateTime]::UtcNow", () => "$rootEnd = $from"));
	assert.equal(code, 42, stderr);
	assert.equal(alive(young.pid), true);
});

// The watchdog starts this program some time after the end of the root, and it knows that time.
// Without it, a program that got the id in between, and has ended, would give its child away.
for (const [spared, minutes] of [[true, -1], [false, 1]]) {
	test(`the snapshot way ${spared ? "spares a child that is younger" : "stops a child that is older"} than the given end of the root`, windowsOnly, async (t) => {
		const from = Date.now();
		const root = spawn(node, ["-e", ""], { stdio: "ignore" });
		const started = { from: from - 3_600_000, to: Date.now() };
		await new Promise((resolve) => root.on("close", resolve));
		const { code, stderr, young } = await snapshotWithYoung(t, root.pid, started, (program, pid) => program.replaceAll(LIST, () => listWith(pid, root.pid)), { HD_ROOT_END: String(from + minutes * 60_000) });
		assert.equal(code, 42, stderr);
		if (spared) assert.equal(alive(young.pid), true);
		else await assertGone([young.pid]);
	});
}

/** The time `ms` as the start of a root in HD_ROOTS. */
const ticks = (ms) => String(BigInt(ms) * 10_000n + 621_355_968_000_000_000n);

/** A process that has ended, so its id is free. */
async function endedProcess() {
	const from = Date.now();
	const child = spawn(node, ["-e", ""], { stdio: "ignore" });
	const started = { from, to: Date.now() };
	await new Promise((resolve) => child.on("close", resolve));
	return { pid: child.pid, started };
}

// The same rule for a listed native child of a Node target, when that child is gone.
for (const [spared, minutes] of [[true, -1], [false, 1]]) {
	test(`the snapshot way ${spared ? "spares" : "stops"} a program that started ${spared ? "after" : "before"} the end of its listed parent`, windowsOnly, async (t) => {
		const [root, listed] = [await endedProcess(), await endedProcess()];
		const now = Date.now();
		const { code, stderr, young } = await snapshotWithYoung(t, root.pid, root.started, (program, pid) => program.replaceAll(LIST, () => listWith(pid, listed.pid)), { HD_ROOTS: `${listed.pid}:${ticks(now - 3_600_000)}:${now + minutes * 60_000}` });
		assert.equal(code, 42, stderr);
		if (spared) assert.equal(alive(young.pid), true);
		else await assertGone([young.pid]);
	});
}

test("the snapshot way spares a new program with the id of a listed child, and its children", windowsOnly, async (t) => {
	const { pids } = await startTree(treeFolder(t));
	const root = await endedProcess();
	const { command, args, env } = snapshotStop(root.pid, root.started);
	// The listed child started an hour before the program that has its id now.
	const HD_ROOTS = `${pids[0]}:${ticks(Date.now() - 3_600_000)}:${Date.now() + 60_000}`;
	const result = await execute(command, args, { timeoutMs: 200_000, env: { ...env, HD_ROOTS } });
	assert.equal(result.code, 42, result.stderr);
	assert.deepEqual(pids.map(alive), [true, true]);
});

test("the list program finds a native child that starts late, and no Node child and no console", windowsOnly, async (t) => {
	const dir = treeFolder(t);
	const waited = JSON.stringify(join(dir, "waited"));
	// The native child starts only after the first look of the program.
	const launcher = `${treeProgram(dir)} const timer = setInterval(() => {
		if (!require('fs').existsSync(${waited})) return;
		clearInterval(timer);
		const native = require('child_process').spawn(process.env.ComSpec, ['/d', '/c', 'pause'], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
		require('fs').writeFileSync(${JSON.stringify(join(dir, "native.pid"))}, String(native.pid));
	}, 20);`;
	const from = Date.now();
	const child = spawn(node, ["-e", launcher], { stdio: "ignore", windowsHide: true });
	const started = { from, to: Date.now() };
	assert.ok(await waitFor(() => readPid(dir, "child") && readPid(dir, "grandchild"), START_LIMIT_MS), "the Node child must have started");
	const { command, args, env, done } = nativeChildren(child.pid, started);
	const program = args.pop();
	const changed = program.replace("$waits = @(5,20)", "$waits = @(1) * 100").replace("Start-Sleep -Seconds", () => `[IO.File]::WriteAllText('${join(dir, "waited")}', ''); Start-Sleep -Seconds`);
	const result = await execute(command, [...args, changed], { timeoutMs: 200_000, env });
	assert.equal(result.code, done, result.stderr);
	assert.match(result.stdout, new RegExp(`^${readPid(dir, "native")} \\d{18}\\n$`));
	assert.ok(existsSync(join(dir, "waited")), "the program looked again");
});

// Process 4 is the Windows kernel. It always runs, and nobody can open it for a stop.
test("the snapshot way does not confirm a stop when a listed child cannot be opened", windowsOnly, async (t) => {
	const { child, started, pids } = await startTree(treeFolder(t));
	const { code, stderr } = await snapshotWithYoung(t, child.pid, started, (program) => program.replaceAll(LIST, () => listWith(4, child.pid)));
	assert.equal(code, 4, stderr);
	await assertGone(pids);
});

test("the snapshot way takes a root that exists and cannot be opened as another program", windowsOnly, async () => {
	const now = Date.now();
	const { command, args, env } = snapshotStop(4, { from: now, to: now });
	assert.equal((await execute(command, args, { timeoutMs: 200_000, env })).code, 3);
});

test("execute reports helperMayRun when no way of Windows can stop the tree", windowsOnly, async (t) => {
	const dir = treeFolder(t);
	const { pending, fire } = holdTimer(LIMIT_MS, () => execute(node, ["-e", treeProgram(dir)], { timeoutMs: LIMIT_MS, killTree: true }));
	assert.ok(await waitFor(() => readPid(dir, "grandchild") && readPid(dir, "child"), START_LIMIT_MS));
	const real = process.env.SystemRoot;
	t.after(() => (process.env.SystemRoot = real));
	// Neither PowerShell nor taskkill is in this folder.
	process.env.SystemRoot = join(dir, "no-windows");
	fire();
	const result = await pending;
	assert.deepEqual([result.timedOut, result.helperMayRun], [true, true]);
	assert.equal(alive(readPid(dir, "grandchild")), true, "the note is true: a helper runs on");
});

// The target ends by itself just after the time limit. Its output closes at once, but the stop still works.
test("execute gives no result before the stop of the tree is done", windowsOnly, async (t) => {
	const dir = treeFolder(t);
	const go = join(dir, "go");
	const program = `${treeProgram(dir)} setInterval(() => { if (require('fs').existsSync(${JSON.stringify(go)})) process.exit(0); }, 10);`;
	const { pending, fire } = holdTimer(LIMIT_MS, () => execute(node, ["-e", program], { timeoutMs: LIMIT_MS, killTree: true }));
	assert.ok(await waitFor(() => readPid(dir, "grandchild") && readPid(dir, "child"), START_LIMIT_MS));
	fire();
	writeFileSync(go, "");
	const result = await pending;
	assert.equal(alive(readPid(dir, "grandchild")), false, "the helper is gone when the result comes");
	assert.deepEqual([result.timedOut, result.helperMayRun], [true, false]);
});

test("killTree on POSIX confirms only a group that got the signal or is empty", async (t) => {
	const realKill = process.kill;
	t.after(() => (process.kill = realKill));
	const stop = (group, code) => {
		process.kill = () => {
			if (code) throw Object.assign(new Error(code), { code });
			return true;
		};
		return killTree({ pid: 999_999, exitCode: null, signalCode: null, kill() {} }, { platform: "linux", group });
	};
	assert.equal(await stop(true), true);
	assert.equal(await stop(true, "ESRCH"), true, "the group is empty");
	assert.equal(await stop(true, "EPERM"), false);
	assert.equal(await stop(false), false, "only the direct child got the signal");
});

// Windows gives the id of an ended process to a new program. A stop by that id would hit the wrong one.
test("killTree on Windows does not use the id of a child that has ended", async () => {
	// No taskkill in this folder, so an attempt fails and falls back to child.kill: that shows the attempt.
	const env = { SystemRoot: join(tmpdir(), "hd-no-such-windows") };
	const attempted = async (state) => {
		let attempt = false;
		await killTree({ pid: 999_999, kill: () => (attempt = true), ...state }, { platform: "win32", env });
		return attempt;
	};
	assert.equal(await attempted({ exitCode: null, signalCode: null }), true, "a child that runs is stopped");
	assert.equal(await attempted({ exitCode: 0, signalCode: null }), false);
	assert.equal(await attempted({ exitCode: null, signalCode: "SIGKILL" }), false);
});

// ------------------------------ a target that ended before its output is closed

/**
 * Program text: a target that starts a helper on its own output, waits until the
 * helper runs, prints "answer" and ends with code 7. The helper gets the process
 * id of the target in `target`, then runs `program`.
 *
 * On Windows the helper is detached, because the job of a Node target stops the
 * others. On POSIX it stays in the process group of the target.
 */
function targetWithHelper(dir, program) {
	const file = JSON.stringify(join(dir, "helper.pid"));
	const helper = `const fs = require('fs'); const target = Number(process.argv[1]); const gone = () => { try { process.kill(target, 0); return false; } catch { return true; } }; fs.writeFileSync(${file}, String(process.pid)); setTimeout(() => process.exit(), 200000); ${program}`;
	return `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(helper)}, String(process.pid)], { stdio: ['ignore', 'inherit', 'inherit'], detached: ${process.platform === "win32"} }).unref();
		const timer = setInterval(() => { if (!require('fs').existsSync(${file})) return; clearInterval(timer); console.log('answer'); process.exitCode = 7; }, 20);`;
}

test("execute gives the real result of a finished target when a helper holds its output", bounded, async (t) => {
	const dir = treeFolder(t);
	const result = await execute(node, ["-e", targetWithHelper(dir, "")], { killTree: true, timeoutMs: NEVER_MS, outputWaitMs: 500 });
	assert.deepEqual([result.code, result.signal, result.stdout.trim(), result.timedOut, result.helperMayRun], [7, null, "answer", false, true]);
	assert.equal(alive(readPid(dir, "helper")), true, "the helper can be a server that the task had to start");
});

// An open pipe keeps a Node process alive. `hd` must end while the helper runs on.
test("a caller of execute can end while a helper of the target holds the output", bounded, async (t) => {
	const dir = treeFolder(t);
	const caller = `
		const { execute } = await import(${JSON.stringify(new URL("../../src/util/exec.mjs", import.meta.url).href)});
		const result = await execute(process.execPath, ["-e", ${JSON.stringify(targetWithHelper(dir, ""))}], { killTree: true, outputWaitMs: 300 });
		console.log(result.code, result.helperMayRun);`;
	const result = await execute(node, ["--input-type=module", "-e", caller], { timeoutMs: START_LIMIT_MS });
	assert.equal(result.stdout.trim(), "7 true", result.stderr);
	assert.equal(result.timedOut, false);
	assert.equal(alive(readPid(dir, "helper")), true);
});

test("execute waits 5 seconds for the output of a finished target, and the time limit does not count then", bounded, async (t) => {
	const dir = treeFolder(t);
	const { pending, timer } = holdTimer(LIMIT_MS, () => execute(node, ["-e", targetWithHelper(dir, "")], { killTree: true, timeoutMs: LIMIT_MS }));
	let cleared = 0;
	const realClearTimeout = globalThis.clearTimeout;
	globalThis.clearTimeout = (given) => {
		if (given === timer) cleared ||= Date.now();
		realClearTimeout(given);
	};
	t.after(() => (globalThis.clearTimeout = realClearTimeout));
	const result = await pending;
	assert.ok(cleared && Date.now() - cleared > 4000, "the time limit ends with the target, before the result");
	assert.deepEqual([result.code, result.timedOut, result.helperMayRun], [7, false, true]);
	assert.ok(result.durationMs >= 5000, `${result.durationMs} ms`);
});

test("execute keeps output that still flows after the end of the target", bounded, async (t) => {
	const dir = treeFolder(t);
	// 40 lines in 8 seconds: more than the wait of 5 seconds, which each line starts again.
	const flow = "let n = 0; setInterval(() => { if (!gone()) return; console.log('line' + ++n); if (n === 40) process.exit(); }, 200)";
	const result = await execute(node, ["-e", targetWithHelper(dir, flow)], { killTree: true, timeoutMs: NEVER_MS });
	assert.match(result.stdout, /answer[^]*line1\b[^]*line40\b/);
	assert.deepEqual([result.code, result.helperMayRun], [7, false], "the output closed, so no helper holds it");
});

test("execute ends the wait at its bound when a helper writes for ever", bounded, async (t) => {
	const dir = treeFolder(t);
	const flow = "process.stdout.on('error', () => {}); setInterval(() => console.log('noise'), 50)";
	const result = await execute(node, ["-e", targetWithHelper(dir, flow)], { killTree: true, timeoutMs: NEVER_MS, outputWaitMs: NEVER_MS, outputLimitMs: 1000 });
	assert.deepEqual([result.code, result.timedOut, result.helperMayRun], [7, false, true]);
	assert.match(result.stdout, /answer/);
});

// On a loaded machine this process can sleep longer than the wait. Then the timer is due, and the
// output is in the pipe but not read. The test stops the event loop to make this state. `execute`
// needs no code for it, because Node reads the pipe before it runs the due timer.
test("execute reads the output that is in the pipe before it ends the wait", bounded, async (t) => {
	const dir = treeFolder(t);
	const late = join(dir, "late");
	const flow = `const timer = setInterval(() => { if (!gone()) return; clearInterval(timer); setTimeout(() => { console.log('late line'); fs.writeFileSync(${JSON.stringify(late)}, ''); }, 1000); }, 20)`;
	const pending = execute(node, ["-e", targetWithHelper(dir, flow)], { killTree: true, timeoutMs: NEVER_MS, outputWaitMs: 3000 });
	assert.ok(await waitFor(() => existsSync(join(dir, "helper.pid")), START_LIMIT_MS));
	const cell = new Int32Array(new SharedArrayBuffer(4));
	setTimeout(() => {
		const end = Date.now() + 60_000;
		while (!existsSync(late) && Date.now() < end) Atomics.wait(cell, 0, 0, 50);
		Atomics.wait(cell, 0, 0, 3200);
	}, 700);
	const result = await pending;
	assert.match(result.stdout, /late line/);
	assert.equal(result.code, 7);
});

test("execute reports a helper that still holds the output after the stop of the tree", bounded, async (t) => {
	const dir = treeFolder(t);
	// The parent of the helper ends before the stop, and the helper has its own session (POSIX).
	const helper = `require('fs').writeFileSync(${JSON.stringify(join(dir, "helper.pid"))}, String(process.pid)); ${LIVE}`;
	const start = (program) => `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(program)}], { stdio: ['ignore', 'inherit', 'inherit'], detached: true }).unref();`;
	const { pending, fire } = holdTimer(LIMIT_MS, () => execute(node, ["-e", `${start(start(helper))} ${LIVE}`], { killTree: true, timeoutMs: LIMIT_MS, graceMs: 200 }));
	assert.ok(await waitFor(() => readPid(dir, "helper"), START_LIMIT_MS), "the helper must have started");
	// Give the parent of the helper time to end.
	await new Promise((resolve) => setTimeout(resolve, 1500));
	fire();
	const result = await pending;
	assert.deepEqual([result.timedOut, result.helperMayRun], [true, true]);
	assert.equal(alive(readPid(dir, "helper")), true, "this helper is a known limit (docs/safety.md)");
});

test("run keeps its legacy behaviour: rejects on non-zero, timeout and spawn failure", async () => {
	await assert.rejects(run(node, ["-e", "process.exit(2)"]), (error) => error.name === "ExecError" && error.code === 2 && /Exited 2/.test(error.message));
	const soft = await run(node, ["-e", "process.exit(2)"], { rejectOnNonZero: false });
	assert.equal(soft.code, 2);
	await assert.rejects(run(node, ["-e", "setInterval(()=>{},1000)"], { timeoutMs: 300 }), (error) => error.timedOut === true && /Timed out after 300ms/.test(error.message));
	await assert.rejects(run(join(tmpdir(), "hd-no-such-program-xyz")), (error) => /Failed to spawn/.test(error.message));
});

// H2: "C:\Windows" (one backslash) in a JS string is "C:Windows". Without SystemRoot and
// windir, the tree kill must still use an absolute taskkill path.
test("taskkillPath falls back to C:\\Windows when SystemRoot and windir are missing", async () => {
	const { taskkillPath } = await import("../../src/util/exec.mjs");
	assert.equal(taskkillPath({}), join("C:\\Windows", "System32", "taskkill.exe"));
	assert.doesNotMatch(taskkillPath({}), /^C:Windows/);
	assert.equal(taskkillPath({ SystemRoot: "D:\\Win" }), join("D:\\Win", "System32", "taskkill.exe"));
});
