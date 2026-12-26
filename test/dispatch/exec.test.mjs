// Process tests for `execute`: output, stdin, timeout, and the tree kill.
//
// These tests start Node child processes (the current Node program). They make
// no model call.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";

import { execute, killTree, run } from "../../src/util/exec.mjs";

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
	t.after(() => {
		for (const name of ["child", "grandchild"]) {
			const pid = readPid(dir, name);
			if (pid && alive(pid)) process.kill(pid, "SIGKILL");
		}
		rmSync(dir, { recursive: true, force: true });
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
	const realSetTimeout = globalThis.setTimeout;
	let fireLimit;
	globalThis.setTimeout = (callback, ms, ...rest) => (ms === LIMIT_MS ? ((fireLimit = callback), undefined) : realSetTimeout(callback, ms, ...rest));
	let pending;
	try {
		pending = execute(node, ["-e", treeProgram(dir)], { timeoutMs: LIMIT_MS, killTree: true });
	} finally {
		globalThis.setTimeout = realSetTimeout;
	}
	assert.ok(await waitFor(() => readPid(dir, "child") && readPid(dir, "grandchild"), START_LIMIT_MS), "the grandchild must have started");
	const pids = [readPid(dir, "child"), readPid(dir, "grandchild")];
	assert.deepEqual(pids.map(alive), [true, true]);

	fireLimit();
	assert.equal((await pending).timedOut, true);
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

// On a very loaded machine taskkill ends with "ERROR: Call cancelled" and stops nothing.
const windowsOnly = { skip: process.platform === "win32" ? false : "taskkill and the snapshot are Windows rules", timeout: 280_000 };

/** Start the tree of `treeProgram` and wait until both processes run. */
async function startTree(dir) {
	const from = Date.now();
	const child = spawn(node, ["-e", treeProgram(dir)], { stdio: "ignore" });
	const started = { from, to: Date.now() };
	assert.ok(await waitFor(() => readPid(dir, "child") && readPid(dir, "grandchild"), START_LIMIT_MS), "the grandchild must have started");
	return { child, started, pids: [readPid(dir, "child"), readPid(dir, "grandchild")] };
}

test("killTree on Windows stops the tree also when taskkill fails", windowsOnly, async (t) => {
	const { child, started, pids } = await startTree(treeFolder(t));
	// Node refuses the arguments of taskkill and ends with an error code.
	await killTree(child, { started, taskkill: node });
	await assertGone(pids);
});

test("the snapshot way never stops a process that started at another time", windowsOnly, async (t) => {
	const { child, started, pids } = await startTree(treeFolder(t));
	const { snapshotStop } = await import("../../src/util/windows-tree.mjs");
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

// Windows keeps the id of a parent that is gone. When a new process of the tree gets
// that id, an older program looks like its child. The test puts such a pair in the list.
test("the snapshot way spares a program that is older than its parent id", windowsOnly, async (t) => {
	const old = spawn(node, ["-e", "setTimeout(() => {}, 300000)"], { stdio: "ignore" });
	t.after(() => old.kill());
	const { child, started, pids } = await startTree(treeFolder(t));
	const { snapshotStop } = await import("../../src/util/windows-tree.mjs");
	const { command, args, env, done } = snapshotStop(child.pid, started);
	const program = args.pop();
	const list = "[Hd.Snapshot]::Pairs()";
	assert.equal(program.split(list).length, 2);
	args.push(program.replace(list, () => `${list} + @(${old.pid}, ${child.pid})`));
	const result = await execute(command, args, { timeoutMs: 200_000, env });
	assert.equal(result.code, done, result.stderr);
	await assertGone(pids);
	assert.equal(alive(old.pid), true);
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
